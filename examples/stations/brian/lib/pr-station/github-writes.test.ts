import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { StationProps } from "tend";

import { githubRunnersOf, tendIoOf, type Activation, type PrsTend } from "./io";
import { activationScopeOf } from "../lane-session";
import { createRateLimitGate } from "../github-budget";
import { createDatabaseWrites } from "../database-writes";
import type { ManagedCommandResult } from "../managed-command";
import type { Mailbox } from "../lanes/mailbox";
import type { WorkerDelegation } from "../worker-delegation";
import type { Report, Review } from "./memory";
import { ALWAYS_WORKING } from "./testing/hours";
import { memoryLeases } from "./testing/leases";

type Answer = ManagedCommandResult | "timeout";
const ok = (stdout = ""): ManagedCommandResult => ({ exitCode: 0, stdout, stderr: "" }) as ManagedCommandResult;
const settings = { me: "brian", reviewBot: "coderabbitai", owner: "acme", repo: "repo", workspaceRepo: "monorepo", capacity: 30, flakyTickets: { team: "THE", project: "Flaky tests" }, guided: null, firstLine: null, workingHours: ALWAYS_WORKING, reviewWindowHours: 24, botRoundLimit: 3, statePath: "/state/prs.json", fixersStatePath: "/state/prs.json" };

const withIo = async (answerOf: (argv: readonly string[]) => Answer, use: (io: ReturnType<typeof tendIoOf>, heard: string[][], pauses: number[]) => Promise<void>) => {
	const heard: string[][] = [];
	const pauses: number[] = [];
	const githubRunnerOf = githubRunnersOf({
		gate: createRateLimitGate({ now: () => 0, random: () => 0 }),
		now: () => 0,
		warn: () => {},
		sleep: async () => {},
		runnerFor: () => ({
			run: async (argv, options) => {
				heard.push([...argv]);
				const answer = answerOf(argv);
				if (answer === "timeout") throw new Error(`gh timed out after ${options?.timeoutMs}ms.`);
				return answer;
			},
		}),
	});
	const dir = await mkdtemp(join(tmpdir(), "tend-prs-writes-"));
	try {
		const { within, current } = activationScopeOf<Activation>("PRs");
		const io = tendIoOf(settings, {} as WorkerDelegation, {} as Mailbox<Report>, current, { station: "fixers", headChecks: async () => ({ kind: "not-asked" as const }), now: () => 0, pause: async (ms) => { pauses.push(ms); }, githubLine: () => null, environment: {}, databaseWrites: createDatabaseWrites({ root: dir }), gate: createRateLimitGate({ now: () => 0, random: () => 0 }), githubRunnerOf, stationId: "fixers", workersStationId: "workers", backlogStationId: "backlog", newId: () => "mail-1", squashCheckout: async () => { throw new Error("no clone here"); }, localRunnerOf: () => { throw new Error("no git here"); }, cheapOf: () => { throw new Error("no cheap model here"); }, leadMail: async () => { throw new Error("no lead here"); }, leases: memoryLeases(), checkoutExists: async () => true, reply: async () => {} });
		const activation: Activation = { tend: {} as PrsTend, ctx: { signal: new AbortController().signal } as StationProps };
		await within(activation, () => use(io, heard, pauses));
	} finally {
		await rm(dir, { recursive: true });
	}
};

const MARKER = "<!-- tend-prs:review-effect id=assignment%3Aa-1 -->";
const REVIEW: Review = { kind: "reviewed", head: "a".repeat(40), summary: `Looks good.\n\n${MARKER}`, verdict: "APPROVE", findings: [], land: false, heldFor: [], why: "" };
const isReviewPost = (argv: readonly string[]) => argv.includes("-X") && argv.some((part) => /\/pulls\/7\/reviews$/.test(part));
const isCommentPost = (argv: readonly string[]) => argv.includes("-X") && argv.some((part) => /\/issues\/7\/comments$/.test(part));
const isLandedRead = (argv: readonly string[]) => argv.includes("graphql") && argv.some((part) => part.startsWith("query=") && part.includes("LandedWrites"));
const landed = ({ reviews = [], comments = [] }: { reviews?: { login: string; body: string }[]; comments?: { id: number; login: string; body: string }[] }) => ok(JSON.stringify({ data: { repository: { pullRequest: {
	reviews: { nodes: reviews.map((review) => ({ author: { login: review.login }, body: review.body })) },
	comments: { nodes: comments.map((comment) => ({ databaseId: comment.id, author: { login: comment.login }, body: comment.body })) },
} } } }));

