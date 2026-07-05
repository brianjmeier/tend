// Behavior lock for the hardened session-activity machine (herdr-inspired,
// reimplemented). The machine turns raw Pi lifecycle events into a stable
// activity stream: no idle flap between turns, no false idle during provider
// auto-retry, and provider failures that never recover surface as "blocked".

import assert from "node:assert/strict";
import test from "node:test";

import { createActivityMachine, retryableErrorMessage } from "../src/session-activity-machine.mjs";

// Deterministic timer harness: timers fire only when the test says so.
function fakeTimers() {
	let nextId = 1;
	const pending = new Map();
	return {
		setTimer(fn, ms) {
			const id = nextId++;
			pending.set(id, { fn, ms });
			return id;
		},
		clearTimer(id) {
			pending.delete(id);
		},
		fire(predicate = () => true) {
			for (const [id, timer] of [...pending.entries()]) {
				if (!predicate(timer)) continue;
				pending.delete(id);
				timer.fn();
			}
		},
		count() {
			return pending.size;
		},
	};
}

function harness(overrides = {}) {
	const timers = fakeTimers();
	const published = [];
	const machine = createActivityMachine({
		idleDebounceMs: 250,
		retryGraceMs: 2500,
		publish: (activity, message) => published.push({ activity, message }),
		setTimer: timers.setTimer,
		clearTimer: timers.clearTimer,
		...overrides,
	});
	return { machine, timers, published };
}

const retryableEnd = (errorMessage) => [
	{ role: "user", content: "do it" },
	{ role: "assistant", stopReason: "error", errorMessage },
];

test("agent loop publishes turn on start and idle only after the debounce", () => {
	const { machine, timers, published } = harness();
	machine.agentStart();
	assert.deepEqual(published, [{ activity: "turn", message: undefined }]);

	machine.agentEnd([]);
	assert.equal(published.length, 1, "idle is debounced, not published synchronously");
	timers.fire();
	assert.deepEqual(published.at(-1), { activity: "idle", message: undefined });
});

test("a new agent loop within the debounce window suppresses the idle flap", () => {
	const { machine, timers, published } = harness();
	machine.agentStart();
	machine.agentEnd([]);
	machine.agentStart(); // user follows up before the debounce fires
	timers.fire();
	assert.deepEqual(
		published.map((p) => p.activity),
		["turn"],
		"turn -> turn dedupes; no intermediate idle was ever published",
	);
});

test("duplicate agent_end while inactive is ignored", () => {
	const { machine, timers, published } = harness();
	machine.agentStart();
	machine.agentEnd(retryableEnd("503 service unavailable"));
	const before = published.length;
	machine.agentEnd([]); // late duplicate end must not cancel the retry hold
	assert.equal(published.length, before);
	assert.equal(timers.count(), 1, "retry grace timer survives the duplicate end");
	timers.fire();
	assert.deepEqual(published.at(-1), { activity: "blocked", message: "503 service unavailable" });
});

test("retryable provider error holds turn, then escalates to blocked after the grace period", () => {
	const { machine, timers, published } = harness();
	machine.agentStart();
	machine.agentEnd(retryableEnd("provider returned error: overloaded"));
	assert.deepEqual(published.at(-1), { activity: "turn", message: undefined }, "hold keeps the session working during auto-retry");
	timers.fire();
	assert.deepEqual(published.at(-1), { activity: "blocked", message: "provider returned error: overloaded" });
});

test("a successful retry (agent_start during the hold) clears the failure path", () => {
	const { machine, timers, published } = harness();
	machine.agentStart();
	machine.agentEnd(retryableEnd("rate limit"));
	machine.agentStart(); // Pi's auto-retry kicked in
	timers.fire();
	assert.ok(!published.some((p) => p.activity === "blocked"), "no blocked publish after recovery");
	assert.deepEqual(published.at(-1), { activity: "turn", message: undefined });
});

test("non-retryable error ends settle to idle, not blocked", () => {
	const { machine, timers, published } = harness();
	machine.agentStart();
	machine.agentEnd([{ role: "assistant", stopReason: "error", errorMessage: "tool crashed: segfault" }]);
	timers.fire();
	assert.deepEqual(published.at(-1), { activity: "idle", message: undefined });
});

test("reset(active) force-publishes so a reload mid-run recovers the working state", () => {
	const { machine, published } = harness();
	machine.reset(true);
	assert.deepEqual(published, [{ activity: "turn", message: undefined }]);
	machine.reset(true); // force: same state still republishes (refresh after rebind)
	assert.equal(published.length, 2);
	machine.reset(false);
	assert.deepEqual(published.at(-1), { activity: "idle", message: undefined });
});

test("pulse republishes turn to refresh freshness, but never invents a turn while idle", () => {
	const { machine, published } = harness();
	machine.pulse();
	assert.equal(published.length, 0, "pulse while idle publishes nothing");
	machine.agentStart();
	machine.pulse();
	machine.pulse();
	assert.deepEqual(
		published.map((p) => p.activity),
		["turn", "turn", "turn"],
		"each pulse republishes turn (heartbeat freshness)",
	);
});

test("external blockers pin blocked with their label and unwind by count", () => {
	const { machine, published } = harness();
	machine.agentStart();
	machine.blocked(true, "Approve: git push");
	assert.deepEqual(published.at(-1), { activity: "blocked", message: "Approve: git push" });
	machine.blocked(true, "Question: base branch?");
	machine.blocked(false);
	assert.deepEqual(published.at(-1), { activity: "blocked", message: "Question: base branch?" });
	machine.blocked(false);
	assert.deepEqual(published.at(-1), { activity: "turn", message: undefined }, "agent is still mid-loop underneath");
});

test("zero debounce publishes idle synchronously (test/env escape hatch)", () => {
	const { machine, published } = harness({ idleDebounceMs: 0 });
	machine.agentStart();
	machine.agentEnd([]);
	assert.deepEqual(published.at(-1), { activity: "idle", message: undefined });
});

test("dispose cancels pending timers so a torn-down runtime cannot publish late", () => {
	const { machine, timers, published } = harness();
	machine.agentStart();
	machine.agentEnd([]);
	machine.dispose();
	timers.fire();
	assert.deepEqual(published.map((p) => p.activity), ["turn"], "no idle after dispose");
});

test("retryableErrorMessage matches provider/transport failures and only on error stops", () => {
	assert.equal(retryableErrorMessage(retryableEnd("Error: 429 Too Many Requests")), "Error: 429 Too Many Requests");
	assert.ok(retryableErrorMessage(retryableEnd("socket hang up")));
	assert.ok(retryableErrorMessage(retryableEnd("upstream connect error, reset before headers")));
	assert.equal(retryableErrorMessage([{ role: "assistant", stopReason: "stop", errorMessage: "429" }]), undefined, "non-error stop is not retryable");
	assert.equal(retryableErrorMessage(retryableEnd("syntax error in tool args")), undefined, "unrelated errors are not retryable");
	assert.equal(retryableErrorMessage([]), undefined);
	assert.equal(retryableErrorMessage(undefined), undefined);
	// stopReason error with empty message still holds: an unnamed provider error.
	assert.equal(retryableErrorMessage([{ role: "assistant", stopReason: "error", errorMessage: "" }]), undefined);
});
