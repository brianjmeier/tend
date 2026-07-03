/**
 * Subagent Tool - Delegate tasks to specialized agents
 *
 * Spawns a separate `pi` process for each subagent invocation.
 * Fork-mode subagents use Pi's session fork support so the child starts from
 * the parent conversation prefix and can benefit from provider prompt caching.
 *
 * Supports three modes:
 *   - Single: { agent: "name", task: "..." }
 *   - Parallel: { tasks: [{ agent: "name", task: "..." }, ...] }
 *   - Chain: { chain: [{ agent: "name", task: "... {previous} ..." }, ...] }
 *
 * Uses JSON mode to capture structured output from subagents.
 */

import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { AgentToolResult } from "@mariozechner/pi-agent-core";
import type { Message } from "@mariozechner/pi-ai";
import { StringEnum } from "@mariozechner/pi-ai";
import { type ExtensionAPI, type ExtensionContext, getMarkdownTheme, withFileMutationQueue } from "@mariozechner/pi-coding-agent";
import { Container, Markdown, Spacer, Text } from "@mariozechner/pi-tui";
import { Type } from "@sinclair/typebox";
import { type AgentConfig, type AgentScope, discoverAgents } from "./agents.js";
import { buildSubagentGoalPrompt } from "../goal-core.mjs";

const MAX_PARALLEL_TASKS = 8;
const MAX_CONCURRENCY = 4;
const COLLAPSED_ITEM_COUNT = 10;
const MAX_REUSABLE_OUTPUT_CHARS = 4000;
const HANDOFF_HEAD_CHARS = 1600;
const HANDOFF_TAIL_CHARS = 400;
const SUBAGENT_ARTIFACT_DIR = path.join(".pi", "artifacts", "subagents");
const GOAL_TOOL_NAMES = ["create_goal", "get_goal", "update_goal"];
const PERMISSION_PROFILE_ENV = "PI_PERMISSION_PROFILE_PATH";
type ThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh";
type WorkspaceMode = "shared" | "isolated" | "fork";
type PermissionProfileMode = "merge" | "replace";

interface ChildPermissions {
	mode?: PermissionProfileMode;
	allow?: string[];
	deny?: string[];
}

interface RunOptions {
	model?: string;
	thinking?: ThinkingLevel;
	workspaceMode?: WorkspaceMode;
	baseRef?: string;
	worktreeBaseDir?: string;
	parentSessionFile?: string;
	goal?: string;
	allowedTools?: string[];
	permissions?: ChildPermissions;
}

interface WorkspaceAllocation {
	mode: WorkspaceMode;
	cwd: string;
	sourceCwd: string;
	worktreePath?: string;
	branch?: string;
	baseRef?: string;
}

function formatTokens(count: number): string {
	if (count < 1000) return count.toString();
	if (count < 10000) return `${(count / 1000).toFixed(1)}k`;
	if (count < 1000000) return `${Math.round(count / 1000)}k`;
	return `${(count / 1000000).toFixed(1)}M`;
}

function formatUsageStats(
	usage: {
		input: number;
		output: number;
		cacheRead: number;
		cacheWrite: number;
		cost: number;
		contextTokens?: number;
		turns?: number;
	},
	model?: string,
): string {
	const parts: string[] = [];
	if (usage.turns) parts.push(`${usage.turns} turn${usage.turns > 1 ? "s" : ""}`);
	if (usage.input) parts.push(`↑${formatTokens(usage.input)}`);
	if (usage.output) parts.push(`↓${formatTokens(usage.output)}`);
	if (usage.cacheRead) parts.push(`R${formatTokens(usage.cacheRead)}`);
	if (usage.cacheWrite) parts.push(`W${formatTokens(usage.cacheWrite)}`);
	if (usage.cost) parts.push(`$${usage.cost.toFixed(4)}`);
	if (usage.contextTokens && usage.contextTokens > 0) {
		parts.push(`ctx:${formatTokens(usage.contextTokens)}`);
	}
	if (model) parts.push(model);
	return parts.join(" ");
}

function formatToolCall(
	toolName: string,
	args: Record<string, unknown>,
	themeFg: (color: any, text: string) => string,
): string {
	const shortenPath = (p: string) => {
		const home = os.homedir();
		return p.startsWith(home) ? `~${p.slice(home.length)}` : p;
	};

	switch (toolName) {
		case "bash": {
			const command = (args.command as string) || "...";
			const preview = command.length > 60 ? `${command.slice(0, 60)}...` : command;
			return themeFg("muted", "$ ") + themeFg("toolOutput", preview);
		}
		case "read": {
			const rawPath = (args.file_path || args.path || "...") as string;
			const filePath = shortenPath(rawPath);
			const offset = args.offset as number | undefined;
			const limit = args.limit as number | undefined;
			let text = themeFg("accent", filePath);
			if (offset !== undefined || limit !== undefined) {
				const startLine = offset ?? 1;
				const endLine = limit !== undefined ? startLine + limit - 1 : "";
				text += themeFg("warning", `:${startLine}${endLine ? `-${endLine}` : ""}`);
			}
			return themeFg("muted", "read ") + text;
		}
		case "write": {
			const rawPath = (args.file_path || args.path || "...") as string;
			const filePath = shortenPath(rawPath);
			const content = (args.content || "") as string;
			const lines = content.split("\n").length;
			let text = themeFg("muted", "write ") + themeFg("accent", filePath);
			if (lines > 1) text += themeFg("dim", ` (${lines} lines)`);
			return text;
		}
		case "edit": {
			const rawPath = (args.file_path || args.path || "...") as string;
			return themeFg("muted", "edit ") + themeFg("accent", shortenPath(rawPath));
		}
		case "ls": {
			const rawPath = (args.path || ".") as string;
			return themeFg("muted", "ls ") + themeFg("accent", shortenPath(rawPath));
		}
		case "find": {
			const pattern = (args.pattern || "*") as string;
			const rawPath = (args.path || ".") as string;
			return themeFg("muted", "find ") + themeFg("accent", pattern) + themeFg("dim", ` in ${shortenPath(rawPath)}`);
		}
		case "grep": {
			const pattern = (args.pattern || "") as string;
			const rawPath = (args.path || ".") as string;
			return (
				themeFg("muted", "grep ") +
				themeFg("accent", `/${pattern}/`) +
				themeFg("dim", ` in ${shortenPath(rawPath)}`)
			);
		}
		default: {
			const argsStr = JSON.stringify(args);
			const preview = argsStr.length > 50 ? `${argsStr.slice(0, 50)}...` : argsStr;
			return themeFg("accent", toolName) + themeFg("dim", ` ${preview}`);
		}
	}
}

interface UsageStats {
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
	cost: number;
	contextTokens: number;
	turns: number;
}

interface SubagentArtifact {
	name: string;
	path: string;
	relativePath: string;
	description?: string;
	source: "structured" | "handoff";
}

interface ClarificationRequest {
	question: string;
	reason?: string;
	options?: string[];
	requestedBy?: string;
	step?: number;
}

interface CompressedHandoff {
	summary: string;
	reason: string;
	fullOutputArtifactPath?: string;
}

interface SingleResult {
	agent: string;
	agentSource: "user" | "project" | "unknown";
	task: string;
	goal?: string;
	exitCode: number;
	messages: Message[];
	stderr: string;
	usage: UsageStats;
	model?: string;
	stopReason?: string;
	errorMessage?: string;
	step?: number;
	cwd?: string;
	workspaceMode?: WorkspaceMode;
	worktreePath?: string;
	branch?: string;
	baseRef?: string;
	conversationForkedFrom?: string;
	rawOutput?: string;
	reusableOutput?: string;
	artifacts?: SubagentArtifact[];
	clarification?: ClarificationRequest;
	handoff?: CompressedHandoff;
	resultId?: string;
	resultKey?: string;
	backgroundJobId?: string;
}

interface SubagentDetails {
	mode: "single" | "parallel" | "chain";
	agentScope: AgentScope;
	projectAgentsDir: string | null;
	results: SingleResult[];
	savedResultId?: string;
	savedResultKey?: string;
	backgroundJobId?: string;
}

type StoredSingleResult = Omit<SingleResult, "messages" | "resultId" | "resultKey" | "backgroundJobId">;

interface StoredSubagentRun {
	id: string;
	key?: string;
	createdAt: string;
	cwd: string;
	mode: "single" | "parallel" | "chain";
	agentScope: AgentScope;
	projectAgentsDir: string | null;
	results: StoredSingleResult[];
	backgroundJobId?: string;
}

interface BackgroundJobState {
	id: string;
	agent: string;
	task: string;
	goal?: string;
	cwd: string;
	startedAt: string;
	status: "running" | "completed" | "failed" | "aborted";
	resultId?: string;
	resultKey?: string;
	error?: string;
}

