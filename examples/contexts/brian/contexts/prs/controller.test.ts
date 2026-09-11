/**
 * The board file's mutes (PR-07): a mute is one PR at one head, kept on
 * board.json so it survives a restart; a board saved before mutes existed
 * reads as none muted; and the loop's comparison against the market read
 * drops a record whose PR moved on or left, never one it cannot check.
 *
 * And the board's truth about GitHub (B2): a desk open reads its one PR and
 * never re-arms the market poll; a resting market is drawn stale with every
 * row's read age; "dropped from the queue" is said only of a PR the queue
 * was seen holding, a memory board.json keeps.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createPrsController, emptyBoardState, loadBoardState, mutesStanding, prsConfig, saveBoardState, type PrsContext, type PrsSeams, type PrsTend } from "./controller";
import { createPollCadence } from "./internal/poll-cadence";
import { createPrDetailReader } from "./internal/pr-detail";
import type { DigestPr } from "./internal/review-digest";
import type { WorkersProjection } from "./lib/worker-delegation";

const directories: string[] = [];
afterEach(() => {
	for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});
const boardPath = (): string => {
	const directory = mkdtempSync(join(tmpdir(), "prs-board-"));
	directories.push(directory);
	return join(directory, "board.json");
};

describe("the board's mutes", () => {
	test("a board saved before mutes existed reads as none muted; a saved mute reads back", async () => {
		const path = boardPath();
		const { muted: _legacy, ...before } = emptyBoardState();
		writeFileSync(path, JSON.stringify(before));
		const legacy = await loadBoardState(path);
		expect(legacy.ok && legacy.state.muted).toEqual({});
		await saveBoardState(path, { ...emptyBoardState(), muted: { "3473": "a".repeat(40) } });
		const saved = await loadBoardState(path);
		expect(saved.ok && saved.state.muted).toEqual({ "3473": "a".repeat(40) });
	});

	test("a record that is not PR → head fails the board closed like any other", async () => {
		const path = boardPath();
		writeFileSync(path, JSON.stringify({ ...emptyBoardState(), muted: { "3473": 7 } }));
		expect((await loadBoardState(path)).ok).toBe(false);
	});

	test("against the market read a mute stands at its head, drops when the head moved or the PR left, and nothing drops without a read", () => {
		const muted = { "1": "a".repeat(40), "2": "b".repeat(40), "3": "c".repeat(40) };
		const prs = [
			{ pr: 1, headSha: "a".repeat(40) },
			{ pr: 2, headSha: "d".repeat(40) },
		];
		expect(mutesStanding(muted, prs)).toEqual({ "1": "a".repeat(40) });
		expect(mutesStanding(muted, null)).toEqual(muted);
	});
});

/* ————— the board tells the truth about GitHub (B2.a, B2.c) ————— */

/** The controller over fake seams: a clock the test moves, the real poll
 *  cadence on that clock, a market the test hands out, and a log of every
 *  seam the controller reached for — the GitHub reads a tick or a desk open
 *  actually spends. A seam with no stub throws, naming itself. */
const GENERATED_AT = "2026-09-11T12:00:00Z";
const SHA = "a".repeat(40);
const marketPr = (pr: number, over: Partial<DigestPr> = {}): DigestPr => ({
	pr,
	title: `PR ${pr}`,
	url: `https://github.com/acme/repo/pull/${pr}`,
	author: "alanpog",
	isDraft: false,
	isAdr: false,
	headSha: SHA,
	bucket: "first",
	waitingHours: 1,
	reviewable: false,
	needsVolunteer: false,
	waitingOnSpecific: false,
	named: [],
	requestedReviewers: [],
	staleApprovers: [],
	humansAtHead: [],
	engagedAtHead: [],
	mergeState: "BLOCKED",
	mergeable: "MERGEABLE",
	ciStatus: "green",
	ciFailures: [],
	hasConflict: false,
	totalApprovalsAtHead: 0,
	changesRequestedAtHead: [],
	autoMerge: false,
	headRefName: `feature/${pr}`,
	baseRefName: "main",
	isCrossRepository: false,
	mergeQueue: null,
	...over,
});
const ownPr = (pr: number, over: Partial<DigestPr> = {}): DigestPr => marketPr(pr, { author: "brian", bucket: "author", ...over });

const emptyProjection = (): WorkersProjection => ({
	summary: { live: 0, resting: 0, returned: 0, pending: 0, failed: 0, departed: 0, archived: 0, migratedConversations: 0 },
	groups: [],
	workers: [],
	ungrouped: [],
	cleanupFailures: [],
});

