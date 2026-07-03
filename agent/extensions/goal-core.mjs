export const GOAL_STATE_ENTRY_TYPE = "goal-state";
export const MAX_OBJECTIVE_LENGTH = 4000;
export const DEFAULT_BLOCKED_THRESHOLD = 3;

export function parseGoalCommand(args) {
	const tokens = tokenize(String(args ?? "").trim());
	if (tokens.length === 0) return { kind: "show" };

	const [first, ...rest] = tokens;
	if (first === "pause") return rest.length === 0 ? { kind: "pause" } : "Usage: /goal pause";
	if (first === "resume") return rest.length === 0 ? { kind: "resume" } : "Usage: /goal resume";
	if (first === "clear" || first === "stop") return rest.length === 0 ? { kind: "clear" } : "Usage: /goal clear";
	if (first === "status") return rest.length === 0 ? { kind: "show" } : "Usage: /goal status";
	if (first === "edit") return parseObjective("edit", rest);
	return parseObjective("start", tokens);
}

function parseObjective(kind, tokens) {
	let tokenBudget;
	const objectiveTokens = [...tokens];
	if (objectiveTokens[0] === "--tokens") {
		const rawBudget = objectiveTokens[1];
		if (!rawBudget) return "Usage: /goal --tokens 100k <goal>";
		const parsedBudget = parseTokenBudget(rawBudget);
		if (parsedBudget === undefined) return `Invalid token budget: ${rawBudget}`;
		tokenBudget = parsedBudget;
		objectiveTokens.splice(0, 2);
	}

	if (objectiveTokens.length === 0) {
		return kind === "edit" ? "Usage: /goal edit <goal>" : "Usage: /goal <goal>";
	}
	return { kind, objective: objectiveTokens.join(" "), tokenBudget };
}

export function tokenize(input) {
	const tokens = [];
	let current = "";
	let quote;
	for (const char of input) {
		if (quote) {
			if (char === quote) quote = undefined;
			else current += char;
			continue;
		}
		if (char === '"' || char === "'") {
			quote = char;
			continue;
		}
		if (/\s/.test(char)) {
			if (current) tokens.push(current);
			current = "";
			continue;
		}
		current += char;
	}
	if (current) tokens.push(current);
	return tokens;
}

export function parseTokenBudget(value) {
	const match = /^(\d+(?:\.\d+)?)([km])?$/iu.exec(String(value ?? "").trim());
	if (!match) return undefined;
	const amount = Number(match[1]);
	if (!Number.isFinite(amount) || amount <= 0) return undefined;
	const suffix = match[2]?.toLowerCase();
	const multiplier = suffix === "m" ? 1000000 : suffix === "k" ? 1000 : 1;
	return Math.floor(amount * multiplier);
}

export function validateObjective(objective) {
	const trimmed = String(objective ?? "").trim();
	if (!trimmed) return "Usage: /goal <goal>";
	if (trimmed.length > MAX_OBJECTIVE_LENGTH) {
		return `Goal objective is too long (${trimmed.length}/${MAX_OBJECTIVE_LENGTH} characters). Put long instructions in a file and reference it from /goal instead.`;
	}
	return undefined;
}

export function createGoalRecord({ id, objective, tokenBudget, baselineTokens = 0, now = Date.now(), owner = "agent" }) {
	return {
		id,
		objective: String(objective).trim(),
		status: "active",
		owner,
		startedAt: now,
		updatedAt: now,
		iteration: 0,
		tokenBudget,
		tokensUsed: 0,
		timeUsedSeconds: 0,
		baselineTokens,
	};
}

export function transitionGoal(goal, status, now = Date.now()) {
	return normalizeGoalForBudget({ ...goal, status, updatedAt: now });
}

export function editGoalRecord(goal, objective, tokenBudget, now = Date.now()) {
	return normalizeGoalForBudget({
		...goal,
		objective: String(objective).trim(),
		status: goal.status === "paused" || goal.status === "blocked" ? goal.status : "active",
		tokenBudget: tokenBudget ?? goal.tokenBudget,
		updatedAt: now,
	});
}

export function incrementGoal(goal, now = Date.now()) {
	return { ...goal, iteration: goal.iteration + 1, updatedAt: now };
}

