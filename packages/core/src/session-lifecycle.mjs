export class SessionLifecycleError extends Error {
	constructor(code, message) {
		super(message);
		this.name = "SessionLifecycleError";
		this.code = code;
	}
}

export function attachSessionFocus(input) {
	const now = timestamp(input.now);
	const sessions = requireSessions(input.sessions);
	const target = findSession(sessions, input.sessionId);
	if (!target) {
		throw new SessionLifecycleError("SESSION_NOT_FOUND", `Context session not found: ${input.sessionId}`);
	}
	if (!target.piSessionFile) {
		throw new SessionLifecycleError("SESSION_NOT_ATTACHABLE", `Context session ${target.id} has no Pi session file`);
	}

	const previousFocusId = normalizeFocus(input.focus).sessionId;
	const nextSessions = sessions.map((session) => {
		if (session.id === target.id) {
			return {
				...session,
				status: "focused",
				lastFocusedAt: now,
				updatedAt: now,
			};
		}
		if (session.id === previousFocusId && session.status === "focused") {
			return {
				...session,
				status: pidAlive(session, input.isPidAlive) ? "running" : "waiting",
				updatedAt: now,
			};
		}
		return session;
	});

	return {
		focus: { sessionId: target.id, updatedAt: now },
		sessions: nextSessions,
		session: findSession(nextSessions, target.id),
	};
}

export function detachSession(input) {
	const now = timestamp(input.now);
	const session = requireSession(input.session);
	if (!session.piSessionFile) {
		throw new SessionLifecycleError("SESSION_NOT_ATTACHABLE", `Context session ${session.id} has no Pi session file`);
	}
	const background = isPlainObject(input.background) ? input.background : {};
	const prompt = typeof input.prompt === "string" && input.prompt.trim() ? input.prompt.trim() : undefined;
	const pid = Number.isInteger(background.pid) ? background.pid : session.pid;
	const rpc = isPlainObject(background.rpc) ? { ...(session.rpc ?? {}), ...background.rpc } : session.rpc;

	const next = {
		...session,
		status: "running",
		pid,
		rpc,
		lastStartedAt: typeof background.startedAt === "string" ? background.startedAt : session.lastStartedAt,
		lastPrompt: prompt ?? session.lastPrompt,
		lastError: undefined,
		updatedAt: now,
	};

	return {
		focus: clearFocusedSession(input.focus, session.id, now),
		session: next,
		shouldKeepProcessRunning: true,
	};
}

export function closeSession(input) {
	const now = timestamp(input.now);
	const session = requireSession(input.session);
	const action = input.action === "archive" ? "archive" : "close";
	const next = {
		...session,
		status: action === "archive" ? "archived" : "closed",
		pid: undefined,
		closedAt: action === "close" ? now : session.closedAt,
		archivedAt: action === "archive" ? now : session.archivedAt,
		updatedAt: now,
	};
	return {
		focus: clearFocusedSession(input.focus, session.id, now),
		session: next,
		shouldStopProcess: true,
	};
}

export function replaceSession(sessions, updatedSession) {
	const list = requireSessions(sessions);
	const session = requireSession(updatedSession);
	let replaced = false;
	const next = list.map((candidate) => {
		if (candidate.id !== session.id) return candidate;
		replaced = true;
		return session;
	});
	if (!replaced) {
		throw new SessionLifecycleError("SESSION_NOT_FOUND", `Context session not found: ${session.id}`);
	}
	return next;
}

function clearFocusedSession(focus, sessionId, now) {
	const current = normalizeFocus(focus);
	if (current.sessionId !== sessionId) return current;
	return { sessionId: undefined, updatedAt: now };
}

function pidAlive(session, predicate) {
	if (!Number.isInteger(session.pid)) return false;
	if (typeof predicate !== "function") return false;
	return predicate(session.pid, session) === true;
}

function findSession(sessions, sessionId) {
	return sessions.find((session) => session.id === sessionId);
}

function requireSessions(sessions) {
	if (!Array.isArray(sessions)) {
		throw new SessionLifecycleError("INVALID_SESSIONS", "Context sessions must be an array");
	}
	return sessions.map(requireSession);
}

function requireSession(session) {
	if (!isPlainObject(session) || typeof session.id !== "string" || typeof session.contextId !== "string") {
		throw new SessionLifecycleError("INVALID_SESSION", "Context session record is invalid");
	}
	return session;
}

function normalizeFocus(focus) {
	return isPlainObject(focus)
		? {
				sessionId: typeof focus.sessionId === "string" ? focus.sessionId : undefined,
				updatedAt: typeof focus.updatedAt === "string" ? focus.updatedAt : undefined,
			}
		: {};
}

function timestamp(value) {
	if (typeof value === "string" && value.trim()) return value.trim();
	return new Date().toISOString();
}

function isPlainObject(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
