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
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createPrsController, emptyBoardState, loadBoardState, mutesStanding, prsConfig, saveBoardState, type PrsContext, type PrsSeams, type PrsTend } from "./controller";
import { observeFixing, queueFixing } from "./fixing";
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
		listWorkspaces: async () => [],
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

/**
 * The action behind the F1/F2 dry run (internal/finished-pr-cleanup.test.ts):
 * on the next due tick a merged PR's roster session and on-disk clone that no
 * board record names are archived, deleted and removed, and a report and
 * ledger row of a PR that finished a week ago with no clone left go too.
 * The seams are a recording proxy: every GitHub, roster and filesystem verb
 * the tick needs is answered here, and anything else the tick reaches for is
 * a test failure, not a silent skip.
 */

const CLEANUP_NOW = "2026-09-11T12:00:00Z";
const CHECKOUT_3129 = "/state/prs-fixing/workspaces/64796161-686e-8b06-a497-4ffc00f14d6b/checkout";

type Recorded = { name: string; args: unknown[] };

/** A seam bag that records every call and refuses the ones the test did not
 *  script, so a new read on the tick shows up as a named failure. */
const recordingSeams = (scripted: Partial<PrsSeams>): { seams: PrsSeams; calls: Recorded[] } => {
	const calls: Recorded[] = [];
	const seams = new Proxy(scripted as PrsSeams, {
		get: (target, name) => {
			const scriptedSeam = target[name as keyof PrsSeams];
			/* The one optional seam reads as absent; every other gap is a failure. */
			if (name === "extractQuestions") return undefined;
			if (scriptedSeam === undefined) throw new Error(`seam ${String(name)} was not scripted`);
			if (typeof scriptedSeam !== "function") return scriptedSeam;
			return (...args: unknown[]) => {
				calls.push({ name: String(name), args });
				return (scriptedSeam as (...input: unknown[]) => unknown)(...args);
			};
		},
	});
	return { seams, calls };
};


