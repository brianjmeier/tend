import { basename, join } from "node:path";

import type { BoardComment, BoardCommentsListAnswer, BoardPatchInput, BoardReadAnswer, BoardReadInput, ManagedWork } from "tend";

import { messageOf } from "../lib/errors";
import { personEditOf, redrawOf, type BoardPage } from "./board-sync";
import { commentStepsOf, ledgerAfter, openedThread, type CommentLedger, type CommentStep } from "./comments";
import { pagesOf, TURN_PAGE, type Standing } from "./pages";
import { ogidocServer, type OgidocAnswer, type OgidocPost, type OgidocServer } from "./server";
import type { OgidocSnapshot } from "./snapshot";
import type { Binding, BindingStore } from "./store";
import { isWaiting, type Turn, type TurnFiles } from "./turns";

export type OgidocHost = {
	readonly board: {
		read(input: BoardReadInput): Promise<BoardReadAnswer>;
		patch(input: BoardPatchInput): Promise<unknown>;
		readonly comments: {
			list(input: { session: string; board: string; state: "all" }): Promise<BoardCommentsListAnswer>;
			reply(input: { session: string; board: string; comment: string; body: string }): Promise<void>;
			resolve(input: { session: string; board: string; comment: string }): Promise<void>;
		};
	};
	manage<T>(start: () => ManagedWork<T>): Promise<T>;
	send(session: string, body: string, requestId: string): Promise<void>;
};

export type OgidocIo = {
	readonly fetch: typeof globalThis.fetch;
	readonly hasOgidoc: () => boolean;
	readonly ogidoc: (argv: readonly string[], cwd: string) => Promise<{ readonly exitCode: number; readonly output: string }>;
	readonly writeNewFile: (path: string, text: string) => Promise<void>;
	readonly wait: (ms: number, signal?: AbortSignal) => Promise<void>;
	readonly retry: { readonly attempts: number; readonly firstMs: number };
	readonly store: BindingStore;
	readonly turns: TurnFiles;
	readonly replyAction: string;
};

export type StartInput = { readonly session: string; readonly checkout: string; readonly name?: string; readonly plan?: string };

const RUNNING: Standing = { kind: "running" };
const EMPTY_LEDGER: CommentLedger = { threads: [], answered: [] };
const OPEN_AT = /Ogidoc session (\S+) is open at http:\/\/[^\s:]+:(\d+)/;
const STILL_TAKING = "taking a turn";

const nameOf = (repo: string): string => basename(repo).toLowerCase().replace(/[^a-z0-9_.-]+/g, "-").slice(0, 40) || "plan";

const placeholderOf = (binding: Binding): OgidocSnapshot => ({
	name: binding.name, planPath: `${binding.name}.plan`, agent: "", turn: 0, lines: [], boxes: [], threads: [], choices: [],
	last: null, working: false, activity: [], canUndo: false, done: false, finished: false,
});

const refusalOf = (path: OgidocPost, answer: Extract<OgidocAnswer, { ok: false }>): string => {
	if (path === "/api/pass" && answer.status === 409) return "The Worker's turn is running.";
	return answer.error;
};

const wordsOf = (turn: Turn): string => turn.key.replace("turn-", "prompt ");

const handOverOf = (turn: Turn, name: string, replyAction: string): string =>
	`${turn.prompt.trimEnd()}\n\n---\nThis is Ogidoc's ${wordsOf(turn)} on ${name}. Take this turn in your checkout, then call \`${replyAction}({ reply })\` with the reply the prompt asks for, and end your turn. Ogidoc commits the turn and redraws your board.`;

/** One board of a session as its shapes and revision; null when the session has no
 *  board by that id yet. */
export const readOneBoard = async (board: { read(input: BoardReadInput): Promise<BoardReadAnswer> }, session: string, id: string): Promise<{ readonly shapes: readonly unknown[]; readonly revision: number } | null> => {
	const read = await board.read({ session, board: id });
	const one = "boards" in read ? read.boards[id] : undefined;
	if (one === undefined) return null;
	return { shapes: "unchanged" in one ? [] : one.shapes, revision: one.revision };
};

