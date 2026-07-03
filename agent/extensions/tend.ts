import { spawn, spawnSync } from "node:child_process";
import { existsSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { pathToFileURL } from "node:url";
import { SessionManager, type ExtensionAPI, type ExtensionCommandContext, type ExtensionContext } from "@mariozechner/pi-coding-agent";
import { tokenize } from "./lib/shell-tokenize";
import { Type } from "@sinclair/typebox";
import type {
	MonitorRecord,
	MonitorRuntimeAction,
	MonitorRuntimeParams,
	MonitorWorkingHours,
	InboxEventRecord,
	InboxEventStatus,
	InboxEventsParams,
	InboxRecord,
	SourceRecord,
	ContextKind,
	RecipeDefinition,
	ContextRecord,
	SessionAction,
	SessionParams,
	SessionRecord,
	ContextToolParams,
	SchedulerRecord,
	SessionStartPolicy,
	StoredRecord,
	WorkingHoursGate,
	WorkspaceIsolation,
	WorkspaceRefreshPolicy,
	WorkspaceRefreshStatus,
} from "./tend-types";
import {
	countInboxEvents,
	deadLetterPath,
	deleteRecipeParams,
	inboxEventPath,
	ensureDir,
	findInboxEventByDedupeKey,
	findSessionByKey,
	focusRecord,
	hashText,
	CONTEXT_CODE_DIR,
	TEND_HOME,
	isOpenInboxEventStatus,
	isRecord,
	sessionPath,
	listDeadLetterEvents,
	listInboxEvents,
	listSessions,
	listRecords,
	listSchedulers,
	LOCK_TTL_MS,
	LOGS_DIR,
	newEventId,
	newTickId,
	nowIso,
	persistInboxEvent,
	PR_TOOLS_SCRIPT,
	readInboxEvent,
	readSession,
	readJsonFile,
	readRecipeParams,
	readScheduler,
	readStoredRecord,
	recipeParamsPath,
	recordPath,
	rpcPaths,
	safeStorageName,
	schedulerPath,
	WORKSPACES_DIR,
	writeInboxEvent,
	writeFileAtomic,
	writeFocus,
	writeJsonFile,
	writeRecipeParams,
	writeScheduler,
	writeStoredRecord,
} from "./tend-store";
import {
	boardStatusSections,
	isFailedCheckState,
	labelize,
	pollItemMeta,
	reviewedByMe,
} from "./tend-board-format";
import { headShaFromItem, optionalNumber, optionalString, payloadPreview, stringFromKeys } from "./tend-record-utils";
import { monitorCursorItems, monitorCursorMeta, eventSpecsForPollItem } from "./tend-monitor-poll";
import {
	appendAttempt,
	circuitGate,
	claimRouteLease,
	computeDispatchBackoffMs,
	markEventForRetry,
	reclaimStuckRoutes,
	releaseRouteLease,
} from "./tend-inbox-events";
import {
	nextSchedulerTickAt as nextSchedulerTickAtImpl,
	plannedRecipeScheduler as plannedRecipeSchedulerImpl,
	type SchedulerDeps,
	schedulerSummary as schedulerSummaryImpl,
	upsertRecipeScheduler as upsertRecipeSchedulerImpl,
} from "./tend-scheduler";
import { schedulerTimers } from "./tend-runtime-state";
import { appendRecord, makeRecord } from "../../packages/core/src/journal-core.mjs";
// One validator, both sides: the SAME collect-all-errors descriptor validator the
// webview renders through (app/view-schema.js) rejects a malformed review doc AT
// PUBLISH so the authoring agent self-corrects. view-schema.js is DOM-free and
// dependency-free, so bun bundles it into tend.bundle.mjs cleanly.
import { validateDescriptors } from "../../app/view-schema.js";

// Circuit breaker tuning.
const CIRCUIT_FAILURE_THRESHOLD = 5;
const CIRCUIT_COOLDOWN_MS = 15 * 60_000;
const rpcProcesses = new Map<string, ReturnType<typeof spawn>>();
let currentPi: ExtensionAPI | undefined;
let preContextActiveTools: string[] | undefined;

// The Journal (reimagine-tend slice 2): every runtime state change appends a
// typed record. Dir derived from the SAME resolved TEND_HOME constant as the
// durable store — NOT process.env at call time — so ~ expansion + env timing match.
const JOURNAL_DIR = path.join(TEND_HOME, "journal");

// Fail-soft journal append: a journal error (e.g. an unwritable dir) must NEVER
// break the underlying operation. makeRecord throws on a bad kind/actor; the
// catch covers that too. The journal is a delta stream, not the source of truth.
function journalAppend(input: Parameters<typeof makeRecord>[0]): void {
	try {
		appendRecord(JOURNAL_DIR, makeRecord(input));
	} catch {
		// Losing a delta record is survivable; the atomic JSON store stays authoritative.
	}
}

// A run correlation id, minted once at the O_EXCL route claim and threaded onto
// the event record, the session record, and every downstream journal record.
let runIdCounter = 0;
function newRunId(): string {
	runIdCounter += 1;
	// pid keeps ids unique across concurrent pi processes (same scheme as journal-core).
	return `run_${Date.now().toString(36)}_${process.pid.toString(36)}_${runIdCounter.toString(36)}`;
}

// Bridge the in-memory `bus:record` telemetry stream into the durable journal as
// heartbeat-class records so runtime liveness survives the process. Called at the
// bus:record emit sites; unmapped channels are intentionally NOT journaled.
export function journalBusRecord(payload: Record<string, unknown>): void {
	const channel = typeof payload?.channel === "string" ? payload.channel : undefined;
	if (channel === "contexts.monitor.tick") {
		journalAppend({
			kind: "monitor_tick",
			actor: { type: "system" },
			data: { monitorId: payload.monitorId, inboxId: payload.inboxId, emitted: payload.emitted, duplicates: payload.duplicates },
		});
		return;
	}
	if (channel === "contexts.monitor.tick.failed") {
		journalAppend({
			kind: "monitor_tick",
			actor: { type: "system" },
			data: { monitorId: payload.monitorId, failed: true, error: payload.error },
		});
		return;
	}
	if (channel === "contexts.monitor.scheduler.skipped") {
		journalAppend({
			kind: "scheduler_state",
			actor: { type: "system" },
			data: { monitorId: payload.monitorId, reason: payload.reason, nextActiveAt: payload.nextActiveAt },
		});
		return;
	}
	// Unknown channel: nothing to journal.
}

// contexts.ts-local helpers injected into the extracted scheduler-record helpers
// (tend-scheduler.ts). Defined once; the wrappers below bind it so the rest of
// contexts.ts keeps calling schedulerSummary/upsertRecipeScheduler/etc. unchanged.
const schedulerDeps: SchedulerDeps = {
	monitorInboxId: (monitor) => monitorInboxId(monitor),
	evaluateMonitorWorkingHours: (monitor, now) => evaluateMonitorWorkingHours(monitor, now),
	optionalString: (value, field) => optionalString(value, field),
	optionalNumber: (value, field) => optionalNumber(value, field),
	stablePlanValue: (value) => stablePlanValue(value),
};

function nextSchedulerTickAt(monitorId: string, delayMs: number): string {
	return nextSchedulerTickAtImpl(schedulerDeps, monitorId, delayMs);
}

function schedulerSummary(record: SchedulerRecord) {
	return schedulerSummaryImpl(schedulerDeps, record);
}

function upsertRecipeScheduler(source: Partial<SchedulerRecord> & Record<string, unknown>) {
	return upsertRecipeSchedulerImpl(schedulerDeps, source);
}

function plannedRecipeScheduler(source: Partial<SchedulerRecord> & Record<string, unknown>) {
	return plannedRecipeSchedulerImpl(schedulerDeps, source);
}

function writeSession(record: SessionRecord) {
	const next = { ...record, updatedAt: nowIso() };
	writeJsonFile(sessionPath(record.id), next);
	reconcileInboxEventFromSession(next);
}

// --- Circuit breaker over tick+dispatch outcomes.

// Single funnel for tick/dispatch outcomes. On success: reset the breaker and
// (for the tick path) restore healthy scheduler timing. On failure: increment,
// and trip open at the threshold. This supersedes direct updateSchedulerAfterTick
// calls, which now delegate here for the tick path.
function recordMonitorOutcome(monitorId: string, ok: boolean, error?: string, now = Date.now()) {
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

function inboxStatusForSession(record: SessionRecord): { status: InboxEventStatus; message?: string } | undefined {
	if (record.status === "closed") return { status: "completed", message: "Context session closed." };
	if (record.status === "archived") return { status: "ignored", message: "Context session archived." };
	if (record.status === "failed") return { status: "failed", message: record.lastError || "Context session failed." };
	return undefined;
}

function sessionLifecycleRouteResult(event: InboxEventRecord, record: SessionRecord, status: InboxEventStatus): Record<string, unknown> {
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

function reconcileInboxEventFromSession(record: SessionRecord) {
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

function inboxEventRef(event: InboxEventRecord): SessionRecord["inboxEvent"] {
	return {
		inboxId: event.inboxId,
		eventId: event.id,
		monitorId: event.monitorId,
		type: event.type,
	};
}

function sameInboxEventRef(left: SessionRecord["inboxEvent"], right: InboxEventRecord): boolean {
	return Boolean(left && left.inboxId === right.inboxId && left.eventId === right.id);
}

function ignoreSupersededInboxEvent(record: SessionRecord, nextEvent: InboxEventRecord) {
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

function attachInboxEventToSession(record: SessionRecord, event: InboxEventRecord | undefined): SessionRecord {
	if (!event) return record;
	ignoreSupersededInboxEvent(record, event);
	return { ...record, inboxEvent: inboxEventRef(event), updatedAt: nowIso() };
}

function runPrTools(command: string, cwd: string): Promise<string> {
	return new Promise((resolve, reject) => {
		const child = spawn("bash", [PR_TOOLS_SCRIPT, ...tokenize(command)], {
			cwd,
			shell: false,
			stdio: ["ignore", "pipe", "pipe"],
		});
		let stdout = "";
		let stderr = "";
		child.stdout.on("data", (data: { toString(): string }) => {
			stdout += data.toString();
		});
		child.stderr.on("data", (data: { toString(): string }) => {
			stderr += data.toString();
		});
		child.on("close", (code: number | null) => {
			if (code === 0) resolve(stdout.trim() || stderr.trim());
			else reject(new Error(stderr.trim() || stdout.trim() || `pr-tools exited with ${code}`));
		});
		child.on("error", reject);
	});
}

function runCommand(command: string, args: string[], cwd?: string): Promise<{ stdout: string; stderr: string }> {
	return new Promise((resolve, reject) => {
		const child = spawn(command, args, {
			cwd,
			shell: false,
			stdio: ["ignore", "pipe", "pipe"],
		});
		let stdout = "";
		let stderr = "";
		child.stdout.on("data", (data: { toString(): string }) => {
			stdout += data.toString();
		});
		child.stderr.on("data", (data: { toString(): string }) => {
			stderr += data.toString();
		});
		child.on("close", (code: number | null) => {
			if (code === 0) resolve({ stdout: stdout.trim(), stderr: stderr.trim() });
			else reject(new Error(stderr.trim() || stdout.trim() || `${command} exited with ${code}`));
		});
		child.on("error", reject);
	});
}

async function gitText(args: string[], cwd: string): Promise<string> {
	const result = await runCommand("git", args, cwd);
	return result.stdout.trim();
}

function getPiInvocation(args: string[]): { command: string; args: string[] } {
	// PI_TEND_PI overrides pi resolution (same env the Rust terminal path honors).
	// Needed by any harness whose argv[1] is NOT the pi CLI — e.g. the gemma4 QC
	// loop driver, where re-exec'ing argv[1] would relaunch the driver itself.
	const overridePi = process.env.PI_TEND_PI?.trim();
	if (overridePi) return { command: overridePi, args };
	const currentScript = process.argv[1];
	if (currentScript && existsSync(currentScript)) {
		return { command: process.execPath, args: [currentScript, ...args] };
	}

	const execName = path.basename(process.execPath).toLowerCase();
	const isGenericRuntime = /^(node|bun)(\.exe)?$/.test(execName);
	if (!isGenericRuntime) return { command: process.execPath, args };
	return { command: "pi", args };
}

function shellQuote(value: string): string {
	return `'${String(value).replace(/'/g, "'\\''")}'`;
}

function ensureFifo(fifoPath: string) {
	ensureDir(path.dirname(fifoPath));
	if (existsSync(fifoPath)) {
		const stat = statSync(fifoPath);
		if (stat.isFIFO()) return;
		rmSync(fifoPath, { force: true });
	}
	const result = spawnSync("mkfifo", [fifoPath], { stdio: ["ignore", "pipe", "pipe"] });
	if (result.error) throw result.error;
	if (result.status !== 0) throw new Error(result.stderr?.toString().trim() || `mkfifo exited with ${result.status}`);
}

function sendDetachedRpcCommand(record: SessionRecord, command: Record<string, unknown>, timeout = 3000): boolean {
	const paths = record.rpc ?? rpcPaths(record.id);
	if (!paths.fifoPath || !existsSync(paths.fifoPath)) return false;
	const line = JSON.stringify(command);
	const script = `printf '%s\\n' ${shellQuote(line)} > ${shellQuote(paths.fifoPath)}`;
	const result = spawnSync("/bin/sh", ["-c", script], { timeout, stdio: ["ignore", "pipe", "pipe"] });
	return !result.error && result.status === 0;
}

function assertStringArray(value: unknown, field: string): string[] | undefined {
	if (value == null) return undefined;
	if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
		throw new Error(`${field} must be an array of strings.`);
	}
	return value;
}

function optionalBoolean(value: unknown, field: string): boolean | undefined {
	if (value == null) return undefined;
	if (typeof value !== "boolean") throw new Error(`${field} must be a boolean.`);
	return value;
}

function optionalRecord(value: unknown, field: string): Record<string, unknown> | undefined {
	if (value == null) return undefined;
	if (!isRecord(value)) throw new Error(`${field} must be an object.`);
	return value;
}

function optionalRecordArray(value: unknown, field: string): Record<string, unknown>[] | undefined {
	if (value == null) return undefined;
	if (!Array.isArray(value) || value.some((item) => !isRecord(item))) {
		throw new Error(`${field} must be an array of objects.`);
	}
	return value as Record<string, unknown>[];
}

function parseHourMinute(value: string, field: string): { value: string; hour: number; minute: number; minutes: number } {
	const match = value.trim().match(/^([01]\d|2[0-3]):([0-5]\d)$/);
	if (!match) throw new Error(`${field} must be HH:MM in 24-hour time.`);
	const hour = Number(match[1]);
	const minute = Number(match[2]);
	return { value: `${match[1]}:${match[2]}`, hour, minute, minutes: hour * 60 + minute };
}

function assertTimeZone(value: string, field: string): string {
	const timeZone = value.trim();
	try {
		new Intl.DateTimeFormat("en-US", { timeZone }).format(new Date());
	} catch {
		throw new Error(`${field} must be a valid IANA time zone.`);
	}
	return timeZone;
}

function optionalWorkingHours(value: unknown, field: string): MonitorWorkingHours | undefined {
	const record = optionalRecord(value, field);
	if (!record) return undefined;
	const timeZone = optionalString(record.timeZone ?? record.timezone, `${field}.timeZone`);
	const start = optionalString(record.start, `${field}.start`);
	const end = optionalString(record.end, `${field}.end`);
	if (!timeZone || !start || !end) throw new Error(`${field} requires timeZone, start, and end.`);
	return {
		timeZone: assertTimeZone(timeZone, `${field}.timeZone`),
		start: parseHourMinute(start, `${field}.start`).value,
		end: parseHourMinute(end, `${field}.end`).value,
	};
}

function zonedParts(date: Date, timeZone: string) {
	const parts = new Intl.DateTimeFormat("en-US", {
		timeZone,
		hourCycle: "h23",
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
		hour: "2-digit",
		minute: "2-digit",
		second: "2-digit",
	}).formatToParts(date);
	const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
	return {
		year: get("year"),
		month: get("month"),
		day: get("day"),
		hour: get("hour"),
		minute: get("minute"),
		second: get("second"),
	};
}

function pad2(value: number): string {
	return String(value).padStart(2, "0");
}

function formatZonedParts(parts: ReturnType<typeof zonedParts>): string {
	return `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)} ${pad2(parts.hour)}:${pad2(parts.minute)}:${pad2(parts.second)}`;
}

function addLocalDays(year: number, month: number, day: number, days: number) {
	const date = new Date(Date.UTC(year, month - 1, day + days));
	return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
}

function zonedTimeToUtc(year: number, month: number, day: number, hour: number, minute: number, timeZone: string): Date {
	let utcMs = Date.UTC(year, month - 1, day, hour, minute);
	const desiredAsUtc = Date.UTC(year, month - 1, day, hour, minute);
	for (let attempt = 0; attempt < 4; attempt++) {
		const actual = zonedParts(new Date(utcMs), timeZone);
		const actualAsUtc = Date.UTC(actual.year, actual.month - 1, actual.day, actual.hour, actual.minute);
		const delta = actualAsUtc - desiredAsUtc;
		if (delta === 0) break;
		utcMs -= delta;
	}
	return new Date(utcMs);
}

function nextWorkingHoursStart(workingHours: MonitorWorkingHours, now: Date): Date {
	const start = parseHourMinute(workingHours.start, "workingHours.start");
	const end = parseHourMinute(workingHours.end, "workingHours.end");
	const local = zonedParts(now, workingHours.timeZone);
	const currentMinutes = local.hour * 60 + local.minute;
	const startIsToday =
		start.minutes < end.minutes
			? currentMinutes < start.minutes
			: currentMinutes >= end.minutes && currentMinutes < start.minutes;
	const date = startIsToday ? local : addLocalDays(local.year, local.month, local.day, 1);
	return zonedTimeToUtc(date.year, date.month, date.day, start.hour, start.minute, workingHours.timeZone);
}

function evaluateMonitorWorkingHours(monitor: MonitorRecord, now = new Date()): WorkingHoursGate {
	const workingHours = monitor.workingHours;
	if (!workingHours) return { allowed: true };
	const start = parseHourMinute(workingHours.start, "workingHours.start");
	const end = parseHourMinute(workingHours.end, "workingHours.end");
	if (start.minutes === end.minutes) return { allowed: true };
	const local = zonedParts(now, workingHours.timeZone);
	const currentMinutes = local.hour * 60 + local.minute;
	const allowed =
		start.minutes < end.minutes
			? currentMinutes >= start.minutes && currentMinutes < end.minutes
			: currentMinutes >= start.minutes || currentMinutes < end.minutes;
	if (allowed) return { allowed: true, localTime: formatZonedParts(local) };
	const nextActiveAt = nextWorkingHoursStart(workingHours, now).toISOString();
	return {
		allowed: false,
		localTime: formatZonedParts(local),
		nextActiveAt,
		reason: `outside working hours (${formatZonedParts(local)} ${workingHours.timeZone}; allowed ${workingHours.start}-${workingHours.end})`,
	};
}

function parseGithubRepoFromRemote(remote: string): string | undefined {
	const trimmed = remote.trim().replace(/\.git$/, "");
	const ssh = trimmed.match(/^git@github\.com:([^/]+\/[^/]+)$/);
	if (ssh) return ssh[1];
	const https = trimmed.match(/^https:\/\/github\.com\/([^/]+\/[^/]+)$/);
	if (https) return https[1];
	const gh = trimmed.match(/^gh:([^/]+\/[^/]+)$/);
	return gh?.[1];
}

async function resolveGithubRepo(cwd: string, explicit?: string): Promise<string> {
	if (explicit?.trim()) return explicit.trim();
	const origin = await gitText(["remote", "get-url", "origin"], cwd).catch(() => "");
	const parsed = parseGithubRepoFromRemote(origin);
	if (parsed) return parsed;
	const ghRepo = await runCommand("gh", ["repo", "view", "--json", "nameWithOwner"], cwd)
		.then((result) => {
			const parsed = JSON.parse(result.stdout) as { nameWithOwner?: string };
			return parsed.nameWithOwner?.trim() ?? "";
		})
		.catch(() => "");
	if (ghRepo) return ghRepo;
	throw new Error("Could not resolve GitHub repo. Set poll.repo to owner/name or run from a GitHub-backed git repository.");
}

async function runJsonCommand<T>(command: string, args: string[], cwd?: string): Promise<T> {
	const result = await runCommand(command, args, cwd);
	return JSON.parse(result.stdout) as T;
}

function normalizeAuthorMatches(author: string, viewer: string, login: string | undefined): boolean {
	if (!login) return false;
	if (author === "all") return true;
	if (author === "me") return login === viewer;
	if (author === "others") return login !== viewer;
	return login === author;
}

function asBoolean(value: unknown): boolean {
	return value === true || value === "true" || value === 1;
}

async function runGithubPrPoll(poll: Record<string, unknown>, cwd: string): Promise<{ rawText: string; parsed: unknown }> {
	const repo = await resolveGithubRepo(cwd, optionalString(poll.repo, "poll.repo"));
	const author = optionalString(poll.author, "poll.author") ?? "all";
	const limit = Math.max(1, Math.min(100, Math.floor(optionalNumber(poll.limit, "poll.limit") ?? 50)));
	const includeReviews = asBoolean(poll.includeReviews);
	const includeChecks = asBoolean(poll.includeChecks);
	const includeDetails = asBoolean(poll.includeDetails) || includeReviews || includeChecks;
	const viewer = await runJsonCommand<{ login?: string }>("gh", ["api", "user"], cwd).then((user) => user.login ?? "");
	if (!viewer) throw new Error("Could not resolve GitHub viewer login.");

	const pulls = await runJsonCommand<Record<string, unknown>[]>(
		"gh",
		["api", `repos/${repo}/pulls?state=open&sort=updated&direction=desc&per_page=${limit}`],
		cwd,
	);
	const selected = pulls.filter((pr) => normalizeAuthorMatches(author, viewer, isRecord(pr.user) ? optionalString(pr.user.login, "pr.user.login") : undefined));
	const items: Record<string, unknown>[] = [];

	for (const pr of selected) {
		const number = typeof pr.number === "number" ? pr.number : Number(pr.number);
		if (!number) continue;
		const details = includeDetails
			? await runJsonCommand<Record<string, unknown>>("gh", ["api", `repos/${repo}/pulls/${number}`], cwd).catch(() => pr)
			: pr;
		const head = isRecord(details.head) ? details.head : isRecord(pr.head) ? pr.head : undefined;
		const base = isRecord(details.base) ? details.base : isRecord(pr.base) ? pr.base : undefined;
		const user = isRecord(details.user) ? details.user : isRecord(pr.user) ? pr.user : undefined;
		const item: Record<string, unknown> = {
			number,
			pr: number,
			title: details.title ?? pr.title,
			author: user ? user.login : undefined,
			branch: head ? head.ref : undefined,
			headRefName: head ? head.ref : undefined,
			base: base ? base.ref : undefined,
			draft: Boolean(details.draft ?? pr.draft),
			state: details.state ?? pr.state,
			url: details.html_url ?? pr.html_url,
			html_url: details.html_url ?? pr.html_url,
			headSha: head ? head.sha : undefined,
			head_oid: head ? head.sha : undefined,
			updatedAt: details.updated_at ?? pr.updated_at,
			createdAt: details.created_at ?? pr.created_at,
			additions: details.additions,
			deletions: details.deletions,
			changedFiles: details.changed_files,
			mergeable: details.mergeable,
			mergeableState: details.mergeable_state,
			labels: Array.isArray(details.labels)
				? (details.labels as Array<Record<string, unknown>>).map((l) => (typeof l.name === "string" ? l.name : "")).filter(Boolean)
				: [],
			requestedReviewers: Array.isArray(details.requested_reviewers)
				? (details.requested_reviewers as Array<Record<string, unknown>>).map((r) => (typeof r.login === "string" ? r.login : "")).filter(Boolean)
				: [],
			requestedTeams: Array.isArray(details.requested_teams)
				? (details.requested_teams as Array<Record<string, unknown>>).map((team) => {
						if (typeof team.slug === "string") return team.slug;
						if (typeof team.name === "string") return team.name;
						return "";
					}).filter(Boolean)
				: [],
			repo,
			viewer,
		};
		if (includeReviews) {
			const reviews = await runJsonCommand<Record<string, unknown>[]>("gh", ["api", `repos/${repo}/pulls/${number}/reviews?per_page=100`], cwd).catch(
				() => [],
			);
			item.reviews = reviews.map((review) => ({
				actor: isRecord(review.user) ? review.user.login : undefined,
				state: review.state,
				submittedAt: review.submitted_at,
			}));
			item.reviewedByMe = reviews.some((review) => {
				const actor = isRecord(review.user) ? review.user.login : undefined;
				const state = typeof review.state === "string" ? review.state : "";
				return actor === viewer && ["APPROVED", "CHANGES_REQUESTED", "COMMENTED"].includes(state);
			});
			item.requestedChanges = reviews.some((review) => {
				const actor = isRecord(review.user) ? review.user.login : undefined;
				return actor !== viewer && review.state === "CHANGES_REQUESTED";
			});
		}
		if (includeChecks) {
			item.checks = await runJsonCommand<Record<string, unknown>[]>(
				"gh",
				["pr", "checks", String(number), "--repo", repo, "--json", "name,state,startedAt,completedAt"],
				cwd,
			).catch(() => []);
		}
		items.push(item);
	}

	const rawText = JSON.stringify(items);
	return { rawText, parsed: items };
}

function defaultCiDiscoveryMonitor(params: MonitorRuntimeParams): MonitorRecord | undefined {
	const id = params.monitorId || params.id;
	if (id && id !== "all" && id !== "babysit-prs") {
		const byId = readStoredRecord<MonitorRecord>("monitor", id);
		if (byId) return byId;
	}
	return readStoredRecord<MonitorRecord>("monitor", "babysit-prs-github-prs");
}

function checkRunState(run: Record<string, unknown>): string {
	return stringFromKeys(run, ["conclusion", "state", "status"]) ?? "unknown";
}

function checkRunName(run: Record<string, unknown>): string {
	return stringFromKeys(run, ["name", "context", "checkName", "workflowName", "jobName"]) ?? "unnamed check";
}

function summarizeCiJobStats(stats: Map<string, Record<string, unknown>>) {
	return Array.from(stats.values()).sort((a, b) => String(a.name ?? "").localeCompare(String(b.name ?? "")));
}

async function discoverCiJobs(ctx: ExtensionContext, params: MonitorRuntimeParams) {
	const cwd = params.cwd || ctx.cwd;
	const monitor = defaultCiDiscoveryMonitor(params);
	const poll = monitor?.poll ?? {};
	const repo = await resolveGithubRepo(cwd, params.repo ?? optionalString(poll.repo, "poll.repo"));
	const author = params.author?.trim() || optionalString(poll.author, "poll.author") || "me";
	const limit = Math.max(1, Math.min(100, Math.floor(params.limit ?? optionalNumber(poll.limit, "poll.limit") ?? 30)));
	const viewer = await runJsonCommand<{ login?: string }>("gh", ["api", "user"], cwd).then((user) => user.login ?? "");
	if (!viewer) throw new Error("Could not resolve GitHub viewer login.");

	const pulls = await runJsonCommand<Record<string, unknown>[]>(
		"gh",
		["api", `repos/${repo}/pulls?state=open&sort=updated&direction=desc&per_page=${limit}`],
		cwd,
	);
	const selected = pulls
		.filter((pr) => normalizeAuthorMatches(author, viewer, isRecord(pr.user) ? optionalString(pr.user.login, "pr.user.login") : undefined))
		.filter((pr) => !asBoolean(pr.draft));
	const jobStats = new Map<string, Record<string, unknown>>();
	const prs: Record<string, unknown>[] = [];

	for (const pr of selected) {
		const number = typeof pr.number === "number" ? pr.number : Number(pr.number);
		const head = isRecord(pr.head) ? pr.head : undefined;
		const sha = head ? stringFromKeys(head, ["sha"]) : undefined;
		if (!number || !sha) continue;
		const response = await runJsonCommand<Record<string, unknown>>("gh", ["api", `repos/${repo}/commits/${sha}/check-runs?per_page=100`], cwd).catch(
			() => ({}),
		);
		const runs = Array.isArray(response.check_runs) ? response.check_runs.filter(isRecord) : [];
		const checks = runs.map((run) => {
			const name = checkRunName(run);
			const state = checkRunState(run);
			const workflowName = stringFromKeys(run, ["workflow_name", "workflowName"]);
			const htmlUrl = stringFromKeys(run, ["html_url", "url"]);
			const completedAt = stringFromKeys(run, ["completed_at", "completedAt"]);
			const stat = jobStats.get(name) ?? {
				name,
				workflowName,
				count: 0,
				failed: 0,
				pending: 0,
				success: 0,
				unknown: 0,
				prs: [],
			};
			stat.count = Number(stat.count ?? 0) + 1;
			if (isFailedCheckState(state)) stat.failed = Number(stat.failed ?? 0) + 1;
			else if (["queued", "in_progress", "pending", "waiting", "requested"].includes(state.toLowerCase())) stat.pending = Number(stat.pending ?? 0) + 1;
			else if (["success", "successful", "completed", "neutral", "skipped"].includes(state.toLowerCase())) stat.success = Number(stat.success ?? 0) + 1;
			else stat.unknown = Number(stat.unknown ?? 0) + 1;
			if (Array.isArray(stat.prs)) {
				stat.prs.push({ number, state, url: htmlUrl, completedAt });
				stat.prs = stat.prs.slice(-5);
			}
			if (!stat.workflowName && workflowName) stat.workflowName = workflowName;
			jobStats.set(name, stat);
			return { name, state, workflowName, url: htmlUrl, completedAt };
		});
		prs.push({
			number,
			title: pr.title,
			author: isRecord(pr.user) ? pr.user.login : undefined,
			url: pr.html_url,
			headSha: sha,
			checks,
		});
	}

	const jobs = summarizeCiJobStats(jobStats).map((stat) => String(stat.name));
	return {
		repo,
		author,
		viewer,
		sourceMonitorId: monitor?.id,
		limit,
		prsScanned: selected.length,
		jobs,
		jobStats: summarizeCiJobStats(jobStats),
		prs,
	};
}

async function paramsWithDiscoveredCiJobs(ctx: ExtensionContext, params: MonitorRuntimeParams) {
	if (!params.discoverCi || (Array.isArray(params.jobs) && params.jobs.length > 0)) {
		return { params };
	}
	if (params.id && params.id !== "all" && params.id !== "babysit-prs") {
		return { params };
	}
	const ciDiscovery = await discoverCiJobs(ctx, params);
	return { params: { ...params, jobs: ciDiscovery.jobs }, ciDiscovery };
}

function optionalSessionStartPolicy(value: unknown, field: string): SessionStartPolicy | undefined {
	if (value == null) return undefined;
	if (value === "manual" || value === "automatic") return value;
	throw new Error(`${field} must be manual or automatic.`);
}

function optionalWorkspaceIsolation(value: unknown, field: string): WorkspaceIsolation | undefined {
	if (value == null) return undefined;
	if (value === "shallow-clone") return value;
	throw new Error(`${field} must be shallow-clone.`);
}

function optionalWorkspaceRefreshPolicy(value: unknown, field: string): WorkspaceRefreshPolicy | undefined {
	if (value == null) return undefined;
	if (value === "clean-only" || value === "never") return value;
	throw new Error(`${field} must be clean-only or never.`);
}

function workspaceRefreshPolicyFor(context: ContextRecord, params?: SessionParams): WorkspaceRefreshPolicy {
	return optionalWorkspaceRefreshPolicy(params?.workspaceRefreshPolicy, "workspaceRefreshPolicy") ?? context.workspaceRefreshPolicy ?? "clean-only";
}

function stableStringify(value: unknown): string {
	if (value === null || typeof value !== "object") return JSON.stringify(value);
	if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(",")}]`;
	const record = value as Record<string, unknown>;
	return `{${Object.keys(record)
		.sort()
		.map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`)
		.join(",")}}`;
}

function extractJsonValue(text: string): unknown {
	const trimmed = text.trim();
	if (!trimmed) return undefined;
	try {
		return JSON.parse(trimmed);
	} catch {
		// Continue with loose extraction.
	}
	const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
	if (fence) return JSON.parse(fence[1].trim());
	const starts = [trimmed.indexOf("{"), trimmed.indexOf("[")].filter((index) => index >= 0);
	if (!starts.length) return undefined;
	const start = Math.min(...starts);
	for (let end = trimmed.length; end > start; end--) {
		try {
			return JSON.parse(trimmed.slice(start, end).trim());
		} catch {
			// Try a shorter suffix.
		}
	}
	return undefined;
}

function parseCliJsonObject(value: string, field: string): Record<string, unknown> {
	const parsed = JSON.parse(value);
	if (!isRecord(parsed)) throw new Error(`${field} must be a JSON object.`);
	return parsed;
}

function parseRecipeParamAssignment(value: string): [string, unknown] {
	const index = value.indexOf("=");
	if (index <= 0) throw new Error(`Recipe param assignment must be key=value: ${value}`);
	const key = value.slice(0, index).trim();
	if (!key) throw new Error(`Recipe param key is required: ${value}`);
	const raw = value.slice(index + 1).trim();
	if (!raw) return [key, ""];
	try {
		return [key, JSON.parse(raw)];
	} catch {
		return [key, raw];
	}
}

function resolveEventStatus(value: unknown, fallback: InboxEventStatus): InboxEventStatus {
	if (value == null) return fallback;
	if (value === "pending" || value === "routed" || value === "completed" || value === "failed" || value === "ignored") {
		return value;
	}
	throw new Error("status must be pending, routed, completed, failed, or ignored.");
}

function renderTemplate(value: unknown, context: Record<string, unknown>): unknown {
	if (typeof value === "string") {
		return value.replace(/\{([a-zA-Z0-9_.-]+)\}/g, (_match, key: string) => {
			const parts = key.split(".");
			let current: unknown = context;
			for (const part of parts) {
				if (!isRecord(current)) return "";
				current = current[part];
			}
			return current == null ? "" : String(current);
		});
	}
	if (Array.isArray(value)) return value.map((item) => renderTemplate(item, context));
	if (isRecord(value)) {
		return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, renderTemplate(child, context)]));
	}
	return value;
}

function resolveKind(params: ContextToolParams): ContextKind {
	const raw = params.kind ?? (typeof params.record?.kind === "string" ? params.record.kind : "context");
	if (raw !== "context" && raw !== "source" && raw !== "monitor" && raw !== "inbox") {
		throw new Error("kind must be context, source, monitor, or inbox.");
	}
	return raw;
}

function normalizeRecord(kind: ContextKind, params: ContextToolParams): StoredRecord {
	if (!isRecord(params.record)) throw new Error("record is required for upsert.");
	const source = params.record;
	const id = optionalString(params.id ?? source.id, "id")?.trim();
	if (!id) throw new Error("id is required.");

	const existing = readJsonFile<StoredRecord>(recordPath(kind, id));
	const at = nowIso();
	const base = {
		id,
		kind,
		name: optionalString(source.name, "name"),
		description: optionalString(source.description, "description"),
		createdAt: existing?.createdAt ?? at,
		updatedAt: at,
	};

	if (kind === "context") {
		const permissions = optionalRecord(source.permissions, "permissions");
		return {
			...base,
			kind,
			cwd: optionalString(source.cwd, "cwd"),
			repoUrl: optionalString(source.repoUrl, "repoUrl"),
			defaultBranch: optionalString(source.defaultBranch, "defaultBranch"),
			workspaceBaseDir: optionalString(source.workspaceBaseDir, "workspaceBaseDir"),
			workspaceIsolation: optionalWorkspaceIsolation(source.workspaceIsolation, "workspaceIsolation") ?? "shallow-clone",
			workspaceRefreshPolicy: optionalWorkspaceRefreshPolicy(source.workspaceRefreshPolicy, "workspaceRefreshPolicy"),
			sessionStartPolicy: optionalSessionStartPolicy(source.sessionStartPolicy, "sessionStartPolicy") ?? "manual",
			model: optionalString(source.model, "model"),
			thinking: optionalString(source.thinking, "thinking"),
			allowedTools: assertStringArray(source.allowedTools, "allowedTools"),
			permissions: permissions
				? {
						allow: assertStringArray(permissions.allow, "permissions.allow"),
						deny: assertStringArray(permissions.deny, "permissions.deny"),
					}
				: undefined,
			board: optionalRecord(source.board, "board"),
		};
	}

	if (kind === "source") {
		const sourceType = optionalString(source.sourceType, "sourceType")?.trim();
		if (!sourceType) throw new Error("source records require sourceType.");
		return {
			...base,
			kind,
			sourceType,
			tool: optionalString(source.tool, "tool"),
			check: optionalRecord(source.check, "check"),
			notes: optionalString(source.notes, "notes"),
		};
	}

	const contextId = optionalString(source.contextId, "contextId")?.trim();
	if (!contextId) throw new Error(`${kind} records require contextId.`);

	if (kind === "inbox") {
		return {
			...base,
			kind,
			contextId,
			maxEvents: optionalNumber(source.maxEvents, "maxEvents"),
		};
	}

	return {
		...base,
		kind,
		contextId,
		sourceType: optionalString(source.sourceType, "sourceType"),
		sourceId: optionalString(source.sourceId, "sourceId"),
		inboxId: optionalString(source.inboxId, "inboxId"),
		enabled: optionalBoolean(source.enabled, "enabled"),
		intervalMs: optionalNumber(source.intervalMs, "intervalMs"),
		workingHours: optionalWorkingHours(source.workingHours ?? source.activeHours, "workingHours"),
		reviewFilter: optionalRecord(source.reviewFilter, "reviewFilter"),
		poll: optionalRecord(source.poll, "poll"),
		routes: optionalRecordArray(source.routes, "routes"),
		cursor: optionalRecord(source.cursor, "cursor"),
		lastTickAt: optionalString(source.lastTickAt, "lastTickAt"),
		lastRunId: optionalString(source.lastRunId, "lastRunId"),
	};
}

function summarizeRecord(record: StoredRecord) {
	if (record.kind === "context") {
		return {
			id: record.id,
			kind: record.kind,
			name: record.name,
			cwd: record.cwd,
			repoUrl: record.repoUrl,
			defaultBranch: record.defaultBranch,
			workspaceBaseDir: record.workspaceBaseDir,
			workspaceIsolation: record.workspaceIsolation,
			workspaceRefreshPolicy: record.workspaceRefreshPolicy,
			sessionStartPolicy: record.sessionStartPolicy,
			model: record.model,
			thinking: record.thinking,
			allowedTools: record.allowedTools,
			board: record.board,
			updatedAt: record.updatedAt,
		};
	}
	if (record.kind === "inbox") {
		return {
			id: record.id,
			kind: record.kind,
			name: record.name,
			contextId: record.contextId,
			maxEvents: record.maxEvents,
			updatedAt: record.updatedAt,
		};
	}
	if (record.kind === "source") {
		return {
			id: record.id,
			kind: record.kind,
			name: record.name,
			sourceType: record.sourceType,
			tool: record.tool,
			updatedAt: record.updatedAt,
		};
	}
	return {
		id: record.id,
		kind: record.kind,
		name: record.name,
		contextId: record.contextId,
		sourceType: record.sourceType,
		sourceId: record.sourceId,
		inboxId: record.inboxId,
		enabled: record.enabled,
		intervalMs: record.intervalMs,
		workingHours: record.workingHours,
		reviewFilter: record.reviewFilter,
		routes: record.routes?.length ?? 0,
		lastTickAt: record.lastTickAt,
		lastRunId: record.lastRunId,
		updatedAt: record.updatedAt,
	};
}

function executeTend(params: ContextToolParams) {
	const action = params.action ?? "list";
	const kind = resolveKind(params);

	if (action === "list") {
		const records = listRecords(kind, params.limit ?? 50).map(summarizeRecord);
		return { content: [{ type: "text" as const, text: JSON.stringify(records, null, 2) }], details: { records } };
	}

	const id = optionalString(params.id ?? params.record?.id, "id")?.trim();
	if ((action === "get" || action === "delete") && !id) {
		return { content: [{ type: "text" as const, text: "Missing id." }], isError: true, details: {} };
	}

	if (action === "get") {
		const record = readJsonFile<StoredRecord>(recordPath(kind, id!));
		if (!record) {
			return { content: [{ type: "text" as const, text: `${kind} not found: ${id}` }], isError: true, details: {} };
		}
		return { content: [{ type: "text" as const, text: JSON.stringify(record, null, 2) }], details: { record } };
	}

	if (action === "delete") {
		rmSync(recordPath(kind, id!), { force: true });
		return { content: [{ type: "text" as const, text: `Deleted ${kind} ${id}` }], details: { deleted: { kind, id } } };
	}

	if (action === "upsert") {
		try {
			const record = normalizeRecord(kind, params);
			writeJsonFile(recordPath(kind, record.id), record);
			return { content: [{ type: "text" as const, text: JSON.stringify(record, null, 2) }], details: { record } };
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			return { content: [{ type: "text" as const, text: message }], isError: true, details: { error: message } };
		}
	}

	return { content: [{ type: "text" as const, text: `Unsupported action: ${action}` }], isError: true, details: {} };
}

function contextCodeFiles(id?: string) {
	if (!existsSync(CONTEXT_CODE_DIR)) return [];
	const wanted = id && id !== "all" ? safeStorageName(id) : undefined;
	return readdirSync(CONTEXT_CODE_DIR)
		.filter((name) => name.endsWith(".mjs") && name !== "define.mjs")
		.filter((name) => !wanted || name === `${wanted}.mjs`)
		.map((name) => path.join(CONTEXT_CODE_DIR, name))
		.sort();
}

function contextCodeIdFromFile(file: string) {
	return path.basename(file, ".mjs");
}

function recipeParamOverrides(params: MonitorRuntimeParams): Record<string, unknown> {
	const overrides: Record<string, unknown> = isRecord(params.recipeParams) ? { ...params.recipeParams } : {};
	if (Object.prototype.hasOwnProperty.call(params, "jobs")) overrides.jobs = params.jobs;
	if (params.repo !== undefined) overrides.repo = params.repo;
	if (params.author !== undefined) overrides.author = params.author;
	return Object.fromEntries(Object.entries(overrides).filter(([, value]) => value !== undefined));
}

function recipeParamsFor(file: string, params: MonitorRuntimeParams): Record<string, unknown> {
	return { ...readRecipeParams(contextCodeIdFromFile(file)), ...recipeParamOverrides(params) };
}

function shouldPersistRecipeParams(recipeId: string, params: MonitorRuntimeParams, overrides: Record<string, unknown>): boolean {
	if (!Object.keys(overrides).length) return false;
	if (params.id && params.id !== "all") return params.id === recipeId;
	return recipeId === "babysit-prs" && Object.prototype.hasOwnProperty.call(overrides, "jobs");
}

async function loadRecipe(file: string, ctx: ExtensionContext, params: MonitorRuntimeParams): Promise<RecipeDefinition> {
	const stat = statSync(file);
	const mod = (await import(`${pathToFileURL(file).href}?mtime=${stat.mtimeMs}`)) as Record<string, unknown>;
	const candidate = mod.default ?? mod.recipe ?? mod.context ?? mod;
	const effectiveRecipeParams = recipeParamsFor(file, params);
	const context = {
		cwd: params.cwd || ctx.cwd,
		params: { ...params, ...effectiveRecipeParams },
		recipeParams: effectiveRecipeParams,
		env: process.env,
		nowIso,
	};
	const raw = typeof candidate === "function" ? await candidate(context) : candidate;
	if (!isRecord(raw)) throw new Error(`Context code did not return an object: ${file}`);
	const body = isRecord(raw.recipe)
		? {
				...raw.recipe,
				id: raw.recipe.id ?? raw.id,
				name: raw.recipe.name ?? raw.name,
				description: raw.recipe.description ?? raw.description,
			}
		: raw;
	const id = optionalString(body.id, "recipe.id") ?? contextCodeIdFromFile(file);
	return { ...body, id } as RecipeDefinition;
}

function recipeParamSchema(recipe: RecipeDefinition): Record<string, unknown> | undefined {
	return isRecord(recipe.paramSchema) ? recipe.paramSchema : undefined;
}

async function contextCodeSummary(file: string, ctx: ExtensionContext, params: MonitorRuntimeParams) {
	const stat = statSync(file);
	const recipe = await loadRecipe(file, ctx, params);
	const id = optionalString(recipe.id, "recipe.id") ?? contextCodeIdFromFile(file);
	return {
		id,
		file,
		params: readRecipeParams(id),
		effectiveParams: recipeParamsFor(file, params),
		paramSchema: recipeParamSchema(recipe),
		updatedAt: stat.mtime.toISOString(),
	};
}

function recipeSources(recipe: RecipeDefinition) {
	const id = optionalString(recipe.id, "recipe.id")?.trim();
	if (!id) throw new Error("Context recipe id is required.");
	const contextSource = {
		id,
		kind: "context",
		name: recipe.name,
		description: recipe.description,
		...(isRecord(recipe.context) ? recipe.context : {}),
	};
	const sources: Array<{ kind: ContextKind; source: Record<string, unknown> }> = [{ kind: "context", source: contextSource }];
	for (const source of recipe.sources ?? []) {
		if (!isRecord(source)) continue;
		sources.push({ kind: "source", source: { ...source, kind: "source" } });
	}
	for (const inbox of recipe.inboxes ?? []) {
		if (!isRecord(inbox)) continue;
		sources.push({ kind: "inbox", source: { contextId: id, ...inbox, kind: "inbox" } });
	}
	for (const monitor of recipe.monitors ?? []) {
		if (!isRecord(monitor)) continue;
		sources.push({ kind: "monitor", source: { contextId: id, ...monitor, kind: "monitor" } });
	}
	return sources;
}

function hasOwn(record: Record<string, unknown>, key: string) {
	return Object.prototype.hasOwnProperty.call(record, key);
}

function preserveRuntimeState(kind: ContextKind, record: StoredRecord, source: Record<string, unknown>): StoredRecord {
	const existing = readStoredRecord(kind, record.id);
	if (!existing) return record;
	if (kind === "source" && existing.kind === "source" && record.kind === "source") {
		return {
			...record,
			lastCheckAt: hasOwn(source, "lastCheckAt") ? record.lastCheckAt : existing.lastCheckAt,
			lastCheckOk: hasOwn(source, "lastCheckOk") ? record.lastCheckOk : existing.lastCheckOk,
			lastCheckOutput: hasOwn(source, "lastCheckOutput") ? record.lastCheckOutput : existing.lastCheckOutput,
			lastCheckError: hasOwn(source, "lastCheckError") ? record.lastCheckError : existing.lastCheckError,
		};
	}
	if (kind === "monitor" && existing.kind === "monitor" && record.kind === "monitor") {
		return {
			...record,
			cursor: hasOwn(source, "cursor") ? record.cursor : existing.cursor,
			lastTickAt: hasOwn(source, "lastTickAt") ? record.lastTickAt : existing.lastTickAt,
			lastRunId: hasOwn(source, "lastRunId") ? record.lastRunId : existing.lastRunId,
		};
	}
	return record;
}

function upsertRecipeRecord(kind: ContextKind, source: Record<string, unknown>) {
	const record = preserveRuntimeState(kind, normalizeRecord(kind, { kind, id: optionalString(source.id, "id"), record: source }), source);
	writeStoredRecord(record);
	return summarizeRecord(record);
}

function stablePlanValue(value: unknown): string {
	return stableStringify(value);
}

function comparablePlanValue(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(comparablePlanValue);
	if (isRecord(value)) {
		return Object.fromEntries(
			Object.entries(value)
				.filter(([key]) => key !== "updatedAt")
				.map(([key, child]) => [key, comparablePlanValue(child)]),
		);
	}
	return value;
}

function plannedRecipeRecord(kind: ContextKind, source: Record<string, unknown>) {
	const record = preserveRuntimeState(kind, normalizeRecord(kind, { kind, id: optionalString(source.id, "id"), record: source }), source);
	const existing = readStoredRecord(kind, record.id);
	const action = !existing
		? "create"
		: stablePlanValue(comparablePlanValue(existing)) === stablePlanValue(comparablePlanValue(record))
			? "unchanged"
			: "update";
	return {
		action,
		kind,
		id: record.id,
		name: record.name,
		summary: summarizeRecord(record),
	};
}

function summarizePlanEntries(entries: Array<{ action?: unknown }>) {
	return entries.reduce<Record<string, number>>((counts, entry) => {
		const action = typeof entry.action === "string" ? entry.action : "unknown";
		counts[action] = (counts[action] ?? 0) + 1;
		return counts;
	}, {});
}

async function planContextCode(ctx: ExtensionContext, params: MonitorRuntimeParams) {
	const files = contextCodeFiles(params.id);
	if (params.id && params.id !== "all" && !files.length) throw new Error(`Context code not found: ${params.id}`);
	const planned = [];
	const errors = [];
	for (const file of files) {
		try {
			const recipe = await loadRecipe(file, ctx, params);
			const records = recipeSources(recipe).map(({ kind, source }) => plannedRecipeRecord(kind, source));
			const schedulers = (recipe.schedulers ?? []).map((scheduler) => plannedRecipeScheduler(scheduler));
			planned.push({
				id: recipe.id,
				file,
				params: recipeParamsFor(file, params),
				paramSchema: recipeParamSchema(recipe),
				records,
				schedulers,
				summary: {
					records: summarizePlanEntries(records),
					schedulers: summarizePlanEntries(schedulers),
				},
			});
		} catch (err) {
			const message = err instanceof Error ? err.message : String(err);
			errors.push({ file, error: message });
		}
	}
	return {
		contextCodeDir: CONTEXT_CODE_DIR,
		dryRun: true,
		planned,
		errors,
		summary: {
			recipes: planned.length,
			errors: errors.length,
			records: summarizePlanEntries(planned.flatMap((recipe) => recipe.records)),
			schedulers: summarizePlanEntries(planned.flatMap((recipe) => recipe.schedulers)),
		},
	};
}

function recordContextIdOf(record: StoredRecord): string | undefined {
	const value = (record as unknown as Record<string, unknown>).contextId;
	return typeof value === "string" ? value : undefined;
}

// When a recipe is re-synced, inbox/monitor records it no longer defines must be
// torn down (a pruned monitor also stops its scheduler timer + record), so editing
// a recipe and re-syncing converges to the recipe instead of leaving orphans
// running. Scoped to the recipe's own context id; never touches other contexts.
function pruneRemovedRecipeRecords(
	recipeId: string,
	sources: Array<{ kind: ContextKind; source: Record<string, unknown> }>,
): Array<{ kind: ContextKind; id: string }> {
	const removed: Array<{ kind: ContextKind; id: string }> = [];
	for (const kind of ["inbox", "monitor"] as const) {
		const keptIds = new Set(
			sources
				.filter((entry) => entry.kind === kind)
				.map((entry) => optionalString(entry.source.id, "id"))
				.filter((id): id is string => !!id),
		);
		for (const record of listRecords(kind, 100_000)) {
			if (recordContextIdOf(record) !== recipeId) continue;
			if (keptIds.has(record.id)) continue;
			if (kind === "monitor") {
				const timer = schedulerTimers.get(record.id);
				if (timer) globalThis.clearTimeout(timer);
				schedulerTimers.delete(record.id);
				rmSync(schedulerPath(record.id), { force: true });
			}
			rmSync(recordPath(kind, record.id), { force: true });
			removed.push({ kind, id: record.id });
		}
	}
	return removed;
}

async function syncContextCode(ctx: ExtensionContext, params: MonitorRuntimeParams) {
	const files = contextCodeFiles(params.id);
	if (params.id && params.id !== "all" && !files.length) throw new Error(`Context code not found: ${params.id}`);
	const synced = [];
	const errors = [];
	for (const file of files) {
		try {
			const recipe = await loadRecipe(file, ctx, params);
			const sources = recipeSources(recipe);
			const records = sources.map(({ kind, source }) => upsertRecipeRecord(kind, source));
			const schedulers = (recipe.schedulers ?? []).map((scheduler) => upsertRecipeScheduler(scheduler));
			const recipeId = optionalString(recipe.id, "recipe.id") ?? contextCodeIdFromFile(file);
			const pruned = pruneRemovedRecipeRecords(recipeId, sources);
			const overrides = recipeParamOverrides(params);
			if (shouldPersistRecipeParams(recipeId, params, overrides)) writeRecipeParams(recipeId, { ...readRecipeParams(recipeId), ...overrides });
			synced.push({ id: recipe.id, file, records, schedulers, pruned, params: readRecipeParams(recipeId), paramSchema: recipeParamSchema(recipe) });
		} catch (err) {
			const message = err instanceof Error ? err.message : String(err);
			errors.push({ file, error: message });
			console.error(`[contexts] Failed to sync ${file}:`, message);
		}
	}
	return { contextCodeDir: CONTEXT_CODE_DIR, synced, errors };
}

async function listContextCode(ctx: ExtensionContext, params: MonitorRuntimeParams) {
	const recipes = [];
	const errors = [];
	for (const file of contextCodeFiles(params.id)) {
		try {
			recipes.push(await contextCodeSummary(file, ctx, params));
		} catch (err) {
			errors.push({ file, error: err instanceof Error ? err.message : String(err) });
		}
	}
	return { contextCodeDir: CONTEXT_CODE_DIR, recipes, errors };
}

const DEFAULT_MANUAL_CONTEXT_TOOLS = ["read", "grep", "find", "ls", "bash", "edit", "write", "tool_code", "subagent", "tend", "sessions", "inbox_events", "monitor_runtime", "pr-tools"];

function defaultContextName(id: string): string {
	const label = labelize(id.replace(/[-_]+/g, " "));
	return label ? `${label} Context` : "New Context";
}

function scaffoldContextCode(ctx: ExtensionContext, params: MonitorRuntimeParams) {
	const rawId = optionalString(params.id, "id")?.trim();
	if (!rawId) throw new Error("scaffold_code requires id.");
	const id = safeStorageName(rawId);
	if (!id) throw new Error("scaffold_code requires a non-empty id.");
	if (rawId !== id) throw new Error(`Context id must already be storage-safe. Use: ${id}`);
	const file = path.join(CONTEXT_CODE_DIR, `${id}.mjs`);
	const existed = existsSync(file);
	if (existed && !params.force) throw new Error(`Context code already exists: ${file}. Pass force=true to overwrite.`);

	const name = params.name?.trim() || defaultContextName(id);
	const description = params.description?.trim() || `Manual context for ${name}. Add inboxes and monitors here when it needs sourceType connections.`;
	const defaultBranch = params.defaultBranch?.trim() || "main";
	const sessionStartPolicy = params.sessionStartPolicy ?? "manual";
	const model = params.model?.trim() || "openai/gpt-5.5";
	const thinking = params.thinking?.trim() || "high";
	const allowedTools = params.allowedTools?.length ? params.allowedTools : DEFAULT_MANUAL_CONTEXT_TOOLS;
	const body = `import { defineContext } from "./define.mjs";

export default ({ cwd }) =>
\tdefineContext({
\t\tid: ${JSON.stringify(id)},
\t\tname: ${JSON.stringify(name)},
\t\tdescription: ${JSON.stringify(description)},
\t\trecipe: {
\t\t\tcontext: {
\t\t\t\tcwd,
\t\t\t\tdefaultBranch: ${JSON.stringify(defaultBranch)},
\t\t\t\tworkspaceIsolation: "shallow-clone",
\t\t\t\tworkspaceRefreshPolicy: "clean-only",
\t\t\t\tsessionStartPolicy: ${JSON.stringify(sessionStartPolicy)},
\t\t\t\tmodel: ${JSON.stringify(model)},
\t\t\t\tthinking: ${JSON.stringify(thinking)},
\t\t\t\tallowedTools: ${JSON.stringify(allowedTools)},
\t\t\t\tboard: { sections: [] },
\t\t\t},
\t\t\tinboxes: [],
\t\t\tmonitors: [],
\t\t},
\t});
`;
	ensureDir(CONTEXT_CODE_DIR);
	writeFileSync(file, body, "utf-8");
	return { id, file, overwritten: existed, recipe: { name, description, defaultBranch, sessionStartPolicy, model, thinking, allowedTools }, next: { plan: `/tend plan ${id}`, sync: `/tend sync ${id}` } };
}

function recipeParamsId(params: MonitorRuntimeParams): string {
	const id = optionalString(params.id, "id")?.trim();
	if (!id || id === "all") throw new Error("recipe params require a specific recipe id.");
	return id;
}

async function getRecipeParams(ctx: ExtensionContext, params: MonitorRuntimeParams) {
	const id = recipeParamsId(params);
	const file = contextCodeFiles(id)[0];
	let paramSchema: Record<string, unknown> | undefined;
	let recipeError: string | undefined;
	if (file) {
		try {
			paramSchema = recipeParamSchema(await loadRecipe(file, ctx, params));
		} catch (err) {
			recipeError = err instanceof Error ? err.message : String(err);
		}
	}
	return { id, file: recipeParamsPath(id), recipeFile: file, params: readRecipeParams(id), effectiveParams: file ? recipeParamsFor(file, params) : readRecipeParams(id), paramSchema, recipeError };
}

function setRecipeParams(params: MonitorRuntimeParams) {
	const id = recipeParamsId(params);
	const patch: Record<string, unknown> = isRecord(params.recipeParams) ? { ...params.recipeParams } : {};
	const key = optionalString(params.key, "key")?.trim();
	if (key) {
		if (!Object.prototype.hasOwnProperty.call(params, "value")) throw new Error("set_recipe_params with key requires value.");
		patch[key] = params.value;
	}
	if (!Object.keys(patch).length) throw new Error("set_recipe_params requires recipeParams or key/value.");
	const next = { ...readRecipeParams(id), ...patch };
	writeRecipeParams(id, next);
	return { id, file: recipeParamsPath(id), params: next };
}

function clearRecipeParams(params: MonitorRuntimeParams) {
	const id = recipeParamsId(params);
	const keys = Array.from(
		new Set(
			[...(Array.isArray(params.keys) ? params.keys : []), ...(params.key ? [params.key] : [])]
				.map((key) => key.trim())
				.filter(Boolean),
		),
	);
	if (!keys.length) {
		deleteRecipeParams(id);
		return { id, file: recipeParamsPath(id), params: {}, cleared: "all" };
	}
	const next = { ...readRecipeParams(id) };
	for (const key of keys) delete next[key];
	writeRecipeParams(id, next);
	return { id, file: recipeParamsPath(id), params: next, cleared: keys };
}

function normalizeInboxEvent(params: InboxEventsParams): InboxEventRecord {
	const inboxId = optionalString(params.inboxId ?? params.event?.inboxId, "inboxId")?.trim();
	if (!inboxId) throw new Error("inboxId is required.");
	if (!isRecord(params.event)) throw new Error("event is required for emit.");

	const event = params.event;
	const id = optionalString(params.id ?? event.id, "id")?.trim() || newEventId();
	const type = optionalString(event.type, "event.type")?.trim();
	if (!type) throw new Error("event.type is required.");
	const dedupeKey = optionalString(event.dedupeKey, "event.dedupeKey")?.trim();
	if (dedupeKey) {
		const existing = findInboxEventByDedupeKey(inboxId, dedupeKey);
		if (existing) return existing;
	}

	const at = nowIso();
	return {
		id,
		inboxId,
		contextId: optionalString(event.contextId, "event.contextId"),
		monitorId: optionalString(event.monitorId, "event.monitorId"),
		type,
		dedupeKey,
		source: optionalString(event.source, "event.source"),
		payload: event.payload,
		payloadPreview: payloadPreview(event.payload),
		status: resolveEventStatus(event.status, "pending"),
		attempts: optionalNumber(event.attempts, "event.attempts") ?? 0,
		routeResult: optionalRecord(event.routeResult, "event.routeResult"),
		error: optionalString(event.error, "event.error"),
		createdAt: at,
		updatedAt: at,
	};
}

function summarizeInboxEvent(event: InboxEventRecord) {
	return {
		id: event.id,
		inboxId: event.inboxId,
		contextId: event.contextId,
		monitorId: event.monitorId,
		type: event.type,
		dedupeKey: event.dedupeKey,
		source: event.source,
		status: event.status,
		attempts: event.attempts,
		payloadPreview: event.payloadPreview,
		updatedAt: event.updatedAt,
	};
}

function monitorInboxId(monitor: MonitorRecord): string {
	return monitor.inboxId || `${monitor.contextId}-inbox`;
}

function resolveCwd(ctx: ExtensionContext, context?: ContextRecord, params?: MonitorRuntimeParams): string {
	return params?.cwd || context?.cwd || ctx.cwd;
}

function isHealthyWorkspace(workspacePath: string): boolean {
	return existsSync(path.join(workspacePath, ".git"));
}

function isPidAlive(pid: number | undefined): boolean {
	if (!pid) return false;
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

function normalizeLiveStatus(record: SessionRecord): SessionRecord {
	if ((record.status === "running" || record.status === "focused") && record.pid && !isPidAlive(record.pid)) {
		return {
			...record,
			status: record.status === "focused" ? "waiting" : "failed",
			pid: undefined,
			// A crashed session must not show a stuck "thinking" heartbeat.
			activity: "idle",
			lastError: record.status === "focused" ? record.lastError : record.lastError ?? "Recorded Pi RPC process is no longer running.",
			updatedAt: nowIso(),
		};
	}
	return record;
}

// Pure heartbeat patch: maps a lifecycle phase to the session activity fields.
// turn_start -> "turn" (mid-turn/thinking); turn_end/agent_end -> "idle".
export function sessionActivityPatch(record: SessionRecord, phase: "turn" | "idle", at: string): SessionRecord {
	return { ...record, activity: phase, lastActivityAt: at, updatedAt: at };
}

function summarizeSession(record: SessionRecord) {
	const live = normalizeLiveStatus(record);
	return {
		id: live.id,
		contextId: live.contextId,
		sessionKey: live.sessionKey,
		name: live.name,
		branch: live.branch,
		status: live.status,
		startPolicy: live.startPolicy,
		workspacePath: live.workspacePath,
		workspaceReused: live.workspaceReused,
		workspaceRefreshPolicy: live.workspaceRefreshPolicy,
		workspaceRefresh: live.workspaceRefresh,
		piSessionFile: live.piSessionFile,
		pid: live.pid,
		rpc: live.rpc,
		model: live.model,
		thinking: live.thinking,
		allowedTools: live.allowedTools,
		permissions: live.permissions,
		permissionProfilePath: live.permissionProfilePath,
		inboxEvent: live.inboxEvent,
		updatedAt: live.updatedAt,
	};
}

function defaultBranchFor(context?: ContextRecord): string {
	return context?.defaultBranch?.trim() || "main";
}

function workspaceBaseFor(context: ContextRecord): string {
	return context.workspaceBaseDir?.trim() || WORKSPACES_DIR;
}

async function resolveRepoSource(ctx: ExtensionContext, context: ContextRecord, params?: SessionParams) {
	const sourceCwd = params?.cwd || context.cwd || ctx.cwd;
	if (params?.repoUrl?.trim()) return { repoUrl: params.repoUrl.trim(), sourceCwd };
	if (context.repoUrl?.trim()) return { repoUrl: context.repoUrl.trim(), sourceCwd };

	const repoRoot = await gitText(["rev-parse", "--show-toplevel"], sourceCwd).catch(() => "");
	const gitCwd = repoRoot || sourceCwd;
	const origin = await gitText(["remote", "get-url", "origin"], gitCwd).catch(() => "");
	if (origin.trim()) return { repoUrl: origin.trim(), sourceCwd: gitCwd };
	if (repoRoot) return { repoUrl: repoRoot, sourceCwd: repoRoot };
	throw new Error(`Could not resolve repo source for context ${context.id}. Set context.repoUrl or run from a git repository.`);
}

function defaultManualSessionKey(contextId: string, repoUrl: string, branch: string): string {
	return `manual:${contextId}:${hashText(repoUrl)}:${branch}`;
}

function branchFromPayload(payload: unknown): string | undefined {
	if (!isRecord(payload)) return undefined;
	const direct = payload.headRefName ?? payload.headRef ?? payload.headBranch ?? payload.branch;
	if (typeof direct === "string" && direct.trim()) return direct.trim();
	const head = payload.head;
	if (isRecord(head)) {
		const ref = head.ref ?? head.name ?? head.branch;
		if (typeof ref === "string" && ref.trim()) return ref.trim();
	}
	return undefined;
}

function workspaceRefreshResult(
	policy: WorkspaceRefreshPolicy,
	status: WorkspaceRefreshStatus,
	details: Partial<NonNullable<SessionRecord["workspaceRefresh"]>> = {},
): NonNullable<SessionRecord["workspaceRefresh"]> {
	return {
		policy,
		status,
		at: nowIso(),
		...details,
	};
}

async function gitTextOptional(args: string[], cwd: string): Promise<string | undefined> {
	return gitText(args, cwd).catch(() => undefined);
}

async function refreshShallowWorkspace(
	workspacePath: string,
	repoUrl: string,
	branch: string,
	policy: WorkspaceRefreshPolicy,
): Promise<NonNullable<SessionRecord["workspaceRefresh"]>> {
	if (policy === "never") return workspaceRefreshResult(policy, "skipped-never", { reason: "workspace refresh is disabled for this context/session" });
	if (!isHealthyWorkspace(workspacePath)) return workspaceRefreshResult(policy, "failed", { reason: "workspace is missing a .git directory" });

	const beforeHead = await gitTextOptional(["rev-parse", "HEAD"], workspacePath);
	const origin = (await gitTextOptional(["remote", "get-url", "origin"], workspacePath))?.trim();
	if (origin && origin !== repoUrl.trim()) {
		return workspaceRefreshResult(policy, "failed", {
			reason: `workspace origin is ${origin}, expected ${repoUrl.trim()}`,
			beforeHead,
		});
	}

	const dirty = (await gitTextOptional(["status", "--porcelain"], workspacePath))?.trim();
	if (dirty) {
		return workspaceRefreshResult(policy, "skipped-dirty", {
			reason: "workspace has local changes",
			beforeHead,
		});
	}

	try {
		await runCommand("git", ["fetch", "--depth", "50", "origin", branch], workspacePath);
		const currentBranch = (await gitTextOptional(["branch", "--show-current"], workspacePath))?.trim();
		if (currentBranch !== branch) {
			await runCommand("git", ["checkout", branch], workspacePath).catch(async () => {
				await runCommand("git", ["checkout", "-b", branch, "FETCH_HEAD"], workspacePath);
			});
		}
		await runCommand("git", ["merge", "--ff-only", "FETCH_HEAD"], workspacePath);
		const afterHead = await gitTextOptional(["rev-parse", "HEAD"], workspacePath);
		return workspaceRefreshResult(policy, beforeHead && afterHead && beforeHead !== afterHead ? "fast-forwarded" : "up-to-date", {
			beforeHead,
			afterHead,
		});
	} catch (error) {
		return workspaceRefreshResult(policy, "failed", {
			reason: error instanceof Error ? error.message : String(error),
			beforeHead,
			afterHead: await gitTextOptional(["rev-parse", "HEAD"], workspacePath),
		});
	}
}

async function ensureShallowWorkspace(context: ContextRecord, sessionId: string, repoUrl: string, branch: string, policy: WorkspaceRefreshPolicy) {
	const workspacePath = path.join(workspaceBaseFor(context), safeStorageName(context.id), safeStorageName(sessionId));
	if (isHealthyWorkspace(workspacePath)) {
		return { workspacePath, reused: true, refresh: await refreshShallowWorkspace(workspacePath, repoUrl, branch, policy) };
	}
	if (existsSync(workspacePath)) {
		rmSync(workspacePath, { recursive: true, force: true });
	}
	ensureDir(path.dirname(workspacePath));
	await runCommand("git", ["clone", "--depth", "1", "--branch", branch, repoUrl, workspacePath]);
	if (!isHealthyWorkspace(workspacePath)) {
		rmSync(workspacePath, { recursive: true, force: true });
		throw new Error(`Clone completed but workspace is invalid at ${workspacePath}`);
	}
	return {
		workspacePath,
		reused: false,
		refresh: workspaceRefreshResult(policy, "cloned", { afterHead: await gitTextOptional(["rev-parse", "HEAD"], workspacePath) }),
	};
}

function createPiSessionFile(workspacePath: string, name: string | undefined, parentSessionFile: string | undefined): string | undefined {
	const manager =
		parentSessionFile && existsSync(parentSessionFile)
			? SessionManager.forkFrom(parentSessionFile, workspacePath)
			: SessionManager.create(workspacePath);
	if (name?.trim()) manager.appendSessionInfo(name.trim());
	manager.appendCustomEntry("tend.session", { workspacePath, createdAt: nowIso() });
	const writableManager = manager as unknown as { _rewriteFile?: () => void };
	// Pi 0.65 writes new session files lazily; context sessions need a file before the first assistant turn.
	writableManager._rewriteFile?.();
	return manager.getSessionFile();
}

const TOOL_DEPENDENCIES: Record<string, string[]> = {
	subagent: ["subagent_results"],
	tool_code: ["tool_code_results"],
};
const BUILTIN_TOOL_NAMES = new Set(["read", "bash", "edit", "write", "grep", "find", "ls"]);

function cleanStringArray(values: unknown): string[] | undefined {
	if (!Array.isArray(values)) return undefined;
	const cleaned = values.filter((value): value is string => typeof value === "string" && value.trim().length > 0).map((value) => value.trim());
	return cleaned.length ? Array.from(new Set(cleaned)) : undefined;
}

function expandedAllowedTools(values: unknown): string[] | undefined {
	const base = cleanStringArray(values);
	if (!base?.length) return undefined;
	const expanded = new Set(base);
	for (const tool of base) {
		for (const dependency of TOOL_DEPENDENCIES[tool] ?? []) expanded.add(dependency);
	}
	return Array.from(expanded);
}

function normalizeSessionPermissions(value: unknown): SessionRecord["permissions"] {
	if (!isRecord(value)) return undefined;
	const allow = cleanStringArray(value.allow);
	const deny = cleanStringArray(value.deny);
	return allow?.length || deny?.length ? { allow, deny } : undefined;
}

function sameJson(a: unknown, b: unknown): boolean {
	return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

function sessionPermissionProfilePath(workspacePath: string): string {
	return path.join(workspacePath, ".pi", "permissions.json");
}

function syncSessionPermissionProfile(record: SessionRecord): SessionRecord {
	const profilePath = sessionPermissionProfilePath(record.workspacePath);
	const permissions = normalizeSessionPermissions(record.permissions);
	if (!permissions) {
		rmSync(profilePath, { force: true });
		return record.permissionProfilePath ? { ...record, permissions: undefined, permissionProfilePath: undefined } : { ...record, permissions: undefined };
	}
	writeJsonFile(profilePath, {
		mode: "replace",
		bash: {
			allow: permissions.allow ?? [],
			deny: permissions.deny ?? [],
		},
		context: {
			id: record.contextId,
			sessionId: record.id,
			updatedAt: nowIso(),
		},
	});
	return { ...record, permissions, permissionProfilePath: profilePath };
}

function applyContextAccessDefaults(record: SessionRecord, context: ContextRecord, params: SessionParams = {}): SessionRecord {
	const allowedTools = expandedAllowedTools(params.allowedTools ?? context.allowedTools);
	const permissions = normalizeSessionPermissions(params.permissions ?? context.permissions);
	return syncSessionPermissionProfile({
		...record,
		allowedTools,
		permissions,
	});
}

function applyContextActiveTools(pi: ExtensionAPI, session: SessionRecord | undefined) {
	const allowedTools = expandedAllowedTools(session?.allowedTools);
	if (!allowedTools?.length) {
		if (preContextActiveTools) {
			pi.setActiveTools(preContextActiveTools);
			preContextActiveTools = undefined;
		}
		return;
	}
	const available = new Set(pi.getAllTools().map((tool) => tool.name));
	const valid = allowedTools.filter((name) => available.has(name));
	if (!valid.length) return;
	if (!preContextActiveTools) preContextActiveTools = pi.getActiveTools();
	pi.setActiveTools(valid);
}

function appendCliToolScope(args: string[], allowedTools: string[] | undefined) {
	if (!allowedTools?.length) return;
	const builtins = allowedTools.filter((name) => BUILTIN_TOOL_NAMES.has(name));
	if (builtins.length) args.push("--tools", builtins.join(","));
	else args.push("--no-tools");
}

function refreshBlocksAutomaticStart(record: SessionRecord): boolean {
	return record.workspaceRefresh?.status === "failed";
}

async function refreshExistingContextWorkspace(
	record: SessionRecord,
	context: ContextRecord,
	repoUrl: string,
	sourceCwd: string | undefined,
	branch: string,
	params: SessionParams,
): Promise<SessionRecord> {
	const policy = workspaceRefreshPolicyFor(context, params);
	if ((record.status === "running" || record.status === "focused") && record.pid && isPidAlive(record.pid)) {
		return {
			...record,
			repoUrl,
			sourceCwd,
			branch,
			workspaceRefreshPolicy: policy,
			workspaceRefresh: workspaceRefreshResult(policy, "skipped-running", { reason: "session process is already running" }),
			updatedAt: nowIso(),
		};
	}
	const refresh = await refreshShallowWorkspace(record.workspacePath, repoUrl, branch, policy);
	const hadRefreshError = record.lastError?.startsWith("Workspace refresh failed:");
	const refreshOk = refresh.status !== "failed";
	return {
		...record,
		repoUrl,
		sourceCwd,
		branch,
		workspaceRefreshPolicy: policy,
		workspaceRefresh: refresh,
		status: refreshOk && record.status === "failed" && hadRefreshError ? "waiting" : record.status,
		lastError: refresh.status === "failed" ? `Workspace refresh failed: ${refresh.reason ?? "unknown error"}` : hadRefreshError ? undefined : record.lastError,
		updatedAt: nowIso(),
	};
}

function writeRpcCommand(record: SessionRecord, command: Record<string, unknown>): boolean {
	const child = rpcProcesses.get(record.id);
	if (child && !child.killed && child.stdin.writable) {
		child.stdin.write(`${JSON.stringify(command)}\n`);
		return true;
	}
	return sendDetachedRpcCommand(record, command);
}

function startSession(record: SessionRecord, prompt?: string): SessionRecord {
	if (!record.piSessionFile) throw new Error(`Context session ${record.id} has no Pi session file.`);
	const existing = rpcProcesses.get(record.id);
	if (existing && !existing.killed) {
		if (prompt?.trim()) writeRpcCommand(record, { type: "prompt", message: prompt.trim() });
		return { ...record, status: record.status === "focused" ? "focused" : "running", lastPrompt: prompt?.trim() || record.lastPrompt };
	}

	const args = ["--mode", "rpc", "--session", record.piSessionFile];
	if (record.model) args.push("--model", record.model);
	if (record.thinking) args.push("--thinking", record.thinking);
	appendCliToolScope(args, record.allowedTools);
	const invocation = getPiInvocation(args);
	const child = spawn(invocation.command, invocation.args, {
		cwd: record.workspacePath,
		shell: false,
		stdio: ["pipe", "pipe", "pipe"],
	});
	rpcProcesses.set(record.id, child);
	let stderr = "";
	child.stdout.on("data", () => {
		// Drain output so a verbose background session cannot block on a full pipe.
	});
	child.stderr.on("data", (data: { toString(): string }) => {
		stderr = `${stderr}${data.toString()}`.slice(-4000);
	});
	child.on("error", (error: Error) => {
		rpcProcesses.delete(record.id);
		const current = readSession(record.id);
		if (!current || current.status === "closed" || current.status === "archived") return;
		writeSession({
			...current,
			status: "failed",
			pid: undefined,
			lastError: error.message,
			updatedAt: nowIso(),
		});
	});
	child.on("close", (code: number | null) => {
		rpcProcesses.delete(record.id);
		const current = readSession(record.id);
		if (!current || current.status === "closed" || current.status === "archived") return;
		writeSession({
			...current,
			status: code === 0 ? "waiting" : "failed",
			pid: undefined,
			lastError: code === 0 ? current.lastError : stderr.trim() || `Pi RPC exited with ${code}`,
			updatedAt: nowIso(),
		});
	});

	const next: SessionRecord = {
		...record,
		status: record.status === "focused" ? "focused" : "running",
		pid: child.pid,
		lastStartedAt: nowIso(),
		lastPrompt: prompt?.trim() || record.lastPrompt,
		lastError: undefined,
	};
	writeSession(next);
	if (prompt?.trim()) {
		globalThis.setTimeout(() => {
			writeRpcCommand(next, { type: "prompt", message: prompt.trim() });
		}, 100);
	}
	return next;
}

function startDetachedSession(record: SessionRecord, prompt?: string): SessionRecord {
	if (!record.piSessionFile) throw new Error(`Context session ${record.id} has no Pi session file.`);
	const live = normalizeLiveStatus(record);
	if (live.pid && isPidAlive(live.pid) && live.rpc?.fifoPath) {
		if (prompt?.trim()) writeRpcCommand(live, { type: "prompt", message: prompt.trim(), streamingBehavior: "followUp" });
		const next = { ...live, status: "running" as const, lastPrompt: prompt?.trim() || live.lastPrompt, updatedAt: nowIso() };
		writeSession(next);
		return next;
	}

	const paths = rpcPaths(live.id);
	ensureDir(LOGS_DIR);
	ensureFifo(paths.fifoPath);
	const args = ["--mode", "rpc", "--session", live.piSessionFile];
	if (live.model) args.push("--model", live.model);
	if (live.thinking) args.push("--thinking", live.thinking);
	appendCliToolScope(args, live.allowedTools);
	const invocation = getPiInvocation(args);
	const command = `tail -f ${shellQuote(paths.fifoPath)} | ${shellQuote(invocation.command)} ${invocation.args.map(shellQuote).join(" ")} >> ${shellQuote(paths.logPath)} 2>&1`;
	const child = spawn("/bin/sh", ["-c", command], {
		cwd: live.workspacePath,
		detached: true,
		stdio: "ignore",
	});
	child.unref();
	const next: SessionRecord = {
		...live,
		status: "running",
		pid: child.pid,
		lastStartedAt: nowIso(),
		lastPrompt: prompt?.trim() || live.lastPrompt,
		lastError: undefined,
		rpc: { fifoPath: paths.fifoPath, logPath: paths.logPath, command: "pi --mode rpc", startedAt: nowIso(), detached: true },
		updatedAt: nowIso(),
	};
	writeSession(next);
	if (prompt?.trim()) {
		for (let attempt = 0; attempt < 5; attempt += 1) {
			if (sendDetachedRpcCommand(next, { type: "prompt", message: prompt.trim(), streamingBehavior: "followUp" })) break;
			spawnSync("sleep", ["0.2"], { stdio: "ignore" });
		}
	}
	return next;
}

function stopSessionProcess(session: SessionRecord) {
	const child = rpcProcesses.get(session.id);
	if (child && !child.killed) child.kill();
	rpcProcesses.delete(session.id);
	if (session.pid && isPidAlive(session.pid)) {
		try {
			process.kill(-session.pid, "SIGTERM");
		} catch {
			try { process.kill(session.pid, "SIGTERM"); } catch {}
		}
	}
}

async function materializeSession(ctx: ExtensionContext, params: SessionParams, event?: InboxEventRecord) {
	const contextId = params.contextId?.trim();
	if (!contextId) throw new Error("contextId is required.");
	const context = readStoredRecord<ContextRecord>("context", contextId);
	if (!context) throw new Error(`context not found: ${contextId}`);
	const { repoUrl, sourceCwd } = await resolveRepoSource(ctx, context, params);
	const branch = params.branch?.trim() || defaultBranchFor(context);
	const baseKey = params.sessionKey?.trim() || defaultManualSessionKey(context.id, repoUrl, branch);
	const sessionKey = params.forceNew ? `${baseKey}:run-${Date.now().toString(36)}` : baseKey;
	const existing = params.forceNew ? undefined : findSessionByKey(context.id, sessionKey);
	const shouldStart = params.start ?? context.sessionStartPolicy === "automatic";

	if (existing) {
		let live = normalizeLiveStatus(existing);
		let persistedLive = live !== existing;
		if (live.status === "closed" || live.status === "archived") {
			live = {
				...live,
				status: "waiting",
				closedAt: undefined,
				archivedAt: undefined,
				lastError: undefined,
				updatedAt: nowIso(),
			};
			persistedLive = true;
		}
		if (persistedLive) writeSession(live);
		live = attachInboxEventToSession(live, event);
		if (event) writeSession(live);
		live = await refreshExistingContextWorkspace(live, context, repoUrl, sourceCwd, branch, params);
		writeSession(live);
		const model = params.model?.trim();
		const thinking = params.thinking?.trim();
		if (model || thinking) {
			live = {
				...live,
				model: model || live.model,
				thinking: thinking || live.thinking,
				updatedAt: nowIso(),
			};
			writeSession(live);
		}
		const accessLive = applyContextAccessDefaults(live, context, params);
		if (!sameJson(accessLive.allowedTools, live.allowedTools) || !sameJson(accessLive.permissions, live.permissions) || accessLive.permissionProfilePath !== live.permissionProfilePath) {
			live = { ...accessLive, updatedAt: nowIso() };
			writeSession(live);
		}
		if (shouldStart && refreshBlocksAutomaticStart(live)) {
			live = { ...live, status: "failed", updatedAt: nowIso() };
			writeSession(live);
		} else if (shouldStart) live = startSession(live, params.prompt);
		else if (params.prompt?.trim()) {
			live = { ...live, lastPrompt: params.prompt.trim(), updatedAt: nowIso() };
			writeSession(live);
		}
		return { session: live, reused: true, context };
	}

	const id = safeStorageName(`${context.id}-${sessionKey}`).slice(0, 120);
	const workspaceRefreshPolicy = workspaceRefreshPolicyFor(context, params);
	const { workspacePath, reused, refresh } = await ensureShallowWorkspace(context, id, repoUrl, branch, workspaceRefreshPolicy);
	const parentSessionFile = params.fork === false ? undefined : ctx.sessionManager.getSessionFile();
	const name = params.name?.trim() || `${context.name ?? context.id}: ${branch}`;
	const piSessionFile = createPiSessionFile(workspacePath, name, parentSessionFile);
	const at = nowIso();
	let record: SessionRecord = {
		id,
		contextId: context.id,
		sessionKey,
		name,
		branch,
		repoUrl,
		sourceCwd,
		workspacePath,
		workspaceReused: reused,
		workspaceIsolation: "shallow-clone",
		workspaceRefreshPolicy,
		workspaceRefresh: refresh,
		piSessionFile,
		parentSessionFile,
		model: params.model?.trim() || context.model,
		thinking: params.thinking?.trim() || context.thinking,
		status: "waiting",
		startPolicy: context.sessionStartPolicy ?? "manual",
		lastPrompt: params.prompt?.trim(),
		// A session materialized from a claimed event inherits that run's id, threading
		// the causal chain from claim -> route -> session. Manual sessions have none.
		runId: event?.runId,
		inboxEvent: event ? inboxEventRef(event) : undefined,
		createdAt: at,
		updatedAt: at,
	};
	record = applyContextAccessDefaults(record, context, params);
	writeSession(record);
	journalAppend({ kind: "session_created", actor: { type: "system" }, sessionId: record.id, contextId: record.contextId, runId: record.runId });
	if (shouldStart) record = startSession(record, params.prompt);
	return { session: record, reused: false, context };
}

function itemIdentity(item: Record<string, unknown>, index: number): string {
	const number = item.number ?? item.pr ?? item.id ?? item.url ?? item.html_url;
	return number == null ? `item-${index}` : String(number);
}

function itemFingerprint(item: Record<string, unknown>): string {
	const selected = {
		number: item.number ?? item.pr ?? item.id,
		title: item.title,
		state: item.state,
		url: item.url ?? item.html_url,
		draft: item.draft ?? item.isDraft,
		branch: item.branch ?? item.headRefName,
		base: item.base,
		headRefOid: item.headRefOid,
		headSha: headShaFromItem(item),
		head: isRecord(item.head) ? item.head.sha : undefined,
		updatedAt: item.updatedAt ?? item.updated_at,
		mergeable: item.mergeable,
		mergeableState: item.mergeableState ?? item.mergeable_state,
		ci: item.ci,
		checks: item.checks ?? item.checkRuns ?? item.statusCheckRollup,
		reviewDecision: item.reviewDecision ?? item.reviewState,
		requestedChanges: item.requestedChanges ?? item.humanChangesRequested ?? item.human_changes_requested,
		reviewedByMe: item.reviewedByMe,
		labels: item.labels,
		requestedReviewers: item.requestedReviewers,
		requestedTeams: item.requestedTeams,
		changed: item.changed,
	};
	return hashText(stableStringify(selected));
}


function normalizePollItems(raw: unknown): Record<string, unknown>[] {
	if (Array.isArray(raw)) return raw.filter(isRecord);
	if (isRecord(raw)) {
		for (const key of ["items", "prs", "pullRequests", "pull_requests", "results", "events"]) {
			const value = raw[key];
			if (Array.isArray(value)) return value.filter(isRecord);
		}
		return [raw];
	}
	return [];
}

function explicitPollEvents(raw: unknown): Record<string, unknown>[] {
	if (Array.isArray(raw)) return raw.filter((item): item is Record<string, unknown> => isRecord(item) && typeof item.type === "string");
	if (isRecord(raw) && Array.isArray(raw.events)) {
		return raw.events.filter((item): item is Record<string, unknown> => isRecord(item) && typeof item.type === "string");
	}
	return [];
}

function eventFromExplicit(monitor: MonitorRecord, event: Record<string, unknown>, inboxId: string): InboxEventRecord {
	const at = nowIso();
	const id = optionalString(event.id, "event.id") || newEventId();
	const type = optionalString(event.type, "event.type") || "sourceType_event";
	const dedupeKey = optionalString(event.dedupeKey, "event.dedupeKey") || `${monitor.id}:${type}:${hashText(stableStringify(event))}`;
	return {
		id,
		inboxId,
		contextId: monitor.contextId,
		monitorId: monitor.id,
		type,
		dedupeKey,
		source: optionalString(event.source, "event.source") || monitor.sourceType || monitor.sourceId,
		payload: event.payload ?? event,
		payloadPreview: payloadPreview(event.payload ?? event),
		status: "pending",
		attempts: 0,
		createdAt: at,
		updatedAt: at,
	};
}

function eventsFromPollItems(monitor: MonitorRecord, items: Record<string, unknown>[], inboxId: string) {
	const previous = monitorCursorItems(monitor);
	const previousMeta = monitorCursorMeta(monitor);
	const nextItems: Record<string, string> = {};
	const nextMeta: Record<string, Record<string, unknown>> = {};
	const events: InboxEventRecord[] = [];
	for (const [index, item] of items.entries()) {
		const identity = itemIdentity(item, index);
		const fingerprint = itemFingerprint(item);
		nextItems[identity] = fingerprint;
		const itemMeta = pollItemMeta(item, previousMeta[identity]);
		nextMeta[identity] = itemMeta;
		const prior = previous[identity];
		if (prior === fingerprint) continue;
		for (const spec of eventSpecsForPollItem(monitor, item, prior, previousMeta[identity], itemMeta)) {
			const at = nowIso();
			events.push({
				id: `de_${safeStorageName(`${monitor.id}-${identity}-${spec.type}-${fingerprint}`).slice(0, 96)}`,
				inboxId,
				contextId: monitor.contextId,
				monitorId: monitor.id,
				type: spec.type,
				dedupeKey: `${monitor.id}:${identity}:${spec.type}:${fingerprint}`,
				source: monitor.sourceType || monitor.sourceId || "sourceType",
				payload: spec.payload,
				payloadPreview: payloadPreview(spec.payload),
				status: "pending",
				attempts: 0,
				createdAt: at,
				updatedAt: at,
			});
		}
	}
	return { events, nextItems, nextMeta };
}

async function runPoll(monitor: MonitorRecord, cwd: string): Promise<{ rawText: string; parsed: unknown }> {
	const poll = monitor.poll ?? {};
	if (Array.isArray(poll.events) || Array.isArray(poll.sampleEvents) || Array.isArray(poll.items) || Array.isArray(poll.sampleItems)) {
		const parsed = poll.events || poll.sampleEvents ? { events: poll.events ?? poll.sampleEvents } : { items: poll.items ?? poll.sampleItems };
		return { rawText: JSON.stringify(parsed), parsed };
	}
	const tool = optionalString(poll.tool, "poll.tool") ?? "pr-tools";
	if (tool === "github-prs") {
		return runGithubPrPoll(poll, cwd);
	}
	if (tool !== "pr-tools") {
		throw new Error(`Unsupported monitor poll tool: ${tool}. Supported tools: pr-tools, github-prs, and sample events.`);
	}
	const command = optionalString(poll.command, "poll.command") ?? "list --state open --author all --limit 50 --json";
	const rawText = await runPrTools(command, cwd);
	return { rawText, parsed: extractJsonValue(rawText) ?? rawText };
}

async function checkSource(ctx: ExtensionContext, params: MonitorRuntimeParams) {
	const sourceId = params.sourceId || params.id;
	if (!sourceId) throw new Error("source_check requires sourceId or id.");
	const source = readStoredRecord<SourceRecord>("source", sourceId);
	if (!source) throw new Error(`source not found: ${sourceId}`);
	const check = source.check ?? {};
	const tool = optionalString(check.tool ?? source.tool, "check.tool") ?? "pr-tools";
	const cwd = params.cwd || ctx.cwd;
	try {
		let output: string;
		if (tool === "pr-tools") {
			const command = optionalString(check.command, "check.command") ?? "list --state open --author all --limit 5";
			output = await runPrTools(command, cwd);
		} else {
			throw new Error(`Unsupported source check tool: ${tool}`);
		}
		const next: SourceRecord = {
			...source,
			lastCheckAt: nowIso(),
			lastCheckOk: true,
			lastCheckOutput: output.slice(0, 4000),
			lastCheckError: undefined,
			updatedAt: nowIso(),
		};
		writeStoredRecord(next);
		return { source: next, ok: true, output };
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		const next: SourceRecord = {
			...source,
			lastCheckAt: nowIso(),
			lastCheckOk: false,
			lastCheckError: message,
			updatedAt: nowIso(),
		};
		writeStoredRecord(next);
		return { source: next, ok: false, error: message };
	}
}

function updateSchedulerAfterTick(monitorId: string, ok: boolean, error?: string) {
	const current = readScheduler(monitorId);
	if (!current) return;
	const now = Date.now();
	const consecutiveFailures = ok ? 0 : current.consecutiveFailures + 1;
	const backoffMs = ok ? 0 : computeDispatchBackoffMs(consecutiveFailures, current.intervalMs);
	writeScheduler({
		...current,
		status: ok ? current.status : "failed",
		lastTickAt: nowIso(),
		nextTickAt: new Date(now + (ok ? current.intervalMs : backoffMs)).toISOString(),
		consecutiveFailures,
		backoffMs,
		lastError: error,
		lock: undefined,
	});
	// Feed the circuit breaker after persisting backoff/timing. recordMonitorOutcome
	// merges circuit state onto the freshly-written record (and may trip it open).
	recordMonitorOutcome(monitorId, ok, error, now);
}

async function tickMonitor(ctx: ExtensionContext, params: MonitorRuntimeParams) {
	const monitorId = params.monitorId || params.id;
	if (!monitorId) throw new Error("tick requires monitorId or id.");
	const monitor = readStoredRecord<MonitorRecord>("monitor", monitorId);
	if (!monitor) throw new Error(`monitor not found: ${monitorId}`);
	const context = readStoredRecord<ContextRecord>("context", monitor.contextId);
	const inboxId = params.inboxId || monitorInboxId(monitor);
	const cwd = resolveCwd(ctx, context, params);
	const tickId = newTickId();

	const currentScheduler = readScheduler(monitor.id);
	const lock = currentScheduler?.lock;
	if (lock && Date.parse(lock.expiresAt) > Date.now()) {
		return { monitor, inboxId, tickId, skipped: true, reason: `monitor is locked by ${lock.owner}` };
	}
	if (currentScheduler) {
		writeScheduler({
			...currentScheduler,
			lock: {
				owner: tickId,
				startedAt: nowIso(),
				expiresAt: new Date(Date.now() + LOCK_TTL_MS).toISOString(),
			},
		});
	}

	try {
		const { rawText, parsed } = await runPoll(monitor, cwd);
		const explicit = explicitPollEvents(parsed);
		const items = explicit.length ? [] : normalizePollItems(parsed);
		const fromExplicit = explicit.map((event) => eventFromExplicit(monitor, event, inboxId));
		const fromItems = eventsFromPollItems(monitor, items, inboxId);
		const candidateEvents = [...fromExplicit, ...fromItems.events];
		const emitted: InboxEventRecord[] = [];
		const duplicates: InboxEventRecord[] = [];
		for (const event of candidateEvents) {
			const persisted = persistInboxEvent(event);
			if (persisted.duplicate) duplicates.push(persisted.event);
			else {
				emitted.push(persisted.event);
				// The tick path persists directly (no inbox_events tool hop), so it
				// journals event_created itself — same fail-soft record as the tool path.
				journalAppend({
					kind: "event_created",
					actor: { type: "system" },
					eventId: persisted.event.id,
					contextId: persisted.event.contextId ?? monitor.contextId,
					data: { inboxId: persisted.event.inboxId, type: persisted.event.type },
				});
			}
		}

		const nextCursor = explicit.length
			? {
					...(monitor.cursor ?? {}),
					lastPollAt: nowIso(),
					lastOutputHash: hashText(rawText),
				}
			: {
					...(monitor.cursor ?? {}),
					items: fromItems.nextItems,
					meta: fromItems.nextMeta,
					lastPollAt: nowIso(),
					lastOutputHash: hashText(rawText),
				};
		const nextMonitor: MonitorRecord = {
			...monitor,
			cursor: nextCursor,
			lastTickAt: nowIso(),
			lastRunId: tickId,
			updatedAt: nowIso(),
		};
		writeStoredRecord(nextMonitor);
		updateSchedulerAfterTick(monitor.id, true);
		const tickRecord = {
			channel: "contexts.monitor.tick",
			monitorId: monitor.id,
			inboxId,
			emitted: emitted.length,
			duplicates: duplicates.length,
		};
		currentPi?.events.emit("bus:record", tickRecord);
		journalBusRecord(tickRecord);
		return { monitor: nextMonitor, inboxId, tickId, emitted, duplicates, parsedPreview: payloadPreview(parsed) };
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		updateSchedulerAfterTick(monitor.id, false, message);
		const failedRecord = { channel: "contexts.monitor.tick.failed", monitorId: monitor.id, error: message };
		currentPi?.events.emit("bus:record", failedRecord);
		journalBusRecord(failedRecord);
		throw error;
	}
}

function routeMatches(route: Record<string, unknown>, event: InboxEventRecord): boolean {
	const expected = route.event ?? route.type ?? route.on;
	if (Array.isArray(expected)) return expected.includes(event.type);
	return expected == null || expected === event.type;
}

function buildRouteRequest(contextRecord: ContextRecord | undefined, monitor: MonitorRecord, event: InboxEventRecord, route: Record<string, unknown>) {
	const context = {
		context: contextRecord,
		monitor,
		event,
		payload: event.payload,
		pr: isRecord(event.payload) ? event.payload.number ?? event.payload.pr ?? event.payload.id : undefined,
	};
	const action = optionalString(route.action, "route.action") ?? "subagent";
	if (action === "tool_code") {
		return {
			tool: "tool_code",
			args: {
				saved: renderTemplate(route.saved, context),
				code: renderTemplate(route.code, context),
				name: renderTemplate(route.name ?? `${monitor.id}-${event.id}`, context),
				args: { context: contextRecord, monitor, event, payload: event.payload },
				allowedTools: route.allowedTools ?? contextRecord?.allowedTools,
				background: route.background ?? true,
			},
		};
	}
	if (action === "subagent") {
		const task =
			optionalString(renderTemplate(route.task, context), "route.task") ||
			[
				`Review inbox event ${event.id} from monitor ${monitor.id}.`,
				`Event type: ${event.type}`,
				`Payload: ${payloadPreview(event.payload)}`,
				"Focus only on the reasoning/review work. The monitor already detected and deduped the event.",
			].join("\n");
		return {
			tool: "subagent",
			args: {
				agent: renderTemplate(route.agent ?? "reviewer", context),
				task,
				cwd: renderTemplate(route.cwd ?? contextRecord?.cwd, context),
				model: renderTemplate(route.model ?? contextRecord?.model, context),
				thinking: renderTemplate(route.thinking ?? contextRecord?.thinking, context),
				workspaceMode: renderTemplate(route.workspaceMode ?? "fork", context),
				baseRef: renderTemplate(route.baseRef, context),
				worktreeBaseDir: renderTemplate(route.worktreeBaseDir, context),
				goal: renderTemplate(route.goal, context),
				allowedTools: renderTemplate(route.allowedTools ?? contextRecord?.allowedTools, context),
				permissions: renderTemplate(route.permissions ?? contextRecord?.permissions, context),
				resultKey: renderTemplate(route.resultKey ?? `${monitor.id}-${event.id}`, context),
				background: route.background ?? true,
			},
		};
	}
	if (action === "context_session") {
		// A route can CHAIN onto another context: route.targetContextId materializes the
		// session on a different context (a workflow edge), defaulting to the monitor's
		// own context. The target context's record supplies the session defaults.
		const explicitTarget = optionalString(renderTemplate(route.targetContextId, context), "route.targetContextId");
		const targetContextId = explicitTarget || monitor.contextId;
		const targetContext =
			targetContextId === monitor.contextId ? contextRecord : readStoredRecord<ContextRecord>("context", targetContextId);
		if (explicitTarget && !targetContext) {
			throw new Error(`route.targetContextId references unknown context: ${explicitTarget}`);
		}
		const branch =
			optionalString(renderTemplate(route.branch, context), "route.branch") ||
			branchFromPayload(event.payload) ||
			optionalString(renderTemplate(targetContext?.defaultBranch, context), "context.defaultBranch") ||
			"main";
		const sessionKey =
			optionalString(renderTemplate(route.sessionKey, context), "route.sessionKey") ||
			(event.type.startsWith("pr_") || event.type === "new_pr"
				? `review-pr:${context.pr ?? event.id}`
				: `${monitor.id}:${event.type}:${event.id}`);
		const prompt =
			optionalString(renderTemplate(route.prompt ?? route.task, context), "route.prompt") ||
			[
				`You are working inside ${targetContext?.name ?? targetContext?.id ?? targetContextId}.`,
				`Monitor ${monitor.id} materialized inbox event ${event.inboxId}/${event.id}.`,
				`Event type: ${event.type}`,
				`Payload: ${payloadPreview(event.payload)}`,
				"Do only the LLM reasoning/action required by this event. The monitor already detected and deduped it.",
			].join("\n");
		return {
			tool: "context_session",
			args: {
				action: "enter",
				contextId: targetContextId,
				sessionKey,
				branch,
				name: renderTemplate(route.name ?? `${targetContext?.name ?? targetContextId}: ${sessionKey}`, context),
				prompt,
				model: renderTemplate(route.model ?? targetContext?.model, context),
				thinking: renderTemplate(route.thinking ?? targetContext?.thinking, context),
				allowedTools: renderTemplate(route.allowedTools ?? targetContext?.allowedTools, context),
				permissions: renderTemplate(route.permissions ?? targetContext?.permissions, context),
				workspaceRefreshPolicy: renderTemplate(route.workspaceRefreshPolicy ?? targetContext?.workspaceRefreshPolicy, context),
				start: route.start,
				forceNew: route.forceNew,
				fork: route.fork ?? false,
			},
		};
	}
	if (action === "message") {
		return {
			tool: "user_message",
			args: {
				message: renderTemplate(route.message ?? payloadPreview(event.payload), context),
			},
		};
	}
	return {
		tool: action,
		args: renderTemplate(route.args ?? {}, context),
	};
}

function deliveryText(request: { tool: string; args: unknown }, event: InboxEventRecord) {
	return [
		"Run this pre-decided context route. The monitor already detected and deduped the sourceType event; do not re-decide whether the event exists.",
		"",
		`Inbox event: ${event.inboxId}/${event.id}`,
		`Tool: ${request.tool}`,
		"Arguments:",
		JSON.stringify(request.args, null, 2),
		"",
		"Call the specified tool with these arguments. After the tool returns, update the inbox event status to completed or failed using inbox_events.",
	].join("\n");
}

async function dispatchMonitorEvents(pi: ExtensionAPI, ctx: ExtensionContext, params: MonitorRuntimeParams) {
	const monitorId = params.monitorId || params.id;
	if (!monitorId) throw new Error("dispatch requires monitorId or id.");
	const monitor = readStoredRecord<MonitorRecord>("monitor", monitorId);
	if (!monitor) throw new Error(`monitor not found: ${monitorId}`);
	const context = readStoredRecord<ContextRecord>("context", monitor.contextId);
	const inboxId = params.inboxId || monitorInboxId(monitor);
	const workingHoursGate = evaluateMonitorWorkingHours(monitor);
	if (!params.force && !workingHoursGate.allowed) {
		return {
			monitor,
			inboxId,
			dispatched: [],
			delivered: false,
			skipped: true,
			reason: workingHoursGate.reason,
			localTime: workingHoursGate.localTime,
			nextActiveAt: workingHoursGate.nextActiveAt,
		};
	}
	const intervalMs = readScheduler(monitorId)?.intervalMs ?? monitor.intervalMs ?? 5 * 60_000;
	const dispatchId = newTickId();
	const now = Date.now();
	// Recover any routed-but-orphaned events before reading the pending set.
	const reclaimed = reclaimStuckRoutes(inboxId, intervalMs, now);
	// Reclaimed (requeued) events re-enter the causal chain; journal each on the run.
	for (const event of reclaimed) {
		journalAppend({ kind: "event_requeued", actor: { type: "system" }, runId: event.runId, eventId: event.id, contextId: event.contextId });
	}
	// Dispatch-eligible: fresh pending events, plus failed events whose backoff has
	// elapsed (a failed event with a future nextRetryAt is gated out until then).
	const events = listInboxEvents(inboxId, params.limit ?? 20).filter((event) => {
		if (event.status === "pending") return !event.nextRetryAt || Date.parse(event.nextRetryAt) <= now;
		if (event.status === "failed") return !!event.nextRetryAt && Date.parse(event.nextRetryAt) <= now;
		return false;
	});
	const dispatched: Array<{ event: InboxEventRecord; request?: { tool: string; args: unknown }; reason?: string }> = [];
	let sawFailure = false;
	let sawSuccess = false;
	for (const event of events) {
		const route = (monitor.routes ?? []).find((candidate) => routeMatches(candidate, event));
		if (!route) {
			const ignored: InboxEventRecord = { ...releaseRouteLease(event), status: "ignored", error: "No matching route.", updatedAt: nowIso() };
			writeInboxEvent(ignored);
			dispatched.push({ event: ignored, reason: "No matching route." });
			continue;
		}
		// Claim the per-event processing lease; skip if another dispatcher holds it.
		const claimed = claimRouteLease(event, dispatchId, now);
		if (!claimed) {
			dispatched.push({ event, reason: "Route lease held by another dispatcher." });
			continue;
		}
		// Mint a runId once per event, on first claim; retries of the same event
		// reuse it so one run spans the whole causal chain. Persist it onto the
		// event record so it survives across dispatches (and threads into the session).
		const runId = event.runId ?? newRunId();
		const leased: InboxEventRecord = { ...claimed, runId };
		if (claimed.runId !== runId) writeInboxEvent(leased);
		journalAppend({ kind: "event_claimed", actor: { type: "system" }, runId, eventId: leased.id, contextId: leased.contextId });
		// One bad event must not abort its siblings (load-bearing for DLQ + isolation).
		try {
			const request = buildRouteRequest(context, monitor, leased, route);
			let materialized: unknown;
			if (request.tool === "context_session" && isRecord(request.args)) {
				materialized = await materializeSession(
					ctx,
					{
						action: "enter",
						contextId: optionalString(request.args.contextId, "contextId"),
						sessionKey: optionalString(request.args.sessionKey, "sessionKey"),
						branch: optionalString(request.args.branch, "branch"),
						name: optionalString(request.args.name, "name"),
						prompt: optionalString(request.args.prompt, "prompt"),
						model: optionalString(request.args.model, "model"),
						thinking: optionalString(request.args.thinking, "thinking"),
						allowedTools: assertStringArray(request.args.allowedTools, "allowedTools"),
						permissions: normalizeSessionPermissions(request.args.permissions),
						workspaceRefreshPolicy: optionalWorkspaceRefreshPolicy(request.args.workspaceRefreshPolicy, "workspaceRefreshPolicy"),
						start: optionalBoolean(request.args.start, "start"),
						forceNew: optionalBoolean(request.args.forceNew, "forceNew"),
						fork: optionalBoolean(request.args.fork, "fork"),
					},
					leased,
				);
			}
			const routed: InboxEventRecord = {
				...appendAttempt(releaseRouteLease(leased), { at: nowIso(), owner: dispatchId, status: "routed" }),
				status: "routed",
				attempts: leased.attempts + 1,
				routeResult: materialized ? { request, materialized } : request,
				routedAt: nowIso(),
				nextRetryAt: undefined,
				error: undefined,
				updatedAt: nowIso(),
			};
			writeInboxEvent(routed);
			journalAppend({ kind: "event_routed", actor: { type: "system" }, runId, eventId: routed.id, contextId: routed.contextId });
			dispatched.push({ event: routed, request });
			sawSuccess = true;
			if (params.deliver && request.tool !== "context_session") {
				pi.sendUserMessage(deliveryText(request, routed), { deliverAs: "followUp" });
			}
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			const failed = markEventForRetry(leased, dispatchId, message, intervalMs, now);
			// event_failed for the retry; markEventForRetry dead-letters at the retry
			// cap, so also journal event_dead_lettered when this attempt was terminal.
			journalAppend({ kind: "event_failed", actor: { type: "system" }, runId, eventId: leased.id, contextId: leased.contextId, data: { error: message } });
			if (failed.status === "dead_lettered") {
				journalAppend({ kind: "event_dead_lettered", actor: { type: "system" }, runId, eventId: leased.id, contextId: leased.contextId, data: { finalError: message } });
			}
			dispatched.push({ event: failed, reason: message });
			sawFailure = true;
		}
	}
	// Feed the circuit breaker: any dispatch failure counts as a monitor failure.
	// Successes only reset the breaker when there were no failures this pass.
	if (sawFailure) recordMonitorOutcome(monitorId, false, "dispatch failure");
	else if (sawSuccess) recordMonitorOutcome(monitorId, true);
	return { monitor, inboxId, dispatched, delivered: !!params.deliver, reclaimed: reclaimed.map((event) => event.id) };
}

// When a circuit-open cooldown elapses, flip the scheduler back to running so
// scheduleNext will arm a probe tick, then schedule it. circuitGate inside the
// timer transitions the breaker to half-open on the probe.
function scheduleResumeFromCircuit(pi: ExtensionAPI, ctx: ExtensionContext, monitorId: string) {
	const record = readScheduler(monitorId);
	if (!record || record.status !== "circuit_open") return;
	writeScheduler({ ...record, status: "running", nextTickAt: new Date(Date.now() + 1_000).toISOString() });
	scheduleNext(pi, ctx, monitorId);
}

function scheduleNext(pi: ExtensionAPI, ctx: ExtensionContext, monitorId: string) {
	const record = readScheduler(monitorId);
	if (!record || record.status !== "running") return;
	const delay = Math.max(1_000, Date.parse(record.nextTickAt ?? "") - Date.now() || record.intervalMs);
	const existing = schedulerTimers.get(monitorId);
	if (existing) globalThis.clearTimeout(existing);
	const timer = globalThis.setTimeout(async () => {
		const currentAtFire = readScheduler(monitorId) ?? record;
		if (currentAtFire.status !== "running" && currentAtFire.status !== "circuit_open") {
			schedulerTimers.delete(monitorId);
			return;
		}
		const monitor = readStoredRecord<MonitorRecord>("monitor", monitorId);
		// A monitor disabled or deleted mid-run must stop ticking without waiting for
		// a restart. Mirror the restart-recovery branch: stop the scheduler, clear the
		// lock, and drop the timer. (Manual monitor_runtime tick/dispatch stay allowed.)
		if (!monitor || monitor.enabled === false) {
			writeScheduler({ ...currentAtFire, status: "stopped", stoppedAt: nowIso(), lock: undefined });
			schedulerTimers.delete(monitorId);
			return;
		}
		const workingHoursGate: WorkingHoursGate = evaluateMonitorWorkingHours(monitor);
		if (!workingHoursGate.allowed) {
			const current = readScheduler(monitorId) ?? record;
			writeScheduler({
				...current,
				status: "running",
				nextTickAt: workingHoursGate.nextActiveAt ?? nextSchedulerTickAt(monitorId, current.intervalMs),
				lastSkipAt: nowIso(),
				lastSkipReason: workingHoursGate.reason,
				lock: undefined,
			});
			const skipRecord = {
				channel: "contexts.monitor.scheduler.skipped",
				monitorId,
				reason: workingHoursGate.reason,
				nextActiveAt: workingHoursGate.nextActiveAt,
			};
			currentPi?.events.emit("bus:record", skipRecord);
			journalBusRecord(skipRecord);
			scheduleNext(pi, ctx, monitorId);
			return;
		}
		// Circuit breaker: skip the tick while open (cooldown not yet elapsed), and
		// re-arm at openUntil so we probe once the breaker half-opens.
		const gateRecord = readScheduler(monitorId) ?? record;
		const gate = circuitGate(gateRecord);
		if (!gate.allowed) {
			const reopenAt = gate.openUntil ? Math.max(Date.parse(gate.openUntil) - Date.now(), 1_000) : gateRecord.intervalMs;
			writeScheduler({
				...gateRecord,
				status: "circuit_open",
				nextTickAt: new Date(Date.now() + reopenAt).toISOString(),
				lastSkipAt: nowIso(),
				lastSkipReason: gate.reason,
			});
			const reopenTimer = globalThis.setTimeout(() => scheduleResumeFromCircuit(pi, ctx, monitorId), reopenAt);
			schedulerTimers.set(monitorId, reopenTimer);
			return;
		}
		try {
			await tickMonitor(ctx, { id: monitorId });
			await dispatchMonitorEvents(pi, ctx, { id: monitorId, deliver: true });
		} catch {
			// tickMonitor records failure state.
		} finally {
			const next = readScheduler(monitorId);
			if (next?.status === "running" || next?.status === "failed") {
				const delayMs = Math.max(next?.backoffMs || next?.intervalMs || record.intervalMs, 1_000);
				writeScheduler({
					...(next ?? record),
					status: "running",
					nextTickAt: nextSchedulerTickAt(monitorId, delayMs),
				});
				scheduleNext(pi, ctx, monitorId);
			}
		}
	}, delay);
	schedulerTimers.set(monitorId, timer);
}

function startScheduler(pi: ExtensionAPI, ctx: ExtensionContext, params: MonitorRuntimeParams) {
	const monitorId = params.monitorId || params.id;
	if (!monitorId) throw new Error("start requires monitorId or id.");
	const monitor = readStoredRecord<MonitorRecord>("monitor", monitorId);
	if (!monitor) throw new Error(`monitor not found: ${monitorId}`);
	const intervalMs = Math.max(1_000, Math.floor(params.intervalMs ?? monitor.intervalMs ?? 5 * 60_000));
	const workingHoursGate = evaluateMonitorWorkingHours(monitor);
	const record: SchedulerRecord = {
		monitorId,
		status: "running",
		intervalMs,
		startedAt: readScheduler(monitorId)?.startedAt ?? nowIso(),
		updatedAt: nowIso(),
		nextTickAt: workingHoursGate.allowed
			? new Date(Date.now() + intervalMs).toISOString()
			: (workingHoursGate.nextActiveAt ?? new Date(Date.now() + intervalMs).toISOString()),
		consecutiveFailures: 0,
		backoffMs: 0,
		lastSkipAt: workingHoursGate.allowed ? undefined : nowIso(),
		lastSkipReason: workingHoursGate.allowed ? undefined : workingHoursGate.reason,
		circuit: { state: "closed", consecutiveFailures: 0 },
	};
	writeScheduler(record);
	journalAppend({ kind: "monitor_started", actor: { type: "user" }, contextId: monitor.contextId, data: { monitorId, intervalMs } });
	scheduleNext(pi, ctx, monitorId);
	return record;
}

function stopScheduler(params: MonitorRuntimeParams) {
	const monitorId = params.monitorId || params.id;
	if (!monitorId) throw new Error("stop requires monitorId or id.");
	const timer = schedulerTimers.get(monitorId);
	if (timer) globalThis.clearTimeout(timer);
	schedulerTimers.delete(monitorId);
	const existing = readScheduler(monitorId);
	const record: SchedulerRecord = {
		monitorId,
		status: "stopped",
		intervalMs: existing?.intervalMs ?? params.intervalMs ?? 5 * 60_000,
		startedAt: existing?.startedAt,
		stoppedAt: nowIso(),
		updatedAt: nowIso(),
		lastTickAt: existing?.lastTickAt,
		consecutiveFailures: existing?.consecutiveFailures ?? 0,
		backoffMs: 0,
		lastError: existing?.lastError,
		lastSkipAt: existing?.lastSkipAt,
		lastSkipReason: existing?.lastSkipReason,
		circuit: existing?.circuit,
	};
	writeScheduler(record);
	journalAppend({ kind: "monitor_stopped", actor: { type: "user" }, data: { monitorId } });
	return record;
}

// Restart recovery: re-arm running schedulers without wiping persisted backoff
// or circuit state (startScheduler hard-resets those, so it must NOT be used
// here). Clears expired locks, reclaims stuck routes, skips disabled monitors,
// and honors a still-open circuit by deferring the next tick to openUntil.
function recoverSchedulersOnStart(pi: ExtensionAPI, ctx: ExtensionContext) {
	const now = Date.now();
	for (const scheduler of listSchedulers(1000)) {
		const monitorId = scheduler.monitorId;
		const monitor = readStoredRecord<MonitorRecord>("monitor", monitorId);
		// Reclaim stuck routes regardless of run state so orphans don't linger.
		const intervalMs = scheduler.intervalMs ?? monitor?.intervalMs ?? 5 * 60_000;
		if (monitor) reclaimStuckRoutes(monitorInboxId(monitor), intervalMs, now);

		if (scheduler.status !== "running" && scheduler.status !== "circuit_open") continue;

		// A disabled or deleted monitor should not keep ticking.
		if (!monitor || monitor.enabled === false) {
			writeScheduler({ ...scheduler, status: "stopped", stoppedAt: nowIso(), lock: undefined });
			continue;
		}

		// Resume preserving backoff/circuit counters: clear only an expired lock.
		const lockLive = scheduler.lock ? Date.parse(scheduler.lock.expiresAt) > now : false;
		const resumed: SchedulerRecord = { ...scheduler, lock: lockLive ? scheduler.lock : undefined };

		const gate = circuitGate(resumed, now);
		if (!gate.allowed) {
			// Breaker still open: persist and defer re-arming until cooldown ends.
			const reopenAt = gate.openUntil ? Math.max(Date.parse(gate.openUntil) - now, 1_000) : resumed.intervalMs;
			writeScheduler({ ...resumed, status: "circuit_open" });
			const reopenTimer = globalThis.setTimeout(() => scheduleResumeFromCircuit(pi, ctx, monitorId), reopenAt);
			schedulerTimers.set(monitorId, reopenTimer);
			continue;
		}

		// circuitGate may have flipped open->half_open; resume as running.
		writeScheduler({ ...readScheduler(monitorId) ?? resumed, status: "running", lock: lockLive ? scheduler.lock : undefined });
		scheduleNext(pi, ctx, monitorId);
	}
}

function installWorkingTemplate(ctx: ExtensionContext, params: MonitorRuntimeParams) {
	const cwd = params.cwd || ctx.cwd;
	const at = nowIso();
	const existing = readStoredRecord<ContextRecord>("context", "working");
	const context: ContextRecord = {
		id: "working",
		kind: "context",
		name: existing?.name ?? "Builders",
		description: existing?.description ?? "Manual context for active work. No monitors or automatic routes are installed.",
		cwd,
		repoUrl: existing?.repoUrl,
		defaultBranch: existing?.defaultBranch ?? "main",
		workspaceBaseDir: existing?.workspaceBaseDir,
		workspaceIsolation: existing?.workspaceIsolation ?? "shallow-clone",
		workspaceRefreshPolicy: existing?.workspaceRefreshPolicy ?? "clean-only",
		sessionStartPolicy: "manual",
		model: existing?.model ?? "openai/gpt-5.5",
		thinking: existing?.thinking ?? "high",
		allowedTools: existing?.allowedTools ?? ["read", "grep", "find", "ls", "bash", "edit", "write", "tool_code", "subagent", "tend", "sessions", "inbox_events", "monitor_runtime", "pr-tools"],
		permissions: existing?.permissions,
		createdAt: existing?.createdAt ?? at,
		updatedAt: at,
	};
	writeStoredRecord(context);
	return { context };
}

async function ensureDefaultWorkingContext(ctx: ExtensionContext) {
	try {
		await syncContextCode(ctx, { id: "working", cwd: ctx.cwd });
		return readStoredRecord<ContextRecord>("context", "working") ?? installWorkingTemplate(ctx, { cwd: ctx.cwd }).context;
	} catch {
		return readStoredRecord<ContextRecord>("context", "working") ?? installWorkingTemplate(ctx, { cwd: ctx.cwd }).context;
	}
}

async function executeMonitorRuntime(pi: ExtensionAPI, ctx: ExtensionContext, params: MonitorRuntimeParams) {
	const action = params.action ?? "status";
	try {
		if (action === "status") {
			return {
				content: [
					{
						type: "text" as const,
						text: JSON.stringify(
							{
								counts: counts(),
								schedulers: listSchedulers(params.limit ?? 50).map(schedulerSummary),
							},
							null,
							2,
						),
					},
				],
				details: { counts: counts(), schedulers: listSchedulers(params.limit ?? 50).map(schedulerSummary) },
			};
		}
		if (action === "source_check") {
			const result = await checkSource(ctx, params);
			return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }], details: result, isError: !result.ok };
		}
		if (action === "tick") {
			const result = await tickMonitor(ctx, params);
			return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }], details: result };
		}
		if (action === "dispatch") {
			const result = await dispatchMonitorEvents(pi, ctx, params);
			return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }], details: result };
		}
		if (action === "start") {
			const result = startScheduler(pi, ctx, params);
			return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }], details: { scheduler: result } };
		}
		if (action === "stop") {
			const result = stopScheduler(params);
			return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }], details: { scheduler: result } };
		}
		if (action === "list_code") {
			const result = await listContextCode(ctx, params);
			return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }], details: result };
		}
		if (action === "plan_code") {
			const prepared = await paramsWithDiscoveredCiJobs(ctx, params);
			const result = await planContextCode(ctx, prepared.params);
			if (prepared.ciDiscovery) Object.assign(result, { ciDiscovery: prepared.ciDiscovery });
			return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }], details: result, isError: result.errors.length > 0 };
		}
		if (action === "sync_code") {
			const prepared = await paramsWithDiscoveredCiJobs(ctx, params);
			const result = await syncContextCode(ctx, prepared.params);
			if (prepared.ciDiscovery) Object.assign(result, { ciDiscovery: prepared.ciDiscovery });
			return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }], details: result };
		}
		if (action === "scaffold_code") {
			const scaffold = scaffoldContextCode(ctx, params);
			const plan = await planContextCode(ctx, { ...params, id: scaffold.id });
			const synced = params.sync ? await syncContextCode(ctx, { ...params, id: scaffold.id }) : undefined;
			const result = { ...scaffold, plan, synced };
			return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }], details: result, isError: plan.errors.length > 0 };
		}
		if (action === "discover_ci") {
			const result = await discoverCiJobs(ctx, params);
			return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }], details: result };
		}
		if (action === "get_recipe_params") {
			const result = await getRecipeParams(ctx, params);
			return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }], details: result };
		}
		if (action === "set_recipe_params") {
			const result = setRecipeParams(params);
			return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }], details: result };
		}
		if (action === "clear_recipe_params") {
			const result = clearRecipeParams(params);
			return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }], details: result };
		}
		if (action === "install_working_template") {
			const result = await syncContextCode(ctx, { ...params, id: "working" });
			return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }], details: result };
		}
		if (action === "install_babysit_prs_template") {
			const prepared = await paramsWithDiscoveredCiJobs(ctx, { ...params, id: "babysit-prs" });
			const result = await syncContextCode(ctx, prepared.params);
			if (prepared.ciDiscovery) Object.assign(result, { ciDiscovery: prepared.ciDiscovery });
			return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }], details: result };
		}
		if (action === "install_pr_reviewer_template") {
			const result = await syncContextCode(ctx, { ...params, id: "reviewers" });
			return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }], details: result };
		}
		if (action === "install_reviewers_template") {
			const result = await syncContextCode(ctx, { ...params, id: "reviewers" });
			return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }], details: result };
		}
		return { content: [{ type: "text" as const, text: `Unsupported action: ${action}` }], isError: true, details: {} };
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		return { content: [{ type: "text" as const, text: message }], isError: true, details: { error: message } };
	}
}
function executeInboxEvents(params: InboxEventsParams) {
	const action = params.action ?? "list";
	const inboxId = optionalString(params.inboxId ?? params.event?.inboxId, "inboxId")?.trim();
	if (!inboxId) {
		return { content: [{ type: "text" as const, text: "Missing inboxId." }], isError: true, details: {} };
	}

	if (action === "list") {
		const events = listInboxEvents(inboxId, params.limit ?? 50).map(summarizeInboxEvent);
		return { content: [{ type: "text" as const, text: JSON.stringify(events, null, 2) }], details: { events } };
	}

	if (action === "dead_letters") {
		const events = listDeadLetterEvents(inboxId, params.limit ?? 50).map(summarizeInboxEvent);
		return { content: [{ type: "text" as const, text: JSON.stringify(events, null, 2) }], details: { events } };
	}

	const id = optionalString(params.id ?? params.event?.id, "id")?.trim();
	if ((action === "get" || action === "update" || action === "delete" || action === "requeue") && !id) {
		return { content: [{ type: "text" as const, text: "Missing event id." }], isError: true, details: {} };
	}

	if (action === "requeue") {
		// Operator recovery: move a dead-lettered event back to pending for a retry.
		const archived = readJsonFile<InboxEventRecord>(deadLetterPath(inboxId, id!)) ?? readJsonFile<InboxEventRecord>(inboxEventPath(inboxId, id!));
		if (!archived) {
			return { content: [{ type: "text" as const, text: `dead-letter event not found: ${inboxId}/${id}` }], isError: true, details: {} };
		}
		const requeued: InboxEventRecord = {
			...releaseRouteLease(archived),
			status: "pending",
			retryCount: 0,
			nextRetryAt: undefined,
			error: undefined,
			deadLetter: undefined,
			updatedAt: nowIso(),
		};
		writeInboxEvent(requeued);
		rmSync(deadLetterPath(inboxId, id!), { force: true });
		journalAppend({ kind: "event_requeued", actor: { type: "user" }, runId: requeued.runId, eventId: requeued.id, contextId: requeued.contextId });
		return { content: [{ type: "text" as const, text: JSON.stringify(requeued, null, 2) }], details: { event: requeued } };
	}

	if (action === "get") {
		const event = readJsonFile<InboxEventRecord>(inboxEventPath(inboxId, id!));
		if (!event) {
			return { content: [{ type: "text" as const, text: `inbox event not found: ${inboxId}/${id}` }], isError: true, details: {} };
		}
		return { content: [{ type: "text" as const, text: JSON.stringify(event, null, 2) }], details: { event } };
	}

	if (action === "delete") {
		rmSync(inboxEventPath(inboxId, id!), { force: true });
		return { content: [{ type: "text" as const, text: `Deleted inbox event ${inboxId}/${id}` }], details: { deleted: { inboxId, id } } };
	}

	if (action === "emit") {
		try {
			const event = normalizeInboxEvent(params);
			const persisted = persistInboxEvent(event);
			// A NEW event enters the causal chain; a duplicate is already recorded.
			if (!persisted.duplicate) {
				const contextId = persisted.event.contextId ?? readStoredRecord<InboxRecord>("inbox", persisted.event.inboxId)?.contextId;
				journalAppend({
					kind: "event_created",
					actor: { type: "system" },
					eventId: persisted.event.id,
					contextId,
					data: { inboxId: persisted.event.inboxId, type: persisted.event.type },
				});
			}
			return {
				content: [{ type: "text" as const, text: JSON.stringify(persisted.event, null, 2) }],
				details: persisted,
			};
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			return { content: [{ type: "text" as const, text: message }], isError: true, details: { error: message } };
		}
	}

	if (action === "update") {
		const event = readJsonFile<InboxEventRecord>(inboxEventPath(inboxId, id!));
		if (!event) {
			return { content: [{ type: "text" as const, text: `inbox event not found: ${inboxId}/${id}` }], isError: true, details: {} };
		}
		try {
			const next: InboxEventRecord = {
				...event,
				status: resolveEventStatus(params.status, event.status),
				routeResult: optionalRecord(params.routeResult, "routeResult") ?? event.routeResult,
				error: params.error ?? event.error,
				attempts: params.status === "routed" ? event.attempts + 1 : event.attempts,
				updatedAt: nowIso(),
			};
			writeInboxEvent(next);
			return { content: [{ type: "text" as const, text: JSON.stringify(next, null, 2) }], details: { event: next } };
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			return { content: [{ type: "text" as const, text: message }], isError: true, details: { error: message } };
		}
	}

	return { content: [{ type: "text" as const, text: `Unsupported action: ${action}` }], isError: true, details: {} };
}

