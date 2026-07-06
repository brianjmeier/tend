import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

// app/main.js is the renderer entry point. The gate only `node --check`s it
// (syntax), so nothing here actually EXECUTES its module bootstrap — which is
// exactly how a temporal-dead-zone bug shipped: `initTransportProfile()` ran at
// the top of the file while `activeProfile`/`remoteProfiles` were still declared
// further down, throwing "Cannot access 'activeProfile' before initialization"
// and halting the entire renderer (blank board, dead terminal). The real Tauri
// webview would hit the identical error.
//
// This test runs the real bootstrap headlessly against a hand-rolled DOM/window
// stub (no jsdom — the app is deliberately zero-dependency) with no Tauri bridge
// present, mirroring a fresh browser/webview load. If the module throws while
// evaluating, the import rejects and the test fails. It also asserts the
// observable end state of the no-Tauri path so "didn't throw" can't pass on a
// bootstrap that silently bailed early.

const MAIN_JS = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "app", "main.js");

// A single self-returning proxy that absorbs any DOM operation: every property
// read returns the proxy, every call returns the proxy, every assignment is
// swallowed. Enough to render sampleBoard() (template clones, createElement,
// replaceChildren, addEventListener, dataset/classList, …) without modelling the
// DOM. Symbols return undefined so the engine's own coercion paths stay sane.
const universal = new Proxy(function () {}, {
	get: (_target, prop) => (typeof prop === "symbol" ? undefined : universal),
	apply: () => universal,
	construct: () => universal,
	set: () => true,
});

// Recording elements for the handful of ids whose end state we assert on, so the
// test proves the bootstrap reached completion rather than merely not throwing.
function recordingElement(children) {
	const rec = { textContent: undefined, value: undefined, replaceChildrenArgs: undefined };
	const el = new Proxy(function () {}, {
		get(_target, prop) {
			if (prop === "__rec") return rec;
			if (prop === "textContent") return rec.textContent;
			if (prop === "value") return rec.value;
			if (prop === "replaceChildren") return (...args) => (rec.replaceChildrenArgs = args);
			// Recorders that model an element WITH known children (the board viewport
			// hosts .cv-world, ticket 001) answer querySelector for those selectors.
			if (prop === "querySelector" && children) return (selector) => children[selector]?.() ?? universal;
			if (typeof prop === "symbol") return undefined;
			return universal; // addEventListener, dataset, classList, …
		},
		set(_target, prop, val) {
			if (prop === "textContent") rec.textContent = val;
			else if (prop === "value") rec.value = val;
			return true;
		},
	});
	return el;
}

function installDomStub({ tauri } = {}) {
	const previous = {
		window: globalThis.window,
		document: globalThis.document,
		ResizeObserver: globalThis.ResizeObserver,
		hadWindow: "window" in globalThis,
		hadDocument: "document" in globalThis,
		hadResizeObserver: "ResizeObserver" in globalThis,
	};
	const recorders = new Map();
	const recorderFor = (id) => {
		if (!recorders.has(id)) {
			recorders.set(id, recordingElement());
		}
		return recorders.get(id);
	};
	// Ticket 025: there is no global session-active mode. Track whether ANY workspace
	// pane holds a session subject by watching the sidebar row markers instead — but the
	// simplest observable boot bit is still "did boot auto-attach a terminal" (asserted
	// via the tauri stub's attach calls). Keep a bodyState shim for the older assertions.
	const bodyState = { sessionActive: false };
	globalThis.window = {
		// With no `tauri`, invokeTend() takes the "bridge unavailable" branch, like
		// a plain browser / first paint; with one, it dispatches through the stub.
		__TAURI__: tauri,
		localStorage: { getItem: () => null, setItem: () => {} },
	};
	globalThis.document = {
		querySelector(selector) {
			if (selector === "#connection-state") return recorderFor("connection");
			if (selector === "#profile-menu") return recorderFor("profile");
			// Ticket 025: the canvas is the pane multiplexer (#workspace) and the sidebar
			// (#sb-contexts) is the derived index; the spatial board + fleet headline retired.
			if (selector === "#workspace") return recorderFor("workspace");
			if (selector === "#sb-contexts") return recorderFor("sidebar");
			return universal;
		},
		createElement: () => universal,
		createTextNode: () => universal,
		addEventListener() {},
		body: {
			classList: {
				toggle(cls, on) {
					if (cls === "session-active") bodyState.sessionActive = Boolean(on);
				},
				add(cls) {
					if (cls === "session-active") bodyState.sessionActive = true;
				},
				remove(cls) {
					if (cls === "session-active") bodyState.sessionActive = false;
				},
				contains: (cls) => (cls === "session-active" ? bodyState.sessionActive : false),
			},
		},
		activeElement: null,
	};
	globalThis.ResizeObserver = class {
		observe() {}
		disconnect() {}
	};
	return { previous, recorderFor, bodyState };
}

function restore(previous) {
	if (previous.hadWindow) globalThis.window = previous.window;
	else delete globalThis.window;
	if (previous.hadDocument) globalThis.document = previous.document;
	else delete globalThis.document;
	if (previous.hadResizeObserver) globalThis.ResizeObserver = previous.ResizeObserver;
	else delete globalThis.ResizeObserver;
}