export const createOgidoc = (io: OgidocIo) => {
	const bindings = new Map<string, Binding>();
	const latest = new Map<string, OgidocSnapshot>();
	const notes = new Map<string, { readonly on: OgidocSnapshot; readonly said: readonly string[] }>();
	const followers = new Map<string, AbortController>();
	const queues = new Map<string, Promise<void>>();
	let loaded: Promise<void> | null = null;

	const load = (): Promise<void> => {
		loaded ??= io.store.load().then((stored) => { for (const binding of stored) bindings.set(binding.session, binding); });
		return loaded;
	};
	const save = (): Promise<void> => io.store.save([...bindings.values()]);
	const serverOf = (binding: Binding): OgidocServer => ogidocServer(io.fetch, binding.port);
	const put = async (binding: Binding): Promise<Binding> => {
		bindings.set(binding.session, binding);
		await save();
		return binding;
	};
	const held = (session: string): Binding => {
		const binding = bindings.get(session);
		if (binding === undefined) throw new Error("No Ogidoc session runs for this Worker. Call ogidocStart first.");
		return binding;
	};
	const running = (session: string): Binding => {
		const binding = held(session);
		if (binding.standing.kind === "stopped") throw new Error(`${binding.name} is stopped. Call ogidocStart to start it again.`);
		return binding;
	};

	const serialize = (session: string, work: () => Promise<void>): Promise<void> => {
		const next = (queues.get(session) ?? Promise.resolve()).then(work, work);
		queues.set(session, next.catch(() => undefined));
		return next;
	};

	const readBoard = async (host: OgidocHost, binding: Binding): Promise<{ readonly shapes: readonly BoardPage[]; readonly revision: number | undefined }> => {
		const board = await readOneBoard(host.board, binding.session, binding.board);
		return { shapes: (board?.shapes ?? []) as readonly BoardPage[], revision: board?.revision };
	};

	const runStep = async (host: OgidocHost, binding: Binding, step: CommentStep, ledger: CommentLedger): Promise<CommentLedger> => {
		const where = { session: binding.session, board: binding.board, comment: step.comment };
		if (step.kind === "answer") {
			await host.board.comments.reply({ ...where, body: step.body });
			if (step.resolve) await host.board.comments.resolve(where);
			return ledger;
		}
		const server = serverOf(binding);
		if (step.kind === "post") {
			const answer = await server.post(step.path, step.body);
			if (!answer.ok) await host.board.comments.reply({ ...where, body: `Ogidoc refused this: ${answer.error}` });
			return ledger;
		}
		const answer = await server.post("/api/comment", { line: step.line, text: step.text });
		if (!answer.ok) {
			await host.board.comments.reply({ ...where, body: `Ogidoc refused this comment: ${answer.error} Comment again on your turn.` });
			return { ...ledger, answered: [...ledger.answered, step.comment] };
		}
		const thread = openedThread(await server.state(), ledger, step.line, step.text);
		if (thread === null) return { ...ledger, answered: [...ledger.answered, step.comment] };
		return { ...ledger, threads: [...ledger.threads, { comment: step.comment, thread, replies: 0, agentSaid: 0, resolved: false }] };
	};

	const syncComments = async (host: OgidocHost, binding: Binding, snapshot: OgidocSnapshot): Promise<Binding> => {
		const listed = await host.board.comments.list({ session: binding.session, board: binding.board, state: "all" });
		const comments: readonly BoardComment[] = listed.boards[binding.board]?.comments ?? [];
		let ledger = binding.ledger;
		for (const step of commentStepsOf(comments, snapshot, ledger)) ledger = await runStep(host, binding, step, ledger);
		ledger = ledgerAfter(ledger, comments, snapshot);
		return JSON.stringify(ledger) === JSON.stringify(binding.ledger) ? binding : put({ ...binding, ledger });
	};

	const redraw = async (host: OgidocHost, binding: Binding, snapshot: OgidocSnapshot, board: { readonly shapes: readonly BoardPage[]; readonly revision: number | undefined }, refused: readonly string[]): Promise<void> => {
		const carried = notes.get(binding.session);
		const kept = carried !== undefined && carried.on === snapshot ? carried.said : [];
		const isRunning = binding.standing.kind === "running";
		const all = (said: readonly string[]) => {
			const pages = pagesOf(snapshot, binding.standing, said);
			return redrawOf(board.shapes, isRunning ? pages : pages.filter((page) => page.id === TURN_PAGE), binding.drawn, isRunning);
		};
		const first = all([...kept, ...refused]);
		const said = [...new Set([...kept, ...refused, ...first.drewBack.map((title) => `Drew back ${title}: Ogidoc still holds it.`)])];
		notes.set(binding.session, { on: snapshot, said });
		const plan = all(said);
		if (plan.ops.length === 0) return;
		await host.board.patch({ session: binding.session, board: binding.board, expectedRevision: board.revision, ops: [...plan.ops] });
		await put({ ...held(binding.session), drawn: isRunning ? plan.drawn : { ...binding.drawn, ...plan.drawn } });
	};

	const handTurn = async (host: OgidocHost, session: string): Promise<void> => {
		const binding = bindings.get(session);
		if (binding === undefined || binding.standing.kind === "stopped") return;
		const turn = await io.turns.latest(session);
		if (!isWaiting(turn) || binding.handed === turn.key) return;
		await host.send(session, handOverOf(turn, binding.name, io.replyAction), `ogidoc-${session}-${turn.key}`.toLowerCase());
		await put({ ...binding, handed: turn.key });
	};

	const sync = (host: OgidocHost, session: string): Promise<void> => serialize(session, async () => {
		const binding = bindings.get(session);
		if (binding === undefined) return;
		const snapshot = latest.get(session) ?? placeholderOf(binding);
		const board = await readBoard(host, binding);
		const refused: string[] = [];
		if (binding.standing.kind === "running") {
			const edit = personEditOf(board.shapes, binding.drawn, snapshot);
			if (edit !== null) {
				const answer = await serverOf(binding).post("/api/edit", edit);
				if (answer.ok) {
					await put({ ...binding, drawn: { ...binding.drawn, ...Object.fromEntries(board.shapes.filter((shape) => shape.html !== undefined && binding.drawn[shape.id] !== undefined).map((shape) => [shape.id, shape.html!])) } });
					return;
				}
				refused.push(`Ogidoc refused your edit, so it is drawn back: ${answer.error}`);
			}
		}
		const current = binding.standing.kind === "running" ? await syncComments(host, binding, snapshot) : binding;
		await redraw(host, current, snapshot, board, refused);
		await handTurn(host, session);
	});

	const stopped = async (host: OgidocHost, session: string, reason: string): Promise<void> => {
		followers.get(session)?.abort();
		followers.delete(session);
		await put({ ...held(session), standing: { kind: "stopped", reason } });
		await sync(host, session);
	};

	const follow = (host: OgidocHost, session: string): void => {
		if (followers.has(session)) return;
		const abort = new AbortController();
		followers.set(session, abort);
		const run = async (): Promise<void> => {
			let failures = 0;
			while (!abort.signal.aborted) {
				const binding = bindings.get(session);
				if (binding === undefined || binding.standing.kind === "stopped") return;
				try {
					for await (const snapshot of serverOf(binding).events(abort.signal)) {
						failures = 0;
						latest.set(session, snapshot);
						await sync(host, session).catch(() => undefined);
					}
				} catch {
				}
				if (abort.signal.aborted) return;
				failures += 1;
				if (failures > io.retry.attempts) {
					followers.delete(session);
					await stopped(host, session, "Its server stopped answering.");
					return;
				}
				await io.wait(io.retry.firstMs * 2 ** (failures - 1), abort.signal);
			}
		};
		void host.manage(() => ({ result: run(), teardown: () => abort.abort() }))
			.catch(() => undefined)
			.finally(() => {
				if (followers.get(session) === abort) followers.delete(session);
			});
	};

	const spawn = async (session: string, checkout: string, name: string | null): Promise<{ readonly name: string; readonly port: number }> => {
		if (!io.hasOgidoc()) throw new Error("The ogidoc command is not installed on this machine. Install it with: npm install -g ogidoc");
		const bridge = await io.turns.bridgeCommand(session);
		let ran;
		try {
			ran = await io.ogidoc([...(name === null ? [] : [name]), "--detach", "--port", "0", "--agent-cmd", bridge], checkout);
		} catch (failure) {
			throw new Error(`Ogidoc could not start in ${checkout}: ${messageOf(failure)}`);
		}
		const open = OPEN_AT.exec(ran.output);
		if (ran.exitCode !== 0 || open === null) throw new Error(`Ogidoc did not start in ${checkout}: ${ran.output.trim().split("\n").slice(-5).join(" ")}`);
		return { name: open[1]!, port: Number(open[2]) };
	};

	const attach = async (host: OgidocHost, binding: Binding): Promise<void> => {
		latest.set(binding.session, await serverOf(binding).state());
		follow(host, binding.session);
		await sync(host, binding.session);
	};

	const stopServer = async (binding: Binding): Promise<void> => {
		for (let attempt = 0; ; attempt += 1) {
			const ran = await io.ogidoc(["stop", binding.name], binding.repo);
			if (ran.exitCode === 0) return;
			if (!ran.output.includes(STILL_TAKING) || attempt >= io.retry.attempts) throw new Error(ran.output.trim());
			await io.wait(io.retry.firstMs * 2 ** attempt);
		}
	};

	const post = async (session: string, path: OgidocPost, body: Readonly<Record<string, unknown>>, done: (name: string) => string): Promise<{ text: string }> => {
		await load();
		const binding = running(session);
		const answer = await serverOf(binding).post(path, body);
		if (!answer.ok) throw new Error(refusalOf(path, answer));
		return { text: done(binding.name) };
	};

	return {
		start: async (host: OgidocHost, input: StartInput): Promise<{ text: string; name: string; board: string; port: number }> => {
			await load();
			const before = bindings.get(input.session);
			if (before !== undefined && before.standing.kind === "running") throw new Error(`Ogidoc already runs ${before.name} for you on the board "${before.board}". Call ogidocStop first.`);
			const asked = input.name?.trim() || (input.plan === undefined ? before?.name ?? null : nameOf(input.checkout));
			if (input.plan !== undefined) {
				await io.writeNewFile(join(input.checkout, `${asked}.plan`), input.plan.endsWith("\n") ? input.plan : `${input.plan}\n`).catch((failure: unknown) => {
					throw new Error(`Could not write ${asked}.plan in your checkout (${messageOf(failure)}). Leave plan out to open the plan that is there.`);
				});
			}
			const { name, port } = await spawn(input.session, input.checkout, asked);
			const board = `ogidoc-${name}`;
			const boards = await host.board.read({ session: input.session });
			const exists = "boards" in boards && boards.boards[board] !== undefined;
			if (!exists) await host.board.patch({ session: input.session, board, create: true, ops: [{ op: "rename", name: `Ogidoc · ${name}` }] });
			const same = before !== undefined && before.board === board && exists;
			const binding = await put({
				session: input.session, name, repo: input.checkout, port, board, standing: RUNNING,
				drawn: same ? before.drawn : {}, ledger: same ? before.ledger : EMPTY_LEDGER, handed: before?.handed ?? null,
			});
			await attach(host, binding);
			return { text: `Ogidoc runs ${name} in your checkout; its plan is on your board "${board}", drawn by Ogidoc for you. When the person hands Ogidoc a turn, Workers sends you its prompt to take it yourself.`, name, board, port };
		},
		stop: async (host: OgidocHost, session: string): Promise<{ text: string }> => {
			await load();
			const binding = held(session);
			const turn = await io.turns.latest(session);
			const withdrew = isWaiting(turn);
			if (withdrew) await io.turns.withdraw(session, turn.key);
			if (binding.standing.kind === "running") await stopServer(binding);
			await stopped(host, session, "Stopped from Tend.");
			return { text: `Stopped ${binding.name}${withdrew ? `, withdrawing its waiting ${wordsOf(turn)}` : ""}. Its plan and board stay; ogidocStart brings it back.` };
		},
		reply: async (session: string, reply: string): Promise<{ text: string }> => {
			await load();
			const binding = held(session);
			if (reply.trim() === "") throw new Error("Give the reply Ogidoc's prompt asks for; it cannot be empty.");
			const turn = await io.turns.latest(session);
			if (turn === null) throw new Error(`No Ogidoc turn on ${binding.name} waits on you.`);
			const words = wordsOf(turn);
			if (turn.withdrawn) throw new Error(`Ogidoc's ${words} on ${binding.name} was withdrawn, so your reply is not used.`);
			if (turn.replied) throw new Error(`Ogidoc's ${words} on ${binding.name} already has your reply.`);
			await io.turns.reply(session, turn.key, reply).catch(() => {
				throw new Error(`Ogidoc's ${words} on ${binding.name} already has your reply.`);
			});
			return { text: `Ogidoc has your reply to ${words}: it commits the turn and redraws your board. End your turn now.` };
		},
		handToAgent: (session: string) => post(session, "/api/pass", {}, (name) => `The Worker takes the next turn on ${name}.`),
		undo: (session: string) => post(session, "/api/undo", {}, (name) => `Undid the last turn on ${name}.`),
		finish: (session: string) => post(session, "/api/finish", {}, (name) => `Finished ${name}: Ogidoc removed the built plan.`),
		choose: (session: string, choice: string, option: number) => post(session, "/api/choose", { choice, option }, () => `The plan shows option ${option + 1} of ${choice}.`),
		settle: (session: string, choice: string) => post(session, "/api/settle", { choice }, () => `Kept the option the plan shows for ${choice}.`),
		tick: async (host: OgidocHost): Promise<void> => {
			await load();
			for (const binding of [...bindings.values()]) {
				if (binding.standing.kind === "stopped") continue;
				if (followers.has(binding.session)) {
					await sync(host, binding.session).catch(() => undefined);
					continue;
				}
				try {
					await attach(host, binding);
				} catch {
					await stopped(host, binding.session, "Its server is not running.").catch(() => undefined);
				}
			}
		},
		release: (): void => {
			for (const abort of followers.values()) abort.abort();
			followers.clear();
		},
	};
};