function contextBoardRows(limit = 100) {
	const sessions = listSessions(1000).map(normalizeLiveStatus);
	const inboxes = listRecords("inbox", 1000).filter((record): record is InboxRecord => record.kind === "inbox");
	const monitors = listRecords("monitor", 1000).filter((record): record is MonitorRecord => record.kind === "monitor");
	const focus = focusRecord().sessionId;
	return listRecords("context", limit)
		.filter((record): record is ContextRecord => record.kind === "context")
		.map((context) => {
			const contextSessions = sessions.filter((session) => session.contextId === context.id);
			const countsByStatus = contextSessions.reduce<Record<string, number>>((counts, session) => {
				counts[session.status] = (counts[session.status] ?? 0) + 1;
				return counts;
			}, {});
			const pendingInboxEvents = inboxes
				.filter((inbox) => inbox.contextId === context.id)
				.reduce((total, inbox) => total + listInboxEvents(inbox.id, inbox.maxEvents ?? 500).filter((event) => event.status === "pending").length, 0);
			const contextMonitors = monitors.filter((monitor) => monitor.contextId === context.id);
			return {
				id: context.id,
				name: context.name,
				defaultBranch: defaultBranchFor(context),
				sessionStartPolicy: context.sessionStartPolicy ?? "manual",
				sessions: countsByStatus,
				pendingInboxEvents,
				boardSections: boardStatusSections(context, inboxes),
				monitors: contextMonitors.map((monitor) => ({
					id: monitor.id,
					enabled: monitor.enabled,
					lastTickAt: monitor.lastTickAt,
					scheduler: readScheduler(monitor.id)?.status,
				})),
				focusedSessionId: contextSessions.find((session) => session.id === focus)?.id,
			};
		});
}

