import type { ConversationTranscriptRow, GatedCall, Tend } from "tend";

import type { BrianLine } from "./brief";

export type CommentOwner = { session: string; callsign: string | null } | { station: string };
export type CommentsList = Tend["board"]["comments"]["list"];

type Found = { board: string; owner: string; author: string | null; body: string; at: string };
export type CitedComment =
	| { id: string; kind: "found"; comment: Found }
	| { id: string; kind: "missing" }
	| { id: string; kind: "unreadable" };

const COMMENT_ID = /\bbc-[0-9A-Za-z][0-9A-Za-z_-]*/g;
const RECENT_ROWS = 20;
const MAX_CITED = 5;
const SHORTEST_PREFIX = "bc-".length + 8;

const rowText = (row: ConversationTranscriptRow): string =>
	row.item.parts.map((part) => (part.kind === "text" ? part.text : part.kind === "tool" ? JSON.stringify(part.input ?? {}) : "")).join("\n");

/** The comment ids the call names, then those the asker's recent messages name. */
export const citedIdsOf = (call: GatedCall, rows: readonly ConversationTranscriptRow[]): string[] => {
	const texts = [call.subject, JSON.stringify(call.input) ?? "", ...rows.slice(-RECENT_ROWS).map(rowText)];
	const ids = texts.flatMap((text) => [...text.matchAll(COMMENT_ID)].map((match) => match[0]));
	return [...new Set(ids)].slice(0, MAX_CITED);
};

const matches = (cited: string, id: string): boolean => id === cited || (cited.length >= SHORTEST_PREFIX && id.startsWith(cited));

const ownerName = (owner: CommentOwner): string =>
	"station" in owner ? `station ${owner.station}` : owner.callsign === null ? `session ${owner.session}` : `session ${owner.callsign} (${owner.session})`;

const authorName = (author: unknown, owners: readonly CommentOwner[]): string | null => {
	if (author === "user") return null;
	if (typeof author === "object" && author !== null && "station" in author) return `station ${String(author.station)}`;
	const session = typeof author === "object" && author !== null && "session" in author ? String(author.session) : "unknown";
	return ownerName(owners.find((owner) => "session" in owner && owner.session === session) ?? { session, callsign: null });
};

/** Looks each cited id up on the owners' boards, read-only; an owner whose boards cannot be read is skipped. */
export const lookUpCited = async (list: CommentsList | null, owners: readonly CommentOwner[], ids: readonly string[]): Promise<CitedComment[]> => {
	if (ids.length === 0) return [];
	if (list === null) return ids.map((id) => ({ id, kind: "unreadable" }));
	const found = new Map<string, CitedComment>();
	let read = false;
	for (const owner of owners) {
		if (found.size === ids.length) break;
		const address = "station" in owner ? { station: owner.station } : { session: owner.session };
		const answer = await list({ ...address, state: "all" }).catch(() => null);
		if (answer === null) continue;
		read = true;
		for (const [board, { comments }] of Object.entries(answer.boards)) {
			for (const comment of comments) {
				const cited = ids.find((id) => !found.has(id) && matches(id, comment.id));
				if (cited === undefined) continue;
				found.set(cited, { id: comment.id, kind: "found", comment: { board, owner: ownerName(owner), author: authorName(comment.author, owners), body: comment.body, at: comment.sentAt ?? comment.createdAt } });
			}
		}
	}
	return ids.map((id) => found.get(id) ?? (read ? { id, kind: "missing" } : { id, kind: "unreadable" }));
};

/** The tend's comment list when it has one: a tend without boards answers null. */
export const commentsListOf = (tend: unknown): CommentsList | null => {
	const comments: unknown = (tend as { board?: { comments?: unknown } }).board?.comments;
	const list: unknown = typeof comments === "object" && comments !== null && "list" in comments ? comments.list : null;
	return typeof list === "function" ? (input) => (list as CommentsList).call(comments, input) : null;
};

type ListedComment = Awaited<ReturnType<CommentsList>>["boards"][string]["comments"][number];

const elementOf = (board: string, comment: ListedComment): string => {
	const { element, shape } = comment.target;
	const where = element === undefined ? `shape ${JSON.stringify(shape)}` : `element ${JSON.stringify(element.selector)} showing ${JSON.stringify(element.text)}`;
	return `board ${JSON.stringify(board)}, ${where}`;
};

const threadLines = (board: string, comment: ListedComment): BrianLine[] => {
	const on = elementOf(board, comment);
	const lines: BrianLine[] = [];
	let asked: string | null = null;
	for (const entry of [{ author: comment.author, body: comment.body, at: comment.sentAt ?? comment.createdAt }, ...(comment.replies ?? [])]) {
		if (entry.author !== "user") {
			asked = entry.body;
			continue;
		}
		lines.push({ asked, words: entry.body, at: entry.at, on });
		asked = null;
	}
	return lines;
};

/** The person's own comments and replies on the boards a session holds, read-only; boards that cannot be read give none. */
export const personLinesOn = async (list: CommentsList | null, session: string): Promise<BrianLine[]> => {
	if (list === null) return [];
	const answer = await list({ session, state: "all" }).catch(() => null);
	if (answer === null) return [];
	return Object.entries(answer.boards).flatMap(([board, { comments }]) => comments.filter((comment) => comment.state !== "draft").flatMap((comment) => threadLines(board, comment)));
};
