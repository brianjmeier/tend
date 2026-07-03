// Slice 4 of the reimagine-tend plan: app/feed-source.js — the DOM-free
// snapshot+tail protocol every journal consumer rides. One module, two modes:
//   push — records arrive via deliver() (Tauri event locally, SSE in serve mode);
//          every payload carries {fromCursor, cursor, records} and a fromCursor
//          mismatch is a GAP: re-snapshot then fetch, never guess.
//   poll — remote profiles: self-scheduled fetch(cursor) with backoff, draining
//          hasMore immediately.
// "Gap-impossible" means: after any drop/mismatch the source re-anchors on a
// fresh snapshot cursor, so records can be missed on screen only between gap
// and re-anchor — never silently forever.

import assert from "node:assert/strict";
import test from "node:test";
import { createFeedSource } from "../packages/core/src/feed-source.js";

function harness({ mode, snapshotCursors = [], fetchPages = [], pollIntervalMs = 1000, maxIntervalMs = 60_000 }) {
	const calls = { snapshot: 0, fetch: [], records: [], gaps: 0, timers: [] };
	let timerId = 0;
	const pending = new Map();
	const source = createFeedSource({
		mode,
		pollIntervalMs,
		maxIntervalMs,
		snapshot: async () => {
			const cursor = snapshotCursors[Math.min(calls.snapshot, snapshotCursors.length - 1)];
			calls.snapshot += 1;
			return { cursor };
		},
		fetch: async (cursor, limit) => {
			calls.fetch.push({ cursor, limit });
			const page = fetchPages.shift();
			if (!page) return { records: [], cursor, hasMore: false };
			if (page.error) throw new Error(page.error);
			return page;
		},
		onRecords: (records) => calls.records.push(...records),
		onGap: () => {
			calls.gaps += 1;
		},
		setTimer: (fn, ms) => {
			timerId += 1;
			pending.set(timerId, fn);
			calls.timers.push(ms);
			return timerId;
		},
		clearTimer: (id) => pending.delete(id),
	});
	const fireTimer = async () => {
		const [id, fn] = [...pending.entries()].at(-1) ?? [];
		if (!fn) throw new Error("no timer armed");
		pending.delete(id);
		await fn();
	};
	return { source, calls, fireTimer, pendingCount: () => pending.size };
}

const rec = (id) => ({ v: 1, id, ts: "2026-07-01T12:00:00.000Z", class: "event", kind: "session_created", actor: { type: "system" }, data: {} });
const cur = (segment, offset) => ({ segment, offset });

test("poll mode: snapshot anchors the cursor, pages drain immediately, then the timer paces", async () => {
	const { source, calls, fireTimer } = harness({
		mode: "poll",
		snapshotCursors: [cur(1, 0)],
		fetchPages: [
			{ records: [rec("a"), rec("b")], cursor: cur(1, 200), hasMore: true },
			{ records: [rec("c")], cursor: cur(1, 300), hasMore: false },
			{ records: [], cursor: cur(1, 300), hasMore: false },
		],
		pollIntervalMs: 5000,
	});
	await source.start();

	assert.equal(calls.snapshot, 1);
	// hasMore drains in the same start() pass — no timer wait between pages.
	assert.deepEqual(
		calls.records.map((r) => r.id),
		["a", "b", "c"],
	);
	assert.deepEqual(calls.fetch[0].cursor, cur(1, 0));
	assert.deepEqual(calls.fetch[1].cursor, cur(1, 200));
	assert.deepEqual(source.cursor(), cur(1, 300));
	assert.deepEqual(calls.timers, [5000], "one pacing timer armed after the drain");

	await fireTimer();
	assert.equal(calls.fetch.length, 3, "timer fires the next fetch");
	assert.deepEqual(calls.timers, [5000, 5000]);

	source.stop();
});

