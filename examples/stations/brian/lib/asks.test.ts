import { agentCaller } from "tend/testing";
import { stationIoFixture } from "../testing/station-io";

import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ActionProps, AskAnswerer, SessionAsk, Tend } from "tend";

import { CONFIRMED_ANSWER, answerText, confirmedAsk, decodeAsk, requestIdOf, responseOf, shapeOf, shortDigest, wordsOf, type Ask } from "./asks";
import { ASK_THE_PERSON, answerIn, askActions, coreValuesOf, responseIn, settleAndDeliver, type AnswerInput, type AskInput } from "./asks-actions";
import { asksRecord } from "./asks-record";
import { rowAskOf } from "./asks-rows";

const garbage: string[] = [];
afterEach(() => {
	for (const path of garbage.splice(0)) rmSync(path, { recursive: true, force: true });
});
const temp = (): string => {
	const path = mkdtempSync(join(tmpdir(), "tend-asks-"));
	garbage.push(path);
	return path;
};

let tick = 0;
const clock = () => new Date(Date.UTC(2026, 8, 15, 12, tick++)).toISOString();

const record = () => asksRecord({ path: join(temp(), "asks.json"), now: clock });

const worker = { kind: "session" as const, id: "sess-builder" };

const ask = (overrides: Partial<Ask> = {}): Omit<Ask, "askedAt" | "answer" | "movedTo"> => ({
	id: "ask:1",
	from: worker,
	about: { kind: "ticket", id: "THE-1" },
	to: { kind: "you" },
	question: "Split the migration into two PRs?",
	kind: "confirm",
	options: [],
	...overrides,
});

const mailbox = (unreachable: readonly string[] = []) => {
	const sent: { id: string; body: string }[] = [];
	return {
		sent,
		send: async (input: { id: string; body: string }) => {
			if (unreachable.includes(input.id)) throw new Error(`The conversation "${input.id}" is not on the board.`);
			sent.push(input);
		},
	};
};

describe("what the record says → what the row reads", () => {
	test("an ask on a ticket or a thread is a wait with the place in the word; an ask to Brian is the board's, never the row's", () => {
		const record1 = record();
		const toYou = record1.open(ask());
		const onTicket = record1.open(ask({ id: "ask:2", from: { kind: "session", id: "sess-spec" }, to: { kind: "ticket", id: "THE-1" }, kind: "text" }));
		const inThread = record1.open(ask({ id: "ask:3", from: { kind: "session", id: "sess-other" }, to: { kind: "slack", channel: "#product", thread: "1726400000.000100" }, kind: "text" }));
		expect(wordsOf(toYou)).toEqual({ text: "Asks you", needsYou: true });
		expect(wordsOf(onTicket)).toEqual({ text: "Asked on THE-1", needsYou: false });
		expect(wordsOf(inThread)).toEqual({ text: "Asked #product", needsYou: false });
		expect(rowAskOf(record1.openAsks(), "sess-builder")).toBeNull();
		expect(rowAskOf(record1.openAsks(), "sess-spec")).toMatchObject({ id: "ask:2", headline: "Asked on THE-1", needsYou: false });
		expect(rowAskOf(record1.openAsks(), "sess-nobody")).toBeNull();
	});

	test("an outside wait stays on the row beside an ask to Brian that waits on the board", () => {
		const record1 = record();
		const wait = record1.open(ask({ id: "ask:older", to: { kind: "slack", channel: "#product", thread: "1.2" }, kind: "text", askedAt: "2026-09-21T12:00:00Z" }));
		record1.open(ask({ id: "ask:newer", kind: "text", askedAt: "2026-09-21T12:01:00Z" }));
		expect(rowAskOf(record1.openAsks(), "sess-builder")).toMatchObject({ id: wait.id, needsYou: false });
	});

	test("a confirm stands on the row as a Yes/No select, a select as its options, text as a reply; the record's id is the request the answer names", () => {
		expect(shapeOf(ask())).toEqual({ requestId: "ask:1", kind: "select", options: [{ value: "Yes", label: "Yes" }, { value: "No", label: "No" }] });
		expect(shapeOf(ask({ kind: "select", options: ["Squash", "Rebase"] }))).toEqual({ requestId: "ask:1", kind: "select", options: [{ value: "Squash", label: "Squash" }, { value: "Rebase", label: "Rebase" }] });
		expect(shapeOf(ask({ kind: "text" }))).toEqual({ requestId: "ask:1", kind: "text" });
		expect(responseOf(ask(), { value: "Yes" })).toEqual({ value: null, confirmed: true });
		expect(responseOf(ask(), { confirmed: false })).toEqual({ value: null, confirmed: false });
		expect(() => responseOf(ask(), { value: "Maybe" })).toThrow("Yes or No");
		expect(responseOf(ask({ kind: "select", options: ["Squash", "Rebase"] }), { value: "Rebase" })).toEqual({ value: "Rebase", confirmed: null });
		expect(() => responseOf(ask({ kind: "select", options: ["Squash", "Rebase"] }), { value: "Merge" })).toThrow("Squash, Rebase");
		expect(responseOf(ask({ kind: "text" }), { value: "Keep one PR." })).toEqual({ value: "Keep one PR.", confirmed: null });
		expect(() => responseOf(ask({ kind: "text" }), { confirmed: true })).toThrow("words");
	});
});

