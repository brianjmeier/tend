import { createRequire } from "node:module";
import * as path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import * as vm from "node:vm";
import { existsSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import {
	createEditToolDefinition,
	createFindToolDefinition,
	createGrepToolDefinition,
	createLsToolDefinition,
	createReadToolDefinition,
	createWriteToolDefinition,
	getAgentDir,
	type AgentToolResult,
	type AgentToolUpdateCallback,
	type ExtensionAPI,
	type ExtensionCommandContext,
	type ExtensionContext,
	type ExtensionFactory,
	type ExtensionHandler,
	type ToolDefinition,
	type ToolInfo,
} from "@mariozechner/pi-coding-agent";
import { Type } from "@sinclair/typebox";
import {
	RUNS_DIR,
	SAVED_DIR,
	createRunRecord,
	createRunState,
	listRecords,
	listSavedRecords,
	nowIso,
	readRunRecord,
	readSavedRecord,
	runRecordPath,
	savedRecordPath,
	updateRunStatus,
	writeSavedRecord,
	writeRunRecord,
	type CodeRunDetails,
	type RunExecutionState,
	type SavedToolCode,
	type ToolCodeRunRecord,
	type ToolTraceEntry,
	type PhaseTraceEntry,
	type ToolCodeUsageSummary,
} from "./mcp-run-store.ts";

declare const process: {
	cwd(): string;
	env: Record<string, string | undefined>;
	version: string;
};

const TOOL_NAME = "tool_code";
const LEGACY_TOOL_NAME = "mcp_code";
const DISABLE_ENV = "PI_DISABLE_TOOL_CODE_MODE";
const DEFAULT_TIMEOUT_MS = 20_000;
const MAX_TIMEOUT_MS = 30 * 60_000;
const MAX_CONSOLE_CHARS = 16_000;
const MAX_RESULT_CHARS = 24_000;
const MAX_TRACE_TEXT_CHARS = 4_000;
const INTERNAL_TOOL_NAMES = new Set([TOOL_NAME, LEGACY_TOOL_NAME]);
const CURRENT_FILE = path.resolve(fileURLToPath(import.meta.url));
const COMPLETION_ENTRY_TYPE = "tool-code-completion";
const require = createRequire(import.meta.url);

type CapturedHandler = (...args: unknown[]) => unknown | Promise<unknown>;

interface ExtensionEntry {
	path: string;
	label: string;
}

interface LoadError {
	entry: string;
	error: string;
}

interface CapturedRegistry {
	tools: Map<string, ToolDefinition>;
	toolSource: Map<string, string>;
	handlers: Map<string, CapturedHandler[]>;
	flags: Map<string, boolean | string | undefined>;
	loadErrors: LoadError[];
	entries: ExtensionEntry[];
	started: boolean;
}

interface ToolCodeParams {
	code?: string;
	saved?: string;
	args?: unknown;
	name?: string;
	timeoutMs?: number;
	allowedTools?: string[];
	background?: boolean;
	saveAs?: string;
	resumeFrom?: string;
	schema?: JsonSchema;
	validateOnly?: boolean;
	slashCommands?: string[];
}

interface ToolCodeResultsParams {
	action?: "list" | "get" | "saved" | "delete" | "cancel" | "restart" | "pause" | "resume";
	id?: string;
	name?: string;
	limit?: number;
	background?: boolean;
	resume?: boolean;
}

type ToolCodeRunStatus = "running" | "paused" | "completed" | "failed" | "canceled";

interface ToolCodeCompletionEntry {
	id: string;
	name?: string;
	status: ToolCodeRunStatus;
	startedAt: string;
	completedAt?: string;
	background?: boolean;
	toolCalls: number;
	phases: string[];
	overBudgetPhases?: string[];
	usage?: ToolCodeUsageSummary;
	resultPreview?: string;
	error?: string;
}

interface BackgroundRun {
	promise: Promise<CodeRunDetails>;
	abort: AbortController;
	paused: boolean;
	resumeWaiters: Array<() => void>;
}

type JsonSchema = Record<string, unknown>;

interface SchemaValidationResult {
	ok: boolean;
	errors: string[];
}

interface ToolCodeValidation {
	ok: boolean;
	errors: string[];
	warnings: string[];
}

interface AgentHelperOptions {
	agent?: string;
	agentType?: string;
	model?: string;
	thinking?: string;
	workspaceMode?: string;
	isolation?: string;
	cwd?: string;
	baseRef?: string;
	worktreeBaseDir?: string;
	goal?: string;
	allowedTools?: string[];
	permissions?: {
		mode?: "merge" | "replace";
		allow?: string[];
		deny?: string[];
	};
	label?: string;
	resultKey?: string;
	schema?: JsonSchema;
}

interface CheckpointOptions {
	title?: string;
	choices?: string[];
	defaultChoice?: string;
	required?: boolean;
}

interface WorkflowHelperOptions {
	allowedTools?: string[];
	timeoutMs?: number;
	schema?: JsonSchema;
	name?: string;
	resumeFrom?: string;
	returnDetails?: boolean;
}

let registry: CapturedRegistry | null = null;
let registryPromise: Promise<CapturedRegistry> | null = null;
let lastCtx: ExtensionContext | null = null;
const backgroundRuns = new Map<string, BackgroundRun>();
const registeredWorkflowCommands = new WeakMap<ExtensionAPI, Set<string>>();
const RESERVED_WORKFLOW_COMMANDS = new Set(["tool-code", "mcp-code-mode", "workflow", "workflows"]);

async function waitIfPaused(runId: string | undefined) {
	if (!runId) return;
	while (true) {
		const active = backgroundRuns.get(runId);
		if (!active?.paused) return;
		await new Promise<void>((resolve) => active.resumeWaiters.push(resolve));
	}
}

function releasePausedRun(active: BackgroundRun) {
	active.paused = false;
	const waiters = active.resumeWaiters.splice(0);
	for (const resolve of waiters) resolve();
}

function clampTimeout(value: number | undefined): number {
	if (!Number.isFinite(value ?? DEFAULT_TIMEOUT_MS)) return DEFAULT_TIMEOUT_MS;
	return Math.max(1_000, Math.min(MAX_TIMEOUT_MS, Math.floor(value ?? DEFAULT_TIMEOUT_MS)));
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

function trim(value: string, max = MAX_RESULT_CHARS): string {
	if (value.length <= max) return value;
	return `${value.slice(0, Math.max(0, max - 16))}\n...[truncated]`;
}

function formatValue(value: unknown, max = MAX_RESULT_CHARS): string {
	if (value === undefined) return "";
	if (typeof value === "string") return trim(value, max);
	try {
		return trim(JSON.stringify(value, null, 2) ?? String(value), max);
	} catch {
		return trim(String(value), max);
	}
}

function emptyUsageSummary(): ToolCodeUsageSummary {
	return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, contextTokens: 0, turns: 0, sources: 0 };
}

function numericField(record: Record<string, unknown>, ...keys: string[]): number {
	for (const key of keys) {
		const value = record[key];
		if (typeof value === "number" && Number.isFinite(value)) return value;
		if (typeof value === "string") {
			const parsed = Number(value);
			if (Number.isFinite(parsed)) return parsed;
		}
	}
	return 0;
}

function costField(record: Record<string, unknown>): number {
	const cost = record.cost;
	if (typeof cost === "number" && Number.isFinite(cost)) return cost;
	if (isRecord(cost)) return numericField(cost, "total", "usd", "amount");
	return 0;
}

function isUsageLike(record: Record<string, unknown>): boolean {
	return ["input", "output", "cacheRead", "cacheWrite", "cost", "contextTokens", "turns", "totalTokens", "inputTokens", "outputTokens", "promptTokens", "completionTokens", "cachedInputTokens"].some((key) => record[key] !== undefined);
}

function addUsageRecord(total: ToolCodeUsageSummary, record: Record<string, unknown>) {
	total.input += numericField(record, "input", "inputTokens", "promptTokens");
	total.output += numericField(record, "output", "outputTokens", "completionTokens");
	total.cacheRead += numericField(record, "cacheRead", "cacheReadTokens", "cachedInputTokens");
	total.cacheWrite += numericField(record, "cacheWrite", "cacheWriteTokens", "cachedOutputTokens");
	total.cost += costField(record);
	total.contextTokens = Math.max(total.contextTokens, numericField(record, "contextTokens", "totalTokens"));
	total.turns += numericField(record, "turns");
	total.sources++;
}

function collectUsage(value: unknown, total = emptyUsageSummary(), seen = new WeakSet<object>()): ToolCodeUsageSummary {
	if (!value || typeof value !== "object") return total;
	if (seen.has(value)) return total;
	seen.add(value);
	if (Array.isArray(value)) {
		for (const item of value) collectUsage(item, total, seen);
		return total;
	}
	if (isRecord(value)) {
		if (isUsageLike(value)) {
			addUsageRecord(total, value);
			return total;
		}
		for (const [key, child] of Object.entries(value)) {
			if (key === "messages" || key === "content") continue;
			collectUsage(child, total, seen);
		}
	}
	return total;
}

function usageHasValues(usage: ToolCodeUsageSummary | undefined): usage is ToolCodeUsageSummary {
	return !!usage && (usage.input > 0 || usage.output > 0 || usage.cacheRead > 0 || usage.cacheWrite > 0 || usage.cost > 0 || usage.turns > 0 || usage.contextTokens > 0);
}

function formatTokenCount(value: number): string {
	if (!value) return "";
	if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
	if (value >= 1_000) return `${(value / 1_000).toFixed(1)}k`;
	return String(value);
}

function usageText(usage: ToolCodeUsageSummary | undefined): string {
	if (!usageHasValues(usage)) return "";
	const parts: string[] = [];
	if (usage.turns) parts.push(`${usage.turns} turn${usage.turns === 1 ? "" : "s"}`);
	if (usage.input) parts.push(`in ${formatTokenCount(usage.input)}`);
	if (usage.output) parts.push(`out ${formatTokenCount(usage.output)}`);
	if (usage.cacheRead) parts.push(`cache read ${formatTokenCount(usage.cacheRead)}`);
	if (usage.cacheWrite) parts.push(`cache write ${formatTokenCount(usage.cacheWrite)}`);
	if (usage.contextTokens) parts.push(`ctx ${formatTokenCount(usage.contextTokens)}`);
	if (usage.cost) parts.push(`$${usage.cost.toFixed(4)}`);
	return parts.join(", ");
}

function toolParameterProperties(tool: ToolDefinition): Record<string, unknown> | undefined {
	const parameters = tool.parameters;
	return isRecord(parameters) && isRecord(parameters.properties) ? parameters.properties : undefined;
}

function buildCheckpointArgs(tool: ToolDefinition, question: string, opts: CheckpointOptions): Record<string, unknown> {
	const choices = Array.isArray(opts.choices) && opts.choices.every((choice) => typeof choice === "string") && opts.choices.length
		? opts.choices
		: ["approve", "deny"];
	const title = opts.title ?? "Workflow checkpoint";
	const fallback = { question, prompt: question, message: question, title, choices, options: choices, defaultChoice: opts.defaultChoice };
	const properties = toolParameterProperties(tool);
	if (!properties) return fallback;
	const args: Record<string, unknown> = {};
	for (const key of Object.keys(properties)) {
		if (key === "question" || key === "prompt" || key === "message" || key === "text" || key === "body") args[key] = question;
		else if (key === "title" || key === "label" || key === "header") args[key] = title;
		else if (key === "choices" || key === "options") args[key] = choices;
		else if (key === "default" || key === "defaultChoice") args[key] = opts.defaultChoice ?? choices[0];
	}
	const required = isRecord(tool.parameters) && Array.isArray(tool.parameters.required) ? tool.parameters.required : [];
	for (const key of required.filter((value): value is string => typeof value === "string")) {
		if (args[key] !== undefined) continue;
		args[key] = key.toLowerCase().includes("choice") || key.toLowerCase().includes("option") ? choices : question;
	}
	return Object.keys(args).length ? args : fallback;
}

function flattenDecisionValues(value: unknown, output: string[] = []): string[] {
	if (typeof value === "boolean") {
		output.push(value ? "true" : "false");
		return output;
	}
	if (typeof value === "string" || typeof value === "number") {
		output.push(String(value));
		return output;
	}
	if (Array.isArray(value)) {
		for (const item of value) flattenDecisionValues(item, output);
		return output;
	}
	if (isRecord(value)) {
		for (const key of ["approved", "confirmed", "ok", "allow", "allowed", "answer", "choice", "selected", "value", "result"]) {
			if (value[key] !== undefined) flattenDecisionValues(value[key], output);
		}
	}
	return output;
}

function checkpointApproval(result: { contentText: string; details: unknown }): boolean | undefined {
	const values = flattenDecisionValues(result.details);
	if (result.contentText) values.push(result.contentText);
	for (const value of values) {
		const normalized = value.trim().toLowerCase();
		if (/^(true|y|yes|approve|approved|allow|allowed|ok|continue|proceed)$/.test(normalized)) return true;
		if (/^(false|n|no|deny|denied|reject|rejected|cancel|canceled|stop)$/.test(normalized)) return false;
	}
	return undefined;
}

function stripStringsAndComments(source: string): string {
	let output = "";
	let index = 0;
	let mode: "code" | "single" | "double" | "template" | "line-comment" | "block-comment" = "code";
	while (index < source.length) {
		const char = source[index];
		const next = source[index + 1];
		if (mode === "code") {
			if (char === "'") mode = "single";
			else if (char === "\"") mode = "double";
			else if (char === "`") mode = "template";
			else if (char === "/" && next === "/") {
				mode = "line-comment";
				output += "  ";
				index += 2;
				continue;
			} else if (char === "/" && next === "*") {
				mode = "block-comment";
				output += "  ";
				index += 2;
				continue;
			} else {
				output += char;
				index++;
				continue;
			}
			output += " ";
			index++;
			continue;
		}
		if (mode === "line-comment") {
			output += char === "\n" ? "\n" : " ";
			if (char === "\n") mode = "code";
			index++;
			continue;
		}
		if (mode === "block-comment") {
			if (char === "*" && next === "/") {
				output += "  ";
				mode = "code";
				index += 2;
				continue;
			}
			output += char === "\n" ? "\n" : " ";
			index++;
			continue;
		}
		if (char === "\\") {
			output += " ";
			if (next) output += next === "\n" ? "\n" : " ";
			index += 2;
			continue;
		}
		const end = mode === "single" ? "'" : mode === "double" ? "\"" : "`";
		output += char === "\n" ? "\n" : " ";
		if (char === end) mode = "code";
		index++;
	}
	return output;
}

function validateToolCodeSource(code: string): ToolCodeValidation {
	const errors: string[] = [];
	const warnings: string[] = [];
	try {
		new vm.Script(`(async () => {\n"use strict";\n${code}\n})()`, { filename: "tool-code-mode.validation.js" });
	} catch (error) {
		errors.push(`Syntax error: ${errorMessage(error)}`);
	}
	const stripped = stripStringsAndComments(code);
	const blocked = ["import", "require", "process", "Buffer", "fetch", "globalThis", "global", "eval", "Function", "setTimeout", "setInterval", "clearTimeout", "clearInterval"];
	for (const name of blocked) {
		const pattern = new RegExp(`(^|[^.$\\w])${name}([^\\w]|$)`);
		if (pattern.test(stripped)) {
			errors.push(`Disallowed direct runtime access: ${name}. Use Pi tools instead.`);
		}
	}
	if (/while\s*\(\s*true\s*\)/.test(stripped) || /for\s*\(\s*;\s*;\s*\)/.test(stripped)) {
		warnings.push("Unbounded loop detected; tool_code has a timeout, but prefer loopUntilDry or bounded loops.");
	}
	return { ok: errors.length === 0, errors, warnings };
}

function validationText(validation: ToolCodeValidation): string {
	const lines = [validation.ok ? "tool_code validation passed." : "tool_code validation failed."];
	for (const warning of validation.warnings) lines.push(`warning: ${warning}`);
	for (const error of validation.errors) lines.push(`error: ${error}`);
	return lines.join("\n");
}

function extractJsonValue(text: string): unknown {
	const trimmed = text.trim();
	if (!trimmed) throw new Error("empty text cannot be parsed as JSON");
	try {
		return JSON.parse(trimmed);
	} catch {
		// Continue with fenced/block extraction.
	}

	const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
	if (fence) return JSON.parse(fence[1].trim());

	const starts = [trimmed.indexOf("{"), trimmed.indexOf("[")].filter((index) => index >= 0);
	if (!starts.length) throw new Error("no JSON object or array found");
	const start = Math.min(...starts);
	for (let end = trimmed.length; end > start; end--) {
		const candidate = trimmed.slice(start, end).trim();
		try {
			return JSON.parse(candidate);
		} catch {
			// Try a shorter suffix.
		}
	}
	throw new Error("could not parse JSON from text");
}

function validateSchema(value: unknown, schema: JsonSchema, pathName = "$"): SchemaValidationResult {
	const errors: string[] = [];
	const type = schema.type;
	if (typeof type === "string") {
		const actual = Array.isArray(value) ? "array" : value === null ? "null" : typeof value;
		if (type === "integer") {
			if (typeof value !== "number" || !Number.isInteger(value)) errors.push(`${pathName} should be integer`);
		} else if (type !== actual) {
			errors.push(`${pathName} should be ${type}, got ${actual}`);
		}
	}

	if (schema.enum && Array.isArray(schema.enum) && !schema.enum.some((item) => item === value)) {
		errors.push(`${pathName} should be one of ${schema.enum.map((item) => JSON.stringify(item)).join(", ")}`);
	}

	if (schema.type === "object" && isRecord(value)) {
		const required = Array.isArray(schema.required) ? schema.required.filter((item): item is string => typeof item === "string") : [];
		for (const key of required) {
			if (!(key in value)) errors.push(`${pathName}.${key} is required`);
		}
		const properties = isRecord(schema.properties) ? schema.properties : {};
		for (const [key, childSchema] of Object.entries(properties)) {
			if (key in value && isRecord(childSchema)) {
				errors.push(...validateSchema(value[key], childSchema, `${pathName}.${key}`).errors);
			}
		}
	}

	if (schema.type === "array" && Array.isArray(value) && isRecord(schema.items)) {
		value.forEach((item, index) => {
			errors.push(...validateSchema(item, schema.items as JsonSchema, `${pathName}[${index}]`).errors);
		});
	}

	return { ok: errors.length === 0, errors };
}

function coerceStructuredResult(value: unknown, schema: JsonSchema, label: string): unknown {
	const parsed = typeof value === "string" ? extractJsonValue(value) : value;
	const validation = validateSchema(parsed, schema);
	if (!validation.ok) {
		throw new Error(`${label} did not match schema: ${validation.errors.join("; ")}`);
	}
	return parsed;
}

function contentText(result: AgentToolResult | undefined): string {
	if (!result?.content) return "";
	return result.content
		.map((item) => {
			if (item.type === "text") return item.text ?? "";
			if (item.type === "image") return `[image: ${item.mimeType ?? "unknown"}]`;
			return formatValue(item, MAX_TRACE_TEXT_CHARS);
		})
		.filter(Boolean)
		.join("\n");
}

function trimConsole(logs: string[]): string[] {
	let used = 0;
	const trimmed: string[] = [];
	for (const line of logs) {
		const remaining = MAX_CONSOLE_CHARS - used;
		if (remaining <= 0) break;
		const next = line.length > remaining ? `${line.slice(0, Math.max(0, remaining - 14))}...[truncated]` : line;
		trimmed.push(next);
		used += next.length;
	}
	return trimmed;
}

function unique<T>(values: T[]): T[] {
	return Array.from(new Set(values));
}

function safeReadJson(file: string): Record<string, unknown> | undefined {
	try {
		if (!existsSync(file)) return undefined;
		const parsed = JSON.parse(readFileSync(file, "utf-8"));
		return isRecord(parsed) ? parsed : undefined;
	} catch {
		return undefined;
	}
}

function normalizeWorkflowCommandName(value: string): string {
	const name = value.trim().replace(/^\/+/, "").toLowerCase();
	if (!/^[a-z][a-z0-9_-]{0,63}$/.test(name)) {
		throw new Error(`Invalid workflow slash command "${value}". Use letters, numbers, hyphens, or underscores, starting with a letter.`);
	}
	if (RESERVED_WORKFLOW_COMMANDS.has(name)) {
		throw new Error(`Workflow slash command /${name} is reserved.`);
	}
	return name;
}

function normalizeWorkflowCommandNames(values: string[] | undefined): string[] | undefined {
	if (!values) return undefined;
	const normalized = values.map(normalizeWorkflowCommandName);
	return Array.from(new Set(normalized));
}

function savedRecordForSlashCommand(command: string): SavedToolCode | { error: string } | undefined {
	const name = normalizeWorkflowCommandName(command);
	const matches = listSavedRecords().filter((record) => record.slashCommands?.includes(name));
	if (matches.length > 1) {
		return { error: `Multiple saved workflows declare /${name}: ${matches.map((record) => record.name).join(", ")}` };
	}
	return matches[0];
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

function hashText(value: string): string {
	let hash = 2166136261;
	for (let i = 0; i < value.length; i++) {
		hash ^= value.charCodeAt(i);
		hash = Math.imul(hash, 16777619);
	}
	return (hash >>> 0).toString(16);
}

function hashToolCall(name: string, args: unknown): string {
	return hashText(`${name}:${stableStringify(args)}`);
}

function normalizeCodeParams(params: ToolCodeParams): ToolCodeParams & { code: string } {
	let code = params.code;
	if (!code && params.saved) {
		const saved = readSavedRecord(params.saved);
		if (!saved) throw new Error(`Saved tool_code snippet not found: ${params.saved}`);
		code = saved.code;
		return {
			...params,
			code,
			allowedTools: params.allowedTools ?? saved.allowedTools,
			schema: params.schema ?? saved.schema,
			name: params.name ?? saved.name,
		};
	}
	if (!code || !code.trim()) throw new Error("tool_code requires `code` or `saved`.");
	return { ...params, code };
}

function npmPackageName(source: string): string | undefined {
	if (!source.startsWith("npm:")) return undefined;
	const spec = source.slice("npm:".length).trim();
	if (!spec) return undefined;
	if (spec.startsWith("@")) {
		const slash = spec.indexOf("/");
		if (slash === -1) return spec;
		const versionAt = spec.indexOf("@", slash + 1);
		return versionAt === -1 ? spec : spec.slice(0, versionAt);
	}
	const versionAt = spec.lastIndexOf("@");
	return versionAt > 0 ? spec.slice(0, versionAt) : spec;
}

function settingsPackages(settingsPath: string): string[] {
	const settings = safeReadJson(settingsPath);
	if (!settings || !Array.isArray(settings.packages)) return [];
	return settings.packages.filter((pkg): pkg is string => typeof pkg === "string");
}

function packageJsonExtensions(packageRoot: string, label: string): ExtensionEntry[] {
	const packageJsonPath = path.join(packageRoot, "package.json");
	const packageJson = safeReadJson(packageJsonPath);
	const pi = isRecord(packageJson?.pi) ? packageJson.pi : undefined;
	const extensions = Array.isArray(pi?.extensions) ? pi.extensions : undefined;
	const entries = extensions
		?.filter((entry): entry is string => typeof entry === "string")
		.map((entry) => ({ path: path.resolve(packageRoot, entry), label }));
	if (entries?.length) return entries;
	for (const candidate of ["index.ts", "index.js", "index.mjs", "index.cjs"]) {
		const entry = path.join(packageRoot, candidate);
		if (existsSync(entry)) return [{ path: entry, label }];
	}
	return [];
}

function resolvePackageRoot(source: string, cwd: string, agentDir: string): string | undefined {
	const fromNpm = npmPackageName(source);
	if (fromNpm) {
		try {
			const packageJson = require.resolve(`${fromNpm}/package.json`, {
				paths: [
					agentDir,
					cwd,
					path.join(agentDir, "extensions"),
					path.join(cwd, ".pi"),
					"/usr/local/lib/node_modules",
				],
			});
			return path.dirname(packageJson);
		} catch {
			return undefined;
		}
	}

	const localPath = source.startsWith("file:") ? source.slice("file:".length) : source;
	const resolved = path.resolve(cwd, localPath);
	return existsSync(path.join(resolved, "package.json")) ? resolved : undefined;
}

function discoverLocalExtensionEntries(extensionsDir: string): ExtensionEntry[] {
	if (!existsSync(extensionsDir)) return [];
	const entries: ExtensionEntry[] = [];
	for (const name of readdirSync(extensionsDir).sort()) {
		if (name.startsWith(".")) continue;
		const fullPath = path.join(extensionsDir, name);
		const stat = statSync(fullPath);
		if (stat.isFile() && /\.(?:[cm]?js|ts)$/.test(name)) {
			entries.push({ path: fullPath, label: `local:${name}` });
			continue;
		}
		if (!stat.isDirectory()) continue;
		if (existsSync(path.join(fullPath, "package.json"))) {
			entries.push(...packageJsonExtensions(fullPath, `local:${name}`));
			continue;
		}
		for (const candidate of ["index.ts", "index.js", "index.mjs", "index.cjs"]) {
			const entry = path.join(fullPath, candidate);
			if (existsSync(entry)) {
				entries.push({ path: entry, label: `local:${name}` });
				break;
			}
		}
	}
	return entries;
}

function discoverExtensionEntries(cwd: string, agentDir: string): ExtensionEntry[] {
	const localEntries = discoverLocalExtensionEntries(path.join(agentDir, "extensions"));
	const packageSources = unique([
		...settingsPackages(path.join(agentDir, "settings.json")),
		...settingsPackages(path.join(cwd, ".pi", "settings.json")),
	]);
	const packageEntries = packageSources.flatMap((source) => {
		const packageRoot = resolvePackageRoot(source, cwd, agentDir);
		if (!packageRoot) {
			return [{ path: `missing:${source}`, label: source }];
		}
		return packageJsonExtensions(packageRoot, source);
	});
	return unique([...localEntries, ...packageEntries].map((entry) => path.resolve(entry.path)))
		.map((entryPath) => [...localEntries, ...packageEntries].find((entry) => path.resolve(entry.path) === entryPath)!)
		.filter((entry) => path.resolve(entry.path) !== CURRENT_FILE);
}

function runtimePath(...parts: string[]): string {
	return path.join("/usr/local/lib/node_modules/@mariozechner/pi-coding-agent", ...parts);
}

async function createJitiLoader() {
	const jitiPath = require.resolve("@mariozechner/jiti", {
		paths: [runtimePath(), "/usr/local/lib/node_modules"],
	});
	const { createJiti } = await import(pathToFileURL(jitiPath).href);
	return createJiti(import.meta.url, {
		moduleCache: false,
		alias: {
			"@mariozechner/pi-coding-agent": runtimePath("dist", "index.js"),
			"@mariozechner/pi-agent-core": runtimePath("node_modules", "@mariozechner", "pi-agent-core", "dist", "index.js"),
			"@mariozechner/pi-ai": runtimePath("node_modules", "@mariozechner", "pi-ai", "dist", "index.js"),
			"@mariozechner/pi-tui": runtimePath("node_modules", "@mariozechner", "pi-tui", "dist", "index.js"),
			"@sinclair/typebox": runtimePath("node_modules", "@sinclair", "typebox", "build", "esm", "index.mjs"),
			"@earendil-works/pi-coding-agent": runtimePath("dist", "index.js"),
			"@earendil-works/pi-agent-core": runtimePath("node_modules", "@mariozechner", "pi-agent-core", "dist", "index.js"),
			"@earendil-works/pi-ai": runtimePath("node_modules", "@mariozechner", "pi-ai", "dist", "index.js"),
			"@earendil-works/pi-tui": runtimePath("node_modules", "@mariozechner", "pi-tui", "dist", "index.js"),
		},
	});
}

async function loadExtensionFactory(entryPath: string): Promise<ExtensionFactory> {
	const jiti = await createJitiLoader();
	const factory = await jiti.import(entryPath, { default: true });
	if (typeof factory !== "function") {
		throw new Error(`Extension did not export a factory function: ${entryPath}`);
	}
	return factory as ExtensionFactory;
}

function makeToolInfo(tool: ToolDefinition, source: string): ToolInfo {
	return {
		name: tool.name,
		description: tool.description,
		parameters: tool.parameters,
		sourceInfo: { type: "extension", path: source } as ToolInfo["sourceInfo"],
	};
}

function buildGetAllTools(pi: ExtensionAPI, captured: CapturedRegistry): () => ToolInfo[] {
	return () => {
		const realTools = pi.getAllTools();
		const byName = new Map(realTools.map((tool) => [tool.name, tool]));
		for (const [name, tool] of captured.tools) {
			byName.set(name, makeToolInfo(tool, captured.toolSource.get(name) ?? "tool-code-capture"));
		}
		return Array.from(byName.values()).sort((a, b) => a.name.localeCompare(b.name));
	};
}

function createCaptureApi(pi: ExtensionAPI, captured: CapturedRegistry, source: string): ExtensionAPI {
	const api: Partial<ExtensionAPI> = {
		on(event: string, handler: ExtensionHandler<any, any>) {
			const handlers = captured.handlers.get(event) ?? [];
			handlers.push(handler as CapturedHandler);
			captured.handlers.set(event, handlers);
		},
		registerTool(tool: ToolDefinition) {
			if (INTERNAL_TOOL_NAMES.has(tool.name)) return;
			captured.tools.set(tool.name, tool);
			captured.toolSource.set(tool.name, source);
		},
		registerCommand() {},
		registerShortcut() {},
		registerMessageRenderer() {},
		registerFlag(name: string, options: { default?: boolean | string }) {
			captured.flags.set(name, options.default);
		},
		getFlag(name: string) {
			return pi.getFlag(name) ?? captured.flags.get(name);
		},
		sendMessage: pi.sendMessage.bind(pi),
		sendUserMessage: pi.sendUserMessage.bind(pi),
		appendEntry: pi.appendEntry.bind(pi),
		setSessionName: pi.setSessionName.bind(pi),
		getSessionName: pi.getSessionName.bind(pi),
		setLabel: pi.setLabel.bind(pi),
		exec: pi.exec.bind(pi),
		getActiveTools: pi.getActiveTools.bind(pi),
		getAllTools: buildGetAllTools(pi, captured),
		setActiveTools: pi.setActiveTools.bind(pi),
		getCommands: pi.getCommands.bind(pi),
		setModel: pi.setModel.bind(pi),
		getThinkingLevel: pi.getThinkingLevel.bind(pi),
		setThinkingLevel: pi.setThinkingLevel.bind(pi),
		registerProvider() {},
		unregisterProvider() {},
		events: pi.events,
	};
	return api as ExtensionAPI;
}

function addBuiltinToolDefinitions(captured: CapturedRegistry, cwd: string) {
	const builtins = [
		createReadToolDefinition(cwd),
		createEditToolDefinition(cwd),
		createWriteToolDefinition(cwd),
		createGrepToolDefinition(cwd),
		createFindToolDefinition(cwd),
		createLsToolDefinition(cwd),
	];
	for (const tool of builtins) {
		if (captured.tools.has(tool.name)) continue;
		captured.tools.set(tool.name, tool);
		captured.toolSource.set(tool.name, "pi:built-in");
	}
}

async function emitCaptured(captured: CapturedRegistry, event: { type: string; [key: string]: unknown }, ctx: ExtensionContext) {
	const handlers = captured.handlers.get(event.type) ?? [];
	const results: unknown[] = [];
	for (const handler of handlers) {
		results.push(await handler(event, ctx));
	}
	return results;
}

async function buildRegistry(pi: ExtensionAPI, ctx: ExtensionContext): Promise<CapturedRegistry> {
	const agentDir = getAgentDir();
	const captured: CapturedRegistry = {
		tools: new Map(),
		toolSource: new Map(),
		handlers: new Map(),
		flags: new Map(),
		loadErrors: [],
		entries: discoverExtensionEntries(ctx.cwd, agentDir),
		started: false,
	};

	addBuiltinToolDefinitions(captured, ctx.cwd);

	for (const entry of captured.entries) {
		if (entry.path.startsWith("missing:")) {
			captured.loadErrors.push({ entry: entry.label, error: "Configured package is not installed or could not be resolved." });
			continue;
		}
		if (!existsSync(entry.path)) {
			captured.loadErrors.push({ entry: entry.path, error: "Extension entry does not exist." });
			continue;
		}
		try {
			const factory = await loadExtensionFactory(entry.path);
			await factory(createCaptureApi(pi, captured, entry.path));
		} catch (error) {
			captured.loadErrors.push({ entry: entry.path, error: errorMessage(error) });
		}
	}

	try {
		await emitCaptured(captured, { type: "session_start", reason: "startup" }, ctx);
		captured.started = true;
	} catch (error) {
		captured.loadErrors.push({ entry: "captured:session_start", error: errorMessage(error) });
	}
	return captured;
}

async function ensureRegistry(pi: ExtensionAPI, ctx: ExtensionContext): Promise<CapturedRegistry> {
	lastCtx = ctx;
	if (registry) return registry;
	if (!registryPromise) {
		registryPromise = buildRegistry(pi, ctx).then((next) => {
			registry = next;
			registryPromise = null;
			return next;
		});
	}
	return registryPromise;
}

async function shutdownRegistry(ctx?: ExtensionContext) {
	if (!registry) return;
	const captured = registry;
	registry = null;
	registryPromise = null;
	if (!captured.started) return;
	try {
		await emitCaptured(captured, { type: "session_shutdown" }, ctx ?? lastCtx!);
	} catch {
		// Shutdown is best-effort; Pi itself is already shutting down or reloading.
	}
}

function createRunSignal(parentSignal: AbortSignal | undefined, timeoutMs: number) {
	const controller = new AbortController();
	let timeout: ReturnType<typeof globalThis.setTimeout> | undefined;
	const abort = () => controller.abort(parentSignal?.reason);
	if (parentSignal?.aborted) abort();
	else parentSignal?.addEventListener("abort", abort, { once: true });
	timeout = globalThis.setTimeout(() => controller.abort(new Error(`tool_code timed out after ${timeoutMs}ms`)), timeoutMs);
	return {
		signal: controller.signal,
		cleanup() {
			if (timeout) globalThis.clearTimeout(timeout);
			parentSignal?.removeEventListener("abort", abort);
		},
	};
}

function allowedToolSet(params: ToolCodeParams, captured: CapturedRegistry, activeTools: string[]): Set<string> {
	const activeCaptured = activeTools.filter((name) => captured.tools.has(name));
	const activeLimit = activeCaptured.length ? new Set(activeCaptured) : undefined;
	const requested = params.allowedTools !== undefined ? params.allowedTools : activeCaptured.length ? activeCaptured : Array.from(captured.tools.keys());
	const names = activeLimit ? requested.filter((name) => activeLimit.has(name)) : requested;
	return new Set(names.filter((name) => !INTERNAL_TOOL_NAMES.has(name)));
}

function listAvailableTools(captured: CapturedRegistry, allowed: Set<string>) {
	return Array.from(captured.tools.values())
		.filter((tool) => allowed.has(tool.name))
		.map((tool) => ({
			name: tool.name,
			description: tool.description,
			source: captured.toolSource.get(tool.name),
			parameters: tool.parameters,
		}))
		.sort((a, b) => a.name.localeCompare(b.name));
}

function tsStringLiteral(value: unknown): string {
	return JSON.stringify(String(value));
}

function typeNameForTool(name: string): string {
	const words = name.split(/[^a-zA-Z0-9]+/).filter(Boolean);
	const base = words.map((word) => `${word.slice(0, 1).toUpperCase()}${word.slice(1)}`).join("") || "Tool";
	return `${base}Args`;
}

function tsPropertyName(name: string): string {
	return /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(name) ? name : tsStringLiteral(name);
}

function schemaToTs(schema: unknown, depth = 0): string {
	if (!isRecord(schema)) return "unknown";
	if (Array.isArray(schema.enum) && schema.enum.length) {
		return schema.enum.map((value) => JSON.stringify(value)).join(" | ");
	}
	const union = Array.isArray(schema.anyOf) ? schema.anyOf : Array.isArray(schema.oneOf) ? schema.oneOf : undefined;
	if (union?.length) return union.map((item) => schemaToTs(item, depth + 1)).join(" | ");
	const intersection = Array.isArray(schema.allOf) ? schema.allOf : undefined;
	if (intersection?.length) return intersection.map((item) => schemaToTs(item, depth + 1)).join(" & ");
	const type = schema.type;
	if (type === "string") return "string";
	if (type === "number" || type === "integer") return "number";
	if (type === "boolean") return "boolean";
	if (type === "null") return "null";
	if (type === "array") {
		return `${schemaToTs(schema.items, depth + 1)}[]`;
	}
	if (type === "object" || isRecord(schema.properties)) {
		const properties = isRecord(schema.properties) ? schema.properties : {};
		const required = new Set(Array.isArray(schema.required) ? schema.required.filter((item): item is string => typeof item === "string") : []);
		const entries = Object.entries(properties);
		if (!entries.length) {
			if (isRecord(schema.additionalProperties)) return `Record<string, ${schemaToTs(schema.additionalProperties, depth + 1)}>`;
			return "Record<string, unknown>";
		}
		if (depth > 2) {
			return `{ ${entries.map(([key, value]) => `${tsPropertyName(key)}${required.has(key) ? "" : "?"}: ${schemaToTs(value, depth + 1)}`).join("; ")} }`;
		}
		const indent = "\t".repeat(depth + 1);
		const closing = "\t".repeat(depth);
		return `{\n${entries.map(([key, value]) => `${indent}${tsPropertyName(key)}${required.has(key) ? "" : "?"}: ${schemaToTs(value, depth + 1)};`).join("\n")}\n${closing}}`;
	}
	if (Array.isArray(type) && type.length) {
		return type.map((item) => schemaToTs({ ...schema, type: item }, depth + 1)).join(" | ");
	}
	return "unknown";
}

function commentBlock(text: string | undefined): string {
	if (!text) return "";
	const lines = text.trim().split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
	if (!lines.length) return "";
	return `/**\n${lines.map((line) => ` * ${line.replace(/\*\//g, "* /")}`).join("\n")}\n */\n`;
}

function formatToolTypeDeclarations(captured: CapturedRegistry, allowed: Set<string>, filterText?: string): string {
	const filter = filterText?.trim().toLowerCase();
	const tools = Array.from(captured.tools.values())
		.filter((tool) => allowed.has(tool.name))
		.filter((tool) => !filter || tool.name.toLowerCase().includes(filter) || tool.description?.toLowerCase().includes(filter))
		.sort((a, b) => a.name.localeCompare(b.name));
	if (!tools.length) return filter ? `No active tool schemas match: ${filterText}` : "No active tool schemas available.";
	const lines = [
		"type ToolCodeResult = { ok: boolean; contentText: string; content: unknown[]; details: unknown; isError?: boolean };",
		"",
		"declare function tool<Name extends string>(name: Name, args?: unknown): Promise<ToolCodeResult>;",
		"",
	];
	for (const tool of tools) {
		const typeName = typeNameForTool(tool.name);
		lines.push(`${commentBlock(tool.description)}type ${typeName} = ${schemaToTs(tool.parameters)};`);
		lines.push("");
	}
	lines.push("declare const tools: {");
	for (const tool of tools) {
		lines.push(`\t${tsPropertyName(tool.name)}(args: ${typeNameForTool(tool.name)}): Promise<ToolCodeResult>;`);
	}
	lines.push("};");
	return lines.join("\n");
}

async function executeCapturedTool(
	captured: CapturedRegistry,
	name: string,
	args: unknown,
	ctx: ExtensionContext,
	signal: AbortSignal | undefined,
	trace: ToolTraceEntry[],
	allowed: Set<string>,
	onUpdate: AgentToolUpdateCallback | undefined,
	runState: RunExecutionState | undefined,
): Promise<{ ok: boolean; contentText: string; content: AgentToolResult["content"]; details: unknown; isError: boolean }> {
	if (!allowed.has(name)) {
		throw new Error(`Tool ${name} is not available in this tool_code run.`);
	}
	const definition = captured.tools.get(name);
	if (!definition) {
		throw new Error(`Unknown tool: ${name}`);
	}

	const startedAt = Date.now();
	const updates: unknown[] = [];
	const toolCallId = `tool_code_${Date.now().toString(36)}_${trace.length}_${name.replace(/[^a-zA-Z0-9_-]/g, "_")}`;
	const preparedArgs = definition.prepareArguments ? definition.prepareArguments(args) : args;
	const hash = hashToolCall(name, preparedArgs);
	const callIndex = trace.length;
	const cached = runState?.resumeTrace?.[callIndex];
	if (runState && cached?.hash === hash && !cached.isError && cached.content && callIndex < runState.firstMiss) {
		const replayed: ToolTraceEntry = {
			...cached,
			args,
			ms: 0,
			replayed: true,
		};
		trace.push(replayed);
		runState.onTraceChange?.(trace);
		return {
			ok: true,
			contentText: contentText({ content: cached.content } as AgentToolResult),
			content: cached.content,
			details: cached.details,
			isError: false,
		};
	}
	if (runState && (cached?.hash !== hash || cached.isError || !cached.content)) {
		runState.firstMiss = Math.min(runState.firstMiss, callIndex);
	}
	try {
		const callResults = await emitCaptured(
			captured,
			{ type: "tool_call", toolCallId, toolName: name, input: preparedArgs as Record<string, unknown> },
			ctx,
		);
		const block = callResults.find((result) => isRecord(result) && result.block === true);
		if (isRecord(block)) {
			throw new Error(`Tool ${name} blocked by captured policy${typeof block.reason === "string" ? `: ${block.reason}` : "."}`);
		}
		const result = await definition.execute(
			toolCallId,
			preparedArgs as never,
			signal,
			(update) => {
				updates.push(update);
				onUpdate?.(update);
			},
			ctx,
		);
		const isError = !!(result as AgentToolResult & { isError?: boolean }).isError;
		const fullText = contentText(result);
		const text = trim(fullText, MAX_TRACE_TEXT_CHARS);
		trace.push({
			tool: name,
			args,
			ok: !isError,
			text,
			hash,
			content: result.content,
			details: result.details,
			isError,
			updates: updates.length ? updates : undefined,
			ms: Date.now() - startedAt,
		});
		runState?.onTraceChange?.(trace);
		await emitCaptured(
			captured,
			{
				type: "tool_result",
				toolCallId,
				toolName: name,
				input: preparedArgs as Record<string, unknown>,
				content: result.content,
				details: result.details,
				isError,
			},
			ctx,
		);
		return {
			ok: !isError,
			contentText: fullText,
			content: result.content,
			details: result.details,
			isError,
		};
	} catch (error) {
		const text = errorMessage(error);
		trace.push({ tool: name, args, ok: false, text, hash, isError: true, ms: Date.now() - startedAt });
		runState?.onTraceChange?.(trace);
		throw error;
	}
}

async function runToolCode(
	pi: ExtensionAPI,
	ctx: ExtensionContext,
	params: ToolCodeParams,
	onUpdate: AgentToolUpdateCallback | undefined,
	runState?: RunExecutionState,
	detachSignal = false,
	controlSignal?: AbortSignal,
): Promise<CodeRunDetails> {
	const captured = await ensureRegistry(pi, ctx);
	const timeoutMs = clampTimeout(params.timeoutMs);
	const allowed = allowedToolSet(params, captured, pi.getActiveTools());
	const logs: string[] = [];
	const trace: ToolTraceEntry[] = [];
	const phases: string[] = [];
	const phaseDetails: PhaseTraceEntry[] = [];
	let currentPhase: string | undefined;
	let currentPhaseDetail: PhaseTraceEntry | undefined;
	const runSignal = createRunSignal(controlSignal ?? (detachSignal ? undefined : ctx.signal), timeoutMs);

	const persistPhaseProgress = () => {
		runState?.onProgressChange?.({ phases, phaseDetails });
	};

	const finishPhase = () => {
		if (!currentPhaseDetail || currentPhaseDetail.endedAt) return;
		const elapsedMs = Date.now() - Date.parse(currentPhaseDetail.startedAt);
		currentPhaseDetail.elapsedMs = elapsedMs;
		currentPhaseDetail.endedAt = new Date().toISOString();
		if (currentPhaseDetail.budgetMs !== undefined && elapsedMs > currentPhaseDetail.budgetMs) {
			currentPhaseDetail.overBudget = true;
		}
		persistPhaseProgress();
	};

	const checkPhaseBudget = () => {
		if (!currentPhaseDetail?.budgetMs) return;
		const elapsedMs = Date.now() - Date.parse(currentPhaseDetail.startedAt);
		if (elapsedMs <= currentPhaseDetail.budgetMs) return;
		currentPhaseDetail.elapsedMs = elapsedMs;
		currentPhaseDetail.overBudget = true;
		persistPhaseProgress();
		throw new Error(`Phase "${currentPhaseDetail.title}" exceeded budget ${currentPhaseDetail.budgetMs}ms after ${elapsedMs}ms.`);
	};

	const runTool = async (name: string, args: unknown = {}) => {
		checkPhaseBudget();
		await waitIfPaused(runState?.runId);
		if (runSignal.signal.aborted) throw runSignal.signal.reason ?? new Error("tool_code run aborted");
		const result = await executeCapturedTool(captured, name, args, ctx, runSignal.signal, trace, allowed, onUpdate, runState);
		await waitIfPaused(runState?.runId);
		if (runSignal.signal.aborted) throw runSignal.signal.reason ?? new Error("tool_code run aborted");
		checkPhaseBudget();
		return result;
	};

	const tools = new Proxy(
		{},
		{
			get(_target, property) {
				if (property === "then") return undefined;
				if (typeof property !== "string") return undefined;
				return (args: unknown = {}) => runTool(property, args);
			},
		},
	);

	const phase = (title: string, opts: { budgetMs?: number } = {}) => {
		finishPhase();
		currentPhase = String(title || "Phase");
		if (!phases.includes(currentPhase)) phases.push(currentPhase);
		const budgetValue = isRecord(opts) ? opts.budgetMs : undefined;
		const budgetNumber = typeof budgetValue === "number" ? budgetValue : Number(budgetValue);
		const budgetMs = Number.isFinite(budgetNumber) && budgetNumber > 0 ? Math.floor(budgetNumber) : undefined;
		currentPhaseDetail = {
			title: currentPhase,
			startedAt: new Date().toISOString(),
			budgetMs,
		};
		phaseDetails.push(currentPhaseDetail);
		logs.push(`[phase] ${currentPhase}${budgetMs ? ` budget=${budgetMs}ms` : ""}`);
		persistPhaseProgress();
		return currentPhase;
	};

	const parallel = async (thunks: Array<() => unknown | Promise<unknown>>) => {
		if (!Array.isArray(thunks)) throw new Error("parallel() expects an array of functions");
		if (thunks.some((thunk) => typeof thunk !== "function")) {
			throw new Error("parallel() expects functions, not promises. Use items.map(item => () => ...).");
		}
		return Promise.all(
			thunks.map(async (thunk, index) => {
				try {
					return await thunk();
				} catch (error) {
					logs.push(`[parallel ${index}] ${errorMessage(error)}`);
					return null;
				}
			}),
		);
	};

	const pipeline = async (
		items: unknown[],
		...stages: Array<(previous: unknown, original: unknown, index: number) => unknown | Promise<unknown>>
	) => {
		if (!Array.isArray(items)) throw new Error("pipeline() expects an array as the first argument");
		if (stages.some((stage) => typeof stage !== "function")) throw new Error("pipeline() stages must be functions");
		return parallel(
			items.map((item, index) => async () => {
				let value = item;
				for (const stage of stages) value = await stage(value, item, index);
				return value;
			}),
		);
	};

	const agent = async (prompt: unknown, opts: AgentHelperOptions = {}) => {
		const schema = isRecord(opts.schema) ? opts.schema : undefined;
		const workspaceMode =
			opts.workspaceMode ?? (opts.isolation === "worktree" ? "isolated" : opts.isolation === "fork" ? "fork" : undefined);
		let task = String(prompt ?? "");
		if (currentPhase) task = `Workflow phase: ${currentPhase}\n\n${task}`;
		if (schema) {
			task += `\n\nReturn only JSON matching this JSON Schema:\n${JSON.stringify(schema)}`;
		}
		const result = await runTool("subagent", {
			agent: opts.agent ?? opts.agentType ?? "scout",
			task,
			cwd: opts.cwd,
			model: opts.model,
			thinking: opts.thinking,
			workspaceMode,
			baseRef: opts.baseRef,
			worktreeBaseDir: opts.worktreeBaseDir,
			goal: opts.goal,
			allowedTools: opts.allowedTools,
			permissions: opts.permissions,
			resultKey: opts.resultKey ?? opts.label,
		});
		if (schema) return coerceStructuredResult(result.contentText, schema, opts.label ?? "agent result");
		return result.contentText || result.details;
	};

	const checkpoint = async (prompt: unknown, opts: CheckpointOptions = {}) => {
		const toolName = ["ask_user", "ask-user", "askUser", "ask_user_choice", "ask-user-choice"]
			.find((name) => allowed.has(name) && captured.tools.has(name));
		if (!toolName) {
			throw new Error("checkpoint() requires an ask-user tool such as ask_user. Install npm:pi-ask-user and allow it for this run.");
		}
		const question = String(prompt ?? "Continue?");
		const definition = captured.tools.get(toolName);
		if (!definition) throw new Error(`checkpoint() could not resolve ${toolName}.`);
		const result = await runTool(toolName, buildCheckpointArgs(definition, question, opts));
		const approved = checkpointApproval(result);
		logs.push(`[checkpoint] ${question} => ${approved === undefined ? "unknown" : approved ? "approved" : "denied"}`);
		if ((opts.required ?? true) && approved !== true) {
			const answer = result.contentText || formatValue(result.details, 1_000);
			throw new Error(approved === false
				? `Workflow checkpoint denied: ${question}`
				: `Workflow checkpoint did not return approval for: ${question}${answer ? `\nAnswer: ${answer}` : ""}`);
		}
		return {
			approved,
			answer: result.contentText || result.details,
			contentText: result.contentText,
			details: result.details,
		};
	};

	const workflow = async (name: unknown, workflowArgs?: unknown, opts: WorkflowHelperOptions = {}) => {
		const savedName = String(name ?? "").trim();
		if (!savedName) throw new Error("workflow() requires a saved workflow name.");
		const saved = readSavedRecord(savedName);
		if (!saved) throw new Error(`Saved workflow not found: ${savedName}`);
		const options = isRecord(opts) ? opts : {};
		const parentAllowed = Array.from(allowed).sort();
		const requested = Array.isArray(options.allowedTools)
			? options.allowedTools.map(String)
			: saved.allowedTools ?? parentAllowed;
		const requestedTools = unique(requested);
		const deniedTools = requestedTools.filter((toolName) => !allowed.has(toolName));
		if (deniedTools.length) {
			throw new Error(`workflow(${savedName}) requested tools outside the parent allowedTools: ${deniedTools.join(", ")}`);
		}
		const nestedParams = normalizeCodeParams({
			saved: savedName,
			args: workflowArgs,
			allowedTools: requestedTools,
			timeoutMs: typeof options.timeoutMs === "number" ? options.timeoutMs : undefined,
			schema: isRecord(options.schema) ? options.schema : undefined,
			name: typeof options.name === "string" ? options.name : `workflow:${savedName}`,
			resumeFrom: typeof options.resumeFrom === "string" ? options.resumeFrom : undefined,
		});
		const validation = validateToolCodeSource(nestedParams.code);
		if (!validation.ok) throw new Error(`Saved workflow ${savedName} failed validation: ${validation.errors.join("; ")}`);
		logs.push(`[workflow] ${savedName}`);
		const { record, details } = await runRecordedToolCode(pi, ctx, nestedParams, onUpdate, false, runSignal.signal);
		logs.push(`[workflow] ${savedName} -> ${record.id} (${details.trace.length} tool calls)`);
		return options.returnDetails ? details : details.result;
	};

	const verify = async (
		item: unknown,
		opts: { reviewers?: number; threshold?: number; lens?: string | string[]; agent?: string; model?: string; thinking?: string } = {},
	) => {
		const reviewers = Math.max(1, Math.floor(opts.reviewers ?? 2));
		const threshold = opts.threshold ?? 0.5;
		const lenses = opts.lens ? (Array.isArray(opts.lens) ? opts.lens : [opts.lens]) : [];
		const claim = typeof item === "string" ? item : JSON.stringify(item);
		const schema = {
			type: "object",
			properties: { real: { type: "boolean" }, reason: { type: "string" } },
			required: ["real"],
		};
		const votes = (
			await parallel(
				Array.from({ length: reviewers }, (_value, index) => () =>
					agent(
						`Adversarially review whether this is real/correct. Try to refute it; default to real=false if unsure.${
							lenses.length ? ` Focus lens: ${lenses[index % lenses.length]}.` : ""
						}\n\n${claim}`,
						{ agent: opts.agent ?? "reviewer", model: opts.model, thinking: opts.thinking, label: `verify ${index + 1}`, schema },
					),
				),
			)
		).filter(Boolean) as Array<{ real?: boolean; reason?: string }>;
		const realCount = votes.filter((vote) => vote.real).length;
		return { real: votes.length > 0 && realCount / votes.length >= threshold, realCount, total: votes.length, votes };
	};

	const judgePanel = async (
		attempts: unknown[],
		opts: { judges?: number; rubric?: string; agent?: string; model?: string; thinking?: string } = {},
	) => {
		const judges = Math.max(1, Math.floor(opts.judges ?? 3));
		const rubric = opts.rubric ?? "overall quality and correctness";
		const schema = {
			type: "object",
			properties: { score: { type: "number" }, reason: { type: "string" } },
			required: ["score"],
		};
		const scored = (
			await parallel(
				(Array.isArray(attempts) ? attempts : []).map((attempt, index) => async () => {
					const text = typeof attempt === "string" ? attempt : JSON.stringify(attempt);
					const judgments = (
						await parallel(
							Array.from({ length: judges }, (_value, judgeIndex) => () =>
								agent(`Score this candidate from 0 to 1 on: ${rubric}.\n\nCandidate:\n${text}`, {
									agent: opts.agent ?? "reviewer",
									model: opts.model,
									thinking: opts.thinking,
									label: `judge ${index + 1}.${judgeIndex + 1}`,
									schema,
								}),
							),
						)
					).filter(Boolean) as Array<{ score?: number; reason?: string }>;
					const score = judgments.length
						? judgments.reduce((sum, judgment) => sum + (Number(judgment.score) || 0), 0) / judgments.length
						: 0;
					return { index, attempt, score, judgments };
				}),
			)
		).filter(Boolean) as Array<{ index: number; attempt: unknown; score: number; judgments: unknown[] }>;
		return scored.reduce((best, next) => (!best || next.score > best.score ? next : best), scored[0]);
	};

	const loopUntilDry = async (opts: {
		round: (roundIndex: number) => unknown[] | Promise<unknown[]>;
		key?: (item: unknown) => string;
		consecutiveEmpty?: number;
		maxRounds?: number;
	}) => {
		if (!opts || typeof opts.round !== "function") throw new Error("loopUntilDry requires { round }");
		const key = opts.key ?? ((item: unknown) => JSON.stringify(item));
		const consecutiveEmpty = Math.max(1, opts.consecutiveEmpty ?? 2);
		const maxRounds = Math.max(1, opts.maxRounds ?? 50);
		const seen = new Set<string>();
		const all: unknown[] = [];
		let dry = 0;
		for (let roundIndex = 0; roundIndex < maxRounds && dry < consecutiveEmpty; roundIndex++) {
			const items = (await opts.round(roundIndex)) ?? [];
			const fresh = (Array.isArray(items) ? items : []).filter((item) => {
				const itemKey = key(item);
				if (seen.has(itemKey)) return false;
				seen.add(itemKey);
				return true;
			});
			if (!fresh.length) {
				dry++;
				continue;
			}
			dry = 0;
			all.push(...fresh);
		}
		return all;
	};

	const completenessCheck = (taskArgs: unknown, results: unknown, opts: AgentHelperOptions = {}) =>
		agent(
			`Given the task and results gathered so far, list what is still missing. Be specific and concise.\n\nTask:\n${JSON.stringify(
				taskArgs,
			)}\n\nResults:\n${JSON.stringify(results).slice(0, 4000)}`,
			{
				...opts,
				agent: opts.agent ?? "reviewer",
				label: opts.label ?? "completeness critic",
				schema: opts.schema ?? {
					type: "object",
					properties: { complete: { type: "boolean" }, missing: { type: "array", items: { type: "string" } } },
					required: ["complete"],
				},
			},
		);

	const sandbox = {
		console: {
			log: (...values: unknown[]) => logs.push(values.map((value) => formatValue(value, 2_000)).join(" ")),
			warn: (...values: unknown[]) => logs.push(values.map((value) => formatValue(value, 2_000)).join(" ")),
			error: (...values: unknown[]) => logs.push(values.map((value) => formatValue(value, 2_000)).join(" ")),
		},
		tool: runTool,
		tools,
		listTools: () => listAvailableTools(captured, allowed),
		args: params.args,
		phase,
		parallel,
		pipeline,
		agent,
		workflow,
		checkpoint,
		verify,
		judgePanel,
		loopUntilDry,
		completenessCheck,
		fetch: undefined,
		process: undefined,
		require: undefined,
		import: undefined,
		Buffer: undefined,
		setInterval: undefined,
		setTimeout: undefined,
		clearInterval: undefined,
		clearTimeout: undefined,
	};

	try {
		await emitCaptured(captured, { type: "agent_start" }, ctx);
		const context = vm.createContext(sandbox, {
			name: "pi-tool-code-mode",
			codeGeneration: { strings: false, wasm: false },
		});
		const script = new vm.Script(`(async () => {\n"use strict";\n${params.code}\n})()`, {
			filename: "tool-code-mode.generated.js",
		});
		const execution = Promise.resolve(script.runInContext(context, { timeout: Math.min(timeoutMs, 1_000) }));
		let cleanupAbortListener: (() => void) | undefined;
		const timeout = new Promise<never>((_resolve, reject) => {
			const onAbort = () => reject(runSignal.signal.reason ?? new Error(`tool_code timed out after ${timeoutMs}ms`));
			runSignal.signal.addEventListener("abort", onAbort, { once: true });
			cleanupAbortListener = () => runSignal.signal.removeEventListener("abort", onAbort);
		});
		const result = await Promise.race([execution, timeout]);
		finishPhase();
		cleanupAbortListener?.();
		const schemaValidation = params.schema ? validateSchema(result, params.schema) : undefined;
		if (schemaValidation && !schemaValidation.ok) {
			throw new Error(`tool_code result did not match schema: ${schemaValidation.errors.join("; ")}`);
		}
		const usage = collectUsage(trace.map((entry) => entry.details));
		return {
			runId: runState?.runId,
			name: params.name,
			result,
			logs: trimConsole(logs),
			trace,
			phases,
			phaseDetails,
			usage: usageHasValues(usage) ? usage : undefined,
			availableTools: Array.from(allowed).sort(),
			loadErrors: captured.loadErrors,
			sourceValidation: validateToolCodeSource(params.code ?? ""),
			schemaValidation,
		};
	} finally {
		finishPhase();
		runSignal.cleanup();
	}
}

function resultText(details: CodeRunDetails): string {
	const parts: string[] = [];
	if (details.runId) parts.push(`Run ID: ${details.runId}`);
	if (details.phases.length) parts.push(`Phases: ${details.phases.join(", ")}`);
	const timedPhases = details.phaseDetails.filter((entry) => entry.elapsedMs !== undefined || entry.budgetMs !== undefined);
	if (timedPhases.length) {
		parts.push(`Phase timings:\n${timedPhases.map((entry) => {
			const elapsed = entry.elapsedMs !== undefined ? `${entry.elapsedMs}ms` : "running";
			const budget = entry.budgetMs !== undefined ? ` / budget ${entry.budgetMs}ms` : "";
			const over = entry.overBudget ? " over budget" : "";
			return `- ${entry.title}: ${elapsed}${budget}${over}`;
		}).join("\n")}`);
	}
	const usage = usageText(details.usage);
	if (usage) parts.push(`Usage: ${usage}`);
	const replayed = details.trace.filter((entry) => entry.replayed).length;
	if (replayed) parts.push(`Replayed ${replayed} cached tool call${replayed === 1 ? "" : "s"}.`);
	const renderedResult = formatValue(details.result);
	if (renderedResult) parts.push(renderedResult);
	if (details.logs.length) parts.push(`Console:\n${details.logs.join("\n")}`);
	if (!parts.length) {
		const callWord = details.trace.length === 1 ? "call" : "calls";
		parts.push(`tool_code completed with ${details.trace.length} tool ${callWord}.`);
	}
	return parts.join("\n\n");
}

function completionEntry(record: ToolCodeRunRecord): ToolCodeCompletionEntry {
	const resultPreview = record.status === "completed" && record.details?.result !== undefined
		? formatValue(record.details.result, 1_200)
		: undefined;
	const overBudgetPhases = record.details?.phaseDetails?.filter((entry) => entry.overBudget).map((entry) => entry.title);
	return {
		id: record.id,
		name: record.name,
		status: record.status,
		startedAt: record.startedAt,
		completedAt: record.completedAt,
		background: record.background,
		toolCalls: record.details?.trace?.length ?? 0,
		phases: record.details?.phases ?? [],
		overBudgetPhases: overBudgetPhases?.length ? overBudgetPhases : undefined,
		usage: record.details?.usage,
		resultPreview,
		error: record.error,
	};
}

function completionMessage(entry: ToolCodeCompletionEntry): string {
	const label = entry.name ? `${entry.name} (${entry.id})` : entry.id;
	const parts = [
		`tool_code ${entry.status}: ${label}`,
		`tool calls: ${entry.toolCalls}`,
	];
	if (entry.phases.length) parts.push(`phases: ${entry.phases.join(", ")}`);
	if (entry.overBudgetPhases?.length) parts.push(`over budget: ${entry.overBudgetPhases.join(", ")}`);
	const usage = usageText(entry.usage);
	if (usage) parts.push(`usage: ${usage}`);
	if (entry.error) parts.push(`error: ${entry.error}`);
	else if (entry.resultPreview) parts.push(`result: ${entry.resultPreview}`);
	parts.push(`inspect: /tool-code get ${entry.id}`);
	return parts.join("\n");
}

function publishBackgroundCompletion(pi: ExtensionAPI, ctx: ExtensionContext, runId: string) {
	const record = readRunRecord(runId);
	if (!record) return;
	const entry = completionEntry(record);
	try {
		pi.appendEntry<ToolCodeCompletionEntry>(COMPLETION_ENTRY_TYPE, entry);
	} catch {
		// Best-effort: completion remains persisted under ~/.pi/tool-code/runs.
	}
	try {
		pi.events.emit("bus:record", {
			channel: "tool_code.background.complete",
			runId,
			name: record.name,
			status: record.status,
			toolCalls: entry.toolCalls,
		});
	} catch {
		// Best-effort: completion remains persisted under ~/.pi/tool-code/runs.
	}
	const notifyCtx = lastCtx ?? ctx;
	if (notifyCtx?.hasUI) {
		const level = record.status === "completed" ? "success" : record.status === "canceled" ? "info" : "warning";
		try {
			notifyCtx.ui.notify(completionMessage(entry), level);
		} catch {
			// Best-effort: completion remains persisted under ~/.pi/tool-code/runs.
		}
	}
}

function buildDescription(): string {
	return [
		"Run a constrained JavaScript program that orchestrates Pi tools by name.",
		"",
		"Globals:",
		"- `await tool(name, args)` calls any available Pi tool.",
		"- `await tools.read({ path: \"...\" })` is shorthand for tool names that are valid property names.",
		"- `listTools()` returns tool metadata visible to this run.",
		"- `/tool-code types [filter]` prints TypeScript-style argument declarations for active tools.",
		"- `args` contains optional caller-provided JSON arguments.",
		"- `phase(title, { budgetMs })`, `parallel(thunks)`, `pipeline(items, ...stages)`, `agent(prompt, opts)`, `workflow(name, args, opts)`, and `checkpoint(prompt, opts)` provide workflow helpers.",
		"- `agent(prompt, { goal, allowedTools, permissions })` passes child objectives and child run boundaries through to the subagent primitive.",
		"- `verify`, `judgePanel`, `loopUntilDry`, and `completenessCheck` provide common review/research patterns.",
		"",
		"The script has no Node imports, filesystem, process, fetch, Buffer, or timers. Side effects happen only through Pi tools.",
		"Use this for loops, branching, aggregation, multi-tool workflows, and subagent orchestration.",
	].join("\n");
}

function startRecordedToolCode(
	pi: ExtensionAPI,
	ctx: ExtensionContext,
	params: ToolCodeParams & { code: string },
	onUpdate: AgentToolUpdateCallback | undefined,
	detachSignal = false,
	controlSignal?: AbortSignal,
): { record: ToolCodeRunRecord; promise: Promise<CodeRunDetails>; abort: AbortController } {
	const record = createRunRecord(params);
	const runState = createRunState(record, params.resumeFrom);
	const abort = new AbortController();
	const promise = (async () => {
		try {
			const details = await runToolCode(pi, ctx, params, onUpdate, runState, detachSignal, controlSignal ?? (detachSignal ? abort.signal : undefined));
			record.status = "completed";
			record.completedAt = nowIso();
			record.details = details;
			writeRunRecord(record);
			return details;
		} catch (error) {
			record.status = abort.signal.aborted ? "canceled" : "failed";
			record.completedAt = nowIso();
			record.error = errorMessage(error);
			writeRunRecord(record);
			throw error;
		}
	})();
	return { record, promise, abort };
}

async function runRecordedToolCode(
	pi: ExtensionAPI,
	ctx: ExtensionContext,
	params: ToolCodeParams & { code: string },
	onUpdate: AgentToolUpdateCallback | undefined,
	detachSignal = false,
	controlSignal?: AbortSignal,
): Promise<{ record: ToolCodeRunRecord; details: CodeRunDetails }> {
	const { record, promise } = startRecordedToolCode(pi, ctx, params, onUpdate, detachSignal, controlSignal);
	return { record, details: await promise };
}

function saveSnippet(params: ToolCodeParams & { code: string }): SavedToolCode | undefined {
	if (!params.saveAs) return undefined;
	const existing = readSavedRecord(params.saveAs);
	const at = nowIso();
	const record: SavedToolCode = {
		name: params.saveAs,
		code: params.code,
		allowedTools: params.allowedTools,
		schema: params.schema,
		slashCommands: params.slashCommands === undefined
			? existing?.slashCommands
			: normalizeWorkflowCommandNames(params.slashCommands),
		createdAt: existing?.createdAt ?? at,
		updatedAt: at,
	};
	writeSavedRecord(record);
	return record;
}

async function executeToolCode(
	pi: ExtensionAPI,
	ctx: ExtensionContext,
	params: ToolCodeParams,
	onUpdate: AgentToolUpdateCallback | undefined,
) {
	if (process.env[DISABLE_ENV] === "1") {
		return {
			content: [{ type: "text" as const, text: `tool_code is disabled by ${DISABLE_ENV}=1.` }],
			isError: true,
		};
	}
	let normalized: ToolCodeParams & { code: string };
	try {
		normalized = normalizeCodeParams(params);
		if (normalized.slashCommands !== undefined) normalized.slashCommands = normalizeWorkflowCommandNames(normalized.slashCommands);
	} catch (error) {
		return {
			content: [{ type: "text" as const, text: errorMessage(error) }],
			isError: true,
			details: { error: errorMessage(error) },
		};
	}
	const sourceValidation = validateToolCodeSource(normalized.code);
	if (normalized.validateOnly || !sourceValidation.ok) {
		return {
			content: [{ type: "text" as const, text: validationText(sourceValidation) }],
			isError: !sourceValidation.ok,
			details: { validation: sourceValidation },
		};
	}
	try {
		const saved = saveSnippet(normalized);
		if (saved) registerSavedWorkflowCommands(pi, saved);
	} catch (error) {
		return {
			content: [{ type: "text" as const, text: errorMessage(error) }],
			isError: true,
			details: { error: errorMessage(error) },
		};
	}
	if (normalized.background) {
		try {
			const { record, promise, abort } = startRecordedToolCode(pi, ctx, normalized, undefined, true);
			const runId = record.id;
			promise.catch(() => undefined);
			const immediate = await Promise.race([
				promise.then((details) => ({ done: true as const, details })),
				new Promise<{ done: false }>((resolve) => globalThis.setTimeout(() => resolve({ done: false }), 0)),
			]);
			if (immediate.done) {
				return {
					content: [{ type: "text" as const, text: resultText(immediate.details) }],
					details: immediate.details,
				};
			}
			backgroundRuns.set(runId, { promise, abort, paused: false, resumeWaiters: [] });
			promise.then(
				() => {
					backgroundRuns.delete(runId);
					publishBackgroundCompletion(pi, ctx, runId);
				},
				() => {
					backgroundRuns.delete(runId);
					publishBackgroundCompletion(pi, ctx, runId);
				},
			);
			return {
				content: [
					{
						type: "text" as const,
						text: `tool_code background run started.\nRun ID: ${runId}\nUse tool_code_results(action="get", id="${runId}") to inspect it.`,
					},
				],
				details: { runId, background: true },
			};
		} catch (error) {
			return {
				content: [{ type: "text" as const, text: errorMessage(error) }],
				isError: true,
				details: { error: errorMessage(error) },
			};
		}
	}
	try {
		const { details } = await runRecordedToolCode(pi, ctx, normalized, onUpdate);
		return {
			content: [{ type: "text" as const, text: resultText(details) }],
			details,
		};
	} catch (error) {
		return {
			content: [{ type: "text" as const, text: errorMessage(error) }],
			isError: true,
			details: { error: errorMessage(error) },
		};
	}
}

async function showStatus(pi: ExtensionAPI, ctx: ExtensionCommandContext) {
	const captured = await ensureRegistry(pi, ctx);
	const tools = Array.from(captured.tools.keys()).sort();
	const runCount = listRecords<ToolCodeRunRecord>(RUNS_DIR, 1000).length;
	const savedCount = listRecords<SavedToolCode>(SAVED_DIR, 1000).length;
	const pausedCount = Array.from(backgroundRuns.values()).filter((run) => run.paused).length;
	const message = [
		`Tool Code Mode is ${process.env[DISABLE_ENV] === "1" ? "disabled" : "enabled"}.`,
		`Captured tools: ${tools.length ? tools.join(", ") : "(none)"}`,
		`Runs: ${runCount}. Saved snippets: ${savedCount}. Background active: ${backgroundRuns.size}. Paused: ${pausedCount}.`,
		captured.loadErrors.length
			? `Load warnings:\n${captured.loadErrors.map((entry) => `- ${entry.entry}: ${entry.error}`).join("\n")}`
			: "Load warnings: none",
	].join("\n\n");
	if (ctx.hasUI) ctx.ui.notify(message, captured.loadErrors.length ? "warning" : "info");
	else console.log(message);
}

function showCommandResult(result: { content: AgentToolResult["content"]; isError?: boolean }, ctx: ExtensionCommandContext) {
	const text = contentText({ content: result.content } as AgentToolResult) || "(no output)";
	if (ctx.hasUI) {
		if (result.isError) ctx.ui.notify(text, "warning");
		else ctx.ui.setEditorText(text);
	} else {
		console.log(text);
	}
}

function parsePositiveInt(value: string | undefined, fallback: number): number {
	const parsed = Number(value);
	return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

function splitWorkflowCommandArgs(args: string): { head: string; argsValue?: unknown } {
	const raw = args.trim();
	const match = raw.match(/(?:^|\s)--args(?:=|\s)/);
	if (!match || match.index === undefined) return { head: raw };
	const argsText = raw.slice(match.index + match[0].length).trim();
	if (!argsText) throw new Error("--args requires a JSON value.");
	try {
		return { head: raw.slice(0, match.index).trim(), argsValue: JSON.parse(argsText) };
	} catch (error) {
		throw new Error(`Invalid --args JSON: ${errorMessage(error)}`);
	}
}

function workflowHelp(): string {
	return [
		"/workflow list [limit]",
		"/workflow get <name>",
		"/workflow run <name> [--background|--foreground] [--args JSON]",
		"/workflow start <name> [--args JSON]",
		"/workflow delete <name>",
		"",
		"Shorthand: /workflow <name> [--background] [--args JSON]",
		"Saved aliases: /<alias> [--background|--foreground] [--args JSON]",
	].join("\n");
}

function registerSavedWorkflowCommand(pi: ExtensionAPI, command: string) {
	const normalized = normalizeWorkflowCommandName(command);
	let registered = registeredWorkflowCommands.get(pi);
	if (!registered) {
		registered = new Set<string>();
		registeredWorkflowCommands.set(pi, registered);
	}
	if (registered.has(normalized)) return;
	registered.add(normalized);
	pi.registerCommand(normalized, {
		description: `Run saved Tool Code workflow /${normalized}`,
		handler: async (args: string, ctx: ExtensionCommandContext) => showWorkflowAliasCommand(pi, normalized, args, ctx),
	});
}

function registerSavedWorkflowCommands(pi: ExtensionAPI, record: SavedToolCode) {
	for (const command of record.slashCommands ?? []) {
		try {
			registerSavedWorkflowCommand(pi, command);
		} catch (error) {
			console.warn(`Skipping saved workflow alias for ${record.name}: ${errorMessage(error)}`);
		}
	}
}

function registerAllSavedWorkflowCommands(pi: ExtensionAPI) {
	for (const record of listSavedRecords()) registerSavedWorkflowCommands(pi, record);
}

async function showToolCodeCommand(pi: ExtensionAPI, args: string, ctx: ExtensionCommandContext) {
	const tokens = args.trim().split(/\s+/).filter(Boolean);
	const command = tokens[0] ?? "status";
	if (command === "status") {
		await showStatus(pi, ctx);
		return;
	}
	if (command === "help" || command === "-h" || command === "--help") {
		const help = [
			"/tool-code status",
			"/tool-code runs [limit]",
			"/tool-code get <runId>",
			"/tool-code saved [limit]",
			"/tool-code types [filter]",
			"/tool-code cancel <runId>",
			"/tool-code pause <runId>",
			"/tool-code resume <runId>",
			"/tool-code restart <runId> [--fresh] [--foreground]",
			"/tool-code delete-run <runId>",
			"/tool-code delete-saved <name>",
			"",
			"Saved workflow shortcut: /workflow <name> [--background] [--args JSON]",
		].join("\n");
		showCommandResult({ content: [{ type: "text", text: help }] }, ctx);
		return;
	}
	if (command === "runs" || command === "list") {
		const records = listRecords<ToolCodeRunRecord>(RUNS_DIR, parsePositiveInt(tokens[1], 20));
		showCommandResult({ content: [{ type: "text", text: formatRunList(records) }] }, ctx);
		return;
	}
	if (command === "get") {
		const id = tokens[1];
		const record = id ? readRunRecord(id) : undefined;
		showCommandResult(record
			? { content: [{ type: "text", text: formatRunDetail(record) }] }
			: { content: [{ type: "text", text: id ? `tool_code run not found: ${id}` : "Missing run id." }], isError: true }, ctx);
		return;
	}
	if (command === "saved") {
		const records = listRecords<SavedToolCode>(SAVED_DIR, parsePositiveInt(tokens[1], 50));
		showCommandResult({ content: [{ type: "text", text: formatSavedList(records) }] }, ctx);
		return;
	}
	if (command === "types") {
		const captured = await ensureRegistry(pi, ctx);
		const allowed = allowedToolSet({}, captured, pi.getActiveTools());
		showCommandResult({ content: [{ type: "text", text: formatToolTypeDeclarations(captured, allowed, tokens.slice(1).join(" ")) }] }, ctx);
		return;
	}
	if (command === "cancel") {
		showCommandResult(await executeToolCodeResults(pi, ctx, { action: "cancel", id: tokens[1] }), ctx);
		return;
	}
	if (command === "pause") {
		showCommandResult(await executeToolCodeResults(pi, ctx, { action: "pause", id: tokens[1] }), ctx);
		return;
	}
	if (command === "resume") {
		showCommandResult(await executeToolCodeResults(pi, ctx, { action: "resume", id: tokens[1] }), ctx);
		return;
	}
	if (command === "restart") {
		showCommandResult(await executeToolCodeResults(pi, ctx, {
			action: "restart",
			id: tokens[1],
			background: !tokens.includes("--foreground"),
			resume: !tokens.includes("--fresh"),
		}), ctx);
		return;
	}
	if (command === "delete-run") {
		showCommandResult(await executeToolCodeResults(pi, ctx, { action: "delete", id: tokens[1] }), ctx);
		return;
	}
	if (command === "delete-saved") {
		showCommandResult(await executeToolCodeResults(pi, ctx, { action: "delete", name: tokens[1] }), ctx);
		return;
	}
	showCommandResult({
		content: [{ type: "text", text: `Unknown /tool-code command: ${command}\nRun /tool-code help.` }],
		isError: true,
	}, ctx);
}

async function showWorkflowCommand(pi: ExtensionAPI, args: string, ctx: ExtensionCommandContext) {
	let parsed: { head: string; argsValue?: unknown };
	try {
		parsed = splitWorkflowCommandArgs(args);
	} catch (error) {
		showCommandResult({ content: [{ type: "text", text: errorMessage(error) }], isError: true }, ctx);
		return;
	}
	const tokens = parsed.head.split(/\s+/).filter(Boolean);
	const command = tokens[0] ?? "list";
	if (command === "help" || command === "-h" || command === "--help") {
		showCommandResult({ content: [{ type: "text", text: workflowHelp() }] }, ctx);
		return;
	}
	if (command === "list" || command === "saved") {
		showCommandResult(await executeToolCodeResults(pi, ctx, { action: "saved", limit: parsePositiveInt(tokens[1], 50) }), ctx);
		return;
	}
	if (command === "get") {
		const name = tokens[1];
		if (!name) {
			showCommandResult({ content: [{ type: "text", text: "Missing saved workflow name." }], isError: true }, ctx);
			return;
		}
		const saved = readSavedRecord(name);
		showCommandResult(saved
			? { content: [{ type: "text", text: JSON.stringify(saved, null, 2) }] }
			: { content: [{ type: "text", text: `Saved workflow not found: ${name}` }], isError: true }, ctx);
		return;
	}
	if (command === "delete" || command === "delete-saved") {
		showCommandResult(await executeToolCodeResults(pi, ctx, { action: "delete", name: tokens[1] }), ctx);
		return;
	}

	const explicitRun = command === "run" || command === "start";
	const name = explicitRun ? tokens[1] : command;
	if (!name) {
		showCommandResult({ content: [{ type: "text", text: workflowHelp() }], isError: true }, ctx);
		return;
	}
	const background = command === "start" || tokens.includes("--background")
		? true
		: tokens.includes("--foreground")
			? false
			: undefined;
	showCommandResult(await executeToolCode(pi, ctx, {
		saved: name,
		args: parsed.argsValue,
		background,
	}, undefined), ctx);
}

async function showWorkflowAliasCommand(pi: ExtensionAPI, command: string, args: string, ctx: ExtensionCommandContext) {
	let parsed: { head: string; argsValue?: unknown };
	try {
		parsed = splitWorkflowCommandArgs(args);
	} catch (error) {
		showCommandResult({ content: [{ type: "text", text: errorMessage(error) }], isError: true }, ctx);
		return;
	}
	const tokens = parsed.head.split(/\s+/).filter(Boolean);
	if (tokens.includes("help") || tokens.includes("-h") || tokens.includes("--help")) {
		showCommandResult({
			content: [{ type: "text", text: `/${command} [--background|--foreground] [--args JSON]` }],
		}, ctx);
		return;
	}
	const saved = savedRecordForSlashCommand(command);
	if (!saved) {
		showCommandResult({ content: [{ type: "text", text: `No saved workflow currently declares /${command}.` }], isError: true }, ctx);
		return;
	}
	if ("error" in saved) {
		showCommandResult({ content: [{ type: "text", text: saved.error }], isError: true }, ctx);
		return;
	}
	const background = tokens.includes("--background")
		? true
		: tokens.includes("--foreground")
			? false
			: undefined;
	showCommandResult(await executeToolCode(pi, ctx, {
		saved: saved.name,
		args: parsed.argsValue,
		background,
	}, undefined), ctx);
}

function compactTimestamp(value: string | undefined): string {
	if (!value) return "";
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) return value;
	return date.toISOString().replace("T", " ").replace(/\.\d{3}Z$/, "Z");
}

function durationText(value: number | undefined): string {
	if (value === undefined) return "running";
	if (value < 1_000) return `${value}ms`;
	const seconds = value / 1_000;
	if (seconds < 60) return `${seconds.toFixed(1)}s`;
	const minutes = Math.floor(seconds / 60);
	const rest = Math.round(seconds % 60);
	return `${minutes}m ${rest}s`;
}

function runCommandHints(record: ToolCodeRunRecord): string {
	const base = [`/tool-code get ${record.id}`];
	if (record.status === "running") base.push(`/tool-code pause ${record.id}`, `/tool-code cancel ${record.id}`);
	else if (record.status === "paused") base.push(`/tool-code resume ${record.id}`, `/tool-code cancel ${record.id}`);
	else base.push(`/tool-code restart ${record.id}`, `/tool-code delete-run ${record.id}`);
	return base.join(" | ");
}

function phaseElapsedMs(entry: PhaseTraceEntry): number | undefined {
	if (entry.elapsedMs !== undefined) return entry.elapsedMs;
	const started = Date.parse(entry.startedAt);
	if (entry.endedAt) {
		const ended = Date.parse(entry.endedAt);
		return Number.isFinite(started) && Number.isFinite(ended) ? ended - started : undefined;
	}
	return Number.isFinite(started) ? Date.now() - started : undefined;
}

function phaseSummary(record: ToolCodeRunRecord): string {
	const details = record.details;
	const phaseDetails = details?.phaseDetails ?? [];
	if (phaseDetails.length) {
		return phaseDetails.map((entry) => {
			const elapsed = phaseElapsedMs(entry);
			const budget = entry.budgetMs !== undefined ? ` / budget ${durationText(entry.budgetMs)}` : "";
			const over = entry.overBudget || (entry.budgetMs !== undefined && elapsed !== undefined && elapsed > entry.budgetMs) ? " over budget" : "";
			return `${entry.title} ${durationText(elapsed)}${budget}${over}`;
		}).join("; ");
	}
	return details?.phases?.join(", ") ?? "";
}

function formatRunSummary(record: ToolCodeRunRecord): string {
	const title = record.name ? `${record.id} - ${record.name}` : record.id;
	const pieces = [
		record.status,
		record.background ? "background" : "",
		`updated ${compactTimestamp(record.updatedAt)}`,
		`${record.details?.trace?.length ?? 0} tool calls`,
	];
	const phases = phaseSummary(record);
	const usage = usageText(record.details?.usage);
	const lines = [
		`${title}`,
		`  ${pieces.filter(Boolean).join(" | ")}`,
	];
	if (phases) lines.push(`  phases: ${phases}`);
	if (usage) lines.push(`  usage: ${usage}`);
	if (record.error) lines.push(`  error: ${record.error}`);
	lines.push(`  actions: ${runCommandHints(record)}`);
	return lines.join("\n");
}

function formatRunList(records: ToolCodeRunRecord[]): string {
	if (!records.length) return "No tool_code runs yet.";
	return [`Tool Code Runs (${records.length})`, "", ...records.map(formatRunSummary)].join("\n\n");
}

function formatSavedList(records: SavedToolCode[]): string {
	if (!records.length) return "No saved tool_code workflows yet.";
	const lines = records.map((record) => {
		const aliasText = record.slashCommands?.length ? `aliases: ${record.slashCommands.map((name) => `/${name}`).join(", ")}` : "aliases: none";
		const tools = record.allowedTools?.length ? `tools: ${record.allowedTools.join(", ")}` : "tools: active scope";
		const schema = record.schema ? "schema: yes" : "schema: no";
		return [
			record.name,
			`  ${aliasText} | ${tools} | ${schema}`,
			`  run: /workflow ${record.name} [--background] [--args JSON]`,
		].join("\n");
	});
	return [`Saved Tool Code Workflows (${records.length})`, "", ...lines].join("\n\n");
}

function formatTraceLine(entry: ToolTraceEntry, index: number): string {
	const status = entry.ok ? "ok" : "failed";
	const replayed = entry.replayed ? " replayed" : "";
	const time = entry.ms !== undefined ? ` ${durationText(entry.ms)}` : "";
	const lines = [`${index + 1}. ${entry.tool} ${status}${replayed}${time}`];
	const args = formatValue(entry.args, 220);
	if (args && args !== "{}") lines.push(`   args: ${args}`);
	if (entry.text) lines.push(`   result: ${entry.text.slice(0, 500)}`);
	if (entry.isError) lines.push("   error: true");
	return lines.join("\n");
}

function formatRunDetail(record: ToolCodeRunRecord): string {
	const details = record.details;
	const lines = [
		`tool_code run ${record.id}`,
		`status: ${record.status}`,
	];
	if (record.name) lines.push(`name: ${record.name}`);
	lines.push(`started: ${compactTimestamp(record.startedAt)}`);
	lines.push(`updated: ${compactTimestamp(record.updatedAt)}`);
	if (record.completedAt) lines.push(`completed: ${compactTimestamp(record.completedAt)}`);
	if (record.background) lines.push("background: yes");
	if (record.resumeFrom) lines.push(`resumeFrom: ${record.resumeFrom}`);
	if (record.allowedTools?.length) lines.push(`allowedTools: ${record.allowedTools.join(", ")}`);
	const phases = phaseSummary(record);
	if (phases) lines.push(`phases: ${phases}`);
	const usage = usageText(details?.usage);
	if (usage) lines.push(`usage: ${usage}`);
	if (record.error) lines.push(`error: ${record.error}`);
	if (details?.result !== undefined) lines.push(`result:\n${formatValue(details.result, 2_000)}`);
	if (details?.logs?.length) lines.push(`console:\n${details.logs.join("\n")}`);
	if (details?.trace?.length) {
		lines.push(`trace:\n${details.trace.map(formatTraceLine).join("\n")}`);
	} else {
		lines.push("trace: none yet");
	}
	lines.push(`actions: ${runCommandHints(record)}`);
	return lines.join("\n\n");
}

function summarizeRun(record: ToolCodeRunRecord) {
	const overBudgetPhases = record.details?.phaseDetails?.filter((entry) => entry.overBudget).map((entry) => entry.title) ?? [];
	return {
		id: record.id,
		name: record.name,
		status: record.status,
		background: record.background,
		resumeFrom: record.resumeFrom,
		startedAt: record.startedAt,
		updatedAt: record.updatedAt,
		completedAt: record.completedAt,
		toolCalls: record.details?.trace?.length ?? 0,
		phases: record.details?.phases,
		overBudgetPhases: overBudgetPhases.length ? overBudgetPhases : undefined,
		usage: record.details?.usage,
		error: record.error,
	};
}

function summarizeSaved(record: SavedToolCode) {
	return {
		name: record.name,
		allowedTools: record.allowedTools,
		slashCommands: record.slashCommands,
		hasSchema: Boolean(record.schema),
		createdAt: record.createdAt,
		updatedAt: record.updatedAt,
	};
}

async function restartToolCodeRun(
	pi: ExtensionAPI,
	ctx: ExtensionContext,
	params: ToolCodeResultsParams,
	onUpdate: AgentToolUpdateCallback | undefined,
) {
	const id = params.id;
	if (!id) return { content: [{ type: "text" as const, text: "Missing run id." }], isError: true, details: {} };
	if (backgroundRuns.has(id)) {
		return {
			content: [{ type: "text" as const, text: `Run ${id} is active. Cancel it before restarting it.` }],
			isError: true,
			details: { id, active: true },
		};
	}
	const run = readRunRecord(id);
	if (!run) return { content: [{ type: "text" as const, text: `tool_code run not found: ${id}` }], isError: true, details: {} };
	return executeToolCode(pi, ctx, {
		code: run.code,
		args: run.args,
		name: run.name,
		timeoutMs: run.timeoutMs,
		allowedTools: run.allowedTools,
		background: params.background ?? run.background,
		resumeFrom: params.resume === false ? undefined : id,
		schema: run.schema,
	}, onUpdate);
}

async function executeToolCodeResults(
	pi: ExtensionAPI,
	ctx: ExtensionContext,
	params: ToolCodeResultsParams,
	onUpdate?: AgentToolUpdateCallback,
) {
	const action = params.action ?? "list";
	if (action === "saved") {
		const saved = listRecords<SavedToolCode>(SAVED_DIR, params.limit ?? 50).map(summarizeSaved);
		return { content: [{ type: "text" as const, text: JSON.stringify(saved, null, 2) }], details: { saved } };
	}
	if (action === "get") {
		const id = params.id;
		if (!id) return { content: [{ type: "text" as const, text: "Missing run id." }], isError: true, details: {} };
		const run = readRunRecord(id);
		if (!run) return { content: [{ type: "text" as const, text: `tool_code run not found: ${id}` }], isError: true, details: {} };
		return { content: [{ type: "text" as const, text: JSON.stringify(run, null, 2) }], details: { run } };
	}
	if (action === "delete") {
		if (params.id) {
			if (backgroundRuns.has(params.id)) {
				return {
					content: [{ type: "text" as const, text: `Run ${params.id} is active. Cancel it before deleting it.` }],
					isError: true,
					details: { id: params.id, active: true },
				};
			}
			rmSync(runRecordPath(params.id), { force: true });
			return { content: [{ type: "text" as const, text: `Deleted run ${params.id}` }], details: { deleted: params.id } };
		}
		if (params.name) {
			rmSync(savedRecordPath(params.name), { force: true });
			return { content: [{ type: "text" as const, text: `Deleted saved snippet ${params.name}` }], details: { deleted: params.name } };
		}
		return { content: [{ type: "text" as const, text: "Missing id or name." }], isError: true, details: {} };
	}
	if (action === "cancel") {
		const id = params.id;
		if (!id) return { content: [{ type: "text" as const, text: "Missing run id." }], isError: true, details: {} };
		const active = backgroundRuns.get(id);
		if (!active) {
			const run = readRunRecord(id);
			const reason = run?.status === "running"
				? "Run is marked running on disk, but it is not active in this Pi process."
				: `Run is not active${run?.status ? `; current status is ${run.status}` : ""}.`;
			return { content: [{ type: "text" as const, text: reason }], isError: true, details: { id, status: run?.status } };
		}
		active.abort.abort(new Error(`tool_code run ${id} cancellation requested by user`));
		releasePausedRun(active);
		const run = readRunRecord(id);
		if (run) {
			run.status = "canceled";
			run.completedAt = nowIso();
			run.updatedAt = nowIso();
			run.error = `tool_code run ${id} cancellation requested by user`;
			writeRunRecord(run);
		}
		return { content: [{ type: "text" as const, text: `Requested cancellation for active tool_code run ${id}` }], details: { canceled: id } };
	}
	if (action === "pause") {
		const id = params.id;
		if (!id) return { content: [{ type: "text" as const, text: "Missing run id." }], isError: true, details: {} };
		const active = backgroundRuns.get(id);
		if (!active) {
			const run = readRunRecord(id);
			const reason = run?.status === "running" || run?.status === "paused"
				? "Run is marked active on disk, but it is not active in this Pi process."
				: `Run is not active${run?.status ? `; current status is ${run.status}` : ""}.`;
			return { content: [{ type: "text" as const, text: reason }], isError: true, details: { id, status: run?.status } };
		}
		active.paused = true;
		updateRunStatus(id, "paused");
		return {
			content: [{ type: "text" as const, text: `Paused tool_code run ${id}. It will stop before the next tool call until resumed.` }],
			details: { paused: id },
		};
	}
	if (action === "resume") {
		const id = params.id;
		if (!id) return { content: [{ type: "text" as const, text: "Missing run id." }], isError: true, details: {} };
		const active = backgroundRuns.get(id);
		if (!active) {
			const run = readRunRecord(id);
			const reason = run?.status === "paused"
				? "Run is marked paused on disk, but it is not active in this Pi process."
				: `Run is not active${run?.status ? `; current status is ${run.status}` : ""}.`;
			return { content: [{ type: "text" as const, text: reason }], isError: true, details: { id, status: run?.status } };
		}
		releasePausedRun(active);
		updateRunStatus(id, "running");
		return {
			content: [{ type: "text" as const, text: `Resumed tool_code run ${id}` }],
			details: { resumed: id },
		};
	}
	if (action === "restart") {
		return restartToolCodeRun(pi, ctx, params, onUpdate);
	}
	const runs = listRecords<ToolCodeRunRecord>(RUNS_DIR, params.limit ?? 20).map(summarizeRun);
	return { content: [{ type: "text" as const, text: JSON.stringify(runs, null, 2) }], details: { runs } };
}

export default function toolCodeMode(pi: ExtensionAPI) {
	pi.on("session_start", async (_event, ctx) => {
		await shutdownRegistry(ctx);
		lastCtx = ctx;
	});

	pi.on("session_tree", async (event, ctx) => {
		lastCtx = ctx;
		if (registry) await emitCaptured(registry, event, ctx);
	});

	pi.on("session_shutdown", async (_event, ctx) => {
		await shutdownRegistry(ctx);
	});

	pi.registerCommand("tool-code", {
		description: "Show Tool Code Mode status and manage runs",
		handler: async (args: string, ctx: ExtensionCommandContext) => showToolCodeCommand(pi, args, ctx),
	});

	pi.registerCommand("mcp-code-mode", {
		description: "Alias for /tool-code",
		handler: async (args: string, ctx: ExtensionCommandContext) => showToolCodeCommand(pi, args, ctx),
	});

	pi.registerCommand("workflow", {
		description: "List and run saved Tool Code workflows",
		handler: async (args: string, ctx: ExtensionCommandContext) => showWorkflowCommand(pi, args, ctx),
	});

	pi.registerCommand("workflows", {
		description: "Alias for /workflow",
		handler: async (args: string, ctx: ExtensionCommandContext) => showWorkflowCommand(pi, args, ctx),
	});

	registerAllSavedWorkflowCommands(pi);

	pi.registerTool({
		name: TOOL_NAME,
		label: "Tool Code Mode",
		description: buildDescription(),
		promptSnippet: "Run constrained JavaScript that calls Pi tools by name",
		promptGuidelines: [
			"Use tool_code for multi-step tool orchestration, loops, branching, aggregation, and subagent workflows.",
			"Do not use tool_code for a single simple tool call.",
			"Use `agent(prompt, opts)`, `workflow(name, args, opts)`, `parallel`, `pipeline`, `verify`, `judgePanel`, `loopUntilDry`, and `completenessCheck` for workflow-style orchestration.",
			"Use `checkpoint(prompt, opts)` for human approval gates; it requires an ask-user tool in the active tool set.",
			"Use workflow(name, args, opts) only to compose saved workflows; it inherits and can only narrow the parent allowedTools scope.",
			"Use `phase(title, { budgetMs })` to make long workflows inspectable and fail after a phase exceeds its budget at a tool boundary.",
			"Use validateOnly=true to check syntax and blocked direct runtime access without running or saving the script.",
			"Use /tool-code types [filter] when drafting reusable code that needs concrete active-tool argument shapes.",
			"Use background=true for long workflows and inspect them with tool_code_results.",
			"Use saveAs to persist reusable snippets and saved to run them later.",
			"Use slashCommands with saveAs only when the user wants dedicated slash aliases for a saved workflow.",
			"Use resumeFrom with a prior run id to replay the unchanged prefix of tool calls.",
			"Generated code can only act through injected Pi tools; bash permissions and subagent isolation still apply.",
		],
		parameters: Type.Object({
			code: Type.Optional(Type.String({
				description:
					"JavaScript body to execute inside an async function. Return the final value. Example: `const out = await tools.read({ path: \"README.md\" }); return out.contentText;`",
			})),
			saved: Type.Optional(Type.String({ description: "Name of a saved tool_code snippet to run instead of passing code." })),
			args: Type.Optional(Type.Any({ description: "Optional JSON value exposed to the script as global `args`." })),
			name: Type.Optional(Type.String({ description: "Optional human-readable run name." })),
			timeoutMs: Type.Optional(Type.Number({ description: "Execution timeout in milliseconds, capped at 30 minutes." })),
			allowedTools: Type.Optional(
				Type.Array(Type.String(), {
					description: "Optional allow-list for this run. If omitted, the active captured tools except tool_code are available. Explicit lists are still constrained by active session tools.",
				}),
			),
			background: Type.Optional(Type.Boolean({ description: "Run in the background and return a run id immediately." })),
			saveAs: Type.Optional(Type.String({ description: "Persist this code as a reusable named snippet before running." })),
			resumeFrom: Type.Optional(Type.String({ description: "Prior tool_code run id to replay unchanged-prefix tool results from." })),
			schema: Type.Optional(Type.Any({ description: "Optional JSON Schema that the final returned value must satisfy." })),
			validateOnly: Type.Optional(Type.Boolean({ description: "Validate code and return diagnostics without saving or executing it." })),
			slashCommands: Type.Optional(Type.Array(Type.String({ description: "Optional slash command aliases to register for a saved snippet. Use with saveAs; values may include or omit the leading slash." }))),
		}),
		async execute(_toolCallId: string, params: ToolCodeParams, _signal, onUpdate, ctx) {
			return executeToolCode(pi, ctx, params, onUpdate);
		},
	});

	pi.registerTool({
		name: "tool_code_results",
		label: "Tool Code Results",
		description: "List, inspect, pause, resume, cancel, restart, and delete persisted tool_code runs or saved snippets.",
		parameters: Type.Object({
			action: Type.Optional(
				Type.Union([Type.Literal("list"), Type.Literal("get"), Type.Literal("saved"), Type.Literal("delete"), Type.Literal("cancel"), Type.Literal("restart"), Type.Literal("pause"), Type.Literal("resume")], {
					description: "Action to perform. Default: list.",
					default: "list",
				}),
			),
			id: Type.Optional(Type.String({ description: "Run id for get/delete/cancel/restart/pause/resume." })),
			name: Type.Optional(Type.String({ description: "Saved snippet name for delete." })),
			limit: Type.Optional(Type.Number({ minimum: 1, maximum: 100, default: 20 })),
			background: Type.Optional(Type.Boolean({ description: "For restart: run the restarted workflow in the background. Defaults to the original run's background setting." })),
			resume: Type.Optional(Type.Boolean({ description: "For restart: replay unchanged-prefix calls from this run. Defaults true; set false for a fresh rerun." })),
		}),
		async execute(_toolCallId: string, params: ToolCodeResultsParams, _signal, onUpdate, ctx) {
			return executeToolCodeResults(pi, ctx, params, onUpdate);
		},
	});
}