test("a review post that timed out but reached GitHub is not posted again", async () => {
	await withIo((argv) => (isReviewPost(argv) ? "timeout" : isLandedRead(argv) ? landed({ reviews: [{ login: "brian", body: `Looks good.\n\n${MARKER}` }] }) : ok()), async (io, heard) => {
		await io.github.post(7, REVIEW, "a".repeat(40), "APPROVE");
		expect(heard.filter(isReviewPost)).toHaveLength(1);
		expect(heard.filter(isLandedRead)).toHaveLength(1);
	});
});

test("a review post that timed out and never reached GitHub is posted once more", async () => {
	let posts = 0;
	await withIo((argv) => {
		if (isReviewPost(argv)) return posts++ === 0 ? "timeout" : ok();
		return isLandedRead(argv) ? landed({ reviews: [{ login: "brian", body: "an older review" }] }) : ok();
	}, async (io, heard, pauses) => {
		await io.github.post(7, REVIEW, "a".repeat(40), "APPROVE");
		expect(heard.filter(isReviewPost)).toHaveLength(2);
		expect(pauses).toHaveLength(1);
	});
});

test("a comment that timed out but is the newest one from us answers with its id instead of posting again", async () => {
	await withIo((argv) => (isCommentPost(argv) ? "timeout" : isLandedRead(argv) ? landed({ comments: [{ id: 41, login: "brian", body: "progress" }, { id: 42, login: "coderabbitai", body: "noise" }] }) : ok()), async (io, heard) => {
		expect(await io.github.postComment(7, "progress")).toBe(41);
		expect(heard.filter(isCommentPost)).toHaveLength(1);
	});
});

test("a comment whose newest twin from us is older than another of our comments is posted again", async () => {
	let posts = 0;
	await withIo((argv) => {
		if (isCommentPost(argv)) return posts++ === 0 ? "timeout" : ok("43\n");
		return isLandedRead(argv) ? landed({ comments: [{ id: 40, login: "brian", body: "progress" }, { id: 41, login: "brian", body: "something else" }] }) : ok();
	}, async (io, heard) => {
		expect(await io.github.postComment(7, "progress")).toBe(43);
		expect(heard.filter(isCommentPost)).toHaveLength(2);
	});
});

test("a review post that times out every time and never lands fails once, naming how many times", async () => {
	await withIo((argv) => (isReviewPost(argv) ? "timeout" : isLandedRead(argv) ? landed({}) : ok()), async (io, heard) => {
		await expect(io.github.post(7, REVIEW, "a".repeat(40), "APPROVE")).rejects.toThrow("review on acme/repo#7 refused: gh timed out 3 times");
		expect(heard.filter(isReviewPost)).toHaveLength(3);
	});
});

test("a write GitHub refuses outright is not checked or asked again", async () => {
	await withIo((argv) => (isReviewPost(argv) ? { exitCode: 1, stdout: "", stderr: "HTTP 422: head moved" } as ManagedCommandResult : ok()), async (io, heard) => {
		await expect(io.github.post(7, REVIEW, "a".repeat(40), "APPROVE")).rejects.toThrow("HTTP 422");
		expect(heard.filter(isLandedRead)).toHaveLength(0);
		expect(heard.filter(isReviewPost)).toHaveLength(1);
	});
});

