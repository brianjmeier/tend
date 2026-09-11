/**
 * The market desk's size facts (PRs-reimagined build brief 14): the one point
 * read the redesign adds — `gh pr view N --json changedFiles,additions,
 * deletions,commits` — spent on desk open of a market PR, once per head,
 * through the budgeted runner; a refusal leaves the size unread and the
 * `refresh` action whole, so nothing lands on the Inbox for it.
 */

import { describe, expect, test } from "bun:test";

import { budgetedRunner, createRateLimitGate } from "./lib/github-budget";
import type { ManagedCommandOptions, ManagedCommandRunner } from "./lib/managed-command";
import { createPrSizeCache, decodePrSize, readPrSize, type PrSize } from "./internal/pr-detail";
import type { DigestPr } from "./internal/review-digest";
import { computeBoard, type BoardRowFacts, type PrsRegion } from "./view-model";

const answer = {
	changedFiles: 7,
	additions: 212,
	deletions: 48,
	commits: [{ oid: "a".repeat(40) }, { oid: "b".repeat(40) }, { oid: "c".repeat(40) }],
};
const SIZE: PrSize = { files: 7, additions: 212, deletions: 48, commits: 3 };

const recording = (stdout: string, exitCode = 0, stderr = ""): ManagedCommandRunner & { calls: { argv: readonly string[]; options?: ManagedCommandOptions }[] } => {
	const calls: { argv: readonly string[]; options?: ManagedCommandOptions }[] = [];
	return {
		calls,
		run: async (argv, options) => {
			calls.push({ argv, ...(options === undefined ? {} : { options }) });
			return { exitCode, stdout, stderr };
		},
	};
};

describe("the size read", () => {
	test("asks gh for the four fields of one PR in one repository, and counts the commits gh lists", async () => {
		const runner = recording(JSON.stringify(answer));
		expect(await readPrSize(runner, "acme/repo", 3473)).toEqual(SIZE);
		expect(runner.calls).toEqual([
			{
				argv: ["gh", "pr", "view", "3473", "--repo", "acme/repo", "--json", "changedFiles,additions,deletions,commits"],
				options: { source: "prs.desk.size" },
			},
		]);
	});

	test("an answer that is not the shape asked for is a thrown invalid response, never a made-up size", async () => {
		expect(decodePrSize({ changedFiles: 7, additions: 212, deletions: 48 })).toBeUndefined();
		expect(decodePrSize({ ...answer, additions: -1 })).toBeUndefined();
		expect(decodePrSize(null)).toBeUndefined();
		await expect(readPrSize(recording("not json"), "acme/repo", 3473)).rejects.toThrow("invalid response");
		await expect(readPrSize(recording("", 1, "no pull request found"), "acme/repo", 3473)).rejects.toThrow("no pull request found");
	});

	test("a resting budget is a thrown clock and no spawned gh", async () => {
		const gate = createRateLimitGate({ now: () => 1_000, slack: () => 0 });
		gate.refuse(600_000);
		const raw = recording(JSON.stringify(answer));
		await expect(readPrSize(budgetedRunner(raw, { gate, now: () => 1_000 }), "acme/repo", 3473)).rejects.toThrow("GitHub rate limit hit");
		expect(raw.calls).toEqual([]);
	});
});

