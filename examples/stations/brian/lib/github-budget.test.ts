import { describe, expect, test } from "bun:test";

import { budgetedRunner, createRateLimitGate } from "./github-budget";
import type { ManagedCommandResult, ManagedCommandRunner } from "./managed-command";

const answer = (exitCode: number, stderr = "", stdout = ""): ManagedCommandResult => ({ exitCode, stdout, stderr }) as ManagedCommandResult;

describe("a budgeted read", () => {
	test("an empty body from GitHub's GraphQL wall is asked again, as any transient failure is", async () => {
		const answers = [answer(1, "unexpected end of JSON input"), answer(0, "", '{"data":{}}')];
		const runs: number[] = [];
		const runner: ManagedCommandRunner = { run: async (_argv, options) => { runs.push(options?.timeoutMs ?? 0); return answers.shift()!; } };
		const budgeted = budgetedRunner(runner, { gate: createRateLimitGate({ now: () => 0, random: () => 0 }), now: () => 0, warn: () => {}, sleep: async () => {} });
		const result = await budgeted.run(["gh", "api", "graphql", "-f", "query=query { viewer { login } }"], { timeoutMs: 15_000 });
		expect(result.exitCode).toBe(0);
		expect(runs).toEqual([15_000, 30_000]);
	});

	test("a refusal is logged once with GitHub's own words and rests until its Retry-After", async () => {
		const warned: string[] = [];
		const gate = createRateLimitGate({ now: () => 0, random: () => 0 });
		const runner: ManagedCommandRunner = { run: async () => answer(1, "gh: You have exceeded a secondary rate limit. Retry after 90 seconds\nextra") };
		const budgeted = budgetedRunner(runner, { gate, now: () => 0, warn: (line) => warned.push(line), sleep: async () => {} });
		await expect(budgeted.run(["gh", "api", "graphql"], {})).rejects.toThrow("resting");
		await expect(budgeted.run(["gh", "api", "graphql"], {})).rejects.toThrow("resting");
		expect(gate.restingUntil()).toBe(90_000);
		expect(warned).toEqual(["[github-budget] GitHub refused `gh api graphql`: gh: You have exceeded a secondary rate limit. Retry after 90 seconds"]);
	});

	test("a refusal asking for minutes rests minutes, not seconds, and a bare number is read only as the Retry-After header", async () => {
		const restOf = async (stderr: string) => {
			const gate = createRateLimitGate({ now: () => 0, random: () => 0 });
			const runner: ManagedCommandRunner = { run: async () => answer(1, stderr) };
			const budgeted = budgetedRunner(runner, { gate, now: () => 0, warn: () => {}, sleep: async () => {} });
			await budgeted.run(["gh", "api", "graphql"], {}).catch(() => {});
			return gate.restingUntil();
		};
		expect(await restOf("secondary rate limit. retry after 5 minutes")).toBe(300_000);
		expect(await restOf("secondary rate limit. Retry-After: 45")).toBe(45_000);
		expect(await restOf("secondary rate limit. retry after 7")).toBe(300_000);
	});
});

const timingOut = (answers: (ManagedCommandResult | "timeout")[]) => {
	const runs: number[] = [];
	const runner: ManagedCommandRunner = {
		run: async (argv, options) => {
			runs.push(options?.timeoutMs ?? 0);
			const next = answers.shift() ?? "timeout";
			if (next === "timeout") throw new Error(`${argv[0]} timed out after ${options?.timeoutMs}ms.`);
			return next;
		},
	};
	const budgeted = budgetedRunner(runner, { gate: createRateLimitGate({ now: () => 0, random: () => 0 }), now: () => 0, warn: () => {}, sleep: async () => {} });
	return { runs, budgeted };
};

describe("a budgeted write", () => {
	test("turning auto-merge on is asked again with a longer wait when GitHub is slow, because a second ask cannot double it", async () => {
		const { runs, budgeted } = timingOut(["timeout", answer(0)]);
		const result = await budgeted.run(["gh", "pr", "merge", "1", "--repo", "o/r", "--auto"], { timeoutMs: 15_000 });
		expect(result.exitCode).toBe(0);
		expect(runs).toEqual([15_000, 30_000]);
	});

	test.each([
		[["gh", "pr", "merge", "1", "--disable-auto"]],
		[["gh", "pr", "ready", "1"]],
		[["gh", "pr", "ready", "1", "--undo"]],
		[["gh", "pr", "update-branch", "1", "--rebase"]],
		[["gh", "pr", "edit", "1", "--add-label", "x", "--remove-label", "y"]],
		[["gh", "api", "-X", "PATCH", "repos/o/r/pulls/1", "-f", "body=b"]],
		[["gh", "api", "-X", "PATCH", "repos/o/r/issues/comments/5", "-f", "body=b"]],
		[["gh", "api", "-X", "PUT", "repos/o/r/pulls/1/reviews/9/dismissals", "-f", "message=m"]],
		[["gh", "api", "graphql", "-f", "query=mutation { a: enablePullRequestAutoMerge(input: { pullRequestId: \"x\" }) { clientMutationId } b: addLabelsToLabelable(input: { labelableId: \"y\", labelIds: [] }) { clientMutationId } }"]],
	])("%p is asked again after a timeout", async (argv) => {
		const { runs, budgeted } = timingOut(["timeout", answer(0)]);
		await budgeted.run(argv, { timeoutMs: 15_000 });
		expect(runs).toHaveLength(2);
	});

	test.each([
		[["gh", "pr", "merge", "1", "--squash"]],
		[["gh", "pr", "comment", "1", "--body", "b"]],
		[["gh", "api", "-X", "POST", "repos/o/r/pulls/1/reviews", "-f", "body=b"]],
		[["gh", "api", "-X", "POST", "repos/o/r/issues/1/comments", "-f", "body=b"]],
		[["gh", "api", "graphql", "-f", "query=mutation { addPullRequestReview(input: { pullRequestId: \"x\" }) { clientMutationId } }"]],
	])("%p is not asked blindly again, since a second ask could post twice", async (argv) => {
		const { runs, budgeted } = timingOut(["timeout", answer(0)]);
		await expect(budgeted.run(argv, { timeoutMs: 15_000 })).rejects.toThrow("timed out after 15000ms");
		expect(runs).toHaveLength(1);
	});

	test("a write that is slow every time fails once, naming how many times it timed out", async () => {
		const { runs, budgeted } = timingOut([]);
		await expect(budgeted.run(["gh", "pr", "merge", "1", "--auto"], { timeoutMs: 15_000 })).rejects.toThrow("gh timed out 3 times, the last after 45000ms.");
		expect(runs).toEqual([15_000, 30_000, 45_000]);
	});
});