const queryOf = (argv: readonly string[]) => argv.find((part) => part.startsWith("query="))?.slice("query=".length) ?? "";
const isMutation = (argv: readonly string[]) => /^\s*mutation\b/.test(queryOf(argv));
const aliasesOf = (query: string) => [...query.matchAll(/\b(m\d+): (\w+)\(input: \{ (?:pullRequestId|labelableId): "([^"]+)"/g)].map(([, alias, field, id]) => ({ alias: alias!, field: field!, id: id! }));
const LISTED = ok(JSON.stringify({ data: { repository: { pullRequests: { nodes: [7, 8, 9].map((number) => ({ number, id: `PR_${number}` })) } } } }));
const mutationAnswer = (argv: readonly string[], refusing: string | null) => {
	const aliases = aliasesOf(queryOf(argv));
	const refused = aliases.filter((each) => each.id === refusing);
	const body = JSON.stringify({ data: Object.fromEntries(aliases.map((each) => [each.alias, each.id === refusing ? null : { clientMutationId: null }])), ...(refused.length === 0 ? {} : { errors: refused.map((each) => ({ path: [each.alias], message: "Pull request is in clean status" })) }) });
	return { exitCode: refused.length === 0 ? 0 : 1, stdout: body, stderr: refused.length === 0 ? "" : "gh: Pull request is in clean status" } as ManagedCommandResult;
};

test("three auto-merge switches a pass makes together go to GitHub as one request, and one GitHub refuses fails only its own PR", async () => {
	await withIo((argv) => (isMutation(argv) ? mutationAnswer(argv, "PR_8") : LISTED), async (io, heard) => {
		await io.github.graphql("query { repository { pullRequests { nodes { number id } } } }", {});
		heard.length = 0;
		const settled = await Promise.allSettled([io.github.autoMerge(7, true, null), io.github.autoMerge(8, true, "squash"), io.github.autoMerge(9, false, null)]);
		expect(heard).toHaveLength(1);
		expect(aliasesOf(queryOf(heard[0]!)).map((each) => [each.field, each.id])).toEqual([["enablePullRequestAutoMerge", "PR_7"], ["enablePullRequestAutoMerge", "PR_8"], ["disablePullRequestAutoMerge", "PR_9"]]);
		expect(queryOf(heard[0]!)).toContain('pullRequestId: "PR_8", mergeMethod: SQUASH');
		expect(settled.map((each) => each.status)).toEqual(["fulfilled", "rejected", "fulfilled"]);
		expect((settled[1] as PromiseRejectedResult).reason.message).toBe("auto-merge on acme/repo#8 refused: gh exited with status 1. GraphQL: Pull request is in clean status (enablePullRequestAutoMerge)");
	});
});

test("PRs this pass never read have their ids looked up in one request first, and then kept", async () => {
	await withIo((argv) => (isMutation(argv) ? mutationAnswer(argv, null) : ok(JSON.stringify({ data: { repository: Object.fromEntries(queryOf(argv).match(/pr\d+/g)!.map((alias) => [alias, { number: Number(alias.slice(2)), id: `PR_${alias.slice(2)}` }])) } }))), async (io, heard) => {
		await Promise.all([io.github.autoMerge(7, true, null), io.github.autoMerge(8, false, null)]);
		expect(heard).toHaveLength(2);
		expect(queryOf(heard[0]!)).toContain("pr7: pullRequest(number: 7) { number id }");
		expect(aliasesOf(queryOf(heard[1]!)).map((each) => [each.field, each.id])).toEqual([["enablePullRequestAutoMerge", "PR_7"], ["disablePullRequestAutoMerge", "PR_8"]]);
		await io.github.autoMerge(7, false, null);
		expect(heard).toHaveLength(3);
	});
});

test("a draft switch stays one gh call, asked again when GitHub is slow, since gh skips a PR already switched", async () => {
	let asked = 0;
	await withIo((argv) => (argv[1] === "pr" && argv[2] === "ready" && asked++ === 0 ? "timeout" : ok()), async (io, heard) => {
		await io.github.setDraft!(7, true);
		expect(heard.map((argv) => argv.slice(1, 3))).toEqual([["pr", "ready"], ["pr", "ready"]]);
	});
});

test("a description set through GitHub's GraphQL keeps its text exactly, with no file read for a leading @", async () => {
	await withIo((argv) => (isMutation(argv) ? mutationAnswer(argv, null) : LISTED), async (io, heard) => {
		await io.github.graphql("query { repository { pullRequests { nodes { number id } } } }", {});
		heard.length = 0;
		await io.github.body!.set(7, '@not-a-file\n\n"quoted" \\ body');
		expect(queryOf(heard[0]!)).toContain(`updatePullRequest(input: { pullRequestId: "PR_7", body: ${JSON.stringify('@not-a-file\n\n"quoted" \\ body')} })`);
	});
});
