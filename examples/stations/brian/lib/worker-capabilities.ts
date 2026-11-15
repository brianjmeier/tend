import { BOARD_HELPERS } from "./board-helpers";
import { READ_DECISIONS_ACTION } from "./decisions-guidance";
import { SCHEDULED_SEND_ACTIONS } from "./scheduled-send-words";
import type { RosterEntry } from "./worker-roster";

const BOARD_TOOLS = ["board.patch", "board.read", "board.comments.list", "board.comments.reply", "board.comments.resolve"] as const;

export const MONITOR_ACTIONS = ["addMonitor", "wakeAt", "watchSlack", "listMonitors", "setMonitor", "removeMonitor"] as const;

const WORKERS_ACTIONS = [
	"done", "closeDone", "message", "to-prs", "delegate", "models",
	"inspect", "logs", "wait", "cancel", "retry", "archive", "clearSettled", "ask",
	"stationSource", "replaceStation", "landReplacement", "defineWorkflow", "enter",
	"planTasks", "startTask", "cancelTask",
	...MONITOR_ACTIONS, "requestTunnel", "releaseTunnel", "database", "releaseDatabase",
	"folders", "groupWorkers", "fileWorker", "newFolder", "renameFolder",
	"removeFolder", "orderFolders", "sortFolder",
	"ogidocStart", "ogidocStop", "ogidocReply", "ogidocHand", "ogidocUndo", "ogidocFinish", "ogidocChoose", "ogidocSettle",
	"ogimapStart", "ogimapReply", "ogimapHand", "ogimapStop",
	...SCHEDULED_SEND_ACTIONS,
] as const;

const PUBLISHED_WORKERS_ACTIONS = ["delegate", "inspect", "logs", "wait", "archive", "ask", "requestTunnel", "releaseTunnel", "database", "releaseDatabase", ...SCHEDULED_SEND_ACTIONS] as const;
const COLLABORATION_ACTIONS = ["actions.backlog.collaborate", READ_DECISIONS_ACTION] as const;

export const PR_SESSION_ACTIONS = [
	"find", "view", "diff", "checkLogs",
	"edit", "openBody", "saveBody", "reply", "resolve", "reviewPr", "comment", "merge", "closePr", "reopen", "requestReview", "dismiss", "attach", "resolveCodeRabbit",
	"leases", "askLease", "releaseLease", "delegateLease", "declineLease", "block", "unblock",
] as const;

export const prSessionActions = (prsStationId: string): string[] => PR_SESSION_ACTIONS.map((action) => `actions.${prsStationId}.${action}`);

const SUB_WORKER_ACTIONS = ["delegate", "models", "inspect", "logs", "wait", "cancel", "retry", "clearSettled"] as const;

export type WorkerActionStationIds = { backlog: string; fixers: string; reviewers: string; retrospective: string; upkeep: string };

const TASK_ACTIONS: Record<keyof WorkerActionStationIds, readonly string[]> = {
	backlog: ["update", "read", "search", "comment", "create", "split", "report", "explain"],
	fixers: ["fix", "report", "progress", "babysit", "to-workers", "explain", "mergeRules", "startPreview", "previewAsk", "finishPreview"],
	reviewers: ["report", "progress", "explain"],
	retrospective: ["report"],
	upkeep: ["merge", "ask", "askReporter", "writeSpec", "notTend", "hold", "landed"],
};

const taskActionsFor = (stationId: string | undefined, stations: WorkerActionStationIds): string[] =>
	(Object.keys(TASK_ACTIONS) as Array<keyof WorkerActionStationIds>).flatMap((name) =>
		stations[name] === stationId ? TASK_ACTIONS[name].map((action) => `actions.${stationId}.${action}`) : []);

const originTaskStationId = (origin: RosterEntry["origin"], ownerStationId: string): string | undefined => {
	if (origin.kind === "station") return origin.stationId;
	if (origin.kind === "session") return undefined;
	return ownerStationId;
};

export const workerCapabilityProfile = (entry: RosterEntry & { sessionId: string }, ownerStationId: string, workersStationId: string, actionStationIds: WorkerActionStationIds, briefedBy?: string) => {
	const taskStationId = briefedBy ?? originTaskStationId(entry.origin, ownerStationId);
	const keepsOwnSubWorkers = ownerStationId === actionStationIds.fixers || ownerStationId === actionStationIds.reviewers;
	const publishesBoardHelpers = keepsOwnSubWorkers || ownerStationId === workersStationId;
	const workersGrants = ownerStationId === workersStationId ? WORKERS_ACTIONS : PUBLISHED_WORKERS_ACTIONS;
	const actions = [...new Set([
		...workersGrants.map((action) => `actions.${workersStationId}.${action}`),
		...COLLABORATION_ACTIONS,
		`actions.${actionStationIds.backlog}.ticketNote`,
		...prSessionActions(actionStationIds.fixers),
		...(publishesBoardHelpers ? BOARD_HELPERS.map((action) => `actions.${ownerStationId}.${action}`) : []),
		...(keepsOwnSubWorkers ? SUB_WORKER_ACTIONS.map((action) => `actions.${ownerStationId}.${action}`) : []),
		...taskActionsFor(taskStationId, actionStationIds),
	])];
	const boardTargets = [...new Set([
		"@tool", entry.sessionId, ownerStationId,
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
		grant(["requests.list"], ["@tool", ownerStationId]),
		grant(["requests.open"], [...new Set([ownerStationId, workersStationId, ...(taskStationId === undefined ? [] : [taskStationId])])]),
	];
};

export const workerRequestCapabilityProfile = (
	sessionId: string,
	asked: readonly { id: string; from?: { kind: string; sessionId?: string } }[],
) => {
	return asked.filter((request) => request.from?.kind === "agent" && request.from.sessionId === sessionId).map((request) => ({
		operations: ["requests.forget", "requests.list"],
		resources: [request.id],
	}));
};
