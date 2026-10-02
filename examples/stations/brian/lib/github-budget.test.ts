import { describe, expect, test } from "bun:test";

import { budgetedRunner, createRateLimitGate } from "./github-budget";
import type { ManagedCommandResult, ManagedCommandRunner } from "./managed-command";

const answer = (exitCode: number, stderr = "", stdout = ""): ManagedCommandResult => ({ exitCode, stdout, stderr }) as ManagedCommandResult;

describe("a budgeted read", () => {
	test("an empty body from GitHub's GraphQL wall is asked again, as any transient failure is", async () => {
		const answers = [answer(1, "unexpected end of JSON input"), answer(0, "", '{"data":{}}')];
		const runs: number[] = [];
		const runner: ManagedCommandRunner = { run: async (_argv, options) => { runs.push(options?.timeoutMs ?? 0); return answers.shift()!; } };
		const budgeted = budgetedRunner(runner, { gate: createRateLimitGate({ now: () => 0, random: () => 0 }), now: () => 0, sleep: async () => {} });
		const result = await budgeted.run(["gh", "api", "graphql", "-f", "query=query { viewer { login } }"], { timeoutMs: 15_000 });
		expect(result.exitCode).toBe(0);
		expect(runs).toEqual([15_000, 30_000]);
	});
});
