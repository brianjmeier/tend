import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { sessionBoard, heldSession } from "../testing/session-board";
import type { Ask } from "./asks";
import { moveOpenAsks } from "./asks-move";
import { asksRecord } from "./asks-record";

const garbage: string[] = [];
afterEach(() => {
	for (const path of garbage.splice(0)) rmSync(path, { recursive: true, force: true });
});

let tick = 0;
const clock = () => new Date(Date.UTC(2026, 9, 21, 12, tick++)).toISOString();

const recordWith = (asks: Omit<Ask, "askedAt" | "answer" | "movedTo">[]) => {
	const directory = mkdtempSync(join(tmpdir(), "tend-asks-move-"));
	garbage.push(directory);
	const record = asksRecord({ path: join(directory, "asks.json"), now: clock });
	for (const ask of asks) record.open(ask);
	return record;
};

const ask = (id: string, over: Partial<Ask> = {}): Omit<Ask, "askedAt" | "answer" | "movedTo"> => ({
	id, from: { kind: "session", id: "sess-1" }, about: null, to: { kind: "you" }, question: "Which database?", kind: "select", options: ["Postgres", "SQLite"], ...over,
});

test("an open question to the person from a session on the board moves onto that session's board once: its words, its options as labels, waiting, and the record marks where it went", async () => {
	const record = recordWith([ask("ask:a")]);
	const board = sessionBoard("workers");
	const world = { record, raise: board.raise, station: "workers", title: "Workers" };
	expect(await moveOpenAsks({ ...world, sessions: [heldSession("sess-1", board.asks())] })).toEqual([{ from: "ask:a", to: "ask:core-1" }]);
	expect(board.asks().map((moved) => [moved.raisedBy, moved.context, moved.wait, moved.questions.map((question) => [question.question, question.options])])).toEqual([[
		{ kind: "station", stationId: "workers" },
		"Moved from Workers's earlier question.",
		{ waits: true },
		[["Which database?", [{ label: "Postgres", consequence: "Postgres" }, { label: "SQLite", consequence: "SQLite" }]]],
	]]);
	expect(record.find("ask:a")?.movedTo).toBe("ask:core-1");
	expect(record.openAsks()).toEqual([]);
	expect(await moveOpenAsks({ ...world, sessions: [heldSession("sess-1", board.asks())] })).toEqual([]);
	expect(board.asks()).toHaveLength(1);
});

test("a confirm moves as Yes and No, a reply as a question with no options, and a long question is cut to what a board question holds", async () => {
	const record = recordWith([ask("ask:c", { kind: "confirm", options: [] }), ask("ask:t", { kind: "text", options: [], question: "q".repeat(900) })]);
	const board = sessionBoard("workers");
	await moveOpenAsks({ record, raise: board.raise, station: "workers", title: "Workers", sessions: [heldSession("sess-1", board.asks())] });
	const [confirm, text] = board.asks();
	expect(confirm!.questions[0]!.options.map((option) => option.label)).toEqual(["Yes", "No"]);
	expect(text!.questions[0]!.options).toEqual([]);
	expect(text!.questions[0]!.question).toHaveLength(600);
});

test("an ask from a session that is gone, one to a ticket or a thread, and an answered one are left in the record untouched", async () => {
	const record = recordWith([
		ask("ask:gone", { from: { kind: "session", id: "sess-gone" } }),
		ask("ask:ticket", { to: { kind: "ticket", id: "THE-1" }, kind: "text", options: [] }),
		ask("ask:slack", { to: { kind: "slack", channel: "#product", thread: "1.2" }, kind: "text", options: [] }),
		ask("ask:done", { kind: "text", options: [] }),
	]);
	record.settle("ask:done", { by: { kind: "you" }, value: "Postgres", confirmed: null });
	const board = sessionBoard("workers");
	expect(await moveOpenAsks({ record, raise: board.raise, station: "workers", title: "Workers", sessions: [heldSession("sess-1", board.asks())] })).toEqual([]);
	expect(board.asks()).toEqual([]);
	expect(record.openAsks().map((open) => open.id)).toEqual(["ask:gone", "ask:ticket", "ask:slack"]);
});

test("a move that raised its question but died before marking the record finds its question again instead of asking twice", async () => {
	const record = recordWith([ask("ask:a")]);
	const board = sessionBoard("workers");
	await board.raise("sess-1", { context: "Moved from Workers's earlier question.", questions: [{ question: "Which database?", options: [{ label: "Postgres", consequence: "Postgres" }] }], waits: true });
	expect(await moveOpenAsks({ record, raise: board.raise, station: "workers", title: "Workers", sessions: [heldSession("sess-1", board.asks())] })).toEqual([{ from: "ask:a", to: "ask:core-1" }]);
	expect(board.asks()).toHaveLength(1);
});
