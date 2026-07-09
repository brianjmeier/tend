/**
 * mcp-run-store.ts
 *
 * Persisted-run store for mcp-code-mode.
 *
 * Contains: path helpers, JSON file I/O primitives, run-record CRUD,
 * saved-snippet CRUD, and the RunExecutionState factory.
 *
 * This is a pure extract-module refactor: all behaviour is identical to the
 * corresponding code that previously lived in mcp-code-mode.ts.
 */

import * as path from "node:path";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";

// ---------------------------------------------------------------------------
// Re-exported types used by callers in mcp-code-mode.ts
// ---------------------------------------------------------------------------

export interface ToolTraceEntry {
	tool: string;
	args: unknown;
	ok: boolean;
	text: string;
	hash?: string;
	content?: unknown[];
	details?: unknown;
	isError?: boolean;
	updates?: unknown[];
	ms: number;
	replayed?: boolean;
}

export interface PhaseTraceEntry {
	title: string;
	startedAt: string;
	endedAt?: string;
	budgetMs?: number;
	elapsedMs?: number;
	overBudget?: boolean;
}

export interface ToolCodeUsageSummary {
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
	cost: number;
	contextTokens: number;
	turns: number;
	sources: number;
}

export interface CodeRunDetails {
	runId?: string;
	name?: string;
	result: unknown;
	logs: string[];
	trace: ToolTraceEntry[];
	phases: string[];
	phaseDetails: PhaseTraceEntry[];
	usage?: ToolCodeUsageSummary;
	availableTools: string[];
	loadErrors: Array<{ entry: string; error: string }>;
	sourceValidation?: unknown;
	schemaValidation?: unknown;
}

type ToolCodeRunStatus = "running" | "paused" | "completed" | "failed" | "canceled";
type JsonSchema = Record<string, unknown>;

export interface ToolCodeRunRecord {
	id: string;
	name?: string;
	status: ToolCodeRunStatus;
	code: string;
	args?: unknown;
	allowedTools?: string[];
	timeoutMs?: number;
	background?: boolean;
	resumeFrom?: string;
	schema?: JsonSchema;
	startedAt: string;
	updatedAt: string;
	completedAt?: string;
	details?: Partial<CodeRunDetails>;
	error?: string;
}

export interface SavedToolCode {
	name: string;
	code: string;
	allowedTools?: string[];
	schema?: JsonSchema;
	slashCommands?: string[];
	createdAt: string;
	updatedAt: string;
}

