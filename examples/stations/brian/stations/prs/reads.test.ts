import { expect, test } from "bun:test";

import { budgetedRunner, createRateLimitGate } from "./lib/github-budget";
import { cautiousGitHubRunner, createGitHubCommandService, GITHUB_CONCURRENCY } from "./lib/github-service";
import type { ManagedCommandOptions, ManagedCommandResult } from "./lib/managed-command";
import { PAGE_BYTES, prReads } from "./reads";

type Call = { argv: readonly string[]; options: ManagedCommandOptions | undefined };
type Answer = ManagedCommandResult | Error;

const ok = (body: unknown): ManagedCommandResult => ({ exitCode: 0, stdout: typeof body === "string" ? body : JSON.stringify(body), stderr: "" });
const failed = (stderr: string): ManagedCommandResult => ({ exitCode: 1, stdout: "", stderr });
const queryOf = (argv: readonly string[]) => argv.find((arg) => arg.startsWith("query="))?.slice("query=".length) ?? "";
const variable = (argv: readonly string[], name: string) => argv.find((arg) => arg.startsWith(`${name}=`))?.slice(name.length + 1);

const world = (answer: (argv: readonly string[]) => Answer, sized: (argv: readonly string[], options: ManagedCommandOptions | undefined) => Answer | null = () => null) => {
	const calls: Call[] = [];
	const at = 1_000_000;
	const service = createGitHubCommandService({ record: () => {}, now: () => at, requestId: () => `r${calls.length}`, pid: 1, concurrency: GITHUB_CONCURRENCY });
	const fake = {
		run: async (argv: readonly string[], options?: ManagedCommandOptions) => {
			calls.push({ argv, options });
			const answered = sized(argv, options) ?? answer(argv);
			if (answered instanceof Error) throw answered;
			return answered;
		},
	};
	const runner = budgetedRunner(cautiousGitHubRunner(fake, service), { gate: createRateLimitGate({ now: () => at, random: () => 0 }), now: () => at, warn: () => {}, sleep: async () => {} });
	return { calls, reads: prReads({ runner, repository: "acme/widgets", managed: ["acme/widgets", "acme/gears"], headChecks: async () => ({ kind: "not-asked" }) }) };
};

const HEAD = "a".repeat(40);
const OLD = "b".repeat(40);
const prNode = (number: number, extra: Record<string, unknown> = {}) => ({
	number, repository: { nameWithOwner: "acme/widgets" }, title: `PR ${number}`, state: "OPEN", isDraft: false, baseRefName: "main", headRefName: `topic-${number}`, headRefOid: HEAD, updatedAt: "2026-10-23T10:00:00Z", reviewDecision: "REVIEW_REQUIRED",
	reviewThreads: { totalCount: 1, nodes: [{ isResolved: false }] },
	commits: { nodes: [{ commit: { oid: HEAD, statusCheckRollup: { contexts: { nodes: [{ __typename: "CheckRun", name: "test", status: "COMPLETED", conclusion: "SUCCESS" }] } } } }] },
	...extra,
});
const viewed = (pullRequest: Record<string, unknown>) => ok({ data: { repository: { pullRequest: { number: 7, title: "PR 7", state: "OPEN", isDraft: false, url: "https://github.com/acme/widgets/pull/7", baseRefName: "main", headRefName: "topic", headRefOid: HEAD, ...pullRequest } } } });
const page = (nodes: unknown[], total = nodes.length) => ({ totalCount: total, pageInfo: { hasNextPage: false, endCursor: null }, nodes });

