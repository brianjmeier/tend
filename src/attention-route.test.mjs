import assert from "node:assert/strict";
import test from "node:test";
import { classifyAttention } from "../packages/core/src/rail-groups.js";
import { nextFire } from "../packages/core/src/attention-route.js";

// Fractal slice 8 — the attention router behind `n`/the need-you chip.
// Ordering: biggest cause fold first (groupWaitingByCause order), oldest
// first inside a fold. Subjects already VISIBLE in any pane are skipped
// (design rule 5); the current subject is skipped; wraps around; null when
// nothing waits.

const NOW = Date.parse("2026-07-02T12:00:00.000Z");
const ago = (mins) => new Date(NOW - mins * 60_000).toISOString();
const RPC = "rpc process is no longer running";

function attention() {
	const board = {
		contexts: [
			{
				id: "busy",
				name: "Busy",
				sessions: [
					{ id: "s-1", title: "PR #1", status: "failed", lastError: RPC, updatedAt: ago(120) },
					{ id: "s-2", title: "PR #2", status: "failed", lastError: RPC, updatedAt: ago(300) },
				],
			},
			{
				id: "solo",
				name: "Solo",
				sessions: [
					{ id: "s-9", title: "PR #9", status: "failed", lastError: "weird explosion", updatedAt: ago(60) },
				],
			},
		],
	};
	return classifyAttention({ board, records: [], now: NOW });
}

const pane = (state) => ({ id: "p", screenState: state });

test("nextFire orders biggest fold first, oldest first inside the fold", () => {
	const first = nextFire({ attention: attention(), panes: [pane({ level: "board" })] });
	// process-lost fold (2 members) beats the 1-member "other"; s-2 is older.
	assert.equal(first.sessionId, "s-2");
	assert.equal(first.contextId, "busy");
});

test("nextFire skips the current subject and wraps", () => {
	const att = attention();
	const second = nextFire({ attention: att, panes: [pane({ level: "board" })], current: { sessionId: "s-2" } });
	assert.equal(second.sessionId, "s-1");
	const third = nextFire({ attention: att, panes: [pane({ level: "board" })], current: { sessionId: "s-9" } });
	assert.equal(third.sessionId, "s-2", "wraps back to the head of the order");
});

test("nextFire skips subjects visible in ANY pane (rule 5)", () => {
	const att = attention();
	const panes = [
		pane({ level: "session", contextId: "busy", sessionId: "s-2" }),
		pane({ level: "board" }),
	];
	assert.equal(nextFire({ attention: att, panes }).sessionId, "s-1");
	// All waiting subjects visible → nothing to fire at.
	const all = [
		pane({ level: "session", contextId: "busy", sessionId: "s-2" }),
		pane({ level: "session", contextId: "busy", sessionId: "s-1" }),
		pane({ level: "session", contextId: "solo", sessionId: "s-9" }),
	];
	assert.equal(nextFire({ attention: att, panes: all }), null);
});

test("nextFire is null on a quiet fleet and tolerates degenerate input", () => {
	assert.equal(nextFire({ attention: { waiting: [] }, panes: [] }), null);
	assert.equal(nextFire({}), null);
});
