// Journal + session/inbox reconciliation glue ported verbatim from the TEND
// extension wiring (agent/extensions/tend.ts, milestone M3). This is the
// singleton-free spine that (a) appends typed journal records fail-soft, (b)
// mints run correlation ids, (c) writes session records and reconciles the
// inbox event a session was routed from, and (d) runs the circuit breaker over
// tick/dispatch outcomes. All of it is pure Node-side domain logic over the
// durable store; no pi/typebox/DOM.
//
// journalBusRecord (the bus:record -> journal bridge) stays in tend.ts: an
// extension test imports it from the extension module, and it merely dispatches
// into journalAppend here, so leaving the thin wrapper at the wiring layer keeps
// that contract intact.

import * as path from "node:path";
import { appendRecord, makeRecord } from "./journal-core.mjs";
import {
	TEND_HOME,
	isOpenInboxEventStatus,
	isRecord,
	nowIso,
	readInboxEvent,
	readScheduler,
	sessionPath,
	writeInboxEvent,
	writeJsonFile,
	writeScheduler,
} from "./tend-store";
import { schedulerTimers } from "./tend-runtime-state";
import type { InboxEventRecord, InboxEventStatus, SessionRecord } from "./tend-types";

// Circuit breaker tuning.
export const CIRCUIT_FAILURE_THRESHOLD = 5;
export const CIRCUIT_COOLDOWN_MS = 15 * 60_000;

// The Journal (reimagine-tend slice 2): every runtime state change appends a
// typed record. Dir derived from the SAME resolved TEND_HOME constant as the
// durable store — NOT process.env at call time — so ~ expansion + env timing match.
export const JOURNAL_DIR = path.join(TEND_HOME, "journal");

// Fail-soft journal append: a journal error (e.g. an unwritable dir) must NEVER
// break the underlying operation. makeRecord throws on a bad kind/actor; the
// catch covers that too. The journal is a delta stream, not the source of truth.
export function journalAppend(input: Parameters<typeof makeRecord>[0]): void {
	try {
		appendRecord(JOURNAL_DIR, makeRecord(input));
	} catch {
		// Losing a delta record is survivable; the atomic JSON store stays authoritative.
	}
}

// A run correlation id, minted once at the O_EXCL route claim and threaded onto
// the event record, the session record, and every downstream journal record.
let runIdCounter = 0;
export function newRunId(): string {
	runIdCounter += 1;
	// pid keeps ids unique across concurrent pi processes (same scheme as journal-core).
	return `run_${Date.now().toString(36)}_${process.pid.toString(36)}_${runIdCounter.toString(36)}`;
}

export function writeSession(record: SessionRecord) {
	const next = { ...record, updatedAt: nowIso() };
	writeJsonFile(sessionPath(record.id), next);
	reconcileInboxEventFromSession(next);
}

// --- Circuit breaker over tick+dispatch outcomes.

// Single funnel for tick/dispatch outcomes. On success: reset the breaker and
// (for the tick path) restore healthy scheduler timing. On failure: increment,
// and trip open at the threshold. This supersedes direct updateSchedulerAfterTick
// calls, which now delegate here for the tick path.
export function recordMonitorOutcome(monitorId: string, ok: boolean, error?: string, now = Date.now()) {
	const current = readScheduler(monitorId);
	if (!current) return;
	const priorCircuit = current.circuit ?? { state: "closed" as const, consecutiveFailures: 0 };
	if (ok) {
		writeScheduler({
			...current,
			status: current.status === "circuit_open" || current.status === "failed" ? "running" : current.status,
			circuit: { state: "closed", consecutiveFailures: 0 },
		});
		// Only journal an actual state transition: a success that resets an open/
		// half-open breaker, not every healthy tick.
		if (priorCircuit.state !== "closed") {
			journalAppend({ kind: "circuit_closed", actor: { type: "system" }, data: { monitorId } });
		}
		return;
	}
	const consecutiveFailures = priorCircuit.consecutiveFailures + 1;
	if (consecutiveFailures >= CIRCUIT_FAILURE_THRESHOLD) {
		const timer = schedulerTimers.get(monitorId);
		if (timer) {
			globalThis.clearTimeout(timer);
			schedulerTimers.delete(monitorId);
		}
		writeScheduler({
			...current,
			status: "circuit_open",
			lock: undefined,
			circuit: {
				state: "open",
				consecutiveFailures,
				trippedAt: new Date(now).toISOString(),
				openUntil: new Date(now + CIRCUIT_COOLDOWN_MS).toISOString(),
				lastReason: error,
			},
		});
		// Trip is a state transition (closed/half_open -> open); journal it once.
		if (priorCircuit.state !== "open") {
			journalAppend({ kind: "circuit_opened", actor: { type: "system" }, data: { monitorId, consecutiveFailures, reason: error } });
		}
		return;
	}
	writeScheduler({
		...current,
		circuit: { ...priorCircuit, state: priorCircuit.state === "half_open" ? "open" : priorCircuit.state, consecutiveFailures, lastReason: error },
	});
}

