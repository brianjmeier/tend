/**
 * lib/asks, spoken as the world: a worker asks, the record keeps it, Brian's
 * row answers it, the worker hears the answer as mail. What the record says
 * decides what the row reads.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ActionProps, Tend } from "tend";

import { answerText, confirmedAsk, decodeAsk, requestIdOf, responseOf, shapeOf, shortDigest, wordsOf, type Ask } from "./asks";
import { answerIn, askActions, responseIn, settleAndDeliver, type AnswerInput, type AskInput } from "./asks-actions";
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

const ask = (overrides: Partial<Ask> = {}): Omit<Ask, "askedAt" | "answer"> => ({
	id: "ask:1",
	from: worker,
	about: { kind: "ticket", id: "THE-1" },
	to: { kind: "you" },
	question: "Split the migration into two PRs?",
	kind: "confirm",
	options: [],
	...overrides,
});

/** The daemon's mail, as a fake: every body sent, in order; a session that cannot be reached refuses. */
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
	test("an ask to Brian is attention with the question on the line; one on a ticket or a thread is a wait with the place in the word", () => {
		const record1 = record();
		const toYou = record1.open(ask());
		const onTicket = record1.open(ask({ id: "ask:2", from: { kind: "session", id: "sess-spec" }, to: { kind: "ticket", id: "THE-1" }, kind: "text" }));
		const inThread = record1.open(ask({ id: "ask:3", from: { kind: "session", id: "sess-other" }, to: { kind: "slack", channel: "#product", thread: "1726400000.000100" }, kind: "text" }));
		expect(wordsOf(toYou)).toEqual({ text: "Asks you", needsYou: true });
		expect(wordsOf(onTicket)).toEqual({ text: "Asked on THE-1", needsYou: false });
		expect(wordsOf(inThread)).toEqual({ text: "Asked #product", needsYou: false });
		expect(rowAskOf(record1.openAsks(), "sess-builder")).toMatchObject({ id: "ask:1", headline: "Asks you", needsYou: true, hand: "Split the migration into two PRs?" });
		expect(rowAskOf(record1.openAsks(), "sess-nobody")).toBeNull();
	});

	test("a newer question for Brian stays visible above an older outside wait", () => {
		const record1 = record();
		record1.open(ask({ id: "ask:older", to: { kind: "slack", channel: "#product", thread: "1.2" }, kind: "text", askedAt: "2026-09-21T12:00:00Z" }));
		const forBrian = record1.open(ask({ id: "ask:newer", kind: "text", askedAt: "2026-09-21T12:01:00Z" }));
		expect(rowAskOf(record1.openAsks(), "sess-builder")).toMatchObject({ id: forBrian.id, headline: "Asks you", needsYou: true });
	});

	test("a confirm stands on the row as a Yes/No select, a select as its options, text as a reply; the record's id is the request the answer names", () => {
		expect(shapeOf(ask())).toEqual({ requestId: "ask:1", kind: "select", options: [{ value: "Yes", label: "Yes" }, { value: "No", label: "No" }] });
		expect(shapeOf(ask({ kind: "select", options: ["Squash", "Rebase"] }))).toEqual({ requestId: "ask:1", kind: "select", options: [{ value: "Squash", label: "Squash" }, { value: "Rebase", label: "Rebase" }] });
		expect(shapeOf(ask({ kind: "text" }))).toEqual({ requestId: "ask:1", kind: "text" });
		/* The row's Yes press records `confirmed`, a select's press must be one of its options, and words answer a text ask. */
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
	test("a landing verb's ask, in Brian's words: gone from the record, still open, refused — or the confirmed ask; the request id and the short digest are spelled once", () => {
		const record = asksRecord({ path: join(temp(), "asks.json"), now: clock });
		const words = { again: "promote", refused: 'promoting node "research"', fresh: "promote" };
		expect(() => confirmedAsk(record, "ask:1", words)).toThrow('Ask "ask:1" is gone from the record; promote again.');
		record.open(ask());
		expect(() => confirmedAsk(record, "ask:1", words)).toThrow('Ask "ask:1" is still open: the person has not pressed. End your turn and wait for their mail.');
		record.settle("ask:1", { by: { kind: "you" }, value: null, confirmed: false });
		expect(() => confirmedAsk(record, "ask:1", words)).toThrow('The person refused promoting node "research" (ask ask:1). Say so and stop; a new attempt is a new promote and a new ask.');
		const other = asksRecord({ path: join(temp(), "asks.json"), now: clock });
		other.open(ask());
		other.settle("ask:1", { by: { kind: "you" }, value: null, confirmed: true });
		expect(confirmedAsk(other, "ask:1", words).answer.confirmed).toBe(true);
		expect(requestIdOf("replace", "ask:1a.b")).toBe("replace-1ab");
		expect(shortDigest("a".repeat(64))).toBe("a".repeat(12));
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
		/* The same id opened twice stands once. */
		expect(workers.open(ask()).answer?.confirmed).toBe(true);
		expect(workers.all()).toHaveLength(2);
	});

	test("a file that does not read as the record is refused by name, never skipped", () => {
		const path = join(temp(), "asks.json");
		writeFileSync(path, JSON.stringify({ version: 1, asks: [{ id: "ask:1", question: "?" }] }));
		expect(() => asksRecord({ path, now: clock }).openAsks()).toThrow("An ask's kind does not read as one.");
		writeFileSync(path, JSON.stringify({ version: 2, asks: [] }));
		expect(() => asksRecord({ path, now: clock }).openAsks()).toThrow(`The asks at ${path} do not read as a record.`);
		/* What the record writes reads back whole. */
		const record1 = asksRecord({ path: join(temp(), "asks.json"), now: clock });
		record1.open(ask({ to: { kind: "slack", channel: "#product", thread: "1.2" }, kind: "select", options: ["A", "B"] }));
		const written = JSON.parse(readFileSync(record1.path, "utf8")) as { asks: unknown[] };
		expect(decodeAsk(written.asks[0])).toMatchObject({ id: "ask:1", to: { kind: "slack", channel: "#product", thread: "1.2" }, options: ["A", "B"], answer: null });
	});
});

