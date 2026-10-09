import type { RosterEntry } from "./worker-roster";

const BOARD_TOOLS = ["board.patch", "board.read", "board.comments.list", "board.comments.reply", "board.comments.resolve"] as const;

const WORKERS_ACTIONS = [
	"done", "closeDone", "message", "babysit", "delegate", "models",
	"inspect", "logs", "wait", "cancel", "retry", "archive", "clearSettled", "ask",
	"stationSource", "replaceStation", "landReplacement", "defineWorkflow", "enter",
	"planTasks", "startTask", "cancelTask",
	"addMonitor", "watchSlack", "listMonitors",
	"setMonitor", "removeMonitor", "requestTunnel", "releaseTunnel", "database", "releaseDatabase",
	"folders", "groupWorkers", "fileWorker", "newFolder", "renameFolder",
	"removeFolder", "orderFolders", "sortFolder", "filesMoved", "filesReveal",
	"boardPlace",
] as const;

const PUBLISHED_WORKERS_ACTIONS = ["delegate", "ask", "requestTunnel", "releaseTunnel", "database", "releaseDatabase"] as const;

const SUB_WORKER_ACTIONS = ["delegate", "models", "inspect", "logs", "wait", "cancel", "retry", "clearSettled"] as const;

export type WorkerActionStationIds = { backlog: string; prs: string; retrospective: string };

const TASK_ACTIONS: Record<keyof WorkerActionStationIds, readonly string[]> = {
	backlog: ["update", "read", "search", "comment", "create", "split", "report"],
	prs: ["fix", "send-review", "report", "babysit"],
	retrospective: ["report"],
};

const taskActionsFor = (stationId: string | undefined, stations: WorkerActionStationIds): string[] =>
	(Object.keys(TASK_ACTIONS) as Array<keyof WorkerActionStationIds>).flatMap((name) =>
		stations[name] === stationId ? TASK_ACTIONS[name].map((action) => `actions.${stationId}.${action}`) : []);

export const workerCapabilityProfile = (entry: RosterEntry & { sessionId: string }, ownerStationId: string, workersStationId: string, actionStationIds: WorkerActionStationIds = { backlog: "backlog", prs: "prs", retrospective: "retrospective" }) => {
	const taskStationId = entry.origin.kind === "station" ? entry.origin.stationId : entry.origin.kind === "session" ? undefined : ownerStationId;
	const keepsOwnSubWorkers = ownerStationId === actionStationIds.prs;
	const workersGrants = ownerStationId === workersStationId ? WORKERS_ACTIONS : PUBLISHED_WORKERS_ACTIONS;
	const actions = [...new Set([
		...workersGrants.map((action) => `actions.${workersStationId}.${action}`),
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

export const actionOperationsOf = (grants: readonly { operations: readonly string[]; resources: readonly string[] }[]): string[] =>
	[...new Set(grants.flatMap((grant) => (grant.resources.includes("@action") ? grant.operations : [])))];

export const workerRequestCapabilityProfile = (
	sessionId: string,
	asked: readonly { id: string; from?: { kind: string; sessionId?: string } }[],
) => {
	return asked.filter((request) => request.from?.kind === "agent" && request.from.sessionId === sessionId).map((request) => ({
		operations: ["requests.forget", "requests.list"],
		resources: [request.id],
	}));
};
