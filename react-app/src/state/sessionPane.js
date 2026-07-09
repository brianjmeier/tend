import { crumbs } from "../../../packages/core/src/screen-model.js";

const AGENT_ROLE = "pi";
const SHELL_ROLE = "shell";

/**
 * @param {{ board?: unknown, contextId?: string, sessionId?: string, paneId?: string, now?: number }} [args]
 * @returns {import("../data/boardSeed").SessionPaneView | null}
 */
export function buildSessionPane({ board, contextId, sessionId, paneId = "pane", now = Date.now() } = {}) {
	const context = findContext(board, contextId);
	const session = findSession(context, sessionId);
	if (!context || !session) return null;
	const state = { level: "session", contextId: String(contextId ?? ""), sessionId: String(sessionId ?? "") };
	const title = sessionTitle(session) || state.sessionId;
	const status = stringValue(session.status, "detached").toLowerCase();
	return {
		id: state.sessionId,
		contextId: state.contextId,
		title,
		status,
		activity: stringValue(session.activity, ""),
		activityMessage: stringValue(session.activityMessage, ""),
		notice: stringValue(session.narrationLine, ""),
		error: status === "failed" ? sanitizeErrorLine(session.lastError ?? session.error) : "",
		metaParts: sessionMetaParts(session, context, now),
		crumbs: crumbs(state, board),
		terminals: {
			agent: {
				key: agentKey(paneId),
				terminalId: agentTerminalId(paneId),
				role: AGENT_ROLE,
				label: "Pi",
				status: "detached",
			},
			shell: {
				key: shellKey(paneId),
				terminalId: shellTerminalId(paneId),
				role: SHELL_ROLE,
				label: "Shell",
				status: "closed",
			},
		},
	};
}

export function agentKey(paneId) {
	return `agent:${String(paneId ?? "")}`;
}

export function shellKey(paneId) {
	return `shell:${String(paneId ?? "")}`;
}

export function agentTerminalId(paneId) {
	return `pane:${String(paneId ?? "")}`;
}

export function shellTerminalId(paneId) {
	return `pane:${String(paneId ?? "")}:shell`;
}

function findContext(board, contextId) {
	const contexts = Array.isArray(board?.contexts) ? board.contexts : [];
	return contexts.find((context) => String(context?.id ?? "") === String(contextId ?? ""));
}

function findSession(context, sessionId) {
	const sessions = Array.isArray(context?.sessions) ? context.sessions : [];
	return sessions.find((session) => String(session?.id ?? "") === String(sessionId ?? ""));
}

function sessionTitle(session) {
	return stringValue(session.name, "") || stringValue(session.title, "");
}

function sessionMetaParts(session, context, now) {
	const parts = [];
	const branch = stringValue(session.branch, "");
	const workspace = stringValue(session.workspace, "");
	const age = sessionAgeText(session, now);
	const contextName = stringValue(context.name, "");
	if (branch) parts.push(branch);
	if (workspace) parts.push(workspace);
	if (age) parts.push(age);
	if (contextName) parts.push(contextName);
	return parts;
}

function sessionAgeText(session, now) {
	const at = session?.lastActivityAt ?? session?.updatedAt ?? session?.closedAt;
	const ms = at ? Date.parse(String(at)) : NaN;
	if (!Number.isFinite(ms)) return "";
	const secs = Math.max(0, Math.round((now - ms) / 1000));
	if (secs < 60) return `${secs}s ago`;
	const mins = Math.round(secs / 60);
	if (mins < 60) return `${mins}m ago`;
	const hours = Math.round(mins / 60);
	if (hours < 24) return `${hours}h ago`;
	return `${Math.round(hours / 24)}d ago`;
}

function sanitizeErrorLine(value) {
	if (typeof value !== "string") return "";
	const line = value.replace(/[\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim();
	if (!line) return "";
	return line.length > 200 ? `${line.slice(0, 199)}...` : line;
}

function stringValue(value, fallback) {
	if (typeof value !== "string") return fallback;
	const text = value.trim();
	return text || fallback;
}
