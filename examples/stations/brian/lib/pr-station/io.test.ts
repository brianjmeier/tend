import { memoryLeases } from "./testing/leases";
import { expect, test } from "bun:test";
import { ALWAYS_WORKING } from "./testing/hours";
import { mkdir, mkdtemp, readFile, readdir, rmdir, stat, symlink, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { StationProps } from "tend";

import { githubRunnersOf, tendIoOf, writePrsFile, type Activation, type PrsTend } from "./io";
import { activationScopeOf } from "../lane-session";
import { UNWATCHED } from "../tick-watch";
import { createRateLimitGate } from "../github-budget";
import type { Mailbox } from "../lanes/mailbox";
import type { WorkerDelegation } from "../worker-delegation";
import type { Report } from "./memory";
import { createDatabaseWrites } from "../database-writes";
import { SessionGone } from "../find-or-create-session";
import { Refused } from "./github-calls";
import { NO_RULES, parseRule, withRules } from "../merge-rules";
import { keepRules } from "./merge-rules";
import type { GitHubFacts } from "./facts";

test("a stack watch replaces a complete owner-only file and never follows an existing file symlink", async () => {
	const dir = await mkdtemp(join(tmpdir(), "tend-prs-watch-"));
	const watch = join(dir, "prs.json.stacks.json");
	const other = join(dir, "other.json");
	try {
		await writePrsFile(other, "outside");
		await symlink(other, watch);
		await writePrsFile(watch, '{"version":1,"watches":{"2":{"parent":1,"branch":"base","merged":false}}}');
		expect(await readFile(other, "utf8")).toBe("outside");
		await writePrsFile(watch, '{"version":1,"watches":{}}');
		expect(await readFile(watch, "utf8")).toBe('{"version":1,"watches":{}}');
		const info = await stat(watch);
		expect(info.isFile()).toBe(true);
		expect(info.mode & 0o777).toBe(0o600);
		expect(info.uid).toBe(process.getuid!());
		expect((await readdir(dir)).sort()).toEqual(["other.json", "prs.json.stacks.json"]);
	} finally {
		await unlink(watch).catch((error: NodeJS.ErrnoException) => { if (error.code !== "ENOENT") throw error; });
		await unlink(other).catch((error: NodeJS.ErrnoException) => { if (error.code !== "ENOENT") throw error; });
		await rmdir(dir);
	}
});

test("a refused replacement leaves the old entry and removes its private stage", async () => {
	const dir = await mkdtemp(join(tmpdir(), "tend-prs-watch-"));
	const occupied = join(dir, "occupied");
	try {
		await mkdir(occupied);
		await expect(writePrsFile(occupied, "new")).rejects.toThrow();
		expect(await readdir(dir)).toEqual(["occupied"]);
	} finally {
		await rmdir(occupied);
		await rmdir(dir);
	}
});

test("a GitHub read stops its retry pause and its command the moment the pass's signal aborts", async () => {
	const stop = new AbortController();
	const asked: (AbortSignal | undefined)[] = [];
	const pauses: number[] = [];
	const githubRunnerOf = githubRunnersOf({
		gate: createRateLimitGate({ now: () => 0, random: () => 0 }),
		now: () => 0,
		warn: () => {},
		sleep: (ms, signal) => new Promise<void>((resolve) => {
			pauses.push(ms);
			signal?.addEventListener("abort", () => resolve(), { once: true });
		}),
		runnerFor: () => ({ run: async (_argv, options) => { asked.push(options?.signal); return { exitCode: 1, stdout: "", stderr: "HTTP 502: Bad Gateway" }; } }),
	});
	const reading = githubRunnerOf({ tend: {} as PrsTend, ctx: { signal: stop.signal } as StationProps }).run(["gh", "api", "graphql", "-f", "query=query { viewer { login } }"], { source: "fixers" });
	while (pauses.length === 0) await Bun.sleep(0);
	stop.abort();
	await expect(reading).rejects.toThrow("gh was cancelled.");
	expect(pauses).toEqual([1_000]);
	expect(asked).toEqual([stop.signal]);
});

test("a pass's GitHub calls carry the pass's own signal, and an action's carry its own, even while both run", async () => {
	const pass = new AbortController();
	const action = new AbortController();
	const heard: { query: string; signal: AbortSignal | undefined }[] = [];
	const passFirstCall = Promise.withResolvers<void>();
	const passMayGoOn = Promise.withResolvers<void>();
	const githubRunnerOf = githubRunnersOf({
		gate: createRateLimitGate({ now: () => 0, random: () => 0 }),
		now: () => 0,
		warn: () => {},
		sleep: async () => {},
		runnerFor: () => ({ run: async (argv, options) => {
			const query = argv.find((arg) => arg.startsWith("query="))!.slice("query=".length);
			heard.push({ query, signal: options?.signal });
			if (query === "pass one") { passFirstCall.resolve(); await passMayGoOn.promise; }
			return { exitCode: 0, stdout: '{"data":{}}', stderr: "" };
		} }),
	});
	const settings = { me: "brian", reviewBot: "coderabbitai", botRoundLimit: 3, owner: "acme", repo: "repo", workspaceRepo: "monorepo", capacity: 30, flakyTickets: { team: "THE", project: "Flaky tests" }, guided: null, firstLine: null, workingHours: ALWAYS_WORKING, reviewWindowHours: 24, statePath: "/state/prs.json"};
	const dir = await mkdtemp(join(tmpdir(), "tend-prs-signals-"));
	try {
		const { within, current } = activationScopeOf<Activation>("PRs");
		const io = tendIoOf(settings, {} as WorkerDelegation, {} as Mailbox<Report>, current, { station: "fixers", headChecks: async () => ({ kind: "not-asked" as const }), now: () => 0, pause: () => new Promise(() => {}), githubLine: () => null, environment: {}, databaseWrites: createDatabaseWrites({ root: dir }), gate: createRateLimitGate({ now: () => 0, random: () => 0 }), githubRunnerOf, stationId: "fixers", workersStationId: "workers", backlogStationId: "backlog", newId: () => "mail-1", squashCheckout: async () => { throw new Error("no clone here"); }, localRunnerOf: () => { throw new Error("no git here"); }, cheapOf: () => { throw new Error("no cheap model here"); }, leadMail: async () => { throw new Error("no lead here"); }, leases: memoryLeases(), checkoutExists: async () => true, reply: async () => {} });
		const activation = (signal: AbortSignal): Activation => ({ tend: {} as PrsTend, ctx: { signal } as StationProps });
		const passing = within(activation(pass.signal), async () => {
			await io.github.graphql("pass one", {});
			await io.github.graphql("pass two", {});
		});
		await passFirstCall.promise;
		await within(activation(action.signal), () => io.github.graphql("action", {}));
		passMayGoOn.resolve();
		await passing;
		expect(heard.map(({ query, signal }) => [query, signal === pass.signal ? "pass" : signal === action.signal ? "action" : "other"])).toEqual([
			["pass one", "pass"], ["action", "action"], ["pass two", "pass"],
		]);
		expect(() => current()).toThrow("outside a pass or an action");
	} finally {
		await rmdir(dir);
	}
});

const queryIn = (argv: readonly string[]) => argv.find((part) => part.startsWith("query="))?.slice("query=".length) ?? "";
const githubAnswerOf = (argv: readonly string[]) => {
	const query = queryIn(argv);
	if (/^\s*mutation\b/.test(query)) return { exitCode: 0, stdout: '{"data":{"m0":{"clientMutationId":null}}}', stderr: "" };
	if (query.includes("pullRequest(number: 7) { number id }")) return { exitCode: 0, stdout: '{"data":{"repository":{"pr7":{"number":7,"id":"PR_7"}}}}', stderr: "" };
	return { exitCode: 0, stdout: "old body\n", stderr: "" };
};

test("the PR's description is read through GitHub's API and set through its GraphQL, the body kept exactly", async () => {
	const heard: string[][] = [];
	const githubRunnerOf = githubRunnersOf({
		gate: createRateLimitGate({ now: () => 0, random: () => 0 }),
		now: () => 0,
		warn: () => {},
		sleep: async () => {},
		runnerFor: () => ({ run: async (argv) => { heard.push([...argv]); return githubAnswerOf(argv); } }),
	});
	const settings = { me: "brian", reviewBot: "coderabbitai", botRoundLimit: 3, owner: "acme", repo: "repo", workspaceRepo: "monorepo", capacity: 30, flakyTickets: { team: "THE", project: "Flaky tests" }, guided: null, firstLine: null, workingHours: ALWAYS_WORKING, reviewWindowHours: 24, statePath: "/state/prs.json"};
	const dir = await mkdtemp(join(tmpdir(), "tend-prs-body-"));
	try {
		const { within, current } = activationScopeOf<Activation>("PRs");
		const io = tendIoOf(settings, {} as WorkerDelegation, {} as Mailbox<Report>, current, { station: "fixers", headChecks: async () => ({ kind: "not-asked" as const }), now: () => 0, pause: async () => {}, githubLine: () => null, environment: {}, databaseWrites: createDatabaseWrites({ root: dir }), gate: createRateLimitGate({ now: () => 0, random: () => 0 }), githubRunnerOf, stationId: "fixers", workersStationId: "workers", backlogStationId: "backlog", newId: () => "mail-1", squashCheckout: async () => { throw new Error("no clone here"); }, localRunnerOf: () => { throw new Error("no git here"); }, cheapOf: () => { throw new Error("no cheap model here"); }, leadMail: async () => { throw new Error("no lead here"); }, leases: memoryLeases(), checkoutExists: async () => true, reply: async () => {} });
		const activation: Activation = { tend: {} as PrsTend, ctx: { signal: new AbortController().signal } as StationProps };
		await within(activation, async () => {
			expect(await io.github.body!.read(7)).toBe("old body");
			await io.github.body!.set(7, "@not-a-file\n\nnew body");
		});
		expect(heard[0]!.slice(1)).toEqual(["api", "repos/acme/repo/pulls/7", "--jq", ".body"]);
		expect(queryIn(heard.at(-1)!)).toContain(`m0: updatePullRequest(input: { pullRequestId: "PR_7", body: ${JSON.stringify("@not-a-file\n\nnew body")} })`);
	} finally {
		await rmdir(dir);
	}
});

test("a pass keeping merge rules through the real GitHub connection posts no status and writes no description", async () => {
	const heard: string[][] = [];
	const githubRunnerOf = githubRunnersOf({
		gate: createRateLimitGate({ now: () => 0, random: () => 0 }),
		now: () => 0,
		warn: () => {},
		sleep: async () => {},
		runnerFor: () => ({ run: async (argv) => { heard.push([...argv]); return githubAnswerOf(argv); } }),
	});
	const HEAD = "b".repeat(40);
	const leases = memoryLeases();
	await leases.mutate(() => ({ book: { version: 1, leases: [{ pr: 7, branch: "brian/b-7", project: "packs", holder: { kind: "station", id: "fixers" }, since: "2026-10-30T13:00:00.000Z", head: HEAD, headAt: "2026-10-30T13:00:00.000Z", delegated: [], gates: [], rules: withRules(NO_RULES, [parseRule("note: hold this", "brian")], "brian").book, pending: null, released: [], woke: null, kept: null, hold: null, declined: [] }] }, result: undefined }));
	const settings = { me: "brian", reviewBot: "coderabbitai", botRoundLimit: 3, owner: "acme", repo: "repo", workspaceRepo: "monorepo", capacity: 30, flakyTickets: { team: "THE", project: "Flaky tests" }, guided: null, firstLine: null, workingHours: ALWAYS_WORKING, reviewWindowHours: 24, statePath: "/state/prs.json" };
	const dir = await mkdtemp(join(tmpdir(), "tend-prs-rules-"));
	try {
		const { within, current } = activationScopeOf<Activation>("PRs");
		const io = tendIoOf(settings, {} as WorkerDelegation, {} as Mailbox<Report>, current, { station: "fixers", headChecks: async () => ({ kind: "not-asked" as const }), now: () => 0, pause: async () => {}, githubLine: () => null, environment: {}, databaseWrites: createDatabaseWrites({ root: dir }), gate: createRateLimitGate({ now: () => 0, random: () => 0 }), githubRunnerOf, stationId: "fixers", workersStationId: "workers", backlogStationId: "backlog", newId: () => "mail-1", squashCheckout: async () => { throw new Error("no clone here"); }, localRunnerOf: () => { throw new Error("no git here"); }, cheapOf: () => { throw new Error("no cheap model here"); }, leadMail: async () => { throw new Error("no lead here"); }, leases, checkoutExists: async () => true, reply: async () => {} });
		const activation: Activation = { tend: {} as PrsTend, ctx: { signal: new AbortController().signal } as StationProps };
		const facts = { number: 7, head: HEAD, isDraft: false, isAutoMergeOn: false, isApproved: false, approvals: [] } as unknown as GitHubFacts;
		await within(activation, async () => { await keepRules(io, io.github, [facts], async () => ({ state: "unknown" }), null, () => null); });
		const sent = heard.map((argv) => argv.join(" "));
		expect(sent.length).toBeGreaterThan(0);
		expect(sent.filter((call) => call.includes("/statuses/") || call.includes("tend/merge-rules") || call.includes("body:"))).toEqual([]);
	} finally {
		await rmdir(dir);
	}
});

test("auto merge turned back on carries the merge method it had; one without a method, and turning it off, carry none", async () => {
	const heard: string[][] = [];
	const githubRunnerOf = githubRunnersOf({
		gate: createRateLimitGate({ now: () => 0, random: () => 0 }),
		now: () => 0,
		warn: () => {},
		sleep: async () => {},
		runnerFor: () => ({ run: async (argv) => { heard.push([...argv]); return githubAnswerOf(argv); } }),
	});
	const settings = { me: "brian", reviewBot: "coderabbitai", botRoundLimit: 3, owner: "acme", repo: "repo", workspaceRepo: "monorepo", capacity: 30, flakyTickets: { team: "THE", project: "Flaky tests" }, guided: null, firstLine: null, workingHours: ALWAYS_WORKING, reviewWindowHours: 24, statePath: "/state/prs.json"};
	const dir = await mkdtemp(join(tmpdir(), "tend-prs-auto-merge-"));
	try {
		const { within, current } = activationScopeOf<Activation>("PRs");
		const io = tendIoOf(settings, {} as WorkerDelegation, {} as Mailbox<Report>, current, { station: "fixers", headChecks: async () => ({ kind: "not-asked" as const }), now: () => 0, pause: async () => {}, githubLine: () => null, environment: {}, databaseWrites: createDatabaseWrites({ root: dir }), gate: createRateLimitGate({ now: () => 0, random: () => 0 }), githubRunnerOf, stationId: "fixers", workersStationId: "workers", backlogStationId: "backlog", newId: () => "mail-1", squashCheckout: async () => { throw new Error("no clone here"); }, localRunnerOf: () => { throw new Error("no git here"); }, cheapOf: () => { throw new Error("no cheap model here"); }, leadMail: async () => { throw new Error("no lead here"); }, leases: memoryLeases(), checkoutExists: async () => true, reply: async () => {} });
		const activation: Activation = { tend: {} as PrsTend, ctx: { signal: new AbortController().signal } as StationProps };
		await within(activation, async () => {
			await io.github.autoMerge(7, true, "rebase");
			await io.github.autoMerge(7, true, null);
			await io.github.autoMerge(7, false, "rebase");
		});
		expect(heard.map(queryIn).filter((query) => query.startsWith("mutation")).map((query) => query.match(/m0: (.*) \{ clientMutationId \}/)?.[1])).toEqual([
			'enablePullRequestAutoMerge(input: { pullRequestId: "PR_7", mergeMethod: REBASE })',
			'enablePullRequestAutoMerge(input: { pullRequestId: "PR_7" })',
			'disablePullRequestAutoMerge(input: { pullRequestId: "PR_7" })',
		]);
	} finally {
		await rmdir(dir);
	}
});

test("a merged PR's worker is retired as any finished session is: archived, its conversation and clone kept there", async () => {
	const asked: string[] = [];
	const tend = { sessions: { archive: async (id: string) => { asked.push(`archive ${id}`); } } } as unknown as PrsTend;
	const delegation = {} as WorkerDelegation;
	const settings = { me: "brian", reviewBot: "coderabbitai", botRoundLimit: 3, owner: "acme", repo: "repo", workspaceRepo: "monorepo", capacity: 30, flakyTickets: { team: "THE", project: "Flaky tests" }, guided: null, firstLine: null, workingHours: ALWAYS_WORKING, reviewWindowHours: 24, statePath: "/state/prs.json"};
	const dir = await mkdtemp(join(tmpdir(), "tend-prs-retire-"));
	try {
		const io = tendIoOf(settings, delegation, {} as Mailbox<Report>, () => ({ tend, ctx: { sessions: [] } as unknown as StationProps }), { station: "fixers", headChecks: async () => ({ kind: "not-asked" as const }), now: () => 0, pause: () => new Promise(() => {}), githubLine: () => null, environment: {}, databaseWrites: createDatabaseWrites({ root: dir }), gate: createRateLimitGate({ now: () => 0, random: () => 0 }), githubRunnerOf: () => { throw new Error("no gh here"); }, stationId: "fixers", workersStationId: "workers", backlogStationId: "backlog", newId: () => "mail-1", squashCheckout: async () => { throw new Error("no clone here"); }, localRunnerOf: () => { throw new Error("no git here"); }, cheapOf: () => { throw new Error("no cheap model here"); }, leadMail: async () => { throw new Error("no lead here"); }, leases: memoryLeases(), checkoutExists: async () => true, reply: async () => {} });
		await io.workers.retire({ id: "sess-a", running: false, heldBy: null, checkout: "/clones/a", startedAt: 1, lastActiveAt: 1 });
		expect(asked).toEqual(["archive sess-a"]);
	} finally {
		await rmdir(dir);
	}
});

test("a retired fixer lets go of the PR leases it holds before its session is archived", async () => {
	const asked: string[] = [];
	const tend = {
		sessions: { archive: async (id: string) => { asked.push(`archive ${id}`); } },
		actions: { invoke: async (input: { as: string; operation: string; input: { pr: number } }) => { asked.push(`${input.operation} #${input.input.pr} as ${input.as}`); } },
	} as unknown as PrsTend;
	const leases = memoryLeases();
	await leases.mutate(() => ({ book: { version: 1, leases: [3605, 3606].map((pr) => ({ pr, branch: `brian/b-${pr}`, project: "packs", holder: pr === 3605 ? { kind: "session", id: "sess-a", name: "fixer" } : { kind: "station", id: "fixers" }, since: "2026-10-30T13:00:00.000Z", head: "b".repeat(40), headAt: "2026-10-30T13:00:00.000Z", delegated: [], gates: [], rules: NO_RULES, pending: null, released: [], woke: null, kept: null, hold: null, declined: [] })) }, result: undefined }));
	const settings = { me: "brian", reviewBot: "coderabbitai", botRoundLimit: 3, owner: "acme", repo: "repo", workspaceRepo: "monorepo", capacity: 30, flakyTickets: { team: "THE", project: "Flaky tests" }, guided: null, firstLine: null, workingHours: ALWAYS_WORKING, reviewWindowHours: 24, statePath: "/state/prs.json"};
	const dir = await mkdtemp(join(tmpdir(), "tend-prs-retire-"));
	try {
		const io = tendIoOf(settings, {} as WorkerDelegation, {} as Mailbox<Report>, () => ({ tend, ctx: { sessions: [] } as unknown as StationProps }), { station: "fixers", headChecks: async () => ({ kind: "not-asked" as const }), now: () => 0, pause: () => new Promise(() => {}), githubLine: () => null, environment: {}, databaseWrites: createDatabaseWrites({ root: dir }), gate: createRateLimitGate({ now: () => 0, random: () => 0 }), githubRunnerOf: () => { throw new Error("no gh here"); }, stationId: "fixers", workersStationId: "workers", backlogStationId: "backlog", newId: () => "mail-1", squashCheckout: async () => { throw new Error("no clone here"); }, localRunnerOf: () => { throw new Error("no git here"); }, cheapOf: () => { throw new Error("no cheap model here"); }, leadMail: async () => { throw new Error("no lead here"); }, leases, checkoutExists: async () => true, reply: async () => {} });
		await io.workers.retire({ id: "sess-a", running: false, heldBy: null, checkout: "/clones/a", startedAt: 1, lastActiveAt: 1 });
		expect(asked).toEqual(["actions.fixers.releaseLease #3605 as sess-a", "archive sess-a"]);
	} finally {
		await rmdir(dir);
	}
});

test("the PR watchdog receives admitted input revisions and the person's last prompt beside session activity", async () => {
	const tend = { sessions: { draw: async () => {} } } as unknown as PrsTend;
	const delegation = { reconcile: async () => ({ workers: [{ slot: "worker", sessionId: "sess-human", role: "background", origin: { kind: "station", stationId: "fixers" }, supervisor: null, root: "worker", depth: 0, goal: "Recheck PR #3662", state: "running", createdAt: "2026-10-05T17:42:45.998Z" }] }) } as unknown as WorkerDelegation;
	const settings = { me: "brian", reviewBot: "coderabbitai", botRoundLimit: 3, owner: "acme", repo: "repo", workspaceRepo: "monorepo", capacity: 30, flakyTickets: { team: "THE", project: "Flaky tests" }, guided: null, firstLine: null, workingHours: ALWAYS_WORKING, reviewWindowHours: 24, statePath: "/state/prs.json"};
	const ctx = { sessions: [{ id: "sess-human", alive: true, inputRevision: 28, lastActiveAt: "2026-10-06T21:17:31.968Z", lastPromptAt: "2026-10-06T21:17:30.000Z" }] } as unknown as StationProps;
	const dir = await mkdtemp(join(tmpdir(), "tend-prs-watchdog-"));
	try {
		const io = tendIoOf(settings, delegation, {} as Mailbox<Report>, () => ({ tend, ctx }), { station: "fixers", headChecks: async () => ({ kind: "not-asked" as const }), now: () => Date.parse("2026-10-06T21:17:57Z"), pause: () => new Promise(() => {}), githubLine: () => null, environment: {}, databaseWrites: createDatabaseWrites({ root: dir }), gate: createRateLimitGate({ now: () => 0, random: () => 0 }), githubRunnerOf: () => { throw new Error("no gh here"); }, stationId: "fixers", workersStationId: "workers", backlogStationId: "backlog", newId: () => "mail-1", squashCheckout: async () => { throw new Error("no clone here"); }, localRunnerOf: () => { throw new Error("no git here"); }, cheapOf: () => { throw new Error("no cheap model here"); }, leadMail: async () => { throw new Error("no lead here"); }, leases: memoryLeases(), checkoutExists: async () => true, reply: async () => {} });
		expect(await io.roster(UNWATCHED.step)).toMatchObject([{ id: "sess-human", running: true, inputRevision: 28, lastPromptAt: Date.parse("2026-10-06T21:17:30.000Z"), lastActiveAt: Date.parse("2026-10-06T21:17:31.968Z") }]);
	} finally {
		await rmdir(dir);
	}
});

test("a PR worker Tend lists alive whose first turn has not ended reads as running even while its roster state lags, as across a daemon restart", async () => {
	const tend = { sessions: { draw: async () => {} } } as unknown as PrsTend;
	const delegation = { reconcile: async () => ({ workers: ["sess-briefed", "sess-done", "sess-dead"].map((sessionId) => ({ slot: sessionId, sessionId, role: "background", origin: { kind: "station", stationId: "fixers" }, supervisor: null, root: sessionId, depth: 0, goal: "Fix PR #4146", state: "returned", createdAt: "2026-10-30T00:44:40.000Z" })) }) } as unknown as WorkerDelegation;
	const settings = { me: "brian", reviewBot: "coderabbitai", botRoundLimit: 3, owner: "acme", repo: "repo", workspaceRepo: "monorepo", capacity: 30, flakyTickets: { team: "THE", project: "Flaky tests" }, guided: null, firstLine: null, workingHours: ALWAYS_WORKING, reviewWindowHours: 24, statePath: "/state/prs.json"};
	const ctx = { sessions: [
		{ id: "sess-briefed", alive: true, lastActiveAt: "2026-10-30T00:44:40.000Z", conversation: { program: "pi", status: "idle", revision: 1, epoch: 1, pendingRequests: 0 } },
		{ id: "sess-done", alive: true, lastActiveAt: "2026-10-30T00:44:40.000Z", conversation: { program: "pi", status: "idle", revision: 9, epoch: 1, pendingRequests: 0, turnEnd: { kind: "ended" } } },
		{ id: "sess-dead", alive: false, lastActiveAt: "2026-10-30T00:44:40.000Z", conversation: { program: "pi", status: "exited", revision: 9, epoch: 1, pendingRequests: 0 } },
	] } as unknown as StationProps;
	const dir = await mkdtemp(join(tmpdir(), "tend-prs-restart-"));
	try {
		const io = tendIoOf(settings, delegation, {} as Mailbox<Report>, () => ({ tend, ctx }), { station: "fixers", headChecks: async () => ({ kind: "not-asked" as const }), now: () => Date.parse("2026-10-30T00:50:00Z"), pause: () => new Promise(() => {}), githubLine: () => null, environment: {}, databaseWrites: createDatabaseWrites({ root: dir }), gate: createRateLimitGate({ now: () => 0, random: () => 0 }), githubRunnerOf: () => { throw new Error("no gh here"); }, stationId: "fixers", workersStationId: "workers", backlogStationId: "backlog", newId: () => "mail-1", squashCheckout: async () => { throw new Error("no clone here"); }, localRunnerOf: () => { throw new Error("no git here"); }, cheapOf: () => { throw new Error("no cheap model here"); }, leadMail: async () => { throw new Error("no lead here"); }, leases: memoryLeases(), checkoutExists: async () => true, reply: async () => {} });
		expect((await io.roster(UNWATCHED.step)).map(({ id, running }) => ({ id, running }))).toEqual([{ id: "sess-briefed", running: true }, { id: "sess-done", running: false }, { id: "sess-dead", running: false }]);
	} finally {
		await rmdir(dir);
	}
});

test("a PR worker the roster archived reaches the lanes as seen gone, and one missing from Tend's listing does not reach them at all", async () => {
	const tend = { sessions: { draw: async () => {} } } as unknown as PrsTend;
	const delegation = { reconcile: async () => ({ workers: [{ id: "sess-archived", state: "archived" }, { id: "sess-departed", state: "departed" }].map(({ id, state }) => ({ slot: id, sessionId: id, role: "background", origin: { kind: "station", stationId: "fixers" }, supervisor: null, root: id, depth: 0, goal: "Review PR #3883", state, createdAt: "2026-10-30T00:40:32.000Z" })) }) } as unknown as WorkerDelegation;
	const settings = { me: "brian", reviewBot: "coderabbitai", botRoundLimit: 3, owner: "acme", repo: "repo", workspaceRepo: "monorepo", capacity: 30, flakyTickets: { team: "THE", project: "Flaky tests" }, guided: null, firstLine: null, workingHours: ALWAYS_WORKING, reviewWindowHours: 24, statePath: "/state/prs.json"};
	const ctx = { sessions: [] } as unknown as StationProps;
	const dir = await mkdtemp(join(tmpdir(), "tend-prs-gone-"));
	try {
		const io = tendIoOf(settings, delegation, {} as Mailbox<Report>, () => ({ tend, ctx }), { station: "fixers", headChecks: async () => ({ kind: "not-asked" as const }), now: () => Date.parse("2026-10-30T00:50:00Z"), pause: () => new Promise(() => {}), githubLine: () => null, environment: {}, databaseWrites: createDatabaseWrites({ root: dir }), gate: createRateLimitGate({ now: () => 0, random: () => 0 }), githubRunnerOf: () => { throw new Error("no gh here"); }, stationId: "fixers", workersStationId: "workers", backlogStationId: "backlog", newId: () => "mail-1", squashCheckout: async () => { throw new Error("no clone here"); }, localRunnerOf: () => { throw new Error("no git here"); }, cheapOf: () => { throw new Error("no cheap model here"); }, leadMail: async () => { throw new Error("no lead here"); }, leases: memoryLeases(), checkoutExists: async () => true, reply: async () => {} });
		expect(await io.roster(UNWATCHED.step)).toMatchObject([{ id: "sess-archived", running: false, alive: false, offBoard: true }]);
	} finally {
		await rmdir(dir);
	}
});

test("a PR worker whose program waits for memory is carried to the lanes as waiting for memory", async () => {
	const tend = { sessions: { draw: async () => {} } } as unknown as PrsTend;
	const delegation = { reconcile: async () => ({ workers: [{ slot: "worker", sessionId: "sess-memory", role: "background", origin: { kind: "station", stationId: "fixers" }, supervisor: null, root: "worker", depth: 0, goal: "Fix PR #3662", state: "idle", createdAt: "2026-10-08T16:00:00.000Z" }] }) } as unknown as WorkerDelegation;
	const settings = { me: "brian", reviewBot: "coderabbitai", botRoundLimit: 3, owner: "acme", repo: "repo", workspaceRepo: "monorepo", capacity: 30, flakyTickets: { team: "THE", project: "Flaky tests" }, guided: null, firstLine: null, workingHours: ALWAYS_WORKING, reviewWindowHours: 24, statePath: "/state/prs.json"};
	const ctx = { sessions: [{ id: "sess-memory", alive: true, lastActiveAt: "2026-10-08T16:39:00.000Z", conversation: { program: "pi", status: "idle", revision: 1, epoch: 1, pendingRequests: 0, waitingForMemory: { since: "2026-10-08T16:39:00.000Z" } } }] } as unknown as StationProps;
	const dir = await mkdtemp(join(tmpdir(), "tend-prs-memory-"));
	try {
		const io = tendIoOf(settings, delegation, {} as Mailbox<Report>, () => ({ tend, ctx }), { station: "fixers", headChecks: async () => ({ kind: "not-asked" as const }), now: () => Date.parse("2026-10-08T17:00:00Z"), pause: () => new Promise(() => {}), githubLine: () => null, environment: {}, databaseWrites: createDatabaseWrites({ root: dir }), gate: createRateLimitGate({ now: () => 0, random: () => 0 }), githubRunnerOf: () => { throw new Error("no gh here"); }, stationId: "fixers", workersStationId: "workers", backlogStationId: "backlog", newId: () => "mail-1", squashCheckout: async () => { throw new Error("no clone here"); }, localRunnerOf: () => { throw new Error("no git here"); }, cheapOf: () => { throw new Error("no cheap model here"); }, leadMail: async () => { throw new Error("no lead here"); }, leases: memoryLeases(), checkoutExists: async () => true, reply: async () => {} });
		expect(await io.roster(UNWATCHED.step)).toMatchObject([{ id: "sess-memory", waitingForMemory: true }]);
	} finally {
		await rmdir(dir);
	}
});

test("a fixer this station just sent to Workers gets no card from a tick whose snapshot still lists it, and gets one again once it is back", async () => {
	const owner = new Map([["sess-fixer", "fixers"]]);
	const drawn: string[] = [];
	const tend = { sessions: {
		move: async (id: string, stationId: string) => { owner.set(id, stationId); },
		draw: async (id: string) => {
			if (owner.get(id) !== "fixers") throw new Error(`The session "${id}" belongs to "${owner.get(id)}" — a station draws only on its own sessions' cards.`);
			drawn.push(id);
		},
	} } as unknown as PrsTend;
	const delegation = { reconcile: async () => ({ workers: [{ slot: "worker", sessionId: "sess-fixer", role: "background", origin: { kind: "station", stationId: "fixers" }, supervisor: null, root: "worker", depth: 0, goal: "Fix PR #3580", state: "idle", createdAt: "2026-10-16T23:00:00.000Z" }] }) } as unknown as WorkerDelegation;
	const settings = { me: "brian", reviewBot: "coderabbitai", botRoundLimit: 3, owner: "acme", repo: "repo", workspaceRepo: "monorepo", capacity: 30, flakyTickets: { team: "THE", project: "Flaky tests" }, guided: null, firstLine: null, workingHours: ALWAYS_WORKING, reviewWindowHours: 24, statePath: "/state/prs.json"};
	const listed = { sessions: [{ id: "sess-fixer", alive: true, lastActiveAt: "2026-10-16T23:12:00.000Z" }] } as unknown as StationProps;
	let ctx = listed;
	const dir = await mkdtemp(join(tmpdir(), "tend-prs-moved-"));
	try {
		const io = tendIoOf(settings, delegation, {} as Mailbox<Report>, () => ({ tend, ctx }), { station: "fixers", headChecks: async () => ({ kind: "not-asked" as const }), now: () => Date.parse("2026-10-16T23:13:00Z"), pause: () => new Promise(() => {}), githubLine: () => null, environment: {}, databaseWrites: createDatabaseWrites({ root: dir }), gate: createRateLimitGate({ now: () => 0, random: () => 0 }), githubRunnerOf: () => { throw new Error("no gh here"); }, stationId: "fixers", workersStationId: "workers", backlogStationId: "backlog", newId: () => "mail-1", squashCheckout: async () => { throw new Error("no clone here"); }, localRunnerOf: () => { throw new Error("no git here"); }, cheapOf: () => { throw new Error("no cheap model here"); }, leadMail: async () => { throw new Error("no lead here"); }, leases: memoryLeases(), checkoutExists: async () => true, reply: async () => {} });
		expect(await io.toWorkers({ id: "sess-fixer" } as never)).toBe("sent");
		await io.roster(UNWATCHED.step);
		await drawsSettled();
		expect(drawn).toEqual([]);
		ctx = { sessions: [] } as unknown as StationProps;
		await io.roster(UNWATCHED.step);
		await drawsSettled();
		owner.set("sess-fixer", "fixers");
		ctx = listed;
		await io.roster(UNWATCHED.step);
		await drawsSettled();
		expect(drawn).toEqual(["sess-fixer"]);
	} finally {
		await rmdir(dir);
	}
});

test("a PR worker whose conversation waits for an agent to come back is carried to the lanes as waiting", async () => {
	const tend = { sessions: { draw: async () => {} } } as unknown as PrsTend;
	const delegation = { reconcile: async () => ({ workers: ["sess-held", "sess-released"].map((sessionId) => ({ slot: "worker", sessionId, role: "background", origin: { kind: "station", stationId: "fixers" }, supervisor: null, root: "worker", depth: 0, goal: "Fix PR #3662", state: "idle", createdAt: "2026-10-08T16:00:00.000Z" })) }) } as unknown as WorkerDelegation;
	const settings = { me: "brian", reviewBot: "coderabbitai", botRoundLimit: 3, owner: "acme", repo: "repo", workspaceRepo: "monorepo", capacity: 30, flakyTickets: { team: "THE", project: "Flaky tests" }, guided: null, firstLine: null, workingHours: ALWAYS_WORKING, reviewWindowHours: 24, statePath: "/state/prs.json"};
	const ctx = { sessions: [
		{ id: "sess-held", alive: true, lastActiveAt: "2026-10-08T16:39:00.000Z", conversation: { program: "pi", status: "idle", revision: 9, epoch: 1, pendingRequests: 0, waitingForAgent: { until: null } } },
		{ id: "sess-released", alive: false, lastActiveAt: "2026-10-08T16:39:00.000Z", conversation: { program: "pi", status: "exited", revision: 9, epoch: 1, pendingRequests: 0, waitingForAgent: { until: "2026-10-08T16:00:00.000Z" } } },
	] } as unknown as StationProps;
	const dir = await mkdtemp(join(tmpdir(), "tend-prs-waiting-"));
	try {
		const io = tendIoOf(settings, delegation, {} as Mailbox<Report>, () => ({ tend, ctx }), { station: "fixers", headChecks: async () => ({ kind: "not-asked" as const }), now: () => Date.parse("2026-10-08T17:00:00Z"), pause: () => new Promise(() => {}), githubLine: () => null, environment: {}, databaseWrites: createDatabaseWrites({ root: dir }), gate: createRateLimitGate({ now: () => 0, random: () => 0 }), githubRunnerOf: () => { throw new Error("no gh here"); }, stationId: "fixers", workersStationId: "workers", backlogStationId: "backlog", newId: () => "mail-1", squashCheckout: async () => { throw new Error("no clone here"); }, localRunnerOf: () => { throw new Error("no git here"); }, cheapOf: () => { throw new Error("no cheap model here"); }, leadMail: async () => { throw new Error("no lead here"); }, leases: memoryLeases(), checkoutExists: async () => true, reply: async () => {} });
		const roster = await io.roster(UNWATCHED.step);
		expect(roster).toMatchObject([{ id: "sess-held", waitingForAgent: true, alive: true }, { id: "sess-released", waitingForAgent: true, alive: false, waitingUntil: Date.parse("2026-10-08T16:00:00.000Z") }]);
		expect(roster[0]).not.toHaveProperty("waitingUntil");
	} finally {
		await rmdir(dir);
	}
});

const restoringIo = (restore: (id: string) => Promise<void>, preparing: () => Promise<void> | undefined, started: Promise<void> = Promise.resolve()) => {
	const heard: string[] = [];
	const managed: Promise<unknown>[] = [];
	const tend = {
		manage: <T>(start: () => { result: Promise<T>; teardown(): void }) => { const { result } = start(); managed.push(result); return result; },
		sessions: {
			restore: async (id: string) => { heard.push(`restore ${id}`); await restore(id); },
			send: async ({ id, body }: { id: string; body: string }) => { heard.push(`send ${id}: ${body}`); },
			revive: async (id: string) => { heard.push(`revive ${id}`); },
			prompt: async ({ id, message }: { id: string; message: string }) => { await started; heard.push(`prompt ${id}: ${message}`); },
		},
	} as unknown as PrsTend;
	const delegation = { preparing } as unknown as WorkerDelegation;
	const settings = { me: "brian", reviewBot: "coderabbitai", botRoundLimit: 3, owner: "acme", repo: "repo", workspaceRepo: "monorepo", capacity: 30, flakyTickets: { team: "THE", project: "Flaky tests" }, guided: null, firstLine: null, workingHours: ALWAYS_WORKING, reviewWindowHours: 24, statePath: "/state/prs.json"};
	const io = tendIoOf(settings, delegation, {} as Mailbox<Report>, () => ({ tend, ctx: { sessions: [] } as unknown as StationProps }), { station: "fixers", headChecks: async () => ({ kind: "not-asked" as const }), now: () => 0, pause: () => new Promise(() => {}), githubLine: () => null, environment: {}, databaseWrites: createDatabaseWrites({ root: "/unused" }), gate: createRateLimitGate({ now: () => 0, random: () => 0 }), githubRunnerOf: () => { throw new Error("no gh here"); }, stationId: "fixers", workersStationId: "workers", backlogStationId: "backlog", newId: () => "mail-1", squashCheckout: async () => { throw new Error("no clone here"); }, localRunnerOf: () => { throw new Error("no git here"); }, cheapOf: () => { throw new Error("no cheap model here"); }, leadMail: async () => { throw new Error("no lead here"); }, leases: memoryLeases(), checkoutExists: async () => true, reply: async () => {} });
	return { io, heard, settled: () => Promise.allSettled(managed) };
};
const archivedWorker = { id: "sess-w", offBoard: true as const, running: false, heldBy: null, checkout: "/clones/w", startedAt: 1, lastActiveAt: 1 };
const HOOK_TIMEOUT = 'The station "fixers" could not prepare "sess-w" for its restore: the hook did not answer within 60 seconds';

test("words to an archived PR worker answer once it is restored; they reach it after its clone comes back", async () => {
	const clone = Promise.withResolvers<void>();
	let pending: Promise<void> | undefined = clone.promise;
	const { io, heard, settled } = restoringIo(async () => {}, () => pending);
	await io.workers.send(archivedWorker, "Rebase onto main", ["brief"], "r1");
	expect(heard).toEqual(["restore sess-w"]);
	pending = undefined;
	clone.resolve();
	await settled();
	expect(heard).toEqual(["restore sess-w", "send sess-w: Rebase onto main"]);
});

test("a restore the hook fails once is tried again once, and the words go through", async () => {
	let failures = 1;
	const { io, heard } = restoringIo(async () => { if (failures-- > 0) throw new Error(HOOK_TIMEOUT); }, () => undefined);
	await io.workers.send(archivedWorker, "Rebase onto main", ["brief"], "r1");
	expect(heard).toEqual(["restore sess-w", "restore sess-w", "send sess-w: Rebase onto main"]);
});

test("a restore refused because the worker belongs to a station that is gone shows the refusal as is, without a retry promise", async () => {
	const gone = `The session "sess-w" belongs to "prs", a station that is gone; only a station that declares it succeeds "prs" restores it.`;
	const { io, heard } = restoringIo(async () => { throw new Error(gone); }, () => undefined);
	const sent = io.workers.send(archivedWorker, "Rebase onto main", ["brief"], "r1");
	await expect(sent).rejects.toThrow(`Could not bring back the worker sess-w: ${gone}`);
	await expect(io.workers.send(archivedWorker, "Rebase onto main", ["brief"], "r2")).rejects.not.toThrow(/retry/);
	expect(heard).toEqual(["restore sess-w", "restore sess-w"]);
});

test("a restore the hook fails twice tells the sender plainly, naming the worker, that it is safe to retry", async () => {
	const { io, heard } = restoringIo(async () => { throw new Error(HOOK_TIMEOUT); }, () => undefined);
	const sent = io.workers.send(archivedWorker, "Rebase onto main", ["brief"], "r1");
	await expect(sent).rejects.toThrow("Could not bring back the worker sess-w");
	await expect(sent).rejects.toThrow("the hook did not answer within 60 seconds");
	await expect(sent).rejects.toThrow("it is safe to retry");
	expect(heard).toEqual(["restore sess-w", "restore sess-w"]);
});

const queuedWorker = { id: "sess-q", running: true, waitingForMemory: true as const, heldBy: null, checkout: "/clones/q", startedAt: 1, lastActiveAt: 1 };

test("words to a PR worker waiting for memory never hold the station's pass: they reach it once its start is admitted", async () => {
	const admitted = Promise.withResolvers<void>();
	const { io, heard, settled } = restoringIo(async () => {}, () => undefined, admitted.promise);
	await io.workers.send(queuedWorker, "Rebase onto main", ["brief"], "r1");
	await io.workers.relay(queuedWorker, { by: "user", text: "Look at the flaky test too" });
	const prompts = () => heard.filter((line) => line.startsWith("prompt "));
	expect(prompts()).toEqual([]);
	admitted.resolve();
	await settled();
	expect(prompts()).toEqual(["prompt sess-q: Rebase onto main", "prompt sess-q: Look at the flaky test too"]);
});

test("a PR worker neither on the board nor in the archive answers as gone after one try, naming it, and nothing is sent", async () => {
	const { io, heard } = restoringIo(async (id) => { throw new Error(`The session "${id}" is not in the archive.`); }, () => undefined);
	const sent = io.workers.relay(archivedWorker, { by: "user", text: "Rebase onto main" });
	await expect(sent).rejects.toBeInstanceOf(SessionGone);
	await expect(sent).rejects.toMatchObject({ sessionId: "sess-w" });
	await expect(io.workers.send(archivedWorker, "Rebase onto main", ["brief"], "r1")).rejects.toBeInstanceOf(SessionGone);
	expect(heard).toEqual(["restore sess-w", "restore sess-w"]);
});

test("an auto-merge or rebase GitHub refuses names the repository and the PR in its error", async () => {
	const githubRunnerOf = githubRunnersOf({
		gate: createRateLimitGate({ now: () => 0, random: () => 0 }),
		now: () => 0,
		warn: () => {},
		sleep: async () => {},
		runnerFor: () => ({ run: async () => ({ exitCode: 1, stdout: "", stderr: "GraphQL: Pull request is in clean status (enablePullRequestAutoMerge)" }) }),
	});
	const settings = { me: "brian", reviewBot: "coderabbitai", botRoundLimit: 3, owner: "acme", repo: "repo", workspaceRepo: "monorepo", capacity: 30, flakyTickets: { team: "THE", project: "Flaky tests" }, guided: null, firstLine: null, workingHours: ALWAYS_WORKING, reviewWindowHours: 24, statePath: "/state/prs.json"};
	const dir = await mkdtemp(join(tmpdir(), "tend-prs-refused-"));
	try {
		const { within, current } = activationScopeOf<Activation>("PRs");
		const io = tendIoOf(settings, {} as WorkerDelegation, {} as Mailbox<Report>, current, { station: "fixers", headChecks: async () => ({ kind: "not-asked" as const }), now: () => 0, pause: async () => {}, githubLine: () => null, environment: {}, databaseWrites: createDatabaseWrites({ root: dir }), gate: createRateLimitGate({ now: () => 0, random: () => 0 }), githubRunnerOf, stationId: "fixers", workersStationId: "workers", backlogStationId: "backlog", newId: () => "mail-1", squashCheckout: async () => { throw new Error("no clone here"); }, localRunnerOf: () => { throw new Error("no git here"); }, cheapOf: () => { throw new Error("no cheap model here"); }, leadMail: async () => { throw new Error("no lead here"); }, leases: memoryLeases(), checkoutExists: async () => true, reply: async () => {} });
		const activation: Activation = { tend: {} as PrsTend, ctx: { signal: new AbortController().signal } as StationProps };
		await within(activation, async () => {
			await expect(io.github.autoMerge(7, true, "rebase")).rejects.toThrow("auto-merge on acme/repo#7 refused: gh exited with status 1. GraphQL: Pull request is in clean status");
			await expect(io.github.updateBranch(7)).rejects.toThrow("rebase on acme/repo#7 refused: gh exited with status 1. GraphQL: Pull request is in clean status");
		});
	} finally {
		await rmdir(dir);
	}
});

test("a review GitHub answers with a 4xx is a refusal that names the PR and GitHub's words; a server error is not", async () => {
	let stderr = "gh: Unprocessable Entity (HTTP 422)";
	const githubRunnerOf = githubRunnersOf({
		gate: createRateLimitGate({ now: () => 0, random: () => 0 }),
		now: () => 0,
		warn: () => {},
		sleep: async () => {},
		runnerFor: () => ({ run: async () => ({ exitCode: 1, stdout: "", stderr }) }),
	});
	const settings = { me: "brian", reviewBot: "coderabbitai", botRoundLimit: 3, owner: "acme", repo: "repo", workspaceRepo: "monorepo", capacity: 30, flakyTickets: { team: "THE", project: "Flaky tests" }, guided: null, firstLine: null, workingHours: ALWAYS_WORKING, reviewWindowHours: 24, statePath: "/state/prs.json"};
	const dir = await mkdtemp(join(tmpdir(), "tend-prs-review-refused-"));
	try {
		const { within, current } = activationScopeOf<Activation>("PRs");
		const io = tendIoOf(settings, {} as WorkerDelegation, {} as Mailbox<Report>, current, { station: "fixers", headChecks: async () => ({ kind: "not-asked" as const }), now: () => 0, pause: () => new Promise(() => {}), githubLine: () => null, environment: {}, databaseWrites: createDatabaseWrites({ root: dir }), gate: createRateLimitGate({ now: () => 0, random: () => 0 }), githubRunnerOf, stationId: "fixers", workersStationId: "workers", backlogStationId: "backlog", newId: () => "mail-1", squashCheckout: async () => { throw new Error("no clone here"); }, localRunnerOf: () => { throw new Error("no git here"); }, cheapOf: () => { throw new Error("no cheap model here"); }, leadMail: async () => { throw new Error("no lead here"); }, leases: memoryLeases(), checkoutExists: async () => true, reply: async () => {} });
		const activation: Activation = { tend: {} as PrsTend, ctx: { signal: new AbortController().signal } as StationProps };
		const review = { kind: "reviewed" as const, head: "a".repeat(40), summary: "looks right", verdict: "APPROVE" as const, findings: [], land: true, heldFor: [], why: "small" };
		await within(activation, async () => {
			const refused = await io.github.post(7, review, review.head, "APPROVE").then(() => null, (error: unknown) => error);
			expect(refused).toBeInstanceOf(Refused);
			expect((refused as Error).message).toContain("review on acme/repo#7 refused: gh exited with status 1. gh: Unprocessable Entity (HTTP 422)");
			stderr = "gh: Bad Gateway (HTTP 502)";
			const failed = await io.github.post(7, review, review.head, "APPROVE").then(() => null, (error: unknown) => error);
			expect(failed).not.toBeInstanceOf(Refused);
		});
	} finally {
		await rmdir(dir);
	}
});

const rosterIoOf = (tend: PrsTend, ctx: StationProps, workers: readonly string[], dir: string, roleOf: (id: string) => string = () => "background") => {
	const delegation = { reconcile: async () => ({ workers: workers.map((id) => ({ slot: id, sessionId: id, role: roleOf(id), origin: { kind: "station", stationId: "fixers" }, supervisor: null, root: id, depth: 0, goal: `Fix PR for ${id}`, state: "running", createdAt: "2026-10-27T20:00:00.000Z" })) }) } as unknown as WorkerDelegation;
	const settings = { me: "brian", reviewBot: "coderabbitai", botRoundLimit: 3, owner: "acme", repo: "repo", workspaceRepo: "monorepo", capacity: 30, flakyTickets: { team: "THE", project: "Flaky tests" }, guided: null, firstLine: null, workingHours: ALWAYS_WORKING, reviewWindowHours: 24, statePath: "/state/prs.json"};
	return tendIoOf(settings, delegation, {} as Mailbox<Report>, () => ({ tend, ctx }), { station: "fixers", headChecks: async () => ({ kind: "not-asked" as const }), now: () => Date.parse("2026-10-27T20:02:12Z"), pause: () => new Promise(() => {}), githubLine: () => null, environment: {}, databaseWrites: createDatabaseWrites({ root: dir }), gate: createRateLimitGate({ now: () => 0, random: () => 0 }), githubRunnerOf: () => { throw new Error("no gh here"); }, stationId: "fixers", workersStationId: "workers", backlogStationId: "backlog", newId: () => "mail-1", squashCheckout: async () => { throw new Error("no clone here"); }, localRunnerOf: () => { throw new Error("no git here"); }, cheapOf: () => { throw new Error("no cheap model here"); }, leadMail: async () => { throw new Error("no lead here"); }, leases: memoryLeases(), checkoutExists: async () => true, reply: async () => {} });
};
const drawsSettled = () => new Promise<void>((resolve) => setImmediate(resolve));
const snapshotOf = (ids: readonly string[]) => ({ sessions: ids.map((id) => ({ id, alive: true, lastActiveAt: "2026-10-27T20:01:00.000Z" })) }) as unknown as StationProps;

test("a worker whose session was removed after the tick's snapshot is skipped without a card, and the next worker is still drawn", async () => {
	const live = new Set(["sess-gone", "sess-next"]);
	const drawn: string[] = [];
	const tend = { sessions: {
		draw: async (id: string) => {
			if (id === "sess-gone") { live.delete(id); throw new Error(`The session "${id}" does not exist.`); }
			drawn.push(id);
		},
		await: async ({ session }: { session: { id: string } }) => (live.has(session.id) ? { kind: "timeout" } : { kind: "session", state: "gone" }),
	} } as unknown as PrsTend;
	const dir = await mkdtemp(join(tmpdir(), "tend-prs-vanished-"));
	try {
		const io = rosterIoOf(tend, snapshotOf(["sess-gone", "sess-next"]), ["sess-gone", "sess-next"], dir);
		await io.roster(UNWATCHED.step);
		await drawsSettled();
		const roster = await io.roster(UNWATCHED.step);
		expect(drawn).toEqual(["sess-next"]);
		expect(roster.some((entry) => entry.cardRefused !== undefined)).toBe(false);
	} finally {
		await rmdir(dir);
	}
});

test("a reload between the roster's reconcile and its draws draws every card with the live activation and reports no refusal", async () => {
	const drawnBy: string[] = [];
	const handleOf = (name: string, isRetired: () => boolean) => ({ sessions: {
		draw: async (id: string) => {
			if (isRetired()) throw new Error('The station "fixers" was reloaded; this handle belongs to a retired activation.');
			drawnBy.push(`${name}:${id}`);
		},
		await: async () => ({ kind: "timeout" }),
	} }) as unknown as PrsTend;
	let reloaded = false;
	const retired = handleOf("retired", () => reloaded);
	const live = handleOf("live", () => false);
	const ctx = snapshotOf(["sess-a", "sess-b"]);
	const delegation = { reconcile: async () => {
		reloaded = true;
		return { workers: ["sess-a", "sess-b"].map((id) => ({ slot: id, sessionId: id, role: "background", origin: { kind: "station", stationId: "fixers" }, supervisor: null, root: id, depth: 0, goal: `Fix PR for ${id}`, state: "running", createdAt: "2026-10-27T20:00:00.000Z" })) };
	} } as unknown as WorkerDelegation;
	const settings = { me: "brian", reviewBot: "coderabbitai", botRoundLimit: 3, owner: "acme", repo: "repo", workspaceRepo: "monorepo", capacity: 30, flakyTickets: { team: "THE", project: "Flaky tests" }, guided: null, firstLine: null, workingHours: ALWAYS_WORKING, reviewWindowHours: 24, statePath: "/state/prs.json"};
	const dir = await mkdtemp(join(tmpdir(), "tend-prs-reloaded-roster-"));
	try {
		const io = tendIoOf(settings, delegation, {} as Mailbox<Report>, () => ({ tend: reloaded ? live : retired, ctx }), { station: "fixers", headChecks: async () => ({ kind: "not-asked" as const }), now: () => Date.parse("2026-10-27T20:02:12Z"), pause: () => new Promise(() => {}), githubLine: () => null, environment: {}, databaseWrites: createDatabaseWrites({ root: dir }), gate: createRateLimitGate({ now: () => 0, random: () => 0 }), githubRunnerOf: () => { throw new Error("no gh here"); }, stationId: "fixers", workersStationId: "workers", backlogStationId: "backlog", newId: () => "mail-1", squashCheckout: async () => { throw new Error("no clone here"); }, localRunnerOf: () => { throw new Error("no git here"); }, cheapOf: () => { throw new Error("no cheap model here"); }, leadMail: async () => { throw new Error("no lead here"); }, leases: memoryLeases(), checkoutExists: async () => true, reply: async () => {} });
		await io.roster(UNWATCHED.step);
		await drawsSettled();
		const roster = await io.roster(UNWATCHED.step);
		expect(drawnBy).toEqual(["live:sess-a", "live:sess-b"]);
		expect(roster.some((entry) => entry.cardRefused !== undefined)).toBe(false);
	} finally {
		await rmdir(dir);
	}
});

test("a worker still listed whose card the daemon refuses carries the refusal to its PR, and the other workers are still drawn", async () => {
	const drawn: string[] = [];
	const tend = { sessions: {
		draw: async (id: string) => {
			if (id === "sess-refused") throw new Error("The card is too large.");
			drawn.push(id);
		},
		await: async () => ({ kind: "timeout" }),
	} } as unknown as PrsTend;
	const dir = await mkdtemp(join(tmpdir(), "tend-prs-refused-card-"));
	try {
		const io = rosterIoOf(tend, snapshotOf(["sess-refused", "sess-next"]), ["sess-refused", "sess-next"], dir);
		await io.roster(UNWATCHED.step);
		await drawsSettled();
		const roster = await io.roster(UNWATCHED.step);
		await drawsSettled();
		expect(drawn).toEqual(["sess-next"]);
		expect(roster.find((entry) => entry.id === "sess-refused")?.cardRefused).toBe("Could not draw the worker card of sess-refused: The card is too large.");
		expect(roster.find((entry) => entry.id === "sess-next")?.cardRefused).toBeUndefined();
	} finally {
		await rmdir(dir);
	}
});

test("a worker whose card has not changed is drawn once, and the next roster read draws nothing", async () => {
	const drawn: string[] = [];
	const tend = { sessions: { draw: async (id: string) => { drawn.push(id); }, await: async () => ({ kind: "timeout" }) } } as unknown as PrsTend;
	const dir = await mkdtemp(join(tmpdir(), "tend-prs-unchanged-cards-"));
	try {
		const io = rosterIoOf(tend, snapshotOf(["sess-a", "sess-b"]), ["sess-a", "sess-b"], dir);
		await io.roster(UNWATCHED.step);
		await drawsSettled();
		expect(drawn).toEqual(["sess-a", "sess-b"]);
		await io.roster(UNWATCHED.step);
		await drawsSettled();
		expect(drawn).toEqual(["sess-a", "sess-b"]);
	} finally {
		await rmdir(dir);
	}
});

test("a worker whose card changed is drawn again, and only that one", async () => {
	const drawn: string[] = [];
	const roles = new Map([["sess-a", "background"], ["sess-b", "background"]]);
	const tend = { sessions: { draw: async (id: string) => { drawn.push(id); }, await: async () => ({ kind: "timeout" }) } } as unknown as PrsTend;
	const dir = await mkdtemp(join(tmpdir(), "tend-prs-changed-card-"));
	try {
		const io = rosterIoOf(tend, snapshotOf(["sess-a", "sess-b"]), ["sess-a", "sess-b"], dir, (id) => roles.get(id) ?? "");
		await io.roster(UNWATCHED.step);
		await drawsSettled();
		roles.set("sess-b", "foreground");
		await io.roster(UNWATCHED.step);
		await drawsSettled();
		expect(drawn).toEqual(["sess-a", "sess-b", "sess-b"]);
	} finally {
		await rmdir(dir);
	}
});

test("the roster read answers while a card draw hangs, and names its reconcile and database reads as their own steps", async () => {
	const steps: string[] = [];
	const step = <A>(label: string, work: () => Promise<A>): Promise<A> => { steps.push(label); return work(); };
	const tend = { sessions: { draw: () => new Promise(() => {}), await: async () => ({ kind: "timeout" }) } } as unknown as PrsTend;
	const dir = await mkdtemp(join(tmpdir(), "tend-prs-hung-draw-"));
	try {
		const io = rosterIoOf(tend, snapshotOf(["sess-a"]), ["sess-a"], dir);
		expect((await io.roster(step)).map((session) => session.id)).toEqual(["sess-a"]);
		expect((await io.roster(step)).map((session) => session.id)).toEqual(["sess-a"]);
		expect(steps).toEqual(["the worker reconcile", "the database writes read", "the worker reconcile", "the database writes read"]);
	} finally {
		await rmdir(dir);
	}
});