test("find answers the rows it shows, how many there are and how to get the rest", async () => {
	const { reads } = world(() => ok({ data: { search: { issueCount: 15, pageInfo: { hasNextPage: true, endCursor: "c9" }, nodes: Array.from({ length: 9 }, (_, index) => prNode(index + 1)) } } }));
	const found = await reads.find({ author: "me", limit: 9 });
	expect(found.items).toHaveLength(9);
	expect(found).toMatchObject({ shown: 9, total: 15, next: { author: "me", limit: 9, after: "c9", repo: "acme/widgets" } });
	expect(found.items[0]).toEqual({ number: 1, title: "PR 1", state: "OPEN", draft: false, base: "main", head: "topic-1", headSha: HEAD, ci: "passing", reviewDecision: "review required", unresolvedThreads: 1, updatedAt: "2026-10-23T10:00:00Z" });
});

test("find asks GitHub's search for me, the state and the text", async () => {
	const { reads, calls } = world(() => ok({ data: { search: { issueCount: 0, pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] } } }));
	const found = await reads.find({ author: "me", state: "closed", head: "fix/x", text: "flaky" });
	expect(found).toMatchObject({ shown: 0, total: 0, next: null });
	expect(variable(calls[0]!.argv, "q")).toBe(`repo:acme/widgets is:pr is:closed is:unmerged author:@me head:"fix/x" flaky`);
});

const emptySearch = () => ok({ data: { search: { issueCount: 0, pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] } } });

test("find refuses text holding a search qualifier, before asking GitHub", async () => {
	const { reads, calls } = world(emptySearch);
	for (const text of ["repo:other/x fix", "fix org:other", "-is:draft fix", "fix\tuser:someone"]) {
		expect(await refusal(reads.find({ text }))).toBe("text is plain words; use the author, state, head, base or commit inputs instead of qualifiers");
	}
	expect(calls).toHaveLength(0);
});

test("find refuses an author, head or base that is not a login or branch name, naming the input", async () => {
	const { reads, calls } = world(emptySearch);
	expect(await refusal(reads.find({ author: "a b" }))).toContain("author");
	expect(await refusal(reads.find({ author: "x repo:y" }))).toContain("author");
	expect(await refusal(reads.find({ head: "x:y" }))).toContain("head");
	expect(await refusal(reads.find({ base: "main repo:other/x" }))).toContain("base");
	expect(await refusal(reads.find({ base: 'a"b' }))).toContain("base");
	expect(calls).toHaveLength(0);
});

test("find drops a row from another repository and counts only its own", async () => {
	const { reads } = world(() => ok({ data: { search: { issueCount: 3, pageInfo: { hasNextPage: false, endCursor: null }, nodes: [prNode(1), prNode(2, { repository: { nameWithOwner: "other/x" } }), prNode(3)] } } }));
	const found = await reads.find({});
	expect(found.items.map((row) => row.number)).toEqual([1, 3]);
	expect(found).toMatchObject({ shown: 2, total: 2, next: null });
});

test("find still takes me, a limit, plain words and a branch with a slash", async () => {
	const { reads, calls } = world(emptySearch);
	await reads.find({ author: "me", limit: 3, text: "flaky login test", base: "release/1.2" });
	expect(variable(calls[0]!.argv, "q")).toBe('repo:acme/widgets is:pr is:open author:@me base:"release/1.2" flaky login test');
	expect(variable(calls[0]!.argv, "first")).toBe("3");
	await reads.find({ author: "some-login" });
	expect(variable(calls[1]!.argv, "q")).toBe("repo:acme/widgets is:pr is:open author:some-login");
});

test("a merged pull request reads MERGED and a closed unmerged one reads CLOSED", async () => {
	const { reads } = world(() => ok({ data: { search: { issueCount: 2, pageInfo: { hasNextPage: false, endCursor: null }, nodes: [prNode(1, { state: "MERGED" }), prNode(2, { state: "CLOSED" })] } } }));
	const found = await reads.find({ state: "all" });
	expect(found.items.map((row) => row.state)).toEqual(["MERGED", "CLOSED"]);
});

