import { expect, test } from "bun:test";

import { budgetedRunner, createRateLimitGate } from "../github-budget";
import { cautiousGitHubRunner, createGitHubCommandService, GITHUB_CONCURRENCY } from "../github-service";
import type { ManagedCommandResult } from "../managed-command";
import type { SavedDecision } from "../reviewer-decisions";
import { wordsVerdict, type ReviewerSource } from "../reviewer-requests";
import { prReads } from "./reads";
import station from "../../stations/fixers/tend.station";
import { validateActionInput } from "../../../../../packages/tend/src/action-schema";
import { mkdtemp, mkdir, readFile, readdir, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { prWrites, WRITE_ACTIONS, type HeadPush } from "./writes";
import { bodyFilesOnDisk } from "./pr-body-files";
import { HANDBACK_WORDS } from "./store";

type Answer = ManagedCommandResult | Error;

const ok = (body: unknown): ManagedCommandResult => ({ exitCode: 0, stdout: typeof body === "string" ? body : JSON.stringify(body), stderr: "" });
const failed = (stderr: string): ManagedCommandResult => ({ exitCode: 1, stdout: "", stderr });
const queryOf = (argv: readonly string[]) => argv.find((arg) => arg.startsWith("query="))?.slice("query=".length) ?? "";
const named = (argv: readonly string[], name: string) => argv[2] === "graphql" && new RegExp(`^\\s*(query|mutation) ${name}\\b`).test(queryOf(argv));
const restPath = (argv: readonly string[]) => (argv[1] === "api" && argv[2] !== "graphql" ? argv.find((arg) => arg.startsWith("repos/")) ?? "" : "");
const methodOf = (argv: readonly string[]) => (argv.includes("-X") ? argv[argv.indexOf("-X") + 1]! : "GET");

const AGENT = { kind: "agent", sessionId: "s-tawny", callsign: "tawny-stork" } as const;
const USER = { kind: "user" } as const;

const world = (answer: (argv: readonly string[]) => Answer | undefined, facts: { author?: string; pending?: number[]; autoMerge?: string; gated?: string; sources?: readonly ReviewerSource[]; decisions?: readonly SavedDecision[]; fed?: { repo: string; pr: number; what: string }[]; pushed?: () => HeadPush | null; body?: () => string } = {}) => {
	const calls: (readonly string[])[] = [];
	const dropped: { repo: string; pr: number; by: string; method: string; callsBefore: number }[] = [];
	const at = 1_000_000;
	const service = createGitHubCommandService({ record: () => {}, now: () => at, requestId: () => `r${calls.length}`, pid: 1, concurrency: GITHUB_CONCURRENCY });
	const prFacts = () => ({
		data: {
			viewer: { login: "me" },
			repository: { pullRequest: {
				id: "PR_node", number: 7, title: "Widgets", state: "OPEN", isDraft: false, url: "https://github.com/acme/widgets/pull/7",
				baseRefName: "main", headRefName: "me/widgets", body: facts.body?.() ?? "", author: { login: facts.author ?? "me" }, autoMergeRequest: facts.autoMerge === undefined ? null : { enabledAt: "2026-10-16T00:00:00Z", mergeMethod: facts.autoMerge }, reviewDecision: null,
				reviews: { nodes: (facts.pending ?? []).map((id) => ({ databaseId: id, author: { login: "me" } })) },
			} },
		},
	});
	const fake = {
		run: async (argv: readonly string[]) => {
			calls.push(argv);
			const answered = answer(argv) ?? (named(argv, "PrFacts") ? ok(prFacts()) : ok({}));
			if (answered instanceof Error) throw answered;
			return answered;
		},
	};
	const runner = budgetedRunner(cautiousGitHubRunner(fake, service), { gate: createRateLimitGate({ now: () => at, random: () => 0 }), now: () => at, warn: () => {}, sleep: async () => {} });
	const shape = { runner, repository: "acme/widgets", managed: ["acme/widgets"] };
	const droppingAutoMerge = async (repo: string, pr: number, by: string, method: string) => { dropped.push({ repo, pr, by, method, callsBefore: writesTo(calls).length }); };
	return { calls, dropped, writes: prWrites({ ...shape, droppingAutoMerge, gateOf: async () => facts.gated ?? null, reviewerSourcesOf: async () => facts.sources ?? [], headPushOf: async () => facts.pushed?.() ?? null, decisionsOf: async () => facts.decisions ?? [], now: () => at, bodies: bodyFilesOnDisk, wrote: async (repo, pr, what) => { facts.fed?.push({ repo, pr, what }); } }), reads: prReads({ ...shape, headChecks: async () => ({ kind: "not-asked" }) }) };
};

const refusal = async (promise: Promise<unknown>): Promise<string> => {
	try { await promise; }
	catch (error) { return (error as Error).message; }
	throw new Error("expected a refusal");
};

const writesTo = (calls: readonly (readonly string[])[]) => calls.filter((argv) => methodOf(argv) !== "GET" || argv[1] === "pr" || /^\s*mutation/.test(queryOf(argv)));

const THREADS = { data: { repository: { pullRequest: { reviewThreads: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [
	{ id: "PRRT_one", isResolved: false, comments: { nodes: [{ databaseId: 101 }, { databaseId: 102 }] } },
	{ id: "PRRT_two", isResolved: false, comments: { nodes: [{ databaseId: 201 }] } },
] } } } } };

