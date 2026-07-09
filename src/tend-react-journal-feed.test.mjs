import assert from "node:assert/strict";
import test from "node:test";

import {
	JOURNAL_RECORD_TAIL_CAP,
	appendRecentJournalRecords,
	createJournalFeedController,
	journalFeedMode,
	openJournalEventStream,
	unwrapFeedResult,
} from "../react-app/src/state/journalFeed.js";
import { buildBoardOverview } from "../react-app/src/state/boardOverview.js";

test("recent Journal records stay ordered and bounded for React attention projections", () => {
	const existing = Array.from({ length: JOURNAL_RECORD_TAIL_CAP - 1 }, (_, index) => ({ id: `old-${index}` }));
	const next = appendRecentJournalRecords(existing, [{ id: "new-a" }, null, { id: "new-b" }]);

	assert.equal(next.length, JOURNAL_RECORD_TAIL_CAP);
	assert.equal(next[0].id, "old-1");
	assert.deepEqual(next.slice(-2).map((record) => record.id), ["new-a", "new-b"]);
	assert.equal(existing.length, JOURNAL_RECORD_TAIL_CAP - 1, "the prior React state is not mutated");
});

test("retained pre-launch asks hydrate before live delivery and answers in the same window clear them", async () => {
	const board = { contexts: [{ id: "build", name: "Build", sessions: [], monitors: [] }] };
	const posted = {
		id: "post-1",
		kind: "ask_posted",
		contextId: "build",
		sessionId: "session-1",
		ts: "2026-07-09T12:00:00.000Z",
		data: { askId: "ask-1", title: "Choose a release channel" },
	};
	const answered = {
		id: "answer-1",
		kind: "ask_answered",
		contextId: "build",
		sessionId: "session-1",
		ts: "2026-07-09T12:02:00.000Z",
		data: { askId: "ask-1" },
	};
	let records = [];
	const controller = createJournalFeedController({
		mode: "desktop",
		invokeTend: async (command, request) => {
			if (command === "tend_journal_get" && request.bootstrap) {
				return { ok: true, data: { bootstrapVersion: 1, records: [posted, answered], cursor: cursor(40), hasMore: false } };
			}
			if (command === "tend_journal_get") {
				return { ok: true, data: { records: [], cursor: request.cursor, hasMore: false } };
			}
			if (command === "tend_journal_subscribe") return { ok: true, data: { subscriptionId: 1 } };
			return { ok: true, data: {} };
		},
		subscribe: () => () => {},
		initialBoard: board,
		onBoard: () => {},
		onRecords: (batch) => {
			records = appendRecentJournalRecords(records, batch);
		},
		reloadBoard: async () => undefined,
	});

	await controller.start();
	assert.deepEqual(records.map((record) => record.id), ["post-1", "answer-1"]);
	assert.equal(buildBoardOverview({ board, records, now: Date.parse("2026-07-09T12:03:00.000Z") }).headline.total, 0);
	controller.stop();
});

const cursor = (offset) => ({ segment: 1, offset });

test("desktop Journal heartbeats patch the React board and enter its recent attention tail", async () => {
	let listener;
	let board = {
		contexts: [{ id: "build", sessions: [{ id: "session-1", activity: "idle" }], monitors: [] }],
	};
	let records = [];
	let reloads = 0;
	const invokeTend = async (command, request) => {
		if (command === "tend_journal_get" && request.bootstrap) {
			return { ok: true, data: { bootstrapVersion: 1, records: [], cursor: cursor(0), hasMore: false } };
		}
		if (command === "tend_journal_get") {
			return { ok: true, data: { records: [], cursor: request.cursor, hasMore: false } };
		}
		return { ok: true, data: { subscribed: true } };
	};
	const controller = createJournalFeedController({
		mode: "desktop",
		invokeTend,
		subscribe: (_event, handler) => {
			listener = handler;
			return () => {};
		},
		initialBoard: board,
		onBoard: (next) => {
			board = next;
		},
		onRecords: (batch) => {
			records = appendRecentJournalRecords(records, batch);
		},
		reloadBoard: async () => {
			reloads += 1;
		},
	});

	await controller.start();
	const heartbeat = {
		id: "heartbeat-1",
		kind: "session_activity",
		sessionId: "session-1",
		ts: "2026-07-09T12:00:00.000Z",
		data: { activity: "turn", message: "Working" },
	};
	await listener({ payload: { fromCursor: cursor(0), cursor: cursor(100), records: [heartbeat] } });

	assert.equal(board.contexts[0].sessions[0].activity, "turn");
	assert.equal(board.contexts[0].sessions[0].activityMessage, "Working");
	assert.deepEqual(records, [heartbeat]);
	assert.equal(reloads, 0, "heartbeat-only batches avoid a structural board reload");
	controller.stop();
});

