import { describe, expect, test } from "bun:test";
import { requestTestKit } from "tend/testing";

import { answerGitHubRequests, routedGitHubRunner } from "./github-requests";
import { createManagedCommandRunner, type ManagedCommandRunner } from "./managed-command";

describe("Workers' GitHub request to PRs", () => {
	test("a command waits for PRs' loop and reads the durable answer", async () => {
		const kit = requestTestKit({ contexts: ["workers", "prs"] });
		const calls: string[][] = [];
		const local: ManagedCommandRunner = { run: async (argv) => {
			calls.push([...argv]);
			return { exitCode: 0, stdout: "local", stderr: "" };
		} };
		const workers = routedGitHubRunner(kit.handle("workers"), "prs", local, async () => { await Bun.sleep(1); });
		expect((await workers.run(["git", "status"])).stdout).toBe("local");
		const waiting = workers.run(["gh", "pr", "view", "42"], { source: "babysit" });
		await Bun.sleep(2);
		expect(kit.props("prs").requests).toMatchObject([{ kind: "github", input: { argv: ["gh", "pr", "view", "42"] } }]);
		expect(calls).toEqual([["git", "status"]]);
		await answerGitHubRequests(kit.handle("prs"), kit.props("prs").requests, {
			run: async (argv) => {
				calls.push([...argv]);
				return { exitCode: 0, stdout: "42", stderr: "" };
			},
		});
		expect(await waiting).toEqual({ exitCode: 0, stdout: "42", stderr: "" });
		expect(calls).toEqual([["git", "status"], ["gh", "pr", "view", "42"]]);
		expect(kit.standing).toEqual([]);
	});

	test("an oversized answer is refused explicitly and forgotten", async () => {
		const kit = requestTestKit({ contexts: ["workers", "prs"] });
		const workers = routedGitHubRunner(kit.handle("workers"), "prs", { run: async () => { throw new Error("local gh ran"); } }, async () => { await Bun.sleep(1); });
		const waiting = workers.run(["gh", "api", "graphql"]);
		await Bun.sleep(2);
		await answerGitHubRequests(kit.handle("prs"), kit.props("prs").requests, {
			run: async () => ({ exitCode: 0, stdout: "x".repeat(17_000), stderr: "" }),
		});
		await expect(waiting).rejects.toThrow("16 KiB");
		expect(kit.standing).toEqual([]);
	});

	test("Workers' managed runner reaches PRs without spawning gh locally", async () => {
		const kit = requestTestKit({ contexts: ["workers", "prs"] });
		const runner = createManagedCommandRunner({
			requests: kit.handle("workers"),
			manage: (start) => start().result,
		}, { githubRequests: { to: "prs" } });
		const waiting = runner.run(["gh", "pr", "checks", "42"]);
		await Bun.sleep(2);
		expect(kit.props("prs").requests).toHaveLength(1);
		await answerGitHubRequests(kit.handle("prs"), kit.props("prs").requests, {
			run: async () => ({ exitCode: 0, stdout: "[]", stderr: "" }),
		});
		expect(await waiting).toMatchObject({ stdout: "[]" });
	});

	test("a routed write keeps its caller key and answer for a retry", async () => {
		const kit = requestTestKit({ contexts: ["workers", "prs"] });
		const workers = routedGitHubRunner(kit.handle("workers"), "prs", { run: async () => { throw new Error("local gh ran"); } }, async () => { await Bun.sleep(1); });
		await expect(workers.run(["gh", "pr", "comment", "42"])).rejects.toThrow("stable requestId");
		const first = workers.run(["gh", "pr", "comment", "42"], { requestId: "comment-42" });
		await Bun.sleep(2);
		let executions = 0;
		await answerGitHubRequests(kit.handle("prs"), kit.props("prs").requests, {
			run: async () => { executions++; return { exitCode: 0, stdout: "commented", stderr: "" }; },
		});
		expect(await first).toMatchObject({ stdout: "commented" });
		expect(await workers.run(["gh", "pr", "comment", "42"], { requestId: "comment-42" })).toMatchObject({ stdout: "commented" });
		expect(executions).toBe(1);
		expect(kit.standing).toMatchObject([{ id: "comment-42", outcome: { state: "settled" } }]);
	});

	test("PRs refuses malformed requests without running a command", async () => {
		const kit = requestTestKit({ contexts: ["workers", "prs"] });
		await kit.handle("workers").open({ to: "prs", kind: "github", input: { argv: ["sh", "-c", "echo unsafe"] } });
		await answerGitHubRequests(kit.handle("prs"), kit.props("prs").requests, {
			run: async () => { throw new Error("ran malformed command"); },
		});
		expect(kit.props("workers").asked[0]?.outcome).toMatchObject({ state: "refused", refusal: "Invalid GitHub command request." });
	});
});
