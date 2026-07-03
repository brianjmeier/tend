import { loadContextBoardState } from "./context-state-reader.mjs";
import { attachSessionFocus, detachSession, replaceSession } from "./session-lifecycle.mjs";
import { buildSessionDiffPreview, planReviewDiffCommands } from "./review-diff-preview.mjs";
import { planWorkspaceUpload } from "./workspace-upload.mjs";
import { refreshBlocksAutomaticStart, resolveSessionWorkspace } from "./workspace-resolver.mjs";
import { planSessionWorkspaceClaim } from "./clone-pool.mjs";

export class ContextsAppApiError extends Error {
	constructor(code, message) {
		super(message);
		this.name = "ContextsAppApiError";
		this.code = code;
	}
}

export function loadContextsAppState(input = {}) {
	const board = loadContextBoardState(input);
	const sessions = flattenSessions(board);
	const monitors = flattenMonitors(board);
	const focusedSession = board.focus.sessionId ? sessions.find((session) => session.id === board.focus.sessionId) : undefined;
	return {
		...board,
		focusedSession,
		summary: {
			contexts: board.contexts.length,
			sessions: sessions.length,
			monitors: monitors.length,
			runningSchedulers: monitors.filter((monitor) => monitor.scheduler?.status === "running").length,
			backgroundSessions: sessions.filter((session) => session.status === "running").length,
			focusedSessionId: focusedSession?.id,
		},
	};
}

export function enterSession(input = {}) {
	const state = requireState(input.state);
	const sessions = flattenSessions(state);
	const result = attachSessionFocus({
		sessions,
		sessionId: input.sessionId,
		focus: state.focus,
		isPidAlive: input.isPidAlive,
		now: input.now,
	});
	return {
		focus: result.focus,
		session: result.session,
		sessions: result.sessions,
		contexts: replaceBoardSessions(state.contexts, result.sessions),
	};
}

export function leaveSession(input = {}) {
	const state = requireState(input.state);
	const session = findSession(state, input.sessionId);
	const result = detachSession({
		session,
		focus: state.focus,
		background: input.background,
		prompt: input.prompt,
		now: input.now,
	});
	const sessions = replaceSession(flattenSessions(state), result.session);
	return {
		...result,
		sessions,
		contexts: replaceBoardSessions(state.contexts, sessions),
	};
}

export function moveSession(input = {}) {
	const state = requireState(input.state);
	const session = findSession(state, input.sessionId ?? input.id);
	const targetContextId = requireNonEmptyString(input.contextId ?? input.targetContextId, "contextId");
	const target = state.contexts.find((context) => context.id === targetContextId);
	if (!target) {
		throw new ContextsAppApiError("CONTEXT_NOT_FOUND", `Move target context not found: ${targetContextId}`);
	}
	const fromContextId = session.contextId;
	if (fromContextId === targetContextId) {
		return { session, fromContextId, toContextId: targetContextId, sessions: flattenSessions(state), contexts: state.contexts };
	}
	const collision = flattenSessions(state).find((candidate) => {
		return candidate.id !== session.id && candidate.contextId === targetContextId && candidate.sessionKey === session.sessionKey;
	});
	if (collision) {
		throw new ContextsAppApiError("SESSION_MOVE_CONFLICT", `Context ${targetContextId} already has session key ${session.sessionKey}`);
	}
	const moved = { ...session, contextId: targetContextId, updatedAt: input.now };
	const sessions = replaceSession(flattenSessions(state), moved);
	return {
		session: moved,
		fromContextId,
		toContextId: targetContextId,
		sessions,
		contexts: replaceBoardSessions(state.contexts, sessions),
	};
}

