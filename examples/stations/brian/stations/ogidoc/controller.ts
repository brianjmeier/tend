import { basename } from "node:path";

import type { BoardComment, BoardCommentsListAnswer, BoardPatchInput, BoardReadAnswer, BoardReadInput, ManagedWork } from "tend";

import { messageOf } from "./lib/errors";
import { personEditOf, redrawOf, type BoardPage } from "./board-sync";
import { commentStepsOf, ledgerAfter, openedThread, type CommentLedger, type CommentStep } from "./comments";
import { pagesOf, TURN_PAGE, type Standing } from "./pages";
import { ogidocServer, type OgidocAnswer, type OgidocPost, type OgidocServer } from "./server";
import type { OgidocSnapshot } from "./snapshot";
import type { Binding, BindingStore } from "./store";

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
	draw(view: OgidocDraw): Promise<void>;
};

export type OgidocIo = {
	readonly fetch: typeof globalThis.fetch;
	readonly hasOgidoc: () => boolean;
	readonly ogidoc: (argv: readonly string[], cwd: string) => Promise<{ readonly exitCode: number; readonly output: string }>;
	readonly ogidocArgs: readonly string[];
	readonly wait: (ms: number, signal: AbortSignal) => Promise<void>;
	readonly retry: { readonly attempts: number; readonly firstMs: number };
	readonly store: BindingStore;
};

export type SessionRow = {
	readonly name: string;
	readonly repo: string;
	readonly turn: string;
	readonly stopped: boolean;
	readonly working: boolean;
	readonly canUndo: boolean;
	readonly done: boolean;
	readonly choices: readonly { readonly id: string; readonly current: number; readonly options: readonly string[] }[];
};

export type OgidocDraw = { readonly sessions: readonly SessionRow[] };

export type StartInput = { readonly repo: string; readonly name?: string; readonly agent?: string; readonly owner: string };

const RUNNING: Standing = { kind: "running" };
const EMPTY_LEDGER: CommentLedger = { threads: [], answered: [] };
const OPEN_AT = /open at http:\/\/[^\s:]+:(\d+)/;

const nameOf = (repo: string): string => basename(repo).toLowerCase().replace(/[^a-z0-9_.-]+/g, "-").slice(0, 40) || "plan";

const placeholderOf = (binding: Binding): OgidocSnapshot => ({
	name: binding.name, planPath: `${binding.name}.plan`, agent: binding.agent ?? "", turn: 0, lines: [], boxes: [], threads: [], choices: [],
	last: null, working: false, activity: [], canUndo: false, done: false, finished: false,
});

const turnWords = (binding: Binding, snapshot: OgidocSnapshot | undefined): string => {
	if (binding.standing.kind === "stopped") return `Ogidoc stopped: ${binding.standing.reason}`;
	if (snapshot === undefined) return "Connecting to Ogidoc…";
	if (snapshot.working) return `The agent is taking turn ${snapshot.turn}`;
	if (snapshot.done) return "The plan is built";
	return `Your turn · turn ${snapshot.turn}`;
};

const refusalOf = (path: OgidocPost, answer: Extract<OgidocAnswer, { ok: false }>): string => {
	if (path === "/api/pass" && answer.status === 409) return "The agent's turn is running.";
	return answer.error;
};