describe("the record", () => {
	test("a landing verb's ask, in Brian's words: gone from the board, another's, still open, refused — or the confirmed ask; the request id and the short digest are spelled once", () => {
		const words = { again: "promote", refused: 'promoting node "research"', fresh: "promote" };
		const asked = (over: Partial<SessionAsk> = {}): SessionAsk => ({
			id: "ask:1", askedAt: "2026-09-15T12:00:00.000Z", raisedBy: { kind: "station", stationId: "workers" }, context: "c",
			questions: [{ question: "Promote?", options: [], answer: { kind: "words" } }], wait: { waits: true }, answer: null, ...over,
		});
		const answered = (values: string[], by: AskAnswerer = { kind: "person" }): SessionAsk["answer"] =>
			({ at: "2026-09-15T12:01:00.000Z", by, values, delivery: { kind: "delivered", at: "2026-09-15T12:01:01.000Z" } });
		expect(() => confirmedAsk([], "workers", "ask:1", words)).toThrow('Ask "ask:1" is gone from the board; promote again.');
		expect(() => confirmedAsk([asked({ raisedBy: { kind: "agent" } })], "workers", "ask:1", words)).toThrow('Ask "ask:1" was not raised by workers.');
		expect(() => confirmedAsk([asked()], "workers", "ask:1", words)).toThrow('Ask "ask:1" is still open: the person has not pressed. End your turn and wait for their mail.');
		expect(() => confirmedAsk([asked({ answer: answered(["No"]) })], "workers", "ask:1", words)).toThrow('The person refused promoting node "research" (ask ask:1). Say so and stop; a new attempt is a new promote and a new ask.');
		expect(() => confirmedAsk([asked({ answer: answered([CONFIRMED_ANSWER], { kind: "session", sessionId: "lead", name: "Lead" }) })], "workers", "ask:1", words)).toThrow("The person refused");
		expect(confirmedAsk([asked({ answer: answered([CONFIRMED_ANSWER]) })], "workers", "ask:1", words).answer.values).toEqual(["Yes"]);
		expect(requestIdOf("replace", "ask:1a.b")).toBe("replace-1ab");
		expect(shortDigest("a".repeat(64))).toBe("a".repeat(12));
	});

	test("an ask marked moved is no longer open and names the board question that took its place; an older file reads as never moved", () => {
		const path = join(temp(), "asks.json");
		const first = asksRecord({ path, now: clock });
		first.open(ask());
		first.open(ask({ id: "ask:2", to: { kind: "ticket", id: "THE-1" }, kind: "text" }));
		expect(first.openTo("you").map((each) => each.id)).toEqual(["ask:1"]);
		first.moved("ask:1", "ask:core-1");
		const reloaded = asksRecord({ path, now: clock });
		expect(reloaded.openAsks().map((each) => each.id)).toEqual(["ask:2"]);
		expect(reloaded.openTo("you")).toEqual([]);
		expect(reloaded.movedFrom("ask:core-1")?.id).toBe("ask:1");
		expect(reloaded.find("ask:1")?.movedTo).toBe("ask:core-1");
		const older = JSON.parse(readFileSync(path, "utf8")) as { version: number; asks: Record<string, unknown>[] };
		writeFileSync(path, JSON.stringify({ version: 1, asks: older.asks.map(({ movedTo: _movedTo, ...rest }) => rest) }));
		expect(asksRecord({ path, now: clock }).openAsks().map((each) => each.id)).toEqual(["ask:1", "ask:2"]);
	});

	test("an answer survives a reload, and a second answer to a settled ask is refused with the accepted one — the same answer again is simply the standing one", () => {
		const path = join(temp(), "asks.json");
		asksRecord({ path, now: clock }).open(ask());
		const later = asksRecord({ path, now: clock });
		later.settle("ask:1", { by: { kind: "you" }, value: null, confirmed: true });
		const reloaded = asksRecord({ path, now: clock });
		expect(reloaded.find("ask:1")?.answer).toMatchObject({ by: { kind: "you" }, confirmed: true, deliveredAt: null });
		expect(reloaded.openAsks()).toEqual([]);
		expect(() => reloaded.settle("ask:1", { by: { kind: "you" }, value: null, confirmed: false })).toThrow("already answered: Yes");
		expect(reloaded.settle("ask:1", { by: { kind: "you" }, value: null, confirmed: true }).answer?.confirmed).toBe(true);
	});

	test("two stations over one file: each write re-reads first, so an ask opened by one and answered by the other is never un-settled", () => {
		const path = join(temp(), "asks.json");
		const workers = asksRecord({ path, now: clock });
		const backlog = asksRecord({ path, now: clock });
		workers.open(ask());
		backlog.open(ask({ id: "ask:2", from: { kind: "session", id: "sess-spec" }, to: { kind: "ticket", id: "THE-1" }, kind: "text" }));
		backlog.settle("ask:2", { by: { kind: "ticket", id: "THE-1" }, value: "Yes, two PRs.", confirmed: null });
		workers.settle("ask:1", { by: { kind: "you" }, value: null, confirmed: true });
		expect(workers.all().map((each) => [each.id, answerText(each.answer!)])).toEqual([["ask:1", "Yes"], ["ask:2", "Yes, two PRs."]]);
		expect(backlog.asksAbout({ kind: "ticket", id: "THE-1" }).map((each) => each.id)).toEqual(["ask:1", "ask:2"]);
		expect(backlog.asksOn("sess-spec").map((each) => each.id)).toEqual(["ask:2"]);
		expect(workers.open(ask()).answer?.confirmed).toBe(true);
		expect(workers.all()).toHaveLength(2);
	});

	test("a file that does not read as the record is refused by name, never skipped", () => {
		const path = join(temp(), "asks.json");
		writeFileSync(path, JSON.stringify({ version: 1, asks: [{ id: "ask:1", question: "?" }] }));
		expect(() => asksRecord({ path, now: clock }).openAsks()).toThrow("An ask's kind does not read as one.");
		writeFileSync(path, JSON.stringify({ version: 3, asks: [] }));
		expect(() => asksRecord({ path, now: clock }).openAsks()).toThrow(`The asks at ${path} do not read as a record.`);
		writeFileSync(path, JSON.stringify({ version: 2, asks: [{ id: "ask:1", from: { kind: "you" }, about: null, to: { kind: "you" }, question: "?", kind: "text", options: [], askedAt: "2026-09-15T12:00:00.000Z", answer: null }] }));
		expect(() => asksRecord({ path, now: clock }).openAsks()).toThrow("An ask's moved mark does not read as one.");
		const record1 = asksRecord({ path: join(temp(), "asks.json"), now: clock });
		record1.open(ask({ to: { kind: "slack", channel: "#product", thread: "1.2" }, kind: "select", options: ["A", "B"] }));
		const written = JSON.parse(readFileSync(record1.path, "utf8")) as { asks: unknown[] };
		expect(decodeAsk(written.asks[0], 2)).toMatchObject({ id: "ask:1", to: { kind: "slack", channel: "#product", thread: "1.2" }, options: ["A", "B"], answer: null });
	});
});

