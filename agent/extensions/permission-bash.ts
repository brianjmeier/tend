import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
import { createBashTool, getAgentDir } from "@mariozechner/pi-coding-agent";

type PermissionAction = "allow" | "deny";
type PermissionDecisionAction = PermissionAction | "check";

interface PermissionProfile {
	mode?: "merge" | "replace";
	reviewer?: {
		agent?: string;
		model?: string;
		thinking?: "off" | "minimal" | "low" | "medium" | "high" | "xhigh";
	};
	bash?: Partial<Record<PermissionAction, string[]>>;
}

interface PermissionDecision {
	action: PermissionDecisionAction;
	pattern?: string;
	reason?: string;
}

const FALLBACK_PROFILE: PermissionProfile = {
	bash: {
		allow: ["git", "git *", "pwd", "ls*", "cat*", "rg*", "grep*", "find*", "sed*", "awk*", "jq*", "bun*", "bunx*"],
		deny: ["rm -rf /*", "rm -rf /", "git push --force*", "git reset --hard*", "git clean -f*", "curl -X POST*", "curl -X DELETE*"],
	},
};

const MAX_TRANSCRIPT_CHARS = 20_000;
const MAX_TRANSCRIPT_ENTRIES = 60;
const MAX_ENTRY_CHARS = 2_000;
const RUN_PROFILE_ENV = "PI_PERMISSION_PROFILE_PATH";

function normalizeCommand(command: string): string {
	return command.replace(/\s+/g, " ").trim();
}

function readJsonFile(filePath: string): Partial<PermissionProfile> {
	if (!existsSync(filePath)) return {};
	try {
		return JSON.parse(readFileSync(filePath, "utf8")) as Partial<PermissionProfile>;
	} catch {
		return {};
	}
}

function mergeProfiles(base: PermissionProfile, override: Partial<PermissionProfile>): PermissionProfile {
	if (override.mode === "replace") {
		return {
			mode: "replace",
			reviewer: { ...base.reviewer, ...override.reviewer },
			bash: {
				allow: [...(override.bash?.allow ?? [])],
				deny: [...(override.bash?.deny ?? [])],
			},
		};
	}
	return {
		mode: override.mode ?? base.mode,
		reviewer: { ...base.reviewer, ...override.reviewer },
		bash: {
			allow: [...(base.bash?.allow ?? []), ...(override.bash?.allow ?? [])],
			deny: [...(base.bash?.deny ?? []), ...(override.bash?.deny ?? [])],
		},
	};
}

function loadProfile(cwd: string): PermissionProfile {
	const globalProfile = readJsonFile(join(getAgentDir(), "permissions.json"));
	const projectProfile = readJsonFile(join(cwd, ".pi", "permissions.json"));
	const runProfilePath = process.env[RUN_PROFILE_ENV];
	const runProfile = runProfilePath ? readJsonFile(runProfilePath) : {};
	return mergeProfiles(mergeProfiles(mergeProfiles(FALLBACK_PROFILE, globalProfile), projectProfile), runProfile);
}

function globToRegex(pattern: string): RegExp {
	const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
	return new RegExp(`^${escaped}$`);
}

function specificity(pattern: string): number {
	return pattern.replace(/\*/g, "").length + (pattern.includes("*") ? 0 : 10000);
}

function classify(profile: PermissionProfile, command: string): PermissionDecision {
	const normalized = normalizeCommand(command);
	const matches: Array<{ action: PermissionAction; pattern: string; score: number }> = [];
	for (const action of ["allow", "deny"] as PermissionAction[]) {
		for (const pattern of profile.bash?.[action] ?? []) {
			if (globToRegex(pattern).test(normalized)) {
				matches.push({ action, pattern, score: specificity(pattern) });
			}
		}
	}
	if (matches.length === 0) return { action: "check", reason: "No allow or deny rule matched." };
	matches.sort((a, b) => b.score - a.score || actionPriority(b.action) - actionPriority(a.action));
	return matches[0];
}

