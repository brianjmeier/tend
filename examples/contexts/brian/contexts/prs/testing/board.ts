/**
 * A world into what Brian sees, through the code behind the page. This is
 * the one file the tests lean on that knows the implementation: the rows'
 * shape, how the board is drawn, where memory lives. Swap the code, rewrite
 * this file, keep the tests.
 */

import type { ReviewDraft, ReviewFinding } from "../controller";
import type { FixLane, FixingView } from "../internal/fix-runtime";
import type { PrDetail } from "../internal/pr-detail";
import type { PrWorkRuleMatch } from "../internal/pr-work-rule-model";
import type { DigestPr } from "../internal/review-digest";
import type { LedgerEntry } from "../internal/review-ledger";
import { screenOf } from "../team.view";
import { computeBoard, type BoardRowFacts, type LandingFacts, type PrsBoard, type PrsRegion, type ReviewLaneView } from "../view-model";
import { DEV, headOf, loginOf, ME, NOW, type FixState, type InboxSeen, type Plate, type Seen, type World, type WorldPull } from "./world";

const READ_AT = "2026-09-11T11:59:00Z";
const OLDER_HEAD = "f".repeat(40);

/* The detail tier reads Brian's own rows off the market row itself. */
const detailTierOf = (pull: WorldPull, dev: string): Partial<DigestPr> => ({
	ciStatus: pull.ci === "failing" ? "failing" : pull.ci === "running" ? "pending" : "green",
	ciFailures: pull.ci === "failing" ? (pull.failingChecks ?? ["lint"]) : [],
	hasConflict: pull.hasConflicts ?? false,
	totalApprovalsAtHead: pull.approvals ?? 0,
	changesRequestedAtHead: (pull.changesRequestedBy ?? []).map((login) => loginOf(login, dev)),
	autoMerge: pull.isAutoMergeOn ?? false,
	mergeQueue: pull.isQueued ? { position: pull.queuePosition ?? null, enqueuedAt: null } : null,
	mergeable: pull.hasConflicts ? "CONFLICTING" : "MERGEABLE",
	headRefName: pull.branch ?? `brian/the-${pull.number}`,
	baseRefName: pull.base ?? "main",
	isCrossRepository: false,
});

export const digestOf = (pull: WorldPull, dev: string, repository: string): DigestPr => ({
	pr: pull.number,
	title: pull.title ?? `PR ${pull.number}`,
	url: `https://github.com/${repository}/pull/${pull.number}`,
	author: loginOf(pull.author ?? "alanpog", dev),
	isDraft: pull.isDraft ?? false,
	isAdr: pull.isAdr ?? false,
	headSha: pull.head ?? headOf(pull.number),
	bucket: "first",
	waitingHours: pull.waitingHours ?? 1,
	reviewable: pull.isReviewable ?? false,
	needsVolunteer: pull.needsVolunteer ?? false,
	waitingOnSpecific: (pull.waitingOn ?? []).length > 0,
	named: pull.waitingOn ?? [],
	requestedReviewers: (pull.requestedReviewers ?? []).map((login) => loginOf(login, dev)),
	staleApprovers: pull.myApprovalIsStale ? [dev] : [],
	humansAtHead: [],
	engagedAtHead: [],
	mergeState: null,
	...(pull.branch === undefined ? {} : { headRefName: pull.branch, baseRefName: pull.base ?? "main", isCrossRepository: false }),
	...(pull.reviewBot === undefined ? {} : { workRules: [BOT_RULES[pull.reviewBot]] }),
	...(loginOf(pull.author ?? "alanpog", dev) === dev && pull.ci !== "unknown" ? detailTierOf(pull, dev) : {}),
});

const BOT_RULES: Record<"pending" | "changesRequested", PrWorkRuleMatch> = {
	pending: { id: "coderabbit-pending", label: "CR pending", disposition: "waiting" },
	changesRequested: { id: "coderabbit-changes", label: "CR requested changes", disposition: "worker" },
};

const checksOf = (pull: WorldPull): PrDetail["checks"] => {
	const failing = pull.failingChecks ?? ["lint"];
	if (pull.ci === "failing") return { state: "failing", failing };
	if (pull.ci === "running") return { state: "running", failing: [] };
	return { state: "passing", failing: [] };
};

export const detailOf = (pull: WorldPull, digest: DigestPr, dev: string): PrDetail => ({
	checks: checksOf(pull),
	hasConflict: pull.hasConflicts ?? false,
	approvalsAtHead: pull.approvals ?? 0,
	changesRequestedAtHead: (pull.changesRequestedBy ?? []).map((login) => loginOf(login, dev)),
	mergeQueueEntry: null,
	headRefName: pull.branch ?? `brian/the-${pull.number}`,
	baseRefName: pull.base ?? "main",
	isCrossRepository: false,
	headSha: digest.headSha,
});

