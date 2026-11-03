import type { BoardPatchInput, BoardReadInput } from "tend";

type Shape = { readonly id: string; readonly kind: string; readonly html?: string; readonly x?: number; readonly y?: number; readonly h?: number };
type Board = { name?: string; revision: number; shapes: Shape[] };
type Op = { readonly op: string; readonly id?: string; readonly name?: string; readonly shape?: Shape };

/** A session's boards as the daemon answers them (`session-boards.ts`): a read
 *  naming a missing board refuses, a read of the session lists what it holds,
 *  and a patch needs `create` exactly when the board is missing. */
export const daemonBoards = (held: Readonly<Record<string, Readonly<Record<string, string>>>> = {}) => {
	const sessions = new Map(Object.entries(held).map(([session, boards]) => [session, new Map(Object.entries(boards).map(([id, name]): [string, Board] => [id, { name, revision: 1, shapes: [] }]))]));
	const patches: BoardPatchInput[] = [];
	const reads: BoardReadInput[] = [];
	let refusal: string | null = null;
	const boardsOf = (session: string) => sessions.get(session) ?? sessions.set(session, new Map()).get(session)!;
	const listed = (session: string): string => [...boardsOf(session)].map(([id, board]) => `${id} ("${board.name}")`).join(", ");
	const read = async (input: BoardReadInput) => {
		reads.push(input);
		const session = input.session!;
		const boards = boardsOf(session);
		if (input.board === undefined) return { boards: Object.fromEntries(boards), owner: { session } };
		const board = boards.get(input.board);
		if (board === undefined) throw new Error(`The session "${session}" holds no board "${input.board}".${boards.size === 0 ? "" : ` Its boards: ${listed(session)}. Pass one of those ids as "board".`}`);
		return { boards: { [input.board]: board }, owner: { session } };
	};
	const patch = async (input: BoardPatchInput) => {
		patches.push(input);
		if (refusal !== null) throw new Error(refusal);
		const session = input.session!;
		const boards = boardsOf(session);
		const standing = boards.get(input.board!);
		if (standing !== undefined && input.create === true) throw new Error(`The session "${session}" already holds a board "${input.board}"; leave out "create" to draw on it, or choose a new id.`);
		if (standing === undefined && input.create !== true) throw new Error(`The session "${session}" holds no board "${input.board}".${boards.size === 0 ? ` and no boards yet; send "create": true to start one.` : ` Its boards: ${listed(session)}. Pass one of those ids as "board", or send "create": true to start a new board.`}`);
		const board = standing ?? { revision: 0, shapes: [] };
		for (const op of input.ops as readonly Op[]) {
			if (op.op === "rename") board.name = op.name!;
			if (op.op === "add") board.shapes = [...board.shapes, op.shape!];
			if (op.op === "replace") board.shapes = board.shapes.map((shape) => (shape.id === op.shape!.id ? op.shape! : shape));
			if (op.op === "remove") board.shapes = board.shapes.filter((shape) => shape.id !== op.id);
		}
		board.revision += 1;
		boards.set(input.board!, board);
		return {};
	};
	return {
		tend: { board: { read, patch } } as never,
		patches,
		reads,
		boardOn: (session: string, board: string): Board | undefined => boardsOf(session).get(board),
		pageOn: (session: string, board: string, page: string): Shape | undefined => boardsOf(session).get(board)?.shapes.find((shape) => shape.id === page),
		move: (session: string, board: string, page: string, to: Partial<Shape>) => {
			const held = boardsOf(session).get(board)!;
			held.shapes = held.shapes.map((shape) => (shape.id === page ? { ...shape, ...to } : shape));
		},
		refuseWith: (reason: string | null) => {
			refusal = reason;
		},
	};
};
