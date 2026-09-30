// asks-rows.ts — what a station draws from the record: a session row's second
// line. Imports asks and a kit type only; safe in a view.

import type { ConversationAsk } from "tend/kit";

import { openAskFrom, shapeOf, wordsOf, type Ask } from "./asks";

/** A session row while an ask of its stands: the state word, whether it is the person's to answer, the question as the hand line, and the shape the row answers in. */
export type RowAsk = { id: string; headline: string; needsYou: boolean; hand: string; ask: ConversationAsk };

export const rowAskOf = (asks: readonly Ask[], sessionId: string | null): RowAsk | null => {
	if (sessionId === null) return null;
	const standing = openAskFrom(asks, sessionId);
	if (standing === null) return null;
	const words = wordsOf(standing);
	return { id: standing.id, headline: words.text, needsYou: words.needsYou, hand: standing.question, ask: shapeOf(standing) };
};
