// Shared authorization for session-scoped context commands (port of
// src-tauri/src/tend_authz.rs — see M4 in docs/core-package-plan.md).
//
// Several command modules (files, upload, feedback, review) must re-bind an
// incoming request to a canonical session record before acting on it: a
// renderer can ask to operate on any session that EXISTS in the trusted
// backend `state`, but the workspace path, ssh target/options and transport are
// resolved from that trusted record, never from the request. This module owns
// that strip-and-rebind so the security-critical logic lives in one place; each
// caller maps AuthzError into its own module error code, preserving existing
// error codes.
//
// Which session the window is "attached"/"focused" on is a LOCAL, per-window
// concern (the renderer owns it), so this authority does NOT require the request
// to target a single backend-tracked focused session — only that the session is
// real (in the board). That keeps the model identical for local and remote (ssh)
// sessions, whose focus would otherwise live on the devbox.

export class AuthzError extends Error {
	constructor(code, message) {
		super(message);
		this.name = "AuthzError";
		this.code = code;
	}
}

/**
 * Re-bind a session-scoped request to its canonical session record.
 *
 * Strips caller-forged `workspacePath`/`sshTarget`/`sshOptions`/`transport`
 * (plus any `extraRemovedFields`, e.g. review's `gitCommand`), looks the
 * requested session up in the trusted board (rejecting `SESSION_NOT_FOUND` if
 * it isn't there), then re-attaches the trusted session record and transport
 * from `state`. `transportFields` names the session-level transport objects to
 * prefer (e.g. `["terminalTransport"]`) before falling back to the top-level
 * `state.transport`. Attachment is a local, per-window concern, so this does
 * NOT require the session to be the one backend state marks "focused".
 */
export function focusedSessionRequest(request, state, extraRemovedFields = [], transportFields = []) {
	const sessionId = resolveSessionId(request);
	if (!sessionId) {
		throw new AuthzError("INVALID_SESSION", "sessionId is required");
	}
	// Attachment is a local, per-window concern — the window decides which session
	// it shows — so any session that EXISTS in the trusted, backend-loaded board
	// may be operated on. We re-bind it to that canonical record below (stripping
	// caller-forged workspace/transport), which is the actual security boundary.
	// We deliberately do NOT require it to be the single "focused" session: that
	// old model could not work for remote sessions, whose focus lives on the
	// devbox and is never set by merely attaching. A session absent from the board
	// is rejected as SESSION_NOT_FOUND.
	const session = findStateSession(state, sessionId);

	const object = isPlainObject(request) ? { ...request } : {};
	delete object.workspacePath;
	delete object.sshTarget;
	delete object.sshOptions;
	delete object.transport;
	for (const field of extraRemovedFields) {
		delete object[field];
	}
	object.session = session;
	const transport = canonicalTransport(state, session, transportFields);
	if (transport !== undefined) {
		object.transport = transport;
	}
	return object;
}

function resolveSessionId(request) {
	const direct = typeof request?.sessionId === "string" ? request.sessionId.trim() : "";
	if (direct) return direct;
	const nested = request?.session;
	const nestedId = isPlainObject(nested) && typeof nested.id === "string" ? nested.id.trim() : "";
	return nestedId || "";
}

function findStateSession(state, sessionId) {
	const session = flattenStateSessions(state).find((candidate) => stringField(candidate, "id") === sessionId);
	if (!session) {
		throw new AuthzError("SESSION_NOT_FOUND", `Context session not found: ${sessionId}`);
	}
	return session;
}

function flattenStateSessions(state) {
	const contexts = Array.isArray(state?.contexts) ? state.contexts : [];
	const sessions = [];
	for (const context of contexts) {
		const contextSessions = Array.isArray(context?.sessions) ? context.sessions : [];
		for (const session of contextSessions) {
			sessions.push(session);
		}
	}
	return sessions;
}

function canonicalTransport(state, session, sessionFields) {
	for (const field of sessionFields) {
		const value = session?.[field];
		if (isPlainObject(value)) return value;
	}
	if (isPlainObject(state?.transport)) return state.transport;
	return undefined;
}

// Mirror of the Rust `string_field`: trimmed, non-empty string or undefined.
function stringField(value, field) {
	const raw = value?.[field];
	if (typeof raw !== "string") return undefined;
	const trimmed = raw.trim();
	return trimmed ? trimmed : undefined;
}

function isPlainObject(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