export interface RunExecutionState {
	runId: string;
	resumeTrace?: ToolTraceEntry[];
	firstMiss: number;
	onTraceChange?: (trace: ToolTraceEntry[]) => void;
	onProgressChange?: (progress: Partial<CodeRunDetails>) => void;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

export const TOOL_CODE_HOME = process.env.PI_TOOL_CODE_HOME || path.join(homedir(), ".pi", "tool-code");
export const RUNS_DIR = path.join(TOOL_CODE_HOME, "runs");
export const SAVED_DIR = path.join(TOOL_CODE_HOME, "saved");

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------

export function nowIso(): string {
	return new Date().toISOString();
}

export function newRunId(): string {
	return `tc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function safeStorageName(value: string): string {
	const cleaned = value
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9._-]+/g, "-")
		.replace(/^-+|-+$/g, "");
	return cleaned.slice(0, 80) || "tool-code";
}

function ensureDir(dir: string) {
	mkdirSync(dir, { recursive: true });
}

// ---------------------------------------------------------------------------
// Path helpers
// ---------------------------------------------------------------------------

export function runRecordPath(id: string): string {
	return path.join(RUNS_DIR, `${safeStorageName(id)}.json`);
}

export function savedRecordPath(name: string): string {
	return path.join(SAVED_DIR, `${safeStorageName(name)}.json`);
}

// ---------------------------------------------------------------------------
// JSON file I/O primitives
// ---------------------------------------------------------------------------

export function readJsonFile<T>(file: string): T | undefined {
	try {
		if (!existsSync(file)) return undefined;
		return JSON.parse(readFileSync(file, "utf-8")) as T;
	} catch {
		return undefined;
	}
}

export function writeJsonFile(file: string, value: unknown) {
	ensureDir(path.dirname(file));
	writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, "utf-8");
}

// ---------------------------------------------------------------------------
// Run-record CRUD
// ---------------------------------------------------------------------------

export function writeRunRecord(record: ToolCodeRunRecord) {
	record.updatedAt = nowIso();
	writeJsonFile(runRecordPath(record.id), record);
}

export function readRunRecord(id: string): ToolCodeRunRecord | undefined {
	return readJsonFile<ToolCodeRunRecord>(runRecordPath(id));
}

export function listRecords<T>(dir: string, limit: number): T[] {
	if (!existsSync(dir)) return [];
	return readdirSync(dir)
		.filter((name) => name.endsWith(".json"))
		.map((name) => readJsonFile<T>(path.join(dir, name)))
		.filter((record): record is T => !!record)
		.slice(-Math.max(1, limit))
		.reverse();
}

// ---------------------------------------------------------------------------
// Saved-snippet CRUD
// ---------------------------------------------------------------------------

export function writeSavedRecord(record: SavedToolCode) {
	writeJsonFile(savedRecordPath(record.name), record);
}

export function readSavedRecord(name: string): SavedToolCode | undefined {
	return readJsonFile<SavedToolCode>(savedRecordPath(name));
}

export function listSavedRecords(limit = 1000): SavedToolCode[] {
	return listRecords<SavedToolCode>(SAVED_DIR, limit);
}

// ---------------------------------------------------------------------------
// Run-record status transition
// ---------------------------------------------------------------------------

export function updateRunStatus(id: string, status: ToolCodeRunStatus, error?: string): ToolCodeRunRecord | undefined {
	const run = readRunRecord(id);
	if (!run) return undefined;
	run.status = status;
	run.updatedAt = nowIso();
	if (error !== undefined) run.error = error;
	writeRunRecord(run);
	return run;
}

// ---------------------------------------------------------------------------
// Run-record creation
// ---------------------------------------------------------------------------

interface CreateRunRecordParams {
	code: string;
	name?: string;
	saveAs?: string;
	saved?: string;
	args?: unknown;
	allowedTools?: string[];
	timeoutMs?: number;
	background?: boolean;
	resumeFrom?: string;
	schema?: JsonSchema;
}

export function createRunRecord(params: CreateRunRecordParams): ToolCodeRunRecord {
	const at = nowIso();
	const record: ToolCodeRunRecord = {
		id: newRunId(),
		name: params.name || params.saveAs || params.saved,
		status: "running",
		code: params.code,
		args: params.args,
		allowedTools: params.allowedTools,
		timeoutMs: params.timeoutMs,
		background: params.background,
		resumeFrom: params.resumeFrom,
		schema: params.schema,
		startedAt: at,
		updatedAt: at,
	};
	writeRunRecord(record);
	return record;
}

// ---------------------------------------------------------------------------
// RunExecutionState factory
// ---------------------------------------------------------------------------

export function createRunState(record: ToolCodeRunRecord, resumeFrom: string | undefined): RunExecutionState {
	const prior = resumeFrom ? readRunRecord(resumeFrom) : undefined;
	const resumeTrace = prior?.details?.trace;
	const onProgressChange = (progress: Partial<CodeRunDetails>) => {
		const persisted = readRunRecord(record.id);
		if (persisted?.status) record.status = persisted.status;
		record.details = {
			...(record.details ?? {}),
			runId: record.id,
			name: record.name,
			...progress,
		};
		writeRunRecord(record);
	};
	return {
		runId: record.id,
		resumeTrace,
		firstMiss: Number.POSITIVE_INFINITY,
		onProgressChange,
		onTraceChange(trace) {
			onProgressChange({ trace });
		},
	};
}
