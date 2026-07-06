// Durable persistence layer for the contexts extension: storage roots and path
// helpers, atomic/durable file writers, and the typed read/write/list families
// for records, inbox events, dead letters, dedupe claims, schedulers, context
// sessions, focus, and recipe params.
//
// Extracted from contexts.ts as pure code motion (M6 refactor); behavior is
// unchanged. TEND_HOME and the derived directory constants are still read
// from process.env at module-eval time, exactly as before — the test harness
// bundles this module together with contexts.ts via `bun build`, so the env-read
// timing is preserved. This module has no runtime dependency on contexts.ts; it
// imports only types (type-only) from tend-types.ts.

import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import type {
	InboxEventDedupeClaim,
	InboxEventRecord,
	InboxEventStatus,
	ContextKind,
	SessionRecord,
	SchedulerRecord,
	StoredRecord,
} from "./tend-types";

function resolveHome(): string {
	// homedir() caches the OS home at process start under some runtimes (e.g. Bun
	// ignores a process.env.HOME mutated after launch), which makes the storage
	// root non-overridable and breaks isolated testing. Prefer the live HOME env
	// so callers can redirect storage by setting it before this module loads.
	const envHome = process.env.HOME?.trim();
	return envHome || homedir();
}

// PI_TEND_HOME lets operators and tests point durable context storage at an
// explicit directory; otherwise it defaults to <home>/.pi/tend.
export const TEND_HOME = process.env.PI_TEND_HOME?.trim() || path.join(resolveHome(), ".pi", "tend");
export const EXTENSION_DIR = path.dirname(fileURLToPath(import.meta.url));

// A leading `~/` or `$HOME/` in an env-provided path resolves against HOME —
// shells don't expand either inside quoted env assignments, and a literal `~`
// dir is exactly the historical EACCES bug (see tend-runtime's expandHome).
function expandEnvHome(value: string): string {
	if (value === "~" || value === "$HOME") return resolveHome();
	if (value.startsWith("~/")) return path.join(resolveHome(), value.slice(2));
	if (value.startsWith("$HOME/")) return path.join(resolveHome(), value.slice(6));
	return value;
}

// PI_TEND_CODE_DIR points the extension at its recipe directory. The app sets
// it for every session it launches (local AND remote: tend_terminal.rs), and
// `tend_provision`/`tend_extension` install recipes to `~/.pi/agent/contexts`
// to match. The bundle-relative fallback only holds in-repo (agent/extensions →
// agent/contexts); a DEPLOYED bundle lives in `<state>/extension/`, where
// `../contexts` is the context-RECORDS dir and recipe sync silently no-ops —
// honoring the env var is what makes remote recipe sync work at all.
const envCodeDir = process.env.PI_TEND_CODE_DIR?.trim();
export const CONTEXT_CODE_DIR = envCodeDir ? expandEnvHome(envCodeDir) : path.join(EXTENSION_DIR, "..", "contexts");
export const EVENTS_DIR = path.join(TEND_HOME, "events");
export const EVENT_DEDUPE_DIR = path.join(TEND_HOME, "event-dedupe");
export const SCHEDULER_DIR = path.join(TEND_HOME, "scheduler");
export const DEAD_LETTER_DIR = path.join(TEND_HOME, "dead-letter");
export const SESSIONS_DIR = path.join(TEND_HOME, "sessions");
export const WORKSPACES_DIR = path.join(TEND_HOME, "workspaces");
export const RECIPE_PARAMS_DIR = path.join(TEND_HOME, "recipe-params");
export const RPC_DIR = path.join(TEND_HOME, "rpc");
export const LOGS_DIR = path.join(TEND_HOME, "logs");
export const FOCUS_PATH = path.join(TEND_HOME, "focus.json");
export const PR_TOOLS_SCRIPT = path.join(homedir(), ".config", "opencode", "scripts", "pr-tools.sh");
export const LOCK_TTL_MS = 10 * 60_000;
export const KIND_DIRS: Record<ContextKind, string> = {
	context: path.join(TEND_HOME, "contexts"),
	source: path.join(TEND_HOME, "sources"),
	monitor: path.join(TEND_HOME, "monitors"),
	inbox: path.join(TEND_HOME, "inboxes"),
};

export function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function nowIso(): string {
	return new Date().toISOString();
}

export function newEventId(): string {
	return `de_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function newTickId(): string {
	return `tick_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function safeStorageName(value: string): string {
	const cleaned = value
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9._-]+/g, "-")
		.replace(/^-+|-+$/g, "");
	return cleaned.slice(0, 80) || "record";
}

