// `tend wait` — the coordination primitive (herdr learning): block until a
// session reaches an attention state and/or its RPC log matches a regex.
// Deps (readRecord/readLog/sleep/now) are injected so the loop is deterministic.
// Harness mirrors tend-runtime-journal.test.mjs (temp PI_TEND_HOME +
// cache-busted runtime import).

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const RUNTIME_FILE = path.join(DIR, "..", "tools", "tend-runtime.mjs");

async function loadRuntime(home) {
	process.env.PI_TEND_HOME = home;
	const url = new URL(pathToFileURL(RUNTIME_FILE));
	url.searchParams.set("home", home);
	url.searchParams.set("t", String(Date.now()) + Math.random().toString(36).slice(2));
	return import(url.href);
}

// A fake clock + instant sleep: every sleep advances the clock by the interval.
function fakeTime(startMs = 0) {
	let now = startMs;
	return {
		now: () => now,
		sleep: async (ms) => {
			now += ms;
		},
	};
}

const session = (overrides = {}) => ({
	id: "sess-w1",
	contextId: "working",
	status: "running",
	...overrides,
});

let home;
let rt;

test.before(async () => {
	home = mkdtempSync(path.join(tmpdir(), "tend-wait-test-"));
	rt = await loadRuntime(home);
});

test.after(() => {
	rmSync(home, { recursive: true, force: true });
});

test("resolves as soon as the session reaches a wanted state", async () => {
	const time = fakeTime();
	const records = [session({ activity: "turn" }), session({ activity: "turn" }), session({ activity: "blocked", activityMessage: "503" })];
	const result = await rt.waitForSession("sess-w1", {
		states: ["blocked", "done"],
		timeoutMs: 10_000,
		intervalMs: 100,
		deps: { readRecord: () => records.shift() ?? session({ activity: "blocked", activityMessage: "503" }), readLog: () => "", ...time },
	});
	assert.equal(result.matched, "state");
	assert.equal(result.state, "blocked");
	assert.equal(result.activityMessage, "503");
	assert.equal(result.sessionId, "sess-w1");
});

test("the done state matches finished-but-unseen sessions, same rules as the board", async () => {
	const time = fakeTime(Date.parse("2026-07-04T12:00:00Z"));
	const finished = session({ activity: "idle", lastActivityAt: "2026-07-04T11:59:00.000Z" });
	const result = await rt.waitForSession("sess-w1", {
		states: ["done"],
		timeoutMs: 1_000,
		deps: { readRecord: () => finished, readLog: () => "", ...time },
	});
	assert.equal(result.state, "done");
});

test("matches a regex against the RPC log tail, ANSI stripped", async () => {
	const time = fakeTime();
	const logs = ["starting up", "starting up\n\x1b[32mserver ready\x1b[0m on port 3000"];
	const result = await rt.waitForSession("sess-w1", {
		match: "server\\s+ready",
		timeoutMs: 10_000,
		intervalMs: 100,
		deps: { readRecord: () => session(), readLog: () => logs.shift() ?? logs[0] ?? "", ...time },
	});
	assert.equal(result.matched, "output");
	assert.equal(result.line, "server ready on port 3000", "matched line is control-sequence free");
});

test("times out with WAIT_TIMEOUT and the last observed state", async () => {
	const time = fakeTime();
	await assert.rejects(
		rt.waitForSession("sess-w1", {
			states: ["done"],
			timeoutMs: 1_000,
			intervalMs: 250,
			deps: { readRecord: () => session({ activity: "turn" }), readLog: () => "", ...time },
		}),
		(error) => {
			assert.equal(error.code, "WAIT_TIMEOUT");
			assert.match(error.message, /last state: running/);
			return true;
		},
	);
	assert.ok(time.now() >= 1_000, "the fake clock actually advanced to the deadline");
});

test("rejects unknown states and empty criteria up front", async () => {
	await assert.rejects(rt.waitForSession("sess-w1", { states: ["sleepy"] }), /Unknown wait state: sleepy/);
	await assert.rejects(rt.waitForSession("sess-w1", {}), /wait requires --state and\/or --match/);
});