describe("the size cache", () => {
	const at = (headSha: string) => ({ headSha });
	const counting = (fail = false) => {
		let reads = 0;
		return {
			reads: () => reads,
			read: async (): Promise<PrSize> => {
				reads += 1;
				if (fail) throw new Error("GitHub rate limit hit — resting 5m, until 12:05 UTC.");
				return SIZE;
			},
		};
	};

	test("one read per head: a re-open at the same head reads nothing, a push reads again", async () => {
		const cache = createPrSizeCache();
		const reader = counting();
		expect(await cache.ensure(at("a".repeat(40)), reader.read)).toEqual(SIZE);
		expect(await cache.ensure(at("a".repeat(40)), reader.read)).toEqual(SIZE);
		expect(reader.reads()).toBe(1);
		expect(cache.cached("a".repeat(40))).toEqual(SIZE);
		await cache.ensure(at("b".repeat(40)), reader.read);
		expect(reader.reads()).toBe(2);
	});

	test("a refused read leaves the size undefined and does not throw; the next open asks again", async () => {
		const cache = createPrSizeCache();
		const refused = counting(true);
		await expect(cache.ensure(at("a".repeat(40)), refused.read)).resolves.toBeUndefined();
		expect(cache.cached("a".repeat(40))).toBeUndefined();
		const answered = counting();
		expect(await cache.ensure(at("a".repeat(40)), answered.read)).toEqual(SIZE);
		expect(refused.reads()).toBe(1);
		expect(answered.reads()).toBe(1);
	});

	test("two desks opening on one head share the one read", async () => {
		const cache = createPrSizeCache();
		const reader = counting();
		const [first, second] = await Promise.all([
			cache.ensure(at("a".repeat(40)), reader.read),
			cache.ensure(at("a".repeat(40)), reader.read),
		]);
		expect([first, second]).toEqual([SIZE, SIZE]);
		expect(reader.reads()).toBe(1);
	});

	test("pruning to the market's heads drops the ones that left", async () => {
		const cache = createPrSizeCache();
		const reader = counting();
		await cache.ensure(at("a".repeat(40)), reader.read);
		await cache.ensure(at("b".repeat(40)), reader.read);
		cache.prune(["b".repeat(40)]);
		expect(cache.cached("a".repeat(40))).toBeUndefined();
		expect(cache.cached("b".repeat(40))).toEqual(SIZE);
	});
});

/* The row: the size rides the market row as `size`, null until the desk's
   read at this head. Pinned beside the read rather than in view-model.test.ts
   so the field and its source move together. */
const digest = (pr: number, over: Partial<DigestPr> = {}): DigestPr => ({
	pr,
	title: `PR ${pr}`,
	url: `https://github.com/acme/repo/pull/${pr}`,
	author: "alanpog",
	isDraft: false,
	isAdr: false,
	headSha: `${pr}deadbeef`.padEnd(40, "0"),
	bucket: "first",
	waitingHours: pr,
	reviewable: true,
	needsVolunteer: false,
	waitingOnSpecific: false,
	named: [],
	requestedReviewers: ["brian"],
	staleApprovers: [],
	humansAtHead: [],
	engagedAtHead: [],
	mergeState: null,
	...over,
});

const facts = (pr: DigestPr, size?: PrSize): BoardRowFacts => ({
	pr,
	detail: null,
	landing: null,
	ledger: null,
	observedAt: "2026-09-11T11:59:00Z",
	digestAt: "2026-09-11T11:59:00Z",
	ticket: null,
	...(size === undefined ? {} : { size }),
});

const region = (rows: BoardRowFacts[]): PrsRegion => ({
	drawnAt: "2026-09-11T12:00:00Z",
	switches: { reviewing: false, fixing: false },
	reviewPublication: "agent-choice",
	dev: { ghLogin: "brian" },
	repository: "acme/repo",
	feed: { generatedAt: "2026-09-11T11:59:00Z", fromCache: false, stale: false, ageMinutes: 1 },
	feedError: null,
	budgetNote: null,
	boardError: null,
	fixingError: null,
	cronParked: null,
	wouldReview: [],
	pilotRefusal: null,
	reviewNotices: {},
	projects: {},
	rows,
	lanes: [],
	fixing: null,
	drafts: {},
	reports: {},
	answers: {},
	hands: {},
	muted: {},
});

test("a market row carries the size the desk read at its head, and null before that read", () => {
	const board = computeBoard(region([facts(digest(3473), SIZE), facts(digest(3474))]), Date.parse("2026-09-11T12:00:00Z"));
	expect(board.market.map((row) => [row.pr, row.size])).toEqual(
		expect.arrayContaining([
			[3473, SIZE],
			[3474, null],
		]),
	);
	expect(board.inbox).toEqual([]);
});
