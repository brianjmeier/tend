// Slice 5 of the reimagine-tend plan: app/board-reduce.js — the pure fold from
// journal records onto the rendered board state. Snapshot supremacy shapes the
// contract: heartbeat-class records PATCH the in-memory board in place (pulse,
// narration, tick times — no reload, no full repaint), while event-class
// records mean the STRUCTURE changed and the truth lives in the atomic JSON
// store — the reducer just says "reload" (the wiring debounces a quiet
// tend_board_get). Anything unknown falls to reload, never to silence.

import assert from "node:assert/strict";
import test from "node:test";
import { applyJournalRecords } from "../packages/core/src/board-reduce.js";

function board() {
	return {
		contexts: [
			{
				id: "working",
				name: "Working",
				sessions: [
					{ id: "sess-1", name: "alpha", status: "running", activity: "idle", lastActivityAt: "2026-07-01T11:00:00.000Z" },
					{ id: "sess-2", name: "beta", status: "waiting" },
				],
				monitors: [],
			},
			{
				id: "reviewers",
				name: "Reviewers",
				sessions: [],
				monitors: [{ id: "reviewers-github", enabled: true, scheduler: { status: "running", lastTickAt: "2026-07-01T11:00:00.000Z" } }],
			},
		],
		summary: { sessions: 2, monitors: 1 },
	};
}

const heartbeat = (kind, extra) => ({
	v: 1,
	id: `j_${kind}`,
	ts: "2026-07-01T12:34:56.000Z",
	class: "heartbeat",
	kind,
	actor: { type: "agent", id: "sess-1" },
	data: {},
	...extra,
});

const event = (kind, extra) => ({
	v: 1,
	id: `j_${kind}`,
	ts: "2026-07-01T12:34:56.000Z",
	class: "event",
	kind,
	actor: { type: "system" },
	data: {},
	...extra,
});

test("session_activity patches the session in place without reload", () => {
	const state = board();
	const result = applyJournalRecords(state, [
		heartbeat("session_activity", { sessionId: "sess-1", contextId: "working", data: { activity: "turn" } }),
	]);

	assert.equal(result.needsReload, false);
	assert.deepEqual(result.changedContextIds, ["working"]);
	const patched = result.state.contexts[0].sessions[0];
	assert.equal(patched.activity, "turn");
	assert.equal(patched.lastActivityAt, "2026-07-01T12:34:56.000Z");
	// Immutability: the input state and its records are untouched.
	assert.equal(state.contexts[0].sessions[0].activity, "idle");
	assert.notEqual(result.state, state);
});

test("narration patches a live status line onto the session", () => {
	const result = applyJournalRecords(board(), [
		heartbeat("narration", { sessionId: "sess-2", contextId: "working", data: { line: "editing tend_terminal.rs · turn 6" } }),
	]);
	assert.equal(result.needsReload, false);
	assert.deepEqual(result.changedContextIds, ["working"]);
	assert.equal(result.state.contexts[0].sessions[1].narrationLine, "editing tend_terminal.rs · turn 6");
	assert.equal(result.state.contexts[0].sessions[1].lastActivityAt, "2026-07-01T12:34:56.000Z");
});

test("monitor_tick patches the scheduler's lastTickAt in place", () => {
	const result = applyJournalRecords(board(), [
		heartbeat("monitor_tick", { actor: { type: "system" }, data: { monitorId: "reviewers-github", emitted: 1 } }),
	]);
	assert.equal(result.needsReload, false);
	assert.deepEqual(result.changedContextIds, ["reviewers"]);
	assert.equal(result.state.contexts[1].monitors[0].scheduler.lastTickAt, "2026-07-01T12:34:56.000Z");
});

test("event-class records mean structural change: reload, no in-place guessing", () => {
	for (const kind of ["session_created", "session_closed", "session_moved", "event_created", "event_routed", "event_dead_lettered", "draw", "circuit_opened", "monitor_started", "doc_published"]) {
		const result = applyJournalRecords(board(), [event(kind, { sessionId: "sess-9", contextId: "working" })]);
		assert.equal(result.needsReload, true, `${kind} must trigger a reload`);
	}
});

test("heartbeats for unknown sessions or monitors fall back to reload", () => {
	const ghostSession = applyJournalRecords(board(), [
		heartbeat("session_activity", { sessionId: "ghost", contextId: "working", data: { activity: "turn" } }),
	]);
	assert.equal(ghostSession.needsReload, true);

	const ghostMonitor = applyJournalRecords(board(), [heartbeat("monitor_tick", { data: { monitorId: "ghost" } })]);
	assert.equal(ghostMonitor.needsReload, true);
});

test("unknown kinds and malformed records fall back to reload, never throw", () => {
	const unknown = applyJournalRecords(board(), [{ v: 1, kind: "something_from_the_future", class: "event" }]);
	assert.equal(unknown.needsReload, true);
	const garbage = applyJournalRecords(board(), [null, "x", {}]);
	assert.equal(garbage.needsReload, true);
});

test("a mixed batch patches what it can and reports reload once", () => {
	const result = applyJournalRecords(board(), [
		heartbeat("session_activity", { sessionId: "sess-1", contextId: "working", data: { activity: "turn" } }),
		event("event_created", { contextId: "reviewers", eventId: "de_1" }),
		heartbeat("narration", { sessionId: "sess-1", contextId: "working", data: { line: "running tests" } }),
	]);
	assert.equal(result.needsReload, true);
	assert.deepEqual(result.changedContextIds, ["working"]);
	assert.equal(result.state.contexts[0].sessions[0].activity, "turn");
	assert.equal(result.state.contexts[0].sessions[0].narrationLine, "running tests");
});

test("scheduler_state heartbeats are informational only: no patch, no reload", () => {
	const result = applyJournalRecords(board(), [
		heartbeat("scheduler_state", { actor: { type: "system" }, data: { monitorId: "reviewers-github", reason: "working-hours" } }),
	]);
	assert.equal(result.needsReload, false);
	assert.deepEqual(result.changedContextIds, []);
	assert.deepEqual(result.state, board());
});
