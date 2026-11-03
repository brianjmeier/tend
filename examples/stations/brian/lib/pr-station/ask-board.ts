import type { BoardReadAnswer, BoardReadInput } from "tend";

import { HELD_SECTION } from "./memory";

export type BoardRead = (input: BoardReadInput) => Promise<BoardReadAnswer>;

export const askIsDrawn = async (read: BoardRead, session: string): Promise<boolean> => {
	try {
		const answer = await read({ session });
		if (!("boards" in answer)) return true;
		return Object.values(answer.boards).some((board) => "shapes" in board && board.shapes.some((shape) => shape.group === HELD_SECTION.ask));
	} catch (error) {
		console.warn(`[prs] could not read session ${session}'s boards to see whether its ask is drawn: ${String(error)}`);
		return true;
	}
};
