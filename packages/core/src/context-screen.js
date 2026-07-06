// app/context-screen.js
// Fractal slice 4 — the DOM-free model behind the Context screen. Where the Board
// screen (board-screen.js) folds ONE context into a compact card, this expands ONE
// context into its full screen: the cause slabs carry their MEMBER rows (so Retry
// all / Dismiss all + per-member actions have something to act on), the remaining
// sessions group under hairline state headers in a fixed order, and the monitors
// mirror truthfully into machinery cards. Pure and node-testable: same classifier
// output + context snapshot in, the exact shapes the renderer paints out, inputs
// never mutated.

import { groupWaitingByCause } from "./rail-groups.js";

// Coarse human age — the SAME scale the board + rail use (minutes under an hour,
// hours under a day, days beyond). Copied (rail-groups keeps it private) so a
// state-group row's age reads identically to the board row it mirrors.
function humanAge(iso, now) {
	const at = Date.parse(String(iso ?? ""));
	if (!Number.isFinite(at)) return "";
	const mins = Math.max(0, Math.floor((now - at) / 60_000));
	if (mins < 60) return `${mins}m`;
	const hours = Math.floor(mins / 60);
	if (hours < 24) return `${hours}h`;
	return `${Math.floor(hours / 24)}d`;
}

// The fixed state-group order, top to bottom. Empty groups are omitted from the
// output entirely — a calm context carries no empty headers.
const GROUP_ORDER = ["working", "waiting", "idle", "done"];

// The full Context screen model. slabs = the board's causeRows PLUS each fold's
// member rows ({id, title, age}) in session order; groups = the non-folded
// sessions bucketed by state in GROUP_ORDER (empty omitted); machinery = the
// monitor mirror. chips + sessionCount mirror the board card so the descent reads
// continuous.
export function contextScreen({ context, attention, now = Date.now() } = {}) {
	const id = String(context?.id ?? "");
	const name = String(context?.name ?? context?.id ?? "");
	const sessions = Array.isArray(context?.sessions) ? context.sessions : [];

	// This context's slice of the classifier's waiting list, split into the failures
	// we fold into cause slabs (they carry a sessionId + a real failure cause) and the
	// unanswered asks that mark a session "waiting".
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
	// Finished-but-unseen sessions (the classifier's unseen done items): they group
	// under "done" until the session is focused again.
	const doneUnseenIds = new Set(
		(Array.isArray(attention?.done) ? attention.done : [])
			.filter((item) => item?.unseen && item?.sessionId && String(item?.contextId ?? "") === id)
			.map((item) => String(item.sessionId)),
	);

	// Session lookup so a fold member can carry the human title in the session's own
	// order (the classifier's waiting list order is grouping order, not board order).
	const sessionById = new Map(sessions.map((session) => [String(session?.id ?? ""), session]));
	const sessionOrder = new Map(sessions.map((session, index) => [String(session?.id ?? ""), index]));

	// Slabs: the failures folded biggest-first (same as the board's cause rows), each
	// slab carrying its member rows sorted back into session order. A member's title
	// prefers the session's human title; its age comes off the classifier item so it
	// reads identically to the row it folds.
	const slabs = groupWaitingByCause(foldable).map((group) => {
		const members = group.items
			.map((item) => {
				const sid = String(item.sessionId);
				const session = sessionById.get(sid);
				return {
					id: sid,
					title: String(session?.title || session?.name || item.label || sid),
					age: String(item.age ?? ""),
				};
			})
			.sort((a, b) => (sessionOrder.get(a.id) ?? 0) - (sessionOrder.get(b.id) ?? 0));
		return {
			cause: group.cause,
			label: group.label,
			count: group.count,
			sessionIds: group.items.map((item) => String(item.sessionId)),
			reason: reasonOf(group.items),
			age: oldestAge(group.items),
			members,
		};
	});
	const foldedIds = new Set(slabs.flatMap((slab) => slab.sessionIds));

	// State groups: every session NOT folded into a slab, bucketed by state and kept
	// in the fixed GROUP_ORDER, empty buckets omitted. Rows share the board row shape
	// so the renderer reuses one row builder.
	const buckets = new Map(GROUP_ORDER.map((key) => [key, []]));
	for (const session of sessions) {
		if (foldedIds.has(String(session?.id ?? ""))) continue;
		const row = sessionRow(session, { askSessions, workingIds, doneUnseenIds, now });
		const bucket = buckets.get(row.state) ?? buckets.get("idle");
		bucket.push(row);
	}
	const groups = GROUP_ORDER.filter((key) => buckets.get(key).length > 0).map((key) => ({
		key,
		label: key.charAt(0).toUpperCase() + key.slice(1),
		rows: buckets.get(key),
	}));

	const monitors = Array.isArray(context?.monitors) ? context.monitors : [];
	const chips = {
		failed: sessions.filter((session) => session?.status === "failed").length,
		waiting: sessions.filter((session) => askSessions.has(String(session?.id ?? ""))).length,
		working: sessions.filter((session) => workingIds.has(String(session?.id ?? ""))).length,
		paused: monitors.some((monitor) => !monitorRunning(monitor)),
	};

	const machinery = monitors.map((monitor) => ({
		name: String(monitor?.name ?? monitor?.id ?? ""),
		status: monitorStatus(monitor),
		note: String(monitor?.note ?? ""),
		running: monitorRunning(monitor),
	}));

	return { id, name, sessionCount: sessions.length, chips, slabs, groups, machinery };
}

// One state row. State precedence mirrors the board: failed → done (closed/archived)
// → waiting (an unanswered ask points here) → working (mid-turn per the classifier)
// → done (finished-but-unseen per the classifier) → idle. A "failed" session that
// survived the fold (a failure with no cause) lands in… no group here — the fold
// owns all failures, so failed only appears defensively. We map it to "idle" so it
// still surfaces rather than vanish. Age reuses the coarse scale off the freshest stamp.
function sessionRow(session, { askSessions, workingIds, doneUnseenIds, now = Date.now() }) {
	const id = String(session?.id ?? "");
	const status = session?.status;
	let state;
	if (status === "closed" || status === "archived") state = "done";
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

// The age string of the OLDEST member — the earliest `at` timestamp. A member with
// no parseable `at` counts as newest (never wins "oldest"), so a missing stamp never
// masquerades as ancient. Reuses the classifier's own per-member age string.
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