test("app/main.js bootstrap runs to completion with no Tauri bridge", async () => {
	const { previous, recorderFor } = installDomStub();
	try {
		// Rejects if the module throws while evaluating (the TDZ regression).
		await import(pathToFileURL(MAIN_JS).href);
		// loadBoard()/initTransportProfile() are async and kicked off (not awaited)
		// at the top level; let their microtasks settle before asserting.
		await new Promise((resolve) => setTimeout(resolve, 25));

		assert.equal(
			recorderFor("connection").__rec.textContent,
			"Offline",
			"loadBoard() should reach its no-Tauri branch and flag the board Offline",
		);
		const profileOptions = recorderFor("profile").__rec.replaceChildrenArgs;
		assert.ok(
			Array.isArray(profileOptions) && profileOptions.length >= 1,
			"renderProfileSelector() should populate the connection-profile dropdown (at least 'Local')",
		);
	} finally {
		restore(previous);
	}
});

// Canvas-first boot: board_get may still report a focusedSession (a prior local run,
// or the devbox for a remote profile). Attachment is a LOCAL, per-window concern, so
// boot must IGNORE that backend focus: never auto-attach a terminal and never flip the
// body into the session view. It does not mutate backend focus at all. This stubs a
// Tauri bridge so loadBoard() reaches its success path.
test("app/main.js boot ignores backend focus and lands on the canvas", async () => {
	const boardWithFocus = {
		contexts: [],
		focusedSession: { id: "review-1", name: "review" },
		focusedSessionId: "review-1",
	};
	const calls = { boardGet: 0, detach: [], attach: [] };
	const tauri = {
		event: { listen: async () => {} },
		core: {
			// invokeTend() calls invoke("tend_dispatch", { request: { command, request } }).
			invoke: async (_name, payload) => {
				const command = payload?.request?.command;
				const inner = payload?.request?.request ?? {};
				if (command === "tend_board_get") {
					calls.boardGet += 1;
					// Always carries a focus; the window must ignore it and stay on the canvas.
					return { ok: true, data: boardWithFocus };
				}
				if (command === "tend_session_detach") {
					calls.detach.push(inner.sessionId);
					return { ok: true, data: { focus: {}, contexts: [] } };
				}
				if (command === "tend_session_terminal_attach") {
					calls.attach.push(inner.sessionId);
					return { ok: true, data: { sessionId: inner.sessionId, history: "" } };
				}
				return { ok: false, code: "UNHANDLED", message: String(command) };
			},
		},
	};

	const { previous, recorderFor, bodyState } = installDomStub({ tauri });
	try {
		await import(`${pathToFileURL(MAIN_JS).href}?canvas-first`);
		// boot chain: board_get → detach → board_get → render; let microtasks settle.
		await new Promise((resolve) => setTimeout(resolve, 50));

		assert.deepEqual(calls.detach, [], "boot must NOT mutate backend focus — attachment is local-only");
		assert.deepEqual(calls.attach, [], "boot must NOT auto-attach a session terminal");
		assert.equal(bodyState.sessionActive, false, "boot lands on the canvas despite a backend focus");
		assert.equal(recorderFor("connection").__rec.textContent, "Live", "board_get succeeded, so connection is Live");
	} finally {
		restore(previous);
	}
});

