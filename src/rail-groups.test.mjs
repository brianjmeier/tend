// Slice 6 of the reimagine-tend plan: app/rail-groups.js — the attention
// classifier behind the Rail. Grouping over recency: an agent blocked on a
// human decision can never be off-screen. This v1 predicate is deliberately a
// small pure function — operator taste lives here (flagged HITL in the plan;
// Brian may re-tune the rules without touching the rail rendering).
//
//   Waiting on you — failed sessions, dead-lettered events, unanswered asks
//   Working        — sessions mid-turn (fresh activity)
//   Incoming       — recent event_created/event_routed records
//   Recently done  — closed/archived sessions + completed events (capped)

import assert from "node:assert/strict";
import test from "node:test";
import { classifyAttention, groupWaitingByCause, sanitizeReason, smartTruncate } from "../packages/core/src/rail-groups.js";

const NOW = Date.parse("2026-07-02T12:00:00.000Z");
const minsAgo = (n) => new Date(NOW - n * 60_000).toISOString();

function board() {
	return {
		contexts: [
			{
				id: "working",
				name: "Working",
				sessions: [
					{ id: "s-turn", name: "alpha", status: "running", activity: "turn", lastActivityAt: minsAgo(1) },
					// Focused AFTER its last activity: seen, so it is neither working nor done.
					{ id: "s-idle", name: "beta", status: "waiting", activity: "idle", lastActivityAt: minsAgo(30), lastFocusedAt: minsAgo(20) },
					{ id: "s-fail", name: "gamma", status: "failed", lastError: "pi exited 1", updatedAt: minsAgo(5) },
					{ id: "s-done", name: "delta", status: "closed", closedAt: minsAgo(10) },
				],
				monitors: [],
			},
		],
	};
}

const record = (kind, cls, extra) => ({ v: 1, id: `j_${kind}_${extra?.eventId ?? extra?.sessionId ?? Math.random()}`, ts: minsAgo(2), class: cls, kind, actor: { type: "system" }, data: {}, ...extra });

test("failed sessions and dead-lettered events wait on you; asks wait until answered", () => {
	const records = [
		record("event_dead_lettered", "event", { eventId: "de_dead", contextId: "working" }),
		record("ask_posted", "event", { sessionId: "s-turn", contextId: "working", data: { askId: "ask-1" } }),
	];
	const groups = classifyAttention({ board: board(), records, now: NOW });

	const waitingIds = groups.waiting.map((item) => item.id);
	assert.ok(waitingIds.includes("s-fail"), "failed session waits on you");
	assert.ok(waitingIds.includes("de_dead"), "dead-lettered event waits on you");
	assert.ok(waitingIds.includes("ask-1"), "unanswered ask waits on you");

	// Answering the ask clears it from the queue.
	const answered = classifyAttention({
		board: board(),
		records: [...records, record("ask_answered", "event", { sessionId: "s-turn", contextId: "working", data: { askId: "ask-1" } })],
		now: NOW,
	});
	assert.ok(!answered.waiting.some((item) => item.id === "ask-1"), "answered asks leave the queue");
});

test("working = mid-turn sessions; stale idle sessions are not working", () => {
	const groups = classifyAttention({ board: board(), records: [], now: NOW });
	assert.deepEqual(
		groups.working.map((item) => item.id),
		["s-turn"],
	);
});

// --- herdr learnings: blocked activity + finished-but-unseen -----------------

test("blocked activity waits on you with its message; provider garbage is sanitized", () => {
	const fixture = board();
	fixture.contexts[0].sessions.push(
		{ id: "s-block", name: "epsilon", status: "running", activity: "blocked", activityMessage: "503 service \x1b[31munavailable\x1b[0m", lastActivityAt: minsAgo(3) },
		{ id: "s-block-bare", name: "zeta", status: "waiting", activity: "blocked", lastActivityAt: minsAgo(4) },
	);
	const groups = classifyAttention({ board: fixture, records: [], now: NOW });

	const blocked = groups.waiting.find((item) => item.id === "s-block");
	assert.ok(blocked, "blocked session waits on you");
	assert.equal(blocked.cause, "agent-blocked");
	assert.equal(blocked.reason, "503 service unavailable", "reason is the sanitized activity message");
	const bare = groups.waiting.find((item) => item.id === "s-block-bare");
	assert.equal(bare.reason, "agent blocked", "missing message falls back to a generic reason");
	assert.ok(!groups.working.some((item) => item.id === "s-block"), "blocked is not working");
});

