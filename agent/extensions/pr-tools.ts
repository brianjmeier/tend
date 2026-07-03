import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
import { Type } from "@sinclair/typebox";
import { tokenize } from "./lib/shell-tokenize";

const SCRIPT = join(homedir(), ".config", "opencode", "scripts", "pr-tools.sh");
const WRITE_APPROVAL_ENV = "PI_PR_TOOLS_WRITE_TOKEN";
const MUTATING_COMMANDS = new Set(["create", "review", "comment", "request-review"]);
const MUTATING_THREAD_ACTIONS = new Set(["reply", "resolve", "unresolve"]);
const READONLY_ATTACH_ACTIONS = new Set(["list", "get"]);

type PrToolsPolicyResult =
	| { ok: true; args: string[]; write: boolean }
	| { ok: false; message: string; args: string[]; write: boolean };

function runPrTools(args: string[], cwd: string): Promise<string> {
	return new Promise((resolve, reject) => {
		const child = spawn("bash", [SCRIPT, ...args], {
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
			if (code === 0) resolve(stdout.trim() || stderr.trim());
			else reject(new Error(stderr.trim() || stdout.trim() || `pr-tools exited with ${code}`));
		});
		child.on("error", reject);
	});
}

function stripApprovalToken(args: string[]): { args: string[]; token?: string } {
	const sanitized: string[] = [];
	let token: string | undefined;
	for (let index = 0; index < args.length; index += 1) {
		const arg = args[index];
		if (arg === "--approval-token") {
			token = args[index + 1];
			index += 1;
			continue;
		}
		if (arg.startsWith("--approval-token=")) {
			token = arg.slice("--approval-token=".length);
			continue;
		}
		sanitized.push(arg);
	}
	return { args: sanitized, token };
}

function isMutatingPrToolsCommand(args: string[]): boolean {
	const command = args[0];
	if (!command) return false;
	if (MUTATING_COMMANDS.has(command)) return true;
	if (command === "threads") {
		return MUTATING_THREAD_ACTIONS.has(args[1] ?? "");
	}
	if (command === "attach") {
		const action = args[1];
		return !action || !READONLY_ATTACH_ACTIONS.has(action);
	}
	return false;
}

function authorizePrToolsCommand(args: string[], approvalToken?: string): PrToolsPolicyResult {
	const stripped = stripApprovalToken(args);
	const sanitized = stripped.args;
	const write = isMutatingPrToolsCommand(sanitized);
	if (!write) return { ok: true, args: sanitized, write };

	const expected = process.env[WRITE_APPROVAL_ENV]?.trim();
	const provided = (approvalToken ?? stripped.token ?? "").trim();
	if (!expected) {
		return {
			ok: false,
			args: sanitized,
			write,
			message: `PR write blocked: ${WRITE_APPROVAL_ENV} is not configured for this session.`,
		};
	}
	if (!provided || provided !== expected) {
		return {
			ok: false,
			args: sanitized,
			write,
			message: "PR write blocked: explicit human approval token is required for mutating pr-tools commands.",
		};
	}
	return { ok: true, args: sanitized, write };
}

export default function prTools(pi: ExtensionAPI) {
	pi.registerTool({
		name: "pr-tools",
		label: "PR Tools",
		description: "GitHub PR toolkit backed by ~/.config/opencode/scripts/pr-tools.sh. Read-only commands run directly; create/review/comment/request-review/thread writes/attach writes require an explicit approvalToken matching PI_PR_TOOLS_WRITE_TOKEN.",
		parameters: Type.Object({
			command: Type.String({ description: "The pr-tools command, e.g. 'list --author me --state open' or 'status 42'." }),
			approvalToken: Type.Optional(Type.String({ description: "Explicit human approval token for mutating PR writes. Never needed for read-only commands." })),
		}),
		async execute(_id, params, _signal, _onUpdate, ctx) {
			try {
				const policy = authorizePrToolsCommand(tokenize(params.command, " in pr-tools command"), params.approvalToken);
				if (!policy.ok) {
					return { content: [{ type: "text", text: policy.message }], isError: true, details: { command: policy.args.join(" "), write: policy.write } };
				}
				const output = await runPrTools(policy.args, ctx.cwd);
				return { content: [{ type: "text", text: output || "(no output)" }], details: { command: policy.args.join(" "), write: policy.write } };
			} catch (error) {
				return { content: [{ type: "text", text: error instanceof Error ? error.message : String(error) }], isError: true, details: { command: params.command } };
			}
		},
	});

	pi.registerTool({
		name: "pr-worktree",
		label: "PR Worktree",
		description: "Create, inspect, list, or remove managed PR worktrees through pr-tools worktree.",
		parameters: Type.Object({
			command: Type.String({ description: "Worktree command, e.g. '42', 'list', 'path 42', or 'remove 42 --force'." }),
		}),
		async execute(_id, params, _signal, _onUpdate, ctx) {
			try {
				const output = await runPrTools(["worktree", ...tokenize(params.command, " in pr-tools command")], ctx.cwd);
				return { content: [{ type: "text", text: output || "(no output)" }], details: { command: params.command } };
			} catch (error) {
				return { content: [{ type: "text", text: error instanceof Error ? error.message : String(error) }], isError: true, details: { command: params.command } };
			}
		},
	});
}
