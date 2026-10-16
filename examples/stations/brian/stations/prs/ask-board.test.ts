import { describe, expect, test } from "bun:test";

import { askIsDrawn } from "./ask-board";
import { HELD_SECTION, PR_BOARD } from "./memory";
import { memoryBoard } from "./testing/memory-board";

const ask = { id: "ask", kind: "text", x: 0, y: 0, text: "What I am asking", group: HELD_SECTION.ask } as const;
const why = { id: "why", kind: "text", x: 0, y: 0, text: "Why it did not land", group: HELD_SECTION.why } as const;

describe("whether a worker's ask is drawn", () => {
	test("the ask section's own group is what counts, on any board the session holds", async () => {
		const boards = memoryBoard();
		boards.draw("sess-1", PR_BOARD, [why]);
		await expect(askIsDrawn(boards.board.read, "sess-1")).resolves.toBe(false);
		boards.draw("sess-1", "notes", [ask]);
		await expect(askIsDrawn(boards.board.read, "sess-1")).resolves.toBe(true);
		boards.draw("sess-2", PR_BOARD, []);
		await expect(askIsDrawn(boards.board.read, "sess-2")).resolves.toBe(false);
		boards.draw("sess-3", PR_BOARD, [{ ...ask, id: "ask-2" }, why]);
		await expect(askIsDrawn(boards.board.read, "sess-3")).resolves.toBe(true);
	});

	test("a read that fails, or an answer the ask cannot be read out of, files the ask unchecked — the check never blocks a worker's report", async () => {
		const away = async () => { throw new Error("the daemon is away"); };
		await expect(askIsDrawn(away, "sess-1")).resolves.toBe(true);
		const asPicture = async () => ({ board: PR_BOARD, revision: 1, width: 10, height: 10, mimeType: "image/png" as const, data: "", pages: {} });
		await expect(askIsDrawn(asPicture, "sess-1")).resolves.toBe(true);
	});
});
