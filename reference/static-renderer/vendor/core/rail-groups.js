// app/rail-groups.js
// The attention classifier behind the Rail (reimagine-tend slice 6). Grouping
// over recency: anything blocked on a HUMAN decision pins to "Waiting on you"
// and can never scroll off-screen. Pure and DOM-free.
//
// OPERATOR TASTE LIVES HERE. The v1 rules below are a reasonable default —
// re-tune the predicates without touching the rail rendering:
//   waiting  — failed sessions · blocked sessions (activity="blocked", e.g. a
//              provider failure Pi could not retry through) · dead-lettered
//              events · asks with no answer
//   working  — sessions mid-turn with activity fresher than STALE_TURN_MS
//   incoming — event_created / event_routed records newer than INCOMING_MS
//   done     — closed/archived sessions + event_completed + finished-but-unseen
//              sessions (idle with activity newer than the last focus), newest
//              first, capped

const STALE_TURN_MS = 15 * 60_000;
const INCOMING_MS = 30 * 60_000;
const DEFAULT_DONE_CAP = 8;

export function classifyAttention({ board, records, now = Date.now(), doneCap = DEFAULT_DONE_CAP } = {}) {
	const contexts = Array.isArray(board?.contexts) ? board.contexts : [];
	const feed = Array.isArray(records) ? records.filter((record) => record && typeof record === "object" && typeof record.kind === "string") : [];

	const waiting = [];
	const working = [];
	const incoming = [];
	const done = [];

	// Sessions with an unanswered ask are already "waiting on you" — they must not
	// double-count as finished-but-unseen below. Resolved before the session loop.
	const answeredAskIds = new Set(
		feed.filter((record) => record.kind === "ask_answered").map((record) => String(record.data?.askId ?? "")),
	);
	const openAskSessionIds = new Set(
		feed
			.filter((record) => record.kind === "ask_posted" && !answeredAskIds.has(String(record.data?.askId ?? record.id)))
			.map((record) => String(record.sessionId ?? ""))
			.filter(Boolean),
	);

	for (const context of contexts) {
		for (const session of Array.isArray(context?.sessions) ? context.sessions : []) {
			const item = {
				id: String(session.id ?? ""),
				sessionId: String(session.id ?? ""),
				contextId: String(context.id ?? ""),
				// Prefer the human TITLE ("Resolve PR #2502 conflicts") over the
				// machine name ("busy-pr-2502") — the rail is read, not addressed.
				label: String(session.title || session.name || session.id || ""),
				at: session.lastActivityAt ?? session.updatedAt ?? session.closedAt,
			};
			if (!item.id) continue;
			if (session.status === "failed") {
				const reason = sanitizeReason(session.lastError ?? "session failed");
				waiting.push({ ...item, reason, cause: failureCause(reason), age: humanAge(item.at, now) });
			} else if (session.status === "closed" || session.status === "archived") {
				done.push(item);
			} else if (session.activity === "blocked") {
				const reason = sanitizeReason(session.activityMessage ?? "agent blocked");
				waiting.push({ ...item, reason, cause: "agent-blocked", age: humanAge(item.at, now) });
			} else if (session.activity === "turn" && freshEnough(session.lastActivityAt, now, STALE_TURN_MS)) {
				working.push(item);
			} else if (finishedUnseen(session) && !openAskSessionIds.has(item.id)) {
				// The herdr "done" idea: finished work stays visible until Brian has
				// actually looked at it. Focusing the session (lastFocusedAt) clears it.
				done.push({ ...item, unseen: true });
			}
		}
	}

	// Asks resolve against their own answer records (answeredAskIds above);
	// everything else in the feed classifies record-by-record.
	for (const record of feed) {
		const contextId = String(record.contextId ?? "");
		if (record.kind === "ask_posted") {
			const askId = String(record.data?.askId ?? record.id);
			if (answeredAskIds.has(askId)) continue;
			waiting.push({ id: askId, contextId, sessionId: record.sessionId, label: String(record.data?.title ?? "Agent question"), at: record.ts, reason: sanitizeReason(record.data?.title ?? "Agent question"), cause: "ask", age: humanAge(record.ts, now) });
			continue;
		}
		if (record.kind === "event_dead_lettered") {
			waiting.push({ id: String(record.eventId ?? record.id), contextId, label: "dead-lettered event", at: record.ts, reason: "dead-lettered after retries", cause: "dead-letter", age: humanAge(record.ts, now) });
			continue;
		}
		if ((record.kind === "event_created" || record.kind === "event_routed") && freshEnough(record.ts, now, INCOMING_MS)) {
			incoming.push({ id: String(record.eventId ?? record.id), contextId, label: `${record.kind === "event_created" ? "new" : "routed"} event`, at: record.ts });
			continue;
		}
		if (record.kind === "event_completed") {
			done.push({ id: String(record.eventId ?? record.id), contextId, label: "event completed", at: record.ts });
		}
	}

	done.sort((a, b) => String(b.at ?? "").localeCompare(String(a.at ?? "")));
	return { waiting, working, incoming, done: done.slice(0, doneCap) };
}