describe("cleanupFinishedPrs adopts what the inventory never knew (F1/F2)", () => {
	test("a merged PR's rostered session and clone with no board record are archived, deleted and removed; a week-old report and ledger row of another merged PR go with one direct read", async () => {
		const root = mkdtempSync(join(tmpdir(), "prs-cleanup-"));
		directories.push(root);
		const paths = { root, board: join(root, "board.json"), ledger: join(root, "review-ledger.json"), fixList: join(root, "fix-list.json") };
		/* The board: no workspace for #3129; #3280's review report from 08-31. */
		writeFileSync(paths.board, JSON.stringify({
			...emptyBoardState(),
			reports: { "3280": { pr: 3280, verdict: "posted", summary: "APPROVE.", event: "APPROVE", reportedAt: "2026-08-31T14:02:36Z", slot: "50edc932" } },
			answers: { "3280": [{ at: "2026-08-31T13:40:00Z", kind: "answer", question: "Keep it?", answer: "yes" }] },
		}));
		writeFileSync(paths.ledger, JSON.stringify({
			reviews: {
				"3280": { lastReviewedSha: "a".repeat(40), headSha: "a".repeat(40), attempt: 1, status: "done", type: "review", slot: "50edc932", startedAt: "2026-08-31T13:28:25.198Z" },
				/* Merged too, but its row is three days old: kept for the grace. */
				"3305": { lastReviewedSha: "b".repeat(40), headSha: "b".repeat(40), attempt: 1, status: "done", type: "review", slot: "4dd94632", startedAt: "2026-09-08T16:56:36.904Z", closedAt: "2026-09-08T19:34:14.807Z" },
			},
			dayCounts: {}, backoff: {}, providerCooldownUntil: null, reReviewHandledAt: {},
		}));
		const archived: string[] = [];
		const deleted: string[] = [];
		const removed: unknown[] = [];
		const stateReads: number[] = [];
		const digest = { generatedAt: CLEANUP_NOW, counts: {}, prs: [] as never[] };
		const { seams, calls } = recordingSeams({
			now: () => new Date(CLEANUP_NOW),
			cadence: { due: () => true, quicken: () => {}, saw: () => {} } as never,
			readDigest: async () => ({ ok: true as const, digest, fromCache: false, fetchedAt: CLEANUP_NOW }),
			reconcile: async () => ({
				summary: { live: 0, resting: 0, returned: 0, pending: 0, failed: 0, departed: 0, archived: 1, migratedConversations: 0 },
				groups: [], ungrouped: [], cleanupFailures: [],
				workers: [{
					slot: "9c0d261f-423c-40ed-955d-937fe6621346", sessionId: "sess-a66b9bec-7ae3", role: "background",
					origin: { kind: "context", contextId: "prs", goal: "Fix PR #3129 · Rebase · main" }, supervisor: null,
					root: "9c0d261f-423c-40ed-955d-937fe6621346", depth: 0, goal: "Fix PR #3129", state: "returned",
					workspace: { mode: "shared", cwd: CHECKOUT_3129 }, createdAt: "2026-08-27T19:41:10.837Z",
				}],
			}) as never,
			listWorkspaces: async (_tend: unknown, pool: string) =>
				pool === "fix" ? [{ slot: "64796161-686e-8b06-a497-4ffc00f14d6b", checkout: CHECKOUT_3129 }] : [],
			readPullRequestState: async (_tend: unknown, pr: number) => {
				stateReads.push(pr);
				return "MERGED" as const;
			},
			removeFixWorkspace: async (_tend: unknown, slot: string, options: unknown) => {
				removed.push([slot, options]);
			},
			readProjects: async () => ({}),
			observeFixing: async () => ({ lanes: [], listed: [] }),
			workerActivityAt: async () => 0,
		} as Partial<PrsSeams>);
		const tend = {
			draw: async () => {},
			sessions: {
				archive: async (id: string) => { archived.push(id); },
				delete: async (id: string) => { deleted.push(id); },
			},
		} as never;
		const controller = createPrsController({ config: prsConfig({ dev: { ghLogin: "brian" } }), paths, seams });
		await controller.observe(tend, { sessions: [] });

		/* F1: the roster session and clone of merged #3129. */
		expect(archived).toEqual(["sess-a66b9bec-7ae3"]);
		expect(deleted).toEqual(["sess-a66b9bec-7ae3"]);
		expect(removed).toEqual([["64796161-686e-8b06-a497-4ffc00f14d6b", { discardLocalWork: true }]]);
		const board = await loadBoardState(paths.board);
		expect(board.ok && board.state.workspaces).toEqual({});
		/* F2: #3280's report, answers and ledger row are gone after one read;
		   #3305's row stands inside its grace, unread. */
		expect(stateReads.sort()).toEqual([3129, 3280]);
		expect(board.ok && board.state.reports).toEqual({});
		expect(board.ok && board.state.answers).toEqual({});
		const ledger = JSON.parse(readFileSync(paths.ledger, "utf8")) as { reviews: Record<string, unknown> };
		expect(Object.keys(ledger.reviews)).toEqual(["3305"]);
		expect(calls.some((call) => call.name === "listWorkspaces")).toBe(true);
	});
});

/* ————— the press's words land within the tick (Y1.1); the relaunch opens the
   failed session's checkout (Y1.2) — the real fixing pass under the controller ————— */

type Diagnosis = Awaited<ReturnType<PrsSeams["readDiagnosis"]>>;
const diagnosisOf = (pr: DigestPr, failing: string[]): Diagnosis => ({
	pullRequest: {
		number: pr.pr,
		title: pr.title,
		url: pr.url,
		state: "OPEN",
		headRefName: pr.headRefName ?? `feature/${pr.pr}`,
		baseRefName: "main",
		isCrossRepository: false,
		isDraft: false,
		checks: { state: failing.length === 0 ? "passing" : "failing", failing },
	},
	headRefOid: pr.headSha,
	mergeable: "MERGEABLE",
	changesRequestedBy: [],
	workRules: [],
	unresolvedThreads: [],
	pendingReviewers: [],
});

/** The controller over the REAL fixing pass: GitHub answers with the one
 *  diagnosis the test hands out, the roster is what the test says, and
 *  every spawn, mail and wake is logged. */
