import { loadDurableFile, saveDurableFile } from "../lib/durable-file";
import type { BoardPatchInput, BoardReadAnswer, BoardReadInput } from "tend";

import { readOneBoard } from "../ogidoc/controller";
import { isWaiting, type Turn, type TurnFiles } from "../ogidoc/turns";
import { boardOpsOf, drawingOf, editsOf, type BoardShapeRead, type Point } from "./board";
import { apiRefusalOf, decodeState, type OgimapState } from "./state";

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
	/** Where Workers last placed each shape; absent from a binding older than it. */
	readonly placed?: Readonly<Record<string, Point>>;
	readonly handed: string | null;
	readonly stopped: string | null;
};

export type OgimapHost = {
	readonly board: { patch(input: BoardPatchInput): Promise<unknown>; read(input: BoardReadInput): Promise<BoardReadAnswer> };
	send(session: string, body: string, requestId: string): Promise<void>;
};

export type OgimapIo = {
	readonly fetch: typeof globalThis.fetch;
	/** Run `ogidoc map` with these arguments in `cwd`, to its end. */
	ogimap(argv: readonly string[], cwd: string): Promise<{ exitCode: number; output: string }>;
	writeTask(session: string, task: { prompt: string; title: string; brief: string }): Promise<string>;
	kill(pid: number): void;
	readonly turns: TurnFiles;
	readonly bindingsPath: string;
	readonly replyAction: string;
};

export type StartInput = { readonly session: string; readonly checkout: string; readonly title: string; readonly prompt: string; readonly brief: string };

const url = (port: number): string => `http://localhost:${port}`;

const handOverOf = (turn: Turn, title: string, replyAction: string): string =>
	`${turn.prompt.trimEnd()}\n\n---\nThis is Ogimap's ${turn.key.replace("-", " ")} on "${title}". Take this turn in your checkout, then call \`${replyAction}({ reply })\` with the reply the prompt asks for, and end your turn. Ogimap checks the map, commits the turn and redraws your board.`;

const decode = (value: unknown): Binding[] => {
	const sessions = (value as { sessions?: unknown } | null)?.sessions;
	if (!Array.isArray(sessions)) throw new Error("Workers' Ogimap tasks file is not a list.");
	return sessions as Binding[];
};