describe("the verbs", () => {
	const board: ActionProps["sessions"] = [
		{ id: "sess-builder", machine: "local", displayName: "Migration builder", alive: true, refs: [{ kind: "ticket", id: "THE-1", url: "https://linear.app/x/THE-1" }] },
		{ id: "sess-spec", machine: "local", displayName: "Spec THE-1", alive: true },
	];
	const world = (unreachable: readonly string[] = []) => {
		const record1 = record();
		const mail = mailbox(unreachable);
		const responded: { id: string; requestId: string; answer: unknown }[] = [];
		const posted: { id: string; text: string }[] = [];
		const tend = { sessions: { send: mail.send, respond: async (input: { id: string; requestId: string; answer: unknown }) => { responded.push(input); } } } as unknown as Tend<unknown, unknown>;
		const actions = askActions<unknown, unknown>({
			record: record1,
			adapters: { ticket: { deliver: async (asked, words) => { posted.push({ id: (asked.to as { id: string }).id, text: `Question from ${words.asker}: ${asked.question}` }); } } },
			otherwise: async (handle, input) => { await handle.sessions.respond({ id: input.sessionId, requestId: input.requestId, answer: answerIn(input) }); return {}; },
			now: clock,
		});
		const ctx = (caller: ActionProps["caller"]): ActionProps => ({ machine: "local", id: "workers", title: "Workers", sessions: board, requests: [], asked: [], fallback: null, caller });
		const askAs = (caller: ActionProps["caller"], input: AskInput) => Promise.resolve(actions.ask.run(tend, input as never, ctx(caller))) as Promise<{ id: string; words: string }>;
		const answerAs = (caller: ActionProps["caller"], input: AnswerInput) => Promise.resolve(actions.answer.run(tend, input as never, ctx(caller)));
		const answer = (input: AnswerInput) => answerAs({ kind: "user" }, input);
		return { record: record1, mail, responded, posted, actions, askAs, answer, answerAs };
	};
	const builder = { kind: "agent" as const, sessionId: "sess-builder" };

	test("a builder asks Brian: the ask is recorded from its session, about what it is on, and its row answers it; the builder hears the answer as mail and the record says when", async () => {
		const w = world();
		expect(w.actions.ask.access).toBe("all");
		expect(w.actions.answer.access).toBe("user");
		const asked = await w.askAs(builder, { to: { kind: "you" }, question: "Split the migration into two PRs?", kind: "confirm" });
		expect(asked.words).toContain("End your turn");
		const standing = w.record.find(asked.id)!;
		expect(standing).toMatchObject({ from: { kind: "session", id: "sess-builder" }, about: { kind: "ticket", id: "THE-1", url: "https://linear.app/x/THE-1" }, to: { kind: "you" }, kind: "confirm", answer: null });
		expect(rowAskOf(w.record.openAsks(), "sess-builder")).toMatchObject({ headline: "Asks you", ask: { requestId: asked.id, kind: "select", options: [{ value: "Yes", label: "Yes" }, { value: "No", label: "No" }] } });
		await w.answer({ sessionId: "sess-builder", requestId: asked.id, answer: { kind: "choice", value: "Yes" } });
		expect(w.mail.sent).toMatchObject([{ id: "sess-builder", body: `Your ask ${asked.id} — "Split the migration into two PRs?"\nAnswer: Yes`, delivery: "queue", tags: ["ask-answer"] }]);
		expect(w.record.find(asked.id)?.answer).toMatchObject({ by: { kind: "you" }, confirmed: true, deliveredAt: expect.any(String), deliveryError: null });
		expect(w.record.openAsks()).toEqual([]);
		/* Nothing went to pi's dialog. */
		expect(w.responded).toEqual([]);
	});

	test("a granted session answers one nonconfirm ask truthfully without telling the worker it was doubled", async () => {
		const w = world();
		expect(w.actions.answer).toMatchObject({ access: "user", delegable: true, grantResource: "sessionId" });
		const asked = await w.askAs(builder, { to: { kind: "you" }, question: "Which small change next?" });
		await w.answerAs({ kind: "agent", sessionId: "sess-spec" }, { sessionId: "sess-builder", requestId: asked.id, answer: { kind: "text", text: "Take the narrow fix." } });
		expect(w.record.find(asked.id)?.answer?.by).toEqual({ kind: "session", id: "sess-spec" });
		expect(w.mail.sent[0]?.body).toContain(`Your ask ${asked.id}`);
		expect(w.mail.sent[0]?.body).not.toContain("sess-spec");
		const confirm = await w.askAs(builder, { to: { kind: "you" }, question: "Merge this?", kind: "confirm" });
		await expect(w.answerAs({ kind: "agent", sessionId: "sess-spec" }, { sessionId: "sess-builder", requestId: confirm.id, answer: { kind: "choice", value: "Yes" } })).rejects.toThrow("person must answer a confirmation");
	});

	test("one answer verb: a request the record knows is answered on the record; any other is the program's dialog, answered through the common answer object", async () => {
		const w = world();
		/* A program's verdicts are its own options, as the row printed them:
		   nothing is Tend's yes or no, so `confirmed` names nothing there. */
		await expect(w.answer({ sessionId: "sess-builder", requestId: "req-7", confirmed: false })).rejects.toThrow("has no confirmed");
		expect(w.responded).toEqual([]);
		await w.answer({ sessionId: "sess-builder", requestId: "req-7", answer: { kind: "choice", value: "Deny" } });
		expect(w.responded).toEqual([{ id: "sess-builder", requestId: "req-7", answer: { kind: "choice", value: "Deny" } }]);
		/* A reply is text, a multiple select's picks are values, a group is one
		   leaf per question, and a cancel is the dialog's own — never coerced
		   into a choice, and never echoed into the record's mail. */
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
		/* A leaf names exactly one shape and only its own field. */
		await expect(w.answer({ sessionId: "sess-builder", requestId: "req-12", answer: { kind: "answers", answers: [{ questionId: "scope", answer: { kind: "choice", value: "shared", text: "both" } }] } })).rejects.toThrow("exactly one of");
		await expect(w.answer({ sessionId: "sess-builder", requestId: "req-13" })).rejects.toThrow("Answer with");
		const asked = await w.askAs(builder, { to: { kind: "you" }, question: "Squash or rebase?", kind: "select", options: ["Squash", "Rebase"] });
		await expect(w.answer({ sessionId: "sess-builder", requestId: asked.id, answer: { kind: "choice", value: "Merge" } })).rejects.toThrow("Squash, Rebase");
		await w.answer({ sessionId: "sess-builder", requestId: asked.id, answer: { kind: "choice", value: "Rebase" } });
		expect(w.mail.sent.map((sent) => sent.body.split("\n")[1])).toEqual(["Answer: Rebase"]);
		/* The same answer pressed again returns quietly; a different one is refused with the accepted. */
		await w.answer({ sessionId: "sess-builder", requestId: asked.id, answer: { kind: "choice", value: "Rebase" } });
		await expect(w.answer({ sessionId: "sess-builder", requestId: asked.id, answer: { kind: "choice", value: "Squash" } })).rejects.toThrow("already answered: Rebase");
		expect(w.mail.sent).toHaveLength(1);
	});

	test("an asker that cannot be reached keeps the answer on the record with the reason, and the next press delivers it", async () => {
		const w = world(["sess-builder"]);
		const asked = await w.askAs(builder, { to: { kind: "you" }, question: "Keep the guard fail-closed?", kind: "text" });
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
		const asked = await w.askAs({ kind: "agent", sessionId: "sess-spec" }, { to: { kind: "ticket", id: "THE-1" }, question: "Is the export CSV or JSON?", about: { kind: "ticket", id: "THE-1" } });
		expect(w.posted).toEqual([{ id: "THE-1", text: "Question from Spec THE-1: Is the export CSV or JSON?" }]);
		expect(asked.words).toContain("Posted on THE-1");
		expect(w.record.find(asked.id)).toMatchObject({ to: { kind: "ticket", id: "THE-1" }, about: { kind: "ticket", id: "THE-1" }, kind: "text" });
		const bare = askActions<unknown, unknown>({ record: record(), now: clock });
		const ctx: ActionProps = { machine: "local", id: "workers", title: "Workers", sessions: board, requests: [], asked: [], fallback: null, caller: builder };
		await expect(Promise.resolve(bare.ask.run({} as Tend<unknown, unknown>, { to: { kind: "ticket", id: "THE-1" }, question: "?" } as never, ctx))).rejects.toThrow("Workers delivers no ask to a ticket");
		await expect(Promise.resolve(bare.ask.run({} as Tend<unknown, unknown>, { to: { kind: "ticket" }, question: "?" } as never, ctx))).rejects.toThrow("Name the ticket");
	});

	test("a Slack ask is recorded after the worker posted, with the thread to watch, and tells the worker to watch it; a select needs its options", async () => {
		const w = world();
		const asked = await w.askAs(builder, { to: { kind: "slack", channel: "#product", thread: "1726400000.000100" }, question: "Which export format do you want?" });
		expect(asked.words).toContain("monitor");
		expect(rowAskOf(w.record.openAsks(), "sess-builder")).toMatchObject({ headline: "Asked #product", needsYou: false });
		await expect(w.askAs(builder, { to: { kind: "slack", channel: "#product" }, question: "?" })).rejects.toThrow("Name the thread");
		await expect(w.askAs(builder, { to: { kind: "you" }, question: "?", kind: "select", options: ["Only one"] })).rejects.toThrow("at least two options");
		await expect(w.askAs(builder, { to: { kind: "you" }, question: "   " })).rejects.toThrow("between 1 and");
		/* Brian's paste on the row is the fallback: the same answer path. */
		await w.answer({ sessionId: "sess-builder", requestId: asked.id, answer: { kind: "text", text: "CSV, they said." } });
		expect(w.mail.sent.map((sent) => sent.body.split("\n")[1])).toEqual(["Answer: CSV, they said."]);
	});

	test("the common answer object is decoded exactly: one discriminator, only its own field, never a nested group or a leaf cancel", () => {
		expect(answerIn({ answer: { kind: "choice", value: "a" } })).toEqual({ kind: "choice", value: "a" });
		expect(answerIn({ answer: { kind: "choices", values: ["a", "b"] } })).toEqual({ kind: "choices", values: ["a", "b"] });
		expect(answerIn({ answer: { kind: "text", text: "words" } })).toEqual({ kind: "text", text: "words" });
		expect(answerIn({ answer: { kind: "cancelled" } })).toEqual({ kind: "cancelled" });
		expect(answerIn({ answer: { kind: "answers", answers: [{ questionId: "q", answer: { kind: "choice", value: "a" } }] } })).toEqual({ kind: "answers", answers: [{ questionId: "q", answer: { kind: "choice", value: "a" } }] });
		/* The required field missing, a second shape's field riding along, an empty value or list. */
		expect(() => answerIn({ answer: { kind: "choice" } })).toThrow("exactly one of");
		expect(() => answerIn({ answer: { kind: "choice", value: "a", text: "b" } })).toThrow("exactly one of");
		expect(() => answerIn({ answer: { kind: "choices", values: ["a"], value: "a" } })).toThrow("exactly one of");
		expect(() => answerIn({ answer: { kind: "text", text: "x", values: ["a"] } })).toThrow("exactly one of");
		expect(() => answerIn({ answer: { kind: "choice", value: "" } })).toThrow("exactly one of");
		expect(() => answerIn({ answer: { kind: "choices", values: [] } })).toThrow("exactly one of");
		expect(() => answerIn({ answer: { kind: "cancelled", value: "a" } })).toThrow("exactly one of");
		/* A leaf is never a group and never a cancel; a group never doubles a question. */
		expect(() => answerIn({ answer: { kind: "answers", answers: [{ questionId: "q", answer: { kind: "cancelled" } }] } } as never)).toThrow("exactly one of");
		expect(() => answerIn({ answer: { kind: "answers", answers: [{ questionId: "q", answer: { kind: "answers", answers: [] } }] } } as never)).toThrow("exactly one of");
		expect(() => answerIn({ answer: { kind: "answers", answers: [{ questionId: "q", answer: { kind: "choice", value: "a" } }, { questionId: "q", answer: { kind: "choice", value: "b" } }] } })).toThrow("more than once");
		/* The program's dialog takes no confirmed of this station's. */
		expect(() => answerIn({ confirmed: true })).toThrow("has no confirmed");
		/* The record's own shape is unchanged: a choice or a reply, or its own confirmed. */
		expect(responseIn({ answer: { kind: "choice", value: "Yes" } })).toEqual({ value: "Yes" });
		expect(responseIn({ answer: { kind: "text", text: "words" } })).toEqual({ value: "words" });
		expect(responseIn({ confirmed: false })).toEqual({ confirmed: false });
		expect(() => responseIn({ answer: { kind: "choice", value: "Yes" }, confirmed: true })).toThrow("not both");
		expect(() => responseIn({ answer: { kind: "choices", values: ["a"] } })).toThrow("takes one of its options or a reply");
	});
});