function sessionFromContext(ctx: ExtensionContext): SessionRecord | undefined {
	const currentFile = ctx.sessionManager.getSessionFile();
	if (currentFile) {
		const match = listSessions(1000).find((session) => session.piSessionFile === currentFile);
		if (match) return normalizeLiveStatus(match);
		return undefined;
	}
	const focusedId = focusRecord().sessionId;
	const focused = focusedId ? readSession(focusedId) : undefined;
	return focused ? normalizeLiveStatus(focused) : undefined;
}

// --- review_doc: agents publish validated DSL v2 documents into their OWN
// workspace (`<cwd>/.pi/docs/<docId>.json`). The app reads them through the
// existing bounded file commands (zero new Rust). A published question-form
// journals an ask_posted event so the Rail's "Waiting on you" surfaces it.
// Docs are UNTRUSTED input: this tool VALIDATES but never renders/interprets
// block content (no eval, no HTML parse) — the inert renderer owns display.

type ReviewDocParams = {
	action?: "publish" | "get" | "list";
	doc?: unknown;
	id?: string;
	limit?: number;
};

const REVIEW_DOC_MAX_NODES = 500;
const REVIEW_DOC_MAX_DEPTH = 8;

function reviewDocsDir(ctx: ExtensionContext): string {
	return path.join(ctx.cwd, ".pi", "docs");
}