test("find by commit looks the commit's pulls up and reads their rows", async () => {
	const { reads, calls } = world((argv) => (argv[2]?.includes("/commits/") === true ? ok([{ number: 4 }]) : ok({ data: { repository: { pr4: prNode(4, { state: "MERGED" }) } } })));
	const found = await reads.find({ commit: "abc123" });
	expect(calls[0]!.argv[2]).toBe("repos/acme/widgets/commits/abc123/pulls?per_page=100");
	expect(found).toMatchObject({ shown: 1, total: 1, next: null, items: [{ number: 4, state: "MERGED" }] });
});

test("view checks counts only the head commit: failing first, skipped listed but never failing", async () => {
	const { reads } = world(() => viewed({ commits: { nodes: [
		{ commit: { oid: OLD, statusCheckRollup: { contexts: page([{ __typename: "CheckRun", databaseId: 1, name: "lint", status: "COMPLETED", conclusion: "FAILURE", detailsUrl: "u0" }]) } } },
		{ commit: { oid: HEAD, statusCheckRollup: { contexts: page([
			{ __typename: "CheckRun", databaseId: 2, name: "docs", status: "COMPLETED", conclusion: "SKIPPED", detailsUrl: "u1" },
			{ __typename: "CheckRun", databaseId: 3, name: "deploy", status: "COMPLETED", conclusion: "SKIPPED", detailsUrl: "u2" },
			{ __typename: "CheckRun", databaseId: 4, name: "lint", status: "COMPLETED", conclusion: "SUCCESS", detailsUrl: "u3" },
			{ __typename: "CheckRun", databaseId: 5, name: "test", status: "COMPLETED", conclusion: "FAILURE", detailsUrl: "u4" },
		]) } } },
	] } }));
	const answer = await reads.view({ pr: 7, include: ["checks"] }) as { checks: { summary: string; items: { name: string; state: string; commit: string }[]; shown: number; total: number; next: null } };
	expect(answer.checks.summary).toBe("failing");
	expect(answer.checks.items.map((check) => [check.name, check.state])).toEqual([["test", "failing"], ["lint", "passing"], ["docs", "skipped"], ["deploy", "skipped"]]);
	expect(answer.checks.items.every((check) => check.commit === HEAD)).toBe(true);
	expect(answer.checks).toMatchObject({ shown: 4, total: 4, next: null });
});

test("skipped checks alone never make the summary failing", async () => {
	const { reads } = world(() => viewed({ commits: { nodes: [{ commit: { oid: HEAD, statusCheckRollup: { contexts: page([{ __typename: "CheckRun", databaseId: 2, name: "docs", status: "COMPLETED", conclusion: "SKIPPED", detailsUrl: "u" }]) } } }] } }));
	const answer = await reads.view({ pr: 7, include: ["checks"] }) as { checks: { summary: string } };
	expect(answer.checks.summary).toBe("passing");
});

test("view threads keeps outdated unresolved threads with both ids and full bodies", async () => {
	const long = "word ".repeat(2_000);
	const { reads } = world(() => viewed({ reviewThreads: page([{ id: "PRRT_kw1", isResolved: false, isOutdated: true, path: "src/a.ts", line: null, originalLine: 12, comments: page([{ databaseId: 991, author: { login: "ana" }, body: long, createdAt: "2026-10-22T09:00:00Z" }, { databaseId: 992, author: { login: "bo" }, body: "agreed", createdAt: "2026-10-22T10:00:00Z" }]) }]) }));
	const answer = await reads.view({ pr: 7, include: ["threads"] }) as { threads: { items: unknown[] } };
	expect(answer.threads.items).toEqual([{
		threadId: "PRRT_kw1", resolved: false, outdated: true, at: "src/a.ts:12",
		comments: [{ commentId: 991, author: "ana", body: long, createdAt: "2026-10-22T09:00:00Z" }, { commentId: 992, author: "bo", body: "agreed", createdAt: "2026-10-22T10:00:00Z" }],
	}]);
});