test("edit refuses a pull request someone else wrote", async () => {
	const { writes, calls } = world(() => undefined, { author: "alice" });
	const said = await refusal(writes.edit({ pr: 7, body: "new" }));
	expect(said).toContain("only your own PRs");
	expect(said).toContain("alice");
	expect(writesTo(calls)).toEqual([]);
});

test("edit with nothing to change is refused before GitHub is asked", async () => {
	const { writes, calls } = world(() => undefined);
	expect(await refusal(writes.edit({ pr: 7 }))).toContain("at least one of title, body, base or draft");
	expect(calls).toEqual([]);
});

test("edit of the body answers the changed field and the pull request's state", async () => {
	const { writes, calls } = world(() => undefined);
	const answer = await writes.edit({ pr: 7, body: "Fixes the gears." });
	expect(answer.changed).toEqual(["body"]);
	expect(answer.now.state).toBe("OPEN");
	const patch = writesTo(calls).find((argv) => methodOf(argv) === "PATCH")!;
	expect(restPath(patch)).toBe("repos/acme/widgets/pulls/7");
	expect(patch).toContain("body=Fixes the gears.");
	expect(patch.some((arg) => arg.startsWith("title="))).toBe(false);
});

test("drafting or retargeting a PR with auto merge on records it first, with its merge method", async () => {
	for (const [edit, by] of [[{ draft: true }, "draft"], [{ base: "me/parent" }, "base"]] as const) {
		const { writes, calls, dropped } = world(() => undefined, { autoMerge: "REBASE" });
		await writes.edit({ pr: 7, ...edit });
		expect(dropped).toEqual([{ repo: "acme/widgets", pr: 7, by, method: "rebase", callsBefore: 0 }]);
		expect(writesTo(calls)).toHaveLength(1);
	}
});

test("an edit GitHub keeps auto merge through, or one on a PR without it, records nothing", async () => {
	const armed = world(() => undefined, { autoMerge: "SQUASH" });
	await armed.writes.edit({ pr: 7, title: "Gears", base: "main", draft: false });
	expect(armed.dropped).toEqual([]);
	const bare = world(() => undefined);
	await bare.writes.edit({ pr: 7, draft: true, base: "me/parent" });
	expect(bare.dropped).toEqual([]);
});

test("a reply to a comment id reaches that comment's thread", async () => {
	const { writes, calls } = world((argv) => (named(argv, "PrThreads") ? ok(THREADS) : restPath(argv).endsWith("/replies") ? ok({ id: 900, html_url: "u900" }) : undefined));
	const answer = await writes.reply({ pr: 7, replies: [{ commentId: 102, body: "Done." }] });
	expect(answer.results).toEqual([{ commentId: 102, threadId: "PRRT_one", ok: true, posted: "u900" }]);
	expect(restPath(writesTo(calls)[0]!)).toBe("repos/acme/widgets/pulls/7/comments/101/replies");
});

test("a batch with one bad id answers each reply and still posts the good ones", async () => {
	const { writes, calls } = world((argv) => (named(argv, "PrThreads") ? ok(THREADS) : restPath(argv).endsWith("/replies") ? ok({ id: 900, html_url: "u" }) : undefined));
	const answer = await writes.reply({ pr: 7, replies: [{ threadId: "PRRT_one", body: "a" }, { commentId: 999, body: "b" }, { threadId: "PRRT_two", body: "c", resolve: true }] });
	expect(answer.results.map((result) => result.ok)).toEqual([true, false, true]);
	expect(answer.results[1]).toMatchObject({ commentId: 999, why: expect.stringContaining("no review comment 999") });
	expect(answer.results[2]).toMatchObject({ resolved: true });
	expect(writesTo(calls).filter((argv) => restPath(argv).endsWith("/replies")).map(restPath)).toEqual([
		"repos/acme/widgets/pulls/7/comments/101/replies",
		"repos/acme/widgets/pulls/7/comments/201/replies",
	]);
	expect(writesTo(calls).some((argv) => named(argv, "ResolveThread"))).toBe(true);
});

test("a reply blocked by your pending review says so and names review pending submit or discard", async () => {
	const { writes, calls } = world((argv) => (named(argv, "PrThreads") ? ok(THREADS) : undefined), { pending: [55] });
	const said = await refusal(writes.reply({ pr: 7, replies: [{ threadId: "PRRT_one", body: "a" }] }));
	expect(said).toContain("pending review");
	expect(said).toContain('actions.fixers.reviewPr({ pr: 7, pending: "submit" })');
	expect(said).toContain('pending: "discard"');
	expect(writesTo(calls)).toEqual([]);
});

test("GitHub's own pending-review refusal of a reply gets the same sentence", async () => {
	const { writes } = world((argv) => (named(argv, "PrThreads") ? ok(THREADS) : restPath(argv).endsWith("/replies") ? failed("gh: Validation Failed (HTTP 422)\nUser can only have one pending review per pull request") : undefined));
	const answer = await writes.reply({ pr: 7, replies: [{ threadId: "PRRT_one", body: "a" }] });
	expect(answer.results[0]).toMatchObject({ ok: false, why: expect.stringContaining('pending: "submit"') });
});