// A doc id must be a SAFE single path component. We reuse safeStorageName's
// sanitization but REFUSE (rather than silently rewrite) when the sanitized
// form differs — a hostile "../../escape" id must never write outside .pi/docs.
function reviewDocIdOrThrow(rawId: unknown): string {
	if (typeof rawId !== "string" || !rawId.trim()) throw new Error("doc.id is required.");
	const id = rawId.trim();
	const safe = safeStorageName(id);
	if (safe !== id) throw new Error(`doc.id "${id}" is not a safe id (expected a single path component of [a-z0-9._-]).`);
	return id;
}

function reviewDocError(message: string): { content: { type: "text"; text: string }[]; isError: true; details: Record<string, unknown> } {
	return { content: [{ type: "text" as const, text: message }], isError: true, details: {} };
}

// Depth-first walk collecting EVERY question-form block (top-level or nested
// under a section's children). Returns each block's id + its first question's
// title so ask_posted carries a human-readable ledger label.
function collectQuestionForms(blocks: unknown[]): { blockId: string; title: string }[] {
	const found: { blockId: string; title: string }[] = [];
	const stack: unknown[] = Array.isArray(blocks) ? [...blocks].reverse() : [];
	while (stack.length > 0) {
		const node = stack.pop();
		if (!isRecord(node)) continue;
		if (node.type === "question-form" && typeof node.id === "string") {
			const questions = Array.isArray(node.questions) ? node.questions : [];
			const first = questions.find(isRecord);
			const title = first && typeof first.title === "string" ? first.title : undefined;
			found.push({ blockId: node.id, title: title ?? "" });
		}
		if (Array.isArray(node.children)) {
			for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i]);
		}
	}
	return found;
}