test("view reviews lists a pending review", async () => {
	const { reads } = world(() => viewed({ reviews: page([{ databaseId: 55, id: "PRR_1", state: "PENDING", author: { login: "me" }, body: "draft notes", submittedAt: null }]) }));
	const answer = await reads.view({ pr: 7, include: ["reviews"] }) as { reviews: { items: unknown[] } };
	expect(answer.reviews.items).toEqual([{ reviewId: 55, nodeId: "PRR_1", state: "PENDING", author: "me", body: "draft notes", submittedAt: null }]);
});

test("view timeline counts only the events it reads, in plain words", async () => {
	const { reads } = world(() => viewed({ timelineItems: { totalCount: 123, filteredCount: 2, pageInfo: { hasNextPage: false, endCursor: "t2" }, nodes: [
		{ __typename: "PullRequestReview", state: "CHANGES_REQUESTED", submittedAt: "2026-10-22T09:00:00Z", author: { login: "ana" } },
		{ __typename: "MergedEvent", createdAt: "2026-10-23T09:00:00Z", actor: { login: "bo" } },
	] } }));
	const answer = await reads.view({ pr: 7, include: ["timeline"] }) as { timeline: Record<string, unknown> };
	expect(answer.timeline).toEqual({ items: [{ event: "reviewed: changes requested", by: "ana", at: "2026-10-22T09:00:00Z" }, { event: "merged", by: "bo", at: "2026-10-23T09:00:00Z" }], shown: 2, total: 2, next: null });
});

test("view says a list is partial and names the call that continues it", async () => {
	const { reads, calls } = world(() => viewed({ comments: { totalCount: 130, pageInfo: { hasNextPage: true, endCursor: "k100" }, nodes: [{ databaseId: 1, id: "IC_1", author: { login: "ana" }, body: "hi", createdAt: "2026-10-22T09:00:00Z" }] } }));
	const answer = await reads.view({ pr: 7, include: ["comments"] }) as { comments: Record<string, unknown> };
	expect(answer.comments).toMatchObject({ shown: 1, total: 130, next: { repo: "acme/widgets", pr: 7, include: ["comments"], after: "k100" } });
	expect(String(answer.comments.more)).toContain("actions.prs.view");
	await reads.view(answer.comments.next as { pr: number; include: string[]; after: string });
	expect(variable(calls[1]!.argv, "after")).toBe("k100");
});

test("view reads the body, checks and threads by default and pages a long body", async () => {
	const body = "line\n".repeat((PAGE_BYTES * 3) / 10);
	const { reads, calls } = world(() => viewed({ body, reviewThreads: page([]), commits: { nodes: [] } }));
	const answer = await reads.view({ pr: 7 }) as { body: { text: string; page: number; pages: number; next: unknown }; checks: { summary: string } };
	expect(queryOf(calls[0]!.argv)).toContain("reviewThreads");
	expect(answer.checks.summary).toBe("none");
	expect(answer.body).toMatchObject({ page: 1, pages: 2, next: { pr: 7, include: ["body"], page: 2 } });
	const second = await reads.view({ pr: 7, include: ["body"], page: 2 }) as { body: { text: string; next: unknown } };
	expect(answer.body.text + second.body.text).toBe(body);
	expect(second.body.next).toBeNull();
});

const patchOf = (path: string, bytes: number) => `@@ ${path} @@\n${"+x\n".repeat(Math.ceil(bytes / 3))}`;
type Paged = { files: { path: string; part?: string }[]; remaining: string[]; next: { pr: number; page: number } | null };
const paged = (answer: unknown) => answer as Paged;
type Tail = { log: string | null; next: { pr: number; check: string; page: number } | null };
const tailOf = (answer: unknown) => answer as Tail;
const filesOf = (files: { path: string; bytes: number }[]) => ok(files.map((file) => JSON.stringify({ filename: file.path, status: "modified", additions: 1, deletions: 0, patch: patchOf(file.path, file.bytes) })).join("\n"));