test("Journal patches fold against the latest externally reloaded board", async () => {
	let listener;
	const initialBoard = {
		contexts: [{ id: "build", sessions: [{ id: "session-1", activity: "idle" }], monitors: [] }],
	};
	let liveBoard = initialBoard;
	let renderedBoard = initialBoard;
	const controller = createJournalFeedController({
		mode: "desktop",
		invokeTend: async (command, request) => {
			if (command === "tend_journal_get") {
				return { ok: true, data: { ...(request.bootstrap ? { bootstrapVersion: 1 } : {}), records: [], cursor: request.cursor ?? cursor(0), hasMore: false } };
			}
			return { ok: true, data: {} };
		},
		subscribe: (_event, handler) => {
			listener = handler;
			return () => {};
		},
		initialBoard,
		getBoard: () => liveBoard,
		onBoard: (next) => {
			renderedBoard = next;
			liveBoard = next;
		},
		onRecords: () => {},
		reloadBoard: async () => undefined,
	});

	await controller.start();
	liveBoard = {
		contexts: [{ id: "build", sessions: [{ id: "session-1", activity: "idle" }, { id: "session-2", activity: "idle" }], monitors: [] }],
	};
	await listener({ payload: { fromCursor: cursor(0), cursor: cursor(10), records: [{ kind: "session_activity", sessionId: "session-1", ts: "2026-07-09T12:00:00.000Z", data: { activity: "turn" } }] } });

	assert.deepEqual(renderedBoard.contexts[0].sessions.map((session) => session.id), ["session-1", "session-2"]);
	assert.equal(renderedBoard.contexts[0].sessions[0].activity, "turn");
	controller.stop();
});

test("a push gap replays from the known cursor and reattaches exactly once", async () => {
	let listener;
	let subscribes = 0;
	let unsubscribes = 0;
	const requests = [];
	const records = [];
	const controller = createJournalFeedController({
		mode: "desktop",
		invokeTend: async (command, request) => {
			requests.push({ command, request });
			if (command === "tend_journal_get" && request.bootstrap) {
				return { ok: true, data: { bootstrapVersion: 1, records: [], cursor: cursor(0), hasMore: false } };
			}
			if (command === "tend_journal_get") {
				const missed = request.cursor?.offset === 0 && requests.filter((call) => call.command === command).length > 2;
				return { ok: true, data: { records: missed ? [{ id: "missed", kind: "ask_posted" }] : [], cursor: missed ? cursor(40) : request.cursor, hasMore: false } };
			}
			return { ok: true, data: {} };
		},
		subscribe: (_event, handler) => {
			subscribes += 1;
			listener = handler;
			return () => {
				unsubscribes += 1;
			};
		},
		initialBoard: { contexts: [] },
		onBoard: () => {},
		onRecords: (batch) => records.push(...batch),
		reloadBoard: async () => undefined,
	});

	await controller.start();
	await listener({ payload: { fromCursor: cursor(30), cursor: cursor(50), records: [{ id: "stale" }] } });

	assert.equal(requests.filter((call) => call.command === "tend_journal_get" && call.request.bootstrap).length, 1);
	assert.deepEqual(requests.filter((call) => call.command === "tend_journal_get").at(-1).request, { cursor: cursor(0) });
	assert.deepEqual(records.map((record) => record.id), ["missed"]);
	assert.equal(unsubscribes, 1, "the old listener stops before recovery");
	assert.equal(subscribes, 2, "one recovered tail replaces it");
	controller.stop();
});

