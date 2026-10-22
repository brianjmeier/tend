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

const recordWith = (asks: (Omit<Ask, "askedAt" | "answer" | "movedTo"> & { askedAt?: string })[]) => {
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
	const world = { record, raise: board.raise, station: "workers", title: "Workers", requestFor: async () => null };
	expect(await moveOpenAsks({ ...world, sessions: [heldSession("sess-1", board.asks())] })).toEqual([{ from: "ask:a", to: "ask:core-1" }]);
	expect(board.asks().map((moved) => [moved.raisedBy, moved.context, moved.wait, moved.questions.map((question) => [question.question, question.options])])).toEqual([[
		{ kind: "station", stationId: "workers" },
		"Moved from Workers' earlier question.",
		{ waits: true },
		[["Which database?", [{ label: "Postgres", consequence: "Moved without a stated outcome." }, { label: "SQLite", consequence: "Moved without a stated outcome." }]]],
	]]);
	expect(record.find("ask:a")?.movedTo).toBe("ask:core-1");
	expect(record.openAsks()).toEqual([]);
	expect(await moveOpenAsks({ ...world, sessions: [heldSession("sess-1", board.asks())] })).toEqual([]);
	expect(board.asks()).toHaveLength(1);
});

test("a confirm moves as Yes and No, a reply as a question with no options; what a board question cannot hold goes into its reason, not away", async () => {
	const long = "q".repeat(900);
	const record = recordWith([ask("ask:c", { kind: "confirm", options: [] }), ask("ask:t", { kind: "text", options: [], question: long }), ask("ask:s", { kind: "select", options: ["a", "b", "c", "d", "e", "f", "g", "h"] })]);
	const board = sessionBoard("workers");
	await moveOpenAsks({ record, raise: board.raise, station: "workers", title: "Workers", requestFor: async () => null, sessions: [heldSession("sess-1", board.asks())] });
	const [confirm, text, select] = board.asks();
	expect(confirm!.questions[0]!.options.map((option) => option.label)).toEqual(["Yes", "No"]);
	expect(text!.questions[0]!.options).toEqual([]);
	expect(text!.questions[0]!.question).toHaveLength(600);
	expect(text!.context.startsWith("Moved from Workers' earlier question. The question went on: ")).toBe(true);
	expect(text!.context.length).toBeLessThanOrEqual(600);
	expect(select!.questions[0]!.options.map((option) => option.label)).toEqual(["a", "b", "c", "d", "e", "f"]);
	expect(select!.context).toBe("Moved from Workers' earlier question. Further options: g; h.");
});

test("a question the station keeps its own words for is moved in them: the staged replacement rebuilds its confirm whole", async () => {
	const record = recordWith([ask("ask:r", { kind: "confirm", options: [] })]);
	const board = sessionBoard("workers");
	await moveOpenAsks({ record, raise: board.raise, station: "workers", title: "Workers", requestFor: async () => ({ context: "Replacing station workers: Two. 3 files, aaa → bbb.", questions: [{ question: "Replace workers with this version?", options: [{ label: "Yes", consequence: "Lands" }, { label: "No", consequence: "Nothing changes." }] }], waits: true }), sessions: [heldSession("sess-1", board.asks())] });
	expect(board.asks()[0]!.context).toBe("Replacing station workers: Two. 3 files, aaa → bbb.");
	expect(board.asks()[0]!.questions[0]!.question).toBe("Replace workers with this version?");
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
	expect(await moveOpenAsks({ record, raise: board.raise, station: "workers", title: "Workers", requestFor: async () => null, sessions: [heldSession("sess-1", board.asks())] })).toEqual([]);
	expect(board.asks()).toEqual([]);
	expect(record.openAsks().map((open) => open.id)).toEqual(["ask:gone", "ask:ticket", "ask:slack"]);
});

test("a move that raised its question and was answered before the restart finds the answered question instead of asking again", async () => {
	const record = recordWith([ask("ask:a")]);
	const board = sessionBoard("workers");
	await board.raise("sess-1", { context: "Moved from Workers' earlier question.", questions: [{ question: "Which database?", options: [{ label: "Postgres", consequence: "Moved without a stated outcome." }, { label: "SQLite", consequence: "Moved without a stated outcome." }] }], waits: true });
	board.answer("ask:core-1", ["SQLite"], { kind: "person" });
	expect(await moveOpenAsks({ record, raise: board.raise, station: "workers", title: "Workers", requestFor: async () => null, sessions: [heldSession("sess-1", board.asks())] })).toEqual([{ from: "ask:a", to: "ask:core-1" }]);
	expect(board.asks()).toHaveLength(1);
});

test("a move that raised its question but died before marking the record finds its question again instead of asking twice", async () => {
	const record = recordWith([ask("ask:a")]);
	const board = sessionBoard("workers");
	await board.raise("sess-1", { context: "Moved from Workers' earlier question.", questions: [{ question: "Which database?", options: [{ label: "Postgres", consequence: "Postgres" }] }], waits: true });
	expect(await moveOpenAsks({ record, raise: board.raise, station: "workers", title: "Workers", requestFor: async () => null, sessions: [heldSession("sess-1", board.asks())] })).toEqual([{ from: "ask:a", to: "ask:core-1" }]);
	expect(board.asks()).toHaveLength(1);
});

test("an answered board question raised before the record's ask is an earlier question and is not taken for its move", async () => {
	const record = recordWith([{ ...ask("ask:a"), askedAt: "2026-10-22T00:00:00.000Z" }]);
	const board = sessionBoard("workers");
	await board.raise("sess-1", { context: "Moved from Workers' earlier question.", questions: [{ question: "Which database?", options: [{ label: "Postgres", consequence: "Moved without a stated outcome." }, { label: "SQLite", consequence: "Moved without a stated outcome." }] }], waits: true });
	board.answer("ask:core-1", ["SQLite"], { kind: "person" });
	expect(await moveOpenAsks({ record, raise: board.raise, station: "workers", title: "Workers", requestFor: async () => null, sessions: [heldSession("sess-1", board.asks())] })).toEqual([{ from: "ask:a", to: "ask:core-2" }]);
	expect(board.asks()).toHaveLength(2);
});