function executeReviewDoc(ctx: ExtensionContext, params: ReviewDocParams) {
	const action = params.action ?? "list";
	const docsDir = reviewDocsDir(ctx);

	if (action === "list") {
		if (!existsSync(docsDir)) return { content: [{ type: "text" as const, text: "[]" }], details: { docs: [] } };
		const docs = readdirSync(docsDir)
			.filter((name) => name.endsWith(".json"))
			.map((name) => readJsonFile<Record<string, unknown>>(path.join(docsDir, name)))
			.filter((doc): doc is Record<string, unknown> => isRecord(doc) && doc.kind === "tend-doc")
			.map((doc) => ({ id: doc.id, title: doc.title, status: doc.status, updatedAt: doc.updatedAt }));
		return { content: [{ type: "text" as const, text: JSON.stringify(docs, null, 2) }], details: { docs } };
	}

	if (action === "get") {
		let id: string;
		try {
			id = reviewDocIdOrThrow(params.id);
		} catch (error) {
			return reviewDocError(error instanceof Error ? error.message : String(error));
		}
		const doc = readJsonFile<Record<string, unknown>>(path.join(docsDir, `${id}.json`));
		if (!isRecord(doc) || doc.kind !== "tend-doc") return reviewDocError(`review doc not found: ${id}`);
		return { content: [{ type: "text" as const, text: JSON.stringify(doc, null, 2) }], details: { doc } };
	}

	if (action === "publish") {
		const doc = params.doc;
		if (!isRecord(doc)) return reviewDocError("doc is required for publish.");
		let id: string;
		try {
			id = reviewDocIdOrThrow(doc.id);
		} catch (error) {
			return reviewDocError(error instanceof Error ? error.message : String(error));
		}
		const title = typeof doc.title === "string" ? doc.title : "";
		const blocks = doc.blocks;
		if (!Array.isArray(blocks)) return reviewDocError("doc.blocks must be an array.");

		// Validate with the SHARED validator — collect-all-errors so the agent can
		// self-correct from the full list. Docs render display+input categories.
		const result = validateDescriptors(blocks, {
			allowedCategories: ["display", "input"],
			maxNodes: REVIEW_DOC_MAX_NODES,
			maxDepth: REVIEW_DOC_MAX_DEPTH,
		});
		if (!result.ok) {
			const lines = result.errors.map((err) => `- ${err.path}: ${err.type} — ${err.message}`);
			return reviewDocError(`Review doc validation failed (${result.errors.length} error(s)):\n${lines.join("\n")}`);
		}

		const file = path.join(docsDir, `${id}.json`);
		const existing = readJsonFile<Record<string, unknown>>(file);
		const previousBlocks = isRecord(existing) && Array.isArray(existing.blocks) ? existing.blocks : [];
		const now = nowIso();
		const session = sessionFromContext(ctx);
		const stored: Record<string, unknown> = {
			kind: "tend-doc",
			id,
			...(session ? { sessionId: session.id } : {}),
			title,
			status: "ready",
			blocks,
			createdAt: isRecord(existing) && typeof existing.createdAt === "string" ? existing.createdAt : now,
			updatedAt: now,
		};
		try {
			writeFileAtomic(file, `${JSON.stringify(stored, null, 2)}\n`);
		} catch (error) {
			return reviewDocError(`Failed to persist review doc: ${error instanceof Error ? error.message : String(error)}`);
		}

		// ask_posted: one event per question-form block NEW to this version. On a
		// republish we compare block ids so re-publishing a doc does not re-queue
		// asks the human already sees. Fail-soft (journal is a delta, not truth).
		const previousQuestionIds = new Set(collectQuestionForms(previousBlocks).map((q) => q.blockId));
		for (const q of collectQuestionForms(blocks)) {
			if (previousQuestionIds.has(q.blockId)) continue;
			journalAppend({
				kind: "ask_posted",
				actor: { type: "agent", ...(session ? { id: session.id } : {}) },
				...(session ? { sessionId: session.id } : {}),
				data: { askId: `${id}#${q.blockId}`, docId: id, title: q.title || title },
			});
		}

		return { content: [{ type: "text" as const, text: JSON.stringify(stored, null, 2) }], details: { doc: stored } };
	}

	return reviewDocError(`Unsupported action: ${action}`);
}