test("push deliveries serialize and discard old-tail frames queued during gap recovery", async () => {
	let listener;
	let subscribes = 0;
	let journalReads = 0;
	let releaseRecovery;
	let markRecoveryStarted;
	const recoveryStarted = new Promise((resolve) => {
		markRecoveryStarted = resolve;
	});
	const recoveryGate = new Promise((resolve) => {
		releaseRecovery = resolve;
	});
	const records = [];
	const controller = createJournalFeedController({
		mode: "desktop",
		invokeTend: async (command, request) => {
			if (command === "tend_journal_get" && request.bootstrap) {
				return { ok: true, data: { bootstrapVersion: 1, records: [], cursor: cursor(0), hasMore: false } };
			}
			if (command === "tend_journal_get") {
				journalReads += 1;
				if (journalReads === 1) return { ok: true, data: { records: [], cursor: cursor(0), hasMore: false } };
				markRecoveryStarted();
				await recoveryGate;
				return { ok: true, data: { records: [{ id: "recovered", kind: "ask_posted" }], cursor: cursor(40), hasMore: false } };
			}
			return { ok: true, data: {} };
		},
		subscribe: (_event, handler) => {
			subscribes += 1;
			listener = handler;
			return () => {};
		},
		initialBoard: { contexts: [] },
		onBoard: () => {},
		onRecords: (batch) => records.push(...batch),
		reloadBoard: async () => undefined,
	});

	await controller.start();
	const oldListener = listener;
	const recovering = oldListener({ payload: { fromCursor: cursor(20), cursor: cursor(30), records: [{ id: "gap-frame" }] } });
	await recoveryStarted;
	const queuedOldFrame = oldListener({ payload: { fromCursor: cursor(30), cursor: cursor(35), records: [{ id: "queued-old" }] } });
	releaseRecovery();
	await Promise.all([recovering, queuedOldFrame]);

	assert.deepEqual(records.map((record) => record.id), ["recovered"]);
	assert.equal(subscribes, 2, "the recovered cursor creates only one replacement tail");
	controller.stop();
});

test("rejected push recovery is reported, contained, and retried from the same cursor", async () => {
	let listener;
	let journalReads = 0;
	let subscribes = 0;
	let timerId = 0;
	const timers = new Map();
	const errors = [];
	const records = [];
	const controller = createJournalFeedController({
		mode: "desktop",
		invokeTend: async (command, request) => {
			if (command === "tend_journal_get" && request.bootstrap) {
				return { ok: true, data: { bootstrapVersion: 1, records: [], cursor: cursor(0), hasMore: false } };
			}
			if (command === "tend_journal_get") {
				journalReads += 1;
				if (journalReads === 1) return { ok: true, data: { records: [], cursor: cursor(0), hasMore: false } };
				if (journalReads === 2) return { ok: false, code: "TEMPORARY", message: "journal busy" };
				return { ok: true, data: { records: [{ id: "retried", kind: "ask_posted" }], cursor: cursor(40), hasMore: false } };
			}
			return { ok: true, data: {} };
		},
		subscribe: (_event, handler) => {
			subscribes += 1;
			listener = handler;
			return () => {};
		},
		initialBoard: { contexts: [] },
		onBoard: () => {},
		onRecords: (batch) => records.push(...batch),
		reloadBoard: async () => undefined,
		onError: (error) => errors.push(error.message),
		setTimer: (fn) => {
			timerId += 1;
			timers.set(timerId, fn);
			return timerId;
		},
		clearTimer: (id) => timers.delete(id),
	});

	await controller.start();
	await assert.doesNotReject(() => listener({ payload: { fromCursor: cursor(20), cursor: cursor(30), records: [] } }));
	assert.deepEqual(errors, ["TEMPORARY: journal busy"]);
	assert.equal(timers.size, 1);
	const [id, retry] = [...timers.entries()][0];
	timers.delete(id);
	await retry();

	assert.deepEqual(records.map((record) => record.id), ["retried"]);
	assert.equal(subscribes, 2);
	controller.stop();
});

test("controller retries transient startup failures with bounded backoff", async () => {
	let attempts = 0;
	let subscribes = 0;
	let timerId = 0;
	const timers = new Map();
	const delays = [];
	const controller = createJournalFeedController({
		mode: "desktop",
		invokeTend: async (command, request) => {
			if (command === "tend_journal_get" && request.bootstrap) {
				attempts += 1;
				if (attempts < 3) return { ok: false, code: "TEMPORARY", message: "try again" };
				return { ok: true, data: { bootstrapVersion: 1, records: [], cursor: cursor(0), hasMore: false } };
			}
			if (command === "tend_journal_get") return { ok: true, data: { records: [], cursor: request.cursor, hasMore: false } };
			return { ok: true, data: {} };
		},
		subscribe: () => {
			subscribes += 1;
			return () => {};
		},
		initialBoard: { contexts: [] },
		onBoard: () => {},
		onRecords: () => {},
		reloadBoard: async () => undefined,
		retryBaseMs: 100,
		retryMaxMs: 150,
		setTimer: (fn, delay) => {
			timerId += 1;
			delays.push(delay);
			timers.set(timerId, fn);
			return timerId;
		},
		clearTimer: (id) => timers.delete(id),
	});

	await controller.start();
	assert.deepEqual(delays, [100]);
	let [id, retry] = [...timers.entries()][0];
	timers.delete(id);
	await retry();
	assert.deepEqual(delays, [100, 150]);
	[id, retry] = [...timers.entries()][0];
	timers.delete(id);
	await retry();
	assert.equal(subscribes, 1);
	assert.equal(timers.size, 0);
	controller.stop();
});

