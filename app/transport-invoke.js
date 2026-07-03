// app/transport-invoke.js
// DOM-free transport-invoke contract. The renderer issues every context command
// through ONE choke point (`invokeTend` in app/main.js); this module holds the
// pure, transport-specific envelope construction so desktop (Tauri IPC) and
// browser (localhost HTTP) paths can be parity-tested under node without a DOM.
//
// The wire envelope is the SAME on both transports — `{ command, request }`,
// which deserializes server-side to the one `DispatchRequest { command, request }`
// every handler consumes. Only the OUTER wrapping differs:
//   - Tauri `invoke` wraps args under `request`: invoke("tend_dispatch", { request: { command, request } })
//   - HTTP POST /invoke takes the raw DispatchRequest as its body: { command, request }
//
// Shared by the webview renderer (app/main.js) and node tests
// (src/transport-invoke.test.mjs); holds no DOM references.

/** Name of the single Tauri command that fans out to every context handler. */
export const TEND_DISPATCH_COMMAND = "tend_dispatch";

/** Named SSE event mirroring the Tauri `tend:session-terminal-output` event. */
export const TERMINAL_OUTPUT_EVENT = "tend:session-terminal-output";

/** Named SSE event mirroring the Tauri `tend:journal-records` tail event. */
export const JOURNAL_RECORDS_EVENT = "tend:journal-records";

/**
 * The canonical dispatch envelope both transports serialize: `{ command, request }`.
 * This is the parity surface — desktop and browser MUST agree on this object.
 */
export function dispatchEnvelope(command, request) {
	return { command, request };
}

/**
 * Args object for the Tauri `invoke("tend_dispatch", ...)` call. Tauri wraps
 * command args under a top-level `request` key, so the dispatch envelope is
 * nested one level deeper than the HTTP body.
 */
export function tauriInvokeEnvelope(command, request) {
	return { request: dispatchEnvelope(command, request) };
}

/**
 * Body for the HTTP `POST /invoke` call: the raw DispatchRequest, i.e. the
 * dispatch envelope itself with no extra wrapping.
 */
export function httpInvokeBody(command, request) {
	return dispatchEnvelope(command, request);
}

/**
 * True when the page is running under the localhost HTTP serve transport
 * (no Tauri bridge, but the serve process injected `window.__TEND_SERVE__`).
 */
export function isServeTransport(globalScope = globalThis) {
	const tauriInvoke = globalScope?.__TAURI__?.core?.invoke;
	if (typeof tauriInvoke === "function") return false;
	return Boolean(globalScope?.__TEND_SERVE__);
}

/**
 * Build the SSE subscription URL for a terminal's output stream. The token rides
 * in the query string because EventSource cannot set request headers; the serve
 * process is loopback-only and the token is ephemeral (per process).
 */
export function serveEventStreamUrl(serve, terminal) {
	const base = serve?.base ?? "";
	const params = new URLSearchParams({
		session: terminal.sessionId,
		terminal: terminal.terminalId,
		token: serve?.token ?? "",
	});
	return `${base}/events?${params.toString()}`;
}

/**
 * Build the SSE subscription URL for the journal tail. The tail resumes from a
 * `{segment, offset}` cursor, carried as query params alongside the ephemeral
 * per-process token (EventSource cannot set headers). Mirrors serveEventStreamUrl.
 */
export function serveJournalStreamUrl(serve, cursor) {
	const base = serve?.base ?? "";
	const params = new URLSearchParams({
		token: serve?.token ?? "",
		segment: String(cursor?.segment ?? ""),
		offset: String(cursor?.offset ?? ""),
	});
	return `${base}/journal?${params.toString()}`;
}

/**
 * Parse an SSE `data:` line into the terminal-output payload. The wire shape is
 * identical to the Tauri event payload (`{ sessionId, terminalId, event }`), so
 * the parsed value flows straight into `interpretTerminalEvent` with no
 * per-transport branching downstream.
 */
export function parseServeEventData(data) {
	return JSON.parse(data);
}
