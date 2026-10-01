// memory-board.ts — conversations' boards held in memory, answering `board.read` and `board.patch` the way the daemon does for the ops a widget sends: a test's board. Imports tend.

import type { BoardOp, BoardPatchInput, BoardReadInput, BoardReadAnswer, BoardReadBoard } from "tend";

import type { WidgetBoard } from "./board-widget";

type Board = Extract<BoardReadBoard, { shapes: unknown }>;
type Shape = Board["shapes"][number];

export const memoryBoard = () => {
	const sessions = new Map<string, Map<string, Board>>();
	const patches: BoardPatchInput[] = [];

	const boardsOf = (session: string) => sessions.get(session) ?? sessions.set(session, new Map()).get(session)!;
	const sessionOf = (input: { session?: string }) => {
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
		if (op.op === "rename") return { ...board, name: op.name };
		throw new Error(`the memory board does not draw "${op.op}".`);
	};

	const board: WidgetBoard = {
		read: async (input: BoardReadInput = {}): Promise<BoardReadAnswer> => {
			const session = sessionOf(input);
			const held = boardsOf(session);
			const pageOf = (page: Board): BoardReadBoard => (input.since !== undefined && page.revision <= input.since ? { revision: page.revision, unchanged: true } : page);
			if (input.board !== undefined) {
				const page = held.get(input.board);
				if (page === undefined) throw new Error(`The session "${session}" holds no board "${input.board}".`);
				return { boards: { [input.board]: pageOf(page) }, owner: { session } };
			}
			return { boards: Object.fromEntries([...held].map(([id, page]) => [id, pageOf(page)])), owner: { session } };
		},
		patch: async (input) => {
			patches.push(input);
			const held = boardsOf(sessionOf(input));
			const standing = held.get(input.board);
			if (input.create === true && standing !== undefined) throw new Error(`This conversation already holds a board "${input.board}".`);
			if (input.create !== true && standing === undefined) throw new Error(`This conversation holds no board "${input.board}".`);
			const drawn = input.ops.reduce(apply, standing ?? { revision: 0, shapes: [] });
			held.set(input.board, { ...drawn, revision: drawn.revision + 1 });
			return {};
		},
	};

	return {
		board,
		/** Every patch sent, in order. */
		patches,
		shapesOn: (session: string, id: string): Shape[] => sessions.get(session)?.get(id)?.shapes ?? [],
		nameOf: (session: string, id: string): string | undefined => sessions.get(session)?.get(id)?.name,
		/** A hand that is not the widget's draws or moves on the board. */
		draw: (session: string, id: string, shapes: Shape[]) => { boardsOf(session).set(id, { revision: 1, shapes }); },
	};
};

export type MemoryBoard = ReturnType<typeof memoryBoard>;