test("controller-delivered asks change the live board attention projection", async () => {
	let listener;
	const board = { contexts: [{ id: "build", name: "Build", sessions: [], monitors: [] }] };
	let records = [];
	const controller = createJournalFeedController({
		mode: "desktop",
		invokeTend: async (command, request) => command === "tend_journal_get"
			? { ok: true, data: { ...(request.bootstrap ? { bootstrapVersion: 1 } : {}), records: [], cursor: request.cursor ?? cursor(0), hasMore: false } }
			: { ok: true, data: {} },
		subscribe: (_event, handler) => {
			listener = handler;
			return () => {};
		},
		initialBoard: board,
		onBoard: () => {},
		onRecords: (batch) => {
			records = appendRecentJournalRecords(records, batch);
		},
		reloadBoard: async () => undefined,
	});

	await controller.start();
	await listener({ payload: { fromCursor: cursor(0), cursor: cursor(10), records: [{ id: "ask-1", kind: "ask_posted", contextId: "build", sessionId: "session-1", ts: new Date().toISOString(), data: { askId: "ask-1", title: "Choose a release channel" } }] } });
	const overview = buildBoardOverview({ board, records, now: Date.now() });

	assert.equal(overview.headline.total, 1);
	assert.equal(overview.headline.causeText, "1 questions for you");
	controller.stop();
});

test("structural Journal bursts coalesce into one quiet reload and stop clears pending work", async () => {
	let listener;
	let reloads = 0;
	let unsubscribes = 0;
	let timerId = 0;
	const timers = new Map();
	const invokeTend = async (command, request) => {
		if (command === "tend_journal_get") {
			return { ok: true, data: { ...(request.bootstrap ? { bootstrapVersion: 1 } : {}), records: [], cursor: request.cursor ?? cursor(0), hasMore: false } };
		}
		return { ok: true, data: {} };
	};
	const controller = createJournalFeedController({
		mode: "desktop",
		invokeTend,
		subscribe: (_event, handler) => {
			listener = handler;
			return () => {
				unsubscribes += 1;
			};
		},
		initialBoard: { contexts: [] },
		onBoard: () => {},
		onRecords: () => {},
		reloadBoard: async () => {
			reloads += 1;
			return { contexts: [{ id: "new-context" }] };
		},
		setTimer: (fn) => {
			timerId += 1;
			timers.set(timerId, fn);
			return timerId;
		},
		clearTimer: (id) => timers.delete(id),
	});

	await controller.start();
	await listener({ payload: { fromCursor: cursor(0), cursor: cursor(10), records: [{ kind: "session_created" }] } });
	await listener({ payload: { fromCursor: cursor(10), cursor: cursor(20), records: [{ kind: "event_routed" }] } });
	assert.equal(timers.size, 1, "only the latest quiet-reload timer remains");
	await [...timers.values()][0]();
	assert.equal(reloads, 1);

	await listener({ payload: { fromCursor: cursor(20), cursor: cursor(30), records: [{ kind: "event_completed" }] } });
	assert.equal(timers.size, 2, "the fired fake timer remains plus one newly scheduled timer");
	controller.stop();
	assert.equal(unsubscribes, 1);
	assert.equal(timers.size, 1, "stop clears the pending timer without depending on the fired fake timer");
});

test("feed commands unwrap IpcResult data and reject IpcResult failures", async () => {
	const invoke = unwrapFeedResult(async (command, request) => {
		if (request.fail) return { ok: false, code: "REMOTE_JOURNAL_UNAVAILABLE", message: "upgrade the devbox" };
		return { ok: true, data: { command, records: [{ id: "record-1" }] } };
	});

	assert.deepEqual(await invoke("tend_journal_get", { latest: true }), {
		command: "tend_journal_get",
		records: [{ id: "record-1" }],
	});
	await assert.rejects(
		invoke("tend_journal_get", { fail: true }),
		/REMOTE_JOURNAL_UNAVAILABLE: upgrade the devbox/,
	);
});

