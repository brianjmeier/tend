// Slice 4 of the reimagine-tend plan: app/feed-channel.js — the thin adapter
// that maps each transport's primitives onto createFeedSource inputs. The
// board wiring (slice 5) composes: source.start() → channel.subscribeTail(
// source.cursor(), source.deliver) — and re-subscribes from onGap.
//
//   desktop → push: invoke tend_journal_subscribe {cursor}, then Tauri events
//   serve   → push: per-connection SSE tail at /journal?since (token in query)
//   remote  → poll: no tail; feed-source paces tend_journal_get cursor-polls
//
// Push payloads are {fromCursor, cursor, records} on BOTH push transports —
// byte-parity pinned in transport-invoke.test.mjs.

import assert from "node:assert/strict";
import test from "node:test";
import { createFeedChannel } from "../packages/core/src/feed-channel.js";
import { JOURNAL_RECORDS_EVENT } from "../packages/core/src/transport-invoke.js";

function recorder() {
	const calls = [];
	return {
		calls,
		invoke: async (command, request) => {
			calls.push({ command, request });
			if (command === "tend_journal_get" && request?.bootstrap) {
				return { bootstrapVersion: 1, records: [{ id: "before-launch" }], cursor: { segment: 3, offset: 700 }, hasMore: false };
			}
			if (command === "tend_journal_get") {
				return { records: [{ id: "r1" }], cursor: { segment: 3, offset: 900 }, hasMore: false };
			}
			if (command === "tend_journal_subscribe") return { subscriptionId: 7 };
			return { unsubscribed: true };
		},
	};
}

test("desktop channel: push mode, bounded bootstrap snapshot, cursor-threaded fetch", async () => {
	const { calls, invoke } = recorder();
	const channel = createFeedChannel({ mode: "desktop", invoke, subscribe: () => () => {} });

	assert.equal(channel.mode, "push");

	const snap = await channel.snapshot();
	assert.deepEqual(snap, { records: [{ id: "before-launch" }], cursor: { segment: 3, offset: 700 } });
	assert.deepEqual(calls[0], { command: "tend_journal_get", request: { bootstrap: true, limit: 200 } });

	const page = await channel.fetch({ segment: 3, offset: 700 }, 50);
	assert.deepEqual(
		calls[1],
		{ command: "tend_journal_get", request: { cursor: { segment: 3, offset: 700 }, limit: 50 } },
	);
	assert.equal(page.records.length, 1);
});

test("channel rejects an unversioned bootstrap instead of misreading an older backend's first page as a recent tail", async () => {
	const channel = createFeedChannel({
		mode: "remote",
		invoke: async () => ({ records: [{ id: "oldest-not-newest" }], cursor: { segment: 1, offset: 10 }, hasMore: true }),
	});
	await assert.rejects(channel.snapshot(), /bootstrap protocol/i);
});

test("desktop channel: subscribeTail starts the native tail from the cursor and routes Tauri events", async () => {
	const { calls, invoke } = recorder();
	const listeners = new Map();
	let unsubscribed = 0;
	const subscribe = (eventName, handler) => {
		listeners.set(eventName, handler);
		return () => {
			unsubscribed += 1;
			listeners.delete(eventName);
		};
	};
	const channel = createFeedChannel({ mode: "desktop", invoke, subscribe });

	const delivered = [];
	const stop = await channel.subscribeTail({ segment: 1, offset: 0 }, (payload) => delivered.push(payload));

	assert.deepEqual(
		calls.find((c) => c.command === "tend_journal_subscribe"),
		{ command: "tend_journal_subscribe", request: { cursor: { segment: 1, offset: 0 } } },
	);
	const handler = listeners.get(JOURNAL_RECORDS_EVENT);
	assert.ok(handler, "listens on the journal records event");

	const payload = { fromCursor: { segment: 1, offset: 0 }, cursor: { segment: 1, offset: 120 }, records: [{ id: "a" }] };
	// Tauri listeners receive { payload }; the channel unwraps it.
	handler({ payload });
	assert.deepEqual(delivered, [payload]);

	stop();
	stop();
	assert.equal(unsubscribed, 1);
	assert.deepEqual(
		calls.filter((call) => call.command === "tend_journal_unsubscribe"),
		[{ command: "tend_journal_unsubscribe", request: { subscriptionId: 7 } }],
		"desktop teardown cancels the native tail exactly once",
	);
});

test("serve channel: subscribeTail opens the /journal SSE URL with token + cursor and parses frames", async () => {
	const { invoke } = recorder();
	const opened = [];
	let closed = 0;
	const openStream = (url, handler) => {
		opened.push({ url, handler });
		return () => {
			closed += 1;
		};
	};
	const channel = createFeedChannel({
		mode: "serve",
		invoke,
		openStream,
		serve: { base: "", token: "tok en" },
	});

	assert.equal(channel.mode, "push");
	const delivered = [];
	const stop = await channel.subscribeTail({ segment: 2, offset: 40 }, (payload) => delivered.push(payload));

	assert.equal(opened.length, 1);
	const url = new URL(opened[0].url, "http://127.0.0.1:1");
	assert.equal(url.pathname, "/journal");
	assert.equal(url.searchParams.get("token"), "tok en");
	assert.equal(url.searchParams.get("segment"), "2");
	assert.equal(url.searchParams.get("offset"), "40");

	const payload = { fromCursor: { segment: 2, offset: 40 }, cursor: { segment: 2, offset: 90 }, records: [] };
	opened[0].handler(JSON.stringify(payload));
	assert.deepEqual(delivered, [payload]);

	stop();
	assert.equal(closed, 1);
});

test("remote channel: poll mode with no tail to subscribe", async () => {
	const { calls, invoke } = recorder();
	const channel = createFeedChannel({ mode: "remote", invoke });

	assert.equal(channel.mode, "poll");
	assert.equal(channel.subscribeTail, null);

	await channel.snapshot();
	await channel.fetch({ segment: 1, offset: 0 }, undefined);
	assert.deepEqual(calls[0].request, { bootstrap: true, limit: 200 });
	assert.deepEqual(calls[1].request, { cursor: { segment: 1, offset: 0 } }, "limit omitted when undefined");
});