// One FNV for the whole JS side (fnv-core.mjs): imported AND re-exported (a
// bare re-export creates no local binding for the dedupe-claim path below).
import { fnv32Hex as hashText } from "./fnv-core.mjs";
export { hashText };

export function ensureDir(dir: string) {
	mkdirSync(dir, { recursive: true });
}

export function recordPath(kind: ContextKind, id: string): string {
	return path.join(KIND_DIRS[kind], `${safeStorageName(id)}.json`);
}

export function rpcPaths(sessionId: string): { fifoPath: string; logPath: string } {
	const name = safeStorageName(sessionId);
	return {
		fifoPath: path.join(RPC_DIR, `${name}.fifo`),
		logPath: path.join(LOGS_DIR, `${name}.log`),
	};
}

export function inboxEventsDir(inboxId: string): string {
	return path.join(EVENTS_DIR, safeStorageName(inboxId));
}

export function inboxEventPath(inboxId: string, id: string): string {
	return path.join(inboxEventsDir(inboxId), `${safeStorageName(id)}.json`);
}

export function deadLetterDir(inboxId: string): string {
	return path.join(DEAD_LETTER_DIR, safeStorageName(inboxId));
}

export function deadLetterPath(inboxId: string, id: string): string {
	return path.join(deadLetterDir(inboxId), `${safeStorageName(id)}.json`);
}

export function inboxEventDedupeDir(inboxId: string): string {
	return path.join(EVENT_DEDUPE_DIR, safeStorageName(inboxId));
}

export function inboxEventDedupePath(inboxId: string, dedupeKey: string): string {
	return path.join(inboxEventDedupeDir(inboxId), `${hashText(dedupeKey)}.json`);
}

export function schedulerPath(monitorId: string): string {
	return path.join(SCHEDULER_DIR, `${safeStorageName(monitorId)}.json`);
}

export function recipeParamsPath(recipeId: string): string {
	return path.join(RECIPE_PARAMS_DIR, `${safeStorageName(recipeId)}.json`);
}

export function sessionPath(id: string): string {
	return path.join(SESSIONS_DIR, `${safeStorageName(id)}.json`);
}

export function readJsonFile<T>(file: string): T | undefined {
	try {
		if (!existsSync(file)) return undefined;
		return JSON.parse(readFileSync(file, "utf-8")) as T;
	} catch {
		return undefined;
	}
}

function errorCode(error: unknown): string | undefined {
	return isRecord(error) && typeof error.code === "string" ? error.code : undefined;
}

function fsyncDirectory(dir: string) {
	let fd: number | undefined;
	try {
		fd = openSync(dir, "r");
		fsyncSync(fd);
	} catch {
		// Some platforms/filesystems do not support directory fsync. The file
		// rename is still atomic; this only strengthens crash durability.
	} finally {
		if (fd !== undefined) {
			try {
				closeSync(fd);
			} catch {
				// Ignore close failures for best-effort directory sync.
			}
		}
	}
}

function writeFileDurably(file: string, text: string, flags: "w" | "wx") {
	ensureDir(path.dirname(file));
	let fd: number | undefined;
	try {
		fd = openSync(file, flags, 0o600);
		writeFileSync(fd, text, "utf-8");
		fsyncSync(fd);
	} finally {
		if (fd !== undefined) closeSync(fd);
	}
	fsyncDirectory(path.dirname(file));
}

export function writeFileAtomic(file: string, text: string) {
	const dir = path.dirname(file);
	ensureDir(dir);
	const temp = path.join(
		dir,
		`.${path.basename(file)}.${process.pid}.${Date.now().toString(36)}.${Math.random().toString(36).slice(2)}.tmp`,
	);
	try {
		writeFileDurably(temp, text, "w");
		renameSync(temp, file);
		fsyncDirectory(dir);
	} catch (error) {
		rmSync(temp, { force: true });
		throw error;
	}
}

function writeJsonFileExclusive(file: string, value: unknown): boolean {
	try {
		writeFileDurably(file, `${JSON.stringify(value, null, 2)}\n`, "wx");
		return true;
	} catch (error) {
		if (errorCode(error) === "EEXIST") return false;
		throw error;
	}
}

export function writeJsonFile(file: string, value: unknown) {
	writeFileAtomic(file, `${JSON.stringify(value, null, 2)}\n`);
}

