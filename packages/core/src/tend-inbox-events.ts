import type { InboxEventAttempt, InboxEventRecord, SchedulerRecord } from "./tend-types";
import { deadLetterPath, listInboxEvents, listSessions, LOCK_TTL_MS, nowIso, writeInboxEvent, writeJsonFile, writeScheduler } from "./tend-store";

// --- Monitor durability: route leases, attempt history, backoff, stuck-route
// recovery, circuit gating, and dead-letter queue. All mutations flow through
// the existing atomic writers (writeInboxEvent -> writeJsonFile -> writeFileAtomic,
// writeScheduler, writeJsonFile), so no new non-atomic writes are introduced.

// Per-event processing lease TTL (mirrors the scheduler lock window).
const LEASE_TTL_MS = LOCK_TTL_MS;
// Bounded attempt-history length to keep event files small on hot-looping routes.
const MAX_ATTEMPT_HISTORY = 20;
// Dispatch retries before an event is dead-lettered.
const MAX_DISPATCH_RETRIES = 5;
// Stuck-route reclaims before an event is dead-lettered. recovered attempts do
// not increment retryCount, so without this cap a routed event whose route never
// creates a session would reclaim-loop forever.
const MAX_ROUTE_RECLAIMS = 3;

// A routed event whose lease is gone completed its handoff. It is only stuck if
// its route never produced a session AND enough time has passed that a still-live
// dispatch would have finished. Two dispatch intervals, floored at the lease TTL,
// covers the worst-case in-flight dispatch.
export const stuckRouteTimeoutMs = (intervalMs: number) => Math.max(2 * intervalMs, LEASE_TTL_MS);

export function leaseIsLive(lease: InboxEventRecord["routeLease"], now = Date.now()): boolean {
	return !!lease && Date.parse(lease.expiresAt) > now;
}

// Returns the event with a fresh lease when it is unleased or its lease expired;
// returns undefined when a live lease is held by a different owner.
export function claimRouteLease(event: InboxEventRecord, owner: string, now = Date.now()): InboxEventRecord | undefined {
	if (leaseIsLive(event.routeLease, now) && event.routeLease?.owner !== owner) return undefined;
	const claimed: InboxEventRecord = {
		...event,
		routeLease: {
			owner,
			claimedAt: new Date(now).toISOString(),
			expiresAt: new Date(now + LEASE_TTL_MS).toISOString(),
		},
		updatedAt: nowIso(),
	};
	writeInboxEvent(claimed);
	return claimed;
}

export function releaseRouteLease(event: InboxEventRecord): InboxEventRecord {
	if (!event.routeLease) return event;
	const { routeLease, ...rest } = event;
	return { ...rest, updatedAt: nowIso() };
}

export function appendAttempt(event: InboxEventRecord, entry: Omit<InboxEventAttempt, "retryCount"> & { retryCount?: number }): InboxEventRecord {
	const retryCount = entry.status === "failed" ? (event.retryCount ?? 0) + 1 : (event.retryCount ?? 0);
	const attempt: InboxEventAttempt = {
		at: entry.at ?? nowIso(),
		owner: entry.owner,
		status: entry.status,
		retryCount,
		error: entry.error,
		reason: entry.reason,
	};
	const history = [...(event.attemptHistory ?? []), attempt].slice(-MAX_ATTEMPT_HISTORY);
	return { ...event, retryCount, attemptHistory: history };
}

// Shared backoff curve, extracted from updateSchedulerAfterTick so dispatch
// retries and tick retries use one schedule.
export function computeDispatchBackoffMs(retryCount: number, intervalMs: number): number {
	const failures = Math.max(retryCount, 1);
	return Math.min(Math.max(intervalMs, 1_000) * 2 ** Math.min(failures - 1, 5), 60 * 60_000);
}

// True when a live (non-terminal) context session references this event. Used to
// avoid reclaiming a routed event whose session genuinely exists.
function sessionExistsForEvent(event: InboxEventRecord): boolean {
	return listSessions(1000).some((session) => {
		const ref = session.inboxEvent;
		if (!ref || ref.inboxId !== event.inboxId || ref.eventId !== event.id) return false;
		return session.status !== "closed" && session.status !== "archived" && session.status !== "failed";
	});
}

// The terminal inbox status for a session that already finished, mirroring
// inboxStatusForSession in tend.ts (closed -> completed, failed -> failed,
// archived -> ignored). Returns undefined for non-terminal sessions.
function terminalStatusForSession(status: string): InboxEventRecord["status"] | undefined {
	if (status === "closed") return "completed";
	if (status === "failed") return "failed";
	if (status === "archived") return "ignored";
	return undefined;
}

// The terminal status of a routed event's session, if one exists and has already
// finished. A crash between writeSession and reconcileInboxEventFromSession (the
// two non-atomic writes in tend.ts) can leave a routed event whose session is
// already terminal; reclaim reconciles it to the session's outcome instead of
// re-pending it (which would duplicate the work the session already did).
function terminalSessionStatusForEvent(event: InboxEventRecord): InboxEventRecord["status"] | undefined {
	for (const session of listSessions(1000)) {
		const ref = session.inboxEvent;
		if (!ref || ref.inboxId !== event.inboxId || ref.eventId !== event.id) continue;
		const terminal = terminalStatusForSession(session.status);
		if (terminal) return terminal;
	}
	return undefined;
}