test("finished-but-unseen sessions are done until focused; focusing clears them", () => {
	const fixture = board();
	fixture.contexts[0].sessions.push(
		// Finished after its last focus: ready for review.
		{ id: "s-ready", name: "eta", status: "running", activity: "idle", lastActivityAt: minsAgo(5), lastFocusedAt: minsAgo(60) },
		// Never focused at all but did finish a loop: also ready.
		{ id: "s-ready-2", name: "theta", status: "waiting", activity: "idle", lastActivityAt: minsAgo(7) },
		// Focused right now: Brian is looking at it, never "unseen".
		{ id: "s-live", name: "iota", status: "focused", activity: "idle", lastActivityAt: minsAgo(1), lastFocusedAt: minsAgo(2) },
		// No recorded activity: nothing finished, not done.
		{ id: "s-fresh", name: "kappa", status: "waiting" },
	);
	const groups = classifyAttention({ board: fixture, records: [], now: NOW, doneCap: 10 });

	const doneIds = groups.done.map((item) => item.id);
	assert.ok(doneIds.includes("s-ready"), "finished-after-focus session is done/unseen");
	assert.ok(doneIds.includes("s-ready-2"), "finished never-focused session is done/unseen");
	assert.ok(!doneIds.includes("s-live"), "currently focused session is not unseen");
	assert.ok(!doneIds.includes("s-fresh"), "no activity means nothing to review");
	assert.ok(!doneIds.includes("s-idle"), "seen session (focused after activity) stays out");
	assert.ok(groups.done.find((item) => item.id === "s-ready").unseen, "unseen flag rides the item for the UI");
});

test("a session waiting on an unanswered ask never double-counts as done-unseen", () => {
	const fixture = board();
	fixture.contexts[0].sessions.push({ id: "s-asked", name: "lambda", status: "running", activity: "idle", lastActivityAt: minsAgo(5) });
	const asked = record("ask_posted", "event", { sessionId: "s-asked", contextId: "working", data: { askId: "ask-9" } });

	const open = classifyAttention({ board: fixture, records: [asked], now: NOW, doneCap: 10 });
	assert.ok(open.waiting.some((item) => item.id === "ask-9"), "the ask waits on you");
	assert.ok(!open.done.some((item) => item.id === "s-asked"), "the asking session is not also done");

	// Once answered, the finished session surfaces as done-unseen normally.
	const answered = classifyAttention({
		board: fixture,
		records: [asked, record("ask_answered", "event", { sessionId: "s-asked", contextId: "working", data: { askId: "ask-9" } })],
		now: NOW,
		doneCap: 10,
	});
	assert.ok(answered.done.some((item) => item.id === "s-asked" && item.unseen), "answered ask releases the session to done-unseen");
});

test("incoming = recent created/routed events; done = closed sessions and completed events, capped", () => {
	const records = [
		record("event_created", "event", { eventId: "de_new", contextId: "working" }),
		record("event_routed", "event", { eventId: "de_routed", contextId: "working" }),
		record("event_completed", "event", { eventId: "de_done", contextId: "working" }),
	];
	const groups = classifyAttention({ board: board(), records, now: NOW, doneCap: 2 });

	const incomingIds = groups.incoming.map((item) => item.id);
	assert.ok(incomingIds.includes("de_new"));
	assert.ok(incomingIds.includes("de_routed"));

	const doneIds = groups.done.map((item) => item.id);
	assert.ok(doneIds.includes("s-done"), "closed session is recently done");
	assert.ok(doneIds.includes("de_done"), "completed event is recently done");
	assert.ok(groups.done.length <= 2, "done group respects the cap");
});

test("items carry what the rail renders: label, contextId, and a group-stable shape", () => {
	const groups = classifyAttention({ board: board(), records: [], now: NOW });
	for (const group of ["waiting", "working", "incoming", "done"]) {
		assert.ok(Array.isArray(groups[group]), `${group} is an array`);
		for (const item of groups[group]) {
			assert.ok(typeof item.id === "string" && item.id.length > 0);
			assert.ok(typeof item.label === "string" && item.label.length > 0);
			assert.ok(typeof item.contextId === "string");
		}
	}
	const working = groups.working[0];
	assert.equal(working.label, "alpha");
	assert.equal(working.contextId, "working");
	assert.equal(working.sessionId, "s-turn", "session items carry sessionId so the rail can open them");
});

test("never throws on garbage records or a malformed board", () => {
	const groups = classifyAttention({ board: { contexts: null }, records: [null, "x", { kind: 7 }], now: NOW });
	assert.deepEqual(groups.waiting, []);
	assert.deepEqual(groups.working, []);
});