test("a pending review is submitted, and another is discarded", async () => {
	const submitting = world(() => undefined, { pending: [55] });
	const submitted = await submitting.writes.reviewPr({ pr: 7, pending: "submit" });
	expect(submitted.done).toContain("submitted");
	const submit = writesTo(submitting.calls)[0]!;
	expect(restPath(submit)).toBe("repos/acme/widgets/pulls/7/reviews/55/events");
	expect(submit).toContain("event=COMMENT");

	const discarding = world(() => undefined, { pending: [56] });
	const discarded = await discarding.writes.reviewPr({ pr: 7, pending: "discard" });
	expect(discarded.done).toContain("discarded");
	const discard = writesTo(discarding.calls)[0]!;
	expect(methodOf(discard)).toBe("DELETE");
	expect(restPath(discard)).toBe("repos/acme/widgets/pulls/7/reviews/56");
});

test("approving your own pull request is refused in plain words", async () => {
	const { writes, calls } = world(() => undefined);
	const said = await refusal(writes.reviewPr({ pr: 7, verdict: "approve" }));
	expect(said).toContain("cannot approve your own pull request");
	expect(writesTo(calls)).toEqual([]);
});

test("a review with line comments posts each one at its path and line", async () => {
	const { writes, calls } = world(() => undefined, { author: "alice" });
	await writes.reviewPr({ pr: 7, verdict: "request-changes", body: "Two things.", comments: [{ path: "src/a.ts", line: 3, body: "Rename" }] });
	const post = writesTo(calls)[0]!;
	expect(restPath(post)).toBe("repos/acme/widgets/pulls/7/reviews");
	expect(post).toContain("event=REQUEST_CHANGES");
	expect(post).toContain("comments[][path]=src/a.ts");
	expect(post).toContain("comments[][line]=3");
});

test("merge with auto true switches auto-merge on with the default squash", async () => {
	const { writes, calls } = world(() => undefined);
	const answer = await writes.merge({ pr: 7, auto: true });
	expect(answer.done).toContain("auto-merge is on");
	expect(writesTo(calls)[0]).toEqual(["gh", "pr", "merge", "7", "--repo", "acme/widgets", "--squash", "--auto"]);
});

test("merge and auto-merge on refuse a gated pull request by its gate, writing nothing; auto-merge off still goes through", async () => {
	const { writes, calls } = world(() => undefined, { gated: "#7 is gated by attack (until handoffs/the-6234/attack-*.md is filed)" });
	await expect(writes.merge({ pr: 7 })).rejects.toThrow("gated by attack");
	await expect(writes.merge({ pr: 7, auto: true })).rejects.toThrow("gated by attack");
	expect(writesTo(calls)).toEqual([]);
	await writes.merge({ pr: 7, auto: false });
	expect(writesTo(calls)).toEqual([["gh", "pr", "merge", "7", "--repo", "acme/widgets", "--disable-auto"]]);
});

test("merge refuses another author's pull request", async () => {
	const { writes, calls } = world(() => undefined, { author: "alice" });
	expect(await refusal(writes.merge({ pr: 7 }))).toContain("only your own PRs");
	expect(writesTo(calls)).toEqual([]);
});

test("dismiss without a message is refused", async () => {
	const { writes, calls } = world(() => undefined, { author: "alice" });
	expect(await refusal(writes.dismiss({ pr: 7, reviewId: 9, message: " " }))).toContain("dismiss needs a message");
	expect(calls).toEqual([]);
});

const UPLOADED = (urls: readonly [string, string][]) => ok({ repo: "acme/widgets", target: "#7", namespace: "issue", number: 7, ref: "refs/uploads/issues/7", sha: "abc123", files: urls.map(([name, url]) => ({ name, url })), markdown: "| table |" });
const isAttach = (argv: readonly string[]) => argv[0] === "gh" && argv[1] === "attach";
const isRealpath = (argv: readonly string[]) => argv[0] === "realpath";
const realpaths = (links: Record<string, string> = {}) => (argv: readonly string[]) => ok(argv.slice(2).map((path) => links[path] ?? path).join("\n"));
const attaching = (upload: () => ManagedCommandResult, links?: Record<string, string>) => (argv: readonly string[]) => (isRealpath(argv) ? realpaths(links)(argv) : isAttach(argv) ? upload() : undefined);

test("attach uploads a demo mp4 through gh attach and answers its link, posting no comment and pushing nothing", async () => {
	const url = "https://github.com/acme/widgets/blob/abc123/demo.mp4?raw=true";
	const { writes, calls } = world(attaching(() => UPLOADED([["demo.mp4", url]])));
	const answer = await writes.attach({ pr: 7, files: ["videos/demo.mp4"], to: "body", caption: "MFA reset demo" }, "/work/checkout");
	expect(calls.filter(isAttach)).toEqual([["gh", "attach", "--repo", "acme/widgets", "--json", "--title", "MFA reset demo", "7", "/work/checkout/videos/demo.mp4"]]);
	expect(answer).toMatchObject({ repo: "acme/widgets", pr: 7, files: [{ file: "videos/demo.mp4", url }], markdown: `[MFA reset demo](${url})` });
	expect(String((answer as { done: string }).done)).toContain("openBody");
	expect(calls.filter((argv) => !isAttach(argv) && !isRealpath(argv) && !named(argv, "PrFacts"))).toEqual([]);
	expect(calls.some((argv) => argv.includes("git") || argv.includes("push") || argv.includes("--comment"))).toBe(false);
});

