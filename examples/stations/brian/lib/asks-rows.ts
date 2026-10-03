
import type { ConversationAsk } from "tend/kit";

import { openAskFrom, shapeOf, wordsOf, type Ask } from "./asks";

export type RowAsk = { id: string; headline: string; needsYou: boolean; hand: string; ask: ConversationAsk };

export const rowAskOf = (asks: readonly Ask[], sessionId: string | null): RowAsk | null => {
	if (sessionId === null) return null;
	const standing = openAskFrom(asks, sessionId);
	if (standing === null) return null;
	const words = wordsOf(standing);
	return { id: standing.id, headline: words.text, needsYou: words.needsYou, hand: standing.question, ask: shapeOf(standing) };
};
