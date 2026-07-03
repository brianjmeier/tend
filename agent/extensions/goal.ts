import { randomUUID } from "node:crypto";
import type { ExtensionAPI, ExtensionCommandContext, ExtensionContext } from "@mariozechner/pi-coding-agent";
import { Type } from "@sinclair/typebox";
import {
	GOAL_STATE_ENTRY_TYPE,
	buildContinuePrompt,
	buildGoalPrompt,
	buildGoalSystemPrompt,
	buildObjectiveUpdatedPrompt,
	buildResumePrompt,
	continuationMarker,
	createGoalRecord,
	editGoalRecord,
	extractContinuationMarker,
	formatStatus,
	goalSummary,
	incrementGoal,
	isGoalRecord,
	normalizeGoalForBudget,
	parseGoalCommand,
	recordBlockedAttempt,
	transitionGoal,
	updateGoalUsage,
	validateObjective,
} from "./goal-core.mjs";

declare const setTimeout: (handler: () => void, timeout: number) => unknown;
declare const clearTimeout: (handle: unknown) => void;

type GoalStatus = "active" | "paused" | "budget_limited" | "blocked" | "complete";

interface GoalRecord {
	id: string;
	objective: string;
	status: GoalStatus;
	owner?: "agent" | "user";
	startedAt: number;
	updatedAt: number;
	iteration: number;
	tokenBudget?: number;
	tokensUsed: number;
	timeUsedSeconds: number;
	baselineTokens: number;
	blocker?: {
		key: string;
		reason: string;
		count: number;
		threshold: number;
		lastAt: number;
	};
	completionSummary?: string;
}

interface GoalCreateParams {
	objective?: string;
	tokenBudget?: number;
	replace?: boolean;
}

interface GoalGetParams {
	verbose?: boolean;
}

interface GoalUpdateParams {
	status?: "complete" | "blocked";
	summary?: string;
	reason?: string;
}

const CONTINUATION_DELAY_MS = 250;
const BLOCKED_THRESHOLD = 3;