const harness = () => {
	const directory = mkdtempSync(join(tmpdir(), "prs-controller-"));
	directories.push(directory);
	const paths = { root: directory, ledger: join(directory, "review-ledger.json"), board: join(directory, "board.json"), fixList: join(directory, "fix-list.json") };
	let nowMs = Date.parse(GENERATED_AT);
	const calls: string[] = [];
	let market: DigestPr[] = [];
	let generatedAt = GENERATED_AT;
	let resting = false;
	const stubs: Partial<PrsSeams> = {
		now: () => new Date(nowMs),
		cadence: createPollCadence({ now: () => nowMs }),
		readDigest: async () => ({ ok: true, digest: { generatedAt, counts: {}, prs: market }, fromCache: resting, fetchedAt: generatedAt }),
		readDetail: async (_tend, pr) => createPrDetailReader().read(pr),
		readDirectRow: async (_tend, pr) => {
			const row = market.find((candidate) => candidate.pr === pr);
			if (row === undefined) throw new Error(`Pull request #${pr} is not on GitHub.`);
			return row;
		},
		readSize: async () => ({ files: 1, additions: 2, deletions: 3, commits: 4 }),
		readProjects: async () => ({}),
		reconcile: async () => emptyProjection(),
		observeFixing: async () => ({ lanes: [], listed: [] }),
	};
	const seams = new Proxy({} as PrsSeams, {
		get: (_target, key) => {
			if (key === "extractQuestions") return undefined;
			const stub = (stubs as Record<string | symbol, unknown>)[key];
			if (stub === undefined) throw new Error(`The test stands no seam for ${String(key)}.`);
			if (typeof stub !== "function" || key === "now") return stub;
			return (...args: unknown[]) => {
				calls.push(key === "readDigest" ? "readDigest" : `${String(key)}(${typeof args[1] === "number" ? args[1] : (args[1] as { pr?: number } | undefined)?.pr ?? ""})`);
				return (stub as (...input: unknown[]) => unknown)(...args);
			};
		},
	});
	const controller = createPrsController({ config: prsConfig({ dev: { ghLogin: "brian" } }), paths, seams });
	const tend = { draw: async () => undefined } as unknown as PrsTend;
	const ctx: PrsContext = { sessions: [] };
	return {
		controller,
		paths,
		calls,
		tick: () => controller.observe(tend, ctx),
		open: (pr: number) => controller.refresh(tend, ctx, pr),
		setMarket: (prs: DigestPr[], at = generatedAt) => { market = prs; generatedAt = at; },
		rest: (on: boolean) => { resting = on; },
		advance: (ms: number) => { nowMs += ms; },
		due: () => stubs.cadence!.due(),
	};
};

describe("opening a desk reads that PR alone and never re-arms the market poll (B2.a)", () => {
	test("N desk opens inside the minute spend N direct reads and zero market searches beyond the cadence's own", async () => {
		const board = harness();
		board.setMarket([ownPr(3467), marketPr(3473)]);
		await board.tick();
		expect(board.calls.filter((call) => call === "readDigest")).toHaveLength(1);
		board.calls.length = 0;

		/* Six desks in a minute — Brian's PR, a market PR, his again — on a
		   half-minute tick: 2026-09-10's cadence never left its fast step. */
		for (const pr of [3467, 3473, 3467, 3473, 3467, 3467]) {
			board.advance(5_000);
			await board.open(pr);
			expect(board.due()).toBe(false);
		}
		board.advance(29_000);
		await board.tick();
		expect(board.calls.filter((call) => call === "readDigest")).toHaveLength(0);
		/* The desk's reads: the pressed row, its (free) detail, and a market
		   PR's size once per head. Nothing for the other rows. */
		expect(board.calls.filter((call) => call.startsWith("readDirectRow"))).toEqual(["readDirectRow(3467)", "readDirectRow(3473)", "readDirectRow(3467)", "readDirectRow(3473)", "readDirectRow(3467)", "readDirectRow(3467)"]);
		expect(board.calls.filter((call) => call.startsWith("readDetail"))).toEqual(["readDetail(3467)", "readDetail(3467)", "readDetail(3467)", "readDetail(3467)"]);
		expect(board.calls.filter((call) => call.startsWith("readSize"))).toEqual(["readSize(3473)"]);
		expect(board.calls.filter((call) => call.startsWith("readLanding"))).toEqual([]);

		/* The cadence's own next search comes when it was always going to. */
		board.advance(31_000);
		expect(board.due()).toBe(true);
		await board.tick();
		expect(board.calls.filter((call) => call === "readDigest")).toHaveLength(1);
	});

	test("the desk's read repairs that row's facts now: the digest row, its detail and landing say what GitHub said to the direct read", async () => {
		const board = harness();
		board.setMarket([ownPr(3467, { ciStatus: "failing", ciFailures: ["lint"] })]);
		await board.tick();
		/* GitHub moved on; the market has not been asked again. */
		board.setMarket([ownPr(3467, { ciStatus: "green", ciFailures: [], mergeState: "CLEAN", totalApprovalsAtHead: 2 })]);
		board.advance(10_000);
		await board.open(3467);
		const row = board.controller.currentRegion()!.rows.find((candidate) => candidate.pr.pr === 3467)!;
		expect(row.pr.ciStatus).toBe("green");
		expect(row.detail?.approvalsAtHead).toBe(2);
		expect(row.landing?.checks?.state).toBe("passing");
		expect(row.landing?.mergeStateStatus).toBe("CLEAN");
		expect(row.factsAge).toBeUndefined();
		/* The board's own Refresh press is the one thing that re-arms. */
		expect(board.due()).toBe(false);
		await board.controller.refresh({ draw: async () => undefined } as unknown as PrsTend, { sessions: [] });
		expect(board.calls.filter((call) => call === "readDigest")).toHaveLength(2);
	});
});

