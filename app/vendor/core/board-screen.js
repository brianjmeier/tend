// app/board-screen.js
// Fractal slice 3 — the DOM-free models behind the Board screen. The rail is
// dead; its classifier (classifyAttention + groupWaitingByCause, rail-groups.js)
// now feeds a headline STRIP and per-context cause rollups. These models are pure
// and node-testable: given the same classifier output + board snapshot they emit
// the exact shapes the renderer paints, and never mutate their inputs.

import { groupWaitingByCause } from "./rail-groups.js";

// Coarse human age, the SAME scale the rail used (minutes under an hour, hours
// under a day, days beyond). Copied (not imported — rail-groups keeps it private)
// so a cause row's age reads identically to the row it folds.
function humanAge(iso, now) {
	const at = Date.parse(String(iso ?? ""));
	if (!Number.isFinite(at)) return "";
	const mins = Math.max(0, Math.floor((now - at) / 60_000));
	if (mins < 60) return `${mins}m`;
	const hours = Math.floor(mins / 60);
	if (hours < 24) return `${hours}h`;
	return `${Math.floor(hours / 24)}d`;
}

// The headline strip model: the whole fleet folded into one line. `total` is the
// count of things that need a human (the classifier's waiting list); `causeText`
// is the biggest-fold-first, lowercased, dot-separated breakdown; `clear` is true
// when nothing waits. Also carries fleet vitals: session + monitor counts and
// whether automation is paused (any monitor stopped).
export function boardHeadline({ attention, board } = {}) {
	const waiting = Array.isArray(attention?.waiting) ? attention.waiting : [];
	const contexts = Array.isArray(board?.contexts) ? board.contexts : [];

	const groups = groupWaitingByCause(waiting);
	const total = waiting.length;
	const causeText = groups.map((group) => `${group.count} ${group.label.toLowerCase()}`).join(" · ");

	let sessionCount = 0;
	const monitors = [];
	for (const context of contexts) {
		if (Array.isArray(context?.sessions)) sessionCount += context.sessions.length;
		if (Array.isArray(context?.monitors)) monitors.push(...context.monitors);
	}
	const monitorsAll = monitors.length;
	const monitorsUp = monitors.filter((monitor) => monitorRunning(monitor)).length;

	return {
		clear: total === 0,
		total,
		causeText,
		sessionCount,
		monitorsUp,
		monitorsAll,
		// Automation is paused when the board has monitors and at least one is not running.
		automationPaused: monitorsAll > 0 && monitorsUp < monitorsAll,
	};
}

// One context card model: the context's failures folded into cause rows, the rest
// kept as state rows, the monitors mirrored truthfully into a machinery footer.
export function contextCard({ context, attention, now = Date.now() } = {}) {
	const id = String(context?.id ?? "");
	const name = String(context?.name ?? context?.id ?? "");
	const sessions = Array.isArray(context?.sessions) ? context.sessions : [];

	// This context's slice of the classifier's waiting list, split into the failures
	// we fold into cause rows (they carry a sessionId + a real failure cause) and the
	// unanswered asks that mark a session "waiting" below.
	const waiting = (Array.isArray(attention?.waiting) ? attention.waiting : []).filter(
		(item) => String(item?.contextId ?? "") === id,
	);
	const foldable = waiting.filter((item) => item?.sessionId && item?.cause && item.cause !== "ask");
	const askSessions = new Set(
		waiting.filter((item) => item?.cause === "ask" && item?.sessionId).map((item) => String(item.sessionId)),
	);
	const workingIds = new Set(
		(Array.isArray(attention?.working) ? attention.working : [])
			.filter((item) => String(item?.contextId ?? "") === id)
			.map((item) => String(item?.sessionId ?? item?.id ?? "")),
	);
	// Finished-but-unseen sessions (the classifier's unseen done items): they read
	// "done" on the card until the session is focused again.
	const doneUnseenIds = new Set(
		(Array.isArray(attention?.done) ? attention.done : [])
			.filter((item) => item?.unseen && item?.sessionId && String(item?.contextId ?? "") === id)
			.map((item) => String(item.sessionId)),
	);

	// Cause rows: the failures folded biggest-first. The reason + cause come off the
	// classifier's items (already sanitized); the age is the OLDEST member's.
	const causeRows = groupWaitingByCause(foldable).map((group) => ({
		cause: group.cause,
		label: group.label,
		count: group.count,
		sessionIds: group.items.map((item) => String(item.sessionId)),
		reason: reasonOf(group.items),
		age: oldestAge(group.items),
	}));
	const foldedIds = new Set(causeRows.flatMap((row) => row.sessionIds));

	// State rows: every session NOT folded into a cause row, classified by state.
	// Age them against the classifier's own reference clock so they read consistently
	// with the cause rows they sit beside.
	const rows = sessions
		.filter((session) => !foldedIds.has(String(session?.id ?? "")))
		.map((session) => sessionRow(session, { askSessions, workingIds, doneUnseenIds, now }));

	// Chips count STATES (not folds): failed sessions, ask-waiting sessions, working
	// sessions, and whether any monitor is paused.
	const monitors = Array.isArray(context?.monitors) ? context.monitors : [];
	const chips = {
		failed: sessions.filter((session) => session?.status === "failed").length,
		waiting: sessions.filter((session) => askSessions.has(String(session?.id ?? ""))).length,
		working: sessions.filter((session) => workingIds.has(String(session?.id ?? ""))).length,
		paused: monitors.some((monitor) => !monitorRunning(monitor)),
	};

	const machinery = monitors.map((monitor) => {
		const running = monitorRunning(monitor);
		return {
			name: String(monitor?.name ?? monitor?.id ?? ""),
			status: monitorStatus(monitor),
			note: String(monitor?.note ?? ""),
			running,
		};
	});

	return { id, name, sessionCount: sessions.length, chips, causeRows, rows, machinery };
}

