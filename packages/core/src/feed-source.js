// app/feed-source.js
// DOM-free snapshot+tail protocol for the Journal (reimagine-tend slice 4).
// One module, two modes:
//   push — records arrive via deliver() (Tauri event on desktop, SSE in serve
//          mode). Every payload carries {fromCursor, cursor, records}; a
//          fromCursor that doesn't match the source's current cursor is a GAP.
//   poll — remote profiles: self-scheduled fetch(cursor) with exponential
//          backoff on failure, draining hasMore pages immediately.
//
// The gap rule makes resume gap-impossible rather than gap-unlikely: a
// mismatched payload is NEVER applied. The source reads forward from its last
// known-good cursor before the owner attaches a replacement tail, so the
// journal on disk stays the only truth without skipping the missing interval.
//
// Pure logic: timers, snapshot, fetch, and delivery are all injected. Shared
// by the webview (app/main.js wires real invoke/event channels) and node tests.

export function createFeedSource(options) {
	const {
		mode,
		snapshot,
		fetch,
		onRecords,
		onGap,
		pollIntervalMs = 5000,
		maxIntervalMs = 60_000,
		setTimer = (fn, ms) => setTimeout(fn, ms),
		clearTimer = (id) => clearTimeout(id),
	} = options;

	let cursor;
	let running = false;
	let timer;
	let failures = 0;

	function sameCursor(a, b) {
		return Boolean(a) && Boolean(b) && a.segment === b.segment && a.offset === b.offset;
	}

	// Re-anchor on the authoritative tail point. Called at start and after gaps.
	async function anchor() {
		const snap = await snapshot();
		if (Array.isArray(snap.records) && snap.records.length > 0) onRecords(snap.records);
		cursor = snap.cursor;
	}

	// Fetch forward from the cursor until the journal has no complete unconsumed
	// line left. Pages drain back-to-back — pacing belongs to the timer, not here.
	async function drain() {
		while (running) {
			const page = await fetch(cursor, undefined);
			cursor = page.cursor;
			if (page.records.length > 0) onRecords(page.records);
			if (!page.hasMore) break;
		}
	}

	async function drainCounted() {
		try {
			await drain();
			failures = 0;
		} catch {
			failures += 1;
		}
	}

	// Base interval, doubling per consecutive failure past the first, capped.
	// Mirrors the board poll's calm-under-failure discipline.
	function nextInterval() {
		return Math.min(pollIntervalMs * 2 ** Math.max(0, failures - 1), maxIntervalMs);
	}

	function schedule() {
		if (!running || mode !== "poll") return;
		timer = setTimer(tick, nextInterval());
	}

	async function tick() {
		timer = undefined;
		if (!running) return;
		await drainCounted();
		schedule();
	}

	async function start() {
		running = true;
		await anchor();
		// Both modes catch up once from the snapshot cursor; push mode then relies
		// on deliver(), poll mode on the pacing timer.
		await drainCounted();
		schedule();
	}

	function stop() {
		running = false;
		if (timer !== undefined) {
			clearTimer(timer);
			timer = undefined;
		}
	}

	async function deliver(payload) {
		if (!running || mode !== "push") return;
		if (!payload || !sameCursor(payload.fromCursor, cursor)) {
			// Lineage break: stop the current tail immediately, then read forward
			// from our last known-good cursor. Jumping to a fresh latest cursor here
			// would permanently skip the records that make up the gap.
			onGap();
			await drain();
			return { gap: true };
		}
		cursor = payload.cursor;
		if (Array.isArray(payload.records) && payload.records.length > 0) onRecords(payload.records);
	}

	return { start, stop, deliver, catchUp: drain, cursor: () => cursor };
}