test("poll mode: fetch failures back off up to the cap and reset on success", async () => {
	const { source, calls, fireTimer } = harness({
		mode: "poll",
		snapshotCursors: [cur(1, 0)],
		fetchPages: [
			{ error: "boom-1" },
			{ error: "boom-2" },
			{ error: "boom-3" },
			{ error: "boom-4" },
			{ records: [rec("ok")], cursor: cur(1, 100), hasMore: false },
			{ records: [], cursor: cur(1, 100), hasMore: false },
		],
		pollIntervalMs: 5000,
		maxIntervalMs: 20_000,
	});
	await source.start();
	await fireTimer();
	await fireTimer();
	await fireTimer();
	await fireTimer();
	await fireTimer();

	// 5s base doubles per consecutive failure, capped, and resets after success.
	assert.deepEqual(calls.timers, [5000, 10_000, 20_000, 20_000, 5000, 5000]);
	assert.deepEqual(
		calls.records.map((r) => r.id),
		["ok"],
	);
	source.stop();
});

test("poll mode: stop() clears the pacing timer", async () => {
	const { source, pendingCount } = harness({
		mode: "poll",
		snapshotCursors: [cur(1, 0)],
		fetchPages: [{ records: [], cursor: cur(1, 0), hasMore: false }],
	});
	await source.start();
	assert.equal(pendingCount(), 1);
	source.stop();
	assert.equal(pendingCount(), 0);
});

test("push mode: contiguous payloads deliver and advance the cursor; no timers armed", async () => {
	const { source, calls, pendingCount } = harness({
		mode: "push",
		snapshotCursors: [cur(1, 0)],
		fetchPages: [{ records: [], cursor: cur(1, 0), hasMore: false }],
	});
	await source.start();
	assert.equal(calls.snapshot, 1);

	await source.deliver({ fromCursor: cur(1, 0), cursor: cur(1, 120), records: [rec("a")] });
	await source.deliver({ fromCursor: cur(1, 120), cursor: cur(1, 240), records: [rec("b"), rec("c")] });
	assert.deepEqual(
		calls.records.map((r) => r.id),
		["a", "b", "c"],
	);
	assert.deepEqual(source.cursor(), cur(1, 240));
	assert.equal(calls.gaps, 0);
	assert.equal(pendingCount(), 0, "push mode arms no poll timers");
	source.stop();
});

test("push mode: an empty keepalive payload still advances the cursor", async () => {
	const { source, calls } = harness({
		mode: "push",
		snapshotCursors: [cur(1, 0)],
		fetchPages: [{ records: [], cursor: cur(1, 0), hasMore: false }],
	});
	await source.start();
	await source.deliver({ fromCursor: cur(1, 0), cursor: cur(2, 0), records: [] });
	assert.deepEqual(source.cursor(), cur(2, 0));
	assert.deepEqual(calls.records, []);
	source.stop();
});

test("push mode: a fromCursor mismatch is a gap — re-snapshot, refetch, never deliver the stale payload", async () => {
	const { source, calls } = harness({
		mode: "push",
		snapshotCursors: [cur(1, 0), cur(1, 500)],
		fetchPages: [
			{ records: [], cursor: cur(1, 0), hasMore: false },
			{ records: [rec("recovered")], cursor: cur(1, 600), hasMore: false },
		],
	});
	await source.start();
	await source.deliver({ fromCursor: cur(1, 0), cursor: cur(1, 120), records: [rec("a")] });

	// Payload from a different lineage (e.g. missed events while the listener was down).
	await source.deliver({ fromCursor: cur(1, 400), cursor: cur(1, 500), records: [rec("lost")] });

	assert.equal(calls.gaps, 1, "gap surfaced exactly once");
	assert.equal(calls.snapshot, 2, "re-anchored on a fresh snapshot");
	assert.ok(!calls.records.some((r) => r.id === "lost"), "stale payload is never delivered directly");
	assert.deepEqual(
		calls.records.map((r) => r.id),
		["a", "recovered"],
	);
	assert.deepEqual(source.cursor(), cur(1, 600));
	source.stop();
});

test("push mode: deliveries after stop() are ignored", async () => {
	const { source, calls } = harness({
		mode: "push",
		snapshotCursors: [cur(1, 0)],
		fetchPages: [{ records: [], cursor: cur(1, 0), hasMore: false }],
	});
	await source.start();
	source.stop();
	await source.deliver({ fromCursor: cur(1, 0), cursor: cur(1, 120), records: [rec("late")] });
	assert.deepEqual(calls.records, []);
});
