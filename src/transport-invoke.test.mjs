import assert from "node:assert/strict";
import test from "node:test";

import {
	dispatchEnvelope,
	httpInvokeBody,
	isServeTransport,
	JOURNAL_RECORDS_EVENT,
	parseServeEventData,
	serveEventStreamUrl,
	serveJournalStreamUrl,
	tauriInvokeEnvelope,
	TERMINAL_OUTPUT_EVENT,
} from "../packages/core/src/transport-invoke.js";
import { interpretTerminalEvent } from "../packages/core/src/terminal-bridge.js";

// The whole point of the abstraction: desktop (Tauri IPC) and browser (HTTP)
// issue the SAME command over different wrappers. These tests lock that parity
// so a regression that drifts one transport's payload away from the other fails
// here — this is the "only test the browser version" surface.

test("both transports carry the identical { command, request } dispatch envelope", () => {
	const command = "tend_board_get";
	const request = { stateDir: "/tmp/tend", sshTarget: "user@box" };

	const httpBody = httpInvokeBody(command, request);
	const tauriArgs = tauriInvokeEnvelope(command, request);

	// HTTP POST body is the raw DispatchRequest.
	assert.deepEqual(httpBody, { command, request });
	// Tauri wraps that same envelope one level deeper under `request`.
	assert.deepEqual(tauriArgs, { request: { command, request } });
	// PARITY LOCK: the dispatch envelope reaching the server is byte-for-byte
	// identical on both paths — only the outer Tauri wrapper differs.
	assert.deepEqual(tauriArgs.request, httpBody);
	assert.deepEqual(httpBody, dispatchEnvelope(command, request));
});

test("envelope parity holds across every context command + request shape", () => {
	const cases = [
		["tend_session_enter", { sessionId: "work-1", state: { focusedSession: null } }],
		["tend_session_move", { sessionId: "work-1", contextId: "reviewers" }],
		["tend_monitor_runtime", { action: "dispatch", id: "reviewers-github-prs", force: true }],
		["tend_session_terminal_attach", { sessionId: "work-1", cols: 100, rows: 28 }],
		["tend_session_terminal_write", { sessionId: "work-1", terminalId: "pi", data: "ls\n" }],
		["tend_session_upload_transfer", { sessionId: "work-1", localPath: "/tmp/a.txt" }],
	];
	for (const [command, request] of cases) {
		assert.deepEqual(
			tauriInvokeEnvelope(command, request).request,
			httpInvokeBody(command, request),
			`envelope drift for ${command}`,
		);
	}
});

test("SSE wire payload equals the Tauri event payload shape", () => {
	// A browser SSE `data:` line JSON-parses to the SAME payload an attached
	// Tauri listener receives, so interpretTerminalEvent needs zero changes.
	const terminal = { sessionId: "work-1", terminalId: "pi" };
	const frame = JSON.stringify({
		sessionId: "work-1",
		terminalId: "pi",
		event: { type: "output", data: "hi" },
	});

	const parsed = parseServeEventData(frame);
	assert.deepEqual(interpretTerminalEvent(parsed, terminal), { kind: "output", data: "hi" });
});

test("the SSE event name matches the Tauri terminal-output event", () => {
	assert.equal(TERMINAL_OUTPUT_EVENT, "tend:session-terminal-output");
});

test("serveEventStreamUrl carries session, terminal, and token, URL-encoded", () => {
	const url = serveEventStreamUrl(
		{ base: "", token: "ab cd/ef" },
		{ sessionId: "work 1", terminalId: "pi" },
	);
	const parsed = new URL(url, "http://127.0.0.1:1234");
	assert.equal(parsed.pathname, "/events");
	assert.equal(parsed.searchParams.get("session"), "work 1");
	assert.equal(parsed.searchParams.get("terminal"), "pi");
	assert.equal(parsed.searchParams.get("token"), "ab cd/ef");
});

test("journal push: SSE frame parses to the identical payload a Tauri listener receives", () => {
	// PARITY LOCK for the journal tail (reimagine-tend slice 4): both push
	// transports carry {fromCursor, cursor, records} byte-for-byte.
	const payload = {
		fromCursor: { segment: 1, offset: 0 },
		cursor: { segment: 1, offset: 240 },
		records: [
			{ v: 1, id: "j_1", ts: "2026-07-01T12:00:00.000Z", class: "event", kind: "session_created", actor: { type: "system" }, data: {} },
		],
	};
	assert.deepEqual(parseServeEventData(JSON.stringify(payload)), payload);
	assert.equal(JOURNAL_RECORDS_EVENT, "tend:journal-records");
});

test("serveJournalStreamUrl carries token + cursor, URL-encoded, on /journal", () => {
	const url = serveJournalStreamUrl({ base: "", token: "ab cd" }, { segment: 2, offset: 40 });
	const parsed = new URL(url, "http://127.0.0.1:1234");
	assert.equal(parsed.pathname, "/journal");
	assert.equal(parsed.searchParams.get("token"), "ab cd");
	assert.equal(parsed.searchParams.get("segment"), "2");
	assert.equal(parsed.searchParams.get("offset"), "40");
});

test("isServeTransport: serve only when Tauri is absent but config is present", () => {
	assert.equal(isServeTransport({}), false);
	assert.equal(isServeTransport({ __TEND_SERVE__: { token: "x" } }), true);
	// Tauri present wins even if a serve config is somehow also set.
	assert.equal(
		isServeTransport({
			__TAURI__: { core: { invoke: () => {} } },
			__TEND_SERVE__: { token: "x" },
		}),
		false,
	);
});