export const createOgidoc = (io: OgidocIo) => {
	const bindings = new Map<string, Binding>();
	const latest = new Map<string, OgidocSnapshot>();
	const notes = new Map<string, { readonly on: OgidocSnapshot; readonly said: readonly string[] }>();
	const followers = new Map<string, AbortController>();
	const queues = new Map<string, Promise<void>>();
	let loaded: Promise<void> | null = null;

	const load = (): Promise<void> => {
		loaded ??= io.store.load().then((stored) => { for (const binding of stored) bindings.set(binding.name, binding); });
		return loaded;
	};
	const save = (): Promise<void> => io.store.save([...bindings.values()]);
	const serverOf = (binding: Binding): OgidocServer => ogidocServer(io.fetch, binding.port);
	const put = async (binding: Binding): Promise<Binding> => {
		bindings.set(binding.name, binding);
		await save();
		return binding;
	};
	const held = (name: string): Binding => {
		const binding = bindings.get(name);
		if (binding === undefined) throw new Error(`No Ogidoc session is named "${name}". Running here: ${[...bindings.keys()].join(", ") || "none"}.`);
		return binding;
	};

	const serialize = (name: string, work: () => Promise<void>): Promise<void> => {
		const next = (queues.get(name) ?? Promise.resolve()).then(work, work);
		queues.set(name, next.catch(() => undefined));
		return next;
	};

	const shapesOf = async (host: OgidocHost, binding: Binding): Promise<readonly BoardPage[]> => {
		const read = await host.board.read({ session: binding.owner, board: binding.board });
		const board = "boards" in read ? read.boards[binding.board] : undefined;
		return board === undefined || "unchanged" in board ? [] : board.shapes as readonly BoardPage[];
	};

	const revisionOf = async (host: OgidocHost, binding: Binding): Promise<number | undefined> => {
		const read = await host.board.read({ session: binding.owner, board: binding.board });
		return "boards" in read ? read.boards[binding.board]?.revision : undefined;
	};

	const runStep = async (host: OgidocHost, binding: Binding, step: CommentStep, ledger: CommentLedger): Promise<CommentLedger> => {
		const where = { session: binding.owner, board: binding.board, comment: step.comment };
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
		const listed = await host.board.comments.list({ session: binding.owner, board: binding.board, state: "all" });
		const comments: readonly BoardComment[] = listed.boards[binding.board]?.comments ?? [];
		let ledger = binding.ledger;
		for (const step of commentStepsOf(comments, snapshot, ledger)) ledger = await runStep(host, binding, step, ledger);
		ledger = ledgerAfter(ledger, comments, snapshot);
		return JSON.stringify(ledger) === JSON.stringify(binding.ledger) ? binding : put({ ...binding, ledger });
	};

	const redraw = async (host: OgidocHost, binding: Binding, snapshot: OgidocSnapshot, shapes: readonly BoardPage[], refused: readonly string[]): Promise<void> => {
		const carried = notes.get(binding.name);
		const kept = carried !== undefined && carried.on === snapshot ? carried.said : [];
		const all = (said: readonly string[]) => {
			const pages = pagesOf(snapshot, binding.standing, said);
			return redrawOf(shapes, binding.standing.kind === "running" ? pages : pages.filter((page) => page.id === TURN_PAGE), binding.drawn, binding.standing.kind === "running");
		};
		const first = all([...kept, ...refused]);
		const said = [...new Set([...kept, ...refused, ...first.drewBack.map((title) => `Drew back ${title}: Ogidoc still holds it.`)])];
		notes.set(binding.name, { on: snapshot, said });
		const plan = all(said);
		if (plan.ops.length === 0) return;
		await host.board.patch({ session: binding.owner, board: binding.board, expectedRevision: await revisionOf(host, binding), ops: [...plan.ops] });
		await put({ ...held(binding.name), drawn: binding.standing.kind === "running" ? plan.drawn : { ...binding.drawn, ...plan.drawn } });
	};

	const sync = (host: OgidocHost, name: string): Promise<void> => serialize(name, async () => {
		const binding = bindings.get(name);
		if (binding === undefined) return;
		const snapshot = latest.get(name) ?? placeholderOf(binding);
		const shapes = await shapesOf(host, binding);
		const refused: string[] = [];
		if (binding.standing.kind === "running") {
			const edit = personEditOf(shapes, binding.drawn, snapshot);
			if (edit !== null) {
				const answer = await serverOf(binding).post("/api/edit", edit);
				if (answer.ok) {
					await put({ ...binding, drawn: { ...binding.drawn, ...Object.fromEntries(shapes.filter((shape) => shape.html !== undefined && binding.drawn[shape.id] !== undefined).map((shape) => [shape.id, shape.html!])) } });
					return;
				}
				refused.push(`Ogidoc refused your edit, so it is drawn back: ${answer.error}`);
			}
		}
		const current = binding.standing.kind === "running" ? await syncComments(host, binding, snapshot) : binding;
		await redraw(host, current, snapshot, shapes, refused);
	});

	const view = async (host: OgidocHost): Promise<OgidocDraw> => {
		const draw: OgidocDraw = {
			sessions: [...bindings.values()].map((binding) => {
				const snapshot = latest.get(binding.name);
				return {
					name: binding.name,
					repo: binding.repo,
					turn: turnWords(binding, snapshot),
					stopped: binding.standing.kind === "stopped",
					working: snapshot?.working ?? false,
					canUndo: snapshot?.canUndo ?? false,
					done: snapshot?.done ?? false,
					choices: (snapshot?.choices ?? []).map((choice) => ({ id: choice.id, current: choice.current, options: choice.options.map((option) => option.join(" / ").trim()) })),
				};
			}),
		};
		await host.draw(draw);
		return draw;
	};

	const stopped = async (host: OgidocHost, name: string, reason: string): Promise<void> => {
		followers.get(name)?.abort();
		followers.delete(name);
		await put({ ...held(name), standing: { kind: "stopped", reason } });
		await sync(host, name);
		await view(host);
	};

	const follow = (host: OgidocHost, name: string): void => {
		if (followers.has(name)) return;
		const abort = new AbortController();
		followers.set(name, abort);
		const run = async (): Promise<void> => {
			let failures = 0;
			while (!abort.signal.aborted) {
				const binding = bindings.get(name);
				if (binding === undefined || binding.standing.kind === "stopped") return;
				try {
					for await (const snapshot of serverOf(binding).events(abort.signal)) {
						failures = 0;
						latest.set(name, snapshot);
						await sync(host, name).catch(() => undefined);
						await view(host).catch(() => undefined);
					}
				} catch {
				}
				if (abort.signal.aborted) return;
				failures += 1;
				if (failures > io.retry.attempts) {
					followers.delete(name);
					await stopped(host, name, "Its server stopped answering.");
					return;
				}
				await io.wait(io.retry.firstMs * 2 ** (failures - 1), abort.signal);
			}
		};
		void host.manage(() => ({ result: run(), teardown: () => abort.abort() })).catch(() => undefined);
	};

	const spawn = async (repo: string, name: string, agent: string | null): Promise<number> => {
		if (!io.hasOgidoc()) throw new Error("The ogidoc command is not installed on this machine. Install it with: npm install -g ogidoc");
		let ran;
		try {
			ran = await io.ogidoc([name, "--detach", "--port", "0", ...(agent === null ? [] : ["--agent", agent]), ...io.ogidocArgs], repo);
		} catch (failure) {
			throw new Error(`Ogidoc could not start in ${repo}: ${messageOf(failure)}`);
		}
		const port = OPEN_AT.exec(ran.output)?.[1];
		if (ran.exitCode !== 0 || port === undefined) throw new Error(`Ogidoc did not start in ${repo}: ${ran.output.trim().split("\n").slice(-5).join(" ")}`);
		return Number(port);
	};

	const attach = async (host: OgidocHost, binding: Binding): Promise<void> => {
		latest.set(binding.name, await serverOf(binding).state());
		follow(host, binding.name);
		await sync(host, binding.name);
		await view(host);
	};

	const post = async (name: string, path: OgidocPost, body: Readonly<Record<string, unknown>>, done: string): Promise<{ text: string }> => {
		await load();
		const binding = held(name);
		if (binding.standing.kind === "stopped") throw new Error(`${name} is stopped. Press Start again first.`);
		const answer = await serverOf(binding).post(path, body);
		if (!answer.ok) throw new Error(refusalOf(path, answer));
		return { text: done };
	};

	return {
		start: async (host: OgidocHost, input: StartInput): Promise<{ text: string; name: string; board: string; port: number }> => {
			await load();
			const name = input.name?.trim() || nameOf(input.repo);
			const standing = bindings.get(name);
			if (standing !== undefined && standing.standing.kind === "running") throw new Error(`An Ogidoc session named "${name}" is already running on ${standing.repo}.`);
			const agent = input.agent?.trim() || null;
			const port = await spawn(input.repo, name, agent);
			const board = `ogidoc-${name}`;
			const boards = await host.board.read({ session: input.owner });
			const exists = "boards" in boards && boards.boards[board] !== undefined;
			if (!exists) await host.board.patch({ session: input.owner, board, create: true, ops: [{ op: "rename", name: `Ogidoc · ${name}` }] });
			const binding = await put({ name, repo: input.repo, agent, port, owner: input.owner, board, standing: RUNNING, drawn: exists ? standing?.drawn ?? {} : {}, ledger: standing?.ledger ?? EMPTY_LEDGER });
			await attach(host, binding);
			return { text: `Ogidoc runs ${name} on ${input.repo}; its plan is on the board "${board}".`, name, board, port };
		},
		startAgain: async (host: OgidocHost, name: string): Promise<{ text: string }> => {
			await load();
			const binding = held(name);
			if (binding.standing.kind === "running") return { text: `${name} is running.` };
			const port = await spawn(binding.repo, name, binding.agent);
			await attach(host, await put({ ...binding, port, standing: RUNNING }));
			return { text: `Ogidoc runs ${name} again.` };
		},
		stop: async (host: OgidocHost, name: string): Promise<{ text: string }> => {
			await load();
			const binding = held(name);
			if (binding.standing.kind === "running") {
				const ran = await io.ogidoc(["stop", name], binding.repo);
				if (ran.exitCode !== 0) throw new Error(ran.output.trim());
			}
			await stopped(host, name, "Stopped from Tend.");
			return { text: `Stopped ${name}. Start again brings it back.` };
		},
		handToAgent: (name: string) => post(name, "/api/pass", {}, `The agent takes the turn on ${name}.`),
		undo: (name: string) => post(name, "/api/undo", {}, `Undid the last turn on ${name}.`),
		finish: (name: string) => post(name, "/api/finish", {}, `Finished ${name}: Ogidoc removed the built plan.`),
		choose: (name: string, choice: string, option: number) => post(name, "/api/choose", { choice, option }, `The plan shows option ${option + 1} of ${choice}.`),
		settle: (name: string, choice: string) => post(name, "/api/settle", { choice }, `Kept the option the plan shows for ${choice}.`),
		list: async (host: OgidocHost): Promise<OgidocDraw> => {
			await load();
			return view(host);
		},
		tick: async (host: OgidocHost): Promise<void> => {
			await load();
			for (const binding of [...bindings.values()]) {
				if (binding.standing.kind === "stopped") continue;
				if (followers.has(binding.name)) {
					await sync(host, binding.name).catch(() => undefined);
					continue;
				}
				try {
					await attach(host, binding);
				} catch {
					await stopped(host, binding.name, "Its server is not running.");
				}
			}
			await view(host);
		},
		release: (): void => {
			for (const abort of followers.values()) abort.abort();
			followers.clear();
		},
	};
};