// --- slice 15: triage rail v2 (the dev-brian screenshot review) -------------

test("sanitizeReason strips ANSI/OSC control garbage and clamps", () => {
	// The exact leak from the screenshot: an OSC 777 notify sequence recorded
	// raw into lastError. ESC-bracket CSI, OSC with/without terminators, and
	// stray control bytes all vanish; human text survives.
	assert.equal(sanitizeReason("]777;notify;Pi;Ready for input"), "");
	assert.equal(sanitizeReason("]777;notify;Pi;Ready for input"), "");
	assert.equal(sanitizeReason("before [31mred[0m after"), "before red after");
	assert.equal(sanitizeReason("Recorded Pi RPC process is no longer running."), "Recorded Pi RPC process is no longer running.");
	assert.equal(sanitizeReason("tabs\tand\nnewlines"), "tabs and newlines");
	assert.equal(sanitizeReason(null), "");
	assert.ok(sanitizeReason("x".repeat(500)).length <= 200, "reasons clamp for the rail");
});

test("smartTruncate keeps the distinguishing tail — PR numbers survive", () => {
	// "Resolve PR #2692 conflicts" must never become "Resolve PR #2…" — the
	// number IS the identity. Middle-truncate, preserving the trailing tokens.
	const truncated = smartTruncate("Address requested changes on PR #2681 from review", 30);
	assert.ok(truncated.length <= 30);
	assert.ok(truncated.includes("#2681"), `kept the number: ${truncated}`);
	assert.ok(truncated.includes("…"), "visibly truncated");
	assert.equal(smartTruncate("short", 30), "short");
	assert.equal(smartTruncate(null, 10), "");
});

test("waiting items carry a machine cause and groupWaitingByCause folds the mud into groups", () => {
	const failed = (id, error) => ({
		id,
		name: `Resolve PR #${id.slice(-4)} conflicts`,
		status: "failed",
		lastError: error,
		updatedAt: minsAgo(id.endsWith("1") ? 5 : 60),
	});
	const boardState = {
		contexts: [
			{
				id: "babysit-prs",
				name: "Babysit PRs",
				sessions: [
					failed("s-2691", "Recorded Pi RPC process is no longer running."),
					failed("s-2692", "Recorded Pi RPC process is no longer running."),
					failed("s-2693", "]777;notify;Pi;Ready for input"),
					failed("s-2721", "Workspace refresh failed: hint: Diverging branches"),
				],
				monitors: [],
			},
		],
	};
	const records = [record("event_dead_lettered", "event", { eventId: "de_dead", contextId: "babysit-prs" })];
	const groups = classifyAttention({ board: boardState, records, now: NOW });

	// Every waiting item names its cause and a SANITIZED reason.
	for (const item of groups.waiting) {
		assert.ok(typeof item.cause === "string" && item.cause.length > 0, "item.cause present");
		assert.ok(!/|/.test(item.reason ?? ""), "reasons are sanitized");
	}

	const causeGroups = groupWaitingByCause(groups.waiting);
	assert.ok(Array.isArray(causeGroups) && causeGroups.length >= 3, "distinct causes group separately");
	const dead = causeGroups.find((group) => group.cause === "process-lost");
	assert.ok(dead, "the dead-RPC cluster exists");
	// The escape-garbage session had NO surviving reason text but a failed
	// status — it still lands in a cause bucket rather than vanishing.
	assert.ok(dead.items.length >= 2, `dead-process folds the clones (got ${dead.items.length})`);
	assert.ok(typeof dead.label === "string" && dead.label.length > 0, "plain-English group label");
	assert.equal(dead.items.length, dead.count);
	// Groups order: biggest first so the headline matches the screenshot pain.
	assert.ok(causeGroups[0].count >= causeGroups[causeGroups.length - 1].count);

	const conflicts = causeGroups.find((group) => group.cause === "workspace");
	assert.ok(conflicts?.items.some((item) => item.reason.includes("Diverging")), "workspace failures keep their reason");
	const letters = causeGroups.find((group) => group.cause === "dead-letter");
	assert.equal(letters?.count, 1);
});

test("waiting items expose ages the rail can render", () => {
	const boardState = {
		contexts: [
			{ id: "c", name: "C", sessions: [{ id: "s-old", name: "old", status: "failed", lastError: "x", updatedAt: minsAgo(90) }], monitors: [] },
		],
	};
	const groups = classifyAttention({ board: boardState, records: [], now: NOW });
	assert.equal(groups.waiting[0].age, "1h", "coarse human age (m/h/d)");
});