test("React selects desktop push, serve SSE, and remote poll from the honest transport", () => {
	const desktop = { window: { __TAURI__: { core: { invoke() {} } } } };
	const serve = { window: { __TEND_SERVE__: { base: "", token: "token" } } };
	const staticShell = { window: {} };

	assert.equal(journalFeedMode({ kind: "local" }, desktop), "desktop");
	assert.equal(journalFeedMode({ kind: "local" }, serve), "serve");
	assert.equal(journalFeedMode({ kind: "ssh", target: "devbox" }, desktop), "remote");
	assert.equal(journalFeedMode({ kind: "local" }, staticShell), null);
});

test("serve Journal SSE forwards named and default frames and closes cleanly", () => {
	let stream;
	class FakeEventSource {
		listeners = new Map();
		closed = false;
		constructor(url) {
			this.url = url;
			stream = this;
		}
		addEventListener(name, handler) {
			this.listeners.set(name, handler);
		}
		close() {
			this.closed = true;
		}
	}
	const frames = [];
	const stop = openJournalEventStream(
		{ EventSource: FakeEventSource },
		"/journal?token=secret",
		(data) => frames.push(data),
	);

	stream.listeners.get("tend:journal-records")({ data: '{"records":[1]}' });
	stream.onmessage({ data: '{"records":[2]}' });
	assert.deepEqual(frames, ['{"records":[1]}', '{"records":[2]}']);
	stop();
	assert.equal(stream.closed, true);
});

test("a Journal startup failure reports the error without replacing the snapshot board", async () => {
	const initialBoard = { contexts: [{ id: "still-visible" }] };
	const errors = [];
	const boardWrites = [];
	const controller = createJournalFeedController({
		mode: "remote",
		invokeTend: async () => ({ ok: false, code: "REMOTE_JOURNAL_UNAVAILABLE", message: "upgrade required" }),
		initialBoard,
		onBoard: (board) => boardWrites.push(board),
		onRecords: () => {},
		reloadBoard: async () => {
			throw new Error("reload should not run");
		},
		onError: (error) => errors.push(error.message),
	});

	await controller.start();
	assert.deepEqual(errors, ["REMOTE_JOURNAL_UNAVAILABLE: upgrade required"]);
	assert.deepEqual(boardWrites, [], "feed failure never blanks or replaces the durable board snapshot");
	controller.stop();
});

test("remote Journal mode cursor-polls and tears down its pacing timer", async () => {
	const requests = [];
	let timerId = 0;
	const timers = new Map();
	const controller = createJournalFeedController({
		mode: "remote",
		invokeTend: async (command, request) => {
			requests.push({ command, request });
			return { ok: true, data: { ...(request.bootstrap ? { bootstrapVersion: 1 } : {}), records: [], cursor: request.cursor ?? cursor(0), hasMore: false } };
		},
		initialBoard: { contexts: [] },
		onBoard: () => {},
		onRecords: () => {},
		reloadBoard: async () => undefined,
		setTimer: (fn) => {
			timerId += 1;
			timers.set(timerId, fn);
			return timerId;
		},
		clearTimer: (id) => timers.delete(id),
	});

	await controller.start();
	assert.deepEqual(requests.map((call) => call.request), [{ bootstrap: true, limit: 200 }, { cursor: cursor(0) }]);
	assert.equal(timers.size, 1);
	const [firstTimerId, tick] = [...timers.entries()][0];
	timers.delete(firstTimerId);
	await tick();
	assert.deepEqual(requests.at(-1).request, { cursor: cursor(0) });
	assert.equal(timers.size, 1, "the remote poll rearms itself after a successful tick");
	controller.stop();
	assert.equal(timers.size, 0);
});

test("stopping a desktop Journal controller cancels its native tail exactly once", async () => {
	const requests = [];
	const controller = createJournalFeedController({
		mode: "desktop",
		invokeTend: async (command, request) => {
			requests.push({ command, request });
			if (command === "tend_journal_get") {
				return { ok: true, data: { ...(request.bootstrap ? { bootstrapVersion: 1 } : {}), records: [], cursor: request.cursor ?? cursor(0), hasMore: false } };
			}
			if (command === "tend_journal_subscribe") {
				return { ok: true, data: { subscriptionId: 9 } };
			}
			return { ok: true, data: {} };
		},
		subscribe: () => () => {},
		initialBoard: { contexts: [] },
		onBoard: () => {},
		onRecords: () => {},
		reloadBoard: async () => undefined,
	});

	await controller.start();
	controller.stop();
	controller.stop();

	assert.deepEqual(
		requests.filter((call) => call.command === "tend_journal_unsubscribe"),
		[{ command: "tend_journal_unsubscribe", request: { subscriptionId: 9 } }],
	);
});
