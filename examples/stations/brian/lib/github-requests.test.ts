import { stationIoFixture } from "../testing/station-io";
import { describe, expect, test } from "bun:test";
import type { StationRequest, Tend } from "tend";
import { requestTestKit } from "tend/testing";

import { answerGitHubRequests, gitHubAnswererOf, GITHUB_READS, prCheckJqOf, recoverGitHubRequests, routedGitHubRunner } from "./github-requests";
import { type ManagedCommandRunner } from "./managed-command";

const requestIo = () => {
  const { io } = stationIoFixture();
  return { now: io.clock.now, wait: async () => {}, newId: io.newId };
};

const policy = { workers: "workers", repository: "brian/tend", repositories: ["brian/tend", "get-theo-ai/monorepo"] };
const view = ["gh", "pr", "view", "42", "--repo", "brian/tend", "--json", "number,headRefName,author,state"];
const checks = ["gh", "pr", "checks", "42", "--json", "name,state"];
const list = ["gh", "pr", "list", "--repo", "brian/tend", "--head", "brian/the-1", "--state", "open", "--json", "number,author,headRepositoryOwner"];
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
				if (input?.id !== undefined) await answered.promise;
				return source.list(input);
			},
		},
	};
};

describe("Workers' GitHub request to PRs", () => {
	test("a managed read waits for PRs' loop and reads its durable answer", async () => {
		const kit = requestTestKit({ stations: ["workers", "fixers"] });
		const c = coordinated(kit);
		const runner = stationIoFixture().io.commands({ requests: c.requests, manage: (start) => start().result }, { githubRequests: { to: "fixers" } });
		const waiting = runner.run(view, { source: "babysit" });
		await c.opened.promise;
		expect(kit.props("fixers").requests).toMatchObject([{ from: { kind: "station", stationId: "workers" }, kind: "github", input: { argv: view } }]);
		const calls: string[][] = [];
		await answerGitHubRequests(kit.handle("fixers"), kit.props("fixers").requests, { run: async (argv) => {
			calls.push([...argv]);
			return { exitCode: 0, stdout: "42", stderr: "" };
		} }, policy);
		c.answered.release();
		expect(await waiting).toEqual({ exitCode: 0, stdout: "42", stderr: "" });
		expect(calls).toEqual([view]);
		expect(kit.standing).toEqual([]);
	});

	test("the monitor's checks read uses PRs' configured repository, not its workspace", async () => {
		const kit = requestTestKit({ stations: ["workers", "fixers"] });
		const c = coordinated(kit);
		const runner = stationIoFixture().io.commands({ requests: c.requests, manage: (start) => start().result }, { githubRequests: { to: "fixers" } });
		const waiting = runner.run(checks, { cwd: "/tmp/foreign-repository", source: "monitor" });
		await c.opened.promise;
		const executed: Array<{ argv: string[]; cwd: string | undefined }> = [];
		await answerGitHubRequests(kit.handle("fixers"), kit.props("fixers").requests, { run: async (argv, options) => {
			executed.push({ argv: [...argv], cwd: options?.cwd });
			return { exitCode: 0, stdout: "[]", stderr: "" };
		} }, policy);
		c.answered.release();
		expect(await waiting).toMatchObject({ stdout: "[]" });
		expect(executed).toEqual([{ argv: ["gh", "pr", "checks", "42", "--repo", "brian/tend", "--json", "name,state"], cwd: undefined }]);
	});

	test("recovery forgets an interrupted read only after it is answered, and leaves an active waiter its answer", async () => {
		const kit = requestTestKit({ stations: ["workers", "fixers"] });
		const first = coordinated(kit);
		const controller = new AbortController();
		const interrupted = routedGitHubRunner(first.requests, "fixers", { run: async () => { throw new Error("local gh ran"); } }, requestIo(), controller.signal).run(view);
		await first.opened.promise;
		const firstId = kit.standing[0]!.id;
		controller.abort();
		first.answered.release();
		await expect(interrupted).rejects.toThrow("activation ended");
		await recoverGitHubRequests(kit.handle("workers"), "fixers");
		expect(kit.standing.map((request) => request.id)).toContain(firstId);
		await kit.handle("fixers").settle({ id: firstId, result: { exitCode: 0, stdout: "old", stderr: "" } });
		await recoverGitHubRequests(kit.handle("workers"), "fixers");
		expect(kit.standing).toEqual([]);

		const second = coordinated(kit);
		const active = routedGitHubRunner(second.requests, "fixers", { run: async () => { throw new Error("local gh ran"); } }, requestIo()).run(view);
		await second.opened.promise;
		const secondId = kit.standing[0]!.id;
		await kit.handle("fixers").settle({ id: secondId, result: { exitCode: 0, stdout: "new", stderr: "" } });
		await recoverGitHubRequests(kit.handle("workers"), "fixers");
		expect(kit.standing.map((request) => request.id)).toContain(secondId);
		second.answered.release();
		expect(await active).toMatchObject({ stdout: "new" });
		expect(kit.standing).toEqual([]);
	});

	test("recovery cannot take an answer while open is still returning to its caller", async () => {
		const kit = requestTestKit({ stations: ["workers", "fixers"] });
		const source = kit.handle("workers");
		const opened = gate();
		const returnOpen = gate();
		const requests = {
			...source,
			open: async (input: Parameters<typeof source.open>[0]) => {
				const answer = await source.open(input);
				opened.release();
				await returnOpen.promise;
				return answer;
			},
		};
		const waiting = routedGitHubRunner(requests, "fixers", { run: async () => { throw new Error("local gh ran"); } }, requestIo()).run(view);
		await opened.promise;
		const id = kit.standing[0]!.id;
		await kit.handle("fixers").settle({ id, result: { exitCode: 0, stdout: "early", stderr: "" } });
		await recoverGitHubRequests(kit.handle("workers"), "fixers");
		expect(kit.standing.map((request) => request.id)).toContain(id);
		returnOpen.release();
		expect(await waiting).toMatchObject({ stdout: "early" });
		expect(kit.standing).toEqual([]);
	});

	test("a timed-out read stays pending while PRs is away and is recovered after PRs answers", async () => {
		const kit = requestTestKit({ stations: ["workers", "fixers"] });
		let now = 0;
		const runner = routedGitHubRunner(
			kit.handle("workers"), "fixers", { run: async () => { throw new Error("local gh ran"); } },
			{ wait: async () => { now = 180_001; }, now: () => now, newId: () => "timed-out" },
		);
		await expect(runner.run(view)).rejects.toThrow("still pending after 180000 ms");
		expect(kit.standing).toMatchObject([{ outcome: { state: "pending" } }]);
		const id = kit.standing[0]!.id;
		await recoverGitHubRequests(kit.handle("workers"), "fixers");
		expect(kit.standing.map((request) => request.id)).toContain(id);
		await kit.handle("fixers").settle({ id, result: { exitCode: 0, stdout: "late", stderr: "" } });
		await recoverGitHubRequests(kit.handle("workers"), "fixers");
		expect(kit.standing).toEqual([]);
	});

	test("an oversized answer is refused explicitly and forgotten", async () => {
		const kit = requestTestKit({ stations: ["workers", "fixers"] });
		const c = coordinated(kit);
		const waiting = routedGitHubRunner(c.requests, "fixers", { run: async () => { throw new Error("local gh ran"); } }, requestIo()).run(view);
		await c.opened.promise;
		await answerGitHubRequests(kit.handle("fixers"), kit.props("fixers").requests, { run: async () => ({ exitCode: 0, stdout: "x".repeat(17_000), stderr: "" }) }, policy);
		c.answered.release();
		await expect(waiting).rejects.toThrow("16 KiB");
		expect(kit.standing).toEqual([]);
	});

	test("PRs refuses user, other-station, and agent origins before execution", async () => {
		const kit = requestTestKit({ stations: ["workers", "fixers", "backlog"] });
		await kit.person().open({ to: "fixers", kind: "github", input: { argv: view } });
		await kit.handle("backlog").open({ to: "fixers", kind: "github", input: { argv: view } });
		let executions = 0;
		const runner: ManagedCommandRunner = { run: async () => { executions++; throw new Error("executed"); } };
		await answerGitHubRequests(kit.handle("fixers"), kit.props("fixers").requests, runner, policy);
		expect(kit.standing.map((request) => request.outcome)).toMatchObject([{ state: "refused" }, { state: "refused" }]);
		const agentRequest: StationRequest = { id: "agent-ask", from: { kind: "agent", sessionId: "worker-session" }, to: "fixers", kind: "github", input: { argv: view }, openedAt: new Date(0).toISOString(), outcome: { state: "pending" } };
		const settled: unknown[] = [];
		const requestHandle = { settle: async (answer: unknown) => { settled.push(answer); }, list: async () => ({ requests: [agentRequest] }) } as unknown as Pick<Tend["requests"], "open" | "list" | "forget" | "settle">;
		await answerGitHubRequests(requestHandle, [agentRequest], runner, policy);
		expect(settled).toMatchObject([{ id: "agent-ask", refusal: expect.stringContaining("Only the Workers station") }]);
		expect(executions).toBe(0);
	});

	test("PRs answers the one gh pr list form Workers uses to find a branch's open PR", async () => {
		const kit = requestTestKit({ stations: ["workers", "fixers"] });
		await kit.handle("workers").open({ to: "fixers", kind: "github", input: { argv: list } });
		const executed: string[][] = [];
		await answerGitHubRequests(kit.handle("fixers"), kit.props("fixers").requests, { run: async (argv) => { executed.push([...argv]); return { exitCode: 0, stdout: "[]", stderr: "" }; } }, policy);
		expect(executed).toEqual([list]);
		expect(kit.standing.map((request) => request.outcome)).toMatchObject([{ state: "settled" }]);
	});

	test("PRs refuses token access, writes, flag injection and foreign repositories", async () => {
		const kit = requestTestKit({ stations: ["workers", "fixers"] });
		await expect(routedGitHubRunner(kit.handle("workers"), "fixers", { run: async () => { throw new Error("local gh ran"); } }, requestIo()).run(["gh", "pr", "comment", "42"])).rejects.toThrow("Fixers reads only these GitHub commands: gh pr list");
		expect(kit.standing).toEqual([]);
		const forbidden = [
			["gh", "auth", "token"],
			["gh", "api", "user"],
			["gh", "pr", "comment", "42", "--body", "post"],
			[...view.slice(0, 5), "somebody/private", ...view.slice(6)],
			["gh", "pr", "checks", "42", "--repo", "somebody/private", "--json", "name,state"],
			[...view, "--jq", "."],
			[...view, "--jq", prCheckJqOf("coderabbitai").replace("coderabbitai", "x\") | $ENV | (\"")],
			[...view, "--jq", `${prCheckJqOf("coderabbitai")} | $ENV`],
			[...checks, "--jq", prCheckJqOf("coderabbitai")],
			["gh", "pr", "view", "42", "--repo", "brian/tend", "--json", "number", "--json", "state"],
			["gh", "pr", "merge", "42", "--repo", "brian/tend"],
			["gh", "api", "-X", "POST", "repos/brian/tend/issues/42/comments", "-f", "body=x"],
			["gh", "api", "repos/brian/tend/issues/42/comments", "-f", "body=x"],
			["gh", "api", "repos/brian/tend/../../user"],
			["gh", "api", "repos/somebody/private/pulls"],
			["gh", "pr", "list", "--limit", "1", "--json", "number", "--web"],
			["gh", "pr", "list", "--search", "repo:somebody/private"],
			["gh", "pr", "list", "--label", "x repo:somebody/private"],
			["gh", "pr", "list", "--author", "a\" repo:somebody/private \""],
			[...list.slice(0, 4), "somebody/private", ...list.slice(5)],
			[...list, "--limit", "1000"],
		];
		for (const argv of forbidden) await kit.handle("workers").open({ to: "fixers", kind: "github", input: { argv } });
		let executions = 0;
		await answerGitHubRequests(kit.handle("fixers"), kit.props("fixers").requests, { run: async () => { executions++; throw new Error("executed"); } }, policy);
		expect(executions).toBe(0);
		expect(kit.standing.map((request) => request.outcome)).toMatchObject(forbidden.map(() => ({ state: "refused", refusal: expect.stringContaining("Fixers reads only these GitHub commands: gh pr list") })));
	});

	test("PRs answers the reads monitors run: pr list, view and checks with or without -R, and gh api GET, for the profile's repositories", async () => {
		const kit = requestTestKit({ stations: ["workers", "fixers"] });
		const asked = [
			["gh", "pr", "list", "-R", "get-theo-ai/monorepo", "--limit", "1", "--json", "number"],
			["gh", "pr", "view", "42", "--json", "number,title,body"],
			["gh", "pr", "checks", "42", "-R", "get-theo-ai/monorepo"],
			["gh", "api", "repos/get-theo-ai/monorepo/pulls/42/reviews"],
			["gh", "api", "-X", "GET", "repos/brian/tend/commits/abc123/check-runs?per_page=10"],
		];
		for (const argv of asked) await kit.handle("workers").open({ to: "fixers", kind: "github", input: { argv } });
		const executed: string[][] = [];
		await answerGitHubRequests(kit.handle("fixers"), kit.props("fixers").requests, { run: async (argv) => { executed.push([...argv]); return { exitCode: 0, stdout: "[]", stderr: "" }; } }, policy);
		expect(executed).toEqual([
			["gh", "pr", "list", "--repo", "get-theo-ai/monorepo", "--limit", "1", "--json", "number"],
			["gh", "pr", "view", "42", "--repo", "brian/tend", "--json", "number,title,body"],
			["gh", "pr", "checks", "42", "--repo", "get-theo-ai/monorepo"],
			["gh", "api", "repos/get-theo-ai/monorepo/pulls/42/reviews"],
			["gh", "api", "-X", "GET", "repos/brian/tend/commits/abc123/check-runs?per_page=10"],
		]);
		expect(kit.standing.map((request) => request.outcome.state)).toEqual(asked.map(() => "settled"));
	});

	test("PRs answers a PR view reduced by the check read's own --jq, for a bot login", async () => {
		const kit = requestTestKit({ stations: ["workers", "fixers"] });
		const argv = ["gh", "pr", "view", "42", "--repo", "get-theo-ai/monorepo", "--json", "state,headRefOid,reviews", "--jq", prCheckJqOf("coderabbitai[bot]")];
		await kit.handle("workers").open({ to: "fixers", kind: "github", input: { argv } });
		const executed: string[][] = [];
		await answerGitHubRequests(kit.handle("fixers"), kit.props("fixers").requests, { run: async (ran) => { executed.push([...ran]); return { exitCode: 0, stdout: "{}", stderr: "" }; } }, policy);
		expect(executed).toEqual([argv]);
		expect(() => prCheckJqOf("x\" | $ENV")).toThrow(/login/);
	});

	test("a write is refused at once, before any request opens, naming the reads PRs answers", async () => {
		const kit = requestTestKit({ stations: ["workers", "fixers"] });
		const runner = routedGitHubRunner(kit.handle("workers"), "fixers", { run: async () => { throw new Error("local gh ran"); } }, requestIo());
		for (const argv of [["gh", "pr", "merge", "42"], ["gh", "api", "-X", "POST", "repos/brian/tend/issues/42/comments", "-f", "body=x"]]) {
			await expect(runner.run(argv)).rejects.toThrow(`Fixers reads only these GitHub commands: ${GITHUB_READS.join("; ")}`);
		}
		expect(kit.standing).toEqual([]);
	});

	test("a read waits for PRs only as long as its timeoutMs", async () => {
		const kit = requestTestKit({ stations: ["workers", "fixers"] });
		let now = 0;
		const runner = routedGitHubRunner(
			kit.handle("workers"), "fixers", { run: async () => { throw new Error("local gh ran"); } },
			{ wait: async (ms) => { now += ms; }, now: () => now, newId: () => "bounded" },
		);
		await expect(runner.run(view, { timeoutMs: 10_000 })).rejects.toThrow("GitHub request github-bounded is still pending after 10000 ms");
		expect(now).toBe(10_000);
	});
	test("PRs answers a request as it arrives, without waiting for its next pass", async () => {
		const kit = requestTestKit({ stations: ["workers", "fixers"] });
		const turn = () => new Promise<void>((resolve) => setImmediate(resolve));
		const ran: string[][] = [];
		const answerer = gitHubAnswererOf("fixers", policy, { wait: turn, warn: () => {} });
		const stop = new AbortController();
		const watching = answerer.watch(kit.handle("fixers"), { run: async (argv) => {
			ran.push([...argv]);
			return { exitCode: 0, stdout: "🚀 Preview live", stderr: "" };
		} }, stop.signal);
		const runner = routedGitHubRunner(kit.handle("workers"), "fixers", { run: async () => { throw new Error("gh ran locally"); } }, { ...requestIo(), wait: turn });
		expect(await runner.run(view, { timeoutMs: 40_000 })).toEqual({ exitCode: 0, stdout: "🚀 Preview live", stderr: "" });
		expect(ran).toEqual([view]);
		stop.abort();
		await watching;
		expect(kit.standing).toEqual([]);
	});

	test("a pass and the watcher never run the same request twice", async () => {
		const kit = requestTestKit({ stations: ["workers", "fixers"] });
		const turn = () => new Promise<void>((resolve) => setImmediate(resolve));
		const ran: string[][] = [];
		const answerer = gitHubAnswererOf("fixers", policy, { wait: turn, warn: () => {} });
		const gh: ManagedCommandRunner = { run: async (argv) => {
			ran.push([...argv]);
			await turn();
			return { exitCode: 0, stdout: "42", stderr: "" };
		} };
		await kit.handle("workers").open({ id: "github-once", to: "fixers", kind: "github", input: { argv: view } });
		const stop = new AbortController();
		const watching = answerer.watch(kit.handle("fixers"), gh, stop.signal);
		await Promise.all([answerer.answer(kit.handle("fixers"), gh), answerer.answer(kit.handle("fixers"), gh)]);
		stop.abort();
		await watching;
		expect(ran).toEqual([view]);
	});
});