test("diff past the byte limit names every file not shown, and page 2 continues", async () => {
	const files = [{ path: "a.ts", bytes: 15_000 }, { path: "b.ts", bytes: 15_000 }, { path: "c.ts", bytes: 15_000 }, { path: "d.ts", bytes: 15_000 }];
	const { reads } = world(() => filesOf(files));
	const first = paged(await reads.diff({ pr: 7 }));
	expect(first.files.map((file) => file.path)).toEqual(["a.ts", "b.ts"]);
	expect(first).toMatchObject({ page: 1, pages: 2, totalFiles: 4, remaining: ["c.ts", "d.ts"], next: { pr: 7, page: 2 } });
	const second = paged(await reads.diff(first.next!));
	expect(second.files.map((file) => file.path)).toEqual(["c.ts", "d.ts"]);
	expect(second).toMatchObject({ remaining: [], next: null });
});

test("diff splits one file too big for a page across pages, saying which part", async () => {
	const { reads } = world(() => filesOf([{ path: "huge.ts", bytes: PAGE_BYTES * 2 }]));
	const first = paged(await reads.diff({ pr: 7 }));
	expect(first.files[0]).toMatchObject({ path: "huge.ts", part: "1 of 3" });
	expect(first.remaining).toEqual(["huge.ts"]);
});

test("diff nameOnly answers only paths and counts, filtered by glob", async () => {
	const { reads } = world(() => filesOf([{ path: "src/a.ts", bytes: 10 }, { path: "docs/b.md", bytes: 10 }]));
	expect(await reads.diff({ pr: 7, nameOnly: true, files: ["src/**"] })).toEqual({ repo: "acme/widgets", pr: 7, items: [{ path: "src/a.ts", status: "modified", additions: 1, deletions: 0 }], shown: 1, total: 1, next: null });
});

const checksAnswer = (nodes: unknown[]) => viewed({ commits: { nodes: [{ commit: { oid: HEAD, statusCheckRollup: { contexts: page(nodes) } } }] } });

test("logs for an external status answers plainly that there is no log", async () => {
	const { reads } = world(() => checksAnswer([{ __typename: "StatusContext", context: "vercel", state: "FAILURE", targetUrl: "https://vercel.example/x" }]));
	const answer = await reads.logs({ pr: 7, check: "vercel" });
	expect(answer.log).toBeNull();
	expect(answer).toMatchObject({ check: "vercel", why: expect.stringContaining("No log: vercel is an external status") });
});

test("logs answers the failed step's tail, paged from the end", async () => {
	const log = [...Array.from({ length: 250 }, (_, index) => `t line ${index + 1}`), "t ##[error]Process completed with exit code 1.", "t Post job cleanup."].join("\n");
	const { reads } = world((argv) => {
		if (argv[2] === "graphql") return checksAnswer([{ __typename: "CheckRun", databaseId: 42, name: "test", status: "COMPLETED", conclusion: "FAILURE", detailsUrl: "u" }]);
		if (argv[2] === "repos/acme/widgets/actions/jobs/42") return ok({ steps: [{ name: "Setup", conclusion: "success" }, { name: "Run tests", conclusion: "failure" }] });
		return ok(log);
	});
	const tail = tailOf(await reads.logs({ pr: 7, check: "test" }));
	expect(tail).toMatchObject({ step: "Run tests", fromLine: 52, toLine: 251, ofLines: 251, page: 1, pages: 2, next: { pr: 7, check: "test", page: 2 } });
	expect(tail.log?.split("\n").at(-1)).toBe("t ##[error]Process completed with exit code 1.");
	const earlier = await reads.logs(tail.next!);
	expect(earlier).toMatchObject({ fromLine: 1, toLine: 51, next: null });
});

const failedTest = (logs: (argv: readonly string[]) => Answer, detailsUrl = "u") => (argv: readonly string[]): Answer => {
	if (argv[2] === "graphql") return checksAnswer([{ __typename: "CheckRun", databaseId: 42, name: "test", status: "COMPLETED", conclusion: "FAILURE", detailsUrl }]);
	if (argv[2] === "repos/acme/widgets/actions/jobs/42") return ok({ steps: [{ name: "Run tests", conclusion: "failure" }] });
	return logs(argv);
};
const ESCAPES_REFUSED = "the response contains terminal escape sequences; pass --allow-escape-sequences to output it anyway";