interface SubagentStructuredArtifact {
	name: string;
	content: string;
	path?: string;
	description?: string;
}

function getFinalOutput(messages: Message[]): string {
	for (let i = messages.length - 1; i >= 0; i--) {
		const msg = messages[i];
		if (msg.role === "assistant") {
			for (const part of msg.content) {
				if (part.type === "text") return part.text;
			}
		}
	}
	return "";
}

type DisplayItem = { type: "text"; text: string } | { type: "toolCall"; name: string; args: Record<string, any> };

function getDisplayItems(messages: Message[]): DisplayItem[] {
	const items: DisplayItem[] = [];
	for (const msg of messages) {
		if (msg.role === "assistant") {
			for (const part of msg.content) {
				if (part.type === "text") items.push({ type: "text", text: part.text });
				else if (part.type === "toolCall") items.push({ type: "toolCall", name: part.name, args: part.arguments });
			}
		}
	}
	return items;
}

function sanitizeArtifactName(name: string): string {
	return name.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "artifact.txt";
}

function makeId(prefix: string): string {
	return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function relativeToCwd(filePath: string, cwd: string): string {
	const rel = path.relative(cwd, filePath);
	return rel && !rel.startsWith("..") ? rel : filePath;
}

function parseStructuredBlocks(output: string): {
	cleanOutput: string;
	artifacts: SubagentStructuredArtifact[];
	clarification?: ClarificationRequest;
} {
	const artifacts: SubagentStructuredArtifact[] = [];
	let clarification: ClarificationRequest | undefined;
	const cleanOutput = output.replace(/```subagent-(artifact|clarification)\s*\n([\s\S]*?)```/g, (_match, kind, body) => {
		try {
			const parsed = JSON.parse(String(body).trim()) as Record<string, unknown>;
			if (kind === "artifact") {
				if (typeof parsed.name === "string" && typeof parsed.content === "string") {
					artifacts.push({
						name: parsed.name,
						content: parsed.content,
						path: typeof parsed.path === "string" ? parsed.path : undefined,
						description: typeof parsed.description === "string" ? parsed.description : undefined,
					});
				}
			} else if (kind === "clarification" && typeof parsed.question === "string") {
				clarification = {
					question: parsed.question,
					reason: typeof parsed.reason === "string" ? parsed.reason : undefined,
					options: Array.isArray(parsed.options) ? parsed.options.filter((v): v is string => typeof v === "string") : undefined,
					requestedBy: typeof parsed.requestedBy === "string" ? parsed.requestedBy : undefined,
				};
			}
		} catch {
			return _match;
		}
		return "";
	});
	return { cleanOutput: cleanOutput.trim(), artifacts, clarification };
}

function buildCompressedHandoff(output: string): string {
	const normalized = output.trim();
	if (normalized.length <= MAX_REUSABLE_OUTPUT_CHARS) return normalized;
	const head = normalized.slice(0, HANDOFF_HEAD_CHARS).trimEnd();
	const tail = normalized.slice(-HANDOFF_TAIL_CHARS).trimStart();
	return `${head}\n\n[... compressed handoff: ${normalized.length - (head.length + tail.length)} chars omitted ...]\n\n${tail}`;
}

async function writeArtifactFile(cwd: string, runId: string, artifact: { name: string; content: string; path?: string; description?: string }, source: "structured" | "handoff"): Promise<SubagentArtifact> {
	const resolvedPath = artifact.path ? path.resolve(cwd, artifact.path) : path.resolve(cwd, SUBAGENT_ARTIFACT_DIR, `${runId}-${sanitizeArtifactName(artifact.name)}`);
	await fs.promises.mkdir(path.dirname(resolvedPath), { recursive: true });
	await withFileMutationQueue(resolvedPath, async () => {
		await fs.promises.writeFile(resolvedPath, artifact.content, "utf8");
	});
	return {
		name: artifact.name,
		path: resolvedPath,
		relativePath: relativeToCwd(resolvedPath, cwd),
		description: artifact.description,
		source,
	};
}

async function finalizeSingleResult(result: SingleResult, cwd: string, runId: string): Promise<SingleResult> {
	const parsed = parseStructuredBlocks(getFinalOutput(result.messages));
	const artifacts: SubagentArtifact[] = [];
	for (const artifact of parsed.artifacts) {
		artifacts.push(await writeArtifactFile(cwd, runId, artifact, "structured"));
	}
	result.rawOutput = parsed.cleanOutput;
	if (parsed.clarification) {
		result.clarification = {
			...parsed.clarification,
			requestedBy: parsed.clarification.requestedBy || result.agent,
			step: result.step,
		};
	}
	if ((result.rawOutput || "").length > MAX_REUSABLE_OUTPUT_CHARS) {
		const artifact = await writeArtifactFile(
			cwd,
			runId,
			{
				name: `${sanitizeArtifactName(result.agent)}-full-output.md`,
				content: result.rawOutput || "",
				description: "Full subagent output saved automatically for compressed handoff.",
			},
			"handoff",
		);
		artifacts.push(artifact);
		result.handoff = {
			summary: buildCompressedHandoff(result.rawOutput || ""),
			reason: "Output was long, so a compressed handoff was generated and the full output was saved as an artifact.",
			fullOutputArtifactPath: artifact.relativePath,
		};
	}
	result.reusableOutput = result.handoff?.summary || result.rawOutput || "";
	if (artifacts.length > 0) result.artifacts = artifacts;
	return result;
}

function toStoredSingleResult(result: SingleResult): StoredSingleResult {
	// eslint-disable-next-line @typescript-eslint/no-unused-vars
	const { messages: _messages, resultId: _resultId, resultKey: _resultKey, backgroundJobId: _bgId, ...stored } = result;
	return stored;
}

function getReusableOutput(result: SingleResult): string {
	return result.reusableOutput || result.rawOutput || getFinalOutput(result.messages) || "";
}

async function mapWithConcurrencyLimit<TIn, TOut>(
	items: TIn[],
	concurrency: number,
	fn: (item: TIn, index: number) => Promise<TOut>,
): Promise<TOut[]> {
	if (items.length === 0) return [];
	const limit = Math.max(1, Math.min(concurrency, items.length));
	const results: TOut[] = new Array(items.length);
	let nextIndex = 0;
	const workers = new Array(limit).fill(null).map(async () => {
		while (true) {
			const current = nextIndex++;
			if (current >= items.length) return;
			results[current] = await fn(items[current], current);
		}
	});
	await Promise.all(workers);
	return results;
}

async function writePromptToTempFile(agentName: string, prompt: string): Promise<{ dir: string; filePath: string }> {
	const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "pi-subagent-"));
	const safeName = agentName.replace(/[^\w.-]+/g, "_");
	const filePath = path.join(tmpDir, `prompt-${safeName}.md`);
	await withFileMutationQueue(filePath, async () => {
		await fs.promises.writeFile(filePath, prompt, { encoding: "utf-8", mode: 0o600 });
	});
	return { dir: tmpDir, filePath };
}

function getPiInvocation(args: string[]): { command: string; args: string[] } {
	const currentScript = process.argv[1];
	if (currentScript && fs.existsSync(currentScript)) {
		return { command: process.execPath, args: [currentScript, ...args] };
	}

	const execName = path.basename(process.execPath).toLowerCase();
	const isGenericRuntime = /^(node|bun)(\.exe)?$/.test(execName);
	if (!isGenericRuntime) {
		return { command: process.execPath, args };
	}

	return { command: "pi", args };
}

function slugify(value: string): string {
	return (
		value
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, "-")
			.replace(/^-+|-+$/g, "")
			.slice(0, 40) || "subagent"
	);
}

