import { contextScreen } from "../../../packages/core/src/context-screen.js";
import { classifyAttention } from "../../../packages/core/src/rail-groups.js";

/**
 * @param {{ board?: unknown, contextId?: string, records?: unknown[], now?: number }} [args]
 * @returns {import("../data/boardSeed").ContextOverviewView | null}
 */
export function buildContextOverview({ board, contextId, records = [], now = Date.now() } = {}) {
	const context = findContext(board, contextId);
	if (!context) return null;

	const attention = classifyAttention({ board, records, now });
	const screen = contextScreen({ context, attention, now });
	const monitors = mapMonitors(context.monitors);
	const sections = mapSections(context.boardSections);
	const overview = {
		id: screen.id,
		name: screen.name,
		sessionCount: screen.sessionCount,
		chips: screen.chips,
		slabs: screen.slabs,
		groups: screen.groups,
		monitors,
		sections,
		newSession: mapNewSession(context.newSession),
	};

	if (!overview.sessionCount && !overview.slabs.length && !overview.groups.length && !monitors.length && !sections.length) {
		overview.emptyText = "No sessions, monitors, or board sections yet.";
	}

	return overview;
}

/**
 * @param {string} contextId
 * @param {string} sessionId
 * @returns {{ level: "session", contextId: string, sessionId: string }}
 */
export function sessionTarget(contextId, sessionId) {
	return {
		level: "session",
		contextId: String(contextId ?? ""),
		sessionId: String(sessionId ?? ""),
	};
}

function findContext(board, contextId) {
	const contexts = Array.isArray(board?.contexts) ? board.contexts : [];
	return contexts.find((context) => String(context?.id ?? "") === String(contextId ?? ""));
}

function mapMonitors(monitors) {
	return (Array.isArray(monitors) ? monitors : []).map((monitor, index) => {
		const status = monitorStatus(monitor);
		const running = status === "running";
		return {
			id: String(monitor?.id ?? `monitor-${index + 1}`),
			title: String(monitor?.name || monitor?.id || `Monitor ${index + 1}`),
			status,
			running,
			meta: monitorMeta(monitor, status),
			actions: monitorActions(monitor, running),
			watchedPrs: Array.isArray(monitor?.watchedPrs) ? monitor.watchedPrs : [],
		};
	});
}

function mapSections(sections) {
	return (Array.isArray(sections) ? sections : []).map((section, index) => {
		const title = String(section?.config?.title || section?.title || section?.config?.id || section?.id || `Section ${index + 1}`);
		return {
			id: String(section?.config?.id || section?.id || slug(title) || `section-${index + 1}`),
			title,
			count: sectionCount(section),
		};
	});
}

function mapNewSession(newSession) {
	if (!newSession || typeof newSession !== "object") return null;
	const input = String(newSession.input || "branch").trim() === "pr" ? "pr" : "branch";
	const defaultBranch =
		typeof newSession.defaultBranch === "string" && newSession.defaultBranch.trim()
			? newSession.defaultBranch.trim()
			: "main";
	return {
		input,
		label: String(newSession.label || "New session"),
		defaultValue: input === "branch" ? defaultBranch : "",
		placeholder: input === "pr" ? "PR head ref" : "Branch",
	};
}

function monitorActions(monitor, running) {
	const actions = [running ? "Pause" : "Start", "Run now"];
	if (monitor?.pollTool === "github-prs" || Array.isArray(monitor?.watchedPrs)) actions.push("Watch PRs");
	return actions;
}

function monitorMeta(monitor, status) {
	const events = monitor?.events && typeof monitor.events === "object" ? monitor.events : {};
	const open = numberValue(events.open);
	const deadLetters = numberValue(events.deadLetters) + numberValue(monitor?.scheduler?.deadLetters);
	const watchedPrs = Array.isArray(monitor?.watchedPrs) ? monitor.watchedPrs.length : 0;
	const parts = [];
	if (open > 0) parts.push(`${open} open ${open === 1 ? "event" : "events"}`);
	if (deadLetters > 0) parts.push(`${deadLetters} dead-${deadLetters === 1 ? "letter" : "letters"}`);
	if (watchedPrs > 0) parts.push(`watching ${watchedPrs} ${watchedPrs === 1 ? "PR" : "PRs"}`);
	return parts.length > 0 ? parts.join(" - ") : status;
}

function monitorStatus(monitor) {
	const scheduler = monitor?.scheduler;
	if (typeof scheduler === "string") return scheduler;
	if (scheduler && typeof scheduler === "object" && typeof scheduler.status === "string") return scheduler.status;
	if (typeof monitor?.status === "string") return monitor.status;
	return "stopped";
}

function sectionCount(section) {
	if (Array.isArray(section?.events)) return section.events.length;
	if (Array.isArray(section?.rows)) return section.rows.length;
	if (Array.isArray(section?.items)) return section.items.length;
	return 0;
}

function numberValue(value) {
	const number = Number(value ?? 0);
	return Number.isFinite(number) ? number : 0;
}

function slug(value) {
	return String(value ?? "")
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "");
}