test("attach to a comment answers markdown for actions.fixers.comment, images inline and videos as links", async () => {
	const png = "https://github.com/acme/widgets/blob/abc123/after.png?raw=true";
	const mov = "https://github.com/acme/widgets/blob/abc123/clip.mov?raw=true";
	const { writes, calls } = world(attaching(() => UPLOADED([["after.png", png], ["clip.mov", mov]])));
	const answer = await writes.attach({ pr: 7, files: ["shots/after.png", "clip.mov"], to: "comment" }, "/work/checkout");
	expect(calls.filter(isAttach)).toEqual([["gh", "attach", "--repo", "acme/widgets", "--json", "7", "/work/checkout/shots/after.png", "/work/checkout/clip.mov"]]);
	expect(answer).toMatchObject({ markdown: `![shots/after.png](${png})\n[clip.mov](${mov})` });
	expect(String((answer as { done: string }).done)).toContain("actions.fixers.comment");
	expect(calls.filter((argv) => !isAttach(argv) && !isRealpath(argv) && !named(argv, "PrFacts"))).toEqual([]);
});

test("attach refuses with gh attach's own words when it fails, and never says to commit instead", async () => {
	const { writes } = world(attaching(() => failed("unknown command \"attach\" for \"gh\"")));
	const said = await refusal(writes.attach({ pr: 7, files: ["demo.mp4"], to: "body" }, "/work/checkout"));
	expect(said).toContain("unknown command \"attach\" for \"gh\"");
	expect(said).not.toContain("commit");
});

test("attach refuses a file that leads out of the workspace through a link, and uploads nothing", async () => {
	const { writes, calls } = world(attaching(() => UPLOADED([["demo.mp4", "u"]]), { "/work/checkout/demo.mp4": "/home/me/.ssh/id_ed25519" }));
	expect(await refusal(writes.attach({ pr: 7, files: ["demo.mp4"], to: "body" }, "/work/checkout"))).toContain("leads outside it");
	expect(calls.filter(isAttach)).toEqual([]);
});

test("attach refuses a file name with a line break, so a path cannot slip into the resolved list", async () => {
	const { writes, calls } = world(attaching(() => UPLOADED([["a.mp4", "u"]])));
	expect(await refusal(writes.attach({ pr: 7, files: ["a.mp4\n/home/me/.ssh/id.png"], to: "body" }, "/work/checkout"))).toContain("line breaks");
	expect(calls.filter(isAttach)).toEqual([]);
});

test("attach refuses a file that is neither an image nor a video, before uploading", async () => {
	const { writes, calls } = world(() => undefined);
	expect(await refusal(writes.attach({ pr: 7, files: ["notes.txt"], to: "body" }, "/work/checkout"))).toContain("notes.txt");
	expect(calls).toEqual([]);
});

test("attach refuses a caller who stands in no checkout", async () => {
	const { writes, calls } = world(() => undefined);
	expect(await refusal(writes.attach({ pr: 7, files: ["demo.mp4"], to: "body" }, null))).toContain("no checkout");
	expect(calls).toEqual([]);
});

test("attach refuses a path outside the caller's workspace", async () => {
	const { writes, calls } = world(() => undefined);
	expect(await refusal(writes.attach({ pr: 7, files: ["../secrets.png"], to: "body" }, "/work/checkout"))).toContain("inside your workspace");
	expect(await refusal(writes.attach({ pr: 7, files: ["/etc/passwd"], to: "body" }, "/work/checkout"))).toContain("inside your workspace");
	expect(calls).toEqual([]);
});

test("a write in another repository is refused the way reads refuse it", async () => {
	const { writes } = world(() => undefined);
	expect(await refusal(writes.comment({ repo: "evil/repo", pr: 7, body: "hi" }))).toContain("is not a repository this station manages");
});

test("rate limit, timeout and auth failures say what reads say", async () => {
	const cases: [Answer, string][] = [
		[failed("gh: API rate limit exceeded for user. [rate reset in 12m0s]"), "rate limit is spent"],
		[new Error("gh timed out after 30000ms."), "did not answer"],
		[failed("To get started with GitHub CLI, please run:  gh auth login"), "gh is not signed in"],
	];
	for (const [failure, sentence] of cases) {
		const { writes, reads } = world((argv) => (argv[2] === "rate_limit" ? failed("") : failure));
		const wrote = await refusal(writes.comment({ pr: 7, body: "hi" }));
		const read = await refusal(reads.view({ pr: 7 }));
		expect(wrote).toContain(sentence);
		expect(read).toContain(sentence);
		expect(wrote).not.toContain("30000ms");
	}
});

test("every write is offered to every session and its description names every input", () => {
	for (const name of WRITE_ACTIONS) {
		const action = station.actions![name]!;
		expect(action.access).toBe("all");
		expect(action.description).toContain(`actions.fixers.${name}(`);
		for (const input of Object.keys(action.input ?? {})) expect(action.description).toContain(input);
	}
	expect(station.actions!.merge!.description).toContain("only when the person asked");
});

