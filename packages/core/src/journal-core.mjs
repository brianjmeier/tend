// journal-core.mjs — the durable append-only Journal spine (reimagine-tend
// slice 1; design of record: docs/reimagine-tend.md).
//
// Plain .mjs on purpose (the goal-core.mjs precedent): consumed by the
// bun-bundled Pi extension AND by plain Node >= 22 (tools/tend-runtime.mjs
// style) with zero build step. No imports beyond node builtins.
//
// Contract decisions the code below depends on:
// - Records are single-line JSON written with ONE appendFileSync call per
//   record (O_APPEND). That single-write-per-line discipline is the whole
//   multi-process concurrency mechanism — multiple pi processes and the CLI
//   append to the same journal without locks.
// - Segments are numbered (seg-000001.jsonl…) and NEVER renamed; rotation
//   just starts the next number once the current file passes the size cap.
//   Cursors are {segment, offset} byte positions, so they stay valid forever.
//   The cap is soft: a writer that raced rotation may land one more record in
//   the previous segment, which readers handle by walking segments in order.
// - The journal is a DELTA STREAM, not state: the atomic JSON records under
//   ~/.pi/tend remain the source of truth for current state (snapshot
//   supremacy), so old segments are droppable once consumers have moved on.
// - Reader tolerance: a final line without a newline in the NEWEST segment is
//   an in-flight write — left unconsumed (the cursor stops before it). The
//   same shape in an older segment is crash garbage — skipped for good. Any
//   complete line that fails to parse is skipped, never fatal.