export function updateGoalUsage(goal, totalTokens, now = Date.now()) {
	return {
		...goal,
		tokensUsed: Math.max(0, Math.floor((totalTokens ?? goal.baselineTokens) - goal.baselineTokens)),
		timeUsedSeconds: Math.max(0, Math.floor((now - goal.startedAt) / 1000)),
		updatedAt: now,
	};
}

export function normalizeGoalForBudget(goal) {
	if (goal.status === "active" && goal.tokenBudget !== undefined && goal.tokensUsed >= goal.tokenBudget) {
		return { ...goal, status: "budget_limited" };
	}
	return goal;
}

export function recordBlockedAttempt(goal, reason, now = Date.now(), threshold = DEFAULT_BLOCKED_THRESHOLD) {
	const normalizedReason = normalizeBlocker(reason);
	const previous = goal.blocker?.key === normalizedReason ? goal.blocker.count : 0;
	const count = previous + 1;
	const nextGoal = {
		...goal,
		updatedAt: now,
		blocker: {
			key: normalizedReason,
			reason: String(reason ?? "").trim(),
			count,
			threshold,
			lastAt: now,
		},
	};
	if (count >= threshold) return { goal: { ...nextGoal, status: "blocked" }, blocked: true, count, threshold };
	return { goal: nextGoal, blocked: false, count, threshold };
}

export function normalizeBlocker(reason) {
	return String(reason ?? "")
		.trim()
		.toLowerCase()
		.replace(/\s+/g, " ")
		.slice(0, 240);
}

export function isGoalRecord(value) {
	if (!value || typeof value !== "object" || Array.isArray(value)) return false;
	return (
		typeof value.id === "string" &&
		typeof value.objective === "string" &&
		["active", "paused", "budget_limited", "blocked", "complete"].includes(String(value.status)) &&
		typeof value.startedAt === "number" &&
		typeof value.updatedAt === "number" &&
		typeof value.iteration === "number" &&
		typeof value.tokensUsed === "number" &&
		typeof value.timeUsedSeconds === "number" &&
		typeof value.baselineTokens === "number"
	);
}

export function formatStatus(goal) {
	if (!goal) return undefined;
	if (goal.status === "complete") return " complete";
	if (goal.status === "blocked") return " blocked";
	if (goal.status === "paused") return " paused";
	if (goal.status === "budget_limited") return ` budget ${formatBudget(goal)}`;
	if (goal.tokenBudget !== undefined) return ` active ${formatBudget(goal)}`;
	return ` active ${formatDuration(goal.timeUsedSeconds)}`;
}

export function goalSummary(goal) {
	return [
		`Goal: ${goal.objective}`,
		`Status: ${goal.status}`,
		`Owner: ${goal.owner ?? "agent"}`,
		`Iteration: ${goal.iteration}`,
		`Elapsed: ${formatDuration(goal.timeUsedSeconds)}`,
		`Tokens: ${goal.tokenBudget === undefined ? formatTokenCount(goal.tokensUsed) : formatBudget(goal)}`,
		goal.blocker ? `Blocker: ${goal.blocker.reason} (${goal.blocker.count}/${goal.blocker.threshold})` : undefined,
		`Commands: ${goalCommandHint(goal.status)}`,
	]
		.filter(Boolean)
		.join("\n");
}

function goalCommandHint(status) {
	if (status === "active") return "/goal edit <goal>, /goal pause, /goal clear";
	if (status === "paused" || status === "blocked" || status === "budget_limited") {
		return "/goal edit <goal>, /goal resume, /goal clear";
	}
	return "/goal <goal>";
}

export function formatBudget(goal) {
	return `${formatTokenCount(goal.tokensUsed)}/${formatTokenCount(goal.tokenBudget ?? 0)}`;
}

export function formatDuration(seconds) {
	const value = Math.max(0, Math.floor(seconds || 0));
	if (value < 60) return `${value}s`;
	const minutes = Math.floor(value / 60);
	if (minutes < 60) return `${minutes}m`;
	const hours = Math.floor(minutes / 60);
	return `${hours}h${minutes % 60}m`;
}

export function formatTokenCount(value) {
	const count = Math.max(0, Math.floor(value || 0));
	if (count < 1000) return `${count}`;
	if (count < 1000000) return `${Number.isInteger(count / 1000) ? count / 1000 : (count / 1000).toFixed(1)}k`;
	return `${Number.isInteger(count / 1000000) ? count / 1000000 : (count / 1000000).toFixed(1)}m`;
}