test("resolve refuses a thread that is not on this pull request and resolves the ones that are", async () => {
	const { writes, calls } = world((argv) => (named(argv, "PrThreads") ? ok(THREADS) : undefined));
	const answer = await writes.resolve({ pr: 7, threads: ["PRRT_elsewhere", "PRRT_two"] });
	expect(answer.results).toEqual([{ threadId: "PRRT_elsewhere", ok: false, why: expect.stringContaining("no review thread PRRT_elsewhere") }, { threadId: "PRRT_two", ok: true }]);
	expect(writesTo(calls).filter((argv) => named(argv, "ResolveThread")).map((argv) => argv.find((arg) => arg.startsWith("thread=")))).toEqual(["thread=PRRT_two"]);
});

test("numbers that reach GitHub's path or a typed field must be whole and positive", async () => {
	const { writes, calls } = world(() => undefined, { author: "alice" });
	expect(await refusal(writes.dismiss({ pr: 7, reviewId: "1/../../x" as unknown as number, message: "m" }))).toContain("reviewId");
	expect(await refusal(writes.comment({ pr: "7/merge" as unknown as number, body: "hi" }))).toContain("pr");
	expect(await refusal(writes.reviewPr({ pr: 7, verdict: "comment", comments: [{ path: "a", line: "@/etc/passwd" as unknown as number, body: "b" }] }))).toContain("line");
	expect(writesTo(calls)).toEqual([]);
});

const threadMutations = (calls: readonly (readonly string[])[]) =>
	writesTo(calls).filter((argv) => named(argv, "ResolveThread") || named(argv, "UnresolveThread")).map((argv) => argv.find((arg) => arg.startsWith("thread="))?.slice("thread=".length));

test("resolve given only foreign ids changes nothing", async () => {
	const { writes, calls } = world((argv) => (named(argv, "PrThreads") ? ok(THREADS) : undefined));
	const answer = await writes.resolve({ pr: 7, threads: ["PRRT_x", "PRRT_y"], resolved: false });
	expect(answer.results.map((result) => result.ok)).toEqual([false, false]);
	expect(writesTo(calls)).toEqual([]);
});

test("reply and resolve refuse a foreign thread id in the same words", async () => {
	const { writes } = world((argv) => (named(argv, "PrThreads") ? ok(THREADS) : undefined));
	const replied = await writes.reply({ pr: 7, replies: [{ threadId: "PRRT_elsewhere", body: "a" }] });
	const resolved = await writes.resolve({ pr: 7, threads: ["PRRT_elsewhere"] });
	expect(replied.results[0]).toEqual({ threadId: "PRRT_elsewhere", ok: false, why: '#7 has no review thread PRRT_elsewhere. actions.fixers.view({ pr: 7, include: ["threads"] }) lists its threadIds and commentIds.' });
	expect(resolved.results[0]).toEqual(replied.results[0] as typeof resolved.results[number]);
});

test("dismiss names the review under the pull request's own path, so GitHub refuses another PR's review", async () => {
	const { writes, calls } = world(() => undefined, { author: "alice" });
	await writes.dismiss({ pr: 7, reviewId: 9, message: "Stale." });
	const put = writesTo(calls)[0]!;
	expect(methodOf(put)).toBe("PUT");
	expect(restPath(put)).toBe("repos/acme/widgets/pulls/7/reviews/9/dismissals");
});

test("a pending move acts only on your own pending review of that pull request and takes no review id", async () => {
	const { writes, calls } = world(() => undefined, { pending: [55] });
	await writes.reviewPr({ pr: 7, pending: "discard", ...({ reviewId: 999 } as object) });
	expect(writesTo(calls).map(restPath)).toEqual(["repos/acme/widgets/pulls/7/reviews/55"]);
	const none = world(() => undefined);
	expect(await refusal(none.writes.reviewPr({ pr: 7, pending: "submit" }))).toContain("no pending review on #7");
	expect(writesTo(none.calls)).toEqual([]);
});

const reviewerPosts = (calls: readonly (readonly string[])[]) => calls.filter((argv) => restPath(argv).endsWith("/requested_reviewers")).map((argv) => argv.filter((arg) => arg.startsWith("reviewers[]=")));

test("an agent's reviewer request for logins Brian never named goes to GitHub, says who asked, and is recorded in the write feed", async () => {
	const fed: { repo: string; pr: number; what: string }[] = [];
	const { writes, calls } = world(() => undefined, { fed });
	const answer = await writes.requestReview({ pr: 4337, reviewers: ["alanpog", "@domkm", "acme/core"] }, AGENT, null);
	expect(writesTo(calls).filter((argv) => restPath(argv).endsWith("/requested_reviewers")).map((argv) => [methodOf(argv), ...argv.filter((arg) => arg.includes("reviewers[]="))])).toEqual([["POST", "reviewers[]=alanpog", "reviewers[]=domkm", "team_reviewers[]=core"]]);
	expect(answer.source).toBe("requested by tawny-stork");
	expect(fed).toEqual([{ repo: "acme/widgets", pr: 4337, what: "review requested from alanpog, domkm, acme/core" }]);
});

test("Brian's own press requests whoever he names, and says the request was his", async () => {
	const { writes, calls } = world(() => undefined);
	const answer = await writes.requestReview({ pr: 7, reviewers: ["alice"] }, USER, null);
	expect(reviewerPosts(calls)).toEqual([["reviewers[]=alice"]]);
	expect(answer.source).toBe("Brian's own press");
});

