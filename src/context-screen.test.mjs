import assert from "node:assert/strict";
import test from "node:test";
import { classifyAttention } from "../packages/core/src/rail-groups.js";
import { contextScreen } from "../packages/core/src/context-screen.js";

// Fractal slice 4 — the DOM-free model behind the Context screen: cause slabs
// WITH their member rows, state groups under hairline headers (fixed order,
// empty groups omitted), machinery cards. Same honesty rule as the board:
// fixtures run through the real classifier.

const NOW = Date.parse("2026-07-02T12:00:00.000Z");
const ago = (mins) => new Date(NOW - mins * 60_000).toISOString();
const RPC_ERR = "rpc process is no longer running";

function fixture() {
	const board = {
		contexts: [
			{
				id: "babysitters",
				name: "PR Babysitters",
				sessions: [
					{ id: "s-1", title: "Resolve PR #2502 conflicts", status: "failed", lastError: RPC_ERR, updatedAt: ago(120) },
					{ id: "s-2", title: "Resolve PR #2503 conflicts", status: "failed", lastError: RPC_ERR, updatedAt: ago(180) },
					{ id: "s-4", title: "Resolve PR #2510 conflicts", status: "running", activity: "turn", lastActivityAt: ago(5) },
					{ id: "s-5", title: "Bump lockfile", status: "running", activity: "idle", lastActivityAt: ago(45) },
					{ id: "s-6", title: "Ship release notes", status: "closed", closedAt: ago(90) },
				],
				monitors: [{ id: "m-1", name: "Nightly Deploy", status: "stopped", note: "circuit open" }],
			},
		],
	};
	const ask = { kind: "ask_posted", contextId: "babysitters", sessionId: "s-5", ts: ago(30), data: { askId: "ask-1", title: "Which base branch?" } };
	const attention = classifyAttention({ board, records: [ask], now: NOW });
	return { context: board.contexts[0], attention };
}

test("contextScreen folds slabs with members and orders state groups", () => {
	const { context, attention } = fixture();
	const screen = contextScreen({ context, attention, now: NOW });

	assert.equal(screen.id, "babysitters");
	assert.equal(screen.name, "PR Babysitters");
	assert.equal(screen.sessionCount, 5);
	assert.deepEqual(screen.chips, { failed: 2, waiting: 1, working: 1, paused: true });

	// The slab carries its members (id + title + age), oldest age on the head.
	assert.equal(screen.slabs.length, 1);
	const slab = screen.slabs[0];
	assert.equal(slab.cause, "process-lost");
	assert.equal(slab.label, "Agent process lost");
	assert.equal(slab.count, 2);
	assert.equal(slab.reason, RPC_ERR);
	assert.equal(slab.age, "3h");
	assert.deepEqual(
		screen.slabs[0].members.map((m) => [m.id, m.title, m.age]),
		[
			["s-1", "Resolve PR #2502 conflicts", "2h"],
			["s-2", "Resolve PR #2503 conflicts", "3h"],
		],
	);

	// Groups: working → waiting → idle → done, empty groups omitted, folded
	// sessions never re-listed.
	assert.deepEqual(
		screen.groups.map((g) => [g.key, g.rows.map((r) => r.id)]),
		[
			["working", ["s-4"]],
			["waiting", ["s-5"]],
			["done", ["s-6"]],
		],
	);
	assert.equal(screen.groups[0].label, "Working");
	assert.equal(screen.groups[0].rows[0].state, "working");
	assert.equal(screen.groups[0].rows[0].age, "5m");

	assert.deepEqual(screen.machinery, [
		{ name: "Nightly Deploy", status: "stopped", note: "circuit open", running: false },
	]);
});

test("contextScreen is pure and survives degenerate input", () => {
	const { context, attention } = fixture();
	const snap = JSON.stringify({ context, attention });
	contextScreen({ context, attention, now: NOW });
	assert.equal(JSON.stringify({ context, attention }), snap);

	const empty = contextScreen({});
	assert.deepEqual(empty.slabs, []);
	assert.deepEqual(empty.groups, []);
	assert.deepEqual(empty.machinery, []);
});