/** Ogimap on a Worker's board. The Worker scopes the task in its own conversation, then
 *  starts Ogimap with a brief: Ogimap draws the task's map, Workers draws it on the
 *  Worker's board as boxes and arrows, the person edits it there and hands the pen over,
 *  and every turn Ogimap needs is handed to the same Worker. */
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

	/** The server's state through the contract. A server that doesn't answer is null; one
	 *  that answers in a shape Workers can't read refuses, naming what to update. */
	const stateOf = async (binding: Binding): Promise<OgimapState | null> => {
		let response: Response;
		try {
			response = await io.fetch(`http://127.0.0.1:${binding.port}/api/state`);
		} catch {
			return null;
		}
		if (!response.ok) return null;
		return decodeState(await response.json());
	};
	const answering = async (binding: Binding): Promise<OgimapState> => {
		const state = await stateOf(binding);
		if (state === null) throw new Error(`Ogimap for "${binding.title}" is not answering; ogimapStart starts it again.`);
		return state;
	};
	const drawingFor = (binding: Binding, state: OgimapState | null, stopped: string | null) =>
		drawingOf(state?.view ?? null, state?.task?.title ?? binding.title, url(binding.port), stopped);

	const boardOf = async (host: OgimapHost, session: string): Promise<readonly BoardShapeRead[] | null> => {
		const board = await readOneBoard(host.board, session, BOARD);
		return board === null ? null : (board.shapes as readonly BoardShapeRead[]);
	};

	const redraw = async (host: OgimapHost, binding: Binding, state: OgimapState | null, create: boolean): Promise<void> => {
		const shapes = create ? null : await boardOf(host, binding.session);
		const onBoard = new Map((shapes ?? []).map((shape) => [shape.id, shape]));
		// No board (a new task, or the map was closed) is drawn whole, from what the map says.
		const fresh = shapes === null;
		const { ops, drawn, placed } = boardOpsOf(drawingFor(binding, state, binding.stopped), fresh ? {} : binding.drawn, fresh ? {} : (binding.placed ?? {}), onBoard);
		if (ops.length === 0) return;
		await host.board.patch({ session: binding.session, board: BOARD, ...(fresh ? { create: true } : {}), ops });
		await put({ ...binding, drawn, placed });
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
			if (bindings.get(input.session)?.stopped === null) throw new Error("This Worker already has an Ogimap task running; ogimapStop it first.");
			// The installed Ogimap must speak the contract this Workers reads.
			const api = await io.ogimap(["--api"], input.checkout);
			const refused = apiRefusalOf(api.output, api.exitCode);
			if (refused !== null) throw new Error(refused);
			const taskFile = await io.writeTask(input.session, { prompt: input.prompt, title: input.title, brief: input.brief });
			const bridge = await io.turns.bridgeCommand(input.session);
			const ran = await io.ogimap([input.checkout, "--port", "0", "--task-file", taskFile, "--agent-cmd", bridge, "--detach"], input.checkout);
			if (ran.exitCode !== 0) throw new Error(`Ogimap did not start: ${ran.output.trim()}`);
			const { port, pid } = JSON.parse(ran.output.trim().split("\n").at(-1) ?? "{}") as { port: number; pid: number };
			const binding: Binding = { session: input.session, checkout: input.checkout, title: input.title, port, pid, drawn: {}, handed: null, stopped: null };
			await put(binding);
			await redraw(host, binding, await stateOf(binding).catch(() => null), true).catch(() => undefined);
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
			await host.board.patch({ session, board: BOARD, ops: [{ op: "set", id: "om-head-standing", fields: { text: `Ogimap stopped: ${stopped.stopped}. The map, code and commits stay.`, color: "brick" } }] }).catch(() => undefined);
			return { text: `Stopped Ogimap for "${binding.title}". Its map, code and commits stay in the checkout.` };
		},
		/** The person's turn ends: their edits on the board go to Ogimap as the draft, and
		 *  the Worker takes the turn. Their own drawn boxes and arrows are cleared, since
		 *  the redrawn map carries them. */
		hand: async (host: OgimapHost, session: string): Promise<{ text: string }> => {
			await load();
			const binding = held(session);
			if (binding.stopped !== null) throw new Error(`Ogimap for "${binding.title}" is stopped; ogimapStart starts it again.`);
			const state = await answering(binding);
			if (state.busy !== null) throw new Error("The Worker has the pen already; wait for its turn to end.");
			if (state.view === null) throw new Error("Ogimap has no map yet; wait for the Worker to draw it.");
			const shapes = (await boardOf(host, session)) ?? [];
			const { edits, consumed } = editsOf(drawingFor(binding, state, null), binding.drawn, shapes);
			const response = await io.fetch(`http://127.0.0.1:${binding.port}/api/turn`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ edits }) });
			if (!response.ok) throw new Error(`Ogimap did not take the turn: ${await response.text()}`);
			if (consumed.length) await host.board.patch({ session, board: BOARD, ops: consumed.map((id) => ({ op: "remove" as const, id })) });
			return { text: edits.length === 0 ? "No edits on the board: the Worker builds the plan as the map shows it." : `Handed ${edits.length} edit${edits.length === 1 ? "" : "s"} on the board to the Worker.` };
		},
		/** One pass: hand any waiting turn to its Worker once, and keep each board in step. */
		tick: async (host: OgimapHost): Promise<void> => {
			await load();
			for (const binding of [...bindings.values()]) {
				if (binding.stopped !== null) continue;
				await handTurn(host, binding).catch(() => undefined);
				let stopped: string | null = null;
				let state: OgimapState | null = null;
				try {
					state = await stateOf(binding);
					if (state === null) stopped = "its server is not running";
				} catch (error) {
					// It answers, in a contract this Workers can't read.
					stopped = (error as Error).message;
				}
				const current = { ...bindings.get(binding.session)!, ...(stopped === null ? {} : { stopped }) };
				if (stopped !== null) await put(current);
				await redraw(host, current, state, false).catch(() => undefined);
			}
		},
	};
};
