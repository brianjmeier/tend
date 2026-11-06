import { loadDurableFile, saveDurableFile } from "../lib/durable-file";
import type { BoardPatchInput } from "tend";

import type { Turn, TurnFiles } from "../ogidoc/turns";
import { boardOpsOf, pagesOf, TASK_PAGE, type OgimapState } from "./pages";

export const BOARD = "ogimap";

/** One Worker's Ogimap task: the server in its checkout, what its board shows, and the
 *  last turn handed to it. */
export type Binding = {
	readonly session: string;
	readonly checkout: string;
	readonly title: string;
	readonly port: number;
	readonly pid: number;
	readonly drawn: Readonly<Record<string, string>>;
	readonly handed: string | null;
	readonly stopped: string | null;
};

export type OgimapHost = {
	readonly board: { patch(input: BoardPatchInput): Promise<unknown> };
	send(session: string, body: string, requestId: string): Promise<void>;
};

export type OgimapIo = {
	readonly fetch: typeof globalThis.fetch;
	/** Run Ogimap detached in the checkout; answers its `server.json`. */
	ogimap(argv: readonly string[], cwd: string): Promise<{ exitCode: number; output: string }>;
	writeTask(session: string, task: { prompt: string; title: string; brief: string }): Promise<string>;
	kill(pid: number): void;
	readonly bin: string | undefined;
	readonly turns: TurnFiles;
	readonly bindingsPath: string;
	readonly replyAction: string;
};

export type StartInput = { readonly session: string; readonly checkout: string; readonly title: string; readonly prompt: string; readonly brief: string };

const url = (port: number): string => `http://localhost:${port}`;

const isWaiting = (turn: Turn | null): turn is Turn => turn !== null && !turn.replied && !turn.withdrawn;

const handOverOf = (turn: Turn, title: string, replyAction: string): string =>
	`${turn.prompt.trimEnd()}\n\n---\nThis is Ogimap's ${turn.key.replace("-", " ")} on "${title}". Take this turn in your checkout, then call \`${replyAction}({ reply })\` with the reply the prompt asks for, and end your turn. Ogimap checks the map, commits the turn and redraws your board.`;

const decode = (value: unknown): Binding[] => {
	const sessions = (value as { sessions?: unknown } | null)?.sessions;
	if (!Array.isArray(sessions)) throw new Error("Workers' Ogimap tasks file is not a list.");
	return sessions as Binding[];
};

/** Ogimap on a Worker's board. The Worker scopes the task in its own conversation, then
 *  starts Ogimap with a brief: Ogimap draws the task's map, the person edits it in
 *  Ogimap's editor, and every turn Ogimap needs is handed to the same Worker. */
