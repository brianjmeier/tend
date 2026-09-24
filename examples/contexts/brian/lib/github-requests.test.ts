import { describe, expect, test } from "bun:test";
import type { ContextRequest, Tend } from "tend";
import { requestTestKit } from "tend/testing";

import { answerGitHubRequests, routedGitHubRunner } from "./github-requests";
import { createManagedCommandRunner, type ManagedCommandRunner } from "./managed-command";

const policy = { workers: "workers", repository: "brian/tend" };
const view = ["gh", "pr", "view", "42", "--repo", "brian/tend", "--json", "number,headRefName,author,state"];
const checks = ["gh", "pr", "checks", "42", "--json", "name,state"];
const gate = () => {
	let release!: () => void;
	const promise = new Promise<void>((resolve) => { release = resolve; });
	return { promise, release };
};
const coordinated = (kit: ReturnType<typeof requestTestKit>) => {
	const opened = gate();
	const answered = gate();
	const source = kit.handle("workers");
	return {
		opened, answered,
		requests: {
			...source,
			open: async (input: Parameters<typeof source.open>[0]) => {
				const result = await source.open(input);
				opened.release();
				return result;
			},
			list: async (input?: Parameters<typeof source.list>[0]) => {
				await answered.promise;
				return source.list(input);
			},
		},
	};
};

describe("Workers' GitHub request to PRs", () => {
	test("a managed read waits for PRs' loop and reads its durable answer", async () => {
		const kit = requestTestKit({ contexts: ["workers", "prs"] });
		const c = coordinated(kit);
		const runner = createManagedCommandRunner({ requests: c.requests, manage: (start) => start().result }, { githubRequests: { to: "prs" } });
		const waiting = runner.run(view, { source: "babysit" });
		await c.opened.promise;
		expect(kit.props("prs").requests).toMatchObject([{ from: { kind: "context", contextId: "workers" }, kind: "github", input: { argv: view } }]);
		const calls: string[][] = [];
		await answerGitHubRequests(kit.handle("prs"), kit.props("prs").requests, { run: async (argv) => {
			calls.push([...argv]);
			return { exitCode: 0, stdout: "42", stderr: "" };
		} }, policy);
		c.answered.release();
		expect(await waiting).toEqual({ exitCode: 0, stdout: "42", stderr: "" });
		expect(calls).toEqual([view]);
		expect(kit.standing).toEqual([]);
	});

	test("the monitor's exact checks read is admitted", async () => {
		const kit = requestTestKit({ contexts: ["workers", "prs"] });
		const c = coordinated(kit);
		const waiting = routedGitHubRunner(c.requests, "prs", { run: async () => { throw new Error("local gh ran"); } }).run(checks);
		await c.opened.promise;
		await answerGitHubRequests(kit.handle("prs"), kit.props("prs").requests, { run: async () => ({ exitCode: 0, stdout: "[]", stderr: "" }) }, policy);
		c.answered.release();
		expect(await waiting).toMatchObject({ stdout: "[]" });
	});

	test("an oversized answer is refused explicitly and forgotten", async () => {
		const kit = requestTestKit({ contexts: ["workers", "prs"] });
		const c = coordinated(kit);
		const waiting = routedGitHubRunner(c.requests, "prs", { run: async () => { throw new Error("local gh ran"); } }).run(view);
		await c.opened.promise;
		await answerGitHubRequests(kit.handle("prs"), kit.props("prs").requests, { run: async () => ({ exitCode: 0, stdout: "x".repeat(17_000), stderr: "" }) }, policy);
		c.answered.release();
		await expect(waiting).rejects.toThrow("16 KiB");
		expect(kit.standing).toEqual([]);
	});

	test("PRs refuses user, other-context, and agent origins before execution", async () => {
		const kit = requestTestKit({ contexts: ["workers", "prs", "day"] });
		await kit.person().open({ to: "prs", kind: "github", input: { argv: view } });
		await kit.handle("day").open({ to: "prs", kind: "github", input: { argv: view } });
		let executions = 0;
		const runner: ManagedCommandRunner = { run: async () => { executions++; throw new Error("executed"); } };
		await answerGitHubRequests(kit.handle("prs"), kit.props("prs").requests, runner, policy);
		expect(kit.standing.map((request) => request.outcome)).toMatchObject([{ state: "refused" }, { state: "refused" }]);
		const agentRequest: ContextRequest = { id: "agent-ask", from: { kind: "agent", sessionId: "worker-session" }, to: "prs", kind: "github", input: { argv: view }, openedAt: new Date(0).toISOString(), outcome: { state: "pending" } };
		const settled: unknown[] = [];
		const requestHandle = { settle: async (answer: unknown) => { settled.push(answer); }, list: async () => ({ requests: [agentRequest] }) } as unknown as Pick<Tend["requests"], "open" | "list" | "forget" | "settle">;
		await answerGitHubRequests(requestHandle, [agentRequest], runner, policy);
		expect(settled).toMatchObject([{ id: "agent-ask", refusal: expect.stringContaining("Only the Workers context") }]);
		expect(executions).toBe(0);
	});

	test("PRs refuses token access, writes, flag injection and foreign repositories", async () => {
		const kit = requestTestKit({ contexts: ["workers", "prs"] });
		await expect(routedGitHubRunner(kit.handle("workers"), "prs", { run: async () => { throw new Error("local gh ran"); } }).run(["gh", "pr", "comment", "42"])).rejects.toThrow("only for GitHub reads");
		expect(kit.standing).toEqual([]);
		const forbidden = [
			["gh", "auth", "token"],
			["gh", "api", "user"],
			["gh", "pr", "comment", "42", "--body", "post"],
			[...view.slice(0, 5), "somebody/private", ...view.slice(6)],
			[...view, "--jq", "."],
			["gh", "pr", "view", "42", "--repo", "brian/tend", "--json", "number,headRefName,author,state,body"],
		];
		for (const argv of forbidden) await kit.handle("workers").open({ to: "prs", kind: "github", input: { argv } });
		let executions = 0;
		await answerGitHubRequests(kit.handle("prs"), kit.props("prs").requests, { run: async () => { executions++; throw new Error("executed"); } }, policy);
		expect(executions).toBe(0);
		expect(kit.standing.map((request) => request.outcome)).toMatchObject(forbidden.map(() => ({ state: "refused", refusal: expect.stringContaining("allowed GitHub commands") })));
	});
});
