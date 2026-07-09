// Slice 4 of the reimagine-tend plan: app/feed-source.js — the DOM-free
// snapshot+tail protocol every journal consumer rides. One module, two modes:
//   push — records arrive via deliver() (Tauri event locally, SSE in serve mode);
//          every payload carries {fromCursor, cursor, records} and a fromCursor
//          mismatch is a GAP: fetch from the last known cursor, never guess.
//   poll — remote profiles: self-scheduled fetch(cursor) with backoff, draining
//          hasMore immediately.
// "Gap-impossible" means: after any drop/mismatch the source reads forward
// from its last known-good cursor before the owner replaces the tail.

import assert from "node:assert/strict";
import test from "node:test";
import { createFeedSource } from "../packages/core/src/feed-source.js";

function harness({ mode, snapshotCursors = [], snapshotRecords = [], fetchPages = [], pollIntervalMs = 1000, maxIntervalMs = 60_000 }) {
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
			return { cursor, records: snapshotRecords };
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

test("startup delivers bounded pre-launch records before reading forward from the snapshot cursor", async () => {
	const { source, calls } = harness({
		mode: "push",
		snapshotCursors: [cur(2, 400)],
		snapshotRecords: [rec("pre-launch-ask")],
		fetchPages: [{ records: [rec("raced-append")], cursor: cur(2, 500), hasMore: false }],
	});
	await source.start();

	assert.deepEqual(calls.records.map((record) => record.id), ["pre-launch-ask", "raced-append"]);
	assert.deepEqual(calls.fetch[0].cursor, cur(2, 400), "the bootstrap cursor closes the read/subscribe race");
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

test("push mode: a fromCursor mismatch catches up from the last known-good cursor", async () => {
	const { source, calls } = harness({
		mode: "push",
		snapshotCursors: [cur(1, 0)],
		fetchPages: [
			{ records: [], cursor: cur(1, 0), hasMore: false },
			{ records: [rec("missed-a"), rec("missed-b")], cursor: cur(1, 500), hasMore: false },
		],
	});
	await source.start();
	await source.deliver({ fromCursor: cur(1, 0), cursor: cur(1, 120), records: [rec("a")] });

	// Payload from a different lineage (e.g. missed events while the listener was down).
	const outcome = await source.deliver({ fromCursor: cur(1, 400), cursor: cur(1, 500), records: [rec("stale")] });

	assert.equal(calls.gaps, 1, "gap surfaced exactly once");
	assert.equal(calls.snapshot, 1, "gap recovery does not jump to a latest cursor");
	assert.deepEqual(calls.fetch.at(-1), { cursor: cur(1, 120), limit: undefined });
	assert.ok(!calls.records.some((r) => r.id === "stale"), "stale payload is never delivered directly");
	assert.deepEqual(
		calls.records.map((r) => r.id),
		["a", "missed-a", "missed-b"],
	);
	assert.deepEqual(source.cursor(), cur(1, 500));
	assert.deepEqual(outcome, { gap: true });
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