const mergeStateStatusOf = (pull: WorldPull): string => {
	if (pull.hasConflicts) return "DIRTY";
	if (pull.isBehind) return "BEHIND";
	if (pull.isApprovalShort) return "BLOCKED";
	return "CLEAN";
};

export const landingOf = (pull: WorldPull, digest: DigestPr): LandingFacts => ({
	state: pull.isMerged ? "MERGED" : "OPEN",
	isDraft: pull.isDraft ?? false,
	mergeable: pull.hasConflicts ? "CONFLICTING" : "MERGEABLE",
	mergeStateStatus: mergeStateStatusOf(pull),
	autoMerge: pull.isAutoMergeOn ?? false,
	queue: pull.isQueued ? { position: pull.queuePosition ?? null, enqueuedAt: null } : null,
	headSha: digest.headSha,
	checks: null,
	readAt: "2026-09-11T11:58:00Z",
	...(pull.wasDequeued ? { sawQueuedAt: "2026-09-11T11:30:00Z" } : {}),
});

const ledgerOf = (pull: WorldPull): LedgerEntry | null =>
	pull.myReviewAt === undefined
		? null
		: { lastReviewedSha: pull.myReviewAt, headSha: pull.myReviewAt, attempt: 1, status: "done", type: "review", slot: null, startedAt: "2026-09-10T12:00:00Z" };

const factsOf = (pull: WorldPull, dev: string, repository: string): BoardRowFacts => {
	const digest = digestOf(pull, dev, repository);
	const isMine = digest.author === dev;
	const isRead = isMine && pull.ci !== "unknown";
	return {
		pr: digest,
		detail: isRead ? detailOf(pull, digest, dev) : null,
		landing: isRead ? landingOf(pull, digest) : null,
		ledger: ledgerOf(pull),
		observedAt: READ_AT,
		digestAt: READ_AT,
		ticket: null,
	};
};

const LANE_OF: Record<FixState, { region: FixLane["region"]; state: FixLane["state"] }> = {
	running: { region: "fixing", state: "running" },
	queued: { region: "yours", state: "queued" },
	failed: { region: "your-call", state: "failed" },
	question: { region: "your-call", state: "needs-brian" },
	stopped: { region: "your-call", state: "stopped" },
	unanswered: { region: "your-call", state: "stop-unanswered" },
};

const laneOf = (pull: WorldPull, digest: DigestPr): FixLane | null => {
	const fix = pull.remembered?.fix;
	if (fix === undefined) return null;
	return {
		pr: pull.number,
		title: digest.title,
		branch: pull.branch ?? `fix/${pull.number}`,
		listed: true,
		live: fix.state === "running",
		...LANE_OF[fix.state],
		folds: [],
		...(fix.sessionId === undefined ? {} : { sessionId: fix.sessionId }),
		...(fix.question === undefined ? {} : { reason: fix.question }),
		...(fix.reason === undefined ? {} : { reason: fix.reason }),
	};
};

const fixingOf = (pulls: WorldPull[], digests: Map<number, DigestPr>): FixingView => {
	const lanes = pulls.flatMap((pull) => laneOf(pull, digests.get(pull.number)!) ?? []);
	return {
		lanes,
		listed: pulls.filter((pull) => pull.remembered?.isWatched || pull.remembered?.fix !== undefined).map((pull) => pull.number),
		capacity: { active: lanes.filter((lane) => lane.live).length, limit: 30 },
	};
};

const finding = (index: number): ReviewFinding => ({ severity: "concern", title: `finding ${index + 1}`, file: "", lines: "", why_it_matters: "", suggested_fix: "" });

const draftOf = (pull: WorldPull, digest: DigestPr): ReviewDraft | null => {
	const draft = pull.remembered?.draft;
	if (draft === undefined) return null;
	return {
		pr: pull.number,
		headSha: digest.headSha,
		type: "review",
		banner: "",
		event: draft.event,
		summary: "",
		findings: Array.from({ length: draft.findings ?? 0 }, (_, index) => finding(index)),
		startedAt: "2026-09-11T11:00:00Z",
		draftedAt: "2026-09-11T11:30:00Z",
		slot: "slot-review",
		attempt: 1,
		...(pull.remembered?.review?.sessionId === undefined ? {} : { sessionId: pull.remembered.review.sessionId }),
	};
};

const reviewLaneOf = (pull: WorldPull, digest: DigestPr): ReviewLaneView | null => {
	const review = pull.remembered?.review;
	if (review === undefined || pull.remembered?.draft !== undefined) return null;
	return {
		phase: "running",
		mode: "agent-choice",
		type: "review",
		headSha: digest.headSha,
		attempt: 1,
		startedAt: "2026-09-11T11:00:00Z",
		pr: pull.number,
		worker: "slot-review",
		sessionId: review.sessionId ?? null,
		state: "running",
		children: [],
	};
};