export const createOgimap = (io: OgimapIo) => {
	const bindings = new Map<string, Binding>();
	let loaded: Promise<void> | null = null;
	const load = (): Promise<void> =>
		(loaded ??= loadDurableFile(io.bindingsPath, { decode, missing: () => [] }).then((read) => {
			if (!read.ok) throw new Error(`Workers could not read its Ogimap tasks at ${io.bindingsPath}: ${read.error}`);
			for (const binding of read.value) bindings.set(binding.session, binding);
		}));
	const put = async (binding: Binding): Promise<void> => {
		bindings.set(binding.session, binding);
		await saveDurableFile(io.bindingsPath, { sessions: [...bindings.values()] });
	};
	const held = (session: string): Binding => {
		const binding = bindings.get(session);
		if (binding === undefined) throw new Error("No Ogimap task runs for this Worker. Call ogimapStart once the task is scoped.");
		return binding;
	};

	const stateOf = async (binding: Binding): Promise<OgimapState> => {
		const response = await io.fetch(`http://127.0.0.1:${binding.port}/api/state`);
		if (!response.ok) throw new Error(`Ogimap answered ${response.status}.`);
		return (await response.json()) as OgimapState;
	};

	const redraw = async (host: OgimapHost, binding: Binding, state: OgimapState, create: boolean): Promise<void> => {
		const { ops, drawn } = boardOpsOf(pagesOf(state, url(binding.port), binding.stopped), create ? {} : binding.drawn);
		if (ops.length === 0) return;
		await host.board.patch({ session: binding.session, board: BOARD, ...(create ? { create: true } : {}), ops });
		await put({ ...binding, drawn });
	};

	const handTurn = async (host: OgimapHost, binding: Binding): Promise<void> => {
		const turn = await io.turns.latest(binding.session);
		if (!isWaiting(turn) || binding.handed === turn.key) return;
		await host.send(binding.session, handOverOf(turn, binding.title, io.replyAction), `ogimap-${binding.session}-${turn.key}`.toLowerCase());
		await put({ ...binding, handed: turn.key });
	};

	return {
		start: async (host: OgimapHost, input: StartInput): Promise<{ text: string; url: string }> => {
			await load();
			if (io.bin === undefined) throw new Error("Set TEND_OGIMAP to labs/ogimap/ogimap.ts in a checkout of github.com/brianjmeier/ogidoc, then start again.");
			if (bindings.get(input.session)?.stopped === null) throw new Error("This Worker already has an Ogimap task running; ogimapStop it first.");
			const taskFile = await io.writeTask(input.session, { prompt: input.prompt, title: input.title, brief: input.brief });
			const bridge = await io.turns.bridgeCommand(input.session);
			const ran = await io.ogimap([io.bin, input.checkout, "--port", "0", "--task-file", taskFile, "--agent-cmd", bridge, "--detach"], input.checkout);
			if (ran.exitCode !== 0) throw new Error(`Ogimap did not start: ${ran.output.trim()}`);
			const { port, pid } = JSON.parse(ran.output.trim().split("\n").at(-1) ?? "{}") as { port: number; pid: number };
			const binding: Binding = { session: input.session, checkout: input.checkout, title: input.title, port, pid, drawn: {}, handed: null, stopped: null };
			await put(binding);
			await redraw(host, binding, await stateOf(binding), true).catch(() => undefined);
			return {
				url: url(port),
				text: `Ogimap is drawing the map for "${input.title}" from your brief, in ${url(port)}. Workers hands you each Ogimap turn (draw the map, then build): take it and answer with ${io.replyAction}. The person edits the map there; your board mirrors it.`,
			};
		},
		reply: async (session: string, reply: string): Promise<{ text: string }> => {
			await load();
			const binding = held(session);
			if (reply.trim() === "") throw new Error("Give the reply Ogimap's prompt asks for; it cannot be empty.");
			const turn = await io.turns.latest(session);
			if (!isWaiting(turn)) throw new Error(`No Ogimap turn on "${binding.title}" waits on you.`);
			await io.turns.reply(session, turn.key, reply);
			return { text: "Ogimap has your reply: it checks the map, commits the turn and redraws your board. End your turn now." };
		},
		stop: async (host: OgimapHost, session: string): Promise<{ text: string }> => {
			await load();
			const binding = held(session);
			const turn = await io.turns.latest(session);
			if (isWaiting(turn)) await io.turns.withdraw(session, turn.key);
			io.kill(binding.pid);
			const stopped = { ...binding, stopped: "stopped from Tend" };
			await put(stopped);
			await host.board.patch({ session, board: BOARD, ops: [{ op: "set", id: TASK_PAGE, fields: { html: pagesOf({ map: null, busy: null, last: null, task: { phase: "stopped", title: binding.title, prompt: "" } }, url(binding.port), stopped.stopped)[0].html } }] }).catch(() => undefined);
			return { text: `Stopped Ogimap for "${binding.title}". Its map, code and commits stay in the checkout.` };
		},
		/** One pass: hand any waiting turn to its Worker once, and keep each board in step. */
		tick: async (host: OgimapHost): Promise<void> => {
			await load();
			for (const binding of [...bindings.values()]) {
				if (binding.stopped !== null) continue;
				await handTurn(host, binding).catch(() => undefined);
				try {
					await redraw(host, bindings.get(binding.session)!, await stateOf(binding), false);
				} catch {
					// The server is gone: say so once on the board.
					const gone = { ...bindings.get(binding.session)!, stopped: "its server is not running" };
					await put(gone);
				}
			}
		},
	};
};