test("an agent's request names Brian's answer, rule or saved decision when one names those reviewers", async () => {
	const answered = world(() => undefined, { sources: [{ kind: "answer", answer: "Request review from bob", logins: ["bob"] }] });
	expect((await answered.writes.requestReview({ pr: 7, reviewers: ["@bob"] }, AGENT, null)).source).toBe("Brian's answer “Request review from bob”");
	expect((await answered.writes.requestReview({ pr: 7, reviewers: ["alice"] }, AGENT, null)).source).toBe("requested by tawny-stork");
	const ruled = world(() => undefined, { sources: [{ kind: "rule", logins: ["tarun"] }] });
	expect((await ruled.writes.requestReview({ pr: 7, reviewers: ["tarun"] }, AGENT, null)).source).toBe("Brian's reviewer rule");
	const decision = { id: "dec-0c93df69", text: "#7: may request a review from domkm", expiresAt: "2026-11-12T00:00:00Z", savedAt: "1970-01-01T00:00:00Z", revokedAt: null };
	const decided = world(() => undefined, { decisions: [decision] });
	expect((await decided.writes.requestReview({ pr: 7, reviewers: ["domkm"] }, AGENT, null)).source).toBe("Brian's saved decision dec-0c93df69");
	expect(reviewerPosts(decided.calls)).toEqual([["reviewers[]=domkm"]]);
});

test("an agent's request names Brian's words when its Safety allow carries them", async () => {
	const { writes } = world(() => undefined);
	const answer = await writes.requestReview({ pr: 3580, reviewers: ["REDDITARUN"] }, AGENT, wordsVerdict("gilded-egret", "remember that all packs are to be reviewed by tarun"));
	expect(answer.source).toBe("Brian, in words to gilded-egret: “remember that all packs are to be reviewed by tarun”");
});

test("no reviewer request description tells an agent to call sessions_ask or that Brian must name reviewers", () => {
	const description = (station.actions as Record<string, { description: string }>).requestReview!.description;
	expect(description).not.toContain("sessions_ask");
	expect(description).not.toContain("Brian chooses reviewers");
});

const lastReply = (comment: { viewerDidAuthor: boolean; body: string; url: string }) => ok({ data: { node: { comments: { nodes: [comment] } } } });
const replyPosts = (calls: readonly (readonly string[])[]) => writesTo(calls).filter((argv) => restPath(argv).endsWith("/replies"));

test("a reply that timed out but is the thread's last comment, ours, is not posted again", async () => {
	const { writes, calls } = world((argv) => (named(argv, "PrThreads") ? ok(THREADS) : named(argv, "LastReply") ? lastReply({ viewerDidAuthor: true, body: "Done.", url: "u901" }) : restPath(argv).endsWith("/replies") ? new Error("gh timed out after 15000ms.") : undefined));
	const answer = await writes.reply({ pr: 7, replies: [{ threadId: "PRRT_one", body: "Done." }] });
	expect(answer.results).toEqual([{ threadId: "PRRT_one", ok: true, posted: "u901" }]);
	expect(replyPosts(calls)).toHaveLength(1);
});

test("a reply that timed out and is not on its thread is posted once more", async () => {
	let posts = 0;
	const { writes, calls } = world((argv) => (named(argv, "PrThreads") ? ok(THREADS) : named(argv, "LastReply") ? lastReply({ viewerDidAuthor: false, body: "Done.", url: "u1" }) : restPath(argv).endsWith("/replies") ? (posts++ === 0 ? new Error("gh timed out after 15000ms.") : ok({ id: 902, html_url: "u902" })) : undefined));
	const answer = await writes.reply({ pr: 7, replies: [{ threadId: "PRRT_one", body: "Done." }] });
	expect(answer.results).toEqual([{ threadId: "PRRT_one", ok: true, posted: "u902" }]);
	expect(replyPosts(calls)).toHaveLength(2);
});

test("a reply GitHub never answers, and that never lands, says it is safe to call again", async () => {
	const { writes, calls } = world((argv) => (named(argv, "PrThreads") ? ok(THREADS) : named(argv, "LastReply") ? lastReply({ viewerDidAuthor: true, body: "an older reply", url: "u1" }) : restPath(argv).endsWith("/replies") ? new Error("gh timed out after 15000ms.") : undefined));
	const answer = await writes.reply({ pr: 7, replies: [{ threadId: "PRRT_one", body: "Done." }] });
	expect(answer.results).toEqual([{ threadId: "PRRT_one", ok: false, why: "GitHub did not answer 3 times for the reply on pull request #7 in acme/widgets, and it is not on the thread, so it is safe to call again." }]);
	expect(replyPosts(calls)).toHaveLength(3);
});

const A = "a".repeat(40);
const B = "b".repeat(40);
const github = () => {
	const pr = { head: A, comments: [] as { body: string; createdAt: string; viewerDidAuthor: boolean; url: string }[] };
	let clock = Date.parse("2026-10-29T15:00:00Z");
	const answer = (argv: readonly string[]): Answer | undefined => {
		if (named(argv, "ResolveAsks")) return ok({ data: { repository: { pullRequest: { headRefOid: pr.head, comments: { nodes: pr.comments } } } } });
		if (methodOf(argv) === "POST" && restPath(argv) === "repos/acme/widgets/issues/7/comments") {
			clock += 60_000;
			const url = `u${pr.comments.length + 1}`;
			pr.comments.push({ body: argv.find((arg) => arg.startsWith("body="))!.slice("body=".length), createdAt: new Date(clock).toISOString(), viewerDidAuthor: true, url });
			return ok({ html_url: url });
		}
		return undefined;
	};
	const push = (head: string) => { clock += 60_000; pr.head = head; return { head, pushedAt: clock }; };
	return { pr, answer, push, posts: (calls: readonly (readonly string[])[]) => writesTo(calls).filter((argv) => restPath(argv) === "repos/acme/widgets/issues/7/comments") };
};