const fixingHarness = (input: { pr: DigestPr; failing: string[] }) => {
	const root = mkdtempSync(join(tmpdir(), "prs-fixing-controller-"));
	directories.push(root);
	const paths = { root, board: join(root, "board.json"), ledger: join(root, "review-ledger.json"), fixList: join(root, "fix-list.json") };
	let nowMs = Date.parse(GENERATED_AT);
	let workers: WorkersProjection["workers"] = [];
	const log = { delegations: [] as Array<{ goal: string; cwd: string }>, sends: [] as Array<{ id: string; body: string }>, revives: [] as string[], clones: [] as string[] };
	let spawns = 0;
	const { seams, calls } = recordingSeams({
		now: () => new Date(nowMs),
		cadence: createPollCadence({ now: () => nowMs }),
		readDigest: async () => ({ ok: true as const, digest: { generatedAt: new Date(nowMs).toISOString(), counts: {}, prs: [input.pr] }, fromCache: false, fetchedAt: new Date(nowMs).toISOString() }),
		readDetail: async (_tend, pr) => createPrDetailReader().read(pr),
		readDirectRow: async () => input.pr,
		readSize: async () => ({ files: 1, additions: 2, deletions: 3, commits: 4 }),
		readProjects: async () => ({}),
		readLanding: async () => ({ headSha: input.pr.headSha, autoMerge: false, mergeQueueEntry: null, checks: null, mergeStateStatus: "CLEAN" }) as never,
		readPullRequestState: async () => "OPEN" as const,
		readDiagnosis: async () => diagnosisOf(input.pr, input.failing),
		reconcile: async () => ({ ...emptyProjection(), workers }),
		listWorkspaces: async () => [],
		observeFixing,
		queueFixing,
		prepareFixWorkspace: async (_tend, request: { slot: string }) => {
			log.clones.push(request.slot);
			return { checkout: `/clones/fix/${request.slot}/checkout` };
		},
		prepareHandWorkspace: async () => ({ slot: "hand-slot", checkout: "/clones/hand/checkout" }),
		delegate: async (_tend, _ctx, request: { goal: string; workspace: { cwd: string } }) => {
			spawns += 1;
			log.delegations.push({ goal: request.goal, cwd: request.workspace.cwd });
			return { sessionId: `sess-${spawns}`, slot: `slot-${spawns}` };
		},
		send: async (_tend, id: string, body: string) => {
			log.sends.push({ id, body });
		},
		revive: async (_tend, id: string) => {
			log.revives.push(id);
		},
		workerActivityAt: async (_slot: string, since: string) => Date.parse(since),
	} as Partial<PrsSeams>);
	const controller = createPrsController({ config: prsConfig({ dev: { ghLogin: "brian" } }), paths, seams });
	const tend = { draw: async () => {} } as unknown as PrsTend;
	const ctx: PrsContext = { sessions: [] };
	return {
		controller,
		tend,
		ctx,
		log,
		calls,
		/** A due tick: the cadence's slowest step is four minutes, so each is one. */
		tick: async () => {
			nowMs += 4 * 60_000;
			await controller.observe(tend, ctx);
		},
		roster: (next: WorkersProjection["workers"]) => {
			workers = next;
		},
		board: async () => {
			const loaded = await loadBoardState(paths.board);
			if (!loaded.ok) throw new Error(loaded.error);
			return loaded.state;
		},
	};
};

const rostered = (slot: string, sessionId: string, state: WorkersProjection["workers"][number]["state"], cwd: string): WorkersProjection["workers"][number] => ({
	slot, sessionId, role: "background", origin: { kind: "context", contextId: "prs", goal: `PR #3260` }, supervisor: null, root: slot, depth: 0, goal: "PR #3260", state,
	workspace: { mode: "attached", cwd },
} as never);

