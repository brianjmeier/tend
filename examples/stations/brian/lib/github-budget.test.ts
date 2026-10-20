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
