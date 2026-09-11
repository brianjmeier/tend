/**
 * Review continuity (audit B5, B3.a/B3.b, B4): a Review press resumes the
 * PR's prior review session instead of spawning a stranger; the draft pins
 * the head the lane REVIEWED, so Post compares GitHub against that; a lane
 * that has returned may still hand in a revised verdict; and what Brian types
 * under a PR reaches the worker — a live one as a follow-up prompt, a resting
 * one by mail-and-wake — instead of being talked over by the fold's brief.
 *
 * The controller runs against fake seams: no GitHub, no roster, no clones.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { WorkerSummary, WorkersProjection } from "../../lib/worker-delegation";
import {
	createPrsController,
	emptyBoardState,
	loadBoardState,
	prsConfig,
	saveBoardState,
	type PrsContext,
	type PrsSeams,
	type PrsTend,
} from "./controller";
import type { FixingView } from "./internal/fix-runtime";
import { createPollCadence } from "./internal/poll-cadence";
import type { PrDetail } from "./internal/pr-detail";
import type { DigestPr } from "./internal/review-digest";
import { emptyLedger, loadLedger, saveLedger, type ReviewLedger } from "./internal/review-ledger";

const LAUNCH_HEAD = "3e080d219a76334fc613d9568604422b8d9dc939";
const REVIEWED_HEAD = "4694c46f1a2b3c4d5e6f708192a3b4c5d6e7f809";
const PRIOR_HEAD = "9bc92720aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const CHECKOUT = "/clones/review-3462";

const directories: string[] = [];
afterEach(() => {
	for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

const marketPr = (headSha: string): DigestPr => ({
	pr: 3462,
	title: "THE-5079 remove the unverified-update banners",
	url: "https://github.com/example/monorepo/pull/3462",
	author: "alanpog",
	isDraft: false,
	isAdr: false,
	headSha,
	bucket: "first",
	waitingHours: 3,
	reviewable: true,
	needsVolunteer: true,
	waitingOnSpecific: false,
	named: [],
	requestedReviewers: [],
	staleApprovers: [],
	humansAtHead: [],
	engagedAtHead: [],
	mergeState: "CLEAN",
});

const detail = (headSha: string): PrDetail => ({
	checks: { state: "passing", failing: [] } as unknown as PrDetail["checks"],
	hasConflict: false,
	approvalsAtHead: 0,
	changesRequestedAtHead: [],
	mergeQueueEntry: null,
	headRefName: "feat/the-5079",
	baseRefName: "main",
	isCrossRepository: false,
	headSha,
});

const worker = (slot: string, sessionId: string, state: WorkerSummary["state"]): WorkerSummary => ({
	slot,
	sessionId,
	role: "background",
	origin: { kind: "context", contextId: "prs", goal: "PR #3462" },
	supervisor: null,
	root: slot,
	depth: 0,
	goal: "PR #3462",
	state,
});

const projectionOf = (workers: WorkerSummary[]): WorkersProjection => ({
	summary: { live: 0, resting: 0, returned: 0, pending: 0, failed: 0, departed: 0, archived: 0, migratedConversations: 0 },
	groups: [],
	workers,
	ungrouped: [],
	cleanupFailures: [],
});


/** A controller on temp files with fake seams. Every seam the tests do not
 *  expect to be crossed throws by name, so a new dependency is a visible
 *  failure, not a silent undefined. */