test("resolveCodeRabbit posts exactly one issue comment, @coderabbitai resolve", async () => {
	const gh = github();
	const pushed = gh.push(A);
	const { writes, calls } = world(gh.answer, { pushed: () => pushed });
	const answer = await writes.resolveCodeRabbit({ pr: 7 });
	expect(gh.posts(calls)).toHaveLength(1);
	expect(gh.posts(calls)[0]).toContain("body=@coderabbitai resolve");
	expect(gh.pr.comments.map((comment) => comment.body)).toEqual(["@coderabbitai resolve"]);
	expect(answer.posted).toBe("u1");
});

test("resolveCodeRabbit takes no body: its schema refuses one", () => {
	const input = station.actions!.resolveCodeRabbit!.input!;
	expect(validateActionInput(input, { pr: 7 })).toEqual({ pr: 7 });
	expect(() => validateActionInput(input, { pr: 7, body: "@coderabbitai approve" })).toThrow("body");
});

test("resolveCodeRabbit asks once per head: again at the same head it posts nothing, after a push it posts again", async () => {
	const gh = github();
	let pushed = gh.push(A);
	const { writes, calls } = world(gh.answer, { pushed: () => pushed });
	await writes.resolveCodeRabbit({ pr: 7 });
	const again = await writes.resolveCodeRabbit({ pr: 7 });
	expect(again.done).toContain(`already asked at ${A.slice(0, 7)}`);
	expect(again.posted).toBeNull();
	expect(gh.posts(calls)).toHaveLength(1);
	pushed = gh.push(B);
	const after = await writes.resolveCodeRabbit({ pr: 7 });
	expect(after.posted).toBe("u2");
	expect(gh.posts(calls)).toHaveLength(2);
});

test("resolveCodeRabbit posts when the station has no push time for the head GitHub shows", async () => {
	const gh = github();
	const stale = gh.push(A);
	const { writes, calls } = world(gh.answer, { pushed: () => stale });
	await writes.resolveCodeRabbit({ pr: 7 });
	gh.pr.head = B;
	await writes.resolveCodeRabbit({ pr: 7 });
	const unknown = world(gh.answer);
	await unknown.writes.resolveCodeRabbit({ pr: 7 });
	expect(gh.posts([...calls, ...unknown.calls])).toHaveLength(3);
});

test("resolveCodeRabbit that timed out but landed is not posted again", async () => {
	const gh = github();
	const pushed = gh.push(A);
	const { writes, calls } = world((argv) => {
		const answered = gh.answer(argv);
		return methodOf(argv) === "POST" ? new Error("gh timed out after 15000ms.") : answered;
	}, { pushed: () => pushed });
	const answer = await writes.resolveCodeRabbit({ pr: 7 });
	expect(gh.posts(calls)).toHaveLength(1);
	expect(answer.posted).toBe("u1");
});

const NOTICE = "[Showing lines 1-37 of 120 (8.0KB limit). Use offset=38 to continue.]";
const LONG_BODY = Array.from({ length: 400 }, (_, line) => `Line ${line} of the description, with its decisions and how it was tested.`).join("\n");
const checkout = async () => {
	const root = await mkdtemp(join(tmpdir(), "pr-body-"));
	await mkdir(join(root, ".git"));
	return root;
};
const bodyPath = (root: string) => join(root, ".git", "tend", "pr-bodies", "acme-widgets-7.md");
const patches = (calls: readonly (readonly string[])[]) => writesTo(calls).filter((argv) => methodOf(argv) === "PATCH");

test("openBody writes the whole description into the checkout's .git and answers its path and size, not its text", async () => {
	const root = await checkout();
	const { writes } = world(() => undefined, { body: () => LONG_BODY });
	expect(LONG_BODY.length).toBeGreaterThan(20_000);
	const answer = await writes.openBody({ pr: 7 }, root);
	expect(answer.path).toBe(bodyPath(root));
	expect(answer.bytes).toBe(Buffer.byteLength(LONG_BODY));
	expect(await readFile(bodyPath(root), "utf8")).toBe(LONG_BODY);
	expect(JSON.stringify(answer)).not.toContain("Line 1 of the description");
	expect(JSON.stringify(answer)).toContain("actions.fixers.saveBody({ pr: 7 })");
});

test("saveBody writes the edited file back whole in one PATCH and removes the file and its record", async () => {
	const root = await checkout();
	const { writes, calls } = world(() => undefined, { body: () => LONG_BODY });
	await writes.openBody({ pr: 7 }, root);
	const edited = LONG_BODY.replace("Line 3 of", "Line three of");
	await writeFile(bodyPath(root), edited);
	await writes.saveBody({ pr: 7 }, root);
	const sent = patches(calls);
	expect(sent).toHaveLength(1);
	expect(restPath(sent[0]!)).toBe("repos/acme/widgets/pulls/7");
	expect(sent[0]).toContain(`body=${edited}`);
	expect(await readdir(join(root, ".git", "tend", "pr-bodies"))).toEqual([]);
});

