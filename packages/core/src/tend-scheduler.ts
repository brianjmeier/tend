// Pure scheduler-record helpers extracted from contexts.ts (milestone N6).
//
// This module owns the singleton-free scheduler logic: summarizing a stored
// SchedulerRecord, the upsert/plan recipe-scheduler reconcilers, and the
// next-tick timing math. The timer-lifecycle glue (scheduleNext,
// scheduleResumeFromCircuit, startScheduler, stopScheduler,
// recoverSchedulersOnStart) stays in contexts.ts because it is entangled with the
// currentPi singleton and tickMonitor/dispatch plumbing. The schedulerTimers
// registry it drives now lives in the shared tend-runtime-state module
// (milestone P3) so it can be owned independently of contexts.ts.
//
// contexts.ts-local helpers (monitorInboxId, evaluateMonitorWorkingHours,
// optionalString, optionalNumber, stablePlanValue) are injected via SchedulerDeps
// to avoid a circular import back into contexts.ts.

import { countDeadLetterEvents, nowIso, readScheduler, readStoredRecord, writeScheduler } from "./tend-store";
import type { MonitorRecord, SchedulerRecord, WorkingHoursGate } from "./tend-types";

export interface SchedulerDeps {
	monitorInboxId(monitor: MonitorRecord): string;
	evaluateMonitorWorkingHours(monitor: MonitorRecord, now?: Date): WorkingHoursGate;
	optionalString(value: unknown, field: string): string | undefined;
	optionalNumber(value: unknown, field: string): number | undefined;
	stablePlanValue(value: unknown): string;
}

export function nextSchedulerTickAt(deps: SchedulerDeps, monitorId: string, delayMs: number): string {
	const candidate = new Date(Date.now() + Math.max(delayMs, 1_000));
	const monitor = readStoredRecord<MonitorRecord>("monitor", monitorId);
	if (!monitor) return candidate.toISOString();
	const gate = deps.evaluateMonitorWorkingHours(monitor, candidate);
	return gate.allowed ? candidate.toISOString() : (gate.nextActiveAt ?? candidate.toISOString());
}

export function schedulerSummary(deps: SchedulerDeps, record: SchedulerRecord) {
	const monitor = readStoredRecord<MonitorRecord>("monitor", record.monitorId);
	const inboxId = monitor ? deps.monitorInboxId(monitor) : undefined;
	return {
		monitorId: record.monitorId,
		status: record.status,
		intervalMs: record.intervalMs,
		lastTickAt: record.lastTickAt,
		nextTickAt: record.nextTickAt,
		consecutiveFailures: record.consecutiveFailures,
		backoffMs: record.backoffMs,
		lastError: record.lastError,
		lastSkipAt: record.lastSkipAt,
		lastSkipReason: record.lastSkipReason,
		locked: record.lock ? Date.parse(record.lock.expiresAt) > Date.now() : false,
		circuit: record.circuit ?? { state: "closed", consecutiveFailures: 0 },
		deadLetters: inboxId ? countDeadLetterEvents(inboxId) : 0,
		updatedAt: record.updatedAt,
	};
}

export function upsertRecipeScheduler(deps: SchedulerDeps, source: Partial<SchedulerRecord> & Record<string, unknown>) {
	const monitorId = deps.optionalString(source.monitorId, "scheduler.monitorId")?.trim();
	if (!monitorId) throw new Error("scheduler.monitorId is required.");
	const existing = readScheduler(monitorId);
	const status = source.status === "running" || source.status === "stopped" || source.status === "failed" ? source.status : existing?.status ?? "stopped";
	const intervalMs = deps.optionalNumber(source.intervalMs, "scheduler.intervalMs") ?? existing?.intervalMs ?? 5 * 60_000;
	const record: SchedulerRecord = {
		monitorId,
		status,
		intervalMs,
		startedAt: deps.optionalString(source.startedAt, "scheduler.startedAt") ?? existing?.startedAt,
		stoppedAt: deps.optionalString(source.stoppedAt, "scheduler.stoppedAt") ?? existing?.stoppedAt,
		updatedAt: nowIso(),
		lastTickAt: existing?.lastTickAt,
		nextTickAt: deps.optionalString(source.nextTickAt, "scheduler.nextTickAt") ?? existing?.nextTickAt ?? new Date(Date.now() + intervalMs).toISOString(),
		consecutiveFailures: deps.optionalNumber(source.consecutiveFailures, "scheduler.consecutiveFailures") ?? existing?.consecutiveFailures ?? 0,
		backoffMs: deps.optionalNumber(source.backoffMs, "scheduler.backoffMs") ?? existing?.backoffMs ?? 0,
		lastError: existing?.lastError,
		lastSkipAt: existing?.lastSkipAt,
		lastSkipReason: existing?.lastSkipReason,
	};
	writeScheduler(record);
	return schedulerSummary(deps, record);
}

export function plannedRecipeScheduler(deps: SchedulerDeps, source: Partial<SchedulerRecord> & Record<string, unknown>) {
	const monitorId = deps.optionalString(source.monitorId, "scheduler.monitorId")?.trim();
	if (!monitorId) throw new Error("scheduler.monitorId is required.");
	const existing = readScheduler(monitorId);
	const intervalMs = deps.optionalNumber(source.intervalMs, "scheduler.intervalMs") ?? existing?.intervalMs ?? 5 * 60_000;
	const status = source.status === "running" || source.status === "stopped" || source.status === "failed" ? source.status : existing?.status ?? "stopped";
	const planned = {
		monitorId,
		status,
		intervalMs,
		nextTickAt: deps.optionalString(source.nextTickAt, "scheduler.nextTickAt") ?? existing?.nextTickAt,
	};
	const comparableExisting = existing
		? {
				monitorId: existing.monitorId,
				status: existing.status,
				intervalMs: existing.intervalMs,
				nextTickAt: existing.nextTickAt,
			}
		: undefined;
	return {
		action: !existing ? "create" : deps.stablePlanValue(comparableExisting) === deps.stablePlanValue(planned) ? "unchanged" : "update",
		...planned,
	};
}