export function prepareWorkingSession(input = {}) {
	const context = requireContext(input.context);
	const workspace = resolveSessionWorkspace({
		context,
		repoUrl: input.repoUrl,
		branch: input.branch,
		sessionKey: input.sessionKey,
		stateDir: input.stateDir,
		workspaceRefreshPolicy: input.workspaceRefreshPolicy,
		forceNew: input.forceNew,
		now: input.now,
	});
	const refresh = input.refresh;
	// Clone-ahead pool (default OFF behind PI_TEND_CLONE_POOL). When enabled
	// and a ready warm clone matches this (context, branch), `clonePool.hit` is
	// true and the runtime/CLI can adopt the pooled workspace instantly instead
	// of cloning. When disabled/empty/stale this reports a miss and the caller
	// uses the existing direct-clone path unchanged. Purely additive: the fields
	// above are untouched.
	const clonePool = planSessionWorkspaceClaim({
		workspace,
		forceNew: input.forceNew === true,
		poolEntry: input.poolEntry,
		enabled: input.clonePoolEnabled,
		env: input.env,
	});
	return {
		context,
		workspace,
		canStartAutomatically: !refreshBlocksAutomaticStart(refresh),
		refresh,
		clonePool,
	};
}

export function prepareSessionReview(input = {}) {
	const session = requireSession(input.session);
	const workspacePath = requireWorkspacePath(input.workspacePath ?? session.workspacePath);
	return {
		commands: planReviewDiffCommands({ workspacePath, baseRef: input.baseRef }),
		preview: buildSessionDiffPreview({
			session,
			workspacePath,
			baseRef: input.baseRef,
			workingDiff: input.workingDiff,
			rangeDiff: input.rangeDiff,
			generatedAt: input.generatedAt,
			truncateBytes: input.truncateBytes,
		}),
	};
}

export function prepareSessionFileUpload(input = {}) {
	const session = requireSession(input.session);
	return planWorkspaceUpload({
		workspacePath: input.workspacePath ?? session.workspacePath,
		localPath: input.localPath,
		targetDir: input.targetDir,
		now: input.now,
	});
}

function requireState(value) {
	if (!isPlainObject(value) || !Array.isArray(value.contexts)) {
		throw new ContextsAppApiError("INVALID_STATE", "Context app state with contexts is required");
	}
	return value;
}

function requireContext(value) {
	if (!isPlainObject(value) || typeof value.id !== "string" || !value.id.trim()) {
		throw new ContextsAppApiError("INVALID_CONTEXT", "Context record with an id is required");
	}
	return value;
}

function requireSession(value) {
	if (!isPlainObject(value) || typeof value.id !== "string" || typeof value.contextId !== "string") {
		throw new ContextsAppApiError("INVALID_SESSION", "Context session record is invalid");
	}
	return value;
}

function requireWorkspacePath(value) {
	if (typeof value !== "string" || !value.trim()) {
		throw new ContextsAppApiError("INVALID_WORKSPACE_PATH", "workspacePath is required");
	}
	return value.trim();
}

function requireNonEmptyString(value, field) {
	if (typeof value !== "string" || !value.trim()) {
		throw new ContextsAppApiError("INVALID_REQUEST", `${field} is required`);
	}
	return value.trim();
}

function findSession(state, sessionId) {
	const id = typeof sessionId === "string" ? sessionId : "";
	const session = flattenSessions(state).find((candidate) => candidate.id === id);
	if (!session) {
		throw new ContextsAppApiError("SESSION_NOT_FOUND", `Context session not found: ${id}`);
	}
	return session;
}

function flattenSessions(state) {
	return state.contexts.flatMap((context) => (Array.isArray(context.sessions) ? context.sessions : []));
}

function flattenMonitors(state) {
	return state.contexts.flatMap((context) => (Array.isArray(context.monitors) ? context.monitors : []));
}

function replaceBoardSessions(contexts, sessions) {
	const sessionsByContext = new Map();
	for (const session of sessions) {
		if (!sessionsByContext.has(session.contextId)) sessionsByContext.set(session.contextId, []);
		sessionsByContext.get(session.contextId).push(session);
	}
	return contexts.map((context) => ({
		...context,
		sessions: sessionsByContext.get(context.id) ?? [],
	}));
}

function isPlainObject(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
