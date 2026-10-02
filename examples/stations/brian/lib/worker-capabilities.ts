import type { RosterEntry } from "./worker-roster";

/** The ordinary Worker profile. Each operation is named explicitly; the
 * daemon still checks the action's own access and the exact resource. */
const BOARD_TOOLS = ["board.patch", "board.read", "board.comments.list", "board.comments.reply", "board.comments.resolve"] as const;

const WORKERS_ACTIONS = [
	"claudeCode", "done", "message", "babysit", "delegate", "models",
	"inspect", "logs", "wait", "cancel", "retry", "archive", "clearSettled", "ask",
	"stationSource", "replaceStation", "landReplacement", "defineWorkflow", "enter",
	"addMonitor", "listMonitors",
	"setMonitor", "removeMonitor", "requestTunnel", "releaseTunnel", "database", "releaseDatabase",
	"folders", "groupWorkers", "fileWorker", "newFolder", "renameFolder",
	"removeFolder", "orderFolders", "sortFolder", "filesMoved", "filesReveal",
	"boardPlace",
] as const;

/** Only these Workers actions deliberately publish across station owners. */
const PUBLISHED_WORKERS_ACTIONS = ["delegate", "ask", "requestTunnel", "releaseTunnel", "database", "releaseDatabase"] as const;

/** The verbs a station mounts so its own Workers keep sub-Workers in its roster (lib/sub-worker-actions). */
const SUB_WORKER_ACTIONS = ["delegate", "models", "inspect", "logs", "wait", "cancel", "retry", "clearSettled"] as const;

export type WorkerActionStationIds = { day: string; backlog: string; prs: string; retrospective: string };

const TASK_ACTIONS: Record<keyof WorkerActionStationIds, readonly string[]> = {
	/* DAY-04: a meeting's reader Day started proposes through Day; Day admits only its readers. */
	day: ["read", "proposeGoal", "proposeNorth", "workers", "proposeLater", "proposeBlock", "fileAndSpec", "proposeAction", "noteFriction", "frictionFacts"],
	backlog: ["update", "read", "search", "comment", "create", "split", "report"],
	prs: ["fix", "send-review", "report", "babysit"],
	/* DAY-06: a friction run's worker files through its own verb. */
	retrospective: ["report", "reportFriction"],
};

const taskActionsFor = (stationId: string | undefined, stations: WorkerActionStationIds): string[] =>
	(Object.keys(TASK_ACTIONS) as Array<keyof WorkerActionStationIds>).flatMap((name) =>
		stations[name] === stationId ? TASK_ACTIONS[name].map((action) => `actions.${stationId}.${action}`) : []);

/** A task station's tools follow the individual Worker's recorded origin.
 * A background child's session origin carries no station bundle of its own. */
export const workerCapabilityProfile = (entry: RosterEntry & { sessionId: string }, ownerStationId: string, workersStationId: string, actionStationIds: WorkerActionStationIds = { day: "day", backlog: "backlog", prs: "prs", retrospective: "retrospective" }) => {
	const taskStationId = entry.origin.kind === "station" ? entry.origin.stationId : entry.origin.kind === "session" ? undefined : ownerStationId;
	const keepsOwnSubWorkers = ownerStationId === actionStationIds.prs;
	const workersGrants = ownerStationId === workersStationId
		? WORKERS_ACTIONS
		: PUBLISHED_WORKERS_ACTIONS.filter((action) => !(keepsOwnSubWorkers && action === "delegate"));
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

/** A Worker may inspect and forget only requests it opened itself. The
 * author stamp lets the owner grant each exact id after admission. Incoming
 * requests have no Worker recipient and stay with trusted station code. */
export const workerRequestCapabilityProfile = (
	sessionId: string,
	asked: readonly { id: string; from?: { kind: string; sessionId?: string } }[],
) => {
	return asked.filter((request) => request.from?.kind === "agent" && request.from.sessionId === sessionId).map((request) => ({
		operations: ["requests.forget", "requests.list"],
		resources: [request.id],
	}));
};