export function readRecipeParams(recipeId: string): Record<string, unknown> {
	const stored = readJsonFile<Record<string, unknown>>(recipeParamsPath(recipeId));
	return isRecord(stored?.params) ? stored.params : {};
}

export function writeRecipeParams(recipeId: string, params: Record<string, unknown>) {
	writeJsonFile(recipeParamsPath(recipeId), { recipeId, params, updatedAt: nowIso() });
}

export function deleteRecipeParams(recipeId: string) {
	rmSync(recipeParamsPath(recipeId), { force: true });
}

export function writeStoredRecord(record: StoredRecord) {
	writeJsonFile(recordPath(record.kind, record.id), record);
}

export function readStoredRecord<T extends StoredRecord = StoredRecord>(kind: ContextKind, id: string): T | undefined {
	const record = readJsonFile<StoredRecord>(recordPath(kind, id));
	return record?.kind === kind ? (record as T) : undefined;
}

export function listRecords(kind: ContextKind, limit: number): StoredRecord[] {
	const dir = KIND_DIRS[kind];
	if (!existsSync(dir)) return [];
	return readdirSync(dir)
		.filter((name: string) => name.endsWith(".json"))
		.map((name: string) => readJsonFile<StoredRecord>(path.join(dir, name)))
		.filter((record: StoredRecord | undefined): record is StoredRecord => !!record && record.kind === kind)
		.slice(-Math.max(1, limit))
		.reverse();
}

export function listInboxEvents(inboxId: string, limit: number): InboxEventRecord[] {
	const dir = inboxEventsDir(inboxId);
	if (!existsSync(dir)) return [];
	return readdirSync(dir)
		.filter((name: string) => name.endsWith(".json"))
		.map((name: string) => readJsonFile<InboxEventRecord>(path.join(dir, name)))
		.filter((record: InboxEventRecord | undefined): record is InboxEventRecord => !!record && record.inboxId === inboxId)
		.slice(-Math.max(1, limit))
		.reverse();
}

export function listSchedulers(limit: number): SchedulerRecord[] {
	if (!existsSync(SCHEDULER_DIR)) return [];
	return readdirSync(SCHEDULER_DIR)
		.filter((name: string) => name.endsWith(".json"))
		.map((name: string) => readJsonFile<SchedulerRecord>(path.join(SCHEDULER_DIR, name)))
		.filter((record: SchedulerRecord | undefined): record is SchedulerRecord => !!record)
		.slice(-Math.max(1, limit))
		.reverse();
}

export function readScheduler(monitorId: string): SchedulerRecord | undefined {
	return readJsonFile<SchedulerRecord>(schedulerPath(monitorId));
}

export function writeScheduler(record: SchedulerRecord) {
	writeJsonFile(schedulerPath(record.monitorId), { ...record, updatedAt: nowIso() });
}

export function readSession(id: string): SessionRecord | undefined {
	return readJsonFile<SessionRecord>(sessionPath(id));
}

export function listSessions(limit: number, contextId?: string): SessionRecord[] {
	if (!existsSync(SESSIONS_DIR)) return [];
	return readdirSync(SESSIONS_DIR)
		.filter((name: string) => name.endsWith(".json"))
		.map((name: string) => readJsonFile<SessionRecord>(path.join(SESSIONS_DIR, name)))
		.filter((record: SessionRecord | undefined): record is SessionRecord => {
			return !!record && (!contextId || record.contextId === contextId);
		})
		.slice(-Math.max(1, limit))
		.reverse();
}

export function findSessionByKey(contextId: string, sessionKey: string): SessionRecord | undefined {
	return listSessions(1000, contextId).find((record) => record.sessionKey === sessionKey);
}

export function focusRecord(): { sessionId?: string; updatedAt?: string } {
	return readJsonFile<{ sessionId?: string; updatedAt?: string }>(FOCUS_PATH) ?? {};
}

export function writeFocus(sessionId: string | undefined) {
	writeJsonFile(FOCUS_PATH, { sessionId, updatedAt: nowIso() });
}

export function countInboxEvents(): number {
	if (!existsSync(EVENTS_DIR)) return 0;
	return readdirSync(EVENTS_DIR).reduce((total: number, inboxDir: string) => {
		const fullPath = path.join(EVENTS_DIR, inboxDir);
		try {
			return total + readdirSync(fullPath).filter((name: string) => name.endsWith(".json")).length;
		} catch {
			return total;
		}
	}, 0);
}

