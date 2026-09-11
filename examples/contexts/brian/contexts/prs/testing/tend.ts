/**
 * A world into a running Pull requests context, through the code behind it:
 * Brian presses, workers report, time passes — and the harness answers what
 * happened out in the world and what Brian sees now. Like `board.ts`, this
 * is the one file that knows the implementation: the controller, its seams,
 * its files on disk.
 */

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { WorkerSummary, WorkersProjection } from "../../../lib/worker-delegation";
import {
	createPrsController,
	emptyBoardState,
	loadBoardState,
	prsConfig,
	saveBoardState,
	type PrsContext,
	type PrsSeams,
	type PrsTend,
	type ReviewDraft,
} from "../controller";
import { observeFixing, queueFixing, queueStopFixing, recordFixReport, startFixing, stopFixing } from "../fixing";
import type { FixReport } from "../internal/fix-runtime";
import { createPollCadence } from "../internal/poll-cadence";
import type { PullRequestDiagnosis } from "../internal/pull-request-diagnosis";
import type { DigestPr } from "../internal/review-digest";
import { emptyLedger, saveLedger } from "../internal/review-ledger";
import { computeBoard } from "../view-model";
import { detailOf, digestOf, landingOf, seenOnBoard } from "./board";
import { DEV, NOW, type Happened, type Memory, type Pull, type Seen, type Session, type World, type WorkerState, type WorldPull } from "./world";

const OLDER_HEAD = "f".repeat(40);
const STARTED_AT = "2026-09-10T19:33:00.000Z";

const ROSTER_STATE: Record<WorkerState, WorkerSummary["state"]> = {
	running: "running",
	resting: "returned",
	failed: "failed",
	archived: "archived",
};

const NAMESPACE_OF_ROLE = { fix: "prs-fixing", review: "prs-review" } as const;

/** Where a session's checkout stands when the world does not say: the pool's own directory. */
const checkoutOf = (pr: number, session: Session): string => {
	if (session.checkout !== undefined) return session.checkout;
	if (session.role === undefined || session.role === "hand") return `/clones/hand-${pr}`;
	return `/state/${NAMESPACE_OF_ROLE[session.role]}/workspaces/slot-${session.id}/checkout`;
};

const summaryOf = (pr: number, session: Session): WorkerSummary => ({
	slot: `slot-${session.id}`,
	sessionId: session.id,
	role: "background",
	origin: { kind: "context", contextId: "prs", goal: `PR #${pr}` },
	supervisor: null,
	root: `slot-${session.id}`,
	depth: 0,
	goal: `PR #${pr}`,
	state: ROSTER_STATE[session.state],
	workspace: { mode: "shared", cwd: checkoutOf(pr, session) },
});

const projectionOf = (workers: WorkerSummary[]): WorkersProjection => ({
	summary: { live: 0, resting: 0, returned: 0, pending: 0, failed: 0, departed: 0, archived: 0, migratedConversations: 0 },
	groups: [],
	workers,
	ungrouped: [],
	cleanupFailures: [],
});

const diagnosisOf = (pull: WorldPull, digest: DigestPr, dev: string): PullRequestDiagnosis => ({
	pullRequest: {
		number: pull.number,
		title: digest.title,
		url: digest.url,
		state: pull.isMerged ? "MERGED" : "OPEN",
		headRefName: digest.headRefName ?? `brian/the-${pull.number}`,
		baseRefName: digest.baseRefName ?? "main",
		isCrossRepository: false,
		isDraft: pull.isDraft ?? false,
		checks: pull.ci === "failing" ? { state: "failing", failing: pull.failingChecks ?? ["lint"] } : pull.ci === "running" ? { state: "running", failing: [] } : { state: "passing", failing: [] },
	},
	headRefOid: digest.headSha,
	mergeable: pull.hasConflicts ? "CONFLICTING" : "MERGEABLE",
	changesRequestedBy: (pull.changesRequestedBy ?? []).map((login) => (login === "me" ? dev : login)),
	workRules: digest.workRules ?? [],
	unresolvedThreads: [],
	pendingReviewers: [],
});

const draftRecordOf = (pull: WorldPull, digest: DigestPr): ReviewDraft | null => {
	const draft = pull.remembered?.draft;
	if (draft === undefined) return null;
	const session = pull.remembered?.session;
	return {
		pr: pull.number,
		headSha: draft.head ?? digest.headSha,
		type: "review",
		banner: "banner",
		event: draft.event,
		summary: "one finding",
		findings: Array.from({ length: draft.findings ?? 0 }, (_, index) => ({ severity: "blocker" as const, title: `finding ${index + 1}`, file: "a.ts", lines: "1-2", why_it_matters: "w", suggested_fix: "f" })),
		startedAt: STARTED_AT,
		draftedAt: "2026-09-10T19:50:00.000Z",
		slot: session === undefined ? "slot-old" : `slot-${session.id}`,
		attempt: 1,
		...(session === undefined ? {} : { sessionId: session.id }),
	};
};