const harness = (input: {
	board?: (state: ReturnType<typeof emptyBoardState>) => void;
	ledger?: (ledger: ReviewLedger) => void;
	workers?: WorkerSummary[];
	githubHead?: string;
	dev?: string;
} = {}) => {
	const root = mkdtempSync(join(tmpdir(), "prs-review-"));
	directories.push(root);
	const paths = { root, ledger: join(root, "review-ledger.json"), board: join(root, "board.json"), fixList: join(root, "fix-list.json") };
	const state = emptyBoardState();
	input.board?.(state);
	const ledger = emptyLedger();
	input.ledger?.(ledger);
	saveLedger(paths.ledger, ledger);
	const facts = {
		workers: input.workers ?? [],
		githubHead: input.githubHead ?? LAUNCH_HEAD,
		pr: marketPr(input.githubHead ?? LAUNCH_HEAD),
		reviewNeed: { needs: true, reason: "" },
		refuseRevive: false,
	};
	const log = {
		delegations: [] as Array<{ goal: string; workspace: unknown }>,
		sends: [] as Array<{ id: string; body: string }>,
		prompts: [] as Array<{ id: string; message: string; mode: string }>,
		revives: [] as string[],
		posted: [] as Array<{ pr: number; headSha: string; event: string }>,
		queued: [] as Array<{ pr: number }>,
		queuedDeps: null as null | Parameters<PrsSeams["queueFixing"]>[0]["deps"],
	};
	let fixingView: FixingView = { lanes: [], listed: [] };
	const implemented: Partial<PrsSeams> = {
		now: () => new Date("2026-09-10T19:56:00.000Z"),
		cadence: createPollCadence(),
		readDirectRow: async () => facts.pr,
		readPullRequestState: async () => "OPEN",
		readReviewNeed: async () => facts.reviewNeed,
		readHead: async () => facts.githubHead,
		readDetail: async (_tend, pr) => detail(pr.headSha),
		prepareReviewWorkspace: async () => ({ slot: "review-slot", checkout: CHECKOUT }),
		removeReviewWorkspace: async () => {},
		reconcile: async () => projectionOf(facts.workers),
		delegate: async (_tend, _ctx, request) => {
			log.delegations.push({ goal: request.goal, workspace: request.workspace });
			return { sessionId: "sess-new", slot: "slot-new" };
		},
		send: async (_tend, id, body) => {
			log.sends.push({ id, body });
		},
		prompt: async (_tend, id, message, mode) => {
			log.prompts.push({ id, message, mode });
		},
		revive: async (_tend, id) => {
			if (facts.refuseRevive) throw new Error("pi did not answer \"revive\" within 30 seconds");
			log.revives.push(id);
		},
		prepareHandWorkspace: async () => ({ slot: "hand-slot", checkout: "/clones/hand-3462" }),
		readCompare: async () => ({
			commits: [{ sha: "161f44c0000000000000000000000000000000000", message: "fix: pin the actions:read scope\n\nlonger body" }],
			files: ["packages/agent/src/detect.ts", "docs/runbook.md"],
		}),
		postReview: async (_tend, review) => {
			log.posted.push({ pr: review.pr, headSha: review.headSha, event: review.event });
		},
		queueFixing: async (request) => {
			log.queued.push({ pr: request.pr.pr });
			log.queuedDeps = request.deps;
			return fixingView;
		},
	};
	const seams = new Proxy(implemented as PrsSeams, {
		get: (target, name) => {
			if (name in target) return target[name as keyof PrsSeams];
			/* The one optional seam: absent means the questions pass is off. */
			if (name === "extractQuestions") return undefined;
			throw new Error(`The test crossed seam "${String(name)}" without a fake for it.`);
		},
	});
	const controller = createPrsController({
		config: prsConfig({ dev: { ghLogin: input.dev ?? "brian" } }),
		paths,
		seams,
	});
	const tend = { draw: async () => {} } as unknown as PrsTend;
	const ctx: PrsContext = { sessions: [] };
	return {
		controller,
		tend,
		ctx,
		facts,
		log,
		paths,
		setFixing: (view: FixingView) => {
			fixingView = view;
		},
		/** The board as it stands on disk — what a restart would read. */
		board: async () => {
			const loaded = await loadBoardState(paths.board);
			if (!loaded.ok) throw new Error(loaded.error);
			return loaded.state;
		},
		saveBoard: () => saveBoardState(paths.board, state),
		/** The ledger as it stands on disk. */
		ledger: () => {
			const loaded = loadLedger(paths.ledger);
			if (!loaded.ok) throw new Error(loaded.error);
			return loaded.ledger;
		},
	};
};