const byPr = <T>(pulls: WorldPull[], of: (pull: WorldPull) => T | null): Record<string, T> =>
	Object.fromEntries(pulls.flatMap((pull) => {
		const value = of(pull);
		return value === null ? [] : [[String(pull.number), value]];
	}));

export const regionOf = (world: World): PrsRegion => {
	const dev = world.me ?? DEV;
	const repository = world.repository ?? "acme/repo";
	const rows = world.prs.map((pull) => factsOf(pull, dev, repository));
	const digests = new Map(rows.map((row) => [row.pr.pr, row.pr]));
	const digest = (pull: WorldPull) => digests.get(pull.number)!;
	return {
		drawnAt: world.now ?? NOW,
		switches: { reviewing: world.switches?.reviewing ?? false, fixing: world.switches?.fixing ?? false },
		reviewPublication: "agent-choice",
		dev: { ghLogin: dev },
		repository,
		feed: { generatedAt: READ_AT, fromCache: false, stale: false, ageMinutes: 1 },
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
		lanes: world.prs.flatMap((pull) => reviewLaneOf(pull, digest(pull)) ?? []),
		fixing: fixingOf(world.prs, digests),
		drafts: byPr(world.prs, (pull) => draftOf(pull, digest(pull))),
		reports: {},
		answers: {},
		hands: byPr(world.prs, (pull) => (pull.remembered?.hand === undefined ? null : { sessionId: pull.remembered.hand })),
		muted: byPr(world.prs, (pull) => {
			const muted = pull.remembered?.muted;
			if (muted === undefined) return null;
			return muted === "atHead" ? digest(pull).headSha : OLDER_HEAD;
		}),
	};
};

export const boardOf = (world: World): PrsBoard => computeBoard(regionOf(world), Date.parse(world.now ?? NOW));

type AnyRow = PrsBoard[Exclude<keyof PrsBoard, "switchFacts" | "readAge" | "readStale" | "status" | "errors" | "switches" | "reviewPublication" | "repository" | "inbox">][number];

const GATES = ["ci", "review", "rebase", "land"] as const;

const gatesOf = (row: AnyRow): Seen["gates"] => {
	const tones = Object.fromEntries(row.steps.map((step) => [step.id, step.tone]));
	if (!GATES.every((gate) => gate in tones)) return null;
	return { ci: tones.ci!, review: tones.review!, rebase: tones.rebase!, land: tones.land! };
};

const seenOf = (row: AnyRow): Seen => ({
	number: row.pr,
	plate: row.plate,
	later: "laterGroup" in row ? row.laterGroup : null,
	headline: row.glance.word,
	press: row.glance.verbVisible && row.glance.verb !== null ? row.glance.verb.label : null,
	presses: row.ctas.map((cta) => cta.label),
	next: "next" in row ? row.next : null,
	then: "nextThen" in row ? row.nextThen : [],
	landing: "landing" in row ? row.landing.kind : null,
	gates: gatesOf(row),
	landsAfter: row.stack?.parentPr ?? null,
	alsoAsked: "alsoAsked" in row ? row.alsoAsked : [],
	isMuted: "muted" in row ? row.muted : false,
});

const PLATES: Plate[] = ["needsYou", "working", "yours", "volunteers", "later"];

type Node = { row: AnyRow; children: Node[] };
const flatten = (nodes: Node[]): AnyRow[] => nodes.flatMap((node) => [node.row, ...flatten(node.children)]);

/** Every row on the page, in the order the page draws them. */
export const seenOnBoard = (board: PrsBoard): Seen[] => {
	const screen = screenOf(board, "");
	return PLATES.flatMap((plate) => flatten(screen[plate] as Node[]).map(seenOf));
};

export const seen = (world: World): Seen[] => seenOnBoard(boardOf(world));

/** The one row of a PR. */
export const seenPr = (world: World, number: number): Seen => {
	const row = seen(world).find((candidate) => candidate.number === number);
	if (row === undefined) throw new Error(`#${number} is not on the page.`);
	return row;
};

/** Which PRs each plate shows, in order — a stack's children after their root. */
export const page = (world: World): Record<Plate, number[]> => {
	const screen = screenOf(boardOf(world), "");
	return Object.fromEntries(PLATES.map((plate) => [plate, flatten(screen[plate] as Node[]).map((row) => row.pr)])) as Record<Plate, number[]>;
};

/** What the page tells the Inbox. */
export const inboxOf = (world: World): InboxSeen[] =>
	boardOf(world).inbox.map((row) => ({ id: row.id, what: row.what, at: row.at, unresolved: row.unresolved, target: row.target }));

export { ME };