function contextStatusWidgetLines(ctx: ExtensionContext): string[] {
	const session = sessionFromContext(ctx);
	if (!session) return [];
	const context = readStoredRecord<ContextRecord>("context", session.contextId);
	const label = context?.name || context?.id || session.contextId;
	const state = session.status === "focused" ? "active" : session.status;
	const branch = session.branch ? ` branch=${session.branch}` : "";
	const background = session.pid && isPidAlive(session.pid) ? " bg=running" : "";
	return [`Context: ${label} (${session.id}) state=${state}${branch}${background} | /tend detach exits to board and keeps this running`];
}

function showCurrentContextStatus(ctx: ExtensionCommandContext): boolean {
	const lines = contextStatusWidgetLines(ctx);
	if (!lines.length) return false;
	if (ctx.hasUI) {
		ctx.ui.setWidget("contexts-board", lines, { placement: "aboveEditor" });
		ctx.ui.notify(lines.join("\n"), "info");
	} else {
		console.log(lines.join("\n"));
	}
	return true;
}

function refreshBoardWidget(ctx: ExtensionContext) {
	if (ctx.hasUI) ctx.ui.setWidget("contexts-board", contextStatusWidgetLines(ctx), { placement: "aboveEditor" });
}

function updateFocusedSessionFromContext(ctx: ExtensionContext, pi?: ExtensionAPI) {
	const currentFile = ctx.sessionManager.getSessionFile();
	if (!currentFile) {
		if (pi) applyContextActiveTools(pi, undefined);
		return;
	}
	const match = listSessions(1000).find((session) => session.piSessionFile === currentFile);
	if (!match) {
		if (pi) applyContextActiveTools(pi, undefined);
		return;
	}
	const previousFocus = focusRecord().sessionId;
	if (previousFocus && previousFocus !== match.id) {
		const previous = readSession(previousFocus);
		if (previous?.status === "focused") {
			writeSession({ ...previous, status: isPidAlive(previous.pid) ? "running" : "waiting", updatedAt: nowIso() });
		}
	}
	const focused = { ...match, status: "focused" as const, lastFocusedAt: nowIso(), updatedAt: nowIso() };
	writeFocus(match.id);
	writeSession(focused);
	if (pi) applyContextActiveTools(pi, focused);
}