function actionPriority(action: PermissionAction): number {
	switch (action) {
		case "deny":
			return 2;
		case "allow":
			return 1;
	}
}

function truncateText(text: string, maxChars: number): string {
	if (text.length <= maxChars) return text;
	const keep = Math.max(0, maxChars - 80);
	const head = text.slice(0, Math.ceil(keep / 2));
	const tail = text.slice(-Math.floor(keep / 2));
	return `${head}\n[... omitted ${text.length - keep} chars ...]\n${tail}`;
}

function contentToText(content: unknown): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	const parts: string[] = [];
	for (const part of content as any[]) {
		if (!part || typeof part !== "object") continue;
		if (part.type === "text" && typeof part.text === "string") parts.push(part.text);
		else if (part.type === "toolCall") {
			const args = typeof part.arguments === "string" ? part.arguments : JSON.stringify(part.arguments ?? {});
			parts.push(`[tool call: ${part.name ?? "unknown"} ${truncateText(args, 500)}]`);
		}
	}
	return parts.join("\n");
}

function buildChatTranscript(ctx: any): string {
	const entries = typeof ctx.sessionManager?.getBranch === "function"
		? (ctx.sessionManager.getBranch() as any[])
		: ((ctx.sessionManager?.getEntries?.() as any[]) ?? []);
	const rendered: string[] = [];
	for (const entry of entries) {
		if (entry.type === "message" && entry.message?.role) {
			const text = contentToText(entry.message.content);
			if (text.trim()) rendered.push(`[${entry.message.role}] ${truncateText(text.trim(), MAX_ENTRY_CHARS)}`);
		} else if (entry.type === "custom_message") {
			const text = contentToText(entry.content);
			if (text.trim()) rendered.push(`[context] ${truncateText(text.trim(), MAX_ENTRY_CHARS)}`);
		} else if (entry.type === "compaction" && typeof entry.summary === "string") {
			rendered.push(`[summary] ${truncateText(entry.summary.trim(), MAX_ENTRY_CHARS)}`);
		} else if (entry.type === "branch_summary" && typeof entry.summary === "string") {
			rendered.push(`[branch summary] ${truncateText(entry.summary.trim(), MAX_ENTRY_CHARS)}`);
		}
	}
	const recent = rendered.slice(-MAX_TRANSCRIPT_ENTRIES);
	return truncateText(recent.join("\n\n"), MAX_TRANSCRIPT_CHARS);
}

function prependPermissionReason(result: any, reason: string, command: string): any {
	const prelude = `PERMISSION_CHECK_ALLOWED\nCommand: ${command}\nReason: ${reason}\n\n`;
	return {
		...result,
		content: [{ type: "text", text: prelude }, ...(result.content ?? [])],
		details: { ...(result.details ?? {}), permission: { action: "allow", reason, command, source: "checker" } },
	};
}

function parseReviewerDecision(output: string): { decision: "allow" | "deny"; reason: string } {
	const match = output.match(/\{[\s\S]*\}/);
	if (!match) return { decision: "deny", reason: "Permission checker did not return JSON." };
	try {
		const parsed = JSON.parse(match[0]) as { decision?: string; reason?: string };
		if (parsed.decision === "allow" || parsed.decision === "deny") {
			return { decision: parsed.decision, reason: parsed.reason || "No reason supplied." };
		}
		if (parsed.decision === "approve") {
			return { decision: "allow", reason: parsed.reason || "No reason supplied." };
		}
	} catch {
		// fall through
	}
	return { decision: "deny", reason: "Permission checker returned an invalid decision." };
}