// One state row. State precedence: failed (defensive — real failures fold into
// cause rows, but a failure with no cause survives here) → done (closed/archived)
// → waiting (an unanswered ask points at this session) → working (mid-turn per the
// classifier) → done (finished-but-unseen per the classifier) → idle. The age
// reuses the coarse rail scale off the freshest stamp.
function sessionRow(session, { askSessions, workingIds, doneUnseenIds, now = Date.now() }) {
	const id = String(session?.id ?? "");
	const status = session?.status;
	let state;
	if (status === "failed") state = "failed";
	else if (status === "closed" || status === "archived") state = "done";
	else if (askSessions.has(id)) state = "waiting";
	else if (workingIds.has(id)) state = "working";
	else if (doneUnseenIds?.has(id)) state = "done";
	else state = "idle";
	return {
		id,
		state,
		title: String(session?.title || session?.name || session?.id || ""),
		age: humanAge(session?.lastActivityAt ?? session?.updatedAt ?? session?.closedAt, now),
	};
}

// The group's reason: every folded member shares a cause, so the first non-empty
// sanitized reason represents the whole fold (the classifier already sanitized it).
function reasonOf(items) {
	for (const item of items) {
		if (item?.reason) return String(item.reason);
	}
	return "";
}

// The age string of the OLDEST member — the one with the earliest `at` timestamp.
// A member with no parseable `at` counts as newest (it never wins "oldest"), so a
// missing stamp never masquerades as an ancient failure.
function oldestAge(items) {
	let oldest;
	let oldestMs = Infinity;
	for (const item of items) {
		const ms = Date.parse(String(item?.at ?? ""));
		const at = Number.isFinite(ms) ? ms : Infinity;
		if (at < oldestMs) {
			oldestMs = at;
			oldest = item;
		}
	}
	// The classifier already computed each member's age off the same `now`; reuse it
	// so the fold's age matches the row it would have rendered.
	return oldest?.age ?? "";
}

// A monitor's scheduler status, tolerant of the two shapes the board ships it in:
// a bare string (`scheduler: "running"`) or an object (`scheduler: { status }`),
// with a top-level `status` as the final fallback.
function monitorStatus(monitor) {
	const scheduler = monitor?.scheduler;
	if (typeof scheduler === "string") return scheduler;
	if (scheduler && typeof scheduler === "object" && typeof scheduler.status === "string") return scheduler.status;
	if (typeof monitor?.status === "string") return monitor.status;
	return "stopped";
}

function monitorRunning(monitor) {
	return monitorStatus(monitor) === "running";
}