export function readInboxEventDedupeClaim(inboxId: string, dedupeKey: string): InboxEventDedupeClaim | undefined {
	const claim = readJsonFile<InboxEventDedupeClaim>(inboxEventDedupePath(inboxId, dedupeKey));
	if (!claim || claim.inboxId !== inboxId || claim.dedupeKey !== dedupeKey) return undefined;
	return claim;
}

export function writeInboxEventDedupeClaim(event: InboxEventRecord): boolean {
	if (!event.dedupeKey) return false;
	const at = nowIso();
	return writeJsonFileExclusive(inboxEventDedupePath(event.inboxId, event.dedupeKey), {
		inboxId: event.inboxId,
		dedupeKey: event.dedupeKey,
		eventId: event.id,
		claimedAt: at,
		updatedAt: at,
	});
}

export function inboxEventFromDedupeClaim(claim: InboxEventDedupeClaim): InboxEventRecord | undefined {
	return readInboxEvent(claim.inboxId, claim.eventId);
}

export function findInboxEventByDedupeKey(inboxId: string, dedupeKey: string): InboxEventRecord | undefined {
	const claim = readInboxEventDedupeClaim(inboxId, dedupeKey);
	const claimedEvent = claim ? inboxEventFromDedupeClaim(claim) : undefined;
	if (claimedEvent) return claimedEvent;
	const existing = listInboxEvents(inboxId, 1000).find((event) => event.dedupeKey === dedupeKey);
	if (existing) writeInboxEventDedupeClaim(existing);
	return existing;
}

export function writeInboxEvent(event: InboxEventRecord) {
	writeJsonFile(inboxEventPath(event.inboxId, event.id), event);
}

export function readInboxEvent(inboxId: string, id: string): InboxEventRecord | undefined {
	return readJsonFile<InboxEventRecord>(inboxEventPath(inboxId, id));
}

export function reserveInboxEventDedupe(event: InboxEventRecord): { event: InboxEventRecord; duplicate?: InboxEventRecord; recoveredClaim?: boolean } {
	if (!event.dedupeKey) return { event };
	const existing = findInboxEventByDedupeKey(event.inboxId, event.dedupeKey);
	if (existing) return { event: existing, duplicate: existing };
	if (writeInboxEventDedupeClaim(event)) return { event };

	const claim = readInboxEventDedupeClaim(event.inboxId, event.dedupeKey);
	const claimedEvent = claim ? inboxEventFromDedupeClaim(claim) : undefined;
	if (claimedEvent) return { event: claimedEvent, duplicate: claimedEvent };
	if (claim?.eventId) {
		const at = nowIso();
		const recovered = {
			...event,
			id: claim.eventId,
			createdAt: claim.claimedAt || event.createdAt,
			updatedAt: at,
		};
		writeJsonFile(inboxEventDedupePath(event.inboxId, event.dedupeKey), { ...claim, updatedAt: at, recoveredAt: at });
		return { event: recovered, recoveredClaim: true };
	}
	return { event };
}

export function persistInboxEvent(event: InboxEventRecord): { event: InboxEventRecord; duplicate: boolean; recoveredClaim?: boolean } {
	const reserved = reserveInboxEventDedupe(event);
	if (reserved.duplicate) return { event: reserved.duplicate, duplicate: true };
	const existed = existsSync(inboxEventPath(reserved.event.inboxId, reserved.event.id));
	writeInboxEvent(reserved.event);
	return { event: reserved.event, duplicate: existed, recoveredClaim: reserved.recoveredClaim };
}

export function isOpenInboxEventStatus(status: InboxEventStatus): boolean {
	return status === "pending" || status === "routed";
}

export function listDeadLetterEvents(inboxId: string, limit: number): InboxEventRecord[] {
	const dir = deadLetterDir(inboxId);
	if (!existsSync(dir)) return [];
	return readdirSync(dir)
		.filter((name: string) => name.endsWith(".json"))
		.map((name: string) => readJsonFile<InboxEventRecord>(path.join(dir, name)))
		.filter((record: InboxEventRecord | undefined): record is InboxEventRecord => !!record && record.inboxId === inboxId)
		.slice(-Math.max(1, limit))
		.reverse();
}

export function countDeadLetterEvents(inboxId: string): number {
	const dir = deadLetterDir(inboxId);
	if (!existsSync(dir)) return 0;
	try {
		return readdirSync(dir).filter((name: string) => name.endsWith(".json")).length;
	} catch {
		return 0;
	}
}