test("logs holding terminal escape sequences are read with gh's flag for them", async () => {
	const { reads } = world(failedTest((argv) => (argv.includes("--allow-escape-sequences") ? ok("t ##[error]boom") : failed(ESCAPES_REFUSED))));
	expect((await reads.logs({ pr: 7, check: "test" })).log).toBe("t ##[error]boom");
});

test("a gh that does not know the escape-sequence flag is asked again without it", async () => {
	const { reads, calls } = world(failedTest((argv) => (argv.includes("--allow-escape-sequences") ? failed("unknown flag: --allow-escape-sequences\n\nUsage:  gh api <endpoint> [flags]") : ok("t ##[error]boom"))));
	expect((await reads.logs({ pr: 7, check: "test" })).log).toBe("t ##[error]boom");
	expect(calls.filter((call) => call.argv.some((arg) => arg.endsWith("/logs")))).toHaveLength(2);
});

test("a log too large to fetch whole answers its last error from the kept tail and says the earlier part was cut", async () => {
	const tail = ["rtial line", "t line 1", "t ##[error]integration test failed", "t Post job cleanup."].join("\n");
	const { reads } = world(failedTest(() => ok(""), "https://github.com/acme/widgets/actions/runs/1/job/42"), (argv, options) => {
		if (!argv.some((arg) => arg.endsWith("/logs"))) return null;
		if (options?.keepTail !== true) return new Error("gh produced too much output.");
		return { ...ok(tail), cut: true };
	});
	const answer = await reads.logs({ pr: 7, check: "test" });
	expect(answer).toMatchObject({ log: "t line 1\nt ##[error]integration test failed", fromLine: 1, toLine: 2, ofLines: 2 });
	const { cut } = answer as { cut: string };
	expect(cut).toContain("too large to fetch whole");
	expect(cut).toContain("The full log is at https://github.com/acme/widgets/actions/runs/1/job/42.");
});

test("terminal escape sequences are stripped, so a colored error line is the last error", async () => {
	const log = ["\x1b]0;title\x07t start", "\x1b[31m##[error]boom\x1b[0m", "\x1b(Bt Post job cleanup."].join("\n");
	const { reads } = world(failedTest(() => ok(log)));
	const answer = await reads.logs({ pr: 7, check: "test" });
	expect(answer.log).toBe("t start\n##[error]boom");
});

test("no read needs a working directory, and repo defaults to the station's repository", async () => {
	const { reads, calls } = world((argv) => {
		if (argv[2] === "graphql" && queryOf(argv).includes("search(")) return ok({ data: { search: { issueCount: 0, pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] } } });
		if (argv[2] === "graphql") return checksAnswer([{ __typename: "StatusContext", context: "ci", state: "SUCCESS", targetUrl: null }]);
		return filesOf([]);
	});
	await reads.find({});
	await reads.view({ pr: 7 });
	await reads.diff({ pr: 7 });
	await reads.logs({ pr: 7, check: "ci" });
	expect(calls.length).toBeGreaterThanOrEqual(4);
	expect(calls.every((call) => call.options?.cwd === undefined)).toBe(true);
	expect(calls.every((call) => call.argv.join(" ").includes("acme/widgets") || (variable(call.argv, "owner") === "acme" && variable(call.argv, "name") === "widgets"))).toBe(true);
	await reads.view({ pr: 7, repo: "acme/gears" });
	expect(variable(calls.at(-1)!.argv, "name")).toBe("gears");
});

const refusal = async (read: Promise<unknown>) => {
	try { await read; }
	catch (error) { return (error as Error).message; }
	throw new Error("the read answered instead of refusing");
};

