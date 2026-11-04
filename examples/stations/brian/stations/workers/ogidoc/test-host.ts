import type { BoardComment, BoardOp, BoardPatchInput, BoardReadInput, ManagedWork } from "tend";

import type { OgidocHost } from "./controller";
import { unescapeText } from "./pages";

type Shape = { id: string; kind: string; x?: number; w?: number; html?: string; drawnBy?: string; [field: string]: unknown };
type Board = { name: string; revision: number; shapes: Shape[]; comments: BoardComment[] };

const escapeText = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Conversation boards as the daemon keeps them, and the person's hand on them: label edits, comments, replies, resolves and deletes. */
export const testHost = () => {
	const boards = new Map<string, Board>();
	const sent: { session: string; body: string; requestId: string }[] = [];
	const keyOf = (session: string, board: string): string => `${session}/${board}`;
	const boardOf = (session: string, board: string): Board => {
		const found = boards.get(keyOf(session, board));
		if (found === undefined) throw new Error(`The session "${session}" holds no board "${board}".`);
		return found;
	};
	let ids = 0;
	const at = "2026-11-04T12:00:00.000Z";
	const apply = (board: Board, op: BoardOp): void => {
		if (op.op === "rename") board.name = op.name;
		if (op.op === "add") board.shapes.push(op.shape as Shape);
		if (op.op === "set") board.shapes = board.shapes.map((shape) => (shape.id === op.id ? { ...shape, ...op.fields } : shape));
		if (op.op === "remove") board.shapes = board.shapes.filter((shape) => shape.id !== op.id);
	};
	const host: OgidocHost = {
		board: {
			read: async (input: BoardReadInput) => {
				const session = input.session!;
				const held = [...boards].filter(([key]) => key.startsWith(`${session}/`)).map(([key, board]) => [key.slice(session.length + 1), board] as const);
				const named = input.board === undefined ? held : held.filter(([id]) => id === input.board);
				return { owner: { session }, boards: Object.fromEntries(named.map(([id, board]) => [id, { name: board.name, revision: board.revision, shapes: structuredClone(board.shapes) as never }])) };
			},
			patch: async (input: BoardPatchInput) => {
				const key = keyOf(input.session!, input.board);
				if (input.create === true) {
					if (boards.has(key)) throw new Error(`The board "${input.board}" exists.`);
					boards.set(key, { name: input.board, revision: 0, shapes: [], comments: [] });
				}
				const board = boardOf(input.session!, input.board);
				if (input.expectedRevision !== undefined && input.expectedRevision !== board.revision) throw new Error(`The board moved to revision ${board.revision}.`);
				for (const op of input.ops) apply(board, op);
				board.revision += 1;
				return {};
			},
			comments: {
				list: async ({ session, board }) => {
					const held = boardOf(session, board);
					return { owner: { session }, boards: { [board]: { revision: held.revision, comments: structuredClone(held.comments) } } };
				},
				reply: async ({ session, board, comment, body }) => {
					const found = boardOf(session, board).comments.find((candidate) => candidate.id === comment)!;
					found.replies = [...(found.replies ?? []), { author: { station: "workers" }, body, at }];
				},
				resolve: async ({ session, board, comment }) => {
					const found = boardOf(session, board).comments.find((candidate) => candidate.id === comment)!;
					Object.assign(found, { state: "resolved", resolvedAt: at, resolvedBy: { station: "workers" } });
				},
			},
		},
		manage: <T>(start: () => ManagedWork<T>): Promise<T> => start().result,
		send: async (session: string, body: string, requestId: string) => {
			sent.push({ session, body, requestId });
		},
	};
	const page = (session: string, board: string, id: string): Shape | undefined => boards.get(keyOf(session, board))?.shapes.find((shape) => shape.id === id);
	const touch = (session: string, board: string, change: (held: Board) => void): void => {
		const held = boardOf(session, board);
		change(held);
		held.revision += 1;
	};
	return {
		host,
		sent,
		board: (session: string, board: string): Board | undefined => boards.get(keyOf(session, board)),
		page,
		leaf: (session: string, board: string, id: string, leaf: string): string | undefined => {
			const html = page(session, board, id)?.html ?? "";
			const match = new RegExp(`id="${leaf}">([^<]*)<`).exec(html);
			return match === null ? undefined : unescapeText(match[1]!);
		},
		editLeaf: (session: string, board: string, id: string, leaf: string, after: string) => touch(session, board, (held) => {
			held.shapes = held.shapes.map((shape) => shape.id !== id ? shape : { ...shape, html: shape.html!.replace(new RegExp(`(id="${leaf}">)[^<]*(<)`), `$1${escapeText(after)}$2`) });
			held.comments.push({ id: `edit-${ids += 1}`, author: "user", state: "draft", body: `Edited #${leaf}.`, target: { shape: id, at: { x: 0, y: 0 } }, revision: held.revision, createdAt: at, edited: { selector: `#${leaf}`, before: "", after } });
		}),
		comment: (session: string, board: string, id: string, leaf: string, body: string): string => {
			const comment = `c-${ids += 1}`;
			touch(session, board, (held) => {
				held.comments.push({ id: comment, author: "user", state: "sent", body, to: session, sentAt: at, target: { shape: id, element: { selector: `#${leaf}`, text: "" }, at: { x: 0, y: 0 } }, revision: held.revision, createdAt: at });
			});
			return comment;
		},
		sendDrafts: (session: string, board: string) => touch(session, board, (held) => {
			for (const comment of held.comments) if (comment.state === "draft") Object.assign(comment, { state: "sent", to: session, sentAt: at });
		}),
		replyAsPerson: (session: string, board: string, comment: string, body: string) => touch(session, board, (held) => {
			const found = held.comments.find((candidate) => candidate.id === comment)!;
			found.replies = [...(found.replies ?? []), { author: "user", body, at }];
		}),
		resolveAsPerson: (session: string, board: string, comment: string) => touch(session, board, (held) => {
			Object.assign(held.comments.find((candidate) => candidate.id === comment)!, { state: "resolved", resolvedAt: at, resolvedBy: "user" });
		}),
		removePage: (session: string, board: string, id: string) => touch(session, board, (held) => {
			held.shapes = held.shapes.filter((shape) => shape.id !== id);
		}),
		commentOn: (session: string, board: string, comment: string): BoardComment | undefined => boards.get(keyOf(session, board))?.comments.find((candidate) => candidate.id === comment),
	};
};