export function buildGoalPrompt(goal) {
	const budgetLine = goal.tokenBudget === undefined ? "" : `\nToken budget: ${formatTokenCount(goal.tokenBudget)}.`;
	return `Goal mode is active.\nComplete this goal fully:\n\n${goalObjectiveBlock(goal.objective)}${budgetLine}\n\n${goalPersistenceRules("this goal")}`;
}

export function buildObjectiveUpdatedPrompt(goal) {
	const budgetLine = goal.tokenBudget === undefined ? "" : `\nToken budget: ${formatBudget(goal)} used.`;
	return `The active /goal objective was updated.\nContinue working toward this goal:\n\n${goalObjectiveBlock(goal.objective)}${budgetLine}\n\n${goalPersistenceRules("the updated goal")}`;
}

export function buildResumePrompt(goal) {
	const budgetLine = goal.tokenBudget === undefined ? "" : `\nToken budget: ${formatBudget(goal)} used.`;
	return `The user explicitly resumed the paused or blocked /goal.\nContinue working toward this goal:\n\n${goalObjectiveBlock(goal.objective)}${budgetLine}\n\n${goalPersistenceRules("this goal")}`;
}

export function buildContinuePrompt(goal, marker) {
	return `Continue the active /goal until it is complete:\n\n${goalObjectiveBlock(goal.objective)}\n\nAutomatic continuation #${goal.iteration}. Current files, command output, tests, and external state are authoritative; re-check them as needed.\n\n${goalPersistenceRules("this goal")}\n\n${continuationMarkerComment(marker)}`;
}

export function buildGoalSystemPrompt(goal) {
	const budgetLine = goal.tokenBudget === undefined ? "" : `\n- Respect the goal token budget (${formatBudget(goal)} used).`;
	return `Active /goal:\n${goalObjectiveBlock(goal.objective)}\n\nGoal-mode rules:\n- Keep going until the active goal is completely resolved end-to-end.\n- Treat the current worktree, command output, tests, and external state as authoritative.\n- Do not redefine the goal into a smaller task; audit every requirement before completion.\n- Do not stop at analysis, a plan, TODO list, partial fixes, or suggested next steps.\n- Autonomously perform implementation and verification with the available tools when they are needed to complete the goal.\n- Agents may create their own goal with create_goal when a goal is not already active.\n- Use update_goal with status complete only after requirement-by-requirement verification.\n- Use update_goal with status blocked only when the same blocker has repeated across the required blocked audit attempts.\n- Persevere through recoverable tool failures by trying reasonable alternatives instead of yielding early.\n- If the goal is not complete at the end of a turn, expect an automatic continuation and keep working from where you left off.${budgetLine}`;
}

export function buildSubagentGoalPrompt(goal) {
	if (!goal || !String(goal).trim()) return "";
	return [
		"Child goal:",
		goalObjectiveBlock(goal),
		"",
		"Child goal-mode contract:",
		"- Treat the child goal as your owned objective for this subagent session.",
		"- If a create_goal tool is available, call it near the start with this child goal.",
		"- Do not shrink the child goal into a smaller task without saying why it is blocked.",
		"- Verify the child goal requirement by requirement before reporting completion.",
		"- If update_goal is available, call it with status complete only after verification, or blocked only after the same blocker has repeated.",
	].join("\n");
}

function goalPersistenceRules(goalLabel) {
	return `Keep going until ${goalLabel} is completely resolved end-to-end. Do not redefine ${goalLabel} into a smaller task. Do not stop at analysis, a plan, TODO list, partial fixes, or suggested next steps. Autonomously perform implementation and verification with the available tools when they are needed. Treat the current worktree, command output, tests, and external state as authoritative. If a tool call fails, try reasonable alternatives instead of yielding early. Before calling update_goal with status complete, audit ${goalLabel} requirement by requirement against the verified current state.`;
}

function goalObjectiveBlock(objective) {
	return `\`\`\`text\n${String(objective).replace(/```/g, "` ` `")}\n\`\`\``;
}

export function continuationMarker(goal) {
	return `${goal.id}:${goal.iteration}`;
}

export function continuationMarkerComment(marker) {
	return `<!-- pi-goal-continuation:${marker} -->`;
}

export function extractContinuationMarker(prompt) {
	const match = /<!--\s*pi-goal-continuation:([^>]+)\s*-->/u.exec(String(prompt ?? ""));
	return match?.[1]?.trim();
}