test("a repository the station does not manage is refused, naming the ones it does", async () => {
	const { reads, calls } = world(() => ok({}));
	const said = await refusal(reads.find({ repo: "someone/else" }));
	expect(said).toContain("acme/widgets, acme/gears");
	expect(calls).toHaveLength(0);
});

test("an unknown pull request says so and how to find the right one", async () => {
	const { reads } = world(() => ({ exitCode: 1, stdout: JSON.stringify({ errors: [{ message: "Could not resolve to a PullRequest with the number of 999." }] }), stderr: "gh: Could not resolve to a PullRequest with the number of 999." }));
	const said = await refusal(reads.view({ pr: 999 }));
	expect(said).toContain("#999");
	expect(said).toContain("actions.prs.find");
});

test("a bad include value lists the valid ones", async () => {
	const { reads } = world(() => ok({}));
	const said = await refusal(reads.view({ pr: 7, include: ["body", "commits"] }));
	expect(said).toContain('"commits"');
	expect(said).toContain("body, checks, threads, comments, reviews, timeline, files");
});

test("an unknown check name lists the pull request's checks", async () => {
	const { reads } = world(() => checksAnswer([{ __typename: "CheckRun", databaseId: 1, name: "lint", status: "COMPLETED", conclusion: "SUCCESS", detailsUrl: "u" }, { __typename: "StatusContext", context: "vercel", state: "SUCCESS", targetUrl: null }]));
	const said = await refusal(reads.logs({ pr: 7, check: "tests" }));
	expect(said).toContain('no check named "tests"');
	expect(said).toContain("lint, vercel");
});

test("a spent rate limit says when to retry", async () => {
	const { reads } = world((argv) => (argv[2] === "rate_limit" ? failed("") : failed("gh: API rate limit exceeded for user. [rate reset in 12m0s]")));
	const said = await refusal(reads.find({}));
	expect(said).toContain("rate limit is spent");
	expect(said).toMatch(/Retry after \d/);
});

test("a timeout is tried again inside the service, then said to be safe to retry", async () => {
	const { reads, calls } = world(() => new Error("gh timed out after 30000ms."));
	const said = await refusal(reads.view({ pr: 7 }));
	expect(calls.length).toBeGreaterThan(1);
	expect(said).toContain("safe to retry");
	expect(said).not.toContain("30000ms");
});

test("a 5xx from GitHub is tried again, then said to be safe to retry", async () => {
	let tries = 0;
	const { reads } = world(() => {
		tries += 1;
		return failed("gh: HTTP 502: Bad Gateway");
	});
	const said = await refusal(reads.diff({ pr: 7 }));
	expect(tries).toBeGreaterThan(1);
	expect(said).toContain("safe to retry");
	expect(said).not.toContain("502");
});

test("an auth failure says gh is not signed in on that machine", async () => {
	const { reads } = world(() => failed("To get started with GitHub CLI, please run:  gh auth login"));
	expect(await refusal(reads.find({}))).toContain("gh is not signed in");
});

test("a spawn failure never surfaces the raw error", async () => {
	const { reads } = world(() => new Error("ENOENT: posix_spawn 'gh'\n    at spawn (native)"));
	const said = await refusal(reads.find({}));
	expect(said).toContain("gh could not start");
	expect(said).not.toContain("posix_spawn");
});

test("heads reads every named PR's current head in one GitHub read", async () => {
	const { calls, reads } = world(() => ok({ data: { repository: { pr12: { headRefOid: HEAD }, pr13: { headRefOid: OLD } } } }));
	expect([...await reads.heads([12, 13])]).toEqual([[12, HEAD], [13, OLD]]);
	expect(calls).toHaveLength(1);
	expect(queryOf(calls[0]!.argv)).toContain("pr12: pullRequest(number: 12) { headRefOid } pr13: pullRequest(number: 13) { headRefOid }");
	expect(variable(calls[0]!.argv, "owner")).toBe("acme");
});