const priorReview = (h: Parameters<typeof harness>[0] & object, state: WorkerSummary["state"]) => ({
	...h,
	board: (board: ReturnType<typeof emptyBoardState>) => {
		board.conversations["3462"] = { sessionId: "sess-old", slot: "slot-old", checkout: CHECKOUT, startedAt: "2026-09-10T19:33:00.000Z" };
		board.clones["3462"] = { workspace: "review-slot", checkout: CHECKOUT };
	},
	ledger: (ledger: ReviewLedger) => {
		ledger.reviews["3462"] = {
			lastReviewedSha: PRIOR_HEAD,
			headSha: PRIOR_HEAD,
			attempt: 1,
			status: "done",
			type: "review",
			slot: "slot-old",
			startedAt: "2026-09-10T19:33:00.000Z",
			lastVerdict: "APPROVED",
			closedAt: "2026-09-10T19:54:00.000Z",
		};
	},
	workers: [worker("slot-old", "sess-old", state)],
});

const drafted = (headSha?: string, publication: "post" | "hold" = "hold") => ({
	pr: 3462,
	verdict: "drafted",
	summary: "APPROVE at the real head.",
	event: "APPROVE",
	findings: [],
	publication,
	...(headSha === undefined ? {} : { headSha }),
});

describe("re-review resumes the prior review session (B5)", () => {
	test("a Review press with the prior reviewer resting wakes THAT session with the diff since the last reviewed head — no new delegate", async () => {
		const h = harness(priorReview({ githubHead: REVIEWED_HEAD }, "returned"));
		await h.saveBoard();
		const launched = await h.controller.review(h.tend, h.ctx, { pr: 3462 });
		expect(launched).toEqual({ sessionId: "sess-old", slot: "slot-old" });
		expect(h.log.delegations).toEqual([]);
		expect(h.log.revives).toEqual(["sess-old"]);
		expect(h.log.sends).toHaveLength(1);
		const wake = h.log.sends[0]!.body;
		expect(wake).toContain(`your previous review covered ${PRIOR_HEAD}`);
		expect(wake).toContain(`the head is now ${REVIEWED_HEAD}`);
		expect(wake).toContain("1 new commit");
		expect(wake).toContain("161f44c fix: pin the actions:read scope");
		expect(wake).toContain("packages/agent/src/detect.ts");
		expect(wake).toContain("Review pass: re-review");
		expect(wake).toContain("report `drafted` or `blocked` again");
		/* The lane is the old slot, the run a re-review at the current head. */
		const board = await h.board();
		expect(board.reviews["3462"]).toMatchObject({ phase: "running", worker: "slot-old", type: "re-review", headSha: REVIEWED_HEAD });
		expect(board.conversations["3462"]?.sessionId).toBe("sess-old");
	});

	test("a re-review at the head the last review covered says so — never \"Diff abc..abc\" (Y1.4)", async () => {
		const h = harness(priorReview({ githubHead: PRIOR_HEAD }, "returned"));
		await h.saveBoard();
		await h.controller.review(h.tend, h.ctx, { pr: 3462 });
		const wake = h.log.sends[0]!.body;
		expect(wake).toContain(`same head as your last review (${PRIOR_HEAD})`);
		expect(wake).toContain("re-check only what the request asks");
		expect(wake).not.toContain("Diff ");
		expect(wake).not.toContain("the head is now");
	});

	test("a prior session whose wake is refused falls back to a fresh delegate in the same checkout, the attempt spent once (Y1.4)", async () => {
		const h = harness(priorReview({ githubHead: REVIEWED_HEAD }, "returned"));
		h.facts.refuseRevive = true;
		await h.saveBoard();
		const launched = await h.controller.review(h.tend, h.ctx, { pr: 3462 });
		expect(launched).toEqual({ sessionId: "sess-new", slot: "slot-new" });
		/* The mail went to the old session before its wake was refused; the
		   fresh reviewer owns the lane, the conversation and the checkout. */
		expect(h.log.sends.map((send) => send.id)).toEqual(["sess-old"]);
		expect(h.log.delegations).toHaveLength(1);
		expect(h.log.delegations[0]!.workspace).toEqual({ mode: "attached", cwd: CHECKOUT });
		const board = await h.board();
		expect(board.reviews["3462"]).toMatchObject({ phase: "running", worker: "slot-new", headSha: REVIEWED_HEAD });
		expect(board.conversations["3462"]?.sessionId).toBe("sess-new");
		expect(Object.values(h.ledger().dayCounts)).toEqual([1]);
	});

	test("a second press while it works joins the live lane; with words it sends them to the reviewer as a follow-up prompt, never a relaunch", async () => {
		const h = harness(priorReview({ githubHead: REVIEWED_HEAD }, "returned"));
		await h.saveBoard();
		await h.controller.review(h.tend, h.ctx, { pr: 3462 });
		h.facts.workers[0]!.state = "running";
		const again = await h.controller.review(h.tend, h.ctx, { pr: 3462, instruction: "look hard at the retry loop" });
		expect(again.sessionId).toBe("sess-old");
		expect(h.log.delegations).toEqual([]);
		expect(h.log.sends).toHaveLength(1);
		expect(h.log.prompts).toEqual([{ id: "sess-old", message: expect.stringContaining("look hard at the retry loop"), mode: "followUp" }]);
	});

	test("an archived prior session is gone: the press delegates a fresh reviewer and says nothing to the old one", async () => {
		const h = harness(priorReview({ githubHead: REVIEWED_HEAD }, "archived"));
		await h.saveBoard();
		const launched = await h.controller.review(h.tend, h.ctx, { pr: 3462 });
		expect(launched).toEqual({ sessionId: "sess-new", slot: "slot-new" });
		expect(h.log.delegations).toHaveLength(1);
		expect(h.log.sends).toEqual([]);
		expect(h.log.revives).toEqual([]);
		expect((await h.board()).reviews["3462"]).toMatchObject({ phase: "running", worker: "slot-new" });
	});

	test("a prior conversation in another checkout (a hand) is not the reviewer: fresh delegate", async () => {
		const h = harness({
			githubHead: REVIEWED_HEAD,
			board: (board) => {
				board.conversations["3462"] = { sessionId: "sess-hand", slot: "slot-hand", checkout: "/clones/hand-3462", startedAt: "2026-09-10T19:33:00.000Z" };
			},
			workers: [worker("slot-hand", "sess-hand", "returned")],
		});
		await h.saveBoard();
		const launched = await h.controller.review(h.tend, h.ctx, { pr: 3462 });
		expect(launched.sessionId).toBe("sess-new");
		expect(h.log.sends).toEqual([]);
	});

	test("Brian's words on a fresh Review ride the brief as its focus", async () => {
		const h = harness({ githubHead: REVIEWED_HEAD });
		await h.saveBoard();
		await h.controller.review(h.tend, h.ctx, { pr: 3462, instruction: "the migration is the risky part" });
		expect(h.log.delegations[0]!.goal).toContain("Brian's focus for this pass: the migration is the risky part");
	});
});