async function focusSession(ctx: ExtensionCommandContext, id: string) {
	const session = readSession(id);
	if (!session) throw new Error(`context session not found: ${id}`);
	if (!session.piSessionFile) throw new Error(`context session ${id} has no Pi session file.`);
	const result = await ctx.switchSession(session.piSessionFile);
	if (result.cancelled) return { session, cancelled: true };
	const previousFocus = focusRecord().sessionId;
	if (previousFocus && previousFocus !== id) {
		const previous = readSession(previousFocus);
		if (previous?.status === "focused") writeSession({ ...previous, status: isPidAlive(previous.pid) ? "running" : "waiting" });
	}
	const focused = { ...session, status: "focused" as const, lastFocusedAt: nowIso() };
	writeFocus(id);
	writeSession(focused);
	if (currentPi) applyContextActiveTools(currentPi, focused);
	refreshBoardWidget(ctx);
	return { session: focused, cancelled: false };
}

async function detachSession(ctx: ExtensionCommandContext, id?: string, prompt?: string): Promise<{ result: "detached"; session: SessionRecord }> {
	const session = id?.trim() ? readSession(id.trim()) : sessionFromContext(ctx);
	if (!session) throw new Error(id?.trim() ? `context session not found: ${id}` : "No current context session to detach.");
	if (!session.piSessionFile) throw new Error(`context session ${session.id} has no Pi session file.`);
	const started = startDetachedSession({ ...session, status: "running" }, prompt?.trim());
	const running = { ...started, status: "running" as const, pid: started.pid, updatedAt: nowIso() };
	writeSession(running);
	if (focusRecord().sessionId === running.id) writeFocus(undefined);
	refreshBoardWidget(ctx);
	ctx.shutdown();
	return { result: "detached", session: running };
}

async function showBoardSelector(ctx: ExtensionCommandContext) {
	const rows = contextBoardRows(100);
	if (!rows.length) {
		ctx.ui.notify("No contexts yet. Run /tend install_reviewers_template or create one with the tend tool.", "info");
		return;
	}
	const contextOptions = rows.map((row) => {
		const running = (row.sessions.running ?? 0) + (row.sessions.focused ?? 0);
		const waiting = row.sessions.waiting ?? 0;
		return `${row.id}  running:${running} waiting:${waiting} inbox:${row.pendingInboxEvents}`;
	});
	const selectedContextLabel = await ctx.ui.select("Context Board", contextOptions);
	if (!selectedContextLabel) return;
	const contextId = selectedContextLabel.split(/\s+/)[0];
	const context = readStoredRecord<ContextRecord>("context", contextId);
	const sessions = listSessions(100, contextId).map(normalizeLiveStatus);
	const actionOptions = ["Enter context", ...sessions.map((session) => `Session ${session.id} [${session.status}] ${session.name ?? ""}`)];
	const selectedAction = await ctx.ui.select(context?.name ?? contextId, actionOptions);
	if (!selectedAction) return;
	if (selectedAction === "Enter context") {
		const branch = (await ctx.ui.input(`Branch for ${context?.name ?? contextId}`, defaultBranchFor(context))) || defaultBranchFor(context);
		await executeSessions(ctx, { action: "enter", contextId, branch, focus: true }, ctx);
		return;
	}
	const sessionId = selectedAction.match(/^Session\s+(\S+)/)?.[1];
	if (!sessionId) return;
	const sessionAction = await ctx.ui.select(sessionId, ["Focus", "Start", "Detach", "Close", "Archive"]);
	if (!sessionAction) return;
	if (sessionAction === "Focus") {
		await executeSessions(ctx, { action: "focus", id: sessionId }, ctx);
		return;
	}
	if (sessionAction === "Detach") {
		await detachSession(ctx, sessionId);
		return;
	}
	await executeSessions(ctx, { action: sessionAction.toLowerCase() as SessionAction, id: sessionId }, ctx);
}

// Logical re-parent: relocate a session to another context by rewriting its
// contextId. The id/sessionKey/workspacePath/piSessionFile are opaque and stay
// valid (the board groups by the contextId FIELD, not the id), so no files move.
// Guards a sessionKey collision in the destination context.
function moveSession(session: SessionRecord, targetContextId: string): SessionRecord {
	if (session.contextId === targetContextId) return session;
	const target = readStoredRecord<ContextRecord>("context", targetContextId);
	if (!target) throw new Error(`move target context not found: ${targetContextId}`);
	const collision = findSessionByKey(targetContextId, session.sessionKey);
	if (collision && collision.id !== session.id) {
		throw new Error(`move conflict: context ${targetContextId} already has session key ${session.sessionKey}`);
	}
	const moved: SessionRecord = { ...session, contextId: targetContextId, updatedAt: nowIso() };
	writeSession(moved);
	return moved;
}

async function executeSessions(ctx: ExtensionContext, params: SessionParams, commandCtx?: ExtensionCommandContext) {
	const action = params.action ?? "board";
	try {
		if (action === "board") {
			const board = contextBoardRows(params.limit ?? 100);
			return { content: [{ type: "text" as const, text: JSON.stringify(board, null, 2) }], details: { board } };
		}
		if (action === "list") {
			const sessions = listSessions(params.limit ?? 100, params.contextId).map(summarizeSession);
			return { content: [{ type: "text" as const, text: JSON.stringify(sessions, null, 2) }], details: { sessions } };
		}
		if (action === "get") {
			const id = params.id?.trim();
			if (!id) throw new Error("id is required.");
			const session = readSession(id);
			if (!session) throw new Error(`context session not found: ${id}`);
			return { content: [{ type: "text" as const, text: JSON.stringify(session, null, 2) }], details: { session } };
		}
		if (action === "move") {
			const id = params.id?.trim();
			if (!id) throw new Error("id is required.");
			const targetContextId = params.contextId?.trim();
			if (!targetContextId) throw new Error("contextId (destination) is required for move.");
			const session = readSession(id);
			if (!session) throw new Error(`context session not found: ${id}`);
			const moved = moveSession(session, targetContextId);
			journalAppend({
				kind: "session_moved",
				actor: { type: "user" },
				sessionId: moved.id,
				contextId: targetContextId,
				runId: moved.runId,
				data: { fromContextId: session.contextId, toContextId: targetContextId },
			});
			refreshBoardWidget(ctx);
			return {
				content: [{ type: "text" as const, text: JSON.stringify({ session: moved, fromContextId: session.contextId, toContextId: targetContextId }, null, 2) }],
				details: { session: moved, fromContextId: session.contextId, toContextId: targetContextId },
			};
		}
		if (action === "enter") {
			const result = await materializeSession(ctx, params);
			if (params.focus && commandCtx) await focusSession(commandCtx, result.session.id);
			refreshBoardWidget(ctx);
			return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }], details: result };
		}
		if (action === "focus") {
			const id = params.id?.trim();
			if (!id) throw new Error("id is required.");
			if (!commandCtx) {
				const session = readSession(id);
				if (!session) throw new Error(`context session not found: ${id}`);
				return {
					content: [{ type: "text" as const, text: `Open with: pi --session ${session.piSessionFile ?? id}` }],
					details: { session, command: `pi --session ${session.piSessionFile ?? id}` },
				};
			}
			const result = await focusSession(commandCtx, id);
			return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }], details: result };
		}
		if (action === "start" || action === "send" || action === "detach") {
			const id = params.id?.trim();
			if (!id) throw new Error("id is required.");
			const session = readSession(id);
			if (!session) throw new Error(`context session not found: ${id}`);
			if (action === "send" && !params.prompt?.trim()) throw new Error("prompt is required for send.");
			const started = action === "detach"
				? startDetachedSession({ ...session, status: "running" }, params.prompt)
				: startSession(session, action === "start" ? params.prompt ?? session.lastPrompt : params.prompt);
			if (action === "detach" && focusRecord().sessionId === started.id) writeFocus(undefined);
			if (action === "detach") refreshBoardWidget(ctx);
			return { content: [{ type: "text" as const, text: JSON.stringify(started, null, 2) }], details: { session: started } };
		}
		if (action === "close" || action === "archive") {
			const id = params.id?.trim();
			if (!id) throw new Error("id is required.");
			const session = readSession(id);
			if (!session) throw new Error(`context session not found: ${id}`);
			stopSessionProcess(session);
			const next: SessionRecord = {
				...session,
				status: action === "archive" ? "archived" : "closed",
				pid: undefined,
				closedAt: action === "close" ? nowIso() : session.closedAt,
				archivedAt: action === "archive" ? nowIso() : session.archivedAt,
				updatedAt: nowIso(),
			};
			writeSession(next);
			journalAppend({
				kind: action === "archive" ? "session_archived" : "session_closed",
				actor: { type: "user" },
				sessionId: next.id,
				contextId: next.contextId,
				runId: next.runId,
			});
			refreshBoardWidget(ctx);
			return { content: [{ type: "text" as const, text: JSON.stringify(next, null, 2) }], details: { session: next } };
		}
		return { content: [{ type: "text" as const, text: `Unsupported action: ${action}` }], isError: true, details: {} };
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		return { content: [{ type: "text" as const, text: message }], isError: true, details: { error: message } };
	}
}

function counts() {
	return {
		contexts: listRecords("context", 1000).length,
		sources: listRecords("source", 1000).length,
		monitors: listRecords("monitor", 1000).length,
		inboxes: listRecords("inbox", 1000).length,
		inboxEvents: countInboxEvents(),
		sessions: listSessions(1000).length,
	};
}

function statusPayload(limit = 50) {
	const status = counts();
	return {
		counts: status,
		schedulers: listSchedulers(limit).map(schedulerSummary),
	};
}

async function showStatus(ctx: ExtensionCommandContext) {
	if (showCurrentContextStatus(ctx)) return;
	const payload = statusPayload();
	const status = payload.counts;
	const message = [
		`Tend: ${status.contexts}`,
		`Sources: ${status.sources}`,
		`Monitors: ${status.monitors}`,
		`Inboxes: ${status.inboxes}`,
		`Inbox events: ${status.inboxEvents}`,
		`Context sessions: ${status.sessions}`,
		`Schedulers: ${payload.schedulers.length}`,
		`Storage: ${TEND_HOME}`,
	].join("\n");
	if (ctx.hasUI) ctx.ui.notify(message, "info");
	else console.log(message);
}

async function showNavigator(pi: ExtensionAPI, args: string, ctx: ExtensionCommandContext) {
	await ensureDefaultWorkingContext(ctx as unknown as ExtensionContext);
	let tokens = tokenize(args);
	if ((tokens[0] === "monitor" || tokens[0] === "scheduler") && tokens[1]) {
		tokens = [`${tokens[0]}-${tokens[1]}`, ...tokens.slice(2)];
	}
	if (!tokens.length || tokens[0] === "status") {
		await showStatus(ctx);
		return;
	}

	if (tokens[0] === "board") {
		if (showCurrentContextStatus(ctx)) return;
		if (ctx.hasUI) {
			await showBoardSelector(ctx);
			return;
		}
		const result = await executeSessions(ctx, { action: "board", limit: 100 }, ctx);
		const text = result.content[0]?.text ?? "";
		console.log(text);
		return;
	}

	if (tokens[0] === "list") {
		const kind = (tokens[1] ?? "context") as ContextKind;
		const result = executeTend({ action: "list", kind, limit: 100 });
		const text = result.content[0]?.text ?? "";
		if (ctx.hasUI) ctx.ui.setEditorText(text);
		else console.log(text);
		return;
	}

	if (tokens[0] === "sessions") {
		const result = await executeSessions(ctx, { action: "list", contextId: tokens[1], limit: 100 }, ctx);
		const text = result.content[0]?.text ?? "";
		if (ctx.hasUI) ctx.ui.setEditorText(text);
		else console.log(text);
		return;
	}

	if (tokens[0] === "enter") {
		const contextId = tokens[1];
		if (!contextId) {
			if (ctx.hasUI) ctx.ui.notify("Usage: /tend enter <contextId> [branch] [--fresh] [--no-fork] [--model model] [--thinking level] [--tools a,b] [--allow a,b] [--deny a,b] [--refresh clean-only|never]", "warning");
			else console.log("Usage: /tend enter <contextId> [branch] [--fresh] [--no-fork] [--model model] [--thinking level] [--tools a,b] [--allow a,b] [--deny a,b] [--refresh clean-only|never]");
			return;
		}
		const context = readStoredRecord<ContextRecord>("context", contextId);
		const flagValue = (name: string) => {
			const index = tokens.indexOf(name);
			return index >= 0 ? tokens[index + 1] : undefined;
		};
		const splitFlag = (name: string) => flagValue(name)?.split(",").map((item) => item.trim()).filter(Boolean);
		const valueFlags = new Set(["--model", "--thinking", "--tools", "--allow", "--deny", "--refresh"]);
		const branchArg = tokens.find((token, index) => index > 1 && !token.startsWith("--") && !valueFlags.has(tokens[index - 1]));
		const branch =
			branchArg ||
			(ctx.hasUI
				? ((await ctx.ui.input(`Branch for ${context?.name ?? contextId}`, defaultBranchFor(context))) || defaultBranchFor(context))
				: defaultBranchFor(context));
		const allow = splitFlag("--allow");
		const deny = splitFlag("--deny");
		const result = await executeSessions(
			ctx,
			{
				action: "enter",
				contextId,
				branch,
				model: flagValue("--model"),
				thinking: flagValue("--thinking"),
				allowedTools: splitFlag("--tools"),
				permissions: allow?.length || deny?.length ? { allow, deny } : undefined,
				workspaceRefreshPolicy: optionalWorkspaceRefreshPolicy(flagValue("--refresh"), "--refresh"),
				forceNew: tokens.includes("--fresh"),
				fork: !tokens.includes("--no-fork"),
				focus: true,
			},
			ctx,
		);
		const text = result.content[0]?.text ?? "";
		if (ctx.hasUI) ctx.ui.setEditorText(text);
		else console.log(text);
		return;
	}

	if (tokens[0] === "focus" || tokens[0] === "start" || tokens[0] === "close" || tokens[0] === "archive") {
		const id = tokens[1];
		if (!id) {
			const usage = `/tend ${tokens[0]} <sessionId>`;
			if (ctx.hasUI) ctx.ui.notify(usage, "warning");
			else console.log(usage);
			return;
		}
		const result = await executeSessions(ctx, { action: tokens[0] as SessionAction, id }, ctx);
		const text = result.content[0]?.text ?? "";
		if (ctx.hasUI) ctx.ui.setEditorText(text);
		else console.log(text);
		return;
	}

	if (tokens[0] === "detach" || tokens[0] === "back") {
		const id = tokens[1]?.startsWith("--") ? undefined : tokens[1];
		const promptIndex = tokens.indexOf("--prompt");
		const prompt = promptIndex >= 0 ? tokens.slice(promptIndex + 1).join(" ") : undefined;
		const result = await detachSession(ctx, id, prompt);
		const text = JSON.stringify(result, null, 2);
		if (ctx.hasUI) ctx.ui.setEditorText(text);
		else console.log(text);
		return;
	}

	if (tokens[0] === "send") {
		const id = tokens[1];
		const message = tokens.slice(2).join(" ");
		if (!id || !message) {
			if (ctx.hasUI) ctx.ui.notify("Usage: /tend send <sessionId> <message>", "warning");
			else console.log("Usage: /tend send <sessionId> <message>");
			return;
		}
		const result = await executeSessions(ctx, { action: "send", id, prompt: message }, ctx);
		const text = result.content[0]?.text ?? "";
		if (ctx.hasUI) ctx.ui.setEditorText(text);
		else console.log(text);
		return;
	}

	if (tokens[0] === "events") {
		const inboxId = tokens[1];
		if (!inboxId) {
			if (ctx.hasUI) ctx.ui.notify("Usage: /tend events <inboxId>", "warning");
			else console.log("Usage: /tend events <inboxId>");
			return;
		}
		const result = executeInboxEvents({ action: "list", inboxId, limit: 100 });
		const text = result.content[0]?.text ?? "";
		if (ctx.hasUI) ctx.ui.setEditorText(text);
		else console.log(text);
		return;
	}

	const runtimeActions = new Set([
		"monitor_status",
		"monitor-status",
		"monitor_tick",
		"monitor-tick",
		"monitor_dispatch",
		"monitor-dispatch",
		"monitor_start",
		"monitor-start",
		"monitor_stop",
		"monitor-stop",
		"scheduler_status",
		"scheduler-status",
		"scheduler_start",
		"scheduler-start",
		"scheduler_stop",
		"scheduler-stop",
		"source_check",
		"tick",
		"dispatch",
		"start",
		"stop",
		"list_code",
		"list-code",
		"plan_code",
		"plan-code",
		"plan",
		"sync_code",
		"sync",
		"scaffold_code",
		"scaffold-code",
		"scaffold",
		"new-code",
		"create-code",
		"discover_ci",
		"discover-ci",
		"params",
		"get_recipe_params",
		"get-params",
		"set_recipe_params",
		"set-params",
		"clear_recipe_params",
		"clear-params",
		"install_working_template",
		"install_babysit_prs_template",
		"install_pr_reviewer_template",
		"install_reviewers_template",
	]);
	if (runtimeActions.has(tokens[0])) {
		const normalizedAction = tokens[0].replace(/-/g, "_");
		let action = (
			normalizedAction === "monitor_status" || normalizedAction === "scheduler_status"
				? "status"
				: normalizedAction === "monitor_tick"
					? "tick"
					: normalizedAction === "monitor_dispatch"
						? "dispatch"
						: normalizedAction === "monitor_start" || normalizedAction === "scheduler_start"
							? "start"
							: normalizedAction === "monitor_stop" || normalizedAction === "scheduler_stop"
								? "stop"
								: normalizedAction === "sync"
				? "sync_code"
				: normalizedAction === "scaffold" || normalizedAction === "new_code" || normalizedAction === "create_code"
					? "scaffold_code"
				: normalizedAction === "plan"
					? "plan_code"
					: normalizedAction === "get_params"
						? "get_recipe_params"
						: normalizedAction === "set_params"
							? "set_recipe_params"
							: normalizedAction === "clear_params"
								? "clear_recipe_params"
								: normalizedAction
		) as MonitorRuntimeAction | "params";
		const nonFlagArgs: string[] = [];
		const explicitJobs: string[] = [];
		const recipeParams: Record<string, unknown> = {};
		const recipeParamKeys: string[] = [];
		let repo: string | undefined;
		let author: string | undefined;
		let limit: number | undefined;
		let discoverCi = false;
		let clearParams = false;
		let sync = false;
		let name: string | undefined;
		let description: string | undefined;
		let defaultBranch: string | undefined;
		let sessionStartPolicy: SessionStartPolicy | undefined;
		let model: string | undefined;
		let thinking: string | undefined;
		let allowedTools: string[] | undefined;
		let intervalMs: number | undefined;
		for (let index = 1; index < tokens.length; index++) {
			const token = tokens[index];
			if (token === "--job" || token === "--jobs") {
				explicitJobs.push(...(tokens[index + 1] ?? "").split(","));
				index++;
			} else if (token === "--json") {
				Object.assign(recipeParams, parseCliJsonObject(tokens[index + 1] ?? "{}", "--json"));
				index++;
			} else if (token === "--param" || token === "--recipe-param") {
				const [key, value] = parseRecipeParamAssignment(tokens[index + 1] ?? "");
				recipeParams[key] = value;
				index++;
			} else if (token === "--repo") {
				repo = tokens[index + 1];
				index++;
			} else if (token === "--author") {
				author = tokens[index + 1];
				index++;
			} else if (token === "--limit") {
				const parsed = Number(tokens[index + 1]);
				limit = Number.isFinite(parsed) ? parsed : undefined;
				index++;
			} else if (token === "--interval-ms") {
				const parsed = Number(tokens[index + 1]);
				intervalMs = Number.isFinite(parsed) ? parsed : undefined;
				index++;
			} else if (token === "--discover-ci") {
				discoverCi = true;
			} else if (token === "--clear") {
				clearParams = true;
			} else if (token === "--sync") {
				sync = true;
			} else if (token === "--name") {
				name = tokens[index + 1];
				index++;
			} else if (token === "--description") {
				description = tokens[index + 1];
				index++;
			} else if (token === "--branch" || token === "--default-branch") {
				defaultBranch = tokens[index + 1];
				index++;
			} else if (token === "--automatic") {
				sessionStartPolicy = "automatic";
			} else if (token === "--manual") {
				sessionStartPolicy = "manual";
			} else if (token === "--session-start") {
				sessionStartPolicy = optionalSessionStartPolicy(tokens[index + 1], "--session-start");
				index++;
			} else if (token === "--model") {
				model = tokens[index + 1];
				index++;
			} else if (token === "--thinking") {
				thinking = tokens[index + 1];
				index++;
			} else if (token === "--tools") {
				allowedTools = tokens[index + 1]?.split(",").map((item) => item.trim()).filter(Boolean);
				index++;
			} else if (!token.startsWith("--")) {
				nonFlagArgs.push(token);
			}
		}
		if (action === "params") {
			if (clearParams) {
				action = "clear_recipe_params";
				recipeParamKeys.push(...nonFlagArgs.slice(1));
			} else if (nonFlagArgs.slice(1).length || Object.keys(recipeParams).length) {
				action = "set_recipe_params";
				for (const assignment of nonFlagArgs.slice(1)) {
					const [key, value] = parseRecipeParamAssignment(assignment);
					recipeParams[key] = value;
				}
			} else {
				action = "get_recipe_params";
			}
		}
		if (action === "set_recipe_params") {
			for (const assignment of nonFlagArgs.slice(1)) {
				if (!assignment.includes("=")) continue;
				const [key, value] = parseRecipeParamAssignment(assignment);
				recipeParams[key] = value;
			}
		}
		if (action === "clear_recipe_params") {
			recipeParamKeys.push(...nonFlagArgs.slice(1).filter((arg) => !arg.includes("=")));
		}
		const id = action.startsWith("install_") ? undefined : nonFlagArgs[0];
		const configuresBabysitJobs =
			action === "install_babysit_prs_template" || ((action === "sync_code" || action === "plan_code") && id === "babysit-prs");
		const jobValues = configuresBabysitJobs
			? [...explicitJobs, ...(action === "sync_code" || action === "plan_code" ? nonFlagArgs.slice(1) : nonFlagArgs)]
					.flatMap((job) => job.split(","))
					.map((job) => job.trim())
					.filter(Boolean)
			: [];
		const jobs = configuresBabysitJobs && jobValues.length ? jobValues : undefined;
		const result = await executeMonitorRuntime(pi, ctx as unknown as ExtensionContext, {
			action: action as MonitorRuntimeAction,
			id,
			jobs,
			repo,
			author,
			limit,
			intervalMs,
			discoverCi,
			recipeParams: Object.keys(recipeParams).length ? recipeParams : undefined,
			keys: recipeParamKeys.length ? recipeParamKeys : undefined,
			deliver: tokens.includes("--deliver"),
			force: tokens.includes("--force"),
			sync,
			name,
			description,
			defaultBranch,
			sessionStartPolicy,
			model,
			thinking,
			allowedTools,
		});
		const text = result.content[0]?.text ?? "";
		if (ctx.hasUI) ctx.ui.setEditorText(text);
		else console.log(text);
		return;
	}

	const help = [
		"/tend",
		"/tend status",
		"/tend board",
		"/tend list context|source|monitor|inbox",
		"/tend sessions [contextId]",
		"/tend enter <contextId> [branch] [--fresh] [--no-fork] [--model model] [--thinking level] [--tools a,b] [--allow a,b] [--deny a,b]",
		"/tend focus <sessionId>",
		"/tend detach [sessionId] [--prompt message]",
		"/tend send <sessionId> <message>",
		"/tend start <sessionId>",
		"/tend close <sessionId>",
		"/tend archive <sessionId>",
		"/tend events <inboxId>",
		"/tend list-code [contextId]",
		"/tend scaffold <contextId> [--name name] [--description text] [--branch main] [--manual|--automatic] [--model model] [--thinking level] [--tools a,b] [--sync] [--force]",
		"/tend plan [contextId|all]",
		"/tend plan babysit-prs --discover-ci [--repo owner/name] [--author me|all|others|login] [--limit N]",
		"/tend sync [contextId|all]",
		"/tend sync babysit-prs --discover-ci [--repo owner/name] [--author me|all|others|login] [--limit N]",
		"/tend discover-ci [babysit-prs|monitorId] [--repo owner/name] [--author me|all|others|login] [--limit N]",
		"/tend params <contextId>",
		"/tend params <contextId> key=value [key=value ...]",
		"/tend params <contextId> --json '{...}'",
		"/tend params <contextId> --clear [key ...]",
		"/tend install_working_template",
		"/tend install_babysit_prs_template [job ...] [--discover-ci]",
		"/tend install_pr_reviewer_template",
		"/tend install_reviewers_template",
		"/tend source_check <sourceId>",
		"/tend monitor status",
		"/tend monitor tick <monitorId>",
		"/tend monitor dispatch <monitorId> [--deliver]",
		"/tend monitor start <monitorId> [--interval-ms N]",
		"/tend monitor stop <monitorId>",
		"/tend tick <monitorId>",
		"/tend dispatch <monitorId> [--deliver]",
		"/tend start <monitorId>",
		"/tend stop <monitorId>",
	].join("\n");
	if (ctx.hasUI) ctx.ui.setEditorText(help);
	else console.log(help);
}

