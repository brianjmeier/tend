import type { ActionCaller, ConversationTranscriptRow, Tend } from "tend";

import { findOrCreateSession } from "./find-or-create-session";

export type HandKind = "user" | "agent";

export type Hand = { kind: HandKind; said: (text: string) => string };

export type Subject = { label: string; names: readonly string[]; reserved: string | null };

export type LeadSpec = { station: string; name: string; ref: string; actions: readonly string[]; brief: string };

type Worn = { id: string; refs?: readonly { kind: string }[] };

type Reader = { transcript(input: { id: string }): Promise<{ items: readonly ConversationTranscriptRow[] }> };

const MAIL = "[tend mail]";

const BOARD_TOOLS = ["board.patch", "board.read", "board.comments.list", "board.comments.reply", "board.comments.resolve"] as const;

export const BOARD_HELPERS = [
	"boardPlace", "boardTable", "boardFlowchart", "boardFlowchartSource", "boardFlowchartRevise",
	"boardMermaid", "boardMermaidSource", "boardMermaidRevise",
] as const;

const textOf = (row: ConversationTranscriptRow): string =>
	row.item.parts.flatMap((part) => (part.kind === "text" ? [part.text] : [])).join("\n");

export const lastWordOf = (items: readonly ConversationTranscriptRow[], brief: string): string | null =>
	items.filter((row) => row.item.role === "user").map(textOf).filter((text) => !text.startsWith(MAIL) && text !== brief).at(-1) ?? null;

const escaped = (name: string): string => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const namesSubject = (word: string, names: readonly string[]): boolean =>
	names.some((name) => name.trim() !== "" && new RegExp(`(?<![\\w-])${escaped(name)}(?![\\w-])`, "i").test(word));

export const viaOf = (name: string): string => `(via ${name})`;

export const handOn = (subject: Subject, word: string | null, name: string): Hand => {
	if (word === null || !namesSubject(word, subject.names)) throw new Error(`Brian has not named ${subject.label} in his newest message to you: act on it only when he names it.`);
	if (subject.reserved !== null) {
		const reserved = subject.reserved;
		return { kind: "agent", said: () => { throw new Error(reserved); } };
	}
	return { kind: "user", said: (text) => `${viaOf(name)} ${text}` };
};

const sameHand = (kind: HandKind): Hand => ({ kind, said: (text) => text });

type Called = { caller: ActionCaller; sessions: readonly Worn[] };

const asPersonCtx = <C extends Called,>(ctx: C): C => ({ ...ctx, caller: { kind: "user" } });

export const createLead = (spec: LeadSpec) => {
	const isLead = (session: Worn): boolean => session.refs?.some((ref) => ref.kind === spec.ref) ?? false;
	const leadOf = (caller: ActionCaller, sessions: readonly Worn[]): string | null =>
		caller.kind === "agent" && sessions.some((session) => session.id === caller.sessionId && isLead(session)) ? caller.sessionId : null;
	const handOfLead = async (sessions: Reader, lead: string, subject: Subject): Promise<Hand> => {
		const { items } = await sessions.transcript({ id: lead });
		return handOn(subject, lastWordOf(items, spec.brief), spec.name);
	};
	return {
		spec,
		isLead,
		leadOf,
		refs: () => [{ kind: spec.ref, id: "lead" }],
		grants: (sessionId: string) => [
			{ operations: [...spec.actions, ...BOARD_HELPERS].map((action) => `actions.${spec.station}.${action}`), resources: ["@action"] },
			{ operations: ["sessions.draw", "sessions.messages", "sessions.await"], resources: [sessionId] },
			{ operations: ["sessions.await"], resources: ["@tool"] },
			{ operations: [...BOARD_TOOLS], resources: ["@tool", sessionId] },
		],
		hand: async (sessions: Reader, caller: ActionCaller, onBoard: readonly Worn[], subject: () => Subject, own: HandKind): Promise<Hand> => {
			const lead = leadOf(caller, onBoard);
			return lead === null ? sameHand(own) : handOfLead(sessions, lead, subject());
		},
		press: <T extends { sessions: Reader }, I, C extends Called, R>(
			run: (tend: T, input: I, ctx: C) => R,
			subjectOf: (input: I, ctx: C) => Subject | Promise<Subject>,
			words: (input: I, say: (text: string) => string) => I = (input) => input,
		) => async (tend: T, input: I, ctx: C): Promise<Awaited<R>> => {
			const lead = leadOf(ctx.caller, ctx.sessions);
			if (lead === null) return await run(tend, input, ctx);
			const hand = await handOfLead(tend.sessions, lead, await subjectOf(input, ctx));
			return await run(tend, words(input, hand.said), hand.kind === "user" ? asPersonCtx(ctx) : ctx);
		},
		asPerson: <T, I, C extends Called, R>(run: (tend: T, input: I, ctx: C) => R) => (tend: T, input: I, ctx: C): R =>
			run(tend, input, leadOf(ctx.caller, ctx.sessions) === null ? ctx : asPersonCtx(ctx)),
		open: async (tend: Pick<Tend, "sessions">, onBoard: readonly Worn[]): Promise<{ sessionId: string }> => {
			const standing = onBoard.find(isLead);
			const provided = await findOrCreateSession(tend.sessions, standing?.id ?? null, () =>
				tend.sessions.spawn({ displayName: spec.name, refs: [{ kind: spec.ref, id: "lead" }], conversation: { prompt: spec.brief } }));
			return { sessionId: provided.id };
		},
	};
};