export default function (pi: ExtensionAPI) {
	let activeGoal: GoalRecord | undefined;
	let pendingContinuation: unknown;
	let pendingMarker: string | undefined;

	const loadGoalFromSession = (ctx: ExtensionContext): GoalRecord | undefined => {
		let latest: GoalRecord | null | undefined;
		for (const entry of ctx.sessionManager.getBranch()) {
			if (entry.type !== "custom" || entry.customType !== GOAL_STATE_ENTRY_TYPE) continue;
			const value = entry.data;
			if (value === null) latest = null;
			else if (isGoalRecord(value)) latest = value as GoalRecord;
		}
		return latest ?? undefined;
	};

	const persistGoal = (goal: GoalRecord | null | undefined) => {
		pi.appendEntry<GoalRecord | null>(GOAL_STATE_ENTRY_TYPE, goal ?? null);
	};

	const updateStatusline = (goal: GoalRecord | undefined = activeGoal) => {
		(pi as unknown as { setStatus?: (key: string, value: string) => void }).setStatus?.("goal", formatStatus(goal) ?? "");
	};

	const notify = (ctx: ExtensionContext | undefined, message: string, level: "info" | "success" | "warning" | "error" = "info") => {
		if (ctx?.hasUI) ctx.ui.notify(message, level);
	};

	const clearContinuation = () => {
		if (pendingContinuation) clearTimeout(pendingContinuation);
		pendingContinuation = undefined;
		pendingMarker = undefined;
	};

	const setActiveGoal = (goal: GoalRecord | undefined, persist = true) => {
		activeGoal = goal;
		updateStatusline();
		if (persist) persistGoal(goal ?? null);
	};

	const totalTokens = (ctx: ExtensionContext): number => {
		let total = 0;
		for (const entry of ctx.sessionManager.getBranch()) {
			const maybeMessage = (entry as { message?: unknown }).message;
			if (!maybeMessage || typeof maybeMessage !== "object") continue;
			const usage = (maybeMessage as { usage?: Record<string, unknown> }).usage;
			if (!usage) continue;
			total += usageTokenTotal(usage);
		}
		return total;
	};

	const refreshUsage = (ctx: ExtensionContext, goal: GoalRecord): GoalRecord => {
		return normalizeGoalForBudget(updateGoalUsage(goal, totalTokens(ctx), Date.now())) as GoalRecord;
	};

	const startGoal = (ctx: ExtensionContext, objective: string, tokenBudget: number | undefined, owner: "agent" | "user", replace = false) => {
		const validation = validateObjective(objective);
		if (validation) return { error: validation };
		if (activeGoal && activeGoal.status !== "complete" && !replace) {
			return { error: "A goal is already active. Use /goal clear first, /goal edit <goal>, or create_goal({ replace: true, ... })." };
		}
		clearContinuation();
		const goal = createGoalRecord({
			id: randomUUID(),
			objective,
			tokenBudget,
			baselineTokens: totalTokens(ctx),
			owner,
			now: Date.now(),
		}) as GoalRecord;
		setActiveGoal(goal);
		notify(ctx, "Goal started.", "success");
		return { goal };
	};

	const finishGoal = (ctx: ExtensionContext, summary: string | undefined) => {
		if (!activeGoal) return { error: "No active goal." };
		const finished = {
			...transitionGoal(refreshUsage(ctx, activeGoal), "complete", Date.now()),
			completionSummary: summary?.trim() || undefined,
		} as GoalRecord;
		clearContinuation();
		persistGoal(finished);
		activeGoal = undefined;
		updateStatusline();
		persistGoal(null);
		notify(ctx, "Goal complete.", "success");
		return { goal: finished };
	};

	const blockGoal = (ctx: ExtensionContext, reason: string | undefined) => {
		if (!activeGoal) return { error: "No active goal." };
		const trimmedReason = reason?.trim();
		if (!trimmedReason) return { error: "Blocked goals require a reason." };
		const result = recordBlockedAttempt(refreshUsage(ctx, activeGoal), trimmedReason, Date.now(), BLOCKED_THRESHOLD);
		setActiveGoal(result.goal as GoalRecord);
		if (!result.blocked) {
			return {
				goal: result.goal as GoalRecord,
				blocked: false,
				message: `Blocked audit ${result.count}/${result.threshold} recorded for the same blocker. Continue working; the goal remains active until the same blocker repeats ${result.threshold} times.`,
			};
		}
		clearContinuation();
		notify(ctx, "Goal blocked.", "warning");
		return { goal: result.goal as GoalRecord, blocked: true };
	};

	const sendFollowUp = (ctx: ExtensionContext, prompt: string, marker?: string) => {
		clearContinuation();
		pendingMarker = marker;
		pendingContinuation = setTimeout(() => {
			if (!activeGoal || activeGoal.status !== "active") return;
			const pendingMessages = ctx.sessionManager.hasPendingMessages?.() ?? false;
			if (pendingMessages) return;
			pi.sendUserMessage(prompt, { deliverAs: "followUp" });
			pendingContinuation = undefined;
		}, CONTINUATION_DELAY_MS);
	};

	const maybeContinue = (ctx: ExtensionContext) => {
		if (!activeGoal || activeGoal.status !== "active") return;
		activeGoal = refreshUsage(ctx, activeGoal);
		if (activeGoal.status !== "active") {
			setActiveGoal(activeGoal);
			notify(ctx, "Goal token budget reached; use /goal resume or /goal clear.", "warning");
			return;
		}
		activeGoal = incrementGoal(activeGoal, Date.now()) as GoalRecord;
		setActiveGoal(activeGoal);
		const marker = continuationMarker(activeGoal);
		sendFollowUp(ctx, buildContinuePrompt(activeGoal, marker), marker);
	};

	const hasUserQueuedInput = (ctx: ExtensionContext) => ctx.sessionManager.hasPendingMessages?.() ?? false;

	pi.on("session_start", async (_event, ctx) => {
		clearContinuation();
		activeGoal = loadGoalFromSession(ctx);
		updateStatusline();
	});

	pi.on("session_tree", async (_event, ctx) => {
		activeGoal = loadGoalFromSession(ctx);
		updateStatusline();
	});

	pi.on("input", async (event: unknown) => {
		const text = typeof event === "string" ? event : (event as { text?: string })?.text;
		const marker = extractContinuationMarker(text);
		if (marker && marker === pendingMarker) {
			return { action: "continue" };
		}
		clearContinuation();
		return { action: "continue" };
	});

	pi.on("before_agent_start", async (event, ctx) => {
		if (!activeGoal || activeGoal.status !== "active") return;
		const prompt = buildGoalSystemPrompt(refreshUsage(ctx, activeGoal));
		const existing = (event as { systemPrompt?: string })?.systemPrompt ?? "";
		return { systemPrompt: `${existing}\n\n${prompt}` };
	});

	pi.on("agent_end", async (event, ctx) => {
		if (!activeGoal) return;
		activeGoal = refreshUsage(ctx, activeGoal);
		const stopReason = finalStopReason(event);
		if (stopReason === "aborted" || stopReason === "error") {
			setActiveGoal(transitionGoal(activeGoal, "paused", Date.now()) as GoalRecord);
			notify(ctx, `Goal paused after ${stopReason}. Use /goal resume to continue.`, "warning");
			return;
		}
		if (activeGoal.status !== "active") {
			setActiveGoal(activeGoal);
			return;
		}
		if (hasUserQueuedInput(ctx)) {
			setActiveGoal(activeGoal);
			return;
		}
		maybeContinue(ctx);
	});

	pi.on("session_shutdown", async () => {
		clearContinuation();
		if (activeGoal) persistGoal(activeGoal);
	});

	pi.registerCommand("goal", {
		description: "Manage a Codex-style session goal. Usage: /goal <goal>, /goal --tokens 100k <goal>, /goal status, /goal edit <goal>, /goal pause, /goal resume, /goal clear.",
		handler: async (args: string, ctx: ExtensionCommandContext) => {
			const command = parseGoalCommand(args);
			if (typeof command === "string") return command;
			const runtimeCtx = ctx as ExtensionContext;
			if (command.kind === "show") return activeGoal ? goalSummary(refreshUsage(runtimeCtx, activeGoal)) : "No active goal.";
			if (command.kind === "pause") {
				if (!activeGoal) return "No active goal.";
				setActiveGoal(transitionGoal(refreshUsage(runtimeCtx, activeGoal), "paused", Date.now()) as GoalRecord);
				clearContinuation();
				return "Goal paused. Use /goal resume to continue.";
			}
			if (command.kind === "resume") {
				if (!activeGoal) return "No active goal.";
				if (activeGoal.status === "complete") return "Goal is already complete.";
				const goal = transitionGoal(refreshUsage(runtimeCtx, activeGoal), "active", Date.now()) as GoalRecord;
				setActiveGoal(goal);
				pi.sendUserMessage(buildResumePrompt(goal), { deliverAs: "followUp" });
				return "Goal resumed.";
			}
			if (command.kind === "clear") {
				if (!activeGoal) return "No active goal.";
				clearContinuation();
				setActiveGoal(undefined);
				return "Goal cleared.";
			}
			if (command.kind === "edit") {
				if (!activeGoal) return "No active goal to edit. Use /goal <goal> to start one.";
				const validation = validateObjective(command.objective);
				if (validation) return validation;
				const goal = editGoalRecord(activeGoal, command.objective, command.tokenBudget, Date.now()) as GoalRecord;
				setActiveGoal(goal);
				pi.sendUserMessage(buildObjectiveUpdatedPrompt(goal), { deliverAs: "followUp" });
				return "Goal updated.";
			}
			if (activeGoal && activeGoal.status !== "complete") {
				if (!runtimeCtx.hasUI) return "A goal is already active. Use /goal edit <goal> or /goal clear first.";
				const ok = await runtimeCtx.ui.confirm(
					"Replace active goal?",
					`${goalSummary(refreshUsage(runtimeCtx, activeGoal))}\n\nReplace it with:\n${command.objective}`,
				);
				if (!ok) return "Canceled.";
			}
			const result = startGoal(runtimeCtx, command.objective, command.tokenBudget, "user", true);
			if (result.error) return result.error;
			pi.sendUserMessage(buildGoalPrompt(result.goal as GoalRecord), { deliverAs: "followUp" });
			return "Goal started.";
		},
	});

	pi.registerTool({
		name: "create_goal",
		label: "Create Goal",
		description: "Create a Codex-style goal for this Pi session. Agents can call this to set their own goal before doing multi-turn work.",
		parameters: Type.Object({
			objective: Type.String({ description: "The concrete objective to pursue until verified complete." }),
			tokenBudget: Type.Optional(Type.Number({ minimum: 1, description: "Optional token budget for this goal." })),
			replace: Type.Optional(Type.Boolean({ description: "Replace an unfinished existing goal. Default: false." })),
		}),
		async execute(_toolCallId, params: GoalCreateParams, _signal, _onUpdate, ctx) {
			const result = startGoal(ctx, params.objective ?? "", params.tokenBudget, "agent", params.replace ?? false);
			if (result.error) return toolError(result.error);
			return {
				content: [{ type: "text", text: `Goal created.\n\n${goalSummary(result.goal as GoalRecord)}` }],
				details: { goal: result.goal },
			};
		},
	});

	pi.registerTool({
		name: "get_goal",
		label: "Get Goal",
		description: "Inspect the current Pi session goal, including status, elapsed time, token budget, and blocker audit state.",
		parameters: Type.Object({
			verbose: Type.Optional(Type.Boolean({ description: "Return the full goal record in details. Default: true." })),
		}),
		async execute(_toolCallId, _params: GoalGetParams, _signal, _onUpdate, ctx) {
			if (!activeGoal) return { content: [{ type: "text", text: "No active goal." }], details: { goal: null } };
			const goal = refreshUsage(ctx, activeGoal);
			activeGoal = goal;
			updateStatusline();
			return { content: [{ type: "text", text: goalSummary(goal) }], details: { goal } };
		},
	});

	pi.registerTool({
		name: "update_goal",
		label: "Update Goal",
		description: "Mark the active goal complete after verification, or record a repeated blocker. Blocked status is accepted only after the same blocker repeats three times.",
		parameters: Type.Object({
			status: Type.Union([Type.Literal("complete"), Type.Literal("blocked")], { description: "Goal lifecycle update." }),
			summary: Type.Optional(Type.String({ description: "Verification summary when completing the goal." })),
			reason: Type.Optional(Type.String({ description: "Required when status is blocked. Describe the concrete blocker." })),
		}),
		async execute(_toolCallId, params: GoalUpdateParams, _signal, _onUpdate, ctx) {
			if (params.status === "complete") {
				const result = finishGoal(ctx, params.summary);
				if (result.error) return toolError(result.error);
				return {
					content: [{ type: "text", text: `Goal complete.\n\n${goalSummary(result.goal as GoalRecord)}` }],
					details: { goal: result.goal },
					terminate: true,
				};
			}
			if (params.status === "blocked") {
				const result = blockGoal(ctx, params.reason);
				if (result.error) return toolError(result.error);
				if (!result.blocked) {
					return {
						content: [{ type: "text", text: result.message ?? goalSummary(result.goal as GoalRecord) }],
						details: { goal: result.goal, blocked: false },
					};
				}
				return {
					content: [{ type: "text", text: `Goal blocked.\n\n${goalSummary(result.goal as GoalRecord)}` }],
					details: { goal: result.goal, blocked: true },
					terminate: true,
				};
			}
			return toolError("status must be complete or blocked.");
		},
	});

	updateStatusline();
}

function numberValue(value: unknown): number {
	return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function usageTokenTotal(usage: Record<string, unknown>): number {
	const modernTotal = numberValue(usage.inputTokens) + numberValue(usage.outputTokens) + numberValue(usage.cachedInputTokens);
	if (modernTotal > 0) return modernTotal;
	return numberValue(usage.input) + numberValue(usage.output) + numberValue(usage.cacheRead) + numberValue(usage.cacheWrite);
}

function finalStopReason(event: unknown): string | undefined {
	if (!event || typeof event !== "object") return undefined;
	const message = (event as { message?: unknown }).message;
	if (message && typeof message === "object") return (message as { stopReason?: string }).stopReason;
	return (event as { stopReason?: string }).stopReason;
}

function toolError(message: string) {
	return { content: [{ type: "text", text: message }], isError: true, details: { error: message } };
}