describe("the draft pins the head the lane reviewed (B3.a — the #3462 case)", () => {
	/* Live 2026-09-10: launched at 3e080d2 (a stale digest head), the lane
	   checked out and approved the real head 4694c46, and Post refused
	   "head moved from 3e080d2 to 4694c46". */
	test("launch head 3e080d2, reviewed 4694c46, GitHub 4694c46 → Post allowed at 4694c46", async () => {
		const h = harness({ githubHead: LAUNCH_HEAD });
		await h.saveBoard();
		await h.controller.review(h.tend, h.ctx, { pr: 3462 });
		expect((await h.board()).reviews["3462"]).toMatchObject({ headSha: LAUNCH_HEAD });
		h.facts.githubHead = REVIEWED_HEAD;
		const stored = await h.controller.report(h.tend, h.ctx, drafted(REVIEWED_HEAD), { kind: "agent", sessionId: "sess-new" });
		expect(stored).toMatchObject({ verdict: "drafted", headSha: REVIEWED_HEAD });
		const board = await h.board();
		expect(board.drafts["3462"]).toMatchObject({ headSha: REVIEWED_HEAD, slot: "slot-new", sessionId: "sess-new" });
		const posted = await h.controller.post(h.tend, { pr: 3462 });
		expect(posted).toEqual({ kind: "posted", event: "APPROVE" });
		expect(h.log.posted).toEqual([{ pr: 3462, headSha: REVIEWED_HEAD, event: "APPROVE" }]);
	});

	test("Post refuses only when GitHub's head is not the reviewed head — naming both and offering Re-review", async () => {
		const h = harness({ githubHead: LAUNCH_HEAD });
		await h.saveBoard();
		await h.controller.review(h.tend, h.ctx, { pr: 3462 });
		await h.controller.report(h.tend, h.ctx, drafted(LAUNCH_HEAD), { kind: "agent", sessionId: "sess-new" });
		h.facts.githubHead = REVIEWED_HEAD;
		await expect(h.controller.post(h.tend, { pr: 3462 })).rejects.toThrow(
			"the draft reviewed 3e080d2 and GitHub's head is 4694c46. Press Re-review",
		);
		expect(h.log.posted).toEqual([]);
	});

	test("a report that names no head keeps the launch head, as before; a malformed head is refused by name", async () => {
		const h = harness({ githubHead: LAUNCH_HEAD });
		await h.saveBoard();
		await h.controller.review(h.tend, h.ctx, { pr: 3462 });
		await h.controller.report(h.tend, h.ctx, drafted(), { kind: "agent", sessionId: "sess-new" });
		expect((await h.board()).drafts["3462"]).toMatchObject({ headSha: LAUNCH_HEAD });
		await expect(
			h.controller.report(h.tend, h.ctx, drafted("4694c46"), { kind: "agent", sessionId: "sess-new" }),
		).rejects.toThrow("headSha must be the full 40-hex SHA you reviewed");
	});
});