describe("the verbs", () => {
	const board: ActionProps["sessions"] = [
		{ id: "sess-builder", callsign: "called-sess-builder", identityRevision: 0, asks: [], machine: "local", displayName: "Migration builder", alive: true, refs: [{ kind: "ticket", id: "THE-1", url: "https://linear.app/x/THE-1" }] },
		{ id: "sess-spec", callsign: "called-sess-spec", identityRevision: 0, asks: [], machine: "local", displayName: "Spec THE-1", alive: true },
	];
	const world = (unreachable: readonly string[] = [], onBoard: ActionProps["sessions"] = board) => {
		const record1 = record();
		const mail = mailbox(unreachable);
		const responded: { id: string; requestId: string; answer: unknown }[] = [];
		const boardAnswers: { id: string; input: unknown }[] = [];
		const posted: { id: string; text: string }[] = [];
		const tend = { sessions: { send: mail.send, respond: async (input: { id: string; requestId: string; answer: unknown }) => { responded.push(input); }, answerAsk: async (id: string, input: unknown) => { boardAnswers.push({ id, input }); } } } as unknown as Tend<unknown, unknown>;
		const actions = askActions<unknown, unknown>({ newId: stationIoFixture().io.newId,
			record: record1,
			adapters: { ticket: { deliver: async (asked, words) => { posted.push({ id: (asked.to as { id: string }).id, text: `Question from ${words.asker}: ${asked.question}` }); } } },
			otherwise: async (handle, input) => { await handle.sessions.respond({ id: input.sessionId, requestId: input.requestId, answer: answerIn(input) }); return {}; },
			now: clock,
		});
		const ctx = (caller: ActionProps["caller"]): ActionProps => ({ machine: "local", id: "workers", title: "Workers", sessions: onBoard, requests: [], asked: [], fallback: null, signal: new AbortController().signal, caller, checked: null, agentChoice: { kind: "not-requested" } });
		const askAs = (caller: ActionProps["caller"], input: AskInput) => Promise.resolve(actions.ask.run(tend, input as never, ctx(caller))) as Promise<{ id: string; words: string }>;
		const answerAs = (caller: ActionProps["caller"], input: AnswerInput) => Promise.resolve(actions.answer.run(tend, input as never, ctx(caller)));
		const answer = (input: AnswerInput) => answerAs({ kind: "user" }, input);
		return { record: record1, mail, responded, boardAnswers, posted, actions, askAs, answer, answerAs };
	};
	const builder = agentCaller("sess-builder");

	const SLACK = "https://acme.slack.com/archives/C0123456789/p1726400000000100";

	test("an ask to the person is refused with where to ask, and only a Worker asks at all; a ticket or a thread asks as before", async () => {
		const w = world();
		expect(w.actions.ask.access).toBe("all");
		expect(w.actions.answer.access).toBe("user");
		await expect(w.askAs(builder, { to: { kind: "you" }, question: "Split the migration into two PRs?", kind: "confirm" })).rejects.toThrow(ASK_THE_PERSON);
		expect(ASK_THE_PERSON).toBe("Ask the person with sessions_ask; it puts your question on your board.");
		await expect(w.askAs({ kind: "user" }, { to: { kind: "ticket", id: "THE-1" }, question: "Split?" })).rejects.toThrow("Only a Worker asks.");
		expect(w.record.all()).toEqual([]);
		const asked = await w.askAs(builder, { to: { kind: "slack", link: SLACK }, question: "Split the migration into two PRs?", kind: "confirm" });
		expect(w.record.find(asked.id)).toMatchObject({ from: { kind: "session", id: "sess-builder" }, about: { kind: "ticket", id: "THE-1" }, to: { kind: "slack" }, kind: "confirm", answer: null, movedTo: null });
	});

	const onBoard = (asks: SessionAsk[]): ActionProps["sessions"] => [{ ...board[0]!, asks }, board[1]!];
	const boardAsk = (over: Partial<SessionAsk> = {}): SessionAsk => ({
		id: "ask:core-1", askedAt: "2026-10-21T14:02:00.000Z", raisedBy: { kind: "agent" }, context: "Choosing storage",
		questions: [{ question: "Which database?", options: [{ label: "Postgres", consequence: "Keeps joins" }, { label: "SQLite", consequence: "Single file" }], answer: { kind: "words" } }],
		wait: { waits: true }, answer: null, ...over,
	});

	test("a granted session answers a Worker's board question for the person, as itself; the person answers it on the board, never here", async () => {
		const w = world([], onBoard([boardAsk()]));
		expect(w.actions.answer).toMatchObject({ access: "user", delegable: true, grantResource: "sessionId" });
		await w.answerAs(agentCaller("sess-spec"), { sessionId: "sess-builder", requestId: "ask:core-1", answer: { kind: "choice", value: "SQLite" } });
		expect(w.boardAnswers).toEqual([{ id: "sess-builder", input: { ask: "ask:core-1", values: ["SQLite"], by: { kind: "session", sessionId: "sess-spec" } } }]);
		await w.answerAs(agentCaller("sess-spec"), { sessionId: "sess-builder", requestId: "ask:core-1", answer: { kind: "text", text: "Take the narrow fix." } });
		expect(w.boardAnswers[1]!.input).toMatchObject({ values: ["Take the narrow fix."] });
		await expect(w.answer({ sessionId: "sess-builder", requestId: "ask:core-1", answer: { kind: "choice", value: "SQLite" } })).rejects.toThrow("The person answers a question on the session's board.");
		await expect(w.answerAs(agentCaller("sess-spec"), { sessionId: "sess-builder", requestId: "ask:core-1", confirmed: true })).rejects.toThrow("no confirmed");
		expect(w.boardAnswers).toHaveLength(2);
		expect(w.mail.sent).toEqual([]);
	});

	test("a board question that asks several is answered by one leaf per question, its number the questionId", () => {
		const several = boardAsk({ questions: [boardAsk().questions[0]!, { question: "Name?", options: [], answer: { kind: "words" } }] });
		expect(coreValuesOf(several, { kind: "answers", answers: [{ questionId: "2", answer: { kind: "text", text: "orders" } }, { questionId: "1", answer: { kind: "choice", value: "Postgres" } }] })).toEqual(["Postgres", "orders"]);
		expect(() => coreValuesOf(several, { kind: "choice", value: "Postgres" })).toThrow("has 2 questions");
		expect(() => coreValuesOf(several, { kind: "answers", answers: [{ questionId: "1", answer: { kind: "choice", value: "Postgres" } }] })).toThrow("answer each");
		expect(() => coreValuesOf(boardAsk(), { kind: "cancelled" })).toThrow("one option's label or words");
		expect(() => coreValuesOf(boardAsk(), { kind: "choices", values: ["a", "b"] })).toThrow("one option's label or words");
	});

	test("an ask moved to the board is answered there: the old record id reaches the board question, and is never settled or mailed on the record", async () => {
		const w = world([], onBoard([boardAsk()]));
		w.record.open(ask({ id: "ask:old", kind: "text" }));
		w.record.moved("ask:old", "ask:core-1");
		await w.answerAs(agentCaller("sess-spec"), { sessionId: "sess-builder", requestId: "ask:old", answer: { kind: "choice", value: "SQLite" } });
		expect(w.boardAnswers).toEqual([{ id: "sess-builder", input: { ask: "ask:core-1", values: ["SQLite"], by: { kind: "session", sessionId: "sess-spec" } } }]);
		expect(w.record.find("ask:old")?.answer).toBeNull();
		const gone = world([], board);
		gone.record.open(ask({ id: "ask:old", kind: "text" }));
		gone.record.moved("ask:old", "ask:core-9");
		await expect(gone.answerAs(agentCaller("sess-spec"), { sessionId: "sess-builder", requestId: "ask:old", answer: { kind: "text", text: "x" } })).rejects.toThrow("moved to its session's board");
	});

	test("one answer verb: a request the record knows is answered on the record; any other is the program's dialog, answered through the common answer object", async () => {
		const w = world();
		await expect(w.answer({ sessionId: "sess-builder", requestId: "req-7", confirmed: false })).rejects.toThrow("has no confirmed");
		expect(w.responded).toEqual([]);
		await w.answer({ sessionId: "sess-builder", requestId: "req-7", answer: { kind: "choice", value: "Deny" } });
		expect(w.responded).toEqual([{ id: "sess-builder", requestId: "req-7", answer: { kind: "choice", value: "Deny" } }]);
		await w.answer({ sessionId: "sess-builder", requestId: "req-8", answer: { kind: "text", text: "words of my own" } });
		await w.answer({ sessionId: "sess-builder", requestId: "req-9", answer: { kind: "choices", values: ["a", "b"] } });
		await w.answer({ sessionId: "sess-builder", requestId: "req-10", answer: { kind: "answers", answers: [
			{ questionId: "scope", answer: { kind: "choice", value: "shared" } },
			{ questionId: "why", answer: { kind: "text", text: "because" } },
		] } });
		await w.answer({ sessionId: "sess-builder", requestId: "req-11", answer: { kind: "cancelled" } });
		expect(w.responded.slice(1)).toEqual([
			{ id: "sess-builder", requestId: "req-8", answer: { kind: "text", text: "words of my own" } },
			{ id: "sess-builder", requestId: "req-9", answer: { kind: "choices", values: ["a", "b"] } },
			{ id: "sess-builder", requestId: "req-10", answer: { kind: "answers", answers: [
				{ questionId: "scope", answer: { kind: "choice", value: "shared" } },
				{ questionId: "why", answer: { kind: "text", text: "because" } },
			] } },
			{ id: "sess-builder", requestId: "req-11", answer: { kind: "cancelled" } },
		]);
		expect(w.mail.sent).toEqual([]);
		await expect(w.answer({ sessionId: "sess-builder", requestId: "req-12", answer: { kind: "answers", answers: [{ questionId: "scope", answer: { kind: "choice", value: "shared", text: "both" } }] } })).rejects.toThrow("exactly one of");
		await expect(w.answer({ sessionId: "sess-builder", requestId: "req-13" })).rejects.toThrow("Answer with");
		const asked = await w.askAs(builder, { to: { kind: "slack", link: SLACK }, question: "Squash or rebase?", kind: "select", options: ["Squash", "Rebase"] });
		await expect(w.answer({ sessionId: "sess-builder", requestId: asked.id, answer: { kind: "choice", value: "Merge" } })).rejects.toThrow("Squash, Rebase");
		await w.answer({ sessionId: "sess-builder", requestId: asked.id, answer: { kind: "choice", value: "Rebase" } });
		expect(w.mail.sent.map((sent) => sent.body.split("\n")[1])).toEqual(["Answer: Rebase"]);
		await w.answer({ sessionId: "sess-builder", requestId: asked.id, answer: { kind: "choice", value: "Rebase" } });
		await expect(w.answer({ sessionId: "sess-builder", requestId: asked.id, answer: { kind: "choice", value: "Squash" } })).rejects.toThrow("already answered: Rebase");
		expect(w.mail.sent).toHaveLength(1);
	});

	test("an asker that cannot be reached keeps the answer on the record with the reason, and the next press delivers it", async () => {
		const w = world(["sess-builder"]);
		const asked = await w.askAs(builder, { to: { kind: "slack", link: SLACK }, question: "Keep the guard fail-closed?", kind: "text" });
		await expect(w.answer({ sessionId: "sess-builder", requestId: asked.id, answer: { kind: "text", text: "Yes, fail closed." } })).rejects.toThrow("recorded, but sess-builder could not be reached");
		expect(w.record.find(asked.id)?.answer).toMatchObject({ value: "Yes, fail closed.", deliveredAt: null, deliveryError: expect.stringContaining("not on the board") });
		expect(w.record.openAsks()).toEqual([]);
		const reachable = mailbox();
		await settleAndDeliver(w.record, reachable, asked.id, { by: { kind: "you" }, value: "Yes, fail closed.", confirmed: null }, clock);
		expect(reachable.sent.map((sent) => sent.id)).toEqual(["sess-builder"]);
		expect(w.record.find(asked.id)?.answer).toMatchObject({ deliveredAt: expect.any(String), deliveryError: null });
	});

	test("an answer reaches the Worker once when delivery committed but its acknowledgment was lost", async () => {
		const record1 = record();
		const opened = record1.open(ask({ id: "ask:once", kind: "text" }));
		const received: string[] = [];
		const seen = new Set<string>();
		let loseAcknowledgment = true;
		const mail = { send: async (input: { body: string; requestId?: string }) => {
			if (input.requestId === undefined) throw new Error("The answer has no retry identity.");
			if (!seen.has(input.requestId)) { seen.add(input.requestId); received.push(input.body); }
			if (loseAcknowledgment) { loseAcknowledgment = false; throw new Error("acknowledgment lost"); }
		} };
		const answer = { by: { kind: "you" as const }, value: "Keep the narrow fix.", confirmed: null };
		await expect(settleAndDeliver(record1, mail, opened.id, answer, clock)).rejects.toThrow("recorded, but");
		await settleAndDeliver(record1, mail, opened.id, answer, clock);
		expect(received).toHaveLength(1);
		expect(received[0]).toContain("Answer: Keep the narrow fix.");
		expect(record1.find(opened.id)?.answer).toMatchObject({ deliveredAt: expect.any(String), deliveryError: null });
	});

	test("an ask on a ticket is posted through the station's ticket adapter in the asker's name before it is recorded; a station with none refuses by name", async () => {
		const w = world();
		const asked = await w.askAs(agentCaller("sess-spec"), { to: { kind: "ticket", id: "THE-1" }, question: "Is the export CSV or JSON?", about: { kind: "ticket", id: "THE-1" } });
		expect(w.posted).toEqual([{ id: "THE-1", text: "Question from Spec THE-1: Is the export CSV or JSON?" }]);
		expect(asked.words).toContain("Posted on THE-1");
		expect(w.record.find(asked.id)).toMatchObject({ to: { kind: "ticket", id: "THE-1" }, about: { kind: "ticket", id: "THE-1" }, kind: "text" });
		const bare = askActions<unknown, unknown>({ newId: stationIoFixture().io.newId, record: record(), now: clock });
		const ctx: ActionProps = { machine: "local", id: "workers", title: "Workers", sessions: board, requests: [], asked: [], fallback: null, signal: new AbortController().signal, caller: builder, checked: null, agentChoice: { kind: "not-requested" } };
		await expect(Promise.resolve(bare.ask.run({} as Tend<unknown, unknown>, { to: { kind: "ticket", id: "THE-1" }, question: "?" } as never, ctx))).rejects.toThrow("Workers delivers no ask to a ticket");
		await expect(Promise.resolve(bare.ask.run({} as Tend<unknown, unknown>, { to: { kind: "ticket" }, question: "?" } as never, ctx))).rejects.toThrow("Name the ticket");
	});

	test("a Slack ask is recorded after the worker posted, with the thread to watch, and tells the worker to watch it; a select needs its options", async () => {
		const w = world();
		const asked = await w.askAs(builder, { to: { kind: "slack", link: "https://acme.slack.com/archives/C0123456789/p1726400000000100" }, question: "Which export format do you want?" });
		expect(asked.words).toContain("monitor");
		expect(rowAskOf(w.record.openAsks(), "sess-builder")).toMatchObject({ headline: "Asked #C0123456789", needsYou: false });
		await expect(w.askAs(builder, { to: { kind: "slack" }, question: "?" })).rejects.toThrow("Name the message");
		await expect(w.askAs(builder, { to: { kind: "slack", link: SLACK }, question: "?", kind: "select", options: ["Only one"] })).rejects.toThrow("at least two options");
		await expect(w.askAs(builder, { to: { kind: "slack", link: SLACK }, question: "   " })).rejects.toThrow("between 1 and");
		await w.answer({ sessionId: "sess-builder", requestId: asked.id, answer: { kind: "text", text: "CSV, they said." } });
		expect(w.mail.sent.map((sent) => sent.body.split("\n")[1])).toEqual(["Answer: CSV, they said."]);
	});

	test("the common answer object is decoded exactly: one discriminator, only its own field, never a nested group or a leaf cancel", () => {
		expect(answerIn({ answer: { kind: "choice", value: "a" } })).toEqual({ kind: "choice", value: "a" });
		expect(answerIn({ answer: { kind: "choices", values: ["a", "b"] } })).toEqual({ kind: "choices", values: ["a", "b"] });
		expect(answerIn({ answer: { kind: "text", text: "words" } })).toEqual({ kind: "text", text: "words" });
		expect(answerIn({ answer: { kind: "cancelled" } })).toEqual({ kind: "cancelled" });
		expect(answerIn({ answer: { kind: "answers", answers: [{ questionId: "q", answer: { kind: "choice", value: "a" } }] } })).toEqual({ kind: "answers", answers: [{ questionId: "q", answer: { kind: "choice", value: "a" } }] });
		expect(() => answerIn({ answer: { kind: "choice" } })).toThrow("exactly one of");
		expect(() => answerIn({ answer: { kind: "choice", value: "a", text: "b" } })).toThrow("exactly one of");
		expect(() => answerIn({ answer: { kind: "choices", values: ["a"], value: "a" } })).toThrow("exactly one of");
		expect(() => answerIn({ answer: { kind: "text", text: "x", values: ["a"] } })).toThrow("exactly one of");
		expect(() => answerIn({ answer: { kind: "choice", value: "" } })).toThrow("exactly one of");
		expect(() => answerIn({ answer: { kind: "choices", values: [] } })).toThrow("exactly one of");
		expect(() => answerIn({ answer: { kind: "cancelled", value: "a" } })).toThrow("exactly one of");
		expect(() => answerIn({ answer: { kind: "answers", answers: [{ questionId: "q", answer: { kind: "cancelled" } }] } } as never)).toThrow("exactly one of");
		expect(() => answerIn({ answer: { kind: "answers", answers: [{ questionId: "q", answer: { kind: "answers", answers: [] } }] } } as never)).toThrow("exactly one of");
		expect(() => answerIn({ answer: { kind: "answers", answers: [{ questionId: "q", answer: { kind: "choice", value: "a" } }, { questionId: "q", answer: { kind: "choice", value: "b" } }] } })).toThrow("more than once");
		expect(() => answerIn({ confirmed: true })).toThrow("has no confirmed");
		expect(responseIn({ answer: { kind: "choice", value: "Yes" } })).toEqual({ value: "Yes" });
		expect(responseIn({ answer: { kind: "text", text: "words" } })).toEqual({ value: "words" });
		expect(responseIn({ confirmed: false })).toEqual({ confirmed: false });
		expect(() => responseIn({ answer: { kind: "choice", value: "Yes" }, confirmed: true })).toThrow("not both");
		expect(() => responseIn({ answer: { kind: "choices", values: ["a"] } })).toThrow("takes one of its options or a reply");
	});
});