export type Lead = ReturnType<typeof createLead>;

export const pageInput = {
	read: { type: "string", enum: ["recent", "older", "newer", "content"] as const, optional: true, description: "The transcript page: recent (the default), older or newer with its cursor, or content for one oversized item." },
	cursor: { type: "string", optional: true, description: "The older or newer page cursor." },
	contentId: { type: "string", optional: true, description: "The content id for an exact oversized item read." },
	offset: { type: "number", optional: true, description: "Byte offset in an exact content read." },
} as const;

export type Page = { read?: "recent" | "older" | "newer" | "content"; cursor?: string; contentId?: string; offset?: number };

export const readSession = async (tend: Pick<Tend, "sessions" | "board">, sessionId: string, page: Page) => {
	if (page.read === "content") {
		if (page.contentId === undefined) throw new Error("An exact transcript read needs its content id.");
		return { content: await tend.sessions.transcript({ id: sessionId, read: "content", contentId: page.contentId, ...(page.offset === undefined ? {} : { offset: page.offset }) }) };
	}
	const boards = await tend.board.read({ session: sessionId });
	const board = "boards" in boards ? boards.boards : {};
	if (page.read === "older" || page.read === "newer") {
		if (page.cursor === undefined) throw new Error("A transcript page read needs its cursor.");
		return { boards: board, transcript: await tend.sessions.transcript({ id: sessionId, read: page.read, cursor: page.cursor }) };
	}
	return { boards: board, transcript: await tend.sessions.transcript({ id: sessionId }) };
};

export type BriefParts = { station: string; name: string; who: string; reads: readonly string[]; presses: readonly string[]; rules: readonly string[] };

export const leadBriefOf = (parts: BriefParts): string => [
	`You are Brian's ${parts.name}: the one agent with the whole view of ${parts.who}. Your goal is to help him finish and close as much of it as he can.`,
	"",
	"Read before you speak:",
	...parts.reads.map((line) => `- ${line}`),
	"",
	"Show the wider picture on your own board: keep one board that maps the work — what needs him, what runs, what waits and why — and update it as things move. Draw with the board helpers (`boardTable`, `boardFlowchart`, `boardMermaid`, `boardPlace`) or `board.patch`, and read his comments there.",
	"",
	"Prioritize: when you start, and whenever Brian asks, propose an order to finish the work, one line each on why. If you cannot tell what he values most today, ask him which rule to use — quickest to finish first, oldest first, what unblocks others first, or his own — and keep his rule for this conversation.",
	"",
	"Act only when Brian tells you to, and only on what he names in his newest message. Each press is the same one his own hand makes on the page:",
	...parts.presses.map((line) => `- ${line}`),
	"A press on something he did not name is refused; say so, say which one you think he means, and ask him. Never route around a refusal.",
	...parts.rules,
	"After each press, say in one line what you did and what it waits on next.",
	"",
	"Never use gh, git or a shell to change anything: every act goes through the presses above.",
].join("\n");
