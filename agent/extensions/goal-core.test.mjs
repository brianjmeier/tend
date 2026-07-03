import assert from "node:assert/strict";
import test from "node:test";
import {
	buildSubagentGoalPrompt,
	createGoalRecord,
	formatBudget,
	parseGoalCommand,
	parseTokenBudget,
	recordBlockedAttempt,
	updateGoalUsage,
	validateObjective,
} from "./goal-core.mjs";

test("parses slash goal commands and token budgets", () => {
	assert.deepEqual(parseGoalCommand(""), { kind: "show" });
	assert.deepEqual(parseGoalCommand("pause"), { kind: "pause" });
	assert.deepEqual(parseGoalCommand("edit ship the goal primitive"), {
		kind: "edit",
		objective: "ship the goal primitive",
		tokenBudget: undefined,
	});
	assert.deepEqual(parseGoalCommand("--tokens 125k ship the goal primitive"), {
		kind: "start",
		objective: "ship the goal primitive",
		tokenBudget: 125000,
	});
	assert.equal(parseTokenBudget("1.5m"), 1500000);
	assert.equal(parseTokenBudget("nope"), undefined);
});

test("validates objective shape", () => {
	assert.equal(validateObjective("  ship it  "), undefined);
	assert.match(validateObjective("   "), /Usage/);
});

test("tracks token usage relative to a baseline", () => {
	const goal = createGoalRecord({
		id: "goal-1",
		objective: "finish",
		tokenBudget: 1000,
		baselineTokens: 250,
		now: 1000,
	});
	const updated = updateGoalUsage(goal, 850, 61000);
	assert.equal(updated.tokensUsed, 600);
	assert.equal(updated.timeUsedSeconds, 60);
	assert.equal(formatBudget(updated), "600/1k");
});

test("requires repeated identical blocker attempts before blocked", () => {
	let goal = createGoalRecord({ id: "goal-1", objective: "finish", now: 1000 });
	const first = recordBlockedAttempt(goal, "Waiting on API access", 2000, 3);
	assert.equal(first.blocked, false);
	assert.equal(first.count, 1);
	goal = first.goal;

	const second = recordBlockedAttempt(goal, "waiting   on api access", 3000, 3);
	assert.equal(second.blocked, false);
	assert.equal(second.count, 2);
	goal = second.goal;

	const third = recordBlockedAttempt(goal, "Waiting on API access", 4000, 3);
	assert.equal(third.blocked, true);
	assert.equal(third.goal.status, "blocked");
	assert.equal(third.count, 3);
});

test("builds child goal contract for subagents", () => {
	const prompt = buildSubagentGoalPrompt("Review the patch and report correctness risks.");
	assert.match(prompt, /Child goal:/);
	assert.match(prompt, /create_goal/);
	assert.match(prompt, /update_goal/);
	assert.match(prompt, /Review the patch/);
	assert.equal(buildSubagentGoalPrompt("   "), "");
});
