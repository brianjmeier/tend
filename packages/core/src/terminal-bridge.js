// Pure, DOM-free helpers for the Pi terminal binding.
//
// These describe the IPC contract between the webview renderer (app/main.js)
// and the native `tend_session_terminal_*` commands. They deliberately hold
// no DOM/xterm references so they can be unit-tested under node
// (src/terminal-bridge.test.mjs) and reused verbatim by the renderer module.

export const DEFAULT_TERMINAL_COLS = 100;
export const DEFAULT_TERMINAL_ROWS = 28;

/** Clamp a proposed terminal dimension to a positive integer, else `fallback`. */
export function normalizeDimension(value, fallback) {
	const next = Math.trunc(Number(value));
	return Number.isFinite(next) && next > 0 ? next : fallback;
}

/** Request body for `tend_session_terminal_write` (a raw keystroke stream). */
export function buildTerminalWriteRequest(terminal, data) {
	return {
		sessionId: terminal.sessionId,
		terminalId: terminal.terminalId,
		data: String(data ?? ""),
	};
}

/** Request body for `tend_session_terminal_resize`. */
export function buildTerminalResizeRequest(terminal, dimensions = {}) {
	return {
		sessionId: terminal.sessionId,
		terminalId: terminal.terminalId,
		cols: normalizeDimension(dimensions.cols, DEFAULT_TERMINAL_COLS),
		rows: normalizeDimension(dimensions.rows, DEFAULT_TERMINAL_ROWS),
	};
}

/** Request body for `tend_session_terminal_close` (the only action that kills the PTY). */
export function buildTerminalCloseRequest(terminal) {
	return { sessionId: terminal.sessionId, terminalId: terminal.terminalId };
}

/**
 * Request body for `tend_session_terminal_attach`. `role` selects what the PTY
 * hosts: the durable, mux-hosted Pi agent (`"pi"`, the DEFAULT — omitted so the
 * backend keeps its exact prior behavior) or an ephemeral login shell in the
 * session workspace (`"shell"`, sent with a distinct `terminalId` like "shell").
 * Only the shell role stamps `terminalId`/`role`; the agent attach stays the
 * historical single-terminal request so the pi path is byte-for-byte unchanged.
 */
export function buildTerminalAttachRequest(session, { cols, rows, role, terminalId } = {}) {
	const request = {
		sessionId: session.id,
		cols: normalizeDimension(cols, DEFAULT_TERMINAL_COLS),
		rows: normalizeDimension(rows, DEFAULT_TERMINAL_ROWS),
		restartIfNotRunning: true,
	};
	if (role && role !== "pi") request.role = role;
	if (terminalId) request.terminalId = terminalId;
	return request;
}

/**
 * Interpret a raw `tend:session-terminal-output` payload against the
 * currently attached terminal. Returns a small tagged record so the renderer
 * never branches on raw event shape inline:
 *   - `{ kind: "output", data }`   raw PTY bytes to write into the terminal
 *   - `{ kind: "status", status }` process lifecycle (`exited` | `closed`)
 *   - `{ kind: "error", message }` an app-level terminal error notice
 *   - `{ kind: "ignore" }`         not for the attached terminal
 */
export function interpretTerminalEvent(payload, currentTerminal) {
	if (!currentTerminal) return { kind: "ignore" };
	if (!payload || payload.sessionId !== currentTerminal.sessionId) return { kind: "ignore" };
	if (payload.terminalId !== currentTerminal.terminalId) return { kind: "ignore" };
	const event = payload.event ?? {};
	if (event.type === "output") return { kind: "output", data: event.data ?? "" };
	if (event.type === "exited" || event.type === "closed") {
		return { kind: "status", status: event.type };
	}
	if (event.type === "error") {
		return { kind: "error", message: event.message ?? "terminal error" };
	}
	return { kind: "ignore" };
}

/**
 * Route a raw `tend:session-terminal-output` payload to the matching terminal in
 * a registry keyed by `terminalId` (values carry a `.terminal` attach record
 * with `{ sessionId, terminalId }`). Returns `{ terminalId, action }` where
 * `action` is the {@link interpretTerminalEvent} record, or `{ action: {kind:
 * "ignore"} }` when nothing in the registry owns the event. This is what keeps
 * the agent ("pi") and side shell ("shell") streams from bleeding into each
 * other now that a session can host more than one terminal.
 */
export function routeTerminalEvent(payload, terminals) {
	if (!payload || !terminals) return { action: { kind: "ignore" } };
	const entries = terminals instanceof Map ? terminals : new Map(Object.entries(terminals));
	for (const [terminalId, entry] of entries) {
		const record = entry?.terminal ?? entry;
		const action = interpretTerminalEvent(payload, record);
		if (action.kind !== "ignore") return { terminalId, action };
	}
	return { action: { kind: "ignore" } };
}
