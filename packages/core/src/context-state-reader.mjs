import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

const DEFAULT_STATE_DIR = path.join(homedir(), ".pi", "tend");

export class ContextStateError extends Error {
	constructor(code, message) {
		super(message);
		this.name = "ContextStateError";
		this.code = code;
	}
}

export function resolveContextStateDir(input = DEFAULT_STATE_DIR, options = {}) {
	const raw = String(input || "").trim();
	if (!raw) {
		throw new ContextStateError("INVALID_STATE_DIR", "Pi context state directory is required");
	}
	if (hasParentTraversal(raw)) {
		throw new ContextStateError("STATE_DIR_ESCAPE", "Pi context state directory must not contain parent traversal");
	}

	const baseDir = options.baseDir ? path.resolve(String(options.baseDir)) : process.cwd();
	const absolute = path.isAbsolute(raw) ? raw : path.join(baseDir, raw);
	const normalized = path.normalize(absolute);
	if (!path.isAbsolute(normalized)) {
		throw new ContextStateError("INVALID_STATE_DIR", "Pi context state directory must resolve to an absolute path");
	}
	return normalized;
}

export function loadContextBoardState(input = {}) {
	const stateDir = resolveContextStateDir(input.stateDir, { baseDir: input.baseDir });
	const contexts = listRecords(path.join(stateDir, "contexts"), (record) => record?.kind === "context");
	const inboxes = listRecords(path.join(stateDir, "inboxes"), (record) => record?.kind === "inbox");
	const monitors = listRecords(path.join(stateDir, "monitors"), (record) => record?.kind === "monitor");
	const schedulersByMonitor = new Map(
		listRecords(path.join(stateDir, "scheduler"), (record) => typeof record?.monitorId === "string").map((scheduler) => [scheduler.monitorId, scheduler]),
	);
	const sessions = listRecords(path.join(stateDir, "sessions"), isSessionRecord);
	const focus = readJson(path.join(stateDir, "focus.json")) ?? {};
	const eventLimit = positiveLimit(input.eventLimit, 25);
	const sessionLimit = positiveLimit(input.sessionLimit, 50);

	const inboxesById = new Map(inboxes.map((inbox) => [inbox.id, inbox]));
	const monitorsByContext = groupBy(monitors, (monitor) => monitor.contextId);
	const sessionsByContext = groupBy(
		sessions
			.sort(compareUpdatedDesc)
			.slice(0, sessionLimit),
		(session) => session.contextId,
	);

	return {
		stateDir,
		focus: {
			sessionId: typeof focus.sessionId === "string" ? focus.sessionId : undefined,
			updatedAt: typeof focus.updatedAt === "string" ? focus.updatedAt : undefined,
		},
		contexts: contexts
			.sort(compareNameOrId)
			.map((context) => ({
				...context,
				sessions: sessionsByContext.get(context.id) ?? [],
				boardSections: boardSectionsForContext({
					stateDir,
					context,
					inboxesById,
					eventLimit,
				}),
				monitors: monitorSummariesForContext({
					stateDir,
					monitors: monitorsByContext.get(context.id) ?? [],
					inboxesById,
					schedulersByMonitor,
				}),
			})),
	};
}

function monitorSummariesForContext({ stateDir, monitors, inboxesById, schedulersByMonitor }) {
	return monitors
		.sort(compareNameOrId)
		.map((monitor) => {
			const inboxId = monitor.inboxId || `${monitor.contextId}-inbox`;
			const scheduler = schedulersByMonitor.get(monitor.id);
			return {
				id: monitor.id,
				name: monitor.name || monitor.id,
				contextId: monitor.contextId,
				sourceType: monitor.sourceType,
				sourceId: monitor.sourceId,
				inboxId,
				enabled: monitor.enabled !== false,
				intervalMs: monitor.intervalMs,
				lastTickAt: monitor.lastTickAt,
				lastRunId: monitor.lastRunId,
				routeCount: Array.isArray(monitor.routes) ? monitor.routes.length : 0,
				inbox: inboxesById.get(inboxId),
				events: inboxEventCounts(stateDir, inboxId),
				scheduler: schedulerSummaryForMonitor(stateDir, monitor, scheduler),
				updatedAt: monitor.updatedAt,
				// Opt-in PR watching: the poll tool + the watch list (an ARRAY means
				// opt-in mode, [] watches none; absent = legacy watch-all). The board
				// renders the Watch PRs picker off these.
				pollTool: typeof monitor.poll?.tool === "string" ? monitor.poll.tool : undefined,
				watchedPrs: Array.isArray(monitor.poll?.watchedPrs) ? monitor.poll.watchedPrs : undefined,
			};
		});
}