describe("a returned lane may re-report (B3.b)", () => {
	const returnedWithDraft = (board: ReturnType<typeof emptyBoardState>) => {
		/* The run has left the active set (settled on return); the draft and
		   the conversation remember whose it was — as a restart reads them. */
		board.drafts["3462"] = {
			pr: 3462,
			headSha: LAUNCH_HEAD,
			type: "review",
			banner: "banner",
			event: "REQUEST_CHANGES",
			summary: "one blocker",
			findings: [{ severity: "blocker", title: "t", file: "a.ts", lines: "1-2", why_it_matters: "w", suggested_fix: "f" }],
			startedAt: "2026-09-10T19:33:00.000Z",
			draftedAt: "2026-09-10T19:50:00.000Z",
			slot: "slot-old",
			attempt: 1,
			sessionId: "sess-old",
		};
		board.conversations["3462"] = { sessionId: "sess-old", slot: "slot-old", checkout: CHECKOUT, startedAt: "2026-09-10T19:33:00.000Z" };
	};

	test("the drafting session, written back to after the lane returned, replaces its draft — same slot and attempt, the reviewed head, its own findings", async () => {
		const h = harness({ board: returnedWithDraft, githubHead: REVIEWED_HEAD });
		await h.saveBoard();
		const stored = await h.controller.report(h.tend, h.ctx, drafted(REVIEWED_HEAD), { kind: "agent", sessionId: "sess-old" });
		expect(stored).toMatchObject({ verdict: "drafted", slot: "slot-old" });
		const draft = (await h.board()).drafts["3462"]!;
		expect(draft).toMatchObject({ headSha: REVIEWED_HEAD, slot: "slot-old", attempt: 1, startedAt: "2026-09-10T19:33:00.000Z", event: "APPROVE", findings: [] });
		expect((await h.controller.post(h.tend, { pr: 3462 })).event).toBe("APPROVE");
	});

	test("a stranger session still gets 'That lane does not own pull request'", async () => {
		const h = harness({ board: returnedWithDraft, githubHead: REVIEWED_HEAD });
		await h.saveBoard();
		await expect(
			h.controller.report(h.tend, h.ctx, drafted(REVIEWED_HEAD), { kind: "agent", sessionId: "sess-someone-else" }),
		).rejects.toThrow("That lane does not own pull request #3462.");
	});

	test("the draft's session survives a restart on disk", async () => {
		const h = harness({ board: returnedWithDraft });
		await h.saveBoard();
		expect((await h.board()).drafts["3462"]?.sessionId).toBe("sess-old");
	});
});