export function inboxStatusForSession(record: SessionRecord): { status: InboxEventStatus; message?: string } | undefined {
	if (record.status === "closed") return { status: "completed", message: "Context session closed." };
	if (record.status === "archived") return { status: "ignored", message: "Context session archived." };
	if (record.status === "failed") return { status: "failed", message: record.lastError || "Context session failed." };
	return undefined;
}

export function sessionLifecycleRouteResult(event: InboxEventRecord, record: SessionRecord, status: InboxEventStatus): Record<string, unknown> {
	return {
		...(isRecord(event.routeResult) ? event.routeResult : {}),
		sessionLifecycle: {
			sessionId: record.id,
			sessionKey: record.sessionKey,
			sessionStatus: record.status,
			eventStatus: status,
			at: nowIso(),
		},
	};
}

export function reconcileInboxEventFromSession(record: SessionRecord) {
	const ref = record.inboxEvent;
	if (!ref?.inboxId || !ref.eventId) return;
	const event = readInboxEvent(ref.inboxId, ref.eventId);
	if (!event || !isOpenInboxEventStatus(event.status)) return;
	const nextStatus = inboxStatusForSession(record);
	if (!nextStatus) return;
	writeInboxEvent({
		...event,
		status: nextStatus.status,
		error: nextStatus.status === "completed" ? undefined : nextStatus.message,
		routeResult: sessionLifecycleRouteResult(event, record, nextStatus.status),
		updatedAt: nowIso(),
	});
}

export function inboxEventRef(event: InboxEventRecord): SessionRecord["inboxEvent"] {
	return {
		inboxId: event.inboxId,
		eventId: event.id,
		monitorId: event.monitorId,
		type: event.type,
	};
}

export function sameInboxEventRef(left: SessionRecord["inboxEvent"], right: InboxEventRecord): boolean {
	return Boolean(left && left.inboxId === right.inboxId && left.eventId === right.id);
}

export function ignoreSupersededInboxEvent(record: SessionRecord, nextEvent: InboxEventRecord) {
	const previous = record.inboxEvent;
	if (!previous?.inboxId || !previous.eventId || sameInboxEventRef(previous, nextEvent)) return;
	const event = readInboxEvent(previous.inboxId, previous.eventId);
	if (!event || !isOpenInboxEventStatus(event.status)) return;
	writeInboxEvent({
		...event,
		status: "ignored",
		error: `Superseded by inbox event ${nextEvent.inboxId}/${nextEvent.id}.`,
		routeResult: {
			...(isRecord(event.routeResult) ? event.routeResult : {}),
			supersededBy: {
				inboxId: nextEvent.inboxId,
				eventId: nextEvent.id,
				sessionId: record.id,
				at: nowIso(),
			},
		},
		updatedAt: nowIso(),
	});
}

export function attachInboxEventToSession(record: SessionRecord, event: InboxEventRecord | undefined): SessionRecord {
	if (!event) return record;
	ignoreSupersededInboxEvent(record, event);
	return { ...record, inboxEvent: inboxEventRef(event), updatedAt: nowIso() };
}