// The moment a routed event's handoff completed, used to age it before reclaim.
// Prefers routedAt; falls back to the last `routed` attempt, then updatedAt, so
// old records written before routedAt existed still age correctly.
function routedAtMs(event: InboxEventRecord): number {
	if (event.routedAt) return Date.parse(event.routedAt);
	const lastRouted = [...(event.attemptHistory ?? [])].reverse().find((a) => a.status === "routed");
	if (lastRouted) return Date.parse(lastRouted.at);
	return Date.parse(event.updatedAt);
}

// Flips routed-but-orphaned events back to pending so they can re-dispatch, and
// reconciles ones whose session already terminalized. An event needs recovery
// when it is routed, no live session references it, and either (a) its lease
// expired (a dispatcher died mid-flight) so it is reclaimed immediately, or
// (b) it has no lease (the routed handoff completed) but its route never created
// a session and it has aged past the stuck-route timeout. Reclaim loops are
// capped at MAX_ROUTE_RECLAIMS, after which the event is dead-lettered. Returns
// the events that were flipped back to pending.
export function reclaimStuckRoutes(inboxId: string, intervalMs: number, now = Date.now()): InboxEventRecord[] {
	const reclaimed: InboxEventRecord[] = [];
	for (const event of listInboxEvents(inboxId, 1000)) {
		if (event.status !== "routed") continue;
		if (leaseIsLive(event.routeLease, now)) continue;
		if (sessionExistsForEvent(event)) continue;
		// A session that finished already did the work: reconcile to its outcome
		// rather than re-pending and duplicating it.
		const terminalStatus = terminalSessionStatusForEvent(event);
		if (terminalStatus) {
			writeInboxEvent({ ...releaseRouteLease(event), status: terminalStatus, nextRetryAt: undefined, updatedAt: nowIso() });
			continue;
		}
		// Expired lease -> reclaim now (dispatcher died mid-flight). No lease -> only
		// reclaim once the completed handoff has aged past the stuck-route timeout.
		if (!event.routeLease && now - routedAtMs(event) < stuckRouteTimeoutMs(intervalMs)) continue;
		// Cap reclaim loops: recovered attempts never increment retryCount, so a
		// route that never creates a session would otherwise reclaim-loop forever.
		const reclaimCount = (event.attemptHistory ?? []).filter((a) => a.status === "recovered").length;
		if (reclaimCount >= MAX_ROUTE_RECLAIMS) {
			deadLetterEvent(event, "stuck-route-reclaims-exhausted", "reclaim", "stuck-route-reclaims-exhausted");
			continue;
		}
		const recovered = appendAttempt(releaseRouteLease(event), {
			at: nowIso(),
			owner: "reclaim",
			status: "recovered",
			reason: "stuck-route-reclaimed",
		});
		const next: InboxEventRecord = {
			...recovered,
			status: "pending",
			nextRetryAt: undefined,
			updatedAt: nowIso(),
		};
		writeInboxEvent(next);
		reclaimed.push(next);
	}
	return reclaimed;
}

export function deadLetterEvent(event: InboxEventRecord, finalError: string | undefined, owner: string, reason = "max-retries-exhausted"): InboxEventRecord {
	const at = nowIso();
	const retryCount = event.retryCount ?? 0;
	const released = releaseRouteLease(event);
	const archived = appendAttempt(
		{ ...released, status: "dead_lettered", deadLetter: { at, finalError, retryCount } },
		{ at, owner, status: "dead_lettered", reason, error: finalError },
	);
	const live: InboxEventRecord = { ...archived, nextRetryAt: undefined, updatedAt: at };
	// Durable, inspectable archive that survives `inbox_events delete` of the live event.
	writeJsonFile(deadLetterPath(live.inboxId, live.id), live);
	writeInboxEvent(live);
	return live;
}

// On dispatch failure: append a failed attempt, schedule a backoff retry, and
// release the lease. When retries are exhausted, dead-letter instead.
export function markEventForRetry(event: InboxEventRecord, owner: string, error: string, intervalMs: number, now = Date.now()): InboxEventRecord {
	const failed = appendAttempt(releaseRouteLease(event), {
		at: nowIso(),
		owner,
		status: "failed",
		error,
	});
	if ((failed.retryCount ?? 0) >= MAX_DISPATCH_RETRIES) {
		return deadLetterEvent(failed, error, owner);
	}
	const next: InboxEventRecord = {
		...failed,
		status: "failed",
		error,
		nextRetryAt: new Date(now + computeDispatchBackoffMs(failed.retryCount ?? 1, intervalMs)).toISOString(),
		updatedAt: nowIso(),
	};
	writeInboxEvent(next);
	return next;
}

// Decides whether a tick may run given the persisted circuit state, advancing
// open -> half_open once the cooldown elapses (allowing one probe tick).
export function circuitGate(scheduler: SchedulerRecord, now = Date.now()): { allowed: boolean; halfOpen?: boolean; reason?: string; openUntil?: string } {
	const circuit = scheduler.circuit;
	if (!circuit || circuit.state === "closed") return { allowed: true };
	if (circuit.state === "half_open") return { allowed: true, halfOpen: true };
	// state === "open"
	if (circuit.openUntil && Date.parse(circuit.openUntil) > now) {
		return { allowed: false, reason: circuit.lastReason ?? "circuit open", openUntil: circuit.openUntil };
	}
	// Cooldown elapsed: transition to half-open and allow a single probe.
	writeScheduler({ ...scheduler, status: "running", circuit: { ...circuit, state: "half_open" } });
	return { allowed: true, halfOpen: true };
}