describe("the composer's words reach the worker (B4)", () => {
	const ownPr = (): DigestPr => ({ ...marketPr(LAUNCH_HEAD), author: "brian" });

	test("Fix with words and no live fold keeps them on the board; the next fold's brief carries them, and a relaunch after", async () => {
		const h = harness();
		h.facts.pr = ownPr();
		await h.saveBoard();
		await h.controller.fix(h.tend, h.ctx, 3462, "rebase first, then squash the fixups");
		expect(h.log.queued).toEqual([{ pr: 3462 }]);
		/* The words are dated and bound to the head he pressed at (Y1.3). */
		expect((await h.board()).instructions["3462"]).toEqual([{ at: "2026-09-10T19:56:00.000Z", text: "rebase first, then squash the fixups", headSha: LAUNCH_HEAD }]);
		/* The fold spawns through the controller's fixing seams: the goal it
		   hands the worker ends with Brian's words, this launch and the next. */
		const spawn = (headSha: string) =>
			h.log.queuedDeps!.spawnWorker({
				beforeResume: () => {},
				pr: 3462,
				title: "t",
				role: "background",
				goal: "Fix fold: ci",
				checkout: "/clones/fix-3462",
				workspace: { mode: "attached", cwd: "/clones/fix-3462" },
				model: "m",
				origin: { kind: "context", contextId: "prs", goal: "PR #3462" },
				fold: { id: "ci-1", kind: "ci", label: "CI" },
				headSha,
			});
		for (let fold = 0; fold < 2; fold += 1) await spawn(LAUNCH_HEAD);
		expect(h.log.delegations).toHaveLength(2);
		for (const delegation of h.log.delegations) {
			expect(delegation.goal).toContain("Fix fold: ci");
			expect(delegation.goal).toContain("Brian's instructions for this pull request, in his words");
			expect(delegation.goal).toContain("- rebase first, then squash the fixups");
		}
		/* A fold cut at a newer head drops them (Y1.3): the brief is bare and
		   the board no longer holds them — his own press re-supplies. */
		await spawn(REVIEWED_HEAD);
		expect(h.log.delegations[2]!.goal).not.toContain("Brian's instructions");
		expect((await h.board()).instructions["3462"]).toBeUndefined();
	});

	test("a record saved before the head binding rides every fold, as it did", async () => {
		const h = harness({
			board: (board) => {
				board.instructions["3462"] = [{ at: "2026-09-10T19:00:00.000Z", text: "keep the migration in one commit" }];
			},
		});
		h.facts.pr = ownPr();
		await h.saveBoard();
		expect((await h.board()).instructions["3462"]).toEqual([{ at: "2026-09-10T19:00:00.000Z", text: "keep the migration in one commit" }]);
		await h.controller.fix(h.tend, h.ctx, 3462);
		await h.log.queuedDeps!.spawnWorker({
			beforeResume: () => {},
			pr: 3462,
			title: "t",
			role: "background",
			goal: "Fix fold: ci",
			checkout: "/clones/fix-3462",
			workspace: { mode: "attached", cwd: "/clones/fix-3462" },
			model: "m",
			origin: { kind: "context", contextId: "prs", goal: "PR #3462" },
			fold: { id: "ci-1", kind: "ci", label: "CI" },
			headSha: REVIEWED_HEAD,
		});
		expect(h.log.delegations[0]!.goal).toContain("- keep the migration in one commit");
	});

	test("Fix with words on a live fold sends them to the running worker as a follow-up prompt and does not relaunch", async () => {
		const h = harness({ workers: [worker("slot-fix", "sess-fix", "running")] });
		h.facts.pr = ownPr();
		await h.saveBoard();
		const live: FixingView = {
			lanes: [{ pr: 3462, title: "t", branch: "b", listed: true, live: true, region: "fixing", state: "running", sessionId: "sess-fix", folds: [] }],
			listed: [3462],
		};
		h.setFixing(live);
		await h.controller.fix(h.tend, h.ctx, 3462);
		expect(h.log.queued).toHaveLength(1);
		await h.controller.fix(h.tend, h.ctx, 3462, "also answer alanpog's thread");
		expect(h.log.queued).toHaveLength(1);
		expect(h.log.prompts).toEqual([{ id: "sess-fix", message: expect.stringContaining("also answer alanpog's thread"), mode: "followUp" }]);
		expect(h.log.sends).toEqual([]);
		expect((await h.board()).instructions["3462"]).toBeUndefined();
	});

	test("talk to a RUNNING worker is a follow-up prompt, not mail; to a resting one it is mail and a wake", async () => {
		const running = harness({
			board: (board) => {
				board.conversations["3462"] = { sessionId: "sess-fix", slot: "slot-fix", checkout: "/clones/fix-3462", startedAt: "2026-09-10T19:33:00.000Z" };
			},
			workers: [worker("slot-fix", "sess-fix", "running")],
		});
		running.facts.pr = ownPr();
		await running.saveBoard();
		await running.controller.talk(running.tend, running.ctx, { pr: 3462, message: "use the retry helper" });
		expect(running.log.prompts).toEqual([{ id: "sess-fix", message: expect.stringContaining("use the retry helper"), mode: "followUp" }]);
		expect(running.log.sends).toEqual([]);
		expect(running.log.revives).toEqual([]);

		const resting = harness({
			board: (board) => {
				board.conversations["3462"] = { sessionId: "sess-fix", slot: "slot-fix", checkout: "/clones/fix-3462", startedAt: "2026-09-10T19:33:00.000Z" };
			},
			workers: [worker("slot-fix", "sess-fix", "returned")],
		});
		resting.facts.pr = ownPr();
		await resting.saveBoard();
		await resting.controller.talk(resting.tend, resting.ctx, { pr: 3462, message: "use the retry helper" });
		expect(resting.log.prompts).toEqual([]);
		expect(resting.log.sends).toEqual([{ id: "sess-fix", body: expect.stringContaining("use the retry helper") }]);
		expect(resting.log.revives).toEqual(["sess-fix"]);
	});
});

