// memory-board.ts — conversations' boards held in memory, answering `board.read` and `board.patch` the way the daemon does for the ops the monitor sends: a test's board. Imports tend, checks.

import type { BoardOp, BoardPatchInput, BoardReadBoard } from "tend";

import type { MonitorBoard } from "../checks";

type Board = Extract<BoardReadBoard, { shapes: unknown }>;
type Shape = Board["shapes"][number];

export const memoryBoard = () => {
	const sessions = new Map<string, Map<string, Board>>();
	const patches: BoardPatchInput[] = [];

	const boardsOf = (session: string) => sessions.get(session) ?? sessions.set(session, new Map()).get(session)!;
	const sessionOf = (input: BoardPatchInput) => {
		if (input.session === undefined) throw new Error("A station names the session whose board it draws on.");
		return input.session;
	};

	const apply = (board: Board, op: BoardOp): Board => {
		if (op.op === "add") {
			if (board.shapes.some((shape) => shape.id === op.shape.id)) throw new Error(`the board already holds a shape "${op.shape.id}".`);
			return { ...board, shapes: [...board.shapes, op.shape] };
		}
		if (op.op === "set") {
			if (!board.shapes.some((shape) => shape.id === op.id)) throw new Error(`the board holds no shape "${op.id}".`);
			return { ...board, shapes: board.shapes.map((shape) => (shape.id === op.id ? ({ ...shape, ...op.fields } as Shape) : shape)) };
		}
		if (op.op === "remove") {
			if (!board.shapes.some((shape) => shape.id === op.id)) throw new Error(`the board holds no shape "${op.id}".`);
			return { ...board, shapes: board.shapes.filter((shape) => shape.id !== op.id) };
		}
		if (op.op === "rename") return { ...board, name: op.name };
		throw new Error(`the memory board does not draw "${op.op}".`);
	};

	const board: MonitorBoard = {
		patch: async (input) => {
			const held = boardsOf(sessionOf(input));
			const standing = held.get(input.board);
			if (input.create === true && standing !== undefined) throw new Error(`This conversation already holds a board "${input.board}".`);
			if (input.create !== true && standing === undefined) throw new Error(`This conversation holds no board "${input.board}".`);
			const drawn = input.ops.reduce(apply, standing ?? { revision: 0, shapes: [] });
			held.set(input.board, { ...drawn, revision: drawn.revision + 1 });
			patches.push(input);
			return {};
		},
		read: async (input) => {
			if (input?.session === undefined) throw new Error("A station names the session whose boards it reads.");
			return { boards: Object.fromEntries(sessions.get(input.session) ?? []), owner: { session: input.session } };
		},
	};

	return {
		board,
		/** Every patch the board took, in order; a refused one changes nothing and is not among them. */
		patches,
		shapesOn: (session: string, id: string): Shape[] => sessions.get(session)?.get(id)?.shapes ?? [],
		nameOf: (session: string, id: string): string | undefined => sessions.get(session)?.get(id)?.name,
		/** A hand that is not the monitor's draws on the board. */
		draw: (session: string, id: string, shapes: Shape[]) => { boardsOf(session).set(id, { revision: 1, shapes }); },
	};
};

export type MemoryBoard = ReturnType<typeof memoryBoard>;