describe("a resting market is drawn as stale, and its rows wear their read age (B2.a)", () => {
	test("while the budget rests the cached digest reads stale at any age and every row carries factsAge; the next real read clears both", async () => {
		const board = harness();
		board.setMarket([ownPr(3467), marketPr(3473)]);
		await board.tick();
		expect(board.controller.currentRegion()!.feed).toMatchObject({ fromCache: false, stale: false });
		expect(board.controller.currentRegion()!.rows.map((row) => row.factsAge)).toEqual([undefined, undefined]);

		board.rest(true);
		board.advance(3 * 60_000);
		await board.tick();
		const resting = board.controller.currentRegion()!;
		expect(resting.feed).toMatchObject({ fromCache: true, stale: true, ageMinutes: 3 });
		expect(resting.rows.map((row) => row.factsAge)).toEqual([3, 3]);

		board.rest(false);
		board.setMarket([ownPr(3467), marketPr(3473)], "2026-09-11T12:07:00Z");
		board.advance(4 * 60_000);
		await board.tick();
		const fresh = board.controller.currentRegion()!;
		expect(fresh.feed).toMatchObject({ fromCache: false, stale: false, ageMinutes: 0 });
		expect(fresh.rows.map((row) => row.factsAge)).toEqual([undefined, undefined]);
	});
});

describe("the queue's memory (B2.c)", () => {
	test("a PR seen queued keeps the fact on its landing across later reads and on board.json; one never queued carries none; a PR that leaves the market takes it along", async () => {
		const board = harness();
		board.setMarket([ownPr(3394, { mergeQueue: { position: 1, enqueuedAt: null }, autoMerge: true }), ownPr(3439)]);
		await board.tick();
		const landingOf = (pr: number) => board.controller.currentRegion()!.rows.find((row) => row.pr.pr === pr)?.landing;
		expect(landingOf(3394)?.sawQueuedAt).toBe(GENERATED_AT);
		expect(landingOf(3439)?.sawQueuedAt).toBeUndefined();

		/* Dequeued and disarmed: the memory stands, and it survived the write. */
		board.setMarket([ownPr(3394), ownPr(3439)], "2026-09-11T12:05:00Z");
		board.advance(5 * 60_000);
		await board.tick();
		expect(landingOf(3394)).toMatchObject({ queue: null, autoMerge: false, sawQueuedAt: GENERATED_AT });
		expect((await loadBoardState(board.paths.board))).toMatchObject({ ok: true, state: { sawQueued: { "3394": GENERATED_AT } } });

		board.setMarket([ownPr(3439)], "2026-09-11T12:10:00Z");
		board.advance(5 * 60_000);
		await board.tick();
		expect((await loadBoardState(board.paths.board))).toMatchObject({ ok: true, state: { sawQueued: {} } });
	});

	test("a board saved before the memory existed reads as none seen; a record that is not PR → instant fails the board closed", async () => {
		const path = boardPath();
		const { sawQueued: _legacy, ...before } = emptyBoardState();
		writeFileSync(path, JSON.stringify(before));
		const legacy = await loadBoardState(path);
		expect(legacy.ok && legacy.state.sawQueued).toEqual({});
		writeFileSync(path, JSON.stringify({ ...emptyBoardState(), sawQueued: { "3394": "yesterday-ish" } }));
		expect((await loadBoardState(path)).ok).toBe(false);
	});
});