function freshEnough(iso, now, windowMs) {
	const at = Date.parse(String(iso ?? ""));
	return Number.isFinite(at) && now - at <= windowMs;
}

// Finished-but-unseen: the agent settled to idle after the session was last
// focused. status "focused" is excluded — Brian is looking at it right now.
function finishedUnseen(session) {
	if (session.activity !== "idle" || session.status === "focused") return false;
	const activityAt = Date.parse(String(session.lastActivityAt ?? ""));
	if (!Number.isFinite(activityAt)) return false;
	const focusedAt = Date.parse(String(session.lastFocusedAt ?? ""));
	return !Number.isFinite(focusedAt) || focusedAt < activityAt;
}

// --- slice 15: triage hygiene ------------------------------------------------

// Strip terminal control garbage (the OSC 777 notify leak from session
// stderr), collapse whitespace, clamp. Reasons render in the rail — they must
// never carry escape bytes to the DOM.
export function sanitizeReason(value) {
	let text = String(value ?? "");
	// OSC: ESC ] ... terminated by BEL or ST — or unterminated (eats to end).
	text = text.replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?/g, "");
	// CSI: ESC [ params/intermediates final.
	text = text.replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]/g, "");
	// Stray ESC sequences and control bytes; tabs/newlines become spaces.
	text = text.replace(/[\t\n\r]+/g, " ").replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "");
	return text.replace(/ {2,}/g, " ").trim().slice(0, 200);
}

// Middle-truncation that keeps the DISTINGUISHING tail: "Resolve PR #2692
// conflicts" must never lose its number to an end-ellipsis.
export function smartTruncate(value, max) {
	const text = String(value ?? "");
	if (text.length <= max) return text;
	const hashAt = text.search(/#\d+(?!.*#\d)/);
	if (hashAt === -1) return `${text.slice(0, Math.max(1, max - 1))}\u2026`;
	const tail = text.slice(hashAt);
	if (tail.length > max - 2) return `\u2026${tail.slice(tail.length - (max - 1))}`;
	const head = text.slice(0, Math.max(0, max - 1 - tail.length));
	return `${head}\u2026${tail}`;
}

// Coarse human age for rail rows: minutes under an hour, hours under a day.
function humanAge(iso, now) {
	const at = Date.parse(String(iso ?? ""));
	if (!Number.isFinite(at)) return "";
	const mins = Math.max(0, Math.floor((now - at) / 60_000));
	if (mins < 60) return `${mins}m`;
	const hours = Math.floor(mins / 60);
	if (hours < 24) return `${hours}h`;
	return `${Math.floor(hours / 24)}d`;
}

// Machine cause for a failed session, derived from its SANITIZED reason.
function failureCause(reason) {
	if (/rpc process is no longer running|process .*(gone|died|no longer)/i.test(reason)) return "process-lost";
	if (/workspace refresh failed|diverging|merge conflict|dirty workspace/i.test(reason)) return "workspace";
	return "other";
}

const CAUSE_LABELS = {
	"process-lost": "Agent process lost",
	workspace: "Workspace trouble",
	"dead-letter": "Dead-lettered events",
	ask: "Questions for you",
	"agent-blocked": "Agents blocked",
	other: "Needs a look",
};

/**
 * Fold the waiting items into cause groups, biggest first — thirteen clones of
 * one failure read as ONE headline with a count, not thirteen boxes of mud.
 */
export function groupWaitingByCause(items) {
	const byCause = new Map();
	for (const item of Array.isArray(items) ? items : []) {
		const cause = item?.cause ?? "other";
		if (!byCause.has(cause)) byCause.set(cause, []);
		byCause.get(cause).push(item);
	}
	return [...byCause.entries()]
		.map(([cause, grouped]) => ({ cause, label: CAUSE_LABELS[cause] ?? CAUSE_LABELS.other, count: grouped.length, items: grouped }))
		.sort((a, b) => b.count - a.count);
}
