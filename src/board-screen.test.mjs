import assert from "node:assert/strict";
import test from "node:test";
import { classifyAttention } from "../packages/core/src/rail-groups.js";
import { boardHeadline, contextCard } from "../packages/core/src/board-screen.js";

// Fractal slice 3 — the DOM-free models behind the Board screen. The rail is
// dead; its classifier (classifyAttention + groupWaitingByCause) now feeds a
// headline strip and per-context cause rollups. Fixtures run through the REAL
// classifier so these models can never drift from its shapes.

const NOW = Date.parse("2026-07-02T12:00:00.000Z");
const ago = (mins) => new Date(NOW - mins * 60_000).toISOString();

const RPC_ERR = "rpc process is no longer running";
const WS_ERR = "workspace refresh failed: diverging from origin";

function fixtureBoard() {
	return {
		contexts: [
			{
				id: "babysitters",
				name: "PR Babysitters",
				sessions: [
					{ id: "s-1", title: "Resolve PR #2502 conflicts", status: "failed", lastError: RPC_ERR, updatedAt: ago(120) },
					{ id: "s-2", title: "Resolve PR #2503 conflicts", status: "failed", lastError: RPC_ERR, updatedAt: ago(180) },
					{ id: "s-3", title: "Resolve PR #2507 conflicts", status: "failed", lastError: WS_ERR, updatedAt: ago(360) },
					{ id: "s-4", title: "Resolve PR #2510 conflicts", status: "running", activity: "turn", lastActivityAt: ago(5) },
					{ id: "s-5", title: "Bump lockfile", status: "running", activity: "idle", lastActivityAt: ago(45) },
					{ id: "s-6", title: "Ship release notes", status: "closed", closedAt: ago(90) },
				],
				monitors: [{ id: "m-1", name: "Nightly Deploy", status: "stopped", note: "circuit open" }],
			},
			{
				id: "reviewers",
				name: "PR Reviewers",
				sessions: [{ id: "s-9", name: "review-sweep", status: "running", activity: "turn", lastActivityAt: ago(2) }],
				monitors: [{ id: "m-2", name: "Queue Sweep", status: "running" }],
			},
		],
	};
}

const ASK_RECORD = {
	kind: "ask_posted",
	contextId: "babysitters",
	sessionId: "s-5",
	ts: ago(30),
	data: { askId: "ask-1", title: "Which base branch should I target?" },
};

function fixture() {
	const board = fixtureBoard();
	const attention = classifyAttention({ board, records: [ASK_RECORD], now: NOW });
	return { board, attention };
}

test("boardHeadline folds the fleet into one strip model", () => {
	const { board, attention } = fixture();
	const head = boardHeadline({ attention, board });

	assert.equal(head.clear, false);
	// s-1 + s-2 (process-lost), s-3 (workspace), the unanswered ask = 4.
	assert.equal(head.total, 4);
	// Cause breakdown: biggest fold first, labels lowercased, dot-separated.
	assert.equal(head.causeText, "2 agent process lost · 1 workspace trouble · 1 questions for you");
	assert.equal(head.sessionCount, 7);
	assert.equal(head.monitorsUp, 1);
	assert.equal(head.monitorsAll, 2);
	assert.equal(head.automationPaused, true);
});

test("boardHeadline reads all-clear when nothing waits", () => {
	const board = {
		contexts: [
			{
				id: "reviewers",
				name: "PR Reviewers",
				sessions: [{ id: "s-9", status: "running", activity: "turn", lastActivityAt: ago(2) }],
				monitors: [{ id: "m-2", name: "Queue Sweep", status: "running" }],
			},
		],
	};
	const attention = classifyAttention({ board, records: [], now: NOW });
	const head = boardHeadline({ attention, board });
	assert.equal(head.clear, true);
	assert.equal(head.total, 0);
	assert.equal(head.causeText, "");
	assert.equal(head.sessionCount, 1);
	assert.equal(head.automationPaused, false);
});

test("contextCard folds failures into cause rows and keeps the rest as state rows", () => {
	const { board, attention } = fixture();
	const card = contextCard({ context: board.contexts[0], attention, now: NOW });

	assert.equal(card.id, "babysitters");
	assert.equal(card.name, "PR Babysitters");
	assert.equal(card.sessionCount, 6);

	// Chips count STATES: 3 failed, 1 ask-waiting, 1 working, paused monitor.
	assert.deepEqual(card.chips, { failed: 3, waiting: 1, working: 1, paused: true });

	// Cause rows: biggest first, members folded OUT of the plain rows, the
	// sanitized reason quoted, the age of the OLDEST member shown.
	assert.equal(card.causeRows.length, 2);
	const [lost, ws] = card.causeRows;
	assert.equal(lost.cause, "process-lost");
	assert.equal(lost.label, "Agent process lost");
	assert.equal(lost.count, 2);
	assert.deepEqual(lost.sessionIds.sort(), ["s-1", "s-2"]);
	assert.equal(lost.reason, RPC_ERR);
	assert.equal(lost.age, "3h");
	assert.equal(ws.cause, "workspace");
	assert.equal(ws.count, 1);
	assert.deepEqual(ws.sessionIds, ["s-3"]);
	assert.equal(ws.age, "6h");

	// Rows: folded sessions gone; the ask marks s-5 waiting; closed reads done.
	assert.deepEqual(
		card.rows.map((row) => [row.id, row.state]),
		[
			["s-4", "working"],
			["s-5", "waiting"],
			["s-6", "done"],
		],
	);
	const working = card.rows[0];
	assert.equal(working.title, "Resolve PR #2510 conflicts");
	assert.equal(working.age, "5m");

	// Machinery mirrors the monitors, truthfully (stopped is never ok).
	assert.deepEqual(card.machinery, [
		{ name: "Nightly Deploy", status: "stopped", note: "circuit open", running: false },
	]);
});

test("contextCard on a healthy context has no cause rows and no paused chip", () => {
	const { board, attention } = fixture();
	const card = contextCard({ context: board.contexts[1], attention, now: NOW });
	assert.deepEqual(card.causeRows, []);
	assert.deepEqual(card.chips, { failed: 0, waiting: 0, working: 1, paused: false });
	assert.deepEqual(
		card.rows.map((row) => [row.id, row.state, row.title]),
		[["s-9", "working", "review-sweep"]],
	);
	assert.deepEqual(card.machinery, [{ name: "Queue Sweep", status: "running", note: "", running: true }]);
});

test("models are pure: inputs are never mutated, degenerate inputs never throw", () => {
	const { board, attention } = fixture();
	const boardSnap = JSON.stringify(board);
	const attentionSnap = JSON.stringify(attention);
	boardHeadline({ attention, board });
	contextCard({ context: board.contexts[0], attention, now: NOW });
	assert.equal(JSON.stringify(board), boardSnap);
	assert.equal(JSON.stringify(attention), attentionSnap);

	assert.equal(boardHeadline({}).clear, true);
	assert.deepEqual(contextCard({}).rows, []);
	assert.deepEqual(contextCard({ context: { id: "x" } }).causeRows, []);
});