function schedulerSummaryForMonitor(stateDir, monitor, scheduler) {
	const inboxId = monitor.inboxId || `${monitor.contextId}-inbox`;
	return {
		monitorId: monitor.id,
		status: scheduler?.status || "stopped",
		intervalMs: scheduler?.intervalMs ?? monitor.intervalMs,
		lastTickAt: scheduler?.lastTickAt ?? monitor.lastTickAt,
		nextTickAt: scheduler?.nextTickAt,
		consecutiveFailures: scheduler?.consecutiveFailures ?? 0,
		backoffMs: scheduler?.backoffMs ?? 0,
		lastError: scheduler?.lastError,
		lastSkipAt: scheduler?.lastSkipAt,
		lastSkipReason: scheduler?.lastSkipReason,
		locked: scheduler?.lock?.expiresAt ? Date.parse(scheduler.lock.expiresAt) > Date.now() : false,
		circuit: scheduler?.circuit || { state: "closed", consecutiveFailures: 0 },
		deadLetters: countDeadLetters(stateDir, inboxId),
		updatedAt: scheduler?.updatedAt,
	};
}

function inboxEventCounts(stateDir, inboxId) {
	const counts = {};
	for (const event of listInboxEvents(path.join(stateDir, "events", storageName(inboxId)), {
		inboxId,
		statuses: [],
		limit: 500,
	})) {
		const status = event.status || "pending";
		counts[status] = (counts[status] || 0) + 1;
	}
	counts.open = (counts.pending || 0) + (counts.routed || 0) + (counts.failed || 0);
	counts.deadLetters = countDeadLetters(stateDir, inboxId);
	return counts;
}

function countDeadLetters(stateDir, inboxId) {
	return listRecords(path.join(stateDir, "dead-letter", storageName(inboxId)), (record) => record?.inboxId === inboxId).length;
}

function boardSectionsForContext({ stateDir, context, inboxesById, eventLimit }) {
	const sections = Array.isArray(context.board?.sections) ? context.board.sections : [];
	return sections.map((section) => {
		const inboxId = typeof section?.inboxId === "string" ? section.inboxId : undefined;
		const statuses = Array.isArray(section?.statuses)
			? section.statuses.filter((status) => typeof status === "string")
			: [];
		const limit = positiveLimit(section?.limit, eventLimit);
		const events = inboxId
			? listInboxEvents(path.join(stateDir, "events", storageName(inboxId)), {
					inboxId,
					statuses,
					limit,
				})
			: [];
		return {
			config: section,
			inbox: inboxId ? inboxesById.get(inboxId) : undefined,
			events,
		};
	});
}

function listInboxEvents(dir, options) {
	return listRecords(dir, (record) => {
		if (!record || record.inboxId !== options.inboxId) return false;
		return options.statuses.length === 0 || options.statuses.includes(record.status);
	})
		.sort(compareUpdatedDesc)
		.slice(0, options.limit);
}

function listRecords(dir, predicate) {
	if (!existsSync(dir)) return [];
	const metadata = statSync(dir);
	if (!metadata.isDirectory()) return [];
	return readdirSync(dir)
		.filter((name) => name.endsWith(".json"))
		.map((name) => readJson(path.join(dir, name)))
		.filter((record) => isPlainObject(record) && predicate(record));
}

function readJson(file) {
	try {
		if (!existsSync(file)) return undefined;
		return JSON.parse(readFileSync(file, "utf8"));
	} catch {
		return undefined;
	}
}

function isSessionRecord(record) {
	return isPlainObject(record) && typeof record.id === "string" && typeof record.contextId === "string";
}

function isPlainObject(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function positiveLimit(value, fallback) {
	const number = Number(value);
	if (!Number.isFinite(number) || number <= 0) return fallback;
	return Math.min(Math.floor(number), 500);
}

function compareNameOrId(left, right) {
	const leftKey = String(left.name || left.id || "");
	const rightKey = String(right.name || right.id || "");
	return leftKey.localeCompare(rightKey);
}

function compareUpdatedDesc(left, right) {
	return String(right.updatedAt || right.createdAt || "").localeCompare(String(left.updatedAt || left.createdAt || ""));
}

function groupBy(values, keyFor) {
	const groups = new Map();
	for (const value of values) {
		const key = keyFor(value);
		if (!groups.has(key)) groups.set(key, []);
		groups.get(key).push(value);
	}
	return groups;
}

function storageName(value) {
	const cleaned = String(value)
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9._-]+/g, "-")
		.replace(/^-+|-+$/g, "");
	return cleaned.slice(0, 80) || "record";
}

function hasParentTraversal(raw) {
	return raw
		.split(/[\\/]+/)
		.some((part) => part === "..");
}