test("saveBody refuses when the description on GitHub changed after openBody, naming both versions, and sends no PATCH", async () => {
	const root = await checkout();
	let onGitHub = LONG_BODY;
	const { writes, calls } = world(() => undefined, { body: () => onGitHub });
	await writes.openBody({ pr: 7 }, root);
	await writeFile(bodyPath(root), `${LONG_BODY}\nMine.`);
	onGitHub = `${LONG_BODY}\nTheirs.`;
	const said = await refusal(writes.saveBody({ pr: 7 }, root));
	expect(said).toContain("changed on GitHub");
	expect(said).toContain("actions.fixers.openBody");
	const named = [...new Set([...said.matchAll(/\S+acme-widgets-7\.\w+\.md/g)].map((match) => match[0]))];
	expect(named).toHaveLength(2);
	expect(await readFile(named.find((path) => path.includes("mine"))!, "utf8")).toBe(`${LONG_BODY}\nMine.`);
	expect(await readFile(named.find((path) => path.includes("github"))!, "utf8")).toBe(`${LONG_BODY}\nTheirs.`);
	expect(patches(calls)).toEqual([]);
});

test("saveBody refuses a file holding the truncation notice, or an empty one, and sends no PATCH", async () => {
	for (const text of [`Intro.\n${NOTICE}`, "  \n"]) {
		const root = await checkout();
		const { writes, calls } = world(() => undefined, { body: () => LONG_BODY });
		await writes.openBody({ pr: 7 }, root);
		await writeFile(bodyPath(root), text);
		expect(await refusal(writes.saveBody({ pr: 7 }, root))).toContain("actions.fixers.openBody");
		expect(patches(calls)).toEqual([]);
	}
});

test("edit refuses a body holding the truncation notice and points at openBody and saveBody", async () => {
	const { writes, calls } = world(() => undefined, { body: () => LONG_BODY });
	const said = await refusal(writes.edit({ pr: 7, body: `Intro.\n${NOTICE}` }));
	expect(said).toContain("actions.fixers.openBody");
	expect(said).toContain("actions.fixers.saveBody");
	expect(patches(calls)).toEqual([]);
});

test("edit and saveBody refuse a description that is only an unexpanded shell command, and send no PATCH", async () => {
	for (const text of ["$(cat /tmp/x.md)", "  `cat /tmp/x.md`\n"]) {
		const { writes, calls } = world(() => undefined, { body: () => LONG_BODY });
		expect(await refusal(writes.edit({ pr: 7, body: text }))).toContain("pass the file's contents, not a shell command; tool arguments are not run through a shell");
		const root = await checkout();
		await writes.openBody({ pr: 7 }, root);
		await writeFile(bodyPath(root), text);
		expect(await refusal(writes.saveBody({ pr: 7 }, root))).toContain("tool arguments are not run through a shell");
		expect(patches(calls)).toEqual([]);
	}
});

test("a description that only mentions a shell command among other text is still saved", async () => {
	const text = "use `$(pwd)` here\nmore of the description.";
	const root = await checkout();
	const { writes, calls } = world(() => undefined, { body: () => LONG_BODY });
	await writes.openBody({ pr: 7 }, root);
	await writeFile(bodyPath(root), text);
	await writes.saveBody({ pr: 7 }, root);
	await writes.edit({ pr: 7, body: text });
	expect(patches(calls).filter((argv) => argv.includes(`body=${text}`))).toHaveLength(2);
});

test("a caller standing in no checkout is refused plainly by openBody and saveBody", async () => {
	const { writes, calls } = world(() => undefined, { body: () => LONG_BODY });
	for (const said of [await refusal(writes.openBody({ pr: 7 }, null)), await refusal(writes.saveBody({ pr: 7 }, null))]) expect(said).toContain("no checkout");
	expect(calls).toEqual([]);
});

test("the instructions for changing a PR description name openBody and saveBody, not view and edit", () => {
	const actions = station.actions!;
	expect(actions.edit!.description).toContain("actions.fixers.openBody");
	expect(actions.openBody!.description).toContain("actions.fixers.saveBody");
	expect(actions.view!.description).toContain("actions.fixers.openBody");
	const told = HANDBACK_WORDS.body.next(7);
	expect(told).toContain("actions.fixers.openBody({ pr: 7 })");
	expect(told).not.toContain("actions.fixers.edit");
});

test("openBody never writes through a link planted at the description file or its folder", async () => {
	for (const plant of ["file", "folder"] as const) {
		const root = await checkout();
		const outside = await mkdtemp(join(tmpdir(), "pr-body-outside-"));
		const target = join(outside, "settings.json");
		await writeFile(target, "keep");
		await mkdir(join(root, ".git", "tend"), { recursive: true });
		if (plant === "file") {
			await mkdir(join(root, ".git", "tend", "pr-bodies"));
			await symlink(target, bodyPath(root));
		} else await symlink(outside, join(root, ".git", "tend", "pr-bodies"));
		const { writes } = world(() => undefined, { body: () => LONG_BODY });
		await refusal(writes.openBody({ pr: 7 }, root));
		expect(await readFile(target, "utf8")).toBe("keep");
		expect(await readdir(outside)).toEqual(["settings.json"]);
	}
});