export type ReviewReport = { pr: number; event?: "APPROVE" | "REQUEST_CHANGES" | "COMMENT"; head?: string };
export type FixReportInput = { pr: number; verdict?: FixReport["verdict"]; summary?: string; questions?: string[]; head?: string; pushed?: string };

/** A Pull requests context standing on a world, with fake seams: no GitHub,
 *  no roster, no clones. Every seam the tests do not expect to be crossed
 *  throws by name. */
export const tendOf = async (world: World) => {
	const dev = world.me ?? DEV;
	const repository = world.repository ?? "acme/repo";
	const root = mkdtempSync(join(tmpdir(), "prs-world-"));
	const paths = { root, ledger: join(root, "review-ledger.json"), board: join(root, "board.json"), fixList: join(root, "fix-list.json") };
	let nowMs = Date.parse(world.now ?? NOW);
	const nowIso = () => new Date(nowMs).toISOString();
	const pulls = new Map(world.prs.map((pull) => [pull.number, { ...pull }]));
	const digest = (pull: WorldPull) => digestOf(pull, dev, repository);
	const pull = (number: number): WorldPull => {
		const found = pulls.get(number);
		if (found === undefined) throw new Error(`Pull request #${number} is not on GitHub.`);
		return found;
	};
	const roster = new Map<string, WorkerSummary>();
	for (const candidate of world.prs) {
		const session = candidate.remembered?.session;
		if (session !== undefined) roster.set(session.id, summaryOf(candidate.number, session));
	}
	const happened: Happened[] = [];
	let spawns = 0;
	let isWakeRefused = false;

	const state = emptyBoardState();
	state.switches = { reviewing: world.switches?.reviewing ?? false, fixing: world.switches?.fixing ?? false };
	const ledger = emptyLedger();
	for (const candidate of world.prs) {
		const key = String(candidate.number);
		const remembered = candidate.remembered ?? {};
		const session = remembered.session;
		if (remembered.muted !== undefined) state.muted[key] = remembered.muted === "atHead" ? digest(candidate).headSha : OLDER_HEAD;
		if (session !== undefined) {
			const checkout = checkoutOf(candidate.number, session);
			state.conversations[key] = { sessionId: session.id, slot: `slot-${session.id}`, checkout, startedAt: STARTED_AT };
			if (session.role === "review") state.clones[key] = { workspace: `review-${candidate.number}`, checkout };
		}
		const draft = draftRecordOf(candidate, digest(candidate));
		if (draft !== null) state.drafts[key] = draft;
		if (remembered.hand !== undefined) state.hands[key] = { sessionId: remembered.hand, slot: `slot-${remembered.hand}`, worker: `slot-${remembered.hand}`, checkout: `/clones/hand-${candidate.number}`, startedAt: STARTED_AT };
		if (remembered.instruction !== undefined) state.instructions[key] = [{ at: STARTED_AT, text: remembered.instruction }];
		if (candidate.wasDequeued) state.sawQueued[key] = "2026-09-11T11:30:00Z";
		if (candidate.myReviewAt !== undefined) {
			ledger.reviews[key] = { lastReviewedSha: candidate.myReviewAt, headSha: candidate.myReviewAt, attempt: 1, status: "done", type: "review", slot: session === undefined ? "slot-old" : `slot-${session.id}`, startedAt: STARTED_AT, lastVerdict: "APPROVED", closedAt: "2026-09-10T19:54:00.000Z" };
		}
	}
	await saveBoardState(paths.board, state);
	saveLedger(paths.ledger, ledger);

	const implemented: Partial<PrsSeams> = {
		now: () => new Date(nowMs),
		cadence: createPollCadence({ now: () => nowMs }),
		readDigest: async () => ({ ok: true as const, digest: { generatedAt: nowIso(), counts: {}, prs: [...pulls.values()].filter((candidate) => !candidate.isMerged).map(digest) }, fromCache: false, fetchedAt: nowIso() }),
		readDirectRow: async (_tend, number) => digest(pull(number)),
		readDetail: async (_tend, row) => detailOf(pull(row.pr), row, dev),
		readLanding: async (_tend, number) => landingOf(pull(number), digest(pull(number))),
		readSize: async () => ({ files: 1, additions: 2, deletions: 3, commits: 4 }),
		readProjects: async () => ({}),
		readPullRequestState: async (_tend, number) => (pull(number).isMerged ? "MERGED" : "OPEN"),
		readHead: async (_tend, number) => digest(pull(number)).headSha,
		readDiagnosis: async (_tend, number) => diagnosisOf(pull(number), digest(pull(number)), dev),
		readReviewNeed: async (_tend, number) => (pull(number).isQueued ? { needs: false, reason: "in merge queue" } : { needs: true, reason: "" }),
		readCompare: async () => ({
			commits: [{ sha: "161f44c0000000000000000000000000000000000", message: "fix: pin the actions:read scope\n\nlonger body" }],
			files: ["packages/agent/src/detect.ts", "docs/runbook.md"],
		}),
		readFreshReReview: async () => null,
		listReviews: async () => [],
		findPostedReview: async () => null,
		parkCron: async () => true,
		reconcile: async () => projectionOf([...roster.values()]),
		listWorkspaces: async (_tend, pool) =>
			world.prs.flatMap((candidate) => {
				const session = candidate.remembered?.session;
				return session?.role === pool ? [{ slot: `slot-${session.id}`, checkout: checkoutOf(candidate.number, session) }] : [];
			}),
		observeFixing,
		queueFixing,
		queueStopFixing,
		startFixing,
		stopFixing,
		recordFixReport,
		prepareReviewWorkspace: async (_tend, row) => ({ slot: `review-${row.pr}`, checkout: `/clones/review-${row.pr}` }),
		removeReviewWorkspace: async () => {},
		prepareHandWorkspace: async (_tend, row) => ({ slot: `hand-${row.pr}`, checkout: `/clones/hand-${row.pr}` }),
		prepareFixWorkspace: async (_tend, request) => {
			happened.push({ kind: "cloned", pr: request.pr });
			return { checkout: `/clones/fix/${request.slot}/checkout` };
		},
		removeFixWorkspace: async () => {},
		delegate: async (_tend, _ctx, request) => {
			spawns += 1;
			const session = `sess-${spawns}`;
			const pr = Number(/#(\d+)/.exec(request.origin.kind === "context" ? request.origin.goal : request.goal)?.[1] ?? 0);
			const checkout = request.workspace?.mode === "attached" ? request.workspace.cwd : "";
			roster.set(session, { ...summaryOf(pr, { id: session, checkout, state: "running" }), goal: request.goal });
			happened.push({ kind: "started", pr, session, checkout, goal: request.goal });
			return { sessionId: session, slot: `slot-${session}` };
		},
		send: async (_tend, session, body) => {
			happened.push({ kind: "spoken", session, words: body });
		},
		prompt: async (_tend, session, message) => {
			happened.push({ kind: "spoken", session, words: message });
		},
		revive: async (_tend, session) => {
			if (isWakeRefused) throw new Error("pi did not answer \"revive\" within 30 seconds");
			happened.push({ kind: "woken", session });
			const worker = roster.get(session);
			if (worker !== undefined) worker.state = "running";
		},
		kill: async (_tend, session) => {
			happened.push({ kind: "stopped", session });
		},
		dismiss: async (_tend, _ctx, input) => {
			if (input.sessionId !== undefined) happened.push({ kind: "stopped", session: input.sessionId });
			return {};
		},
		postReview: async (_tend, review) => {
			happened.push({ kind: "posted", pr: review.pr, head: review.headSha, event: review.event });
		},
		armMerge: async (_tend, pr) => {
			happened.push({ kind: "autoMerge", pr, on: true });
		},
		disarmMerge: async (_tend, pr) => {
			happened.push({ kind: "autoMerge", pr, on: false });
		},
		workerActivityAt: async (_slot, since) => Date.parse(since),
		verifyFixReport: async (_tend, input) => ({ headSha: input.reportedHeadSha }),
		performFixAction: async () => {},
	};
	const seams = new Proxy(implemented as PrsSeams, {
		get: (target, name) => {
			if (name in target) return target[name as keyof PrsSeams];
			if (name === "extractQuestions") return undefined;
			throw new Error(`The test crossed seam "${String(name)}" without a fake for it.`);
		},
	});
	const controller = createPrsController({ config: prsConfig({ dev: { ghLogin: dev } }), paths, seams });
	const tend = {
		draw: async () => {},
		sessions: {
			archive: async (session: string) => {
				happened.push({ kind: "stopped", session });
			},
			delete: async () => {},
		},
	} as unknown as PrsTend;
	const ctx: PrsContext = { sessions: [] };

	const board = async () => {
		const loaded = await loadBoardState(paths.board);
		if (!loaded.ok) throw new Error(loaded.error);
		return loaded.state;
	};

	return {
		happened,
		/** Time passes and the context looks around: one due poll. */
		tick: async () => {
			nowMs += 4 * 60_000;
			await controller.observe(tend, ctx);
		},
		/** Time passes with nobody looking. */
		wait: (minutes: number) => {
			nowMs += minutes * 60_000;
		},
		/** GitHub changed. */
		github: (number: number, over: Partial<Pull>) => {
			pulls.set(number, { ...pull(number), ...over });
		},
		/** A worker changed state on the roster. */
		worker: (session: string, state: WorkerState) => {
			const worker = roster.get(session);
			if (worker === undefined) throw new Error(`No worker ${session} on the roster.`);
			worker.state = ROSTER_STATE[state];
		},
		refuseWake: () => {
			isWakeRefused = true;
		},
		press: {
			review: (pr: number, words?: string) => controller.review(tend, ctx, { pr, ...(words === undefined ? {} : { instruction: words }) }),
			fix: (pr: number, words?: string) => controller.fix(tend, ctx, pr, words),
			stop: (pr: number) => controller.stop(tend, ctx, pr),
			post: (pr: number) => controller.post(tend, { pr }),
			discard: (pr: number) => controller.discard(tend, pr),
			talk: (pr: number, words: string) => controller.talk(tend, ctx, { pr, message: words }),
			answer: (pr: number, words: string) => controller.answer(tend, ctx, { pr, answer: words }),
			skip: (pr: number) => controller.skip(tend, ctx, pr),
			mute: (pr: number) => controller.mute(tend, { pr }),
			unmute: (pr: number) => controller.unmute(tend, { pr }),
			autoMerge: (pr: number, on: boolean) => (on ? controller.merge(tend, pr) : controller.disarm(tend, pr)),
			switch: (name: "fixing" | "reviewing", on: boolean) => controller.setSwitch(tend, ctx, { name, on }),
			open: (pr: number) => controller.refresh(tend, ctx, pr),
		},
		reports: {
			question: (session: string, report: { pr: number; question: string }) =>
				controller.report(tend, ctx, { pr: report.pr, verdict: "blocked", summary: report.question, event: "COMMENT", findings: [], publication: "hold" }, { kind: "agent", sessionId: session }),
			review: (session: string, report: ReviewReport) =>
				controller.report(tend, ctx, { pr: report.pr, verdict: "drafted", summary: "APPROVE at the real head.", event: report.event ?? "APPROVE", findings: [], publication: "hold", ...(report.head === undefined ? {} : { headSha: report.head }) }, { kind: "agent", sessionId: session }),
			fix: (session: string, report: FixReportInput) => {
				const value: FixReport = {
					pr: report.pr,
					verdict: report.verdict ?? "already-fixed",
					summary: report.summary ?? "done",
					...(report.questions === undefined ? {} : { questions: report.questions }),
					observedAt: nowIso(),
					headSha: report.head ?? digest(pull(report.pr)).headSha,
					...(report.pushed === undefined ? {} : { pushedSha: report.pushed }),
					ciStatus: "passing",
					threadsAnswered: [],
					followUps: [],
				};
				return controller.report(tend, ctx, value, { kind: "agent", sessionId: session });
			},
		},
		/** What Brian sees now. */
		seen: (): Seen[] => {
			const region = controller.currentRegion();
			if (region === null) throw new Error("Nothing drawn yet.");
			return seenOnBoard(computeBoard(region, nowMs));
		},
		/** What Tend remembers about a PR. */
		remembered: async (pr: number): Promise<Memory> => {
			const key = String(pr);
			const stored = await board();
			const conversation = stored.conversations[key];
			const draft = stored.drafts[key];
			return {
				session: conversation?.sessionId ?? null,
				checkout: conversation?.checkout ?? null,
				draft: draft === undefined ? null : { head: draft.headSha, event: draft.event },
				instructions: (stored.instructions[key] ?? []).map((record) => record.text),
				isWatched: Object.values(stored.workspaces).some((workspace) => workspace.pr === pr),
				isMuted: key in stored.muted,
			};
		},
		dispose: () => rmSync(root, { recursive: true, force: true }),
	};
};

export type Tend = Awaited<ReturnType<typeof tendOf>>;