// Reimagine slice 5: after a successful local board load, the journal feed takes
// over liveness — boot anchors on the journal (latest cursor), starts the native
// tail (tend_journal_subscribe), and listens for tend:journal-records. A
// heartbeat payload patches in place (NO extra board_get); an event-class
// payload debounces exactly one quiet board_get; a lineage gap re-anchors and
// re-subscribes. This is the death certificate for the minute-bucketed
// boardSignature poll gate.
test("app/main.js journal feed: subscribe on boot, patch heartbeats, debounce reloads, re-anchor on gap", async () => {
	const board = {
		contexts: [
			{
				id: "working",
				name: "Working",
				sessions: [{ id: "sess-1", name: "alpha", status: "running", activity: "idle" }],
				monitors: [],
			},
		],
		summary: { sessions: 1 },
	};
	const calls = { boardGet: 0, journalGet: [], subscribe: [] };
	const listeners = new Map();
	let cursorSerial = 0;
	const tauri = {
		event: {
			listen: async (eventName, handler) => {
				listeners.set(eventName, handler);
				return () => listeners.delete(eventName);
			},
		},
		core: {
			invoke: async (_name, payload) => {
				const command = payload?.request?.command;
				const inner = payload?.request?.request ?? {};
				if (command === "tend_board_get") {
					calls.boardGet += 1;
					return { ok: true, data: board };
				}
				if (command === "tend_journal_get") {
					calls.journalGet.push(inner);
					cursorSerial += 1;
					return { ok: true, data: { records: [], cursor: { segment: 1, offset: cursorSerial * 100 }, hasMore: false } };
				}
				if (command === "tend_journal_subscribe") {
					calls.subscribe.push(inner);
					return { ok: true, data: { eventName: "tend:journal-records", cursor: inner.cursor } };
				}
				return { ok: false, code: "UNHANDLED", message: String(command) };
			},
		},
	};

	const { previous, recorderFor } = installDomStub({ tauri });
	try {
		await import(`${pathToFileURL(MAIN_JS).href}?journal-feed`);
		await new Promise((resolve) => setTimeout(resolve, 60));

		// Boot: one board load, a latest-anchored journal snapshot, one native tail.
		assert.equal(calls.boardGet, 1, "boot loads the board once");
		assert.ok(
			calls.journalGet.some((request) => request.latest === true),
			"boot anchors the feed on the journal's latest cursor",
		);
		assert.equal(calls.subscribe.length, 1, "boot starts the native journal tail");
		const deliver = listeners.get("tend:journal-records");
		assert.ok(deliver, "boot listens for journal record events");
		const anchored = calls.subscribe[0].cursor;
		assert.ok(anchored && Number.isInteger(anchored.segment), "the tail starts from the anchored cursor");

		// Heartbeat payload: patched in place — no board reload.
		await deliver({
			payload: {
				fromCursor: anchored,
				cursor: { segment: anchored.segment, offset: anchored.offset + 50 },
				records: [
					{
						v: 1,
						id: "j_hb",
						ts: "2026-07-02T00:00:00.000Z",
						class: "heartbeat",
						kind: "session_activity",
						actor: { type: "agent", id: "sess-1" },
						sessionId: "sess-1",
						contextId: "working",
						data: { activity: "turn" },
					},
				],
			},
		});
		await new Promise((resolve) => setTimeout(resolve, 400));
		assert.equal(calls.boardGet, 1, "a heartbeat never costs a board_get");

		// Event-class payload: exactly one debounced quiet reload.
		await deliver({
			payload: {
				fromCursor: { segment: anchored.segment, offset: anchored.offset + 50 },
				cursor: { segment: anchored.segment, offset: anchored.offset + 120 },
				records: [
					{
						v: 1,
						id: "j_ev",
						ts: "2026-07-02T00:00:01.000Z",
						class: "event",
						kind: "event_created",
						actor: { type: "system" },
						contextId: "working",
						eventId: "de_1",
						data: {},
					},
				],
			},
		});
		await new Promise((resolve) => setTimeout(resolve, 500));
		assert.equal(calls.boardGet, 2, "an event-class record debounces exactly one quiet board_get");

		// Ticket 025: the sidebar is the derived index that repaints from the live feed —
		// the heartbeat above put sess-1 mid-turn, so the sidebar re-derives its rows.
		const sidebarArgs = recorderFor("sidebar").__rec.replaceChildrenArgs;
		assert.ok(Array.isArray(sidebarArgs) && sidebarArgs.length >= 1, "the sidebar renders from the live feed");

		// Lineage gap: re-anchor (another latest journal_get) + re-subscribe.
		const subscribesBefore = calls.subscribe.length;
		const latestBefore = calls.journalGet.filter((request) => request.latest === true).length;
		await deliver({
			payload: {
				fromCursor: { segment: 9, offset: 9999 },
				cursor: { segment: 9, offset: 10_100 },
				records: [],
			},
		});
		await new Promise((resolve) => setTimeout(resolve, 100));
		assert.ok(
			calls.journalGet.filter((request) => request.latest === true).length > latestBefore,
			"a gap re-anchors on a fresh latest cursor",
		);
		assert.ok(calls.subscribe.length > subscribesBefore, "a gap restarts the native tail from the new cursor");
	} finally {
		restore(previous);
	}
});

// A backend board_get failure (e.g. SSH auth on a devbox) must surface the real
// error, not paint hardcoded sample contexts that look like a working connection.
// Regression guard for "Offline on the devbox but I still see contexts".
test("app/main.js boot surfaces a backend error instead of fake contexts", async () => {
	const tauri = {
		event: { listen: async () => {} },
		core: {
			invoke: async (_name, payload) => {
				const command = payload?.request?.command;
				if (command === "tend_board_get") {
					return { ok: false, code: "SSH_AUTH", message: "Permission denied (publickey)." };
				}
				return { ok: false, code: "UNHANDLED", message: String(command) };
			},
		},
	};

	const { previous, recorderFor } = installDomStub({ tauri });
	try {
		await import(`${pathToFileURL(MAIN_JS).href}?backend-error`);
		await new Promise((resolve) => setTimeout(resolve, 50));

		assert.equal(recorderFor("connection").__rec.textContent, "Offline", "a backend board_get failure flags the board Offline");
		// The sidebar is never filled with sample/demo contexts on a backend failure — a
		// failed board_get shows the error overlay, not a fake working connection.
		const sidebarArgs = recorderFor("sidebar").__rec.replaceChildrenArgs;
		assert.ok(
			sidebarArgs === undefined || (Array.isArray(sidebarArgs) && sidebarArgs.length <= 1),
			"the sidebar is not filled with sample/demo contexts on a backend error",
		);
	} finally {
		restore(previous);
	}
});