export default function contexts(pi: ExtensionAPI) {
	currentPi = pi;

	pi.on("session_start", async (_event: unknown, ctx: ExtensionContext) => {
		await ensureDefaultWorkingContext(ctx);
		// Sync all code-defined contexts (reviewers, babysit-prs, etc.) on every session start.
		try { await syncContextCode(ctx, { id: "all", cwd: ctx.cwd }); } catch (err) { console.error("[contexts] sync_code failed:", err); }
		updateFocusedSessionFromContext(ctx, pi);
		refreshBoardWidget(ctx);
		recoverSchedulersOnStart(pi, ctx);
	});

	pi.on("session_shutdown", () => {
		for (const timer of schedulerTimers.values()) globalThis.clearTimeout(timer);
		schedulerTimers.clear();
	});

	// Session activity heartbeat: mark the current session "turn" while a turn is in
	// flight and "idle" between turns. Wrapped in try/catch so a heartbeat write can
	// never break a session turn.
	const recordSessionActivity = (ctx: ExtensionContext, phase: "turn" | "idle") => {
		try {
			const current = sessionFromContext(ctx);
			if (!current) return;
			writeSession(sessionActivityPatch(current, phase, nowIso()));
			journalAppend({
				kind: "session_activity",
				actor: { type: "agent", id: current.id },
				sessionId: current.id,
				contextId: current.contextId,
				runId: current.runId,
				data: { activity: phase },
			});
		} catch (err) {
			console.error("[contexts] session activity heartbeat failed:", err);
		}
	};
	pi.on("turn_start", (_event: unknown, ctx: ExtensionContext) => recordSessionActivity(ctx, "turn"));
	pi.on("turn_end", (_event: unknown, ctx: ExtensionContext) => recordSessionActivity(ctx, "idle"));
	pi.on("agent_end", (_event: unknown, ctx: ExtensionContext) => recordSessionActivity(ctx, "idle"));

	pi.registerCommand("tend", {
		description: "Show Pi context, source, monitor, inbox, and event registry status",
		handler: async (args: string, ctx: ExtensionCommandContext) => showNavigator(pi, args, ctx),
	});

	pi.registerCommand("new-reviewer", {
		description: "Manually trigger a review session on the Reviewers Context for a PR, bypassing route filters. Usage: /new-reviewer <pr-number>",
		handler: async (args: string, ctx: ExtensionCommandContext) => {
			const pr = args.trim();
			if (!pr || !/^\d+$/.test(pr)) {
				const msg = "Usage: /new-reviewer <pr-number>";
				if (ctx.hasUI) ctx.ui.notify(msg, "warning");
				else console.log(msg);
				return;
			}
			const contextId = "reviewers";
			const context = readStoredRecord<ContextRecord>("context", contextId);
			if (!context) {
				const msg = "Reviewers context not found. Run /tend install_reviewers_template first.";
				if (ctx.hasUI) ctx.ui.notify(msg, "warning");
				else console.log(msg);
				return;
			}
			const result = await executeSessions(
				ctx as unknown as ExtensionContext,
				{
					action: "enter",
					contextId,
					sessionKey: `review-pr:${pr}`,
					name: `Review PR #${pr}`,
					branch: defaultBranchFor(context),
					prompt: `Load and follow the ai-pr-review skill for PR #${pr}. Use pr-tools for deterministic PR details, status, worktree, and diff context. Focus on correctness, regressions, tests, and security-relevant risks. Prepare review findings and a review package, but do not submit, post, comment, approve, or request changes on GitHub without Brian's explicit approval.`,
					fork: false,
					start: true,
					focus: true,
					forceNew: false,
				},
				ctx,
			);
			const text = result.content[0]?.text ?? "";
			if (ctx.hasUI) ctx.ui.setEditorText(text);
			else console.log(text);
		},
	});

	pi.registerTool({
		name: "tend",
		label: "Contexts Registry",
		description:
			"Manage Pi context, source, monitor, and inbox definitions. Contexts are agent contexts; sources describe sourceType access; monitors connect sourceType systems to inboxes; inboxes are event inbox definitions.",
		promptSnippet: "Manage Pi workflow contexts, sources, monitors, and inboxes",
		promptGuidelines: [
			"Use contexts to inspect or define durable workflow contexts before running monitor-style automation.",
			"An context is a durable workflow place; an context session is a live or recoverable visit with its own shallow-clone workspace.",
			"A source describes installed sourceType access; a monitor watches that sourceType system and routes events to an context inbox.",
			"Use context_sessions to enter, focus, start, or manage visible sessions on an context.",
		],
		parameters: Type.Object({
			action: Type.Optional(
				Type.Union([Type.Literal("list"), Type.Literal("get"), Type.Literal("upsert"), Type.Literal("delete")], {
					description: "Registry action. Default: list.",
					default: "list",
				}),
			),
			kind: Type.Optional(
				Type.Union([Type.Literal("context"), Type.Literal("source"), Type.Literal("monitor"), Type.Literal("inbox")], {
					description: "Record kind. Default: context.",
					default: "context",
				}),
			),
			id: Type.Optional(Type.String({ description: "Record id for get/delete/upsert." })),
			record: Type.Optional(Type.Any({ description: "Record object for upsert." })),
			limit: Type.Optional(Type.Number({ minimum: 1, maximum: 100, default: 50 })),
		}),
		async execute(_toolCallId: string, params: ContextToolParams) {
			return executeTend(params);
		},
	});

	pi.registerTool({
		name: "sessions",
		label: "Context Sessions",
		description:
			"Manage visible Pi context sessions backed by shallow-clone workspaces: board/list/get/enter/focus/start/send/detach/close/archive.",
		promptSnippet: "Manage visible Pi context sessions and shallow-clone workspaces",
		promptGuidelines: [
			"Use context_sessions(action='board') to inspect contexts before creating new work.",
			"Use context_sessions(action='enter') to create or reuse a shallow-clone session for an context and branch.",
			"Use context_sessions(action='send') to start a background Pi RPC session if needed and send it a message.",
			"Use context_sessions(action='detach') to keep/start a session through durable FIFO-backed RPC and clear board focus without closing it.",
			"Use context_sessions(action='focus') only from command/user-driven contexts; tool calls return the session file command instead of switching the UI.",
			"Do not use context_sessions to bypass Pi permissions. Context sessions use normal Pi permissions plus directory isolation from their cloned workspace.",
		],
		parameters: Type.Object({
			action: Type.Optional(
				Type.Union([
					Type.Literal("board"),
					Type.Literal("list"),
					Type.Literal("get"),
					Type.Literal("enter"),
					Type.Literal("focus"),
					Type.Literal("send"),
					Type.Literal("start"),
					Type.Literal("detach"),
					Type.Literal("close"),
					Type.Literal("archive"),
					Type.Literal("move"),
				], {
					description: "Context session action. Default: board.",
					default: "board",
				}),
			),
			contextId: Type.Optional(Type.String({ description: "Context id for list/enter, or the destination context for move." })),
			id: Type.Optional(Type.String({ description: "Context session id for get/focus/send/start/detach/close/archive." })),
			sessionKey: Type.Optional(Type.String({ description: "Stable context-session dedupe key." })),
			branch: Type.Optional(Type.String({ description: "Branch to shallow-clone. Defaults to context.defaultBranch or main." })),
			repoUrl: Type.Optional(Type.String({ description: "Repo URL/path override. Defaults to context.repoUrl, cwd origin, or repo root." })),
			cwd: Type.Optional(Type.String({ description: "Repo source cwd override." })),
			name: Type.Optional(Type.String({ description: "Display name for a new Pi session." })),
			prompt: Type.Optional(Type.String({ description: "Message to send when starting or sending to the session." })),
			model: Type.Optional(Type.String({ description: "Model override for this context session. Defaults to the context model." })),
			thinking: Type.Optional(Type.String({ description: "Thinking override for this context session. Defaults to the context thinking setting." })),
			allowedTools: Type.Optional(Type.Array(Type.String(), { description: "Tool allow-list for this context session. Defaults to context.allowedTools." })),
			permissions: Type.Optional(
				Type.Object(
					{
						allow: Type.Optional(Type.Array(Type.String())),
						deny: Type.Optional(Type.Array(Type.String())),
					},
					{ description: "Bash permission profile for this context session. Written to the isolated workspace as replace-mode .pi/permissions.json." },
				),
			),
			workspaceRefreshPolicy: Type.Optional(
				Type.Union([Type.Literal("clean-only"), Type.Literal("never")], {
					description: "How to refresh a reused shallow-clone workspace before starting/opening. Default: context default or clean-only.",
				}),
			),
			start: Type.Optional(Type.Boolean({ description: "Whether to start the session's background Pi RPC process." })),
			focus: Type.Optional(Type.Boolean({ description: "For command contexts, focus the session after entering." })),
			forceNew: Type.Optional(Type.Boolean({ description: "Create a fresh run instead of reusing the stable session key." })),
			fork: Type.Optional(Type.Boolean({ description: "Fork the current session into the context session. Default true for manual enter." })),
			limit: Type.Optional(Type.Number({ minimum: 1, maximum: 100, default: 50 })),
		}),
		async execute(
			_toolCallId: string,
			params: SessionParams,
			_signal: AbortSignal | undefined,
			_onUpdate: unknown,
			ctx: ExtensionContext,
		) {
			return executeSessions(ctx, params);
		},
	});

	pi.registerTool({
		name: "monitor_runtime",
		label: "Monitor Runtime",
		description:
			"Run Pi context monitor runtime actions: source checks, manual monitor ticks, route dispatch, code recipe sync, compatibility template installs, and scheduler start/stop/status.",
		promptSnippet: "Operate Pi context monitors and schedulers",
		promptGuidelines: [
			"Use source_check before starting a monitor that depends on external tooling.",
			"Use tick for deterministic polling and inbox event creation.",
			"Use dispatch to map pending inbox events to route actions. context_session routes materialize visible Pi sessions directly; deliver=true is only for explicit message/tool routes.",
			"Use list_code and plan_code to inspect contexts-as-code recipes before sync_code materializes them from ~/.pi/agent/contexts.",
			"Use scaffold_code to create a new manual context as an editable code recipe, then inspect plan_code before sync_code unless the user asked for immediate sync.",
			"Use discover_ci to read GitHub check-run metadata, then plan_code or sync_code with discoverCi=true when the Babysit PRs recipe should adopt those jobs.",
			"Recipe params are durable and recipes expose paramSchema hints. Inspect list_code/plan_code/get_recipe_params before replacing recipe-owned params such as Babysit PRs watched jobs or Reviewers working hours.",
			"Use get_recipe_params, set_recipe_params, and clear_recipe_params to manage durable recipe-owned knobs without hand-editing JSON.",
			"Use start/stop for durable scheduler state. Schedulers resume on session_start while Pi is running.",
			"Compatibility install_* actions sync the built-in recipe modules; recipes are the source of truth.",
		],
		parameters: Type.Object({
			action: Type.Optional(
				Type.Union([
					Type.Literal("status"),
					Type.Literal("source_check"),
					Type.Literal("tick"),
					Type.Literal("dispatch"),
					Type.Literal("start"),
					Type.Literal("stop"),
					Type.Literal("list_code"),
					Type.Literal("plan_code"),
					Type.Literal("sync_code"),
					Type.Literal("scaffold_code"),
					Type.Literal("discover_ci"),
					Type.Literal("get_recipe_params"),
					Type.Literal("set_recipe_params"),
					Type.Literal("clear_recipe_params"),
					Type.Literal("install_working_template"),
					Type.Literal("install_babysit_prs_template"),
					Type.Literal("install_pr_reviewer_template"),
					Type.Literal("install_reviewers_template"),
				], {
					description: "Runtime action. Default: status.",
					default: "status",
				}),
			),
			id: Type.Optional(Type.String({ description: "Monitor id or source id, depending on action." })),
			monitorId: Type.Optional(Type.String({ description: "Monitor id." })),
			sourceId: Type.Optional(Type.String({ description: "Source id." })),
			inboxId: Type.Optional(Type.String({ description: "Inbox id override." })),
			deliver: Type.Optional(Type.Boolean({ description: "For dispatch: send exact route instructions back to the main session." })),
			limit: Type.Optional(Type.Number({ minimum: 1, maximum: 100, default: 50 })),
			cwd: Type.Optional(Type.String({ description: "Working directory override for source checks, monitor ticks, or template install." })),
			intervalMs: Type.Optional(Type.Number({ minimum: 1000, description: "Scheduler interval override." })),
			jobs: Type.Optional(Type.Array(Type.String(), { description: "For install_babysit_prs_template: configured CI job names to react to." })),
			repo: Type.Optional(Type.String({ description: "GitHub repo override for discover_ci, in owner/name form." })),
			author: Type.Optional(Type.String({ description: "PR author filter for discover_ci: me, all, others, or a login." })),
			discoverCi: Type.Optional(Type.Boolean({ description: "For plan_code/sync_code/install_babysit_prs_template: discover watched CI jobs from GitHub first." })),
			recipeParams: Type.Optional(Type.Record(Type.String(), Type.Any(), { description: "Generic recipe-owned params to merge into an context-as-code recipe." })),
			key: Type.Optional(Type.String({ description: "Recipe param key for set_recipe_params or clear_recipe_params." })),
			value: Type.Optional(Type.Any({ description: "Recipe param value for set_recipe_params when key is provided." })),
			keys: Type.Optional(Type.Array(Type.String(), { description: "Recipe param keys for clear_recipe_params." })),
			force: Type.Optional(Type.Boolean({ description: "Bypass working-hours dispatch gating for manual actions, or overwrite an existing scaffolded recipe." })),
			sync: Type.Optional(Type.Boolean({ description: "For scaffold_code: immediately materialize the new recipe after writing it." })),
			name: Type.Optional(Type.String({ description: "For scaffold_code: context display name." })),
			description: Type.Optional(Type.String({ description: "For scaffold_code: context description." })),
			defaultBranch: Type.Optional(Type.String({ description: "For scaffold_code: context default branch. Default main." })),
			sessionStartPolicy: Type.Optional(Type.Union([Type.Literal("manual"), Type.Literal("automatic")], { description: "For scaffold_code: session start policy. Default manual." })),
			model: Type.Optional(Type.String({ description: "For scaffold_code: default model." })),
			thinking: Type.Optional(Type.String({ description: "For scaffold_code: default thinking level." })),
			allowedTools: Type.Optional(Type.Array(Type.String(), { description: "For scaffold_code: context allowed tool names." })),
		}),
		async execute(_toolCallId: string, params: MonitorRuntimeParams, _signal: AbortSignal | undefined, _onUpdate: unknown, ctx: ExtensionContext) {
			return executeMonitorRuntime(pi, ctx, params);
		},
	});

	pi.registerTool({
		name: "inbox_events",
		label: "Inbox Events",
		description:
			"Persist and inspect context inbox events. Monitors emit deterministic sourceType events here before routes dispatch LLM/tool actions.",
		promptSnippet: "Persist or inspect Pi context inbox events",
		promptGuidelines: [
			"Use inbox_events(action='emit') when deterministic monitor code detects a sourceType event.",
			"Use dedupeKey to avoid duplicate route work for the same sourceType state.",
			"Use inbox_events(action='update') to record route attempts, completion, failure, or ignored events.",
			"Do not put secret contents in event payloads; store small identifiers and previews.",
		],
		parameters: Type.Object({
			action: Type.Optional(
				Type.Union([
					Type.Literal("list"),
					Type.Literal("get"),
					Type.Literal("emit"),
					Type.Literal("update"),
					Type.Literal("delete"),
					Type.Literal("dead_letters"),
					Type.Literal("requeue"),
				], {
					description: "Inbox event action. Default: list. dead_letters lists the dead-letter queue; requeue restores a dead-lettered event to pending.",
					default: "list",
				}),
			),
			inboxId: Type.Optional(Type.String({ description: "Inbox id." })),
			id: Type.Optional(Type.String({ description: "Event id for get/update/delete." })),
			event: Type.Optional(Type.Any({ description: "Event record for emit." })),
			status: Type.Optional(
				Type.Union([
					Type.Literal("pending"),
					Type.Literal("routed"),
					Type.Literal("completed"),
					Type.Literal("failed"),
					Type.Literal("ignored"),
				], {
					description: "New status for update.",
				}),
			),
			routeResult: Type.Optional(Type.Any({ description: "Route result metadata for update." })),
			error: Type.Optional(Type.String({ description: "Failure message for update." })),
			limit: Type.Optional(Type.Number({ minimum: 1, maximum: 100, default: 50 })),
		}),
		async execute(_toolCallId: string, params: InboxEventsParams) {
			return executeInboxEvents(params);
		},
	});

	pi.registerTool({
		name: "review_doc",
		label: "Review Doc",
		description:
			"Publish, get, or list validated DSL v2 review documents in the current session workspace (.pi/docs/<id>.json). Docs are scannable review artifacts (sections, callouts, annotated code, file trees, diagrams, checklists, a bottom question-form). Publish validates blocks with the shared descriptor validator and refuses malformed docs with the collected errors so you can self-correct.",
		promptSnippet: "Publish and read validated review documents for the focused session",
		promptGuidelines: [
			"Use review_doc(action='publish') to publish a review artifact: lead with a concrete summary, one finding per section, annotated-code over prose, and a single bottom question-form for decisions.",
			"Blocks are validated (display+input categories, ≤500 nodes, ≤8 deep); a malformed doc is rejected at publish with the full error list — fix all of them and republish.",
			"A published question-form journals an ask so Brian sees it in 'Waiting on you'. Republish (same id) to address feedback; only new question-form blocks re-queue an ask.",
			"Doc ids must be safe single path components ([a-z0-9._-]); ids that would escape .pi/docs are refused.",
		],
		parameters: Type.Object({
			action: Type.Optional(
				Type.Union([Type.Literal("publish"), Type.Literal("get"), Type.Literal("list")], {
					description: "Review doc action. Default: list.",
					default: "list",
				}),
			),
			doc: Type.Optional(Type.Any({ description: "Document { id, title, blocks } for publish. blocks are DSL v2 descriptors." })),
			id: Type.Optional(Type.String({ description: "Doc id for get." })),
			limit: Type.Optional(Type.Number({ minimum: 1, maximum: 500, default: 100 })),
		}),
		async execute(_toolCallId: string, params: ReviewDocParams, _signal: AbortSignal | undefined, _onUpdate: unknown, ctx: ExtensionContext) {
			return executeReviewDoc(ctx, params);
		},
	});
}