import { appendFileSync, closeSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import * as path from "node:path";

export const JOURNAL_SCHEMA_VERSION = 1;

const ACTOR_TYPES = new Set(["agent", "user", "system"]);

// The v1 taxonomy: every kind carries its class AT THE SCHEMA. "heartbeat"
// records (ticks, pulses, narration) are collapsed by default wherever they
// render; "event" records are the causal chain. Classifying at write time is
// what keeps the feed usable after replay and over remote cursor-polls.
export const RECORD_KINDS = Object.freeze({
	// --- event class: the causal chain -------------------------------------
	event_created: "event",
	event_claimed: "event", // mints a runId at the O_EXCL claim point
	event_routed: "event",
	event_completed: "event",
	event_failed: "event",
	event_dead_lettered: "event",
	event_requeued: "event",
	session_created: "event",
	session_moved: "event",
	session_closed: "event",
	session_archived: "event",
	session_resumed: "event", // a dead background session relaunched via pi --session

	draw: "event", // agent-authored UI reached the screen
	ask_posted: "event",
	ask_answered: "event",
	feedback_posted: "event",
	review_decided: "event",
	doc_published: "event",
	monitor_started: "event",
	monitor_stopped: "event",
	circuit_opened: "event",
	circuit_closed: "event",
	// --- heartbeat class: ambient liveness ---------------------------------
	monitor_tick: "heartbeat",
	session_activity: "heartbeat",
	narration: "heartbeat",
	scheduler_state: "heartbeat",
});

const SEGMENT_PATTERN = /^seg-(\d{6})\.jsonl$/;
const DEFAULT_MAX_SEGMENT_BYTES = 1_000_000;
const DEFAULT_READ_LIMIT = 200;
const DEFAULT_READ_MAX_BYTES = 5_000_000;
const NEWLINE = 0x0a;

let idCounter = 0;

/**
 * PI_TEND_HOME (or <home>/.pi/tend) + /journal. Takes env explicitly so tests
 * never mutate globals; blank PI_TEND_HOME falls through, mirroring
 * tend-store.ts semantics (live HOME env preferred over homedir()).
 */
export function defaultJournalDir(env = process.env) {
	const tendHome = env.PI_TEND_HOME?.trim();
	if (tendHome) return path.join(tendHome, "journal");
	const home = env.HOME?.trim() || homedir();
	return path.join(home, ".pi", "tend", "journal");
}

/**
 * Build a schema-valid record. Field order is part of the serialization
 * contract (golden vectors pin it): v, id, ts, class, kind, actor,
 * [contextId], [sessionId], [runId], [eventId], data.
 * Throws TypeError on programmer error (unknown kind, bad actor/data) —
 * invalid records must not exist, not fail later.
 */
export function makeRecord(input) {
	const { kind, actor, contextId, sessionId, runId, eventId, data, id, now } = input ?? {};
	const cls = typeof kind === "string" ? RECORD_KINDS[kind] : undefined;
	if (!cls) throw new TypeError(`unknown journal record kind "${kind}"`);
	if (!isPlainObject(actor) || !ACTOR_TYPES.has(actor.type)) {
		throw new TypeError(`invalid actor: expected {type: agent|user|system, id?}, got ${JSON.stringify(actor)}`);
	}
	if (data !== undefined && !isPlainObject(data)) {
		throw new TypeError("invalid data: expected a plain object");
	}

	const normalizedActor = { type: actor.type };
	if (actor.id !== undefined && actor.id !== null) normalizedActor.id = String(actor.id);

	const record = {
		v: JOURNAL_SCHEMA_VERSION,
		id: id !== undefined && id !== null ? String(id) : newRecordId(),
		ts: new Date(now ?? Date.now()).toISOString(),
		class: cls,
		kind,
		actor: normalizedActor,
	};
	if (contextId !== undefined && contextId !== null) record.contextId = String(contextId);
	if (sessionId !== undefined && sessionId !== null) record.sessionId = String(sessionId);
	if (runId !== undefined && runId !== null) record.runId = String(runId);
	if (eventId !== undefined && eventId !== null) record.eventId = String(eventId);
	record.data = data ?? {};
	return record;
}

/**
 * Structural validation for records read from disk (untrusted by definition —
 * anything can append). Never throws; collects every reason.
 */
export function validateRecord(value) {
	const errors = [];
	if (!isPlainObject(value)) {
		return { ok: false, errors: ["record must be a plain object"] };
	}
	if (value.v !== JOURNAL_SCHEMA_VERSION) errors.push(`v must be ${JOURNAL_SCHEMA_VERSION}`);
	if (typeof value.id !== "string" || value.id.length === 0) errors.push("id must be a non-empty string");
	if (typeof value.ts !== "string" || Number.isNaN(Date.parse(value.ts))) errors.push("ts must be an ISO date string");
	const cls = typeof value.kind === "string" ? RECORD_KINDS[value.kind] : undefined;
	if (!cls) errors.push(`unknown kind "${value.kind}"`);
	else if (value.class !== cls) errors.push(`class "${value.class}" does not match kind "${value.kind}" (${cls})`);
	if (!isPlainObject(value.actor) || !ACTOR_TYPES.has(value.actor.type)) {
		errors.push("actor must be {type: agent|user|system, id?}");
	} else if (value.actor.id !== undefined && typeof value.actor.id !== "string") {
		errors.push("actor.id must be a string when present");
	}
	for (const field of ["contextId", "sessionId", "runId", "eventId"]) {
		if (value[field] !== undefined && typeof value[field] !== "string") {
			errors.push(`${field} must be a string when present`);
		}
	}
	if (!isPlainObject(value.data)) errors.push("data must be a plain object");
	return errors.length === 0 ? { ok: true } : { ok: false, errors };
}

/**
 * Append one record as one line via one O_APPEND write. Creates the journal
 * dir on demand; rotates to the next numbered segment once the current one
 * passes maxSegmentBytes. Refuses invalid records so garbage can never enter
 * the journal through this API.
 */
export function appendRecord(dir, record, options = {}) {
	const check = validateRecord(record);
	if (!check.ok) throw new TypeError(`invalid journal record: ${check.errors.join("; ")}`);
	const maxSegmentBytes = options.maxSegmentBytes ?? DEFAULT_MAX_SEGMENT_BYTES;

	mkdirSync(dir, { recursive: true });
	const segments = listSegments(dir);
	let segment = segments.length > 0 ? segments[segments.length - 1] : 1;
	if (segments.length > 0 && segmentSize(dir, segment) >= maxSegmentBytes) segment += 1;

	appendFileSync(segmentPath(dir, segment), `${JSON.stringify(record)}\n`);
	return { segment };
}

/**
 * Read complete records from a cursor, in append order, across segments.
 * Returns { records, cursor, hasMore }: `cursor` resumes exactly after the
 * last consumed line, `hasMore` means a complete unconsumed line exists right
 * now. An in-flight torn tail on the newest segment is never consumed.
 */
export function readRecords(dir, options = {}) {
	const limit = options.limit ?? DEFAULT_READ_LIMIT;
	const maxBytes = options.maxBytes ?? DEFAULT_READ_MAX_BYTES;
	const segments = listSegments(dir);
	const start = normalizeCursor(options.cursor, segments);

	const records = [];
	let cursor = { segment: start.segment, offset: start.offset };
	let hasMore = false;
	let budget = maxBytes;

	outer: for (let i = 0; i < segments.length; i++) {
		const segment = segments[i];
		if (segment < start.segment) continue;
		const isNewest = i === segments.length - 1;
		const buf = readFileSync(segmentPath(dir, segment));
		let pos = segment === start.segment ? Math.min(start.offset, buf.length) : 0;
		cursor = { segment, offset: pos };

		while (true) {
			const nl = buf.indexOf(NEWLINE, pos);
			if (nl === -1) {
				if (pos < buf.length && !isNewest) {
					// Crash garbage at the tail of a sealed segment: skip for good.
					pos = buf.length;
					cursor = { segment, offset: pos };
				}
				break; // newest-segment torn tail stays in flight, cursor untouched
			}
			if (records.length >= limit || budget <= 0) {
				hasMore = true;
				break outer;
			}
			const line = buf.toString("utf8", pos, nl);
			budget -= nl + 1 - pos;
			pos = nl + 1;
			cursor = { segment, offset: pos };
			if (line.trim().length > 0) {
				const parsed = tryParseLine(line);
				if (parsed !== undefined) records.push(parsed);
			}
		}
	}

	return { records, cursor, hasMore };
}

/**
 * Read the newest complete records as one bounded bootstrap snapshot.
 *
 * Unlike `readRecords`, this walks backwards and returns the selected records
 * in append order. The cursor is the authoritative journal head, so callers
 * can render retained recent history and then resume forward without replaying
 * it. `truncated` is disclosure, not pagination: callers must not chase older
 * pages during startup.
 */
export function readRecentRecords(dir, options = {}) {
	const limit = positiveInteger(options.limit, DEFAULT_READ_LIMIT);
	const maxBytes = positiveInteger(options.maxBytes, DEFAULT_READ_MAX_BYTES);
	// Capture the last COMPLETE byte before reading backwards. Appends racing the
	// snapshot land after this cursor and are recovered by the normal forward
	// fetch, including completion of an in-flight torn record.
	const cursor = latestCompleteCursor(dir);
	const segments = listSegments(dir).filter((segment) => segment <= cursor.segment);
	const records = [];
	let budget = maxBytes;
	let truncated = false;

	outer: for (let index = segments.length - 1; index >= 0; index -= 1) {
		const segment = segments[index];
		const file = segmentPath(dir, segment);
		const size = segmentSize(dir, segment);
		const globalEnd = segment === cursor.segment ? Math.min(cursor.offset, size) : size;
		const bytesToRead = Math.min(globalEnd, budget);
		const startOffset = globalEnd - bytesToRead;
		const buf = readRange(file, startOffset, bytesToRead);
		budget -= bytesToRead;
		let end = buf.length;
		// A non-newline tail is either the newest in-flight write or sealed crash
		// garbage. Neither is a complete record in the bootstrap snapshot.
		if (end > 0 && buf[end - 1] !== NEWLINE) {
			const lastNewline = buf.lastIndexOf(NEWLINE);
			end = lastNewline === -1 ? 0 : lastNewline + 1;
		}
		let pos = end;
		const floor = startOffset > 0 && buf[0] === NEWLINE ? 1 : 0;
		while (pos > floor) {
			if (records.length >= limit) {
				truncated = true;
				break outer;
			}
			const lineEnd = pos - 1; // pos is immediately after a newline.
			const previousNewline = buf.lastIndexOf(NEWLINE, lineEnd - 1);
			const lineStart = previousNewline + 1;
			// A byte-limited range may start halfway through a record. Never parse
			// that fragment as if it were a complete line.
			if (lineStart === 0 && startOffset > 0) {
				truncated = true;
				break outer;
			}
			const line = buf.toString("utf8", lineStart, lineEnd);
			if (line.trim().length > 0) {
				const parsed = tryParseLine(line);
				if (parsed !== undefined) records.push(parsed);
			}
			pos = lineStart;
		}
		if (startOffset > 0 || budget <= 0) {
			truncated = true;
			break;
		}
	}

	return {
		bootstrapVersion: 1,
		records: records.reverse(),
		cursor,
		hasMore: false,
		truncated,
	};
}

/** The position at the current end of the journal (start of an empty one). */
export function latestCursor(dir) {
	const segments = listSegments(dir);
	if (segments.length === 0) return { segment: 1, offset: 0 };
	const segment = segments[segments.length - 1];
	return { segment, offset: segmentSize(dir, segment) };
}

// --- internals -------------------------------------------------------------

function isPlainObject(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function newRecordId() {
	idCounter += 1;
	return `j_${Date.now().toString(36)}_${process.pid.toString(36)}_${idCounter.toString(36)}`;
}

function segmentPath(dir, segment) {
	return path.join(dir, `seg-${String(segment).padStart(6, "0")}.jsonl`);
}

function segmentSize(dir, segment) {
	try {
		return statSync(segmentPath(dir, segment)).size;
	} catch {
		return 0;
	}
}

function listSegments(dir) {
	let names;
	try {
		names = readdirSync(dir);
	} catch {
		return [];
	}
	const numbers = [];
	for (const name of names) {
		const match = SEGMENT_PATTERN.exec(name);
		if (match) numbers.push(Number.parseInt(match[1], 10));
	}
	return numbers.sort((a, b) => a - b);
}

function normalizeCursor(cursor, segments) {
	const first = segments.length > 0 ? segments[0] : 1;
	if (!isPlainObject(cursor)) return { segment: first, offset: 0 };
	let segment = Number.isInteger(cursor.segment) ? cursor.segment : first;
	let offset = Number.isInteger(cursor.offset) && cursor.offset >= 0 ? cursor.offset : 0;
	if (segment < first) {
		// The cursor points into dropped segments: resume from what remains.
		segment = first;
		offset = 0;
	}
	return { segment, offset };
}

function tryParseLine(line) {
	try {
		const parsed = JSON.parse(line);
		return isPlainObject(parsed) ? parsed : undefined;
	} catch {
		return undefined;
	}
}

function latestCompleteCursor(dir) {
	const segments = listSegments(dir);
	if (segments.length === 0) return { segment: 1, offset: 0 };
	const segment = segments[segments.length - 1];
	const buf = readFileSync(segmentPath(dir, segment));
	if (buf.length === 0) return { segment, offset: 0 };
	if (buf[buf.length - 1] === NEWLINE) return { segment, offset: buf.length };
	const newline = buf.lastIndexOf(NEWLINE);
	return { segment, offset: newline === -1 ? 0 : newline + 1 };
}

function readRange(file, start, length) {
	if (length <= 0) return Buffer.alloc(0);
	const fd = openSync(file, "r");
	try {
		const buffer = Buffer.alloc(length);
		const bytesRead = readSync(fd, buffer, 0, length, start);
		return bytesRead === length ? buffer : buffer.subarray(0, bytesRead);
	} finally {
		closeSync(fd);
	}
}

function positiveInteger(value, fallback) {
	return Number.isInteger(value) && value > 0 ? value : fallback;
}