describe("a press that cannot start a review lane hands the words to a conversation (Y1.1)", () => {
	test("a draft market PR pressed with words gets a hand carrying them; the same press bare still refuses by name", async () => {
		const h = harness();
		h.facts.pr = { ...marketPr(LAUNCH_HEAD), isDraft: true };
		await h.saveBoard();
		await expect(h.controller.review(h.tend, h.ctx, { pr: 3462 })).rejects.toThrow("A draft pull request cannot be reviewed yet.");
		expect(h.log.delegations).toEqual([]);
		const hand = await h.controller.review(h.tend, h.ctx, { pr: 3462, instruction: "is the schema change backward compatible?" });
		expect(hand).toEqual({ sessionId: "sess-new", slot: "slot-new" });
		expect(h.log.delegations[0]!.goal).toContain("is the schema change backward compatible?");
		expect(h.log.delegations[0]!.workspace).toEqual({ mode: "attached", cwd: "/clones/hand-3462" });
		const board = await h.board();
		expect(board.hands["3462"]).toMatchObject({ sessionId: "sess-new", worker: "slot-new", checkout: "/clones/hand-3462" });
		expect(board.reviews["3462"]).toBeUndefined();
	});

	test("a PR GitHub says needs no review (in the merge queue) pressed with words gets a hand too; bare, the refusal names the reason", async () => {
		const h = harness();
		h.facts.reviewNeed = { needs: false, reason: "in merge queue" };
		await h.saveBoard();
		await expect(h.controller.review(h.tend, h.ctx, { pr: 3462 })).rejects.toThrow("Review not started: in merge queue.");
		const hand = await h.controller.review(h.tend, h.ctx, { pr: 3462, instruction: "check the queue entry is ours" });
		expect(hand.sessionId).toBe("sess-new");
		expect(h.log.delegations).toHaveLength(1);
		expect(h.log.delegations[0]!.goal).toContain("check the queue entry is ours");
		expect((await h.board()).reviews["3462"]).toBeUndefined();
	});
});