describe("Fix with words on a PR with nothing to fix still lands the words within the tick (Y1.1)", () => {
	test("the pressed diagnosis cuts no folds → a conversation on the PR carries the words; the board keeps none", async () => {
		const pr = ownPr(3260, { ciStatus: "green" });
		const h = fixingHarness({ pr, failing: [] });
		await h.controller.fix(h.tend, h.ctx, 3260, "rebase onto main and squash the fixups");
		expect((await h.board()).instructions["3260"]).toEqual([{ at: GENERATED_AT.replace("Z", ".000Z"), text: "rebase onto main and squash the fixups", headSha: pr.headSha }]);
		/* One tick: the forced diagnosis finds nothing, and the words go to a
		   hand — the composer's old path — instead of sitting unheard. */
		await h.tick();
		expect(h.log.clones).toEqual([]);
		expect(h.log.delegations).toHaveLength(1);
		expect(h.log.delegations[0]!.goal).toContain("rebase onto main and squash the fixups");
		expect(h.log.delegations[0]!.cwd).toBe("/clones/hand/checkout");
		const board = await h.board();
		expect(board.hands["3260"]).toMatchObject({ sessionId: "sess-1", worker: "slot-1", checkout: "/clones/hand/checkout" });
		expect(board.instructions["3260"]).toBeUndefined();
		/* The watch stands; the next tick launches nothing more. */
		await h.tick();
		expect(h.log.delegations).toHaveLength(1);
	});
});

describe("the relaunch after a failed session opens that session's checkout (B1.d, Y1.2)", () => {
	test("the worker fails before it reports; the retry wakes it in the first checkout — one clone, one session", async () => {
		const pr = ownPr(3260, { ciStatus: "failing", ciFailures: ["unit"] });
		const h = fixingHarness({ pr, failing: ["unit"] });
		await h.controller.fix(h.tend, h.ctx, 3260);
		await h.tick();
		/* The first fold: one clone, one delegate, in that clone. */
		expect(h.log.clones).toHaveLength(1);
		expect(h.log.delegations).toEqual([{ goal: expect.stringContaining("#3260"), cwd: `/clones/fix/${h.log.clones[0]}/checkout` }]);
		const checkout = h.log.delegations[0]!.cwd;
		/* The roster marks the session failed before the next tick. */
		h.roster([rostered("slot-1", "sess-1", "failed", checkout)]);
		await h.tick();
		/* The relaunch resumed it: mailed and woken in the same checkout, no
		   second clone, no second session. */
		expect(h.log.clones).toHaveLength(1);
		expect(h.log.delegations).toHaveLength(1);
		expect(h.log.sends.map((send) => send.id)).toEqual(["sess-1"]);
		expect(h.log.sends[0]!.body).toContain("Continue this PR in the existing checkout");
		expect(h.log.revives).toEqual(["sess-1"]);
		const board = await h.board();
		expect(board.conversations["3260"]).toMatchObject({ sessionId: "sess-1", slot: "slot-1", checkout });
		expect(Object.values(board.workspaces).filter((workspace) => workspace.pr === 3260)).toHaveLength(1);
	});
});

describe("an instruction lives as long as its lane at its head (Y1.3)", () => {
	test("the words ride the fold and its relaunch, and go when the lane fails — the next automatic lane hears nothing", async () => {
		const pr = ownPr(3260, { ciStatus: "failing", ciFailures: ["unit"] });
		const h = fixingHarness({ pr, failing: ["unit"] });
		await h.controller.fix(h.tend, h.ctx, 3260, "keep the migration in one commit");
		await h.tick();
		expect(h.log.delegations).toHaveLength(1);
		expect(h.log.delegations[0]!.goal).toContain("- keep the migration in one commit");
		const checkout = h.log.delegations[0]!.cwd;
		/* Returned without a report: the relaunch, in the same session, hears them again. */
		h.roster([rostered("slot-1", "sess-1", "returned", checkout)]);
		await h.tick();
		expect(h.log.sends).toHaveLength(1);
		expect(h.log.sends[0]!.body).toContain("- keep the migration in one commit");
		expect((await h.board()).instructions["3260"]).toHaveLength(1);
		/* A second empty return fails the lane: the words are cleared with it. */
		await h.tick();
		expect(h.log.sends).toHaveLength(1);
		expect((await h.board()).instructions["3260"]).toBeUndefined();
	});
});
