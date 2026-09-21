// asks-rows.ts — what a context draws from the record: a session row's second
// line and the inbox rows. Imports asks and a kit type only; safe in a view.

import type { ConversationAsk } from "tend/kit";

import { isOpen, isTo, openAskFrom, shapeOf, wordsOf, type Ask } from "./asks";
import { clip, goalTitle } from "./text";

/** A session row while an ask of its stands: the state word, whether it is the person's to answer, the question as the hand line, and the shape the row answers in. */
export type RowAsk = { id: string; headline: string; needsYou: boolean; hand: string; ask: ConversationAsk };

export const rowAskOf = (asks: readonly Ask[], sessionId: string | null): RowAsk | null => {
	if (sessionId === null) return null;
	const standing = openAskFrom(asks, sessionId);
	if (standing === null) return null;
	const words = wordsOf(standing);
	return { id: standing.id, headline: words.text, needsYou: words.needsYou, hand: standing.question, ask: shapeOf(standing) };
};

/** The row as the daemon's inbox takes it (`ContextInboxItem`), spelled here so a view bundle never imports the SDK. */
export type AskInboxRow = {
	id: string;
	kind: "needs";
	title: string;
	what: string;
	at: string;
	unresolved: true;
	reply: { action: string; input: { sessionId: string; requestId: string } };
	target: { kind: "session"; id: string };
};

const WHAT_CLIP = 120;

const clipWhat = (text: string): string => clip(goalTitle(text).trim(), WHAT_CLIP);

/** The open asks to the person from sessions on this board, as `needs` rows the Inbox keeps until they are answered — each with the row's Reply and the asking session as its target. */
export const inboxRowsOf = (asks: readonly Ask[], sessions: readonly { id: string; displayName: string }[]): AskInboxRow[] => {
	const names = new Map(sessions.map((session) => [session.id, session.displayName]));
	return asks
		.filter(isOpen)
		.filter(isTo("you"))
		.flatMap((ask) => {
			if (ask.from.kind !== "session" || !names.has(ask.from.id)) return [];
			return [{
				id: `ask:${ask.id}`,
				kind: "needs" as const,
				title: names.get(ask.from.id)!,
				what: `asks you: ${clipWhat(ask.question)}`,
				at: ask.askedAt,
				unresolved: true,
				reply: { action: "answer", input: { sessionId: ask.from.id, requestId: ask.id } },
				target: { kind: "session" as const, id: ask.from.id },
			}];
		});
};