async function runPermissionReviewer(profile: PermissionProfile, command: string, cwd: string, chatTranscript: string): Promise<{ decision: "allow" | "deny"; reason: string }> {
	const agentName = profile.reviewer?.agent ?? "permission-reviewer";
	const reviewerPath = join(getAgentDir(), "agents", `${agentName}.md`);
	const args = ["--mode", "json", "-p", "--no-session", "--no-tools"];
	if (profile.reviewer?.model) args.push("--model", profile.reviewer.model);
	if (profile.reviewer?.thinking) args.push("--thinking", profile.reviewer.thinking);
	if (existsSync(reviewerPath)) args.push("--append-system-prompt", reviewerPath);
	args.push(
		[
			"Review this bash permission request.",
			`Working directory: ${cwd}`,
			`Command: ${command}`,
			"",
			"Chat transcript available to the checker:",
			">>> CHAT TRANSCRIPT START",
			chatTranscript || "(empty)",
			">>> CHAT TRANSCRIPT END",
			"",
			"Return only the required JSON object.",
		].join("\n"),
	);

	return new Promise((resolve) => {
		const child = spawn(process.execPath, [process.argv[1], ...args], {
			cwd,
			shell: false,
			stdio: ["ignore", "pipe", "pipe"],
			env: { ...process.env },
		});
		let output = "";
		let stderr = "";
		child.stdout.on("data", (data) => {
			for (const line of data.toString().split("\n")) {
				if (!line.trim()) continue;
				try {
					const event = JSON.parse(line) as any;
					if (event.type === "message_end" && event.message?.role === "assistant") {
						for (const part of event.message.content ?? []) {
							if (part.type === "text") output += `${part.text}\n`;
						}
					}
				} catch {
					// Ignore non-JSON streaming noise.
				}
			}
		});
		child.stderr.on("data", (data) => {
			stderr += data.toString();
		});
		child.on("close", () => {
			const parsed = parseReviewerDecision(output);
			if (parsed.decision === "deny" && stderr.trim()) {
				resolve({ decision: "deny", reason: `${parsed.reason} ${stderr.trim()}`.trim() });
			} else {
				resolve(parsed);
			}
		});
		child.on("error", (error) => {
			resolve({ decision: "deny", reason: error.message });
		});
	});
}

export default function permissionBash(pi: ExtensionAPI) {
	const localCwd = process.cwd();
	const localBash = createBashTool(localCwd);
	let blockedThisTurn = false;

	pi.registerTool({
		...localBash,
		label: "bash (permissioned)",
		async execute(id, params, signal, onUpdate, ctx) {
			const command = normalizeCommand(params.command);
			if (blockedThisTurn) {
				return {
					content: [{ type: "text", text: "PERMISSION_BLOCK\nA bash command was already blocked this turn. Stop and ask the user before trying variants." }],
					isError: false,
					details: { repeatedPermissionBlock: true },
				};
			}

			const profile = loadProfile(ctx.cwd);
			const initialDecision = classify(profile, command);
			const action = initialDecision.action;
			const reason = initialDecision.reason || (initialDecision.pattern ? `Matched ${initialDecision.pattern}` : "Permission profile decision.");

			if (action === "allow") return localBash.execute(id, params, signal, onUpdate, ctx);
			if (action === "deny") {
				blockedThisTurn = true;
				return {
					content: [{ type: "text", text: `PERMISSION_DENIED\nCommand: ${command}\nReason: ${reason}` }],
					isError: false,
					details: { permission: { action, reason, command } },
				};
			}

			const reviewed = await runPermissionReviewer(profile, command, ctx.cwd, buildChatTranscript(ctx));
			if (reviewed.decision === "allow") {
				const result = await localBash.execute(id, params, signal, onUpdate, ctx);
				return prependPermissionReason(result, reviewed.reason, command);
			}
			blockedThisTurn = true;
			return {
				content: [{ type: "text", text: `PERMISSION_DENIED\nCommand: ${command}\nChecker: deny\nReason: ${reviewed.reason}` }],
				isError: false,
				details: { permission: { action: "deny", reason: reviewed.reason, command, source: "checker" } },
			};
		},
	});

	pi.on("agent_start", () => {
		blockedThisTurn = false;
	});

	pi.registerCommand("permissions", {
		description: "Show the active bash permission profile",
		handler: async (_args, ctx) => {
			const profile = loadProfile(ctx.cwd);
			ctx.ui.notify(JSON.stringify(profile, null, 2), "info");
		},
	});
}