describe("a failed session in the PR's checkout is resumed, never cloned beside (B1.d, Y1.2)", () => {
	const fixConversation = (board: ReturnType<typeof emptyBoardState>) => {
		board.conversations["3462"] = { sessionId: "sess-fix", slot: "slot-fix", checkout: "/clones/fix-3462", startedAt: "2026-09-10T19:33:00.000Z" };
	};
	const spawnInput = {
		beforeResume: () => {},
		pr: 3462,
		title: "t",
		role: "background" as const,
		goal: "Fix fold: ci",
		checkout: "/clones/fix-3462",
		workspace: { mode: "attached" as const, cwd: "/clones/fix-3462" },
		model: "m",
		origin: { kind: "context" as const, contextId: "prs" as const, goal: "PR #3462" },
		fold: { id: "ci-1", kind: "ci" as const, label: "CI" },
		headSha: LAUNCH_HEAD,
	};

	test("the relaunch's workspace is the failed session's checkout and the session is woken there — no replacement clone", async () => {
		const h = harness({ board: fixConversation, workers: [worker("slot-fix", "sess-fix", "failed")] });
		h.facts.pr = { ...marketPr(LAUNCH_HEAD), author: "brian" };
		await h.saveBoard();
		/* Brian's own words reach that session too — mailed and woken in its
		   checkout, no fresh hand (talk re-reads the roster; a Watch press
		   does not, so this is also where the harness learns the session). */
		await h.controller.talk(h.tend, h.ctx, { pr: 3462, message: "what did you leave in the worktree?" });
		expect(h.log.delegations).toEqual([]);
		expect(h.log.sends.splice(0).map((send) => send.id)).toEqual(["sess-fix"]);
		expect(h.log.revives.splice(0)).toEqual(["sess-fix"]);
		await h.controller.fix(h.tend, h.ctx, 3462);
		const deps = h.log.queuedDeps!;
		/* The fixing pass reads the worker as returned, keeps the checkout… */
		expect(await deps.workerState("sess-fix")).toBe("returned");
		expect(deps.canReuseCheckout!(3462, "/clones/fix-3462")).toBe(true);
		/* …and a preparation for the relaunch answers that checkout without
		   cloning (the clone seam has no fake: crossing it would throw). */
		expect(await deps.prepareWorkspace({ pr: 3462, slot: "fix-3462", repository: "monorepo", branch: "b", spareBranch: "main", isCrossRepository: false })).toEqual({ checkout: "/clones/fix-3462" });
		const resumed = await deps.spawnWorker(spawnInput);
		expect(resumed).toEqual({ sessionId: "sess-fix", slot: "slot-fix" });
		expect(h.log.delegations).toEqual([]);
		expect(h.log.sends.map((send) => send.id)).toEqual(["sess-fix"]);
		expect(h.log.revives).toEqual(["sess-fix"]);
	});

	test("an archived session is gone: the relaunch clones a replacement beside the old checkout", async () => {
		const h = harness({ board: fixConversation, workers: [worker("slot-fix", "sess-fix", "archived")] });
		h.facts.pr = { ...marketPr(LAUNCH_HEAD), author: "brian" };
		await h.saveBoard();
		await h.controller.talk(h.tend, h.ctx, { pr: 3462, message: "what did you leave in the worktree?" });
		/* Talk found no session to reach and spawned a hand in a hand clone. */
		expect(h.log.delegations).toHaveLength(1);
		expect(h.log.delegations[0]!.workspace).toEqual({ mode: "attached", cwd: "/clones/hand-3462" });
		await h.controller.fix(h.tend, h.ctx, 3462);
		const deps = h.log.queuedDeps!;
		expect(await deps.workerState("sess-fix")).toBe("missing");
		expect(deps.canReuseCheckout!(3462, "/clones/fix-3462")).toBe(false);
		await expect(deps.prepareWorkspace({ pr: 3462, slot: "fix-3462", repository: "monorepo", branch: "b", spareBranch: "main", isCrossRepository: false })).rejects.toThrow('crossed seam "prepareFixWorkspace"');
	});
});
