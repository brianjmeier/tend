import type { RosterEntry } from "./worker-roster";

/** The ordinary Worker profile. Each operation is named explicitly; the
 * daemon still checks the action's own access and the exact resource. */
const BOARD_TOOLS = ["board.patch", "board.read", "board.comments.list", "board.comments.reply", "board.comments.resolve"] as const;

const WORKERS_ACTIONS = [
	"claudeCode", "done", "message", "babysit", "delegate", "models",
	"inspect", "logs", "wait", "cancel", "retry", "archive", "clearSettled", "ask",
	"contextSource", "replaceContext", "landReplacement", "define", "lock",
	"enter", "promote", "landPromotion", "addMonitor", "listMonitors",
	"setMonitor", "removeMonitor", "requestTunnel", "releaseTunnel",
	"folders", "groupWorkers", "fileWorker", "newFolder", "renameFolder",
	"removeFolder", "orderFolders", "sortFolder", "filesMoved", "filesReveal",
	"boardPlace",
] as const;

/** Only these Workers actions deliberately publish across station owners. */
const PUBLISHED_WORKERS_ACTIONS = ["delegate", "ask", "requestTunnel", "releaseTunnel"] as const;

export type WorkerActionContextIds = { day: string; backlog: string; prs: string; retrospective: string };

const TASK_ACTIONS: Record<keyof WorkerActionContextIds, readonly string[]> = {
	day: ["read", "proposeGoal", "proposeNorth"],
	backlog: ["update", "read", "search", "comment", "create", "split", "report"],
	prs: ["fix", "send-review", "report", "babysit"],
	retrospective: ["report"],
};

const taskActionsFor = (contextId: string, contexts: WorkerActionContextIds): string[] =>
	(Object.keys(TASK_ACTIONS) as Array<keyof WorkerActionContextIds>).flatMap((name) =>
		contexts[name] === contextId ? TASK_ACTIONS[name].map((action) => `actions.${contextId}.${action}`) : []);

/** A task station's tools follow the individual Worker's recorded origin.
 * A background child's session origin carries no station bundle of its own. */
export const workerCapabilityProfile = (entry: RosterEntry & { sessionId: string }, ownerContextId: string, workersContextId: string, actionContextIds: WorkerActionContextIds = { day: "day", backlog: "backlog", prs: "prs", retrospective: "retrospective" }) => {
	const taskContextId = entry.origin.kind === "context" ? entry.origin.contextId : ownerContextId;
	const actions = [...new Set([
		...(ownerContextId === workersContextId ? WORKERS_ACTIONS : PUBLISHED_WORKERS_ACTIONS)
			.map((action) => `actions.${workersContextId}.${action}`),
		...taskActionsFor(taskContextId, actionContextIds),
	])];
	const boardTargets = [...new Set([
		"@tool", entry.sessionId, ownerContextId,
		...(entry.origin.kind === "session" ? [entry.origin.sessionId] : []),
		...(entry.recipe?.link?.session === undefined ? [] : [entry.recipe.link.session]),
		...(entry.launch?.link?.session === undefined ? [] : [entry.launch.link.session]),
	])];
	const grant = (operations: string[], resources: string[]) => ({ operations, resources });
	return [
		grant(actions, ["@action"]),
		grant(["sessions.draw", "sessions.messages", "sessions.await"], [entry.sessionId]),
		grant(["sessions.await"], ["@tool"]),
		grant([...BOARD_TOOLS], boardTargets),
		grant(["requests.list"], ["@tool", ownerContextId]),
		grant(["requests.open"], [...new Set([ownerContextId, workersContextId, taskContextId])]),
	];
};

/** A Worker may inspect and forget only requests it opened itself. The
 * author stamp lets the owner grant each exact id after admission. Incoming
 * requests have no Worker recipient and stay with trusted context code. */
export const workerRequestCapabilityProfile = (
	sessionId: string,
	asked: readonly { id: string; from?: { kind: string; sessionId?: string } }[],
) => {
	return asked.filter((request) => request.from?.kind === "agent" && request.from.sessionId === sessionId).map((request) => ({
		operations: ["requests.forget", "requests.list"],
		resources: [request.id],
	}));
};
