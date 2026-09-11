/**
 * What is left here after the switch to world-phrased tests (presses.test.ts,
 * ticks.test.ts): a board record from before instructions were bound to a
 * head still rides every fold. The controller runs against fake seams: no
 * GitHub, no roster, no clones.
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

describe("the composer's words reach the worker (B4)", () => {
	const ownPr = (): DigestPr => ({ ...marketPr(LAUNCH_HEAD), author: "brian" });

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

});