function runCommand(command: string, args: string[], cwd: string): Promise<{ stdout: string; stderr: string }> {
	return new Promise((resolve, reject) => {
		const child = spawn(command, args, {
			cwd,
			shell: false,
			stdio: ["ignore", "pipe", "pipe"],
		});
		let stdout = "";
		let stderr = "";
		child.stdout.on("data", (data) => {
			stdout += data.toString();
		});
		child.stderr.on("data", (data) => {
			stderr += data.toString();
		});
		child.on("close", (code) => {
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

async function resolveRepoSlug(cwd: string): Promise<string> {
	const remote = await gitText(["remote", "get-url", "origin"], cwd).catch(() => "");
	const ssh = remote.match(/git@github\.com:([^/]+)\/([^/.]+)/);
	if (ssh) return `${ssh[1]}__${ssh[2]}`;
	const https = remote.match(/github\.com\/([^/]+)\/([^/.]+)/);
	if (https) return `${https[1]}__${https[2]}`;
	const root = await gitText(["rev-parse", "--show-toplevel"], cwd).catch(() => cwd);
	return slugify(path.basename(root));
}

async function prepareWorkspace(defaultCwd: string, requestedCwd: string | undefined, agentName: string, options?: RunOptions): Promise<WorkspaceAllocation> {
	const sourceCwd = requestedCwd ?? defaultCwd;
	const mode = options?.workspaceMode ?? "shared";
	if (mode === "shared") return { mode, cwd: sourceCwd, sourceCwd };

	const repoRoot = await gitText(["rev-parse", "--show-toplevel"], sourceCwd);
	const baseRef = options?.baseRef ?? "HEAD";
	const repoSlug = await resolveRepoSlug(repoRoot);
	const id = makeId(slugify(agentName));
	const worktreeBase = options?.worktreeBaseDir ?? path.join(os.tmpdir(), "pi-subagents");
	const worktreePath = path.join(worktreeBase, repoSlug, id);
	await fs.promises.mkdir(path.dirname(worktreePath), { recursive: true });

	if (mode === "fork") {
		const branch = `pi/${id}`;
		await runCommand("git", ["worktree", "add", "-b", branch, worktreePath, baseRef], repoRoot);
		return { mode, cwd: worktreePath, sourceCwd, worktreePath, branch, baseRef };
	}

	await runCommand("git", ["worktree", "add", "--detach", worktreePath, baseRef], repoRoot);
	return { mode, cwd: worktreePath, sourceCwd, worktreePath, baseRef };
}

function buildAgentInstructionPrompt(agent: AgentConfig): string {
	if (!agent.systemPrompt.trim()) return "";
	return `${agent.systemPrompt.trim()}\n\nSubagent output protocol:\n- If you need user clarification because the task is ambiguous or blocked, end your response with a fenced JSON block like:\n\`\`\`subagent-clarification\n{\"question\":\"...\",\"reason\":\"...\",\"options\":[\"...\"]}\n\`\`\`\n- If you want to return an artifact alongside chat output, end your response with a fenced JSON block like:\n\`\`\`subagent-artifact\n{\"name\":\"artifact-name.md\",\"description\":\"optional\",\"content\":\"full artifact content\"}\n\`\`\`\n- Keep any clarification/artifact block valid JSON.`;
}

function buildInvocationArgs(options?: RunOptions): { args: string[]; error?: string; conversationForkedFrom?: string } {
	const args = ["--mode", "json", "-p"];
	if (options?.workspaceMode !== "fork") {
		args.push("--no-session");
		return { args };
	}

	const parentSessionFile = options.parentSessionFile;
	if (!parentSessionFile) {
		return {
			args,
			error: 'workspaceMode "fork" requires the parent Pi session to be persisted so the child can fork the conversation.',
		};
	}
	if (!fs.existsSync(parentSessionFile)) {
		return {
			args,
			error: `Parent Pi session file does not exist: ${parentSessionFile}`,
		};
	}

	args.push("--fork", parentSessionFile);
	return { args, conversationForkedFrom: parentSessionFile };
}

function agentToolScope(agent: AgentConfig, options?: RunOptions): string[] | undefined {
	const configuredTools = options?.allowedTools?.length ? options.allowedTools : agent.tools;
	if (!configuredTools?.length) return undefined;
	const tools = new Set(configuredTools);
	if (options?.goal?.trim()) {
		for (const tool of GOAL_TOOL_NAMES) tools.add(tool);
	}
	return Array.from(tools);
}

function permissionProfilePayload(permissions: ChildPermissions | undefined) {
	if (!permissions) return undefined;
	return {
		mode: permissions.mode ?? "replace",
		bash: {
			allow: permissions.allow ?? [],
			deny: permissions.deny ?? [],
		},
	};
}

function writePermissionProfile(options?: RunOptions): { dir: string; filePath: string } | undefined {
	const payload = permissionProfilePayload(options?.permissions);
	if (!payload) return undefined;
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-subagent-permissions-"));
	const filePath = path.join(dir, "permissions.json");
	fs.writeFileSync(filePath, JSON.stringify(payload, null, 2), "utf8");
	return { dir, filePath };
}

function cleanupPermissionProfile(profile: { dir: string } | undefined) {
	if (!profile) return;
	try {
		fs.rmSync(profile.dir, { recursive: true, force: true });
	} catch {
		// ignore cleanup failures
	}
}

function childEnv(profile: { filePath: string } | undefined): NodeJS.ProcessEnv {
	return profile ? { ...process.env, [PERMISSION_PROFILE_ENV]: profile.filePath } : { ...process.env };
}

function buildTaskPrompt(task: string, workspace: WorkspaceAllocation, options?: RunOptions, agentInstructions?: string): string {
	const lines: string[] = [];
	if (agentInstructions?.trim()) {
		lines.push("Subagent instructions:", agentInstructions.trim(), "", "Delegated task context:");
	}
	const goalPrompt = buildSubagentGoalPrompt(options?.goal);
	if (goalPrompt) lines.push(goalPrompt, "");
	if (workspace.mode !== "shared") {
		lines.push(
			`Workspace mode: ${workspace.mode}`,
			`Working directory: ${workspace.cwd}`,
			workspace.branch ? `Git branch: ${workspace.branch}` : `Git base: ${workspace.baseRef ?? "HEAD"}`,
			"Work exclusively inside this directory. Do not edit the main working directory.",
			"",
		);
	}
	if (agentInstructions?.trim()) lines.push("Delegated task:");
	lines.push(task);
	return lines.join("\n");
}

type OnUpdateCallback = (partial: AgentToolResult<SubagentDetails>) => void;

// ---------------------------------------------------------------------------
// Shared child-run helpers
// ---------------------------------------------------------------------------

/** Everything prepareChildRun produces; callers spawn the process themselves. */
interface ChildRunSetup {
	/** Final CLI args list (includes prompt as last element). */
	args: string[];
	workspace: WorkspaceAllocation;
	currentResult: SingleResult;
	/** Env for the child process (may carry PERMISSION_PROFILE_ENV). */
	env: NodeJS.ProcessEnv;
	/** Release temp files created during setup (prompt file, permission profile). */
	cleanup: () => void;
}

/**
 * Shared setup pipeline executed by both foreground and background runners.
 * Throws on configuration/workspace errors so callers decide how to surface them.
 */
async function prepareChildRun(
	defaultCwd: string,
	agent: AgentConfig,
	task: string,
	cwd: string | undefined,
	step: number | undefined,
	resultKey: string | undefined,
	backgroundJobId: string | undefined,
	options: RunOptions | undefined,
): Promise<ChildRunSetup> {
	const model = options?.model ?? agent.model;
	const runId = makeId("subagent");
	const invocationArgs = buildInvocationArgs(options);
	if (invocationArgs.error) throw new Error(invocationArgs.error);

	const args = invocationArgs.args;
	if (model) args.push("--model", model);
	if (options?.thinking) args.push("--thinking", options.thinking);
	const scopedTools = agentToolScope(agent, options);
	if (scopedTools?.length) args.push("--tools", scopedTools.join(","));

	const workspace = await prepareWorkspace(defaultCwd, cwd, agent.name, options);

	let tmpPromptDir: string | null = null;
	let tmpPromptPath: string | null = null;
	const structuredPrompt = buildAgentInstructionPrompt(agent);
	let forkTaskInstructions: string | undefined;
	if (structuredPrompt) {
		if (workspace.mode === "fork") {
			forkTaskInstructions = structuredPrompt;
		} else {
			const tmp = await writePromptToTempFile(agent.name, structuredPrompt);
			tmpPromptDir = tmp.dir;
			tmpPromptPath = tmp.filePath;
			args.push("--append-system-prompt", tmpPromptPath);
		}
	}

	const tmpPermissionProfile = writePermissionProfile(options);
	args.push(`Task: ${buildTaskPrompt(task, workspace, options, forkTaskInstructions)}`);

	const currentResult: SingleResult = {
		agent: agent.name,
		agentSource: agent.source,
		task,
		goal: options?.goal,
		exitCode: 0,
		messages: [],
		stderr: "",
		usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, contextTokens: 0, turns: 0 },
		model,
		step,
		resultId: runId,
		resultKey,
		backgroundJobId,
		cwd: workspace.cwd,
		workspaceMode: workspace.mode,
		worktreePath: workspace.worktreePath,
		branch: workspace.branch,
		baseRef: workspace.baseRef,
		conversationForkedFrom: invocationArgs.conversationForkedFrom,
	};

	const cleanup = () => {
		if (tmpPromptPath) try { fs.unlinkSync(tmpPromptPath!); } catch { /* ignore */ }
		if (tmpPromptDir) try { fs.rmdirSync(tmpPromptDir!); } catch { /* ignore */ }
		cleanupPermissionProfile(tmpPermissionProfile);
	};

	return { args, workspace, currentResult, env: childEnv(tmpPermissionProfile), cleanup };
}

/**
 * Attach stdout/stderr handlers to an already-spawned child process.
 * Parses JSON events, accumulates usage into currentResult, and calls
 * onEvent() after each parsed event so callers can stream updates.
 * Returns a Promise that resolves with the exit code once the process closes.
 */
function streamChildEvents(
	proc: ReturnType<typeof spawn>,
	currentResult: SingleResult,
	onEvent?: () => void,
): Promise<number> {
	return new Promise<number>((resolve) => {
		let buffer = "";

		const processLine = (line: string) => {
			if (!line.trim()) return;
			let event: any;
			try {
				event = JSON.parse(line);
			} catch {
				return;
			}

			if (event.type === "message_end" && event.message) {
				const msg = event.message as Message;
				currentResult.messages.push(msg);
				if (msg.role === "assistant") {
					currentResult.usage.turns++;
					const usage = msg.usage;
					if (usage) {
						currentResult.usage.input += usage.input || 0;
						currentResult.usage.output += usage.output || 0;
						currentResult.usage.cacheRead += usage.cacheRead || 0;
						currentResult.usage.cacheWrite += usage.cacheWrite || 0;
						currentResult.usage.cost += usage.cost?.total || 0;
						currentResult.usage.contextTokens = usage.totalTokens || 0;
					}
					if (!currentResult.model && msg.model) currentResult.model = msg.model;
					if (msg.stopReason) currentResult.stopReason = msg.stopReason;
					if (msg.errorMessage) currentResult.errorMessage = msg.errorMessage;
				}
				onEvent?.();
			}

			if (event.type === "tool_result_end" && event.message) {
				currentResult.messages.push(event.message as Message);
				onEvent?.();
			}
		};

		proc.stdout.on("data", (data) => {
			buffer += data.toString();
			const lines = buffer.split("\n");
			buffer = lines.pop() || "";
			for (const line of lines) processLine(line);
		});

		proc.stderr.on("data", (data) => {
			currentResult.stderr += data.toString();
		});

		proc.on("close", (code) => {
			if (buffer.trim()) processLine(buffer);
			resolve(code ?? 0);
		});

		proc.on("error", () => {
			resolve(1);
		});
	});
}

async function runSingleAgent(
	defaultCwd: string,
	agents: AgentConfig[],
	agentName: string,
	task: string,
	cwd: string | undefined,
	step: number | undefined,
	signal: AbortSignal | undefined,
	onUpdate: OnUpdateCallback | undefined,
	makeDetails: (results: SingleResult[]) => SubagentDetails,
	resultKey?: string,
	options?: RunOptions,
): Promise<SingleResult> {
	const agent = agents.find((a) => a.name === agentName);
	if (!agent) {
		const available = agents.map((a) => `"${a.name}"`).join(", ") || "none";
		return {
			agent: agentName,
			agentSource: "unknown",
			task,
			goal: options?.goal,
			exitCode: 1,
			messages: [],
			stderr: `Unknown agent: "${agentName}". Available agents: ${available}.`,
			usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, contextTokens: 0, turns: 0 },
			step,
		};
	}

	let setup: ChildRunSetup;
	try {
		setup = await prepareChildRun(defaultCwd, agent, task, cwd, step, resultKey, undefined, options);
	} catch (error) {
		// Surface configuration/workspace errors as a failed result rather than throwing.
		return {
			agent: agentName,
			agentSource: agent.source,
			task,
			goal: options?.goal,
			exitCode: 1,
			messages: [],
			stderr: error instanceof Error ? error.message : String(error),
			usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, contextTokens: 0, turns: 0 },
			model: options?.model ?? agent.model,
			step,
			resultKey,
			cwd: cwd ?? defaultCwd,
			workspaceMode: options?.workspaceMode ?? "shared",
		};
	}

	const { args, workspace, currentResult, env, cleanup } = setup;
	const runId = currentResult.resultId!;

	const emitUpdate = () => {
		if (onUpdate) {
			onUpdate({
				content: [{ type: "text", text: getFinalOutput(currentResult.messages) || "(running...)" }],
				details: makeDetails([currentResult]),
			});
		}
	};

	try {
		let wasAborted = false;
		const invocation = getPiInvocation(args);
		const proc = spawn(invocation.command, invocation.args, {
			cwd: workspace.cwd,
			shell: false,
			stdio: ["ignore", "pipe", "pipe"],
			env,
		});

		// Foreground-specific: wire up abort → SIGTERM/SIGKILL
		if (signal) {
			const killProc = () => {
				wasAborted = true;
				proc.kill("SIGTERM");
				setTimeout(() => {
					if (!proc.killed) proc.kill("SIGKILL");
				}, 5000);
			};
			if (signal.aborted) killProc();
			else signal.addEventListener("abort", killProc, { once: true });
		}

		const exitCode = await streamChildEvents(proc, currentResult, emitUpdate);
		currentResult.exitCode = exitCode;
		if (wasAborted) throw new Error("Subagent was aborted");
		return await finalizeSingleResult(currentResult, workspace.cwd, runId);
	} finally {
		cleanup();
	}
}

const PermissionsSchema = Type.Object({
	mode: Type.Optional(StringEnum(["merge", "replace"] as const, { description: 'How to combine with global/project permissions. Default: "replace".' })),
	allow: Type.Optional(Type.Array(Type.String(), { description: "Bash command patterns allowed for this child run." })),
	deny: Type.Optional(Type.Array(Type.String(), { description: "Bash command patterns denied for this child run." })),
});

const TaskItem = Type.Object({
	agent: Type.String({ description: "Name of the agent to invoke" }),
	task: Type.String({ description: "Task to delegate to the agent" }),
	goal: Type.Optional(Type.String({ description: "Optional child goal for this task. The child should treat this as its owned objective and create_goal if available." })),
	allowedTools: Type.Optional(Type.Array(Type.String(), { description: "Optional tool scope for this task. Overrides the agent frontmatter tools for this run." })),
	permissions: Type.Optional(PermissionsSchema),
	cwd: Type.Optional(Type.String({ description: "Working directory for the agent process" })),
	model: Type.Optional(Type.String({ description: "Model override for this task, e.g. provider/model" })),
	thinking: Type.Optional(StringEnum(["off", "minimal", "low", "medium", "high", "xhigh"] as const, { description: "Thinking level override for this task" })),
	workspaceMode: Type.Optional(StringEnum(["shared", "isolated", "fork"] as const, { description: 'Workspace mode for this task. "fork" creates a branch worktree and forks the parent Pi conversation.' })),
	baseRef: Type.Optional(Type.String({ description: "Git ref used for isolated/fork worktrees. Default: HEAD" })),
	worktreeBaseDir: Type.Optional(Type.String({ description: "Base directory for isolated/fork worktrees. Default: /tmp/pi-subagents" })),
});

const ChainItem = Type.Object({
	agent: Type.String({ description: "Name of the agent to invoke" }),
	task: Type.String({ description: "Task with optional {previous} placeholder for prior output" }),
	goal: Type.Optional(Type.String({ description: "Optional child goal for this step. The child should treat this as its owned objective and create_goal if available." })),
	allowedTools: Type.Optional(Type.Array(Type.String(), { description: "Optional tool scope for this step. Overrides the agent frontmatter tools for this run." })),
	permissions: Type.Optional(PermissionsSchema),
	cwd: Type.Optional(Type.String({ description: "Working directory for the agent process" })),
	model: Type.Optional(Type.String({ description: "Model override for this step, e.g. provider/model" })),
	thinking: Type.Optional(StringEnum(["off", "minimal", "low", "medium", "high", "xhigh"] as const, { description: "Thinking level override for this step" })),
	workspaceMode: Type.Optional(StringEnum(["shared", "isolated", "fork"] as const, { description: 'Workspace mode for this step. "fork" creates a branch worktree and forks the parent Pi conversation.' })),
	baseRef: Type.Optional(Type.String({ description: "Git ref used for isolated/fork worktrees. Default: HEAD" })),
	worktreeBaseDir: Type.Optional(Type.String({ description: "Base directory for isolated/fork worktrees. Default: /tmp/pi-subagents" })),
});

const AgentScopeSchema = StringEnum(["user", "project", "both"] as const, {
	description: 'Which agent directories to use. Default: "user". Use "both" to include project-local agents.',
	default: "user",
});

const SubagentParams = Type.Object({
	agent: Type.Optional(Type.String({ description: "Name of the agent to invoke (for single mode)" })),
	task: Type.Optional(Type.String({ description: "Task to delegate (for single mode)" })),
	goal: Type.Optional(Type.String({ description: "Optional child goal. The subagent should create and track this as its owned goal if goal tools are available. Per-task goals override this value." })),
	allowedTools: Type.Optional(Type.Array(Type.String(), { description: "Optional tool scope for the child run. Overrides the agent frontmatter tools; per-task values override this value." })),
	permissions: Type.Optional(PermissionsSchema),
	tasks: Type.Optional(Type.Array(TaskItem, { description: "Array of {agent, task} for parallel execution" })),
	chain: Type.Optional(Type.Array(ChainItem, { description: "Array of {agent, task} for sequential execution" })),
	agentScope: Type.Optional(AgentScopeSchema),
	confirmProjectAgents: Type.Optional(
		Type.Boolean({ description: "Prompt before running project-local agents. Default: true.", default: true }),
	),
	cwd: Type.Optional(Type.String({ description: "Working directory for the agent process (single mode)" })),
	model: Type.Optional(Type.String({ description: "Model override for the subagent, e.g. provider/model" })),
	thinking: Type.Optional(StringEnum(["off", "minimal", "low", "medium", "high", "xhigh"] as const, { description: "Thinking level override for the subagent" })),
	workspaceMode: Type.Optional(StringEnum(["shared", "isolated", "fork"] as const, { description: 'Workspace mode. "isolated" creates a detached worktree; "fork" creates a branch worktree and forks the parent Pi conversation.' })),
	baseRef: Type.Optional(Type.String({ description: "Git ref used for isolated/fork worktrees. Default: HEAD" })),
	worktreeBaseDir: Type.Optional(Type.String({ description: "Base directory for isolated/fork worktrees. Default: /tmp/pi-subagents" })),
	resultKey: Type.Optional(Type.String({ description: "Optional key to persist and later reuse this subagent result bundle" })),
	background: Type.Optional(Type.Boolean({ description: "Run single-agent mode in the background and return a job id immediately" })),
});

export default function (pi: ExtensionAPI) {
	const savedResults = new Map<string, StoredSubagentRun>();
	const resultKeyIndex = new Map<string, string>();
	const backgroundJobs = new Map<string, { state: BackgroundJobState; proc: ReturnType<typeof spawn> | null }>();
	let currentCtx: ExtensionContext | undefined;

	function restoreSavedResults(ctx: ExtensionContext) {
		savedResults.clear();
		resultKeyIndex.clear();
		for (const entry of ctx.sessionManager.getBranch()) {
			if (entry.type !== "custom" || entry.customType !== "subagent-result") continue;
			const data = entry.data as StoredSubagentRun | undefined;
			if (!data?.id) continue;
			savedResults.set(data.id, data);
			if (data.key) resultKeyIndex.set(data.key, data.id);
		}
	}

	function persistRun(run: StoredSubagentRun) {
		savedResults.set(run.id, run);
		if (run.key) resultKeyIndex.set(run.key, run.id);
		pi.appendEntry<StoredSubagentRun>("subagent-result", run);
	}

	function makeStoredRun(details: SubagentDetails, cwd: string, resultKey?: string): StoredSubagentRun {
		const id = details.savedResultId || makeId("subagent-run");
		return {
			id,
			key: resultKey,
			createdAt: new Date().toISOString(),
			cwd,
			mode: details.mode,
			agentScope: details.agentScope,
			projectAgentsDir: details.projectAgentsDir,
			results: details.results.map(toStoredSingleResult),
			backgroundJobId: details.backgroundJobId,
		};
	}

	function formatResultHeadline(result: SingleResult): string {
		if (result.clarification) {
			return `[${result.agent}] clarification needed: ${result.clarification.question}`;
		}
		const output = getReusableOutput(result);
		const preview = output.slice(0, 120) + (output.length > 120 ? "..." : "");
		return `[${result.agent}] ${result.exitCode === 0 ? "completed" : "failed"}: ${preview || "(no output)"}`;
	}

	async function startBackgroundJob(
		ctx: ExtensionContext,
		agents: AgentConfig[],
		agentName: string,
		task: string,
		cwd: string | undefined,
		agentScope: AgentScope,
		projectAgentsDir: string | null,
		resultKey?: string,
		options?: RunOptions,
	) {
		const agent = agents.find((a) => a.name === agentName);
		if (!agent) throw new Error(`Unknown agent: ${agentName}`);
		const jobId = makeId("subagent-job");

		// prepareChildRun throws on configuration/workspace errors (background callers propagate them).
		const setup = await prepareChildRun(ctx.cwd, agent, task, cwd, undefined, resultKey, jobId, options);
		const { args, workspace, currentResult, env, cleanup } = setup;
		// Background sentinel: -1 means "still running" for parallel status display.
		currentResult.exitCode = -1;

		const runId = currentResult.resultId!;
		const state: BackgroundJobState = {
			id: jobId,
			agent: agentName,
			task,
			goal: options?.goal,
			cwd: workspace.cwd,
			startedAt: new Date().toISOString(),
			status: "running",
			resultKey,
		};

		const invocation = getPiInvocation(args);
		const proc = spawn(invocation.command, invocation.args, {
			cwd: workspace.cwd,
			shell: false,
			stdio: ["ignore", "pipe", "pipe"],
			env,
		});
		backgroundJobs.set(jobId, { state, proc });

		// Background-specific: fire-and-forget; handle close asynchronously.
		streamChildEvents(proc, currentResult).then(async (code) => {
			currentResult.exitCode = code;
			await finalizeSingleResult(currentResult, workspace.cwd, runId);
			state.status = currentResult.exitCode === 0 ? "completed" : currentResult.stopReason === "aborted" ? "aborted" : "failed";
			state.error = currentResult.errorMessage || currentResult.stderr || undefined;
			const details: SubagentDetails = {
				mode: "single",
				agentScope,
				projectAgentsDir,
				results: [currentResult],
				savedResultId: runId,
				savedResultKey: resultKey,
				backgroundJobId: jobId,
			};
			persistRun(makeStoredRun(details, workspace.cwd, resultKey));
			state.resultId = runId;
			backgroundJobs.set(jobId, { state, proc: null });
			pi.events.emit("bus:record", { channel: "subagent.background.complete", jobId, resultId: runId, agent: agentName, status: state.status });
			if (currentCtx?.hasUI) {
				currentCtx.ui.notify(`Background subagent ${agentName} ${state.status}.`, state.status === "completed" ? "success" : "warning");
			}
			cleanup();
		});

		return state;
	}

	pi.registerTool({
		name: "subagent_results",
		label: "Subagent Results",
		description: "List saved subagent runs, inspect a prior result bundle, or inspect background job state.",
		parameters: Type.Object({
			action: Type.Optional(Type.Union([Type.Literal("list"), Type.Literal("get"), Type.Literal("jobs")], { default: "list" })),
			id: Type.Optional(Type.String({ description: "Saved result id or background job id" })),
			key: Type.Optional(Type.String({ description: "Optional saved result key" })),
			limit: Type.Optional(Type.Number({ minimum: 1, maximum: 100, default: 20 })),
		}),
		async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
			restoreSavedResults(ctx);
			const action = params.action ?? "list";
			if (action === "jobs") {
				const jobs = Array.from(backgroundJobs.values()).map((job) => job.state);
				return { content: [{ type: "text", text: JSON.stringify(jobs, null, 2) }], details: { jobs } };
			}
			if (action === "get") {
				const id = params.id || (params.key ? resultKeyIndex.get(params.key) : undefined);
				if (!id) return { content: [{ type: "text", text: "Missing id or key" }], isError: true, details: {} };
				const run = savedResults.get(id);
				if (!run) return { content: [{ type: "text", text: `Saved subagent result not found: ${id}` }], isError: true, details: {} };
				return { content: [{ type: "text", text: JSON.stringify(run, null, 2) }], details: { run } };
			}
			const limit = params.limit ?? 20;
			const runs = Array.from(savedResults.values())
				.slice(-limit)
				.reverse()
				.map((run) => ({
					id: run.id,
					key: run.key,
					createdAt: run.createdAt,
					mode: run.mode,
					resultCount: run.results.length,
					headline: run.results[run.results.length - 1]?.clarification?.question || run.results[run.results.length - 1]?.reusableOutput?.slice(0, 120) || "(no output)",
				}));
			return { content: [{ type: "text", text: JSON.stringify(runs, null, 2) }], details: { runs } };
		},
	});

	pi.on("session_start", async (_event, ctx) => {
		currentCtx = ctx;
		restoreSavedResults(ctx);
	});

	pi.on("session_tree", async (_event, ctx) => {
		currentCtx = ctx;
		restoreSavedResults(ctx);
	});

	pi.on("session_shutdown", async () => {
		for (const job of backgroundJobs.values()) {
			if (job.proc && !job.proc.killed) job.proc.kill("SIGTERM");
		}
	});

	pi.registerTool({
		name: "subagent",
		label: "Subagent",
		description: [
			"Delegate tasks to specialized subagents with isolated context.",
			"Modes: single (agent + task), parallel (tasks array), chain (sequential with {previous} placeholder).",
			'workspaceMode controls directories and context: "shared" uses the main cwd, "isolated" creates a detached worktree, "fork" creates a branch worktree and forks the parent Pi conversation for prompt-cache reuse.',
			"goal lets the parent set a child-owned objective; per-task goals override the top-level goal.",
			"model, thinking, allowedTools, permissions, baseRef, and worktreeBaseDir can be set globally or per task.",
			'Default agent scope is "user" (from ~/.pi/agent/agents).',
			'To enable project-local agents in .pi/agents, set agentScope: "both" (or "project").',
		].join(" "),
		parameters: SubagentParams,

		async execute(_toolCallId, params, signal, onUpdate, ctx) {
			currentCtx = ctx;
			restoreSavedResults(ctx);
			const agentScope: AgentScope = params.agentScope ?? "user";
			const discovery = discoverAgents(ctx.cwd, agentScope);
			const agents = discovery.agents;
			const confirmProjectAgents = params.confirmProjectAgents ?? true;

			const hasChain = (params.chain?.length ?? 0) > 0;
			const hasTasks = (params.tasks?.length ?? 0) > 0;
			const hasSingle = Boolean(params.agent && params.task);
			const modeCount = Number(hasChain) + Number(hasTasks) + Number(hasSingle);
			const baseRunOptions: RunOptions = {
				model: params.model,
				thinking: params.thinking as ThinkingLevel | undefined,
				workspaceMode: params.workspaceMode as WorkspaceMode | undefined,
				baseRef: params.baseRef,
				worktreeBaseDir: params.worktreeBaseDir,
				parentSessionFile: ctx.sessionManager.getSessionFile(),
				goal: params.goal,
				allowedTools: params.allowedTools,
				permissions: params.permissions as ChildPermissions | undefined,
			};
			const mergeRunOptions = (item: Partial<RunOptions>): RunOptions => ({
				...baseRunOptions,
				...Object.fromEntries(Object.entries(item).filter(([, value]) => value !== undefined)),
			});

			const savedResultId = makeId("subagent-run");
			const makeDetails =
				(mode: "single" | "parallel" | "chain") =>
				(results: SingleResult[]): SubagentDetails => ({
					mode,
					agentScope,
					projectAgentsDir: discovery.projectAgentsDir,
					results,
					savedResultId,
					savedResultKey: params.resultKey,
				});

			if (params.background && !hasSingle) {
				return {
					content: [{ type: "text", text: "background=true is only supported for single-agent mode." }],
					details: makeDetails("single")([]),
					isError: true,
				};
			}

			if (modeCount !== 1) {
				const available = agents.map((a) => `${a.name} (${a.source})`).join(", ") || "none";
				return {
					content: [
						{
							type: "text",
							text: `Invalid parameters. Provide exactly one mode.\nAvailable agents: ${available}`,
						},
					],
					details: makeDetails("single")([]),
				};
			}

			if ((agentScope === "project" || agentScope === "both") && confirmProjectAgents && ctx.hasUI) {
				const requestedAgentNames = new Set<string>();
				if (params.chain) for (const step of params.chain) requestedAgentNames.add(step.agent);
				if (params.tasks) for (const t of params.tasks) requestedAgentNames.add(t.agent);
				if (params.agent) requestedAgentNames.add(params.agent);

				const projectAgentsRequested = Array.from(requestedAgentNames)
					.map((name) => agents.find((a) => a.name === name))
					.filter((a): a is AgentConfig => a?.source === "project");

				if (projectAgentsRequested.length > 0) {
					const names = projectAgentsRequested.map((a) => a.name).join(", ");
					const dir = discovery.projectAgentsDir ?? "(unknown)";
					const ok = await ctx.ui.confirm(
						"Run project-local agents?",
						`Agents: ${names}\nSource: ${dir}\n\nProject agents are repo-controlled. Only continue for trusted repositories.`,
					);
					if (!ok)
						return {
							content: [{ type: "text", text: "Canceled: project-local agents not approved." }],
							details: makeDetails(hasChain ? "chain" : hasTasks ? "parallel" : "single")([]),
						};
				}
			}

			if (params.chain && params.chain.length > 0) {
				const results: SingleResult[] = [];
				let previousOutput = "";

				for (let i = 0; i < params.chain.length; i++) {
					const step = params.chain[i];
					const taskWithContext = step.task.replace(/\{previous\}/g, previousOutput);

					// Create update callback that includes all previous results
					const chainUpdate: OnUpdateCallback | undefined = onUpdate
						? (partial) => {
								// Combine completed results with current streaming result
								const currentResult = partial.details?.results[0];
								if (currentResult) {
									const allResults = [...results, currentResult];
									onUpdate({
										content: partial.content,
										details: makeDetails("chain")(allResults),
									});
								}
							}
						: undefined;

					const result = await runSingleAgent(
						ctx.cwd,
						agents,
						step.agent,
						taskWithContext,
						step.cwd,
						i + 1,
						signal,
						chainUpdate,
						makeDetails("chain"),
						undefined,
						mergeRunOptions({
							model: step.model,
							thinking: step.thinking as ThinkingLevel | undefined,
							workspaceMode: step.workspaceMode as WorkspaceMode | undefined,
							baseRef: step.baseRef,
							worktreeBaseDir: step.worktreeBaseDir,
							goal: step.goal ?? params.goal,
							allowedTools: step.allowedTools ?? params.allowedTools,
							permissions: (step.permissions ?? params.permissions) as ChildPermissions | undefined,
						}),
					);
					results.push(result);

					const isError =
						result.exitCode !== 0 || result.stopReason === "error" || result.stopReason === "aborted";
					if (result.clarification) {
						const details = makeDetails("chain")(results);
						persistRun({ ...makeStoredRun(details, ctx.cwd, params.resultKey), id: savedResultId });
						return {
							content: [{ type: "text", text: `Chain paused for clarification at step ${i + 1} (${step.agent}): ${result.clarification.question}` }],
							details,
						};
					}
					if (isError) {
						const errorMsg =
							result.errorMessage || result.stderr || getReusableOutput(result) || "(no output)";
						const details = makeDetails("chain")(results);
						persistRun({ ...makeStoredRun(details, ctx.cwd, params.resultKey), id: savedResultId });
						return {
							content: [{ type: "text", text: `Chain stopped at step ${i + 1} (${step.agent}): ${errorMsg}` }],
							details,
							isError: true,
						};
					}
					previousOutput = getReusableOutput(result);
				}
				const details = makeDetails("chain")(results);
				persistRun({ ...makeStoredRun(details, ctx.cwd, params.resultKey), id: savedResultId });
				return {
					content: [{ type: "text", text: getReusableOutput(results[results.length - 1]) || "(no output)" }],
					details,
				};
			}

			if (params.tasks && params.tasks.length > 0) {
				if (params.tasks.length > MAX_PARALLEL_TASKS)
					return {
						content: [
							{
								type: "text",
								text: `Too many parallel tasks (${params.tasks.length}). Max is ${MAX_PARALLEL_TASKS}.`,
							},
						],
						details: makeDetails("parallel")([]),
					};

				// Track all results for streaming updates
				const allResults: SingleResult[] = new Array(params.tasks.length);

				// Initialize placeholder results
				for (let i = 0; i < params.tasks.length; i++) {
					const task = params.tasks[i] as any;
					allResults[i] = {
						agent: task.agent,
						agentSource: "unknown",
						task: task.task,
						goal: task.goal ?? params.goal,
						exitCode: -1, // -1 = still running
						messages: [],
						stderr: "",
						usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, contextTokens: 0, turns: 0 },
					};
				}

				const emitParallelUpdate = () => {
					if (onUpdate) {
						const running = allResults.filter((r) => r.exitCode === -1).length;
						const done = allResults.filter((r) => r.exitCode !== -1).length;
						onUpdate({
							content: [
								{ type: "text", text: `Parallel: ${done}/${allResults.length} done, ${running} running...` },
							],
							details: makeDetails("parallel")([...allResults]),
						});
					}
				};

				const results = await mapWithConcurrencyLimit(params.tasks, MAX_CONCURRENCY, async (rawTask, index) => {
					const t = rawTask as any;
					const result = await runSingleAgent(
						ctx.cwd,
						agents,
						t.agent,
						t.task,
						t.cwd,
						undefined,
						signal,
						// Per-task update callback
						(partial) => {
							if (partial.details?.results[0]) {
								allResults[index] = partial.details.results[0];
								emitParallelUpdate();
							}
						},
						makeDetails("parallel"),
						undefined,
						mergeRunOptions({
							model: t.model,
							thinking: t.thinking as ThinkingLevel | undefined,
							workspaceMode: t.workspaceMode as WorkspaceMode | undefined,
							baseRef: t.baseRef,
							worktreeBaseDir: t.worktreeBaseDir,
							goal: t.goal ?? params.goal,
							allowedTools: t.allowedTools ?? params.allowedTools,
							permissions: (t.permissions ?? params.permissions) as ChildPermissions | undefined,
						}),
					);
					allResults[index] = result;
					emitParallelUpdate();
					return result;
				});

				const successCount = results.filter((r) => r.exitCode === 0).length;
				const summaries = results.map((r) => formatResultHeadline(r));
				const details = makeDetails("parallel")(results);
				persistRun({ ...makeStoredRun(details, ctx.cwd, params.resultKey), id: savedResultId });
				return {
					content: [
						{
							type: "text",
							text: `Parallel: ${successCount}/${results.length} succeeded\n\n${summaries.join("\n\n")}`,
						},
					],
					details,
				};
			}

			if (params.agent && params.task) {
				if (params.background) {
					const job = await startBackgroundJob(
						ctx,
						agents,
						params.agent,
						params.task,
						params.cwd,
						agentScope,
						discovery.projectAgentsDir,
						params.resultKey,
						baseRunOptions,
					);
					return {
						content: [{ type: "text", text: `Started background subagent job ${job.id} (${job.agent}). Use subagent_results(action=jobs) to inspect status.` }],
						details: { ...makeDetails("single")([]), backgroundJobId: job.id },
					};
				}
				const result = await runSingleAgent(
					ctx.cwd,
					agents,
					params.agent,
					params.task,
					params.cwd,
					undefined,
					signal,
					onUpdate,
					makeDetails("single"),
					params.resultKey,
					baseRunOptions,
				);
				const details = makeDetails("single")([result]);
				persistRun({ ...makeStoredRun(details, ctx.cwd, params.resultKey), id: savedResultId });
				if (result.clarification) {
					return {
						content: [{ type: "text", text: `Clarification needed from ${result.agent}: ${result.clarification.question}` }],
						details,
					};
				}
				const isError = result.exitCode !== 0 || result.stopReason === "error" || result.stopReason === "aborted";
				if (isError) {
					const errorMsg = result.errorMessage || result.stderr || getReusableOutput(result) || "(no output)";
					return {
						content: [{ type: "text", text: `Agent ${result.stopReason || "failed"}: ${errorMsg}` }],
						details,
						isError: true,
					};
				}
				return {
					content: [{ type: "text", text: getReusableOutput(result) || "(no output)" }],
					details,
				};
			}

			const available = agents.map((a) => `${a.name} (${a.source})`).join(", ") || "none";
			return {
				content: [{ type: "text", text: `Invalid parameters. Available agents: ${available}` }],
				details: makeDetails("single")([]),
			};
		},

		renderCall(args, theme, _context) {
			const scope: AgentScope = args.agentScope ?? "user";
			const goalBadge = (args.goal || args.tasks?.some((task: any) => task.goal) || args.chain?.some((step: any) => step.goal))
				? theme.fg("accent", " goal")
				: "";
			if (args.chain && args.chain.length > 0) {
				let text =
					theme.fg("toolTitle", theme.bold("subagent ")) +
					theme.fg("accent", `chain (${args.chain.length} steps)`) +
					theme.fg("muted", ` [${scope}]`) +
					goalBadge;
				for (let i = 0; i < Math.min(args.chain.length, 3); i++) {
					const step = args.chain[i];
					// Clean up {previous} placeholder for display
					const cleanTask = step.task.replace(/\{previous\}/g, "").trim();
					const preview = cleanTask.length > 40 ? `${cleanTask.slice(0, 40)}...` : cleanTask;
					text +=
						"\n  " +
						theme.fg("muted", `${i + 1}.`) +
						" " +
						theme.fg("accent", step.agent) +
						theme.fg("dim", ` ${preview}`);
				}
				if (args.chain.length > 3) text += `\n  ${theme.fg("muted", `... +${args.chain.length - 3} more`)}`;
				return new Text(text, 0, 0);
			}
			if (args.tasks && args.tasks.length > 0) {
				let text =
					theme.fg("toolTitle", theme.bold("subagent ")) +
					theme.fg("accent", `parallel (${args.tasks.length} tasks)`) +
					theme.fg("muted", ` [${scope}]`) +
					goalBadge;
				for (const t of args.tasks.slice(0, 3)) {
					const preview = t.task.length > 40 ? `${t.task.slice(0, 40)}...` : t.task;
					text += `\n  ${theme.fg("accent", t.agent)}${theme.fg("dim", ` ${preview}`)}`;
				}
				if (args.tasks.length > 3) text += `\n  ${theme.fg("muted", `... +${args.tasks.length - 3} more`)}`;
				return new Text(text, 0, 0);
			}
			const agentName = args.agent || "...";
			const preview = args.task ? (args.task.length > 60 ? `${args.task.slice(0, 60)}...` : args.task) : "...";
			let text =
				theme.fg("toolTitle", theme.bold("subagent ")) +
				theme.fg("accent", agentName) +
				theme.fg("muted", ` [${scope}]`) +
				goalBadge;
			text += `\n  ${theme.fg("dim", preview)}`;
			return new Text(text, 0, 0);
		},

		renderResult(result, { expanded }, theme, _context) {
			const details = result.details as SubagentDetails | undefined;
			if (!details || details.results.length === 0) {
				const text = result.content[0];
				return new Text(text?.type === "text" ? text.text : "(no output)", 0, 0);
			}

			const mdTheme = getMarkdownTheme();

			const renderDisplayItems = (items: DisplayItem[], limit?: number) => {
				const toShow = limit ? items.slice(-limit) : items;
				const skipped = limit && items.length > limit ? items.length - limit : 0;
				let text = "";
				if (skipped > 0) text += theme.fg("muted", `... ${skipped} earlier items\n`);
				for (const item of toShow) {
					if (item.type === "text") {
						const preview = expanded ? item.text : item.text.split("\n").slice(0, 3).join("\n");
						text += `${theme.fg("toolOutput", preview)}\n`;
					} else {
						text += `${theme.fg("muted", "→ ") + formatToolCall(item.name, item.args, theme.fg.bind(theme))}\n`;
					}
				}
				return text.trimEnd();
			};

			if (details.mode === "single" && details.results.length === 1) {
				const r = details.results[0];
				const isError = r.exitCode !== 0 || r.stopReason === "error" || r.stopReason === "aborted";
				const icon = r.clarification ? theme.fg("warning", "?") : isError ? theme.fg("error", "✗") : theme.fg("success", "✓");
				const displayItems = getDisplayItems(r.messages);
				const finalOutput = getReusableOutput(r);

				if (expanded) {
					const container = new Container();
					let header = `${icon} ${theme.fg("toolTitle", theme.bold(r.agent))}${theme.fg("muted", ` (${r.agentSource})`)}`;
					if (isError && r.stopReason) header += ` ${theme.fg("error", `[${r.stopReason}]`)}`;
					container.addChild(new Text(header, 0, 0));
					if (r.clarification) {
						container.addChild(new Text(theme.fg("warning", `Clarification needed: ${r.clarification.question}`), 0, 0));
						if (r.clarification.reason) container.addChild(new Text(theme.fg("dim", r.clarification.reason), 0, 0));
					}
					if (isError && r.errorMessage)
						container.addChild(new Text(theme.fg("error", `Error: ${r.errorMessage}`), 0, 0));
					container.addChild(new Spacer(1));
					container.addChild(new Text(theme.fg("muted", "─── Task ───"), 0, 0));
					container.addChild(new Text(theme.fg("dim", r.task), 0, 0));
					container.addChild(new Spacer(1));
					container.addChild(new Text(theme.fg("muted", "─── Output ───"), 0, 0));
					if (displayItems.length === 0 && !finalOutput) {
						container.addChild(new Text(theme.fg("muted", "(no output)"), 0, 0));
					} else {
						for (const item of displayItems) {
							if (item.type === "toolCall")
								container.addChild(
									new Text(
										theme.fg("muted", "→ ") + formatToolCall(item.name, item.args, theme.fg.bind(theme)),
										0,
										0,
									),
								);
						}
						if (finalOutput) {
							container.addChild(new Spacer(1));
							container.addChild(new Markdown(finalOutput.trim(), 0, 0, mdTheme));
						}
					}
					if (r.artifacts?.length) {
						container.addChild(new Spacer(1));
						container.addChild(new Text(theme.fg("muted", "Artifacts:"), 0, 0));
						for (const artifact of r.artifacts) {
							container.addChild(new Text(theme.fg("accent", `- ${artifact.relativePath}`), 0, 0));
						}
					}
					const usageStr = formatUsageStats(r.usage, r.model);
					if (usageStr) {
						container.addChild(new Spacer(1));
						container.addChild(new Text(theme.fg("dim", usageStr), 0, 0));
					}
					return container;
				}

				let text = `${icon} ${theme.fg("toolTitle", theme.bold(r.agent))}${theme.fg("muted", ` (${r.agentSource})`)}`;
				if (isError && r.stopReason) text += ` ${theme.fg("error", `[${r.stopReason}]`)}`;
				if (r.clarification) text += `\n${theme.fg("warning", `Clarification: ${r.clarification.question}`)}`;
				if (isError && r.errorMessage) text += `\n${theme.fg("error", `Error: ${r.errorMessage}`)}`;
				else if (displayItems.length === 0) text += `\n${theme.fg("muted", "(no output)")}`;
				else {
					text += `\n${renderDisplayItems(displayItems, COLLAPSED_ITEM_COUNT)}`;
					if (displayItems.length > COLLAPSED_ITEM_COUNT) text += `\n${theme.fg("muted", "(Ctrl+O to expand)")}`;
				}
				if (r.artifacts?.length) text += `\n${theme.fg("dim", `Artifacts: ${r.artifacts.map((a) => a.relativePath).join(", ")}`)}`;
				const usageStr = formatUsageStats(r.usage, r.model);
				if (usageStr) text += `\n${theme.fg("dim", usageStr)}`;
				return new Text(text, 0, 0);
			}

			const aggregateUsage = (results: SingleResult[]) => {
				const total = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, turns: 0 };
				for (const r of results) {
					total.input += r.usage.input;
					total.output += r.usage.output;
					total.cacheRead += r.usage.cacheRead;
					total.cacheWrite += r.usage.cacheWrite;
					total.cost += r.usage.cost;
					total.turns += r.usage.turns;
				}
				return total;
			};

			if (details.mode === "chain") {
				const successCount = details.results.filter((r) => r.exitCode === 0).length;
				const icon = successCount === details.results.length ? theme.fg("success", "✓") : theme.fg("error", "✗");

				if (expanded) {
					const container = new Container();
					container.addChild(
						new Text(
							icon +
								" " +
								theme.fg("toolTitle", theme.bold("chain ")) +
								theme.fg("accent", `${successCount}/${details.results.length} steps`),
							0,
							0,
						),
					);

					for (const r of details.results) {
						const rIcon = r.exitCode === 0 ? theme.fg("success", "✓") : theme.fg("error", "✗");
						const displayItems = getDisplayItems(r.messages);
						const finalOutput = getReusableOutput(r);

						container.addChild(new Spacer(1));
						container.addChild(
							new Text(
								`${theme.fg("muted", `─── Step ${r.step}: `) + theme.fg("accent", r.agent)} ${rIcon}`,
								0,
								0,
							),
						);
						container.addChild(new Text(theme.fg("muted", "Task: ") + theme.fg("dim", r.task), 0, 0));
						if (r.clarification) container.addChild(new Text(theme.fg("warning", `Clarification: ${r.clarification.question}`), 0, 0));

						// Show tool calls
						for (const item of displayItems) {
							if (item.type === "toolCall") {
								container.addChild(
									new Text(
										theme.fg("muted", "→ ") + formatToolCall(item.name, item.args, theme.fg.bind(theme)),
										0,
										0,
									),
								);
							}
						}

						// Show final output as markdown
						if (finalOutput) {
							container.addChild(new Spacer(1));
							container.addChild(new Markdown(finalOutput.trim(), 0, 0, mdTheme));
						}

						const stepUsage = formatUsageStats(r.usage, r.model);
						if (stepUsage) container.addChild(new Text(theme.fg("dim", stepUsage), 0, 0));
					}

					const usageStr = formatUsageStats(aggregateUsage(details.results));
					if (usageStr) {
						container.addChild(new Spacer(1));
						container.addChild(new Text(theme.fg("dim", `Total: ${usageStr}`), 0, 0));
					}
					return container;
				}

				// Collapsed view
				let text =
					icon +
					" " +
					theme.fg("toolTitle", theme.bold("chain ")) +
					theme.fg("accent", `${successCount}/${details.results.length} steps`);
				for (const r of details.results) {
					const rIcon = r.exitCode === 0 ? theme.fg("success", "✓") : theme.fg("error", "✗");
					const displayItems = getDisplayItems(r.messages);
					text += `\n\n${theme.fg("muted", `─── Step ${r.step}: `)}${theme.fg("accent", r.agent)} ${rIcon}`;
					if (r.clarification) text += `\n${theme.fg("warning", `Clarification: ${r.clarification.question}`)}`;
					if (displayItems.length === 0) text += `\n${theme.fg("muted", "(no output)")}`;
					else text += `\n${renderDisplayItems(displayItems, 5)}`;
				}
				const usageStr = formatUsageStats(aggregateUsage(details.results));
				if (usageStr) text += `\n\n${theme.fg("dim", `Total: ${usageStr}`)}`;
				text += `\n${theme.fg("muted", "(Ctrl+O to expand)")}`;
				return new Text(text, 0, 0);
			}

			if (details.mode === "parallel") {
				const running = details.results.filter((r) => r.exitCode === -1).length;
				const successCount = details.results.filter((r) => r.exitCode === 0).length;
				const failCount = details.results.filter((r) => r.exitCode > 0).length;
				const isRunning = running > 0;
				const icon = isRunning
					? theme.fg("warning", "⏳")
					: failCount > 0
						? theme.fg("warning", "◐")
						: theme.fg("success", "✓");
				const status = isRunning
					? `${successCount + failCount}/${details.results.length} done, ${running} running`
					: `${successCount}/${details.results.length} tasks`;

				if (expanded && !isRunning) {
					const container = new Container();
					container.addChild(
						new Text(
							`${icon} ${theme.fg("toolTitle", theme.bold("parallel "))}${theme.fg("accent", status)}`,
							0,
							0,
						),
					);

					for (const r of details.results) {
						const rIcon = r.exitCode === 0 ? theme.fg("success", "✓") : theme.fg("error", "✗");
						const displayItems = getDisplayItems(r.messages);
						const finalOutput = getReusableOutput(r);

						container.addChild(new Spacer(1));
						container.addChild(
							new Text(`${theme.fg("muted", "─── ") + theme.fg("accent", r.agent)} ${rIcon}`, 0, 0),
						);
						container.addChild(new Text(theme.fg("muted", "Task: ") + theme.fg("dim", r.task), 0, 0));
						if (r.clarification) container.addChild(new Text(theme.fg("warning", `Clarification: ${r.clarification.question}`), 0, 0));

						// Show tool calls
						for (const item of displayItems) {
							if (item.type === "toolCall") {
								container.addChild(
									new Text(
										theme.fg("muted", "→ ") + formatToolCall(item.name, item.args, theme.fg.bind(theme)),
										0,
										0,
									),
								);
							}
						}

						// Show final output as markdown
						if (finalOutput) {
							container.addChild(new Spacer(1));
							container.addChild(new Markdown(finalOutput.trim(), 0, 0, mdTheme));
						}

						const taskUsage = formatUsageStats(r.usage, r.model);
						if (taskUsage) container.addChild(new Text(theme.fg("dim", taskUsage), 0, 0));
					}

					const usageStr = formatUsageStats(aggregateUsage(details.results));
					if (usageStr) {
						container.addChild(new Spacer(1));
						container.addChild(new Text(theme.fg("dim", `Total: ${usageStr}`), 0, 0));
					}
					return container;
				}

				// Collapsed view (or still running)
				let text = `${icon} ${theme.fg("toolTitle", theme.bold("parallel "))}${theme.fg("accent", status)}`;
				for (const r of details.results) {
					const rIcon =
						r.exitCode === -1
							? theme.fg("warning", "⏳")
							: r.exitCode === 0
								? theme.fg("success", "✓")
								: theme.fg("error", "✗");
					const displayItems = getDisplayItems(r.messages);
					text += `\n\n${theme.fg("muted", "─── ")}${theme.fg("accent", r.agent)} ${rIcon}`;
					if (r.clarification) text += `\n${theme.fg("warning", `Clarification: ${r.clarification.question}`)}`;
					if (displayItems.length === 0)
						text += `\n${theme.fg("muted", r.exitCode === -1 ? "(running...)" : "(no output)")}`;
					else text += `\n${renderDisplayItems(displayItems, 5)}`;
				}
				if (!isRunning) {
					const usageStr = formatUsageStats(aggregateUsage(details.results));
					if (usageStr) text += `\n\n${theme.fg("dim", `Total: ${usageStr}`)}`;
				}
				if (!expanded) text += `\n${theme.fg("muted", "(Ctrl+O to expand)")}`;
				return new Text(text, 0, 0);
			}

			const text = result.content[0];
			return new Text(text?.type === "text" ? text.text : "(no output)", 0, 0);
		},
	});
}
