import { createReportQuestions, extractReportQuestions, type QuestionSource } from "./internal/report-questions";
import { randomUUID } from "node:crypto";
import { unlink, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

import { boundedProse, loadDurableFile, saveDurableFile } from "./lib/durable-file";
import { isRecord, isString } from "./lib/decode";
import { closedPrReason } from "./internal/closed-pr";
import { workBranchOf } from "./internal/work-branch";
import { messageOf } from "./lib/errors";
import { runChecked } from "./lib/managed-command";
import { boundedDisplayName, identityFromDisplayName } from "./lib/display-name";
import { createMarketFeed, type MarketFeed } from "./internal/market-feed";
import {
	CHECK_CONTEXT_NODES,
	checksFrom,
	pullRequestByNumber,
	repository as defaultRepository,
	rollupSummary,
	type CheckSummary,
	type PullRequest,
} from "./lib/github";
import { budgetedRunner, restingNote, sharedRateLimitGate } from "./lib/github-budget";
import { cautiousGitHubRunner } from "./lib/github-service";
import { extractBranchTicket, extractTicket, projectsByTicket } from "./lib/linear";
import {
	createManagedCommandRunner,
	type ManagedCommandHost,
	type ManagedCommandRunner,
} from "./lib/managed-command";
import {
	createManagedWorkspaces,
	deterministicSlot,
	managedDefaultBranch,
	REPOSITORIES,
	type ManagedRepository,
	type ManagedWorkspaces,
} from "./lib/managed-workspaces";
import { createPollCadence, type PollCadence } from "./internal/poll-cadence";
import {
	MISSING_WORKER_GRACE_MS,
	missingWorkerVerdict,
} from "./internal/missing-worker";
import { createPrDetailReader, createPrSizeCache, readPrSize, type PrDetail, type PrSize } from "./internal/pr-detail";
import { performPrWorkAction } from "./internal/pr-work-actions";
import type { PrWorkAction } from "./internal/pr-work-rules";
import {
	acknowledgeReReview,
	readFreshReReview,
	type FreshReReview,
} from "./internal/re-review-signals";
import {
	digestAgeMs,
	type DigestFetch,
	type DigestPr,
	type ReviewDigest,
} from "./internal/review-digest";
import {
	BANNER_SUBSTRING,
	bannerFor,
	dayCountKey,
	dayKeyFor,
	findPostedReview,
	listReviews,
	loadLedger,
	reconcileLedger,
	saveLedger,
	type LedgerEntry,
	type PostedReview,
	type ReviewLedger,
	type ReviewType,
	ledgerVerdictOf,
	reviewEventOf,
	verdictOfEvent,
} from "./internal/review-ledger";
import { handoffBrief, managedRepositoryNameOf } from "./internal/handoff-brief";
import { sendSessionContinuation } from "./lib/session-continuation";
import { createPrBabysitting, type Babysitter } from "./lib/pr-babysitting";
import { loadFixList } from "./internal/fix-list";
import { claimOrphanedWorkspaces, finishedRecordPrs, type WorkspacePool } from "./internal/finished-pr-cleanup";
import { stateRoot } from "./lib/private-state";
import { MANAGED_REPOSITORIES } from "./lib/managed-workspaces";
import {
	activateReview,
	activeReviewEntries,
	claimReview,
	clearReview,
	decodeReviewRuns,
	isActiveReview,
	isLaunchingReview,
	launchingReviewEntries,
	prepareReview,
	type ActiveReview,
	type DelegatingReview,
	type LaunchingReview,
	type ReviewRun,
	type ReviewRuns,
	type StartingReview,
	REVIEW_MODES,
	type ReviewMode,
} from "./internal/review-lifecycle";
import {
	decide,
	STALE_FEED_MS,
	type PilotCaps,
	type PilotReviewState,
} from "./internal/review-pilot";
import { readReviewNeed, type ReviewNeed } from "./internal/review-need";
import {
	classifyFailure,
	nextReviewBackoff,
	providerCooldownAfter,
} from "./internal/review-retry-policy";
import { pullRequestDiagnosis, type PullRequestDiagnosis } from "./internal/pull-request-diagnosis";
import {
	createWorkerDelegation,
	type DelegateWorkerInput,
	type WorkerDelegation,
	type WorkerSession,
	type WorkersProjection,
	type WorkerSummary,
	type WorkerTend,
} from "./lib/worker-delegation";
import {
	createCleanupQueue,
	createWorkerRoster,
	defaultRosterRoot,
	type CleanupQueue,
	type WorkerRoster,
} from "./lib/worker-roster";
import {
	dismissFixReport,
	retireFixing,
	observeFixing,
	queueFixing,
	queueStopFixing,
	recordFixReport,
	startFixing,
	stopFixing,
	type FixingView,
} from "./fixing";
import { isFixVerdict, loadFixRuntime } from "./internal/fix-runtime";
import {
	SEVERITIES,
	standingFindings,
	assembleReviewBody,
	computeBoard,
	isReadyToMerge,
	landingStateOf,
	reviewTypeFor,
	stepsOf,
	verdictForFindings,
	type BoardRowFacts,
	type LandingFacts,
	type LandingState,
	type LaneChildView,
	type PrsBoard,
	type PrsRegion,
	type ReviewLaneView,
	type ReviewNotice,
} from "./view-model";

export * from "./view-model";
export type {
	ActiveReview,
	LaunchingReview,
	ReviewMode,
	ReviewRun,
} from "./internal/review-lifecycle";

/**
 * prs: the PR market as one board, with two kinds of automated work.
 *
 * The context IS the orchestrator. Every watch, decide, spawn and relay below
 * is deterministic code; LLM sessions appear only as bounded review lanes
 * (context-origin background Workers) and as the fix folds W3's fixing module
 * schedules. There is no standing conversation and no cheap-model layer.
 *
 * The market tier is Tend's own read of GitHub (internal/market-feed.ts, one
 * search a tick); the detail tier (internal/pr-detail.ts) is a projection of
 * that row. The pilot is W1's pure decide(); the ledger
 * (internal/review-ledger.ts, Tend's own durable file) is the one record of
 * who is reviewing what — there is no cross-host mutex and nothing of Tend's
 * ever touches another runner's data branch. A non-due or
 * budget-resting tick still DRAWS the cached region — the board never goes
 * silently blank.
 *
 * Two switches on the board gate autonomy and nothing else: Reviewing gates
 * the pilot's spawns and the cron-parking assertion, Fixing gates the fix
 * list's own launches; Brian's CTAs are live in every state. A stale feed
 * refuses autonomy, while a press reads its PR directly from GitHub.
 */

const PRS_NAMESPACE = "prs";
/** Review clones live apart from W3's writable fix clones, so reclamation of
 *  one kind can never sweep the other. */
const PRS_REVIEW_NAMESPACE = "prs-review";
const PRS_FIXING_NAMESPACE = "prs-fixing";

/** Kimi K3 through the devbox's litellm proxy — the route Brian made pi's
 *  default (ai-sharing d0a421f6); the fireworks router id it replaced is gone
 *  from the devbox's models.json, and a lane pinned to it refuses to spawn. */
export { KIMI_K3 } from "./config";
import { FIX_CEILING_MINUTES, FIX_STALL_MINUTES, KIMI_K3 } from "./config";

export type PrsConfig = {
	repository: string;
	workspaceRepo: ManagedRepository;
	dev: { ghLogin: string };
	answerDirectAsks: boolean;
	adrReviews: boolean;
	githubRequiredApprovals: number;
	/** The model review lanes speak. The devbox's litellm proxy carries Kimi
	 * K3; a retargeted machine says what it actually has. */
	reviewModel: string;
	caps: PilotCaps;
	dayTimezone: string;
	maxAttempts: number;
	stallMinutes: number;
	ceilingMinutes: number;
};

/** Brian's knobs, ported from config.brian.json. */
const DEFAULT_PRS_CONFIG = {
	repository: defaultRepository,
	workspaceRepo: "monorepo",
	dev: { ghLogin: "example-user" },
	answerDirectAsks: true,
	adrReviews: true,
	githubRequiredApprovals: 2,
	reviewModel: KIMI_K3,
	caps: {
		review: { concurrent: 3, perDay: 20 },
		reReview: { concurrent: 3, perDay: 30 },
	} satisfies PilotCaps,
	dayTimezone: "America/Argentina/Buenos_Aires",
	maxAttempts: 2,
	/** The cron's stallMinutes / ceilingMinutes, ported: a lane with no sign of
	 *  life for the stall bound, or alive past the ceiling, is killed and
	 *  requeued once exactly like a returned lane that posted nothing. */
	stallMinutes: FIX_STALL_MINUTES,
	ceilingMinutes: FIX_CEILING_MINUTES,
} as const;

export const prsConfig = (overrides: Partial<PrsConfig> = {}): PrsConfig => ({
	...DEFAULT_PRS_CONFIG,
	...overrides,
});

export const prsConfigFromEnvironment = (
	environment: Readonly<Record<string, string | undefined>> = process.env,
	overrides: Partial<PrsConfig> = {},
): PrsConfig => {
	const defaults = prsConfig(overrides);
	const validRepositories = Object.keys(REPOSITORIES) as ManagedRepository[];
	const configuredWorkspace = environment.PRS_WORKSPACE_REPO;
	if (
		configuredWorkspace !== undefined &&
		!Object.hasOwn(REPOSITORIES, configuredWorkspace)
	) {
		throw new Error(
			`PRS_WORKSPACE_REPO must be one of: ${validRepositories.join(", ")}.`,
		);
	}
	const workspaceRepo =
		configuredWorkspace === undefined
			? defaults.workspaceRepo
			: configuredWorkspace as ManagedRepository;
	return {
		...defaults,
		repository: environment.PRS_REPOSITORY ?? defaults.repository,
		workspaceRepo,
		dev: { ghLogin: environment.PRS_DEV_LOGIN ?? defaults.dev.ghLogin },
		reviewModel: environment.PRS_REVIEW_MODEL ?? defaults.reviewModel,
	};
};

// ---------------------------------------------------------------------------
// durable board state — everything the ledger does not already remember
// ---------------------------------------------------------------------------

const reviewAssignment = (input: {
	repository: string;
	pr: number;
	type: ReviewType;
	headSha: string;
	headRefName: string | undefined;
	mode: ReviewMode;
	/** Brian's words from the desk composer, when the press carried any. */
	focus?: string;
}): string => {
	const delivery = {
		"agent-choice": "agent decides — do not post directly. Report `publication: \"post\"` for an ordinary review you judge safe to publish now, or `publication: \"hold\"` when Brian should approve it first. The PRs context performs the actual GitHub mutation.",
		"auto-post": "post automatically — do not post directly. Submit the structured draft through `actions.prs.report`; the PRs context validates the expected head and posts it automatically.",
		"approval-required": "wait for Brian — do not post to GitHub. Submit the structured draft through `actions.prs.report`; the PRs context keeps it for Brian's approval.",
	}[input.mode];
	return [
		"You are a Tend PR-context review lane.",
		"",
		"Use the authoritative `review-pr` skill in Tend PR-context mode. Do not use the deprecated `ai-pr-review` workflow.",
		"",
		"Assignment:",
		`- Repository: ${input.repository}`,
		`- Pull request: #${input.pr}`,
		`- Review pass: ${input.type}`,
		`- Expected head SHA: ${input.headSha}`,
		`- Delivery: ${delivery}`,
		...(input.focus === undefined ? [] : ["", `Brian's focus for this pass: ${input.focus}`]),
		"",
		"`actions.prs.report` is the completion boundary. Report `drafted` with the review event, the findings and `headSha` — the full 40-hex SHA you actually reviewed (read it from GitHub; if the expected head above is stale, review the real head and report that one). If a material clarification prevents a responsible verdict, report `blocked` with event `COMMENT`, put the focused question in the summary, and include any verified findings already established (`findings: []` if none). Do not finish with prose alone.",
		"",
		handoffBrief({
			repository: managedRepositoryNameOf(input.repository, MANAGED_REPOSITORIES),
			branch: input.headRefName,
		}),
	].join("\n");
};

/** GitHub's compare between two heads, reduced to what a resumed reviewer
 *  needs to hear. */
export type ReviewCompare = { commits: { sha: string; message: string }[]; files: string[] };

/** What a resumed review session is told (B5): the same assignment, plus
 *  what moved since the head it last covered — the commits and the files —
 *  so it re-verifies only what changed. When the compare read failed the
 *  lane is told the two SHAs and diffs them itself. */
export const reviewResumeBrief = (input: {
	goal: string;
	previousHead: string | null;
	headSha: string;
	changes: ReviewCompare | null;
}): string => {
	const since =
		input.previousHead === null
			? "Your previous pass on this pull request was not posted (discarded or superseded); review the current head afresh, reusing what you already read where it still holds."
			: input.previousHead.toLowerCase() === input.headSha.toLowerCase()
				? `This is a re-review at the same head as your last review (${input.headSha}); nothing moved — re-check only what the request asks, and carry forward what still stands.`
				: [
					`This is a re-review: your previous review covered ${input.previousHead}; the head is now ${input.headSha}.`,
					...(input.changes === null
						? [`Diff ${input.previousHead.slice(0, 7)}..${input.headSha.slice(0, 7)} yourself (fetch, then diff --stat) and re-verify only what changed.`]
						: [
								`${input.changes.commits.length} new commit${input.changes.commits.length === 1 ? "" : "s"}:`,
								...input.changes.commits.map((commit) => `  - ${commit.sha.slice(0, 7)} ${commit.message.split("\n")[0]}`),
								`${input.changes.files.length} file${input.changes.files.length === 1 ? "" : "s"} changed:`,
								...input.changes.files.map((file) => `  - ${file}`),
								"Re-verify only what changed; carry forward findings that still stand and drop the ones this head resolves.",
							]),
				].join("\n");
	return [
		"Continue in this PR's existing review session and checkout. Refresh GitHub state first; the assignment below replaces your previous completed assignment and its reporting contract stands (report `drafted` or `blocked` again — a fresh report, not the old one).",
		"",
		since,
		"",
		input.goal,
	].join("\n");
};

export type ReviewFinding = {
	severity: "blocker" | "concern" | "suggestion" | "praise";
	title: string;
	/** "" when the finding has no anchor. */
	file: string;
	/** e.g. "12-34"; "" when unanchored. */
	lines: string;
	why_it_matters: string;
	suggested_fix: string;
	/** Out of the review — kept in the draft (its index is its identity) and
	 *  restorable until Post; Post sends the findings that are not dropped. */
	dropped?: boolean;
	/** The instant either hand last changed this finding's content. */
	revisedAt?: string;
	/** The agent's one line about its revision, in the hand voice. */
	note?: string;
};

/** One edit to one finding of a draft — either hand's. The index is the
 *  finding's identity; findings are never removed, only dropped. */
type DraftPatchOp = {
	finding: number;
	severity?: ReviewFinding["severity"];
	title?: string;
	why_it_matters?: string;
	suggested_fix?: string;
	dropped?: boolean;
	note?: string;
};

export type ReviewDraft = {
	pr: number;
	headSha: string;
	type: ReviewType;
	banner: string;
	event: "APPROVE" | "REQUEST_CHANGES" | "COMMENT";
	summary: string;
	findings: ReviewFinding[];
	startedAt: string;
	draftedAt: string;
	slot: string;
	attempt: number;
	/** The lane's session that drafted it — the hand the desk talks to
	 *  once the lane has returned and left the active set. */
	sessionId?: string;
};

/** Every review verdict the context may persist. `posted` is context-produced;
 *  the worker-facing subset below intentionally excludes it. */
const REVIEW_VERDICTS = ["drafted", "posted", "blocked"] as const;
/** Review workers hand the context either a draft or a material block. The
 *  context itself is the only producer of `posted`. */
export const REVIEW_WORKER_VERDICTS = ["drafted", "blocked"] as const;

type ReviewVerdict = (typeof REVIEW_VERDICTS)[number];
type ReviewWorkerVerdict = (typeof REVIEW_WORKER_VERDICTS)[number];

const isReviewVerdict = (value: unknown): value is ReviewVerdict =>
	(REVIEW_VERDICTS as readonly unknown[]).includes(value);

export type StoredReviewReport = {
	pr: number;
	verdict: ReviewVerdict;
	summary: string;
	event?: "APPROVE" | "REQUEST_CHANGES" | "COMMENT";
	/** Verified findings survive a blocked handoff with the material question. */
	findings?: ReviewFinding[];
	/** The head the lane said it reviewed, when it said. */
	headSha?: string;
	reportedAt: string;
	slot: string;
};

export type AnswerRecord = {
	at: string;
	kind: "answer" | "skip";
	question: string;
	answer: string;
};

/** One thing Brian typed under a PR and sent with the verb press. Dated,
 *  and bound to the head the PR stood at when he pressed (Y1.3): a fold cut
 *  at a newer head drops it — his own press re-supplies — and the lane's
 *  end, Stop, and the merge clear it. Records from before the binding carry
 *  no head and ride every fold, as they did. */
export type InstructionRecord = { at: string; text: string; headSha?: string };

/** The review clone for one pull request. Keyed by PR like `active`, because
 *  the workspace slot is a pure function of the PR (`deterministicSlot`), so a
 *  second clone for the same PR is not a state worth being able to write. */
type CloneRecord = { workspace: string; checkout: string };

/** Brian's own hand on a PR: a rostered Worker in that PR's checkout, briefed
 * by the PR's facts and his first message. It has no report contract, but it
 * keeps normal Worker restore/revive semantics. `slot` owns the checkout;
 * `worker` owns the conversation. */
type HandRecord = {
	sessionId: string | null;
	slot: string;
	worker: string | null;
	checkout: string;
	startedAt: string;
};

/** Conversation continuity survives completion of any one review/fix pass. */
type PrConversation = { sessionId: string; slot: string; checkout: string; startedAt: string; checkoutOwner?: "workers" };

/** Durable ownership survives conversation replacement and failed cleanup. */
type PrWorkspace = {
	pr: number;
	pool: "review" | "fix";
	slot: string;
	checkout: string;
	startedAt: string;
	sessions: string[];
	cleanup?: true;
};

type PrsBoardState = {
	/** One run per PR. Its phase is the complete review lifecycle state. */
	reviews: ReviewRuns;
	drafts: Record<string, ReviewDraft>;
	reports: Record<string, StoredReviewReport>;
	answers: Record<string, AnswerRecord[]>;
	clones: Record<string, CloneRecord>;
	workspaces: Record<string, PrWorkspace>;
	hands: Record<string, HandRecord>;
	conversations: Record<string, PrConversation>;
	/** Brian's words from the desk composer, carried by the Fix press (B4):
	 *  kept per PR so every later fold of that lane — a relaunch after a
	 *  timeout included — hears them, until the lane settles for good. Boards
	 *  saved before this key read as none. */
	instructions: Record<string, InstructionRecord[]>;
	/** Brian's two switches, kept on the board so they survive a daemon
	 *  restart: reviewing = the pilot may launch reviews on its own; fixing =
	 *  the fix list may hand queued folds to workers on its own. Both start
	 *  off; his own presses are live in every state. */
	switches: PrsSwitches;
	/** Default publication contract for future review rounds. */
	reviewPublication: ReviewPublicationPolicy;
	/** The market PRs Brian muted — "not for me" — each at the head he muted
	 *  (PR-07). A mute holds one head: when the digest shows the PR moved on
	 *  the record is dropped before the draw and the row files under its
	 *  obligation again. Boards saved before mutes existed read as {}. */
	muted: Record<string, string>;
	/** Brian's PRs the merge queue was seen holding, each with the read that
	 *  first saw it (B2.c). "Dropped from the queue" is observed, never
	 *  assumed: a PR the queue never held reads its plain landing facts, and a
	 *  restart must not forget what was seen — 3402 and 3439 read "dropped
	 *  from the queue" on 2026-09-11 though neither had auto merge armed.
	 *  Dropped when the PR leaves the market or Brian disarms it himself.
	 *  Boards saved before it read as {}. */
	sawQueued: Record<string, string>;
};

export type PrsSwitches = { reviewing: boolean; fixing: boolean };
/** The board's default publication contract is a review mode by another
 *  name — the lifecycle's list is the one list. */
export const REVIEW_PUBLICATION_POLICIES = REVIEW_MODES;
export type ReviewPublicationPolicy = ReviewMode;

export const emptyBoardState = (): PrsBoardState => ({
	reviews: {},
	drafts: {},
	reports: {},
	answers: {},
	clones: {},
	workspaces: {},
	hands: {},
	conversations: {},
	instructions: {},
	switches: { reviewing: false, fixing: false },
	reviewPublication: "agent-choice",
	muted: {},
	sawQueued: {},
});

/** The mutes that still hold against the market read (PR-07): a record
 *  whose PR the digest lists at another head is dropped — the PR moved on,
 *  the mute is spent — as is one whose PR left the market. Nothing is
 *  dropped without a read to compare against. */
export const mutesStanding = (
	muted: Readonly<Record<string, string>>,
	prs: readonly Pick<DigestPr, "pr" | "headSha">[] | null,
): Record<string, string> => {
	if (prs === null) return { ...muted };
	const headOf = new Map(prs.map((pr) => [String(pr.pr), pr.headSha]));
	return Object.fromEntries(Object.entries(muted).filter(([pr, headSha]) => headOf.get(pr) === headSha));
};



/** The ticket a PR names — its title first, its branch second — the same
 *  extraction the review brief and the project groups use. */
export const ticketOf = (pr: DigestPr): string | null =>
	extractTicket(pr.title) ?? (pr.headRefName === undefined ? null : extractBranchTicket(pr.headRefName));

/* GitHub logins compare case-insensitively; the one place that says so. */
const isLogin = (login: string, dev: string): boolean => login.toLowerCase() === dev.toLowerCase();

const REVIEW_EVENTS = ["APPROVE", "REQUEST_CHANGES", "COMMENT"] as const;

const decodeFinding = (value: unknown): ReviewFinding => {
	if (
		!isRecord(value) ||
		!SEVERITIES.includes(value.severity as never) ||
		!isString(value.title) ||
		!isString(value.file) ||
		!isString(value.lines) ||
		!isString(value.why_it_matters) ||
		!isString(value.suggested_fix)
	) {
		throw new Error("The board state is invalid.");
	}
	/* The three hand-edit marks (a drop, a note, the revision instant) ride
	   the persisted draft; a restart must not forget them. The wire report
	   key-checks findings before it lands here, so a worker cannot post them. */
	if (
		!(value.dropped === undefined || typeof value.dropped === "boolean") ||
		!(value.revisedAt === undefined || isString(value.revisedAt)) ||
		!(value.note === undefined || isString(value.note))
	) {
		throw new Error("The board state is invalid.");
	}
	return {
		severity: value.severity as ReviewFinding["severity"],
		title: value.title,
		file: value.file,
		lines: value.lines,
		why_it_matters: value.why_it_matters,
		suggested_fix: value.suggested_fix,
		...(value.dropped === undefined ? {} : { dropped: value.dropped }),
		...(value.revisedAt === undefined ? {} : { revisedAt: value.revisedAt }),
		...(value.note === undefined ? {} : { note: value.note }),
	};
};

const decodeDraft = (value: unknown): ReviewDraft => {
	if (
		!isRecord(value) ||
		typeof value.pr !== "number" ||
		!isString(value.headSha) ||
		(value.type !== "review" && value.type !== "re-review") ||
		!isString(value.banner) ||
		!REVIEW_EVENTS.includes(value.event as never) ||
		!isString(value.summary) ||
		!Array.isArray(value.findings) ||
		!isString(value.startedAt) ||
		!isString(value.draftedAt) ||
		!isString(value.slot) ||
		typeof value.attempt !== "number"
	) {
		throw new Error("The board state is invalid.");
	}
	return {
		pr: value.pr,
		headSha: value.headSha,
		type: value.type,
		banner: value.banner,
		event: value.event as ReviewDraft["event"],
		summary: value.summary,
		findings: value.findings.map(decodeFinding),
		startedAt: value.startedAt,
		draftedAt: value.draftedAt,
		slot: value.slot,
		attempt: value.attempt,
		/* The drafting session survives a restart: it is what lets the
		   returned lane revise or re-report after the run left the active set. */
		...(isString(value.sessionId) ? { sessionId: value.sessionId } : {}),
	};
};

const decodeBoardState = (value: unknown): PrsBoardState => {
	if (!isRecord(value)) throw new Error("The board state is invalid.");
	/* Boards saved before hands existed carry no key: an empty record. */
	const rawHands = value.hands === undefined ? {} : value.hands;
	const rawConversations = value.conversations === undefined ? {} : value.conversations;
	if (
		!isRecord(rawConversations) ||
		!isRecord(rawHands) ||
		!isRecord(value.drafts) ||
		!isRecord(value.reports) ||
		!isRecord(value.answers) ||
		!isRecord(value.clones)
	) {
		throw new Error("The board state is invalid.");
	}
	const reviews = decodeReviewRuns({
		reviews: value.reviews,
		active: value.active,
		launching: value.launching,
	});
	const drafts: Record<string, ReviewDraft> = {};
	for (const [pr, raw] of Object.entries(value.drafts)) drafts[pr] = decodeDraft(raw);
	const reports: Record<string, StoredReviewReport> = {};
	for (const [pr, raw] of Object.entries(value.reports)) {
		if (
			!isRecord(raw) ||
			typeof raw.pr !== "number" ||
			!isReviewVerdict(raw.verdict) ||
			!isString(raw.summary) ||
			!isString(raw.reportedAt) ||
			!isString(raw.slot) ||
			!(raw.event === undefined || REVIEW_EVENTS.includes(raw.event as never)) ||
			!(raw.findings === undefined || (Array.isArray(raw.findings) && raw.findings.length <= 100))
		) {
			throw new Error("The board state is invalid.");
		}
		reports[pr] = {
			pr: raw.pr,
			verdict: raw.verdict,
			summary: raw.summary,
			...(raw.event === undefined ? {} : { event: raw.event as StoredReviewReport["event"] }),
			...(raw.findings === undefined
				? {}
				: { findings: raw.findings.map(decodeFinding) }),
			...(isString(raw.headSha) ? { headSha: raw.headSha } : {}),
			reportedAt: raw.reportedAt,
			slot: raw.slot,
		};
	}
	const answers: Record<string, AnswerRecord[]> = {};
	for (const [pr, raw] of Object.entries(value.answers)) {
		if (!Array.isArray(raw)) throw new Error("The board state is invalid.");
		answers[pr] = raw.map((entry): AnswerRecord => {
			if (
				!isRecord(entry) ||
				!isString(entry.at) ||
				(entry.kind !== "answer" && entry.kind !== "skip") ||
				!isString(entry.question) ||
				!isString(entry.answer)
			) {
				throw new Error("The board state is invalid.");
			}
			return { at: entry.at, kind: entry.kind, question: entry.question, answer: entry.answer };
		});
	}
	const hands: Record<string, HandRecord> = {};
	for (const [pr, raw] of Object.entries(rawHands)) {
		if (
			!isRecord(raw) ||
			!(raw.sessionId === null || isString(raw.sessionId)) ||
			!isString(raw.slot) ||
			!isString(raw.checkout) ||
			!isString(raw.startedAt)
		) {
			throw new Error("The board state is invalid.");
		}
		hands[pr] = {
			sessionId: raw.sessionId,
			slot: raw.slot,
			worker: isString(raw.worker) ? raw.worker : null,
			checkout: raw.checkout,
			startedAt: raw.startedAt,
		};
	}
	const workspaces: Record<string, PrWorkspace> = {};
	if (value.workspaces !== undefined) {
		if (!isRecord(value.workspaces)) throw new Error("The workspace inventory is invalid.");
		for (const [key, raw] of Object.entries(value.workspaces)) {
			if (!isRecord(raw) || !Number.isSafeInteger(raw.pr) || Number(raw.pr) <= 0 ||
				(raw.pool !== "review" && raw.pool !== "fix") || !isString(raw.slot) ||
				!isString(raw.checkout) || !isString(raw.startedAt) || !Number.isFinite(Date.parse(raw.startedAt)) ||
				!Array.isArray(raw.sessions) || !raw.sessions.every(isString) ||
				(raw.cleanup !== undefined && raw.cleanup !== true) || key !== `${raw.pool}:${raw.slot}`) {
				throw new Error("The workspace inventory is invalid.");
			}
			workspaces[key] = raw as PrWorkspace;
		}
	}
	const clones: Record<string, CloneRecord> = {};
	const conversations: Record<string, PrConversation> = {};
	for (const [pr, raw] of Object.entries(rawConversations)) {
		if (!isRecord(raw) || !isString(raw.sessionId) || !isString(raw.slot) ||
			!isString(raw.checkout) || !isString(raw.startedAt) || !(raw.checkoutOwner === undefined || raw.checkoutOwner === "workers")) {
			throw new Error("The board state is invalid.");
		}
		conversations[pr] = { sessionId: raw.sessionId, slot: raw.slot, checkout: raw.checkout, startedAt: raw.startedAt, ...(raw.checkoutOwner === "workers" ? { checkoutOwner: "workers" as const } : {}) };
	}
	for (const [pr, raw] of Object.entries(value.clones)) {
		if (
			!isRecord(raw) ||
			!Number.isSafeInteger(Number(pr)) ||
			!isString(raw.workspace) ||
			!isString(raw.checkout)
		) {
			throw new Error("The board state is invalid.");
		}
		clones[pr] = { workspace: raw.workspace, checkout: raw.checkout };
	}
	/* Boards saved before the switches existed carry no key, and a switch
	   that cannot be read is simply off — a board must never fail to load
	   over a boolean. */
	const rawSwitches = isRecord(value.switches) ? value.switches : {};
	const switches: PrsSwitches = {
		reviewing: rawSwitches.reviewing === true,
		fixing: rawSwitches.fixing === true,
	};
	const reviewPublication = REVIEW_PUBLICATION_POLICIES.includes(value.reviewPublication as never)
		? value.reviewPublication as ReviewPublicationPolicy
		: "agent-choice";
	/* Boards saved before instructions existed carry no key and read as none;
	   a record that is not { at, text } is invalid like any other. */
	const instructions: Record<string, InstructionRecord[]> = {};
	if (value.instructions !== undefined) {
		if (!isRecord(value.instructions)) throw new Error("The board state is invalid.");
		for (const [pr, raw] of Object.entries(value.instructions)) {
			if (!Array.isArray(raw)) throw new Error("The board state is invalid.");
			instructions[pr] = raw.map((entry): InstructionRecord => {
				if (!isRecord(entry) || !isString(entry.at) || !isString(entry.text)) throw new Error("The board state is invalid.");
				if (entry.headSha !== undefined && !isString(entry.headSha)) throw new Error("The board state is invalid.");
				return { at: entry.at, text: entry.text, ...(entry.headSha === undefined ? {} : { headSha: entry.headSha }) };
			});
		}
	}
	/* Boards saved before mutes existed carry no key and read as none muted
	   (PR-07); a record that is not PR → head is invalid like any other. */
	const muted: Record<string, string> = {};
	if (value.muted !== undefined) {
		if (!isRecord(value.muted)) throw new Error("The board state is invalid.");
		for (const [pr, headSha] of Object.entries(value.muted)) {
			if (!Number.isSafeInteger(Number(pr)) || !isString(headSha)) throw new Error("The board state is invalid.");
			muted[pr] = headSha;
		}
	}
	/* PR → the read that first saw it queued (B2.c); absent on older boards. */
	const sawQueued: Record<string, string> = {};
	if (value.sawQueued !== undefined) {
		if (!isRecord(value.sawQueued)) throw new Error("The board state is invalid.");
		for (const [pr, at] of Object.entries(value.sawQueued)) {
			if (!Number.isSafeInteger(Number(pr)) || !isString(at) || Number.isNaN(Date.parse(at))) throw new Error("The board state is invalid.");
			sawQueued[pr] = at;
		}
	}
	return { reviews, drafts, reports, answers, clones, workspaces, hands, conversations, instructions, switches, reviewPublication, muted, sawQueued };
};

/** What a hand is told before Brian's own words: the PR, where it is checked
 *  out, and the four steps as the desk prints them — the same facts, from the
 *  same helper, so the agent and Brian read one picture. */
const handPrompt = (input: {
	postMergeBranch?: string;
	pr: DigestPr;
	row: BoardRowFacts;
	landing: LandingState | null;
	message: string;
	/** The managed repository name Workers knows, for the hand-off brief. */
	repository: string;
}): string => {
	const steps = stepsOf(input.row, input.landing)
		.map((step) => `${step.label}: ${step.facts.map((fact) => fact.text).join(" · ") || "—"}`)
		.join("\n");
	const headBranch = input.row.detail?.headRefName ?? input.pr.headRefName;
	const head = headBranch ?? "?";
	const base = input.row.detail?.baseRefName ?? input.pr.baseRefName ?? "?";
	return [
		input.postMergeBranch === undefined
			? `You are working with Brian on pull request #${input.pr.pr} "${input.pr.title}" (${input.pr.url}), branch ${head} → ${base}, checked out here.`
			: `You are working with Brian on merged pull request #${input.pr.pr} "${input.pr.title}" (${input.pr.url}). A fresh checkout of ${input.postMergeBranch} is here for post-merge work. The original branch was ${head} → ${base}.`,
		...(input.postMergeBranch === undefined ? [] : [
			"Read the original PR diff, review threads, and current code. Address Brian’s request against the current checkout and post the follow-up as a post-merge comment on the original PR. Clearly distinguish findings that still apply from findings already resolved on main. If code changes are needed, use a new branch and follow-up PR; do not push to main or try to update the merged PR’s deleted branch.",
		]),
		"Facts as Tend reads them:",
		steps,
		"",
		handoffBrief({ repository: input.repository, branch: input.postMergeBranch ?? headBranch }),
		"",
		"Brian says:",
		"",
		input.message,
	].join("\n");
};

type BoardLoad = { ok: true; state: PrsBoardState } | { ok: false; error: string };

/** The board file gets the ledger's discipline: atomic writes, and a corrupt
 *  file fails CLOSED — an unposted draft of Brian's is never silently lost
 *  behind a fresh start. */
export const loadBoardState = async (path: string): Promise<BoardLoad> => {
	const loaded = await loadDurableFile(path, {
		decode: decodeBoardState,
		missing: emptyBoardState,
	});
	return loaded.ok
		? { ok: true, state: loaded.value }
		: { ok: false, error: loaded.error };
};

export const saveBoardState = async (path: string, state: PrsBoardState): Promise<void> => {
	await saveDurableFile(path, state);
};

// ---------------------------------------------------------------------------
// runtime machinery — deterministic loop, delegation, monitor and actions
// ---------------------------------------------------------------------------

/** W2 tuning knob. The digest has its own freshness contract; richer detail
 * is repaired when attention reaches a stale row. Landing state rides on the
 * same batched market answer instead of point-reading every authored PR. */
const DETAIL_FRESHNESS_MS = 5 * 60_000;

export const landingFactsFromDigest = (
	pr: DigestPr,
	readAt: string,
): LandingFacts | null => {
	if (
		pr.mergeable === undefined ||
		pr.autoMerge === undefined ||
		pr.mergeQueue === undefined ||
		pr.ciStatus === undefined ||
		pr.ciFailures === undefined
	) {
		return null;
	}
	return {
		state: "OPEN",
		isDraft: pr.isDraft,
		mergeable: pr.mergeable ?? "UNKNOWN",
		mergeStateStatus: pr.mergeState ?? "UNKNOWN",
		autoMerge: pr.autoMerge,
		queue:
			pr.mergeQueue === null
				? null
				: {
						position: pr.mergeQueue.position,
						enqueuedAt: pr.mergeQueue.enqueuedAt ?? null,
					},
		headSha: pr.headSha,
		checks: {
			state:
				pr.ciStatus === "green"
					? "passing"
					: pr.ciStatus === "failing"
						? "failing"
						: "running",
			failing: pr.ciFailures,
		},
		readAt,
	};
};

export type PrsPaths = {
	root: string;
	ledger: string;
	board: string;
	fixList: string;
};

const prsPaths = (
	environment: Readonly<Record<string, string | undefined>> = process.env,
): PrsPaths => {
	const root = defaultRosterRoot(environment, PRS_NAMESPACE);
	return {
		root,
		ledger: join(root, "review-ledger.json"),
		board: join(root, "board.json"),
		fixList: join(root, "fix-list.json"),
	};
};

type PrsSession = WorkerSession;
export type PrsContext = { sessions: readonly PrsSession[] };
type PrsCaller = { kind: "user" } | { kind: "agent"; sessionId: string };

export type PrsTend = WorkerTend &
	ManagedCommandHost & {
		draw(board: PrsBoard): Promise<unknown>;
		sessions: WorkerTend["sessions"] & {
			kill(id: string): Promise<void>; delete(id: string): Promise<void>;
			move(id: string, contextId: string): Promise<void>;
			configure(input: { id: string; compact: true }): Promise<void>;
		};
	};

type PreparedReviewWorkspace = { slot: string; checkout: string };

type FixVerificationInput = {
	pr: number;
	pushedSha?: string;
	reportedHeadSha: string;
	threadsAnswered: string[];
};

export type PrsSeams = {
	readBabysitter(tend: PrsTend, sessionId: string, pr: DigestPr): Promise<Babysitter>;
	registerBabysitter(worker: Babysitter, pr: number): Promise<{ sessionId: string; slot: string }>;
	moveBabysitter(tend: PrsTend, sessionId: string): Promise<void>;
	compactBabysitter(tend: PrsTend, sessionId: string): Promise<void>;
	extractQuestions?(tend: PrsTend, source: QuestionSource): Promise<string[]>;
	now(): Date;
	cadence: PollCadence;
	readDigest(tend: PrsTend): Promise<DigestFetch>;
	readReviewNeed(tend: PrsTend, pr: number, type: ReviewType): Promise<ReviewNeed>;
	readFreshReReview(
		tend: PrsTend,
		pr: DigestPr,
		after: string,
	): Promise<FreshReReview | null>;
	acknowledgeReReview(tend: PrsTend, signal: FreshReReview): Promise<void>;
	readDetail(tend: PrsTend, pr: DigestPr): Promise<PrDetail>;
	/** The market desk's one point read (build brief 14): files · additions ·
	 *  deletions · commits, budgeted. The controller caches it per head. */
	readSize(tend: PrsTend, pr: DigestPr): Promise<PrSize>;
	readDirectRow(tend: PrsTend, pr: number): Promise<DigestPr>;
	readLanding(tend: PrsTend, pr: number): Promise<LandingFacts>;
	/** The project of every Linear ticket the digest rows name, keyed by
	 *  identifier; a ticket in no project maps to null. */
	readProjects(tend: PrsTend, identifiers: readonly string[]): Promise<Record<string, string | null>>;
	readHead(tend: PrsTend, pr: number): Promise<string>;
	readDiagnosis(tend: PrsTend, pr: number): Promise<PullRequestDiagnosis>;
	readPullRequestState(tend: PrsTend, pr: number): Promise<PullRequest["state"]>;
	prepareReviewWorkspace(tend: PrsTend, pr: DigestPr, detail: PrDetail): Promise<PreparedReviewWorkspace>;
	removeReviewWorkspace(tend: PrsTend, slot: string, options?: { discardLocalWork: true }): Promise<void>;
	/** A hand's checkout: the PR's head branch, or fresh main for post-merge work,
	 *  in its own slot, so a hand and
	 *  a review on the same PR never share a working tree. Removed through
	 *  `removeReviewWorkspace` — same pool, same law. */
	prepareHandWorkspace(
		tend: PrsTend,
		pr: DigestPr,
		detail: PrDetail,
		postMergeBranch?: string,
	): Promise<PreparedReviewWorkspace>;
	prepareFixWorkspace(
		tend: PrsTend,
		input: {
			pr: number;
			slot: string;
			repository: ManagedRepository;
			branch: string;
			spareBranch: string;
			isCrossRepository: boolean;
		},
	): Promise<{ checkout: string }>;
	removeFixWorkspace(tend: PrsTend, slot: string, options?: { discardLocalWork: true }): Promise<void>;
	/** The clone directories a pool holds right now, each with the checkout
	 *  path its lane would have recorded — the inventory's second source of
	 *  truth beside the board (F1). */
	listWorkspaces(tend: PrsTend, pool: WorkspacePool): Promise<{ slot: string; checkout: string }[]>;
	reconcile(tend: PrsTend, ctx: PrsContext): Promise<WorkersProjection>;
	delegate(
		tend: PrsTend,
		ctx: PrsContext,
		input: DelegateWorkerInput,
	): Promise<{ sessionId: string; slot: string }>;
	dismiss(tend: PrsTend, ctx: PrsContext, input: { sessionId?: string; slot?: string }): Promise<unknown>;
	inspect(
		tend: PrsTend,
		ctx: PrsContext,
		input: { sessionId?: string; root?: string },
	): Promise<{ workers: WorkerSummary[]; ungrouped: string[] }>;
	stopTree(tend: PrsTend, ctx: PrsContext, input: { root: string }): Promise<unknown>;
	kill(tend: PrsTend, sessionId: string): Promise<void>;
	send(tend: PrsTend, sessionId: string, body: string): Promise<void>;
	/** A prompt to a LIVE session, queued the way pi requires while it is
	 *  mid-turn (B4.a/B4.c): mail is read only when the agent looks at its
	 *  inbox; a follow-up prompt is folded into the conversation when the
	 *  turn settles. */
	prompt(tend: PrsTend, sessionId: string, message: string, mode: "followUp"): Promise<void>;
	revive(tend: PrsTend, sessionId: string): Promise<void>;
	/** What moved between two heads, for a resumed reviewer (B5). */
	readCompare(tend: PrsTend, base: string, head: string): Promise<ReviewCompare>;
	parkCron(tend: PrsTend): Promise<boolean>;
	findPostedReview(
		tend: PrsTend,
		pr: number,
		dev: string,
		since: string,
	): Promise<PostedReview | null>;
	listReviews(tend: PrsTend, pr: number): Promise<PostedReview[]>;
	enforceBanner(tend: PrsTend, pr: number, review: PostedReview, dev: string): Promise<void>;
	postReview(
		tend: PrsTend,
		input: { pr: number; headSha: string; event: ReviewDraft["event"]; body: string },
	): Promise<void>;
	armMerge(tend: PrsTend, pr: number): Promise<void>;
	disarmMerge(tend: PrsTend, pr: number): Promise<void>;
	/** When a Worker's Pi conversation last changed. Review and fix callers
	 * differ only in the conservative timestamp they supply as the fallback. */
	workerActivityAt(slot: string, since: string): Promise<number>;
	verifyFixReport(tend: PrsTend, input: FixVerificationInput): Promise<{
		headSha: string;
		ciStatus?: string;
		threadsAnswered?: string[];
	}>;
	performFixAction(
		tend: PrsTend,
		input: { pr: number; headSha: string; action: PrWorkAction },
	): Promise<void>;
	observeFixing(input: Parameters<typeof observeFixing>[0]): ReturnType<typeof observeFixing>;
	queueFixing(input: Parameters<typeof queueFixing>[0]): ReturnType<typeof queueFixing>;
	queueStopFixing(input: Parameters<typeof queueStopFixing>[0]): ReturnType<typeof queueStopFixing>;
	startFixing(input: Parameters<typeof startFixing>[0]): ReturnType<typeof startFixing>;
	stopFixing(input: Parameters<typeof stopFixing>[0]): ReturnType<typeof stopFixing>;
	recordFixReport(input: Parameters<typeof recordFixReport>[0]): ReturnType<typeof recordFixReport>;
};

const workerContext = (ctx: PrsContext): { sessions: WorkerSession[] } => ({
	sessions: [...ctx.sessions],
});

export const createPrsDelegation = ({
	roster,
	cleanup,
	workspacesFor,
	createSlot,
	now = () => new Date().toISOString(),
}: {
	roster: WorkerRoster;
	cleanup: CleanupQueue;
	workspacesFor(tend: ManagedCommandHost, namespace: string): ManagedWorkspaces;
	createSlot?: () => string;
	now?: () => string;
}): WorkerDelegation =>
	createWorkerDelegation({
		roster,
		cleanup,
		workspacesFor: (tend, namespace) => workspacesFor(tend, namespace),
		...(createSlot === undefined ? {} : { createSlot }),
		now,
		/* Every lane this context spawns reasons at xhigh. */
		thinkingLevel: "xhigh",
		/* Review and fix lanes already carry their bounded goal. */
		brief: ({ goal }) => goal,
		// A review lane's coordinator delegates specialists; a specialist delegates no further.
		depthLimit: 1,
	});

/** Where review and fix lanes actually run. `tend.context.ts` places the
 * context with the same answer, so the launcher and the placement can never
 * disagree. Unset keeps the devbox; an unrecognized value refuses the way
 * PRS_WORKSPACE_REPO does, rather than silently aiming lanes at the wrong
 * machine. */
export const prsMachine = (
	environment: Readonly<Record<string, string | undefined>> = process.env,
): "devbox" | "local" => {
	const machine = environment.PRS_MACHINE ?? "devbox";
	if (machine !== "devbox" && machine !== "local") {
		throw new Error('PRS_MACHINE must be "devbox" or "local".');
	}
	return machine;
};

const defaultPrsRoster = createWorkerRoster({ root: defaultRosterRoot(process.env, PRS_NAMESPACE) });
const defaultDelegation = createPrsDelegation({
	roster: defaultPrsRoster,
	cleanup: createCleanupQueue({ root: defaultRosterRoot(process.env, PRS_NAMESPACE) }),
	workspacesFor: (tend, namespace) =>
		createManagedWorkspaces({ namespace, runner: createManagedCommandRunner(tend) }),
});

/** `gh pr view --json` dropped mergeQueueEntry from its field list, so the
 *  landing read speaks GraphQL, where the field still lives — one call, the
 *  same budget. The coordinates interpolate the way the diagnosis query's do. */
const LANDING_QUERY = (owner: string, name: string, pr: number): string => `{
  repository(owner: "${owner}", name: "${name}") {
    pullRequest(number: ${pr}) {
      state
      isDraft
      mergeable
      mergeStateStatus
      autoMergeRequest { enabledAt }
      mergeQueueEntry { position enqueuedAt }
      headRefOid
      statusCheckRollup { state ${CHECK_CONTEXT_NODES} }
    }
  }
}`;

/** The checks on a landing answer: null when the PR runs none; the rolled-up
 *  state with the failing gates' names otherwise; refused like the search
 *  reader refuses a malformed rollup. */
const landingChecksFrom = (rollup: unknown): CheckSummary | null => {
	if (rollup === null) return null;
	const summary = rollupSummary(rollup);
	const named = isRecord(rollup) && isRecord(rollup.contexts) ? checksFrom(rollup.contexts.nodes) : undefined;
	if (summary === undefined || named === undefined) {
		throw new Error("GitHub returned an invalid landing response.");
	}
	/* The rollup's verdict, the named read's list and counts (redesign facts
	   table: "12 of 13 green") — the same read, nothing extra asked. */
	return { state: summary.state, failing: named.failing, ...(named.total === undefined || named.passed === undefined ? {} : { total: named.total, passed: named.passed }) };
};

export const landingFactsFrom = (value: unknown, readAt: string): LandingFacts => {
	const errors = isRecord(value) && Array.isArray(value.errors)
		? value.errors
			.map((entry) => (isRecord(entry) && isString(entry.message) ? entry.message : ""))
			.filter((message) => message !== "")
		: [];
	const pullRequest =
		isRecord(value) && isRecord(value.data) && isRecord(value.data.repository)
			? value.data.repository.pullRequest
			: undefined;
	if (!isRecord(pullRequest)) {
		throw new Error(
			`GitHub returned an invalid landing response.${errors.length === 0 ? "" : ` ${errors.join("; ")}`}`,
		);
	}
	if (
		(pullRequest.state !== "OPEN" && pullRequest.state !== "CLOSED" && pullRequest.state !== "MERGED") ||
		typeof pullRequest.isDraft !== "boolean" ||
		typeof pullRequest.mergeable !== "string" ||
		typeof pullRequest.mergeStateStatus !== "string" ||
		!(pullRequest.headRefOid === null || typeof pullRequest.headRefOid === "string") ||
		pullRequest.statusCheckRollup === undefined
	) {
		throw new Error("GitHub returned an invalid landing response.");
	}
	const queue = isRecord(pullRequest.mergeQueueEntry)
		? {
				position:
					typeof pullRequest.mergeQueueEntry.position === "number"
						? pullRequest.mergeQueueEntry.position
						: null,
				enqueuedAt:
					typeof pullRequest.mergeQueueEntry.enqueuedAt === "string"
						? pullRequest.mergeQueueEntry.enqueuedAt
						: null,
			}
		: null;
	return {
		state: pullRequest.state,
		isDraft: pullRequest.isDraft,
		mergeable: pullRequest.mergeable,
		mergeStateStatus: pullRequest.mergeStateStatus,
		autoMerge: pullRequest.autoMergeRequest !== null && pullRequest.autoMergeRequest !== undefined,
		queue,
		headSha: pullRequest.headRefOid,
		checks: landingChecksFrom(pullRequest.statusCheckRollup),
		readAt,
	};
};

export const parkCronText = (
	current: string,
): { changed: boolean; parked: string } => {
	let changed = false;
	const parked = current
		.split("\n")
		.map((line) => {
			if (
				/^\s*#/.test(line) ||
				!/(?:^|\/)pr-review-agent(?:\/|\b)|scripts\/reviewer\.ts/.test(line)
			) {
				return line;
			}
			changed = true;
			return `# prs parked · ${line}`;
		})
		.join("\n");
	return { changed, parked };
};

/* Conversation activity, observed at the glance (conversations-everywhere
   D4): the summary's revision moves exactly when the conversation does, so
   the loop records when each lane's revision last changed and the probe
   answers from that. A lane seen for the first time counts as active now —
   a fresh daemon must not read its own ignorance as a stall. */
const glanceActivity = new Map<string, { epoch: number; revision: number; at: number }>();

const recordGlanceActivity = (
	sessions: readonly PrsSession[],
	at: number = Date.now(),
): void => {
	for (const session of sessions) {
		const identity = identityFromDisplayName(session.displayName);
		if (identity === undefined || !identity.startsWith("worker:")) continue;
		const glance = session.conversation;
		if (glance === undefined) continue;
		const slot = identity.slice("worker:".length);
		const seen = glanceActivity.get(slot);
		if (
			seen === undefined ||
			seen.epoch !== glance.epoch ||
			seen.revision !== glance.revision
		) {
			glanceActivity.set(slot, { epoch: glance.epoch, revision: glance.revision, at });
		}
	}
};

/** The production `workerActivityAt`, exported so a test reaches the real
 * probe rather than a stand-in for it. */
export const probeWorkerActivityAt = async (slot: string, since: string): Promise<number> =>
	glanceActivity.get(slot)?.at ?? Date.parse(since);

export const createDefaultPrsSeams = (
	delegation: WorkerDelegation,
	config: PrsConfig = prsConfig(),
	runnerFor: (tend: ManagedCommandHost) => ManagedCommandRunner = createManagedCommandRunner,
	/** The managed roots the two lane kinds clone into. Production takes the
	 *  default roots and the baked repository origins; a harness stands its own
	 *  root and origin here so a real clone can be made of something whose
	 *  destruction costs nothing. */
	workspacesFor: (input: {
		namespace: string;
		runner: ManagedCommandRunner;
	}) => ManagedWorkspaces = createManagedWorkspaces,
): PrsSeams => {
	let marketFeed: MarketFeed | undefined;
	const runners = new WeakMap<PrsTend, ManagedCommandRunner>();
	const raw = (tend: PrsTend): ManagedCommandRunner => {
		const standing = runners.get(tend);
		if (standing !== undefined) return standing;
		const runner = cautiousGitHubRunner(runnerFor(tend));
		runners.set(tend, runner);
		return runner;
	};
	const budgetedRunners = new WeakMap<PrsTend, ManagedCommandRunner>();
	const budgeted = (tend: PrsTend): ManagedCommandRunner => {
		const standing = budgetedRunners.get(tend);
		if (standing !== undefined) return standing;
		const runner = budgetedRunner(raw(tend));
		budgetedRunners.set(tend, runner);
		return runner;
	};
	const feed = (tend: PrsTend): MarketFeed =>
		(marketFeed ??= createMarketFeed({ runner: budgeted(tend), repository: config.repository }));
	/* A ticket's project outlives any tick, so the lookup is cached for the
	   process; only identifiers never seen before spend a Linear call. */
	const projectCache = new Map<string, string | null>();
	const reviewWorkspaces = (tend: PrsTend): ManagedWorkspaces =>
		workspacesFor({ namespace: PRS_REVIEW_NAMESPACE, runner: raw(tend) });
	const fixWorkspaces = (tend: PrsTend): ManagedWorkspaces =>
		workspacesFor({ namespace: PRS_FIXING_NAMESPACE, runner: raw(tend) });
	/* One checkout per (kind, PR): the review lane and Brian's hand each get
	   their own clone of the PR's branch, named by what they are for. */
	const prepareSlotWorkspace = async (
		tend: PrsTend,
		kind: "review" | "hand",
		pr: { pr: number },
		detail: { isCrossRepository: boolean; baseRefName: string; headRefName: string },
		postMergeBranch?: string,
	): Promise<{ slot: string; checkout: string }> => {
		// A replacement hand must never reuse a checkout held by a departed session.
		const suffix = kind === "hand" ? `\nhand-${randomUUID()}` : "";
		const slot = deterministicSlot(`tend-prs-${kind}\n${config.workspaceRepo}\n${pr.pr}${suffix}`);
		const prepared = await reviewWorkspaces(tend).prepare({
			slot,
			repository: config.workspaceRepo,
			branch: postMergeBranch ?? workBranchOf(detail),
			spareBranch: managedDefaultBranch(config.workspaceRepo),
			warmSpare: false,
		});
		return { slot, checkout: prepared.checkout };
	};
	const setAutoMerge = (tend: PrsTend, pr: number, on: boolean): Promise<string> =>
		runChecked(budgeted(tend), [
			"gh",
			"pr",
			"merge",
			String(pr),
			"--repo",
			config.repository,
			"--rebase",
			on ? "--auto" : "--disable-auto",
		], { source: "prs.auto-merge" });

	return {
		extractQuestions: (tend, source) => extractReportQuestions(raw(tend), source),
		readBabysitter: async (tend, sessionId, pr) => {
			const workers = createWorkerRoster({ root: defaultRosterRoot(process.env, "workers") });
			const entries = [...await defaultPrsRoster.entries(), ...await workers.entries()];
			const entry = entries.find((candidate) => candidate.sessionId === sessionId && candidate.archived !== true);
			if (entry?.workspace === undefined || entry.workspace.mode === "foreign") throw new Error("Babysitting requires a recorded Worker checkout for the calling session.");
			if (pr.isCrossRepository === true) throw new Error("Babysitting requires a branch in the configured repository.");
			const checkout = entry.workspace.cwd;
			const branch = (await runChecked(raw(tend), ["git", "-C", checkout, "branch", "--show-current"])).trim();
			const remote = (await runChecked(raw(tend), ["git", "-C", checkout, "remote", "get-url", "origin"])).trim()
				.replace(/^git@github\.com:/, "").replace(/^https:\/\/github\.com\//, "").replace(/^ssh:\/\/git@github\.com\//, "").replace(/\.git$/, "");
			if (remote.toLowerCase() !== config.repository.toLowerCase() || branch !== pr.headRefName) throw new Error("The calling Worker's checkout must match this PR's repository and head branch.");
			return { sessionId, slot: entry.slot, checkout };
		},
		registerBabysitter: (worker, pr) => defaultPrsRoster.mutate((entries) => {
			const existing = entries.find((entry) => entry.sessionId === worker.sessionId);
			const slot = existing?.slot ?? worker.slot;
			if (existing !== undefined) {
				if (existing.workspace?.mode === "foreign" || existing.workspace?.cwd !== worker.checkout) throw new Error("The PR session checkout changed during the handoff.");
				return { entries, result: { sessionId: worker.sessionId, slot } };
			}
			if (entries.some((entry) => entry.slot === slot && entry.sessionId !== worker.sessionId)) throw new Error("The PR Worker slot belongs to a different session.");
			return { entries: [...entries.filter((entry) => entry.slot !== slot), {
				slot, sessionId: worker.sessionId, role: "frontline", supervisor: null, root: slot,
				origin: { kind: "context", contextId: PRS_NAMESPACE, goal: `Babysit PR #${pr}` },
				goal: `Babysit PR #${pr}`, workspace: { mode: "shared", cwd: worker.checkout },
			}], result: { sessionId: worker.sessionId, slot } };
		}),
		moveBabysitter: (tend, sessionId) => tend.sessions.move(sessionId, PRS_NAMESPACE),
		compactBabysitter: (tend, sessionId) => tend.sessions.configure({ id: sessionId, compact: true }),
		now: () => new Date(),
		cadence: createPollCadence(),
		/* The market is Tend's own read of GitHub (market-feed.ts): the search
		   and the checks, budgeted, cached last-good. */
		readDigest: (tend) => feed(tend).read(),
		readReviewNeed: (tend, pr, type) =>
			readReviewNeed(budgeted(tend), config.repository, pr, type, config.githubRequiredApprovals),
		readFreshReReview: (tend, pr, after) =>
			readFreshReReview(budgeted(tend), {
				repository: config.repository,
				pr: pr.pr,
				author: pr.author,
				devLogin: config.dev.ghLogin,
				requestedReviewers: pr.requestedReviewers,
				since: after,
				after,
			}),
		acknowledgeReReview: async (tend, signal) => {
			if (signal.acknowledgment !== undefined) {
				await acknowledgeReReview(budgeted(tend), config.repository, signal.acknowledgment);
			}
		},
		/* The detail tier is a projection of the feed row now, so this spends no
		   GitHub budget; the controller still owns the freshness window. */
		readDetail: (_tend, pr) => createPrDetailReader().read(pr),
		readSize: (tend, pr) => readPrSize(budgeted(tend), config.repository, pr.pr),
		/* The pressed pull request, read through the same fragment and the same
		   derivations as the market — one row is the feed for one PR. */
		readDirectRow: (tend, pr) => feed(tend).readOne(pr),
		readLanding: async (tend, pr) => {
			const [owner, name] = config.repository.split("/");
			return landingFactsFrom(
				JSON.parse(
					await runChecked(budgeted(tend), [
						"gh",
						"api",
						"graphql",
						"-f",
						`query=${LANDING_QUERY(owner ?? "", name ?? "", pr)}`,
					], { source: "prs.landing" }),
				),
				new Date().toISOString(),
			);
		},
		readProjects: async (tend, identifiers) => {
			const missing = identifiers.filter((identifier) => !projectCache.has(identifier));
			if (missing.length > 0) {
				const found = await projectsByTicket(raw(tend), missing);
				for (const identifier of missing) {
					projectCache.set(identifier, found[identifier] ?? null);
				}
			}
			return Object.fromEntries(
				identifiers.map((identifier) => [identifier, projectCache.get(identifier) ?? null]),
			);
		},
		readHead: async (tend, pr) => {
			const parsed: unknown = JSON.parse(
				await runChecked(budgeted(tend), [
					"gh",
					"pr",
					"view",
					String(pr),
					"--repo",
					config.repository,
					"--json",
					"headRefOid",
				], { source: "prs.head" }),
			);
			if (!isRecord(parsed) || !isString(parsed.headRefOid)) {
				throw new Error("GitHub returned an invalid pull request head.");
			}
			return parsed.headRefOid;
		},
		readDiagnosis: (tend, pr) =>
			pullRequestDiagnosis(pr, budgeted(tend), config.repository),
		readPullRequestState: async (tend, pr) =>
			(await pullRequestByNumber(pr, budgeted(tend), config.repository)).state,
		prepareReviewWorkspace: (tend, pr, detail) => prepareSlotWorkspace(tend, "review", pr, detail),
		removeReviewWorkspace: (tend, slot, options) => reviewWorkspaces(tend).remove(slot, options),
		prepareHandWorkspace: (tend, pr, detail, postMergeBranch) =>
			prepareSlotWorkspace(tend, "hand", pr, detail, postMergeBranch),
		prepareFixWorkspace: async (tend, input) => ({
			checkout: (
				await fixWorkspaces(tend).prepare({
					slot: input.slot,
					repository: input.repository,
					branch: input.branch,
					warmSpare: false,
					spareBranch: input.spareBranch,
				})
			).checkout,
		}),
		removeFixWorkspace: (tend, slot, options) => fixWorkspaces(tend).remove(slot, options),
		listWorkspaces: async (tend, pool) => {
			/* The same root `createManagedWorkspaces` derives for the namespace,
			   so the checkout path matches what `prepare` recorded on the lane. */
			const namespace = pool === "fix" ? PRS_FIXING_NAMESPACE : PRS_REVIEW_NAMESPACE;
			const root = stateRoot(process.env, namespace, "workspaces");
			const slots = await (pool === "fix" ? fixWorkspaces(tend) : reviewWorkspaces(tend)).list();
			return slots.map((slot) => ({ slot, checkout: join(root, slot, "checkout") }));
		},
		reconcile: async (tend, ctx) => {
			await reviewWorkspaces(tend).pruneSpares?.(0);
			await fixWorkspaces(tend).pruneSpares?.(0);
			return delegation.reconcile(tend, workerContext(ctx));
		},
		delegate: (tend, ctx, input) => delegation.delegate(tend, workerContext(ctx), input),
		dismiss: (tend, ctx, input) => delegation.dismiss(tend, workerContext(ctx), input),
		inspect: (tend, ctx, input) => delegation.inspect(tend, workerContext(ctx), input),
		stopTree: (tend, ctx, input) => delegation.stopTree(tend, workerContext(ctx), input),
		kill: async (tend, sessionId) => {
			await tend.sessions.kill(sessionId);
		},
		send: async (tend, sessionId, body) => {
			await tend.sessions.send({ id: sessionId, body });
		},
		prompt: async (tend, sessionId, message, mode) => {
			await tend.sessions.prompt({ id: sessionId, message, mode });
		},
		revive: async (tend, sessionId) => {
			await tend.sessions.revive(sessionId);
		},
		readCompare: async (tend, base, head) => {
			const parsed: unknown = JSON.parse(
				await runChecked(budgeted(tend), [
					"gh",
					"api",
					`repos/${config.repository}/compare/${base}...${head}`,
					"--jq",
					"{commits: [.commits[] | {sha, message: .commit.message}], files: [.files[]?.filename]}",
				], { source: "prs.compare" }),
			);
			if (
				!isRecord(parsed) ||
				!Array.isArray(parsed.commits) ||
				!Array.isArray(parsed.files) ||
				!parsed.files.every(isString) ||
				!parsed.commits.every((commit) => isRecord(commit) && isString(commit.sha) && isString(commit.message))
			) {
				throw new Error("GitHub returned an invalid compare.");
			}
			return {
				commits: parsed.commits.map((commit) => ({ sha: (commit as { sha: string }).sha, message: (commit as { message: string }).message })),
				files: parsed.files as string[],
			};
		},
		parkCron: async (tend) => {
			const runner = raw(tend);
			const current = await runner.run(["crontab", "-l"]);
			if (current.exitCode !== 0) {
				if (/no crontab/i.test(current.stderr)) return true;
				throw new Error(current.stderr.trim() || "crontab -l failed.");
			}
			const { changed, parked } = parkCronText(current.stdout);
			if (!changed) return true;
			const path = `/tmp/tend-prs-crontab-${process.pid}.txt`;
			await writeFile(path, parked, "utf8");
			try {
				await runChecked(runner, ["crontab", path]);
			} finally {
				await unlink(path).catch(() => {});
			}
			return true;
		},
		findPostedReview: (tend, pr, dev, since) =>
			findPostedReview(budgeted(tend), config.repository, pr, dev, since),
		listReviews: (tend, pr) =>
			listReviews(budgeted(tend), config.repository, pr),
		enforceBanner: async (tend, pr, review, dev) => {
			if (review.body.includes(BANNER_SUBSTRING)) return;
			await runChecked(budgeted(tend), [
				"gh",
				"api",
				"-X",
				"PATCH",
				`repos/${config.repository}/pulls/${pr}/reviews/${review.id}`,
				"-f",
				`body=${bannerFor(dev)}\n\n---\n\n${review.body}`,
			], { source: "prs.review-banner" });
		},
		postReview: async (tend, input) => {
			await runChecked(budgeted(tend), [
				"gh",
				"api",
				"-X",
				"POST",
				`repos/${config.repository}/pulls/${input.pr}/reviews`,
				"-f",
				`body=${input.body}`,
				"-f",
				`event=${input.event}`,
				"-f",
				`commit_id=${input.headSha}`,
			], { source: "prs.post-review" });
		},
		armMerge: async (tend, pr) => {
			await setAutoMerge(tend, pr, true);
		},
		disarmMerge: async (tend, pr) => {
			await setAutoMerge(tend, pr, false);
		},
		workerActivityAt: probeWorkerActivityAt,
		verifyFixReport: async (tend, input) => {
			const diagnosis = await pullRequestDiagnosis(
				input.pr,
				budgeted(tend),
				config.repository,
			);
			return {
				headSha: diagnosis.headRefOid,
				ciStatus: diagnosis.pullRequest.checks.state,
				threadsAnswered: input.threadsAnswered.filter((threadId) => {
					const stillOpen = diagnosis.unresolvedThreads.find((thread) => thread.id === threadId);
					/* Resolved bot threads disappear from the unresolved inventory;
					   human threads remain open but a latest reply from Brian proves the answer. */
					return stillOpen === undefined ||
						isLogin(stillOpen.comments.at(-1)?.author ?? "", config.dev.ghLogin);
				}),
			};
		},
		performFixAction: (tend, input) =>
			performPrWorkAction(budgeted(tend), {
				repository: config.repository,
				...input,
			}),
		observeFixing,
		queueFixing,
		queueStopFixing,
		startFixing,
		stopFixing,
		recordFixReport,
	};
};

/** The wire shape of a fix report, checked where a worker hands it in.
 *
 *  This deliberately repeats the key list that `internal/fix-runtime.ts` applies
 *  when the report is persisted, and the two are NOT to be unified: they answer
 *  different questions. Here the caller is a worker that may have learned a new
 *  field, and refusing its report would fail the fold and the lane with it.
 *  There the input is a file on disk, where an unexpected key means the runtime
 *  is malformed and should fail closed at the boundary. Lenient on the wire,
 *  strict on the store — one dialect would have to give up one of the two. */
const assertFixReportShape = (value: Record<string, unknown>): void => {
	const required = ["pr", "verdict", "summary", "observedAt", "headSha", "ciStatus"];
	const optional = ["pushedSha", "threadsAnswered", "followUps", "questions"];
	/* A key whose value is undefined is a field the worker left out. */
	const keys = Object.keys(value).filter((key) => value[key] !== undefined);
	const missing = required.filter((key) => !keys.includes(key));
	const unknown = keys.filter((key) => !required.includes(key) && !optional.includes(key));
	const problems = [
		...(missing.length > 0 ? [`missing ${missing.join(", ")}`] : []),
		...(unknown.length > 0
			? [`unknown field${unknown.length === 1 ? "" : "s"} ${unknown.join(", ")}`]
			: []),
	];
	if (problems.length > 0) {
		throw new Error(
			`The fix report is invalid: ${problems.join("; ")}. A fix report carries ${required.join(", ")} and may carry ${optional.join(", ")}.`,
		);
	}
};

type ReviewReportInput = {
	pr: number;
	verdict: ReviewWorkerVerdict;
	summary: string;
	event: "APPROVE" | "REQUEST_CHANGES" | "COMMENT";
	findings: ReviewFinding[];
	publication?: "post" | "hold";
	/** The head the lane actually reviewed (B5/B3.a). A lane launched at a
	 *  stale digest head reads the real head in its checkout; the draft pins
	 *  to what was reviewed, not to what the launch believed. */
	headSha?: string;
};

const FULL_SHA = /^[0-9a-f]{40}$/i;

const exactKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean =>
	Object.keys(value).sort().join("\0") === [...keys].sort().join("\0");

const decodeReviewReport = (raw: unknown): ReviewReportInput => {
	/* The action layer hands over every declared key, absent ones as
	   undefined; the exact-keys check below reads the keys that carry a value. */
	const value = isRecord(raw)
		? Object.fromEntries(Object.entries(raw).filter(([, item]) => item !== undefined))
		: raw;
	if (isRecord(value) && value.verdict === "posted") {
		throw new Error("The PRs context owns review publication; a review worker reports `drafted`.");
	}
	/* `publication` and `headSha` are the two optional keys; the rest is exact. */
	if (
		!isRecord(value) ||
		!exactKeys(
			Object.fromEntries(Object.entries(value).filter(([key]) => key !== "publication" && key !== "headSha")),
			["pr", "verdict", "summary", "event", "findings"],
		)
	) {
		throw new Error("The review report is invalid.");
	}
	if (
		typeof value.pr !== "number" ||
		!Number.isSafeInteger(value.pr) ||
		value.pr < 1 ||
		!REVIEW_WORKER_VERDICTS.includes(value.verdict as never) ||
		!REVIEW_EVENTS.includes(value.event as never) ||
		!(value.publication === undefined || value.publication === "post" || value.publication === "hold") ||
		!Array.isArray(value.findings) ||
		value.findings.length > 100
	) {
		throw new Error("The review report is invalid.");
	}
	if (value.headSha !== undefined && !(typeof value.headSha === "string" && FULL_SHA.test(value.headSha))) {
		throw new Error(`The review report is invalid: headSha must be the full 40-hex SHA you reviewed (got ${JSON.stringify(value.headSha)}).`);
	}
	const findings = value.findings.map((finding) => {
		if (
			!isRecord(finding) ||
			!exactKeys(finding, [
				"severity",
				"title",
				"file",
				"lines",
				"why_it_matters",
				"suggested_fix",
			])
		) {
			throw new Error("The review report is invalid.");
		}
		return decodeFinding(finding);
	});
	return {
		pr: value.pr,
		verdict: value.verdict as ReviewWorkerVerdict,
		summary: boundedProse(value.summary, "review report summary", 4_000),
		event: value.event as ReviewReportInput["event"],
		findings,
		...(value.publication === undefined ? {} : { publication: value.publication }),
		...(value.headSha === undefined ? {} : { headSha: value.headSha.toLowerCase() }),
	};
};

/* What the cadence watches (`poll-cadence.ts`): the facts the board acts on.
   `updatedAt` is deliberately not one of them — every comment on any of the
   market's PRs bumps it, and over a busy team's twenty-odd open PRs that is
   nearly every tick, which held the cadence at thirty seconds all day
   (2026-09-10: ~1,300 gh calls an hour, the account's GraphQL budget). The
   probes that key on updatedAt still see it on the next due tick. */
export const digestFingerprint = (digest: ReviewDigest): string =>
	JSON.stringify(
		digest.prs
			.map((pr) => [
				pr.pr,
				pr.headSha,
				pr.headRefName ?? null,
				pr.baseRefName ?? null,
				pr.isCrossRepository ?? null,
				pr.bucket,
				pr.mergeState,
				/* When the ball last moved, not how long ago: hours tick every minute
				   and would keep the cadence from ever backing off. */
				pr.waitStartAt ?? null,
				pr.ciStatus ?? null,
				pr.authorReasons ?? [],
				pr.requestedReviewers,
				pr.humansAtHead,
				pr.changesRequestedAtHead ?? [],
			])
			.sort((left, right) => Number(left[0]) - Number(right[0])),
	);

type CachedRow = {
	row: BoardRowFacts;
	detailAt: number;
	landingAt: number;
};

type PrsController = ReturnType<typeof createPrsController>;

export const createPrsController = ({
	config = prsConfig(),
	paths = prsPaths(),
	seams = createDefaultPrsSeams(defaultDelegation, config),
}: {
	config?: PrsConfig;
	paths?: PrsPaths;
	seams?: PrsSeams;
}) => {
	const babysitting = createPrBabysitting(`${paths.fixList}.handoffs`);
	let board: PrsBoardState | null = null;
	let boardError: string | null = null;
	let ledger: ReviewLedger | null = null;
	let ledgerError: string | null = null;
	let ledgerSeedingError: string | null = null;
	let fixingError: string | null = null;
	let digestFetch: Extract<DigestFetch, { ok: true }> | null = null;
	let feedError: string | null = null;
	/* Ticket identifier → Linear project, refreshed with the digest; a failed
	   Linear read keeps the last map rather than blanking the project groups. */
	let projects: Record<string, string | null> = {};
	let projection: WorkersProjection = {
		summary: {
			live: 0,
			resting: 0,
			returned: 0,
			pending: 0,
			failed: 0,
			departed: 0,
			archived: 0,
			migratedConversations: 0,
		},
		groups: [],
		workers: [],
		ungrouped: [],
		cleanupFailures: [],
	};
	let fixing: FixingView | null = null;
	let cronParked: boolean | null = null;
	let cronParkingRefusal: string | null = null;
	let wouldReview: { pr: number; type: ReviewType }[] = [];
	let pilotRefusal: string | null = null;
	let budgetNote: string | null = null;
	let ledgerSeeded = false;
	let attentionAll = false;
	const pressedFixRows = new Map<number, DigestPr>();
	const rowCache = new Map<number, CachedRow>();
	/* The market desk's size facts, one read per head (build brief 14); the
	   desk's `refresh { pr }` fills it, the poll never does. */
	const sizes = createPrSizeCache();
	const reviewNotices: Record<string, ReviewNotice> = {};
	const sessionSlots = new Map<string, string>();
	const slotSessions = new Map<string, string>();
	const pendingFixContext = new Map<number, string>();
	/* GitHub's updatedAt as of the last posted-review / re-review probe per PR. */
	const draftProbedAt = new Map<number, string>();
	const reReviewProbedAt = new Map<number, string>();
	/* The cleanup pass's point reads, memoized the same way: a merge, a close
	   and a review each bump updatedAt, so a retained PR unchanged since the
	   last probe cannot have finished. Before this, six `pr view`s and three
	   paginated review lists went out on every due tick. */
	const cleanupOpenAt = new Map<number, string>();
	const cleanupReviews = new Map<number, { updatedAt: string; reviews: PostedReview[] }>();
	/* A PR GitHub answered MERGED/CLOSED for stays so: one read per finished
	   PR, shared by the workspace cleanup and the records pass (F2). */
	const finishedPrStates = new Map<number, "MERGED" | "CLOSED">();
	/** Every caller — button, pilot, or recovery — joins the same PR launch. */
	const reviewLaunches = new Map<number, Promise<{ sessionId: string; slot: string }>>();

	const load = async (): Promise<void> => {
		if (board === null && boardError === null) {
			const loaded = await loadBoardState(paths.board);
			if (loaded.ok) board = loaded.state;
			else boardError = loaded.error;
		}
		if (ledger === null && ledgerError === null) {
			const loaded = loadLedger(paths.ledger);
			if (loaded.ok) ledger = loaded.ledger;
			else ledgerError = loaded.error;
		}
	};

	/* Both files are written only when their bytes changed: every tick ends
	   in save(), and a quiet market must not cost two backups and a sync
	   rename per tick. */
	let savedBoard: string | null = null;
	let savedLedger: string | null = null;
	const saveBoard = async (): Promise<void> => {
		if (board === null) return;
		const bytes = JSON.stringify(board);
		if (bytes === savedBoard) return;
		await saveBoardState(paths.board, board);
		savedBoard = bytes;
	};

	const save = async (): Promise<void> => {
		await saveBoard();
		if (ledger === null) return;
		const bytes = JSON.stringify(ledger);
		if (bytes === savedLedger) return;
		saveLedger(paths.ledger, ledger);
		savedLedger = bytes;
	};

	const requireBoard = (): PrsBoardState => {
		if (board === null) throw new Error(boardError ?? "The prs board state is unavailable.");
		return board;
	};

	const nowIso = (): string => seams.now().toISOString();

	const mine = (login: string): boolean => isLogin(login, config.dev.ghLogin);

	/* The roster projection, indexed once per reconcile: it holds every worker
	   ever kept for restore, so a linear scan per lane, hand and press adds up. */
	let workersBySlot = new Map<string, WorkerSummary>();
	let workersBySession = new Map<string, WorkerSummary>();
	const adoptProjection = (next: WorkersProjection): void => {
		projection = next;
		workersBySlot = new Map(next.workers.map((worker) => [worker.slot, worker]));
		workersBySession = new Map(
			next.workers.flatMap((worker) =>
				worker.sessionId === null ? [] : [[worker.sessionId, worker] as const],
			),
		);
	};
	const workerForSession = (sessionId: string): WorkerSummary | undefined =>
		workersBySession.get(sessionId);
	const slotForSession = (sessionId: string): string | undefined =>
		sessionSlots.get(sessionId) ?? workerForSession(sessionId)?.slot;

	const workerForSlot = (slot: string): WorkerSummary | undefined => workersBySlot.get(slot);
	const rememberSession = (sessionId: string, slot: string): void => {
		sessionSlots.set(sessionId, slot);
		slotSessions.set(slot, sessionId);
	};

	const sessionForSlot = (slot: string): string | null => {
		const projected = workerForSlot(slot)?.sessionId ?? null;
		if (projected !== null) {
			rememberSession(projected, slot);
			return projected;
		}
		return slotSessions.get(slot) ?? null;
	};

	const clearReviewRun = (pr: number, review: ReviewRun): boolean => {
		const cleared = clearReview(requireBoard().reviews, pr, review);
		if (!cleared || !isActiveReview(review)) return cleared;
		const sessionId = slotSessions.get(review.worker);
		if (sessionId !== undefined && sessionSlots.get(sessionId) === review.worker) {
			sessionSlots.delete(sessionId);
		}
		slotSessions.delete(review.worker);
		return true;
	};

	const rememberWorkspace = (pr: number, pool: PrWorkspace["pool"], slot: string, checkout: string, startedAt = nowIso(), renewed = false): void => {
		const key = `${pool}:${slot}`;
		const workspaces = requireBoard().workspaces;
		workspaces[key] ??= { pr, pool, slot, checkout, startedAt, sessions: [] };
		if (renewed) workspaces[key]!.startedAt = startedAt;
	};

	const assertWorkspaceReady = (pr: number): void => {
		if (Object.values(requireBoard().workspaces).some((workspace) => workspace.pr === pr && workspace.cleanup)) {
			throw new Error("This PR's previous workspace is still being cleaned up.");
		}
	};

	const previousConversation = (pr: number): { conversation: PrConversation; worker: WorkerSummary } | undefined => {
		const state = requireBoard();
		const key = String(pr);
		const hand = state.hands[key];
		if (Object.values(state.workspaces).some((workspace) => workspace.pr === pr && workspace.cleanup)) return undefined;
		const saved = state.conversations[key] ?? (hand?.worker && hand.sessionId
			? { ...hand, slot: hand.worker, sessionId: hand.sessionId }
			: undefined);
		if (saved === undefined) return undefined;
		const worker = workerForSlot(saved.slot);
		/* A session that is still there is a resume candidate whatever it
		   did last — returned, resting, or failed (B1.d, Y1.2): the relaunch's
		   reason promises the checkout may hold partial work, so it must open
		   that checkout, not a replacement clone beside it. Only a session
		   that is gone (departed, archived) leaves the checkout behind. */
		if (worker?.sessionId == null || worker.state === "departed" || worker.state === "archived") return undefined;
		return { conversation: { ...saved, sessionId: worker.sessionId }, worker };
	};

	const rememberConversation = (pr: number, worker: { sessionId: string; slot: string }, checkout: string, checkoutOwner?: "workers"): void => {
		const previous = requireBoard().conversations[String(pr)];
		const owner = checkoutOwner ?? (previous?.checkout === checkout ? previous.checkoutOwner : undefined);
		requireBoard().conversations[String(pr)] = { ...worker, checkout, startedAt: nowIso(), ...(owner ? { checkoutOwner: owner } : {}) };
		rememberSession(worker.sessionId, worker.slot);
		for (const workspace of Object.values(requireBoard().workspaces)) {
			if (workspace.checkout === checkout && !workspace.sessions.includes(worker.sessionId)) workspace.sessions.push(worker.sessionId);
		}
	};

	const fixWorkspaceSlots = new Map<string, string>();
	const continueWorker = (tend: PrsTend, id: string, body: string, revive: boolean): Promise<void> =>
		sendSessionContinuation({
			send: (input) => seams.send(tend, input.id, input.body),
			revive: (sessionId) => seams.revive(tend, sessionId),
		}, { id, body, revive });

	/** Brian's words to a worker that already exists (B4): a LIVE one hears
	 *  them as a follow-up prompt — pi folds it in when the turn settles; mail
	 *  it would read only on an inbox check — and a resting one is mailed and
	 *  woken, the proven resume path. */
	const deliverToWorker = (tend: PrsTend, worker: { sessionId: string; state: WorkerSummary["state"] }, body: string): Promise<void> =>
		worker.state === "running" || worker.state === "pending"
			? seams.prompt(tend, worker.sessionId, body, "followUp")
			: continueWorker(tend, worker.sessionId, body, true);

	/** Brian's words for the fold about to launch at `headSha` (Y1.3): the
	 *  records bound to that head (or to none — older boards). Records bound
	 *  to another head are dropped from the board here: the PR moved on since
	 *  he gave them, and his own press re-supplies. The caller saves. */
	const instructionsBrief = (pr: number, headSha: string): string | undefined => {
		const state = requireBoard();
		const key = String(pr);
		const records = state.instructions[key] ?? [];
		const standing = records.filter((record) => record.headSha === undefined || record.headSha.toLowerCase() === headSha.toLowerCase());
		if (standing.length !== records.length) {
			if (standing.length === 0) delete state.instructions[key];
			else state.instructions[key] = standing;
		}
		if (standing.length === 0) return undefined;
		return ["Brian's instructions for this pull request, in his words (they stand for every fold of this lane at this head):", ...standing.map((record) => `- ${record.text}`)].join("\n");
	};

	const rememberInstruction = (pr: number, text: string, headSha: string): void => {
		const state = requireBoard();
		state.instructions[String(pr)] = [...(state.instructions[String(pr)] ?? []), { at: nowIso(), text, headSha }];
	};

	/** The lane states after which no fold of that lane launches again on its
	 *  own (Y1.3): Brian's words for it have nothing left to ride. A lane
	 *  waiting on him — needs-brian, disagreement — is not over: his answer
	 *  relaunches a fold at the same head, and that fold should hear them. */
	const SETTLED_LANE_STATES: ReadonlySet<FixingView["lanes"][number]["state"]> = new Set(["complete", "failed", "refused", "stopped", "stop-unanswered"]);

	/** PR → why its pressed diagnosis launched nothing this tick (Y1.1),
	 *  reported by the fixing pass; settled right after it. */
	const nothingLaunched = new Map<number, string>();

	/** Where Brian's words go once the fixing pass has run (Y1.1, Y1.3): the
	 *  words a press stored for a lane that never came — the diagnosis cut no
	 *  folds — are handed to a conversation on the PR now, the way the
	 *  composer used to send them, so they land within the tick instead of
	 *  sitting in board.instructions unheard; and the records of a lane that
	 *  settled are cleared, so the next automatic lane on that PR does not
	 *  re-hear them. A lane still running or queued keeps them for its folds.
	 *  Only records from before the pass began are judged: a press that landed
	 *  while the pass ran has its diagnosis on the next one, and its words
	 *  must not be cleared against the lane that press is about to replace. */
	const settleInstructions = async (tend: PrsTend, ctx: PrsContext, view: FixingView, passStartedAt: string): Promise<void> => {
		const state = requireBoard();
		const passStart = Date.parse(passStartedAt);
		let changed = false;
		for (const [key, records] of Object.entries(state.instructions)) {
			const pr = Number(key);
			const judged = records.filter((record) => Date.parse(record.at) <= passStart);
			if (judged.length === 0) continue;
			const settle = (): void => {
				const kept = records.filter((record) => !judged.includes(record));
				if (kept.length === 0) delete state.instructions[key];
				else state.instructions[key] = kept;
				changed = true;
			};
			const reason = nothingLaunched.get(pr);
			if (reason !== undefined) {
				try {
					await talk(tend, ctx, { pr, message: judged.map((record) => record.text).join("\n\n") });
					settle();
				} catch (error) {
					/* The hand refused too: the words stay on the board for his
					   next Fix press, and the strip says why nothing launched. */
					fixingError = `PR #${pr}: Fix found ${reason}; its words could not be handed to a conversation either: ${messageOf(error)}`;
				}
				continue;
			}
			const lane = view.lanes.find((candidate) => candidate.pr === pr);
			if (lane !== undefined && SETTLED_LANE_STATES.has(lane.state)) settle();
		}
		nothingLaunched.clear();
		if (changed) await save();
	};

	const fixingDependencies = (tend: PrsTend, ctx: PrsContext) => ({
		devLogin: config.dev.ghLogin,
		now: nowIso,
		workspaceRepo: config.workspaceRepo,
		readDiagnosis: (pr: number) => seams.readDiagnosis(tend, pr),
		readPullRequestState: (pr: number) => seams.readPullRequestState(tend, pr),
		prepareWorkspace: async (input: {
			pr: number;
			slot: string;
			repository: ManagedRepository;
			branch: string;
			spareBranch: string;
			isCrossRepository: boolean;
		}) => {
			assertWorkspaceReady(input.pr);
			const previous = previousConversation(input.pr);
			if (previous !== undefined) return Promise.resolve({ checkout: previous.conversation.checkout });
			const saved = requireBoard().conversations[String(input.pr)];
			const slot = saved === undefined ? input.slot : deterministicSlot(`${input.slot}\nreplacement-for\n${saved.sessionId}`);
			fixWorkspaceSlots.set(input.slot, slot);
			const workspace = await seams.prepareFixWorkspace(tend, { ...input, slot });
			rememberWorkspace(input.pr, "fix", slot, workspace.checkout, nowIso(), true);
			await save();
			return workspace;
		},
		canReuseCheckout: (pr: number, checkout: string) => previousConversation(pr)?.conversation.checkout === checkout,
		nothingToLaunch: (pr: number, reason: string) => {
			nothingLaunched.set(pr, reason);
		},
		workerAvailable: (pr: number) => {
			if (babysitting.reserved(pr)) return false;
			const previous = previousConversation(pr);
			return previous === undefined || (previous.worker.state !== "running" && previous.worker.state !== "pending");
		},
		discardWorkspace: (slot: string) => seams.removeFixWorkspace(tend, fixWorkspaceSlots.get(slot) ?? slot),
		spawnWorker: async (input: {
			beforeResume(worker: { sessionId: string; slot: string }): void;
			pr: number;
			role: "background";
			goal: string;
			workspace: { mode: "attached"; cwd: string };
			model: string;
			origin: { kind: "context"; contextId: "prs"; goal: string };
			headSha: string;
		}) => {
			const pending = pendingFixContext.get(input.pr);
			const records = requireBoard().answers[String(input.pr)] ?? [];
			const durable = (pending === undefined ? records : records.slice(0, -1))
				.map(
					(record) =>
						`${record.kind === "answer" ? "Brian answered" : "Brian skipped"} ${JSON.stringify(record.question)}: ${record.answer}`,
				)
				.join("\n");
			/* Brian's own words ride every fold of the lane at the head he gave
			   them (B4, Y1.3): the press that carried them, and each relaunch
			   after; a fold at a newer head drops them. */
			const instructions = instructionsBrief(input.pr, input.headSha);
			const appendix = [instructions, durable, pending].filter((part): part is string => part !== undefined && part !== "").join("\n\n");
			const goal = appendix === "" ? input.goal : `${input.goal}\n\n${appendix}`;
			const previous = previousConversation(input.pr);
			if (previous !== undefined) {
				if (previous.worker.state === "running" || previous.worker.state === "pending") {
					throw new Error("This PR's session is already working.");
				}
				if (previous.conversation.checkout !== input.workspace.cwd) {
					throw new Error("This PR's session checkout changed before continuation.");
				}
				const resumed = { sessionId: previous.conversation.sessionId, slot: previous.conversation.slot };
				input.beforeResume(resumed);
				rememberConversation(input.pr, resumed, input.workspace.cwd);
				await save();
				await continueWorker(tend, resumed.sessionId, `Continue this PR in the existing checkout. Refresh GitHub state; the assignment below replaces your previous completed assignment.\n\n${goal}`, true);
				pendingFixContext.delete(input.pr);
				return resumed;
			}
			const delegated = await seams.delegate(tend, ctx, {
				role: input.role,
				goal,
				workspace: input.workspace,
				model: input.model,
				origin: input.origin,
			});
			pendingFixContext.delete(input.pr);
			rememberConversation(input.pr, delegated, input.workspace.cwd);
			await save();
			return delegated;
		},
		workerState: async (sessionId: string): Promise<"running" | "returned" | "missing"> => {
			const worker = workerForSession(sessionId);
			if (worker === undefined || worker.state === "departed" || worker.state === "archived") return "missing";
			return worker.state === "running" || worker.state === "pending" ? "running" : "returned";
		},
		workerActivityAt: (slot: string, since: string) => seams.workerActivityAt(slot, since),
		dismissWorker: async (sessionId: string) => {
			await seams.dismiss(tend, ctx, { sessionId });
		},
		verifyReport: (input: FixVerificationInput) => seams.verifyFixReport(tend, input),
		performAction: (input: { pr: number; headSha: string; action: PrWorkAction }) =>
			seams.performFixAction(tend, input),
		interruptWorker: (sessionId: string) => seams.kill(tend, sessionId),
		continueWorker: (sessionId: string, body: string) => continueWorker(tend, sessionId, body, true),
	});

	const reviewPr = (pr: number): DigestPr => {
		const found = digestFetch?.digest.prs.find((candidate) => candidate.pr === pr);
		if (found === undefined) throw new Error(`Pull request #${pr} is not on the current board.`);
		return found;
	};

	/** The market read must be fresh for anything autonomy does with a row. */
	const assertFresh = (): void => {
		if (digestFetch === null) throw new Error("GitHub has not answered yet.");
		const age = digestAgeMs(digestFetch.digest, seams.now().getTime());
		if (age > STALE_FEED_MS) {
			throw new Error(`GitHub last answered ${Math.round(age / 60_000)}m ago — refresh before acting.`);
		}
	};

	/* The row a user press acts on. A fresh market answers from its rows as
	   ever; a stale or missing one no longer refuses Brian — the pressed PR is
	   read from GitHub directly (Brian's ruling, 2026-08-19). Autonomy never
	   takes this path: the pilot and the requeue assert freshness themselves. */
	const prForPress = async (tend: PrsTend, prNumber: number): Promise<DigestPr> => {
		if (
			digestFetch !== null &&
			digestAgeMs(digestFetch.digest, seams.now().getTime()) <= STALE_FEED_MS
		) {
			/* A fresh feed that no longer lists the PR is not a refusal either:
			   #3129 fell off the digest while its lane still held it, and Fix
			   again answered "not on the current board" (2026-08-27). The
			   pressed PR is read directly, as it is when the feed is stale. */
			const pr = digestFetch.digest.prs.find((candidate) => candidate.pr === prNumber);
			if (pr !== undefined) return pr;
		}
		return seams.readDirectRow(tend, prNumber);
	};

	const assertOpenForWork = async (tend: PrsTend, pr: number): Promise<void> => {
		const reason = closedPrReason(pr, await seams.readPullRequestState(tend, pr));
		if (reason !== null) throw new Error(reason);
	};

	const detailForAction = async (tend: PrsTend, pr: DigestPr): Promise<PrDetail> => {
		const cached = rowCache.get(pr.pr);
		if (
			cached !== undefined &&
			cached.row.detail !== null &&
			cached.row.pr.headSha === pr.headSha &&
			seams.now().getTime() - cached.detailAt < DETAIL_FRESHNESS_MS
		) {
			return cached.row.detail;
		}
		return seams.readDetail(tend, pr);
	};

	const countAttemptSpend = (type: ReviewType, startedAt: string): void => {
		if (ledger === null) throw new Error(ledgerError ?? "The review ledger is unavailable.");
		const day = dayKeyFor(new Date(startedAt), config.dayTimezone);
		const key = dayCountKey(day, type);
		ledger.dayCounts[key] = (ledger.dayCounts[key] ?? 0) + 1;
	};

	const recordReviewFailure = (pr: number, headSha: string, reason: string): void => {
		if (ledger === null) return;
		const failureClass = classifyFailure(reason);
		ledger.backoff[String(pr)] = nextReviewBackoff(
			ledger.backoff[String(pr)],
			failureClass,
			headSha,
			seams.now(),
		);
		if (failureClass === "provider") {
			const until = providerCooldownAfter(seams.now());
			if (ledger.providerCooldownUntil === null || until > ledger.providerCooldownUntil) {
				ledger.providerCooldownUntil = until;
			}
		}
	};

	const settleReview = (
		pr: number,
		review: ActiveReview | LaunchingReview | ReviewDraft,
		status: LedgerEntry["status"],
		reviewedSha?: string,
		lastVerdict?: LedgerEntry["lastVerdict"],
	): void => {
		if (ledger === null) return;
		const prior = ledger.reviews[String(pr)];
		ledger.reviews[String(pr)] = {
			lastReviewedSha: reviewedSha ?? prior?.lastReviewedSha ?? null,
			headSha: review.headSha,
			attempt: review.attempt,
			status,
			type: review.type,
			slot: "worker" in review ? review.worker : "slot" in review ? review.slot : null,
			startedAt: review.startedAt,
			...((lastVerdict ?? prior?.lastVerdict) === undefined
				? {}
				: { lastVerdict: (lastVerdict ?? prior?.lastVerdict)! }),
			closedAt: nowIso(),
		};
		if (status !== "failed") delete ledger.backoff[String(pr)];
	};

	const adoptLaunchingReview = async (
		tend: PrsTend,
		pr: number,
		launch: DelegatingReview,
		worker: { slot: string; sessionId: string | null },
		publish: boolean,
		/** The attempt already spent its slot: a fresh delegate replacing a
		 *  resumed session whose wake was refused (Y1.4). */
		spent = false,
	): Promise<void> => {
		const state = requireBoard();
		activateReview(state.reviews, pr, launch, worker.slot);
		state.clones[String(pr)] = {
			workspace: launch.workspace,
			checkout: launch.checkout,
		};
		if (worker.sessionId !== null) rememberConversation(pr, { sessionId: worker.sessionId, slot: worker.slot }, launch.checkout);
		if (!spent) countAttemptSpend(launch.type, launch.startedAt);
		if (ledger !== null) delete ledger.backoff[String(pr)];
		await save();
		if (publish) await draw(tend);
	};

	const launchReviewAttempt = async (
		tend: PrsTend,
		ctx: PrsContext,
		input: {
			pr: DigestPr;
			type: ReviewType;
			mode: ReviewMode;
			attempt: number;
			automatic?: boolean;
			readCurrentHead?: boolean;
			stoppedReason?: string;
			/** Brian's words from the desk composer, when the press carried any. */
			focus?: string;
		},
	): Promise<{ sessionId: string; slot: string }> => {
		/* Callers vet the row: the pilot and the requeue assert feed freshness
		   (autonomy stays hard-gated), a user press arrives via prForPress. */
		if (ledger === null) throw new Error(ledgerError ?? "The review ledger is unavailable.");
		const state = requireBoard();
		assertWorkspaceReady(input.pr.pr);
		if (input.automatic === true) {
			const need = await seams.readReviewNeed(tend, input.pr.pr, input.type);
			if (!need.needs) {
				throw new Error(`Review not started: ${need.reason}.`);
			}
		}
		await assertOpenForWork(tend, input.pr.pr);
		const starting = claimReview(state.reviews, input.pr.pr, {
			mode: input.mode,
			type: input.type,
			headSha: input.pr.headSha,
			attempt: input.attempt,
			...(input.automatic === true ? { automatic: true as const } : {}),
			startedAt: nowIso(),
			...(input.stoppedReason === undefined
				? {}
				: { stoppedReason: input.stoppedReason }),
		});
		let workspace: PreparedReviewWorkspace | undefined;
		let launch: StartingReview | DelegatingReview = starting;
		let delegationStarted = false;
		/* A resumed session whose wake was refused already spent the attempt. */
		let spent = false;
		try {
			await saveBoard();
			await draw(tend);
			let pullRequest = input.pr;
			if (input.readCurrentHead === true) {
				const headSha = await seams.readHead(tend, input.pr.pr);
				if (headSha !== starting.headSha) {
					starting.headSha = headSha;
					pullRequest = { ...input.pr, headSha };
					await saveBoard();
				}
			}
			delete reviewNotices[String(input.pr.pr)];
			const detail = await detailForAction(tend, pullRequest);
			workspace = await seams.prepareReviewWorkspace(tend, pullRequest, detail);
			rememberWorkspace(input.pr.pr, "review", workspace.slot, workspace.checkout, starting.startedAt, true);
			launch = prepareReview(state.reviews, input.pr.pr, starting, workspace);
			await saveBoard();
			const goal = reviewAssignment({
				repository: config.repository,
				pr: input.pr.pr,
				type: input.type,
				headSha: pullRequest.headSha,
				headRefName: detail.headRefName ?? pullRequest.headRefName,
				mode: input.mode,
				...(input.focus === undefined ? {} : { focus: input.focus }),
			});
			/* Re-review resumes the session that already read the PR (B5) —
			   the fixing side's dance (spawnWorker): the PR's remembered
			   conversation, in this same checkout, not working right now. Its
			   slot becomes the lane's worker; the wake carries what moved since
			   the head it last covered. An archived, departed or foreign
			   (hand-checkout) session falls through to a fresh delegate. */
			const previous = previousConversation(input.pr.pr);
			if (
				previous !== undefined &&
				previous.conversation.checkout === workspace.checkout &&
				previous.worker.state !== "running" &&
				previous.worker.state !== "pending"
			) {
				const previousHead = ledger.reviews[String(input.pr.pr)]?.lastReviewedSha ?? null;
				const changes =
					previousHead === null || previousHead === pullRequest.headSha
						? null
						: await seams.readCompare(tend, previousHead, pullRequest.headSha).catch(() => null);
				const resumed = { sessionId: previous.conversation.sessionId, slot: previous.conversation.slot };
				delegationStarted = true;
				await adoptLaunchingReview(tend, input.pr.pr, launch, resumed, true);
				try {
					await continueWorker(
						tend,
						resumed.sessionId,
						reviewResumeBrief({ goal, previousHead, headSha: pullRequest.headSha, changes }),
						true,
					);
					return resumed;
				} catch (error) {
					/* The wake was refused (Y1.4) — the session is gone or pi would
					   not revive it. The lane returns to its delegating phase and a
					   fresh reviewer takes it in the same checkout; the refused
					   session keeps its mail, and the attempt is spent once. */
					reviewNotices[String(input.pr.pr)] = { kind: "retryable", reason: `The prior review session could not be woken (${messageOf(error)}); a fresh reviewer took the lane.` };
					state.reviews[String(input.pr.pr)] = launch;
					spent = true;
				}
			}
			delegationStarted = true;
			const delegated = await seams.delegate(tend, ctx, {
				role: "background",
				goal,
				model: config.reviewModel,
				origin: { kind: "context", contextId: PRS_NAMESPACE, goal: `PR #${input.pr.pr}` },
				workspace: { mode: "attached", cwd: workspace.checkout },
			});
			await adoptLaunchingReview(tend, input.pr.pr, launch, delegated, true, spent);
			return delegated;
		} catch (error) {
			const reason = messageOf(error);
			/* A lost delegation reply is indistinguishable from a spawned Worker.
			   The durable intent and next activation's roster join own that outcome. */
			if (!delegationStarted) {
				if (workspace !== undefined) {
					await seams.removeReviewWorkspace(tend, workspace.slot).catch(() => {});
				}
				if (clearReviewRun(input.pr.pr, launch)) {
					await saveBoard();
					await draw(tend);
				}
				if (input.automatic === true) {
					recordReviewFailure(input.pr.pr, launch.headSha, reason);
					await save();
				}
			}
			throw error;
		}
	};

	const joinReviewLaunch = (
		pr: number,
		start: () => Promise<{ sessionId: string; slot: string }>,
	): Promise<{ sessionId: string; slot: string }> => {
		const existing = reviewLaunches.get(pr);
		if (existing !== undefined) return existing;
		let launched!: Promise<{ sessionId: string; slot: string }>;
		launched = start().finally(() => {
			if (reviewLaunches.get(pr) === launched) {
				reviewLaunches.delete(pr);
			}
		});
		reviewLaunches.set(pr, launched);
		return launched;
	};

	const launchReview = (
		tend: PrsTend,
		ctx: PrsContext,
		input: {
			pr: DigestPr;
			type: ReviewType;
			mode: ReviewMode;
			attempt: number;
			automatic?: boolean;
			stoppedReason?: string;
		},
	): Promise<{ sessionId: string; slot: string }> =>
		joinReviewLaunch(input.pr.pr, () => launchReviewAttempt(tend, ctx, input));

	const dismissReviewWorker = async (
		tend: PrsTend,
		ctx: PrsContext,
		review: ActiveReview,
	): Promise<void> => {
		const sessionId = sessionForSlot(review.worker);
		if (sessionId !== null) await seams.dismiss(tend, ctx, { sessionId });
		else await seams.dismiss(tend, ctx, { slot: review.worker });
		for (const [pr, conversation] of Object.entries(requireBoard().conversations)) {
			if (conversation.slot === review.worker) delete requireBoard().conversations[pr];
		}
	};

	const markFailed = async (
		tend: PrsTend,
		pr: number,
		review: ActiveReview,
		reason: string,
	): Promise<void> => {
		recordReviewFailure(pr, review.headSha, reason);
		settleReview(pr, review, "failed");
		const prior = requireBoard().reports[String(pr)];
		requireBoard().reports[String(pr)] = {
			pr,
			verdict: "blocked",
			summary: reason,
			...(prior?.event === undefined ? {} : { event: prior.event }),
			...(prior?.findings === undefined ? {} : { findings: prior.findings }),
			reportedAt: nowIso(),
			slot: review.worker,
		};
		await save();
	};

	const requeueReview = async (
		tend: PrsTend,
		ctx: PrsContext,
		pr: number,
		review: ActiveReview,
		reason: string,
	): Promise<void> => {
		if (review.attempt + 1 > config.maxAttempts) {
			await markFailed(tend, pr, review, `${reason} after one relaunch`);
			return;
		}
		const pullRequest = reviewPr(pr);
		clearReviewRun(pr, review);
		try {
			if (cronParkingRefusal !== null) throw new Error(cronParkingRefusal);
			await launchReview(tend, ctx, {
				pr: pullRequest,
				type: review.type,
				mode: review.mode,
				attempt: review.attempt + 1,
				...(review.automatic === true ? { automatic: true } : {}),
				stoppedReason: reason,
			});
		} catch (error) {
			if (requireBoard().reviews[String(pr)] !== undefined) return;
			requireBoard().reviews[String(pr)] = review;
			await markFailed(
				tend,
				pr,
				review,
				`${reason}; relaunch refused: ${messageOf(error)}`,
			);
		}
	};

	const liveReviewWorker = (pr: number): WorkerSummary | undefined =>
		projection.workers.find(
			(worker) =>
				worker.state !== "departed" &&
				worker.state !== "archived" &&
				worker.origin.kind === "context" &&
				worker.origin.contextId === PRS_NAMESPACE &&
				worker.origin.goal === `PR #${pr}`,
		);

	const reconcileLaunchingReviews = async (
		tend: PrsTend,
		ctx: PrsContext,
	): Promise<void> => {
		const state = requireBoard();
		for (const [key, launch] of launchingReviewEntries({ ...state.reviews })) {
			const pr = Number(key);
			/* A durable run owned by this controller is not crash recovery. */
			if (reviewLaunches.has(pr)) continue;
			const worker = liveReviewWorker(pr);
			/* The roster writes intent before spawning. A matching sessionless entry
			   is still crossing that boundary, so this tick must not replace it. */
			if (launch.phase === "delegating" && worker?.sessionId === null) continue;
			if (launch.phase === "delegating" && worker !== undefined) {
				await adoptLaunchingReview(tend, pr, launch, worker, false);
				continue;
			}
			/* Requeue needs the current market facts. A first activation without a
			   digest keeps the intent fail-closed until a due tick can recover it. */
			if (digestFetch === null) continue;

			const reason =
				launch.phase === "starting"
					? "review start interrupted before delegation"
					: "worker missing after a persisted launch";
			if (launch.phase === "delegating") countAttemptSpend(launch.type, launch.startedAt);
			clearReviewRun(pr, launch);
			delete state.clones[key];
			if (launch.phase === "delegating") {
				await seams.removeReviewWorkspace(tend, launch.workspace).catch(() => {});
			}

			const nextAttempt = launch.phase === "starting" ? launch.attempt : launch.attempt + 1;
			if (nextAttempt > config.maxAttempts) {
				settleReview(pr, launch, "failed");
				reviewNotices[key] = {
					kind: "retryable",
					reason: `${reason} after one relaunch`,
				};
				await save();
				continue;
			}
			try {
				if (cronParkingRefusal !== null) throw new Error(cronParkingRefusal);
				const row = reviewPr(pr);
				assertFresh();
				await launchReview(tend, ctx, {
					pr: row,
					type: launch.type,
					mode: launch.mode,
					attempt: nextAttempt,
					...(launch.automatic === true ? { automatic: true } : {}),
					stoppedReason: reason,
				});
			} catch (error) {
				/* A new intent or active lane means delegation crossed its unknown-outcome
				   boundary. With neither, the relaunch definitively refused. */
				if (state.reviews[key] !== undefined) continue;
				settleReview(pr, launch, "failed");
				reviewNotices[key] = {
					kind: "retryable",
					reason: `${reason}; relaunch refused: ${messageOf(error)}`,
				};
				await save();
			}
		}
	};

	const settleReturnedReview = async (
		tend: PrsTend,
		ctx: PrsContext,
		pr: number,
		review: ActiveReview,
	): Promise<void> => {
		const state = requireBoard();
		const report = state.reports[String(pr)];
		const draft = state.drafts[String(pr)];

		if (review.mode !== "auto-post") {
			/* The run's identity is slot · attempt · startedAt — not the head:
			   the draft pins the head the lane reviewed, which a stale launch
			   head need not equal (B3.a). */
			if (
				draft !== undefined &&
				draft.slot === review.worker &&
				draft.attempt === review.attempt &&
				draft.startedAt === review.startedAt
			) {
				/* Retain the returned conversation; Post or Discard settles the draft. */
				/* Nothing is settled yet, so the ledger records nothing: the draft
				   in `board.drafts` IS the awaiting-decision state, and Post or
				   Discard is what settles it. */
				clearReviewRun(pr, review);
				await save();
				return;
			}
			if (ledger?.reviews[String(pr)]?.status === "done") {
				clearReviewRun(pr, review);
				await cleanupReviewClone(tend, pr);
				await save();
				return;
			}
			if (report?.verdict === "blocked") {
				await markFailed(tend, pr, review, report.summary);
				return;
			}
			await dismissReviewWorker(tend, ctx, review);
			await requeueReview(tend, ctx, pr, review, "returned without a review draft");
			return;
		}

		/* Auto-post publication is context-owned. Once `report(drafted)` has
		   passed the head check and the context has posted it, the
		   worker's return only closes the lane; a second GitHub probe must not
		   turn that completed handoff into a missing-review relaunch. */
		if (
			ledger?.reviews[String(pr)]?.status === "done" &&
			report?.verdict === "posted"
		) {
			clearReviewRun(pr, review);
			await cleanupReviewClone(tend, pr);
			await save();
			return;
		}

		const posted = await seams.findPostedReview(
			tend,
			pr,
			config.dev.ghLogin,
			review.startedAt,
		);
		if (posted !== null) {
			await seams.enforceBanner(tend, pr, posted, config.dev.ghLogin);
			settleReview(
				pr,
				review,
				"done",
				posted.commitId ?? review.headSha,
				postedVerdict(posted),
			);
			state.reports[String(pr)] = {
				pr,
				verdict: "posted",
				summary: report?.summary ?? `review ${posted.state.toLowerCase()} on GitHub`,
				event: postedEvent(posted),
				reportedAt: posted.submittedAt,
				slot: review.worker,
			};
			await save();
			return;
		}

		if (report?.verdict === "blocked") {
			await markFailed(tend, pr, review, report.summary);
			return;
		}
		await dismissReviewWorker(tend, ctx, review);
		await requeueReview(tend, ctx, pr, review, "returned without posting a banner review");
	};

	const killAndRequeue = async (
		tend: PrsTend,
		ctx: PrsContext,
		pr: number,
		review: ActiveReview,
		reason: string,
	): Promise<void> => {
		review.stoppedReason = reason;
		try {
			await seams.stopTree(tend, ctx, { root: review.worker });
		} catch {
			await dismissReviewWorker(tend, ctx, review).catch(() => {});
		}
		await requeueReview(tend, ctx, pr, review, reason);
	};

	const supersedeReview = async (
		tend: PrsTend,
		ctx: PrsContext,
		pr: number,
		review: ActiveReview,
		reason: string,
	): Promise<void> => {
		try {
			await seams.stopTree(tend, ctx, { root: review.worker });
		} catch {
			await dismissReviewWorker(tend, ctx, review).catch(() => {});
		}
		settleReview(pr, review, "superseded");
		clearReviewRun(pr, review);
		delete requireBoard().reports[String(pr)];
		reviewNotices[String(pr)] = { kind: "retryable", reason: `Review stopped: ${reason}.` };
		await cleanupReviewClone(tend, pr);
		await save();
	};

	const postedEvent = (review: PostedReview): ReviewDraft["event"] => reviewEventOf(review.state);
	const postedVerdict = (review: PostedReview): LedgerEntry["lastVerdict"] =>
		ledgerVerdictOf(review.state);

	/** A preview draft is only a local projection. If Brian posted a review
	 * directly on GitHub, GitHub wins and the local awaiting-decision state is
	 * settled on the next due observation. Manual reviews are not
	 * rewritten with the automation banner. */
	const reconcilePostedDrafts = async (tend: PrsTend): Promise<void> => {
		const state = requireBoard();
		if (ledger === null) return;
		let changed = false;
		for (const draft of Object.values({ ...state.drafts })) {
			/* GitHub bumps updatedAt when a review lands, so a PR unchanged since
			   the last probe cannot have grown one — skip the paginated read. */
			const updatedAt = digestFetch?.digest.prs.find((pr) => pr.pr === draft.pr)?.updatedAt;
			if (updatedAt !== undefined && draftProbedAt.get(draft.pr) === updatedAt) continue;
			let posted: PostedReview | null;
			try {
				posted = await seams.findPostedReview(
					tend,
					draft.pr,
					config.dev.ghLogin,
					draft.startedAt,
				);
			} catch {
				/* A failed source read leaves the local projection untouched. The
				   next due tick retries; it never turns uncertainty into deletion. */
				continue;
			}
			if (updatedAt !== undefined) draftProbedAt.set(draft.pr, updatedAt);
			if (posted === null) continue;

			settleReview(
				draft.pr,
				draft,
				"done",
				posted.commitId ?? draft.headSha,
				postedVerdict(posted),
			);
			delete state.drafts[String(draft.pr)];
			state.reports[String(draft.pr)] = {
				pr: draft.pr,
				verdict: "posted",
				summary: draft.summary,
				event: postedEvent(posted),
				reportedAt: posted.submittedAt,
				slot: draft.slot,
			};
			if (state.reviews[String(draft.pr)] === undefined) {
				await cleanupReviewClone(tend, draft.pr);
			}
			changed = true;
		}
		if (changed) await save();
	};

	/** `due` marks a cadence tick: the GitHub re-check of whether an automatic
	 *  review is still needed runs then, never on a pointer-driven observe. */
	const monitorReviews = async (
		tend: PrsTend,
		ctx: PrsContext,
		due: boolean,
	): Promise<void> => {
		const state = requireBoard();
		const now = seams.now().getTime();
		let activeStateChanged = false;
		for (const [key, review] of activeReviewEntries({ ...state.reviews })) {
			const pr = Number(key);
			if (Object.values(state.workspaces).some((workspace) => workspace.pr === pr && workspace.cleanup)) continue;
			const worker = workerForSlot(review.worker);
			const presence = missingWorkerVerdict(worker !== undefined, review.missingSince, now);
			if (presence.kind === "missing") {
				if (review.missingSince !== presence.missingSince) {
					review.missingSince = presence.missingSince;
					activeStateChanged = true;
				}
				continue;
			}
			if (presence.kind === "crashed") {
				await killAndRequeue(
					tend,
					ctx,
					pr,
					review,
					`worker missing from roster for ${MISSING_WORKER_GRACE_MS / 60_000}m`,
				);
				continue;
			}
			if (review.missingSince !== undefined) {
				delete review.missingSince;
				activeStateChanged = true;
			}
			/* A session-origin sub-lane has no ActiveReview and therefore never enters
			   this loop. Its supervisor owns it; no banner probe, requeue or kill is
			   inferred for it here. */
			if (worker?.state === "returned" || worker?.state === "resting") {
				await settleReturnedReview(tend, ctx, pr, review);
				continue;
			}
			if (worker?.state !== "running" && worker?.state !== "pending") continue;

			if (due && review.automatic === true) {
				try {
					const need = await seams.readReviewNeed(tend, pr, review.type);
					if (!need.needs) {
						await supersedeReview(tend, ctx, pr, review, need.reason);
						continue;
					}
				} catch (error) {
					reviewNotices[String(pr)] = {
						kind: "retryable",
						reason: `Tend couldn't re-check whether review is still needed; the worker is still running. ${messageOf(error)}`,
					};
				}
			}

			const age = now - Date.parse(review.startedAt);
			const activity = await seams.workerActivityAt(review.worker, review.startedAt);
			const quiet = now - activity;
			if (age > config.ceilingMinutes * 60_000) {
				await killAndRequeue(tend, ctx, pr, review, `exceeded the ${config.ceilingMinutes}m ceiling`);
				continue;
			}
			if (quiet > config.stallMinutes * 60_000) {
				await killAndRequeue(tend, ctx, pr, review, `stalled for ${Math.round(quiet / 60_000)}m`);
			}
		}

		if (activeStateChanged) await save();
	};

	/* The rows whose detail tier is read: Brian's, the ones under a review or
	   a watch, and the market's ready ones — the tick's rule and the desk's. */
	const needsDetail = (pr: DigestPr): boolean =>
		mine(pr.author) ||
		requireBoard().reviews[String(pr.pr)] !== undefined ||
		(fixing?.listed ?? []).includes(pr.pr) ||
		pr.bucket === "ready";

	/* The queue's memory (B2.c): the board keeps the first read that saw one
	   of Brian's PRs queued, durably, and the landing facts carry it so
	   `landingStateOf` may say "dropped from the queue" only of a PR the
	   queue actually held. Never assumed from a fix lane alone. */
	const rememberQueue = (pr: number, landing: LandingFacts | null): LandingFacts | null => {
		if (landing === null) return null;
		const seen = requireBoard().sawQueued;
		const key = String(pr);
		if (landing.queue !== null) seen[key] ??= landing.readAt;
		const at = seen[key];
		return at === undefined ? landing : { ...landing, sawQueuedAt: at };
	};

	const refreshFacts = async (tend: PrsTend): Promise<void> => {
		if (digestFetch === null) return;
		const now = seams.now().getTime();
		const current = new Set(digestFetch.digest.prs.map((pr) => pr.pr));
		for (const cachedPr of rowCache.keys()) {
			if (!current.has(cachedPr)) rowCache.delete(cachedPr);
		}
		/* A PR that left the market takes its queue memory with it. */
		for (const key of Object.keys(requireBoard().sawQueued)) {
			if (!current.has(Number(key))) delete requireBoard().sawQueued[key];
		}
		sizes.prune(digestFetch.digest.prs.map((pr) => pr.headSha));
		for (const pr of digestFetch.digest.prs) {
			const cached = rowCache.get(pr.pr);
			const sameHead = cached?.row.pr.headSha === pr.headSha;
			let detail = sameHead ? (cached?.row.detail ?? null) : null;
			let landing = sameHead ? (cached?.row.landing ?? null) : null;
			let detailAt = sameHead ? (cached?.detailAt ?? 0) : 0;
			let landingAt = sameHead ? (cached?.landingAt ?? 0) : 0;

			if (
				needsDetail(pr) &&
				!digestFetch.fromCache &&
				(attentionAll || detail === null || now - detailAt >= DETAIL_FRESHNESS_MS)
			) {
				try {
					detail = await seams.readDetail(tend, pr);
					detailAt = now;
				} catch (error) {
					budgetNote = messageOf(error);
				}
			}
			if (mine(pr.author) && !digestFetch.fromCache) {
				landing = rememberQueue(pr.pr, landingFactsFromDigest(pr, digestFetch.digest.generatedAt));
				landingAt = landing === null ? 0 : Date.parse(landing.readAt);
			}
			rowCache.set(pr.pr, {
				row: {
					pr,
					detail,
					landing,
					ledger: ledger?.reviews[String(pr.pr)] ?? null,
					observedAt: new Date(
						Math.max(detailAt, landingAt, Date.parse(digestFetch.fetchedAt)),
					).toISOString(),
					digestAt: digestFetch.digest.generatedAt,
					ticket: ticketOf(pr),
				},
				detailAt,
				landingAt,
			});
		}
		attentionAll = false;
	};

	/* One desk open, one PR's reads (B2.a): the pressed row is read from
	   GitHub directly — the same fragment and derivations as the market, one
	   row — and its detail and landing facts are rebuilt from that read, so
	   the desk shows what GitHub says now. The market read itself is not
	   touched: it comes back on the cadence's own tick. A budget rest or a
	   dead network leaves the row as it was and says so in the strip. */
	const repairRow = async (tend: PrsTend, prNumber: number): Promise<void> => {
		if (digestFetch === null || !digestFetch.digest.prs.some((row) => row.pr === prNumber)) return;
		let fresh: DigestPr;
		try {
			fresh = await seams.readDirectRow(tend, prNumber);
		} catch (error) {
			budgetNote = messageOf(error);
			return;
		}
		const now = seams.now().getTime();
		const at = new Date(now).toISOString();
		digestFetch = {
			...digestFetch,
			digest: { ...digestFetch.digest, prs: digestFetch.digest.prs.map((row) => (row.pr === prNumber ? fresh : row)) },
		};
		let detail: PrDetail | null = null;
		if (needsDetail(fresh)) {
			try {
				detail = await seams.readDetail(tend, fresh);
			} catch (error) {
				budgetNote = messageOf(error);
			}
		}
		const landing = mine(fresh.author) ? rememberQueue(prNumber, landingFactsFromDigest(fresh, at)) : null;
		rowCache.set(prNumber, {
			row: {
				pr: fresh,
				detail,
				landing,
				ledger: ledger?.reviews[String(prNumber)] ?? null,
				observedAt: at,
				/* The row was produced by this read, so its facts weigh from now. */
				digestAt: at,
				ticket: ticketOf(fresh),
			},
			detailAt: detail === null ? 0 : now,
			landingAt: landing === null ? 0 : now,
		});
	};

	const reviewLaneViews = (): ReviewLaneView[] => {
		const state = requireBoard();
		return Object.entries(state.reviews).map(([key, review]) => {
			const pr = Number(key);
			if (!isActiveReview(review)) {
				return {
					...review,
					pr,
					worker: null,
					sessionId: null,
					state: "pending",
					children: [],
				};
			}
			const worker = workerForSlot(review.worker);
			const children: LaneChildView[] = projection.workers
				.filter((candidate) => candidate.root === review.worker && candidate.slot !== review.worker)
				.map((candidate) => ({
					slot: candidate.slot,
					sessionId: candidate.sessionId,
					goal: candidate.goal,
					state: candidate.state,
					startedAt: candidate.createdAt ?? null,
					outcome: candidate.outcome?.summary ?? null,
				}));
			return {
				...review,
				pr,
				sessionId: sessionForSlot(review.worker),
				state: worker?.state ?? "pending",
				children,
			};
		});
	};

	const region = (): PrsRegion => {
		const state = requireBoard();
		const now = seams.now().getTime();
		const feed =
			digestFetch === null
				? null
				: {
						generatedAt: digestFetch.digest.generatedAt,
						fromCache: digestFetch.fromCache,
						/* A cached market IS a stale one (B2.a): during a budget rest
						   GitHub has not answered since the cache was cut, however
						   recently that was, and the rows freeze until it does. */
						stale: digestFetch.fromCache || digestAgeMs(digestFetch.digest, now) > STALE_FEED_MS,
						ageMinutes: Math.round(digestAgeMs(digestFetch.digest, now) / 60_000),
					};
		/* A row's facts wear their read age when the market is resting or the
		   row is past the feed's window — a fact nobody has confirmed since is
		   a memory (B2.a); a current row wears none. */
		const factsAgeOf = (observedAt: string): { factsAge: number } | Record<string, never> => {
			const ageMs = Math.max(0, now - Date.parse(observedAt));
			return digestFetch!.fromCache || ageMs > STALE_FEED_MS ? { factsAge: Math.round(ageMs / 60_000) } : {};
		};
		const rows =
			digestFetch === null
				? []
				: digestFetch.digest.prs.flatMap((pr) => {
						const cached = rowCache.get(pr.pr);
						/* The desk's size read rides the row at the head it was read
						   at; a push leaves it behind until the desk opens again. */
						const size = sizes.cached(pr.headSha);
						if (cached === undefined) {
							return [
								{
									pr,
									detail: null,
									landing: null,
									ledger: ledger?.reviews[String(pr.pr)] ?? null,
									observedAt: digestFetch!.fetchedAt,
									digestAt: digestFetch!.digest.generatedAt,
									ticket: ticketOf(pr),
									...(size === undefined ? {} : { size }),
									...factsAgeOf(digestFetch!.fetchedAt),
								} satisfies BoardRowFacts,
							];
						}
						const row = {
							...cached.row,
							pr,
							ledger: ledger?.reviews[String(pr.pr)] ?? null,
							...(size === undefined ? {} : { size }),
							...factsAgeOf(cached.row.observedAt),
						};
						return row.landing?.state === "MERGED" ? [] : [row];
					});
		return {
			drawnAt: new Date(now).toISOString(),
			switches: { ...state.switches },
			reviewPublication: state.reviewPublication,
			dev: config.dev,
			repository: config.repository,
			feed,
			feedError,
			budgetNote,
			boardError: boardError ?? ledgerError,
			fixingError,
			cronParked,
			wouldReview,
			pilotRefusal: cronParkingRefusal ?? pilotRefusal,
			reviewNotices: { ...reviewNotices },
			projects: { ...projects },
			rows,
			lanes: reviewLaneViews(),
			fixing,
			drafts: structuredClone(state.drafts),
			reports: structuredClone(state.reports),
			answers: structuredClone(state.answers),
			hands: Object.fromEntries(
				Object.entries(state.hands).flatMap(([pr, hand]) =>
					hand.sessionId === null ? [] : [[pr, { sessionId: hand.sessionId }]],
				),
			),
			muted: { ...state.muted },
		};
	};

	/** The loop compares each mute against the market read on every draw
	 *  (PR-07): a spent record — its PR moved on or left — is dropped and the
	 *  board saved, so the row files under its obligation again. */
	const dropSpentMutes = async (): Promise<void> => {
		const state = requireBoard();
		/* Nothing muted, nothing to compare — the common draw. */
		if (Object.keys(state.muted).length === 0) return;
		const standing = mutesStanding(state.muted, digestFetch === null ? null : digestFetch.digest.prs);
		if (Object.keys(standing).length === Object.keys(state.muted).length) return;
		state.muted = standing;
		await save();
	};

	let questionCache: ReturnType<typeof createReportQuestions> | undefined;
	let questionsRunning = false;
	const questionSources = (next: PrsRegion): QuestionSource[] => (next.fixing?.lanes ?? [])
		.filter((lane) => lane.state === "needs-brian" && !lane.report?.questions?.length)
		.map((lane) => ({ pr: lane.pr, title: lane.title, summary: lane.report?.summary ?? lane.reason ?? "", reason: lane.reason, observedAt: lane.report?.observedAt, headSha: lane.report?.headSha }));
	const draw = async (tend: PrsTend): Promise<PrsRegion> => {
		await dropSpentMutes();
		const next = region();
		const sources = questionSources(next);
		const drawn = computeBoard(next, seams.now().getTime());
		questionCache ??= createReportQuestions(`${paths.board}.questions`, (source) => seams.extractQuestions!(tend, source));
		for (const source of sources) {
			const questions = questionCache.get(source);
			const row = drawn.yourCall.find((row) => row.pr === source.pr && row.rowKind === "question");
			if (row?.rowKind === "question" && questions?.length) {
				row.questions = questions;
				row.questionsGenerated = true;
			}
		}
		await tend.draw(drawn);
		if (!questionsRunning && seams.extractQuestions !== undefined && sources.some((source) => questionCache!.get(source) === undefined)) {
			questionsRunning = true;
			void (async () => {
				try {
					for (const source of sources) await questionCache!.ensure(source);
					// Redraw from current state: answered or replaced reports are never revived.
					await draw(tend);
				} finally {
					questionsRunning = false;
				}
			})().catch(() => {});
		}
		return next;
	};

	/* A hand is durable Worker ownership, not raw session presence. Returned,
	   resting and temporarily departed Workers remain on the PR so the normal
	   Workers context can restore or wake them. */
	const reconcileHands = async (_ctx: PrsContext): Promise<void> => {
		if (board === null) return;
		let changed = false;
		for (const [pr, hand] of Object.entries(board.hands)) {
			if (hand.sessionId === null && handWaits.has(pr)) continue;
			if (hand.worker === null) {
				/* Legacy raw hands are retained rather than silently destroyed. Stop
				   hand can retire one before Talk creates its Worker replacement. */
				continue;
			}
			const worker = workerForSlot(hand.worker);
			/* The hand left — dragged to another context. It is no longer this
			   PR's hand: forget it so Talk can open a fresh one, but never reclaim
			   its checkout — the session that moved is still working in it. */
			if (worker?.state === "departed") {
				delete board.hands[pr];
				changed = true;
				continue;
			}
			if (worker?.sessionId !== null && worker?.sessionId !== undefined && worker.sessionId !== hand.sessionId) {
				hand.sessionId = worker.sessionId;
				changed = true;
			}
		}
		if (changed) await save();
	};
	const handWaits = new Set<string>();

	const talk = async (
		tend: PrsTend,
		ctx: PrsContext,
		input: { pr: number; message: string },
	): Promise<{ sessionId: string; slot: string }> => {
		await load();
		const message = input.message.trim();
		if (message === "") throw new Error("Say what you want done — the message is empty.");
		adoptProjection(await seams.reconcile(tend, ctx));
		await reconcileHands(ctx);
		const state = requireBoard();
		const key = String(input.pr);
		if (handWaits.has(key)) throw new Error(`#${input.pr}'s conversation is already being started.`);
		assertWorkspaceReady(input.pr);
		const prState = await seams.readPullRequestState(tend, input.pr);
		if (prState === "CLOSED") throw new Error(closedPrReason(input.pr, prState)!);
		const postMergeBranch = prState === "MERGED" ? "main" : undefined;
		const pr = await prForPress(tend, input.pr);
		const detail = await detailForAction(tend, pr);
		const previous = prState === "OPEN" ? previousConversation(input.pr) : undefined;
		const workspace = previous === undefined
			? await seams.prepareHandWorkspace(tend, pr, detail, postMergeBranch)
			: { slot: previous.conversation.slot, checkout: previous.conversation.checkout };
		if (previous === undefined) rememberWorkspace(input.pr, "review", workspace.slot, workspace.checkout, nowIso(), true);
		/* Durable intent before the side effect. */
		state.hands[key] = {
			sessionId: previous?.conversation.sessionId ?? null,
			slot: workspace.slot,
			worker: previous?.conversation.slot ?? null,
			checkout: workspace.checkout,
			startedAt: nowIso(),
		};
		handWaits.add(key);
		await save();
		try {
			const row: BoardRowFacts = {
				pr,
				detail,
				landing: rowCache.get(pr.pr)?.row.landing ?? null,
				ledger: ledger?.reviews[key] ?? null,
				observedAt: nowIso(),
				digestAt: digestFetch?.digest.generatedAt ?? nowIso(),
				ticket: ticketOf(pr),
			};
			const own = mine(pr.author);
			const goal = handPrompt({
				postMergeBranch,
				pr,
				row,
				landing: row.landing === null ? null : landingStateOf(row, own),
				message,
				repository: managedRepositoryNameOf(config.repository, MANAGED_REPOSITORIES),
			});
			if (previous !== undefined) {
				const { sessionId, slot } = previous.conversation;
				rememberConversation(input.pr, { sessionId, slot }, workspace.checkout);
				await save();
				const active = previous.worker.state === "running" || previous.worker.state === "pending";
				const body = active
					? `Brian has a follow-up for this PR: ${message}\nKeep your current assignment and reporting contract; incorporate this request into the ongoing work.`
					: `Continue in this PR's existing session. Refresh GitHub state and inspect git status before changing anything. Your previous assignment is complete; this is Brian's next request. Do not submit the old review/fix report again.\n\n${goal}`;
				/* A working lane hears the words as a follow-up prompt (B4.c) —
				   mail waits for an inbox check it may never make mid-turn. */
				await deliverToWorker(tend, { sessionId, state: previous.worker.state }, body);
				seams.cadence.quicken();
				await draw(tend);
				return { sessionId, slot };
			}
			const spawned = await seams.delegate(tend, ctx, {
				role: "background",
				goal,
				workspace: { mode: "attached", cwd: workspace.checkout },
				model: config.reviewModel,
				origin: {
					kind: "context",
					contextId: "prs",
					goal: `Work with Brian on PR #${pr.pr}: ${pr.title}`,
				},
			});
			rememberConversation(input.pr, spawned, workspace.checkout);
			state.hands[key] = {
				...state.hands[key]!,
				sessionId: spawned.sessionId,
				worker: spawned.slot,
			};
			await save();
			seams.cadence.quicken();
			await draw(tend);
			return { sessionId: spawned.sessionId, slot: spawned.slot };
		} catch (error) {
			delete state.hands[key];
			await save();
			throw error;
		} finally {
			handWaits.delete(key);
		}
	};

	const stopHand = async (tend: PrsTend, ctx: PrsContext, prNumber: number): Promise<void> => {
		await load();
		const state = requireBoard();
		const key = String(prNumber);
		const hand = state.hands[key];
		if (hand === undefined) throw new Error(`#${prNumber} has no session to end.`);
		const fixLane = fixing?.lanes.find((lane) => lane.pr === prNumber && lane.live);
		if (fixLane?.sessionId === hand.sessionId) {
			fixing = await seams.stopFixing({ fixListPath: paths.fixList, pr: prNumber, deps: fixingDependencies(tend, ctx) });
			delete state.hands[key];
			delete state.conversations[key];
			await save();
			await draw(tend);
			return;
		}
		if (hand.worker !== null) {
			await seams.stopTree(tend, ctx, { root: hand.worker });
		} else if (hand.sessionId !== null && ctx.sessions.some((session) => session.id === hand.sessionId)) {
			await seams.kill(tend, hand.sessionId);
		}
		delete state.hands[key];
		if (state.conversations[key]?.sessionId === hand.sessionId) delete state.conversations[key];
		await save();
		await seams.removeReviewWorkspace(tend, hand.slot);
		seams.cadence.quicken();
		await draw(tend);
	};

	/** Only tracked PR workspaces are eligible; observing never prepares a clone. */
	const cleanupFinishedPrs = async (tend: PrsTend, due: boolean): Promise<Set<number>> => {
		const state = requireBoard();
		const borrowed = (checkout: string) => Object.values(state.conversations).some((conversation) => conversation.checkout === checkout && conversation.checkoutOwner === "workers");
		// Adopt older board files before removing any of their ownership records.
		for (const [key, clone] of Object.entries(state.clones)) {
			rememberWorkspace(Number(key), "review", clone.workspace, clone.checkout,
				state.conversations[key]?.startedAt ?? state.reviews[key]?.startedAt ?? "1970-01-01T00:00:00.000Z");
		}
		for (const [key, launch] of launchingReviewEntries(state.reviews)) {
			if (launch.phase === "delegating") rememberWorkspace(Number(key), "review", launch.workspace, launch.checkout, launch.startedAt);
		}
		for (const [key, hand] of Object.entries(state.hands)) {
			if (!borrowed(hand.checkout) && !Object.values(state.workspaces).some((workspace) => workspace.checkout === hand.checkout)) {
				rememberWorkspace(Number(key), "review", hand.slot, hand.checkout, hand.startedAt);
			}
		}
		try {
			for (const lane of loadFixRuntime(paths.fixList).lanes.values()) {
				if (lane.checkout === undefined || borrowed(lane.checkout) || Object.values(state.workspaces).some((workspace) => workspace.checkout === lane.checkout)) continue;
				const slot = basename(lane.checkout) === "checkout"
					? basename(dirname(lane.checkout))
					: deterministicSlot(`tend-prs-fixing\n${config.workspaceRepo}\n${lane.pr}`);
				rememberWorkspace(lane.pr, "fix", slot, lane.checkout, lane.current?.startedAt ?? "1970-01-01T00:00:00.000Z");
				if (lane.current !== undefined) state.workspaces[`fix:${slot}`]!.sessions.push(lane.current.sessionId);
			}
		} catch (error) {
			fixingError = `fix workspace inventory unavailable: ${messageOf(error)}`;
		}
		for (const [key, conversation] of Object.entries(state.conversations)) {
			if (!borrowed(conversation.checkout) && !Object.values(state.workspaces).some((workspace) => workspace.checkout === conversation.checkout) &&
				basename(conversation.checkout) === "checkout") {
				// Managed fix checkouts are <slot>/checkout; removal still validates ownership metadata.
				rememberWorkspace(Number(key), "fix", basename(dirname(conversation.checkout)), conversation.checkout, conversation.startedAt);
			}
		}
		/* F1: everything above adopts from records a lane, a hand or a
		   conversation left. A PR whose lane was forgotten and whose
		   conversation was replaced before the inventory existed left its
		   sessions on the roster and its clone on disk for good (six merged
		   PRs, 16 prs-fixing directories the board knew 7 of, 2026-09-11). The
		   roster and the directory listings are the inventory's other sources;
		   the planner ties each to its PR and the loop below decides and acts.
		   A directory nothing names is not claimed — no PR, no MERGED to read. */
		try {
			const listed = due
				? { fix: await seams.listWorkspaces(tend, "fix"), review: await seams.listWorkspaces(tend, "review") }
				: { fix: [], review: [] };
			const plan = claimOrphanedWorkspaces({
				inventory: new Set(Object.keys(state.workspaces)),
				workers: projection.workers,
				listed,
				namedPrs: [
					...Object.keys(ledger?.reviews ?? {}),
					...Object.keys(state.reports),
					...Object.keys(state.conversations),
					...Object.keys(loadFixList(paths.fixList).entries),
				].map(Number),
				workspaceRepo: config.workspaceRepo,
			});
			for (const claim of plan.claims) {
				rememberWorkspace(claim.pr, claim.pool, claim.slot, claim.checkout, claim.startedAt ?? "1970-01-01T00:00:00.000Z");
				const workspace = state.workspaces[`${claim.pool}:${claim.slot}`]!;
				for (const sessionId of claim.sessions) {
					if (!workspace.sessions.includes(sessionId)) workspace.sessions.push(sessionId);
				}
			}
		} catch (error) {
			fixingError = `orphaned workspace inventory unavailable: ${messageOf(error)}`;
		}
		for (const workspace of Object.values(state.workspaces)) {
			const conversation = state.conversations[String(workspace.pr)];
			const hand = state.hands[String(workspace.pr)];
			const sessions = [
				...(conversation?.checkout === workspace.checkout ? [conversation.sessionId] : []),
				...(hand?.checkout === workspace.checkout && hand.sessionId ? [hand.sessionId] : []),
				...projection.workers.filter((worker) => worker.workspace !== undefined && "cwd" in worker.workspace && worker.workspace.cwd === workspace.checkout)
					.flatMap((worker) => worker.sessionId === null ? [] : [worker.sessionId]),
			];
			workspace.sessions = [...new Set([...workspace.sessions, ...sessions])];
		}
		const retired = new Set<number>();
		for (const pr of new Set(Object.values(state.workspaces).map((workspace) => workspace.pr))) {
			// A launch owns the preparation/delegation transaction until it returns.
			if (handWaits.has(String(pr)) || reviewLaunches.has(pr)) continue;
			const workspaces = Object.values(state.workspaces).filter((workspace) => workspace.pr === pr);
			try {
				if (due && !workspaces.every((workspace) => workspace.cleanup)) {
					const listed = digestFetch?.digest.prs.find((row) => row.pr === pr);
					const prState =
						listed?.updatedAt !== undefined && cleanupOpenAt.get(pr) === listed.updatedAt
							? "OPEN"
							: await seams.readPullRequestState(tend, pr);
					if (prState === "MERGED" || prState === "CLOSED") {
						finishedPrStates.set(pr, prState);
						for (const workspace of workspaces) workspace.cleanup = true;
					} else {
						if (listed?.updatedAt !== undefined) cleanupOpenAt.set(pr, listed.updatedAt);
						const row = listed ?? await seams.readDirectRow(tend, pr);
						if (!mine(row.author)) {
							const held = cleanupReviews.get(pr);
							const reviews =
								row.updatedAt !== undefined && held?.updatedAt === row.updatedAt
									? held.reviews
									: await seams.listReviews(tend, pr);
							if (row.updatedAt !== undefined) cleanupReviews.set(pr, { updatedAt: row.updatedAt, reviews });
							const decision = reviews
								.filter((review) => isLogin(review.author, config.dev.ghLogin) &&
									["APPROVED", "CHANGES_REQUESTED", "DISMISSED"].includes(review.state))
								.sort((a, b) => Date.parse(b.submittedAt) - Date.parse(a.submittedAt))[0];
							if (decision?.state === "APPROVED") {
								const review = state.reviews[String(pr)] ?? state.drafts[String(pr)];
								if (review !== undefined && Date.parse(decision.submittedAt) >= Math.floor(Date.parse(review.startedAt) / 1_000) * 1_000) {
									settleReview(pr, review, "done", decision.commitId ?? review.headSha, "APPROVED");
								}
								for (const workspace of workspaces) {
									// A requested re-review can acquire a fresh clone after an earlier approval.
									if (Date.parse(decision.submittedAt) >= Math.floor(Date.parse(workspace.startedAt) / 1_000) * 1_000) workspace.cleanup = true;
								}
							}
						}
					}
				}
				if (!workspaces.some((workspace) => workspace.cleanup)) continue;
				retired.add(pr);
				await save(); // Persist deletion intent before archiving or touching the filesystem.
				const archived = new Set<string>();
				for (const workspace of workspaces.filter((workspace) => workspace.cleanup)) {
					for (const sessionId of workspace.sessions) {
						if (archived.has(sessionId)) continue;
						try {
							await tend.sessions.archive(sessionId);
						} catch (error) {
							// Core refuses an already archived/deleted ID; a restart may land between the verbs.
							if (messageOf(error) !== `The session "${sessionId}" does not exist.`) throw error;
						}
						try {
							await tend.sessions.delete(sessionId);
						} catch (error) {
							if (messageOf(error) !== `The session "${sessionId}" is not in the archive.`) throw error;
						}
						archived.add(sessionId);
					}
				}
				if (workspaces.every((workspace) => workspace.cleanup)) {
					delete state.reviews[String(pr)];
					delete state.drafts[String(pr)];
					/* F2: a merged or closed PR takes its review report and Brian's
					   answers with it — the merge is what removes them from the desk
					   (Brian's ruling, 2026-09-11). An approval-time cleanup of an
					   open PR keeps them: the report is still that review's account. */
					if (finishedPrStates.has(pr)) {
						delete state.reports[String(pr)];
						delete state.answers[String(pr)];
						delete state.instructions[String(pr)];
					}
					fixing = await retireFixing({ fixListPath: paths.fixList, pr });
					await save();
				}
				for (const workspace of workspaces.filter((workspace) => workspace.cleanup)) {
					// The PR has finished: discard even generated/untracked files in its owned clone.
					await (workspace.pool === "fix" ? seams.removeFixWorkspace : seams.removeReviewWorkspace)(
						tend, workspace.slot, { discardLocalWork: true });
					delete state.workspaces[`${workspace.pool}:${workspace.slot}`];
					if (state.clones[String(pr)]?.checkout === workspace.checkout) delete state.clones[String(pr)];
					if (state.hands[String(pr)]?.checkout === workspace.checkout) delete state.hands[String(pr)];
					if (state.conversations[String(pr)]?.checkout === workspace.checkout) delete state.conversations[String(pr)];
					await save();
				}
				delete reviewNotices[String(pr)];
				await save();
			} catch (error) {
				reviewNotices[String(pr)] = { kind: "retryable", reason: `PR cleanup will retry: ${messageOf(error)}` };
			}
		}
		/* F2: the records of PRs that finished with no workspace to take them —
		   3280's report and ledger row since 08-31, five more since 09-08. A
		   record older than the grace whose PR the market no longer lists is
		   confirmed finished by one direct read (absence from the search is
		   not proof; its membership lags), then the report, the answers and
		   the ledger row go together. */
		if (due && digestFetch !== null) {
			const open = new Set(digestFetch.digest.prs.map((row) => row.pr));
			const held = new Set(Object.values(state.workspaces).map((workspace) => workspace.pr));
			const records = [
				...Object.values(state.reports).map((report) => ({ pr: report.pr, at: report.reportedAt })),
				...Object.entries(state.answers).flatMap(([pr, answers]) => answers.map((answer) => ({ pr: Number(pr), at: answer.at }))),
				...Object.entries(state.instructions).flatMap(([pr, instructions]) => instructions.map((instruction) => ({ pr: Number(pr), at: instruction.at }))),
				...Object.entries(ledger?.reviews ?? {}).map(([pr, row]) => ({ pr: Number(pr), at: row.closedAt ?? row.startedAt })),
			].filter((record) => !open.has(record.pr) && !held.has(record.pr));
			const now = seams.now().getTime();
			for (const pr of finishedRecordPrs({ records, finished: () => true, now })) {
				if (finishedPrStates.has(pr)) continue;
				try {
					const prState = await seams.readPullRequestState(tend, pr);
					if (prState === "MERGED" || prState === "CLOSED") finishedPrStates.set(pr, prState);
				} catch (error) {
					reviewNotices[String(pr)] = { kind: "retryable", reason: `finished-PR record cleanup will retry: ${messageOf(error)}` };
				}
			}
			for (const pr of finishedRecordPrs({ records, finished: (candidate) => finishedPrStates.has(candidate), now })) {
				const key = String(pr);
				delete state.reports[key];
				delete state.answers[key];
				delete state.instructions[key];
				if (ledger !== null) delete ledger.reviews[key];
				delete reviewNotices[key];
			}
			await save();
		}
		return retired;
	};

	const observe = async (tend: PrsTend, ctx: PrsContext): Promise<PrsRegion> => {
		/* Every tick teaches the stall probe what the glances say now. */
		recordGlanceActivity(ctx.sessions);
		await load();
		if (board === null) throw new Error(boardError ?? "The prs board state is unavailable.");
		const switches = board.switches;
		budgetNote = null;
		const resting = sharedRateLimitGate().restingUntil();
		if (resting !== undefined) budgetNote = restingNote(resting, seams.now().getTime());
		const due = seams.cadence.due();

		/* Due-order law: digest first, then roster reconciliation. A non-due tick
		   still reconciles locally and draws the cached market. */
		if (due) {
			const fetched = await seams.readDigest(tend);
			if (fetched.ok) {
				digestFetch = fetched;
				feedError = null;
				seams.cadence.saw(digestFingerprint(fetched.digest));
			} else {
				feedError = fetched.error;
				seams.cadence.saw("feed-unavailable");
			}
		}

		adoptProjection(await seams.reconcile(tend, ctx));
		for (const worker of projection.workers) {
			if (worker.sessionId !== null) rememberSession(worker.sessionId, worker.slot);
		}
		const handoffErrors = await babysitting.advance({
			contextId: PRS_NAMESPACE, destination: PRS_NAMESPACE, sessions: ctx.sessions,
			move: (sessionId) => seams.moveBabysitter(tend, sessionId),
			compact: (sessionId) => seams.compactBabysitter(tend, sessionId),
			revive: (sessionId) => seams.revive(tend, sessionId),
			watch: async (item) => {
				await assertOpenForWork(tend, item.pr);
				const owned = requireBoard().conversations[String(item.pr)];
				if (owned !== undefined && owned.sessionId !== item.sessionId) throw new Error("This PR acquired another session during the handoff.");
				if (requireBoard().reviews[String(item.pr)] !== undefined) throw new Error("Wait for the current review assignment before binding this session.");
				const worker = await seams.registerBabysitter(item, item.pr);
				rememberConversation(item.pr, worker, item.checkout, item.checkoutOwner);
				await save();
				adoptProjection(await seams.reconcile(tend, ctx));
				if (loadFixList(paths.fixList).entries[String(item.pr)] === undefined) await fix(tend, ctx, item.pr);
				delete reviewNotices[String(item.pr)];
			},
		});
		for (const item of handoffErrors) reviewNotices[String(item.pr)] = { kind: "retryable", reason: `Babysitting handoff will retry: ${item.error}` };

		/* Reviewing on means the old scheduler stays parked on every activation,
		   not merely when GitHub polling happens to be due. A sync can restore
		   the legacy checkout between any two loop ticks. This must happen
		   before recovery or the pilot decides whether to launch work. */
		if (switches.reviewing) {
			try {
				cronParked = await seams.parkCron(tend);
				cronParkingRefusal = cronParked ? null : "legacy cron parking did not succeed";
			} catch (error) {
				cronParked = false;
				cronParkingRefusal = `legacy cron parking failed: ${messageOf(error)}`;
			}
		}

		const retiredPrs = await cleanupFinishedPrs(tend, due);
		await reconcileLaunchingReviews(tend, ctx);
		await monitorReviews(tend, ctx, due);
		if (due) await reconcilePostedDrafts(tend);

		if (due && digestFetch !== null) {
			if (switches.reviewing && !ledgerSeeded && ledger !== null) {
				try {
					const reconciled = await reconcileLedger({
						ledger,
						digest: digestFetch.digest,
						devLogin: config.dev.ghLogin,
						livePrs: new Set(Object.keys(requireBoard().reviews).map(Number)),
						listReviews: (pr) => seams.listReviews(tend, pr),
					});
					ledger = reconciled.ledger;
					ledgerSeeded = true;
					ledgerSeedingError = null;
				} catch (error) {
					ledgerSeedingError = `review ledger reconciliation failed: ${messageOf(error)}`;
				}
			}

			await refreshFacts(tend);
			try {
				const identifiers = digestFetch.digest.prs
					.map(
						(pr) =>
							ticketOf(pr),
					)
					.filter((identifier): identifier is string => identifier !== null);
				projects = await seams.readProjects(tend, identifiers);
			} catch {
				/* A failed Linear read keeps the last project map; unmatched rows
				   file under "No project" until it heals. */
			}
			const fresh = digestAgeMs(digestFetch.digest, seams.now().getTime()) <= STALE_FEED_MS;
			if (fresh) {
				try {
					const fixDigest = [
						...digestFetch.digest.prs.filter((pr) => !pressedFixRows.has(pr.pr) && !retiredPrs.has(pr.pr)),
						...pressedFixRows.values(),
					];
					const passStartedAt = nowIso();
					fixing = await seams.observeFixing({
						fixListPath: paths.fixList,
						digest: fixDigest,
						deps: fixingDependencies(tend, ctx),
						launches: switches.fixing ? "any" : "none",
					});
					pressedFixRows.clear();
					// Retrying each fresh tick lets a repaired store resume without a daemon bounce.
					fixingError = null;
					await settleInstructions(tend, ctx, fixing, passStartedAt);
				} catch (error) {
					fixingError = `fixing observation failed: ${messageOf(error)}`;
				}
			}

			/* The pilot reads the same market rows the board draws: Tend's own
			   GitHub read is the one feed. */
			const automationDigest = digestFetch.digest;
			const freshReReviews = new Map<number, FreshReReview>();
			if (ledger !== null) {
				for (const pr of automationDigest.prs) {
					const prior = ledger.reviews[String(pr.pr)];
					if (
						prior?.lastVerdict !== "CHANGES_REQUESTED" ||
						prior.lastReviewedSha !== pr.headSha ||
						prior.closedAt === undefined
					) continue;
					const after = [prior.closedAt, ledger.reReviewHandledAt[String(pr.pr)]]
						.filter((at): at is string => at !== undefined)
						.sort()
						.at(-1)!;
					/* A re-request or a comment bumps updatedAt; a PR unchanged since
					   the last scan has nothing new to read. */
					if (pr.updatedAt !== undefined && reReviewProbedAt.get(pr.pr) === pr.updatedAt) continue;
					try {
						const signal = await seams.readFreshReReview(tend, pr, after);
						if (pr.updatedAt !== undefined) reReviewProbedAt.set(pr.pr, pr.updatedAt);
						if (signal !== null) freshReReviews.set(pr.pr, signal);
					} catch (error) {
						reviewNotices[String(pr.pr)] = {
							kind: "retryable",
							reason: `Tend couldn't check for a new re-review request. ${messageOf(error)}`,
						};
					}
				}
			}

			const reviewStates = new Map<number, PilotReviewState>(
				Object.entries(requireBoard().drafts).map(
					([pr, draft]): [number, PilotReviewState] => [
						Number(pr),
						{ type: draft.type, state: "awaiting-decision" },
					],
				),
			);
			/* Every accepted phase consumes capacity and blocks its PR. */
			for (const [pr, review] of Object.entries(requireBoard().reviews)) {
				reviewStates.set(Number(pr), { type: review.type, state: "live" });
			}
			const outcome = decide(
				automationDigest,
				ledgerError === null && ledgerSeedingError === null ? ledger : null,
				{
					dev: config.dev,
					caps: config.caps,
					dayTimezone: config.dayTimezone,
					answerDirectAsks: config.answerDirectAsks,
					adrReviews: config.adrReviews,
				},
				seams.now(),
				reviewStates,
				new Set(freshReReviews.keys()),
			);
			pilotRefusal =
				ledgerSeedingError ?? outcome.refusal?.reason ?? (ledgerError === null ? null : ledgerError);
			wouldReview = switches.reviewing
				? []
				: outcome.decisions.map((decision) => ({ pr: decision.pr, type: decision.type }));
			if (switches.reviewing && cronParkingRefusal === null && pilotRefusal === null) {
				for (const decision of outcome.decisions) {
					if (retiredPrs.has(decision.pr)) continue;
					try {
						const row = reviewPr(decision.pr);
						assertFresh();
						await launchReview(tend, ctx, {
							pr: row,
							type: decision.type,
							mode: requireBoard().reviewPublication,
							attempt: 1,
							automatic: true,
						});
						const signal = freshReReviews.get(decision.pr);
						if (decision.reason === "re-requested-same-head" && signal !== undefined && ledger !== null) {
							ledger.reReviewHandledAt[String(decision.pr)] = signal.at;
							await save();
							await seams.acknowledgeReReview(tend, signal).catch(() => {});
						}
					} catch (error) {
						if (reviewNotices[String(decision.pr)] === undefined) {
							reviewNotices[String(decision.pr)] = {
								kind: "retryable",
								reason: messageOf(error),
							};
						}
					}
				}
			}
			await save();
		}
		await reconcileHands(ctx);

		return draw(tend);
	};

	const review = (
		tend: PrsTend,
		ctx: PrsContext,
		input: { pr: number; instruction?: string },
	): Promise<{ sessionId: string; slot: string }> =>
		joinReviewLaunch(input.pr, async () => {
			await load();
			const focus = input.instruction?.trim() || undefined;
			const pr = await prForPress(tend, input.pr);
			/* A press that cannot start a lane but carries Brian's words hands
			   them to a conversation on the PR instead (Y1.1) — what the composer
			   did before it dispatched the verb — and the row says why no review
			   started. Words are never refused into nowhere; a bare press still
			   refuses by name. */
			const handInstead = async (reason: string): Promise<{ sessionId: string; slot: string }> => {
				if (focus === undefined) throw new Error(reason);
				const hand = await talk(tend, ctx, { pr: pr.pr, message: focus });
				reviewNotices[String(pr.pr)] = { kind: "retryable", reason: `${reason.replace(/\.$/, "")} — your words went to a conversation on the PR.` };
				return hand;
			};
			if (mine(pr.author)) return handInstead("Review is only available on the Market.");
			if (pr.isDraft) return handInstead("A draft pull request cannot be reviewed yet.");
			const existing = requireBoard().reviews[String(pr.pr)];
			if (existing !== undefined) {
				if (isActiveReview(existing)) {
					const sessionId = sessionForSlot(existing.worker);
					if (sessionId === null) throw new Error(`Pull request #${pr.pr} is already in Working.`);
					/* The press with words on a live lane is a message to the
					   reviewer, not a relaunch (B4). */
					if (focus !== undefined) {
						const worker = workerForSession(sessionId);
						await deliverToWorker(tend, { sessionId, state: worker?.state ?? "running" }, `Brian has a note for this review: ${focus}\nKeep your assignment and reporting contract; take it into account.`);
					}
					return { sessionId, slot: existing.worker };
				}
				throw new Error(`Pull request #${pr.pr} is starting and will appear in Working.`);
			}
			const reviewType = reviewTypeFor(ledger?.reviews[String(pr.pr)]);
			const live = await seams.readReviewNeed(tend, pr.pr, "re-review");
			if (!live.needs) return handInstead(`Review not started: ${live.reason}.`);
			/* A press arrives between ticks: the roster is re-read so the launch
			   sees the PR's prior review session as it stands (B5), as talk does. */
			adoptProjection(await seams.reconcile(tend, ctx));
			seams.cadence.quicken();
			return launchReviewAttempt(tend, ctx, {
				pr,
				type: reviewType,
				mode: requireBoard().reviewPublication,
				attempt: 1,
				readCurrentHead: true,
				...(focus === undefined ? {} : { focus }),
			});
		});

	const babysit = async (tend: PrsTend, ctx: PrsContext, prNumber: number, caller: PrsCaller) => {
		await load();
		if (caller.kind !== "agent") throw new Error("Babysit transfers the calling Worker's session; use Watch for a user-only watch.");
		if (!Number.isSafeInteger(prNumber) || prNumber < 1) throw new Error("Supply a positive PR number.");
		if (!ctx.sessions.some((session) => session.id === caller.sessionId)) throw new Error("The calling session must belong to PRs; use Workers babysit from Workers.");
		const result = await babysitting.request({
			pr: prNumber, sessionId: caller.sessionId, source: PRS_NAMESPACE,
			prepare: async () => {
				const pr = await seams.readDirectRow(tend, prNumber);
				if (pr.author.toLowerCase() !== config.dev.ghLogin.toLowerCase()) throw new Error("Babysit is only available for your authored PRs.");
				await assertOpenForWork(tend, prNumber);
				const worker = await seams.readBabysitter(tend, caller.sessionId, pr);
				const owned = requireBoard().conversations[String(prNumber)];
				if (owned !== undefined && owned.sessionId !== caller.sessionId) throw new Error("This PR already belongs to another session; continue that session instead.");
				if (fixing?.lanes.some((lane) => lane.pr === prNumber && (lane.live || lane.state === "queued")) || requireBoard().reviews[String(prNumber)] !== undefined) throw new Error("Wait for this PR's current assignment to finish before transferring a session.");
				return worker;
			},
		});
		seams.cadence.quicken();
		return result;
	};

	const fix = async (tend: PrsTend, ctx: PrsContext, prNumber: number, instruction?: string): Promise<FixingView> => {
		await load();
		/* The pressed row, from the feed when it has it and from GitHub when
		   it does not — Watch is a press like Merge, not a digest lookup. */
		const pr = await prForPress(tend, prNumber);
		if (pr.author.toLowerCase() !== config.dev.ghLogin.toLowerCase()) {
			throw new Error("Watch is only available on your pull requests.");
		}
		await assertOpenForWork(tend, prNumber);
		const words = instruction?.trim() || undefined;
		if (words !== undefined) {
			/* The press carried Brian's words (B4). A live fold hears them now
			   and keeps working — the press is a message, not a relaunch; any
			   other lane state keeps them on the board for the fold that
			   launches next and every relaunch after it. */
			const live = fixing?.lanes.find((lane) => lane.pr === prNumber && lane.live && lane.sessionId !== undefined);
			if (live?.sessionId !== undefined) {
				const state = workerForSession(live.sessionId)?.state ?? "running";
				await deliverToWorker(tend, { sessionId: live.sessionId, state }, `Brian has a follow-up for this PR: ${words}\nKeep your current assignment and reporting contract; incorporate this request into the ongoing work.`);
				seams.cadence.quicken();
				return fixing!;
			}
			rememberInstruction(prNumber, words, pr.headSha);
			await save();
		}
		seams.cadence.quicken();
		pressedFixRows.set(pr.pr, pr);
		fixing = await seams.queueFixing({
			fixListPath: paths.fixList,
			deps: fixingDependencies(tend, ctx),
			pr,
			digest: [
				...(digestFetch?.digest.prs ?? []).filter((candidate) => candidate.pr !== pr.pr),
				pr,
			],
		});
		await draw(tend);
		return fixing;
	};

	const stop = async (
		tend: PrsTend,
		ctx: PrsContext,
		prNumber: number,
	): Promise<FixingView> => {
		await load();
		/* The kill switch is the one action that must outlive its facts: a
		   stale feed, or a PR that fell off it entirely, cannot hold a lane
		   hostage. stopFixing is idempotent for an unknown PR. */
		await babysitting.cancel(prNumber);
		fixing = await seams.queueStopFixing({
			fixListPath: paths.fixList,
			pr: prNumber,
			deps: fixingDependencies(tend, ctx),
		});
		/* Stop ends the lane for good; Brian's words for it go with it (B4). */
		if (board !== null && board.instructions[String(prNumber)] !== undefined) {
			delete board.instructions[String(prNumber)];
			await save();
		}
		seams.cadence.quicken();
		await draw(tend);
		return fixing;
	};

	const merge = async (tend: PrsTend, prNumber: number): Promise<void> => {
		await load();
		const pr = await prForPress(tend, prNumber);
		if (pr.author.toLowerCase() !== config.dev.ghLogin.toLowerCase()) {
			throw new Error("Auto merge can only be switched on your own pull requests.");
		}
		const [detail, landing] = await Promise.all([
			seams.readDetail(tend, pr),
			seams.readLanding(tend, prNumber),
		]);
		if (landing.headSha !== null && detail.headSha !== landing.headSha) {
			throw new Error(
				`Pull request #${prNumber} cannot be merged because its review facts are for an older head. Refresh before merging.`,
			);
		}
		const row: BoardRowFacts = {
			pr,
			detail,
			landing,
			ledger: ledger?.reviews[String(prNumber)] ?? null,
			observedAt: nowIso(),
			digestAt: digestFetch?.digest.generatedAt ?? nowIso(),
			ticket: ticketOf(pr),
		};
		if (!isReadyToMerge(row)) {
			throw new Error(`Pull request #${prNumber} is not actually mergeable.`);
		}
		await seams.armMerge(tend, prNumber);
		rowCache.set(prNumber, {
			row: { ...row, landing: { ...landing, autoMerge: true } },
			detailAt: seams.now().getTime(),
			landingAt: seams.now().getTime(),
		});
		seams.cadence.quicken();
		await draw(tend);
	};

	const disarm = async (tend: PrsTend, prNumber: number): Promise<void> => {
		await load();
		const pr = await prForPress(tend, prNumber);
		if (pr.author.toLowerCase() !== config.dev.ghLogin.toLowerCase()) {
			throw new Error("Auto merge can only be switched on your own pull requests.");
		}
		const landing = await seams.readLanding(tend, prNumber);
		if (!landing.autoMerge || landing.queue !== null) {
			throw new Error(`Auto merge on pull request #${prNumber} is not on, or the merge queue already owns it.`);
		}
		await seams.disarmMerge(tend, prNumber);
		/* His own Off is not the queue dropping him: the memory goes with it. */
		delete requireBoard().sawQueued[String(prNumber)];
		const cached = rowCache.get(prNumber);
		if (cached !== undefined) {
			rowCache.set(prNumber, {
				...cached,
				row: { ...cached.row, landing: { ...landing, autoMerge: false } },
				landingAt: seams.now().getTime(),
			});
		}
		seams.cadence.quicken();
		await draw(tend);
	};

	const cleanupReviewClone = async (tend: PrsTend, pr: number): Promise<void> => {
		const state = requireBoard();
		if (
			state.reviews[String(pr)] !== undefined ||
			state.drafts[String(pr)] !== undefined
		) {
			return;
		}
		const clone = state.clones[String(pr)];
		if (clone === undefined) return;
		if (state.conversations[String(pr)]?.checkout === clone.checkout) return;
		try {
			await seams.removeReviewWorkspace(tend, clone.workspace);
			delete state.clones[String(pr)];
		} catch {
			// Keep the recipe when local work or a filesystem failure retains the clone.
		}
	};

	const completePostedDraft = async (
		tend: PrsTend,
		draft: ReviewDraft,
		findings: ReviewFinding[],
	): Promise<ReviewDraft["event"]> => {
		/* COMMENT is an intentional no-verdict result from the reviewer. Finding
		   edits may still normalize an approve/request-changes draft, but they
		   must never silently turn COMMENT into an approval. */
		const event = draft.event === "COMMENT" ? "COMMENT" : verdictForFindings(findings);
		await seams.postReview(tend, {
			pr: draft.pr,
			headSha: draft.headSha,
			event,
			body: assembleReviewBody(draft, findings),
		});
		settleReview(
			draft.pr,
			draft,
			"done",
			draft.headSha,
			verdictOfEvent(event),
		);
		const state = requireBoard();
		delete state.drafts[String(draft.pr)];
		state.reports[String(draft.pr)] = {
			pr: draft.pr,
			verdict: "posted",
			summary: draft.summary,
			event,
			reportedAt: nowIso(),
			slot: draft.slot,
		};
		if (event === "APPROVE") {
			for (const workspace of Object.values(state.workspaces)) {
				if (workspace.pr === draft.pr) workspace.cleanup = true;
			}
			seams.cadence.quicken();
		}
		await cleanupReviewClone(tend, draft.pr);
		await save();
		return event;
	};

	const requireDraft = (prNumber: number): ReviewDraft => {
		const draft = requireBoard().drafts[String(prNumber)];
		if (draft === undefined) throw new Error(`Pull request #${prNumber} has no review draft.`);
		return draft;
	};

	/** A draft is pinned to the head it read; a push past it makes every
	 *  finding suspect, so neither posting nor revising proceeds. */
	const assertDraftHead = async (
		tend: PrsTend,
		draft: ReviewDraft,
		verb: "posted" | "revised",
	): Promise<void> => {
		const currentHead = await seams.readHead(tend, draft.pr);
		if (currentHead !== draft.headSha) {
			throw new Error(
				`Pull request #${draft.pr} cannot be ${verb}: the draft reviewed ${draft.headSha.slice(0, 7)} and GitHub's head is ${currentHead.slice(0, 7)}. Press Re-review for a pass at the new head, or Discard the draft.`,
			);
		}
	};

	/** The draft is a document both hands edit through this one verb: Brian
	 *  from the desk, the lane that drafted it when he writes back. Findings
	 *  keep their index as their identity — dropped is a flag, never a
	 *  removal — so a selection made on the desk still names them after any
	 *  revision. */
	const draftPatch = async (
		tend: PrsTend,
		input: { pr: number; ops: DraftPatchOp[] },
		caller: PrsCaller,
	): Promise<ReviewDraft> => {
		await load();
		const draft = requireDraft(input.pr);
		if (caller.kind === "agent") {
			const slot =
				slotForSession(caller.sessionId);
			if (slot !== draft.slot && caller.sessionId !== draft.sessionId) {
				throw new Error("Only the lane that drafted this review may revise it.");
			}
		}
		if (input.ops.length === 0) throw new Error("A draft patch names at least one finding.");
		for (const op of input.ops) {
			if (
				!Number.isSafeInteger(op.finding) ||
				op.finding < 0 ||
				op.finding >= draft.findings.length
			) {
				throw new Error(
					`The draft for #${input.pr} has findings 0 to ${draft.findings.length - 1}; ${String(op.finding)} is not one of them.`,
				);
			}
			if (op.severity !== undefined && !SEVERITIES.includes(op.severity)) {
				throw new Error(`"${String(op.severity)}" is not a severity; the severities are ${SEVERITIES.join(", ")}.`);
			}
			if (
				op.severity === undefined &&
				op.title === undefined &&
				op.why_it_matters === undefined &&
				op.suggested_fix === undefined &&
				op.dropped === undefined &&
				op.note === undefined
			) {
				throw new Error(`The op for finding ${op.finding} changes nothing.`);
			}
		}
		await assertDraftHead(tend, draft, "revised");
		const at = nowIso();
		for (const op of input.ops) {
			const finding = draft.findings[op.finding]!;
			let revised = false;
			for (const key of ["severity", "title", "why_it_matters", "suggested_fix"] as const) {
				const value = op[key];
				if (value === undefined || value === finding[key]) continue;
				(finding as Record<typeof key, string>)[key] =
					key === "severity" ? value : boundedProse(value, key, 4_000);
				revised = true;
			}
			if (op.dropped !== undefined) finding.dropped = op.dropped;
			if (op.note !== undefined) finding.note = boundedProse(op.note, "note", 400);
			if (revised) finding.revisedAt = at;
		}
		await save();
		await draw(tend);
		return draft;
	};

	const post = async (
		tend: PrsTend,
		input: { pr: number },
	): Promise<{ kind: "posted"; event: ReviewDraft["event"] }> => {
		await load();
		assertWorkspaceReady(input.pr);
		const draft = requireDraft(input.pr);
		/* Post consents to a draft that already exists; its protection is the
		   draft-head check, GitHub-direct. */
		const findings = standingFindings(draft);
		if (draft.findings.length > 0 && findings.length === 0) {
			throw new Error("A review with every finding dropped will not be posted.");
		}
		await assertDraftHead(tend, draft, "posted");
		delete reviewNotices[String(draft.pr)];
		const event = await completePostedDraft(tend, draft, findings);
		await draw(tend);
		return { kind: "posted", event };
	};

	const discard = async (tend: PrsTend, prNumber: number): Promise<void> => {
		await load();
		/* A stand-down: the draft's existence is the guard, no feed required. */
		const state = requireBoard();
		const draft = state.drafts[String(prNumber)];
		if (draft === undefined) throw new Error(`Pull request #${prNumber} has no review draft.`);
		delete state.drafts[String(prNumber)];
		delete state.reports[String(prNumber)];
		settleReview(prNumber, draft, "failed");
		if (state.reviews[String(prNumber)] === undefined) {
			await cleanupReviewClone(tend, prNumber);
		}
		await save();
		await draw(tend);
	};

	const answer = async (
		tend: PrsTend,
		ctx: PrsContext,
		input: { pr: number; answer: string },
	): Promise<FixingView> => {
		await load();
		const pr = reviewPr(input.pr);
		assertFresh();
		const lane = fixing?.lanes.find(
			(candidate) => candidate.pr === input.pr && candidate.state === "needs-brian",
		);
		if (lane === undefined) throw new Error(`Pull request #${input.pr} has no question waiting for Brian.`);
		const text = boundedProse(input.answer, "answer", 4_000);
		const record: AnswerRecord = {
			at: nowIso(),
			kind: "answer",
			question: lane.reason ?? "",
			answer: text,
		};
		const state = requireBoard();
		state.answers[String(input.pr)] = [...(state.answers[String(input.pr)] ?? []), record];
		pendingFixContext.set(
			input.pr,
			[
				`Brian answered the prior fold's question: ${text}`,
				`Prior report: ${JSON.stringify(lane.report ?? { summary: lane.reason ?? "" })}`,
			].join("\n"),
		);
		await save();
		fixing = await seams.startFixing({
			fixListPath: paths.fixList,
			digest: digestFetch!.digest.prs,
			deps: fixingDependencies(tend, ctx),
			pr,
			launches: requireBoard().switches.fixing ? "any" : { pr: pr.pr },
		});
		await draw(tend);
		return fixing;
	};

	const skip = async (
		tend: PrsTend,
		ctx: PrsContext,
		prNumber: number,
	): Promise<FixingView> => {
		await load();
		/* Skip is Stop's sibling stand-down: it starts no writer, so it is
		   refused only for the true reason — no waiting question. */
		const lane = fixing?.lanes.find(
			(candidate) => candidate.pr === prNumber && candidate.state === "needs-brian",
		);
		if (lane === undefined) throw new Error(`Pull request #${prNumber} has no question to skip.`);
		const state = requireBoard();
		state.answers[String(prNumber)] = [
			...(state.answers[String(prNumber)] ?? []),
			{
				at: nowIso(),
				kind: "skip",
				question: lane.reason ?? "",
				answer: "skipped by Brian",
			},
		];
		await save();
		/* W3's public seam has one terminal acknowledgement that does not start
		   another writer: removing the watch closes the skipped fold. */
		fixing = await seams.stopFixing({
			fixListPath: paths.fixList,
			pr: prNumber,
			deps: fixingDependencies(tend, ctx),
		});
		await draw(tend);
		return fixing;
	};

	/** Brian dismisses a kept fix report from the desk (PR-06). No lane is
	 *  touched: the report outlived it and leaves on its own. */
	const dismissReport = async (tend: PrsTend, prNumber: number): Promise<FixingView> => {
		await load();
		fixing = await dismissFixReport({ fixListPath: paths.fixList, pr: prNumber });
		await draw(tend);
		return fixing;
	};

	/** The run a report belongs to. An active lane owns its PR outright; once
	 *  the lane has returned (the draft stored, the run cleared — B3.b) the
	 *  PR's last review session keeps the right to hand in a revised verdict
	 *  until another lane claims the PR: the draft's session, or the session
	 *  the board remembers as the PR's conversation. Anything else is a
	 *  stranger. */
	const reviewRunForReport = (
		pr: number,
		caller: Extract<PrsCaller, { kind: "agent" }>,
	): { review: ActiveReview | null; identity: Pick<ReviewDraft, "headSha" | "type" | "startedAt" | "slot" | "attempt">; mode: ReviewMode } => {
		const state = requireBoard();
		const slot = slotForSession(caller.sessionId);
		const review = state.reviews[String(pr)];
		if (review !== undefined) {
			if (!isActiveReview(review) || review.worker !== slot) {
				throw new Error(`That lane does not own pull request #${pr}.`);
			}
			return { review, identity: { ...review, slot: review.worker }, mode: review.mode };
		}
		const draft = state.drafts[String(pr)];
		const conversation = state.conversations[String(pr)];
		const holds = (record: { sessionId?: string; slot: string } | undefined): boolean =>
			record !== undefined && (record.sessionId === caller.sessionId || (slot !== undefined && record.slot === slot));
		/* The session is the identity; the roster's slot is a convenience that a
		   restart may not have re-read yet. */
		const owner = holds(draft) ? draft!.slot : holds(conversation) ? conversation!.slot : undefined;
		if (owner === undefined) {
			throw new Error(`That lane does not own pull request #${pr}.`);
		}
		const entry = ledger?.reviews[String(pr)];
		return {
			review: null,
			identity: draft ?? {
				headSha: entry?.headSha ?? "",
				type: entry?.type ?? "review",
				startedAt: entry?.startedAt ?? nowIso(),
				slot: owner,
				attempt: entry?.attempt ?? 1,
			},
			mode: state.reviewPublication,
		};
	};

	const recordReviewReport = async (
		tend: PrsTend,
		report: ReviewReportInput,
		caller: Extract<PrsCaller, { kind: "agent" }>,
	): Promise<StoredReviewReport> => {
		assertWorkspaceReady(report.pr);
		const state = requireBoard();
		const { review, identity, mode } = reviewRunForReport(report.pr, caller);
		if (report.verdict === "drafted" && mode === "agent-choice" && report.publication === undefined) {
			throw new Error("An agent-choice review report must decide whether to `post` or `hold`.");
		}
		/* The draft pins the head the lane REVIEWED (B3.a): a lane launched at
		   a stale digest head that checked out the real one reports that one,
		   and Post compares GitHub against it. A lane that says nothing keeps
		   the launch head, as before. */
		const headSha = report.headSha ?? identity.headSha;
		if (headSha === "") throw new Error(`A review report for #${report.pr} names the head it reviewed (headSha).`);
		const stored: StoredReviewReport = {
			pr: report.pr,
			verdict: report.verdict,
			summary: report.summary,
			event: report.event,
			...(report.verdict === "blocked" ? { findings: report.findings } : {}),
			...(report.headSha === undefined ? {} : { headSha: report.headSha }),
			reportedAt: nowIso(),
			slot: identity.slot,
		};
		state.reports[String(report.pr)] = stored;

		if (report.verdict === "drafted") {
			state.drafts[String(report.pr)] = {
				pr: report.pr,
				headSha,
				type: identity.type,
				banner: bannerFor(config.dev.ghLogin),
				event: report.event,
				summary: report.summary,
				findings: report.findings,
				startedAt: identity.startedAt,
				draftedAt: nowIso(),
				slot: identity.slot,
				attempt: identity.attempt,
				sessionId: caller.sessionId,
			};
		}
		if (report.verdict === "blocked" && review !== null) settleReview(report.pr, review, "failed");
		await save();
		return state.reports[String(report.pr)]!;
	};

	const report = async (
		tend: PrsTend,
		_ctx: PrsContext,
		value: unknown,
		caller: PrsCaller,
	): Promise<FixingView | StoredReviewReport> => {
		await load();
		if (caller.kind !== "agent") throw new Error("Only a prs worker may report a pass.");
		if (
			isRecord(value) &&
			typeof value.verdict === "string" &&
			isFixVerdict(value.verdict) &&
			!(value.verdict === "blocked" && "event" in value && "findings" in value)
		) {
			assertFixReportShape(value);
			fixing = await seams.recordFixReport({
				fixListPath: paths.fixList,
				report: value,
				caller,
			});
			await draw(tend);
			return fixing;
		}
		const stored = await recordReviewReport(tend, decodeReviewReport(value), caller);
		const review = requireBoard().reviews[String(stored.pr)];
		/* A returned lane's revised draft (B3.b) has no run to read the policy
		   from; the board's standing policy decides its publication. */
		const mode = review?.mode ?? requireBoard().reviewPublication;
		const shouldPost =
			stored.verdict === "drafted" &&
			(mode === "auto-post" ||
				(mode === "agent-choice" && isRecord(value) && value.publication === "post"));
		if (shouldPost) {
			await post(tend, { pr: stored.pr });
			return requireBoard().reports[String(stored.pr)]!;
		}
		await draw(tend);
		return stored;
	};

	const delegate = async (
		tend: PrsTend,
		ctx: PrsContext,
		input: { goal: string; model?: string },
		caller: PrsCaller,
	): Promise<{ sessionId: string; slot: string }> => {
		await load();
		if (caller.kind !== "agent") {
			throw new Error("Only a review session delegates a subreviewer; start with Review.");
		}
		const knownSlot = slotForSession(caller.sessionId);
		const active = activeReviewEntries(requireBoard().reviews);
		const owner = active.find(([, review]) => review.worker === knownSlot);
		if (owner === undefined) {
			throw new Error("The delegating session is not a review lane of this context.");
		}
		/* The review clone is attached, so this context owns it and its own clone
		   record is the authority — asking the roster would mean reconciling a
		   projection that is stale until the next tick, to learn what we wrote
		   down when we launched the lane. */
		const checkout = requireBoard().clones[owner[0]]?.checkout;
		if (checkout === undefined) {
			throw new Error("The delegating session is not a review lane of this context.");
		}
		/* An agent caller delegates a background lane into the attached checkout;
		   the caller names the model. */
		const delegated = await seams.delegate(tend, ctx, {
			role: "background",
			goal: input.goal,
			...(input.model === undefined ? {} : { model: input.model }),
			origin: { kind: "session", sessionId: caller.sessionId },
			workspace: { mode: "attached", cwd: checkout },
		});
		rememberSession(delegated.sessionId, delegated.slot);
		for (const workspace of Object.values(requireBoard().workspaces)) {
			if (workspace.checkout === checkout && !workspace.sessions.includes(delegated.sessionId)) workspace.sessions.push(delegated.sessionId);
		}
		await save();
		return delegated;
	};

	const dismiss = async (
		tend: PrsTend,
		ctx: PrsContext,
		input: { sessionId?: string; slot?: string },
	): Promise<void> => {
		await load();
		const slot =
			input.slot ??
			(input.sessionId === undefined
				? undefined
				: slotForSession(input.sessionId));
		const active = activeReviewEntries(requireBoard().reviews).find(
			([, review]) => review.worker === slot,
		);
		if (active === undefined || slot === undefined) {
			throw new Error("That review lane is not dismissible here.");
		}
		const [key, review] = active;
		const pr = Number(key);
		await seams.dismiss(tend, ctx, input.sessionId === undefined ? { slot } : { sessionId: input.sessionId });
		/* Dismiss acknowledges a returned lane; it never authors an outcome. A
		   posted review already settled as done and stays that way — the lane
		   is left standing precisely so Brian can read it before clearing it.
		   Only an attempt that settled nothing is recorded here, as a stopped
		   attempt, so the empty board is not read next tick as "never looked
		   at" and volunteered all over again. */
		if (ledger?.reviews[String(pr)] === undefined) settleReview(pr, review, "stooddown");
		clearReviewRun(pr, review);
		delete requireBoard().reports[key];
		await cleanupReviewClone(tend, pr);
		await save();
		await draw(tend);
	};

	const inspect = (
		tend: PrsTend,
		ctx: PrsContext,
		input: { sessionId?: string; root?: string },
	) => seams.inspect(tend, ctx, input);

	const refresh = async (
		tend: PrsTend,
		ctx: PrsContext,
		pr?: number,
	): Promise<PrsRegion> => {
		if (pr === undefined) {
			attentionAll = true;
			seams.cadence.quicken();
			return observe(tend, ctx);
		}
		/* A row hint repairs that row now and touches nothing else: opening a
		   desk must not run a whole tick, and it must not re-arm the market
		   poll either. It did (B2.a): `quicken()` here put the next search on
		   the very next tick, and with a desk opening every minute the cadence
		   never left its fast step — 2026-09-10 saw 845 market searches and
		   1,288 checks queries, the search every 51–63 s from 16:00 to 23:00Z,
		   six budget rests during which nothing on the board refreshed. The
		   board's Refresh press is the one thing that re-arms. */
		await load();
		await repairRow(tend, pr);
		await save();
		/* The other read a desk open spends (build brief 14): a market PR's
		   size — files · additions · deletions · commits — once per head, so
		   a re-open at the same head costs nothing and a push asks again.
		   Brian's own PRs carry a diff he knows; the market's are the ones he
		   is sizing up. Budgeted like every GitHub read; a refusal leaves the
		   size unread and this action whole — a throw here is a failed launch
		   on the Inbox (team.context.test.ts). */
		const listed = digestFetch?.digest.prs.find((row) => row.pr === pr);
		if (listed !== undefined && !mine(listed.author)) {
			await sizes.ensure(listed, () => seams.readSize(tend, listed));
		}
		return draw(tend);
	};

	/** One of Brian's two switches, flipped and kept: the board is saved so a
	 *  restart reads it back, then the tick runs once more so the flip acts
	 *  now — Reviewing on parks the cron and lets the pilot launch, Fixing on
	 *  hands the queued folds out — rather than at the next loop tick. */
	const setSwitch = async (
		tend: PrsTend,
		ctx: PrsContext,
		input: { name: keyof PrsSwitches; on: boolean },
	): Promise<PrsRegion> => {
		await load();
		requireBoard().switches[input.name] = input.on;
		await save();
		return observe(tend, ctx);
	};

	const setReviewPublication = async (
		tend: PrsTend,
		input: { policy: ReviewPublicationPolicy },
	): Promise<PrsRegion> => {
		await load();
		requireBoard().reviewPublication = input.policy;
		await save();
		return draw(tend);
	};

	/** Mute one market PR at its current head (PR-07) — "not for me", without
	 *  touching GitHub. The record names the head so a push un-mutes it; a
	 *  PR the read does not list cannot be muted, there is no head to hold. */
	const mute = async (tend: PrsTend, input: { pr: number }): Promise<PrsRegion> => {
		await load();
		const listed = digestFetch?.digest.prs.find((pr) => pr.pr === input.pr);
		if (listed === undefined) throw new Error(`PR #${input.pr} is not on the market.`);
		requireBoard().muted[String(input.pr)] = listed.headSha;
		await save();
		return draw(tend);
	};

	const unmute = async (tend: PrsTend, input: { pr: number }): Promise<PrsRegion> => {
		await load();
		delete requireBoard().muted[String(input.pr)];
		await save();
		return draw(tend);
	};

	return {
		observe,
		review,
		fix,
		babysit,
		stop,
		setSwitch,
		setReviewPublication,
		mute,
		unmute,
		merge,
		disarm,
		post,
		draftPatch,
		discard,
		answer,
		skip,
		dismissReport,
		report,
		delegate,
		dismiss,
		inspect,
		refresh,
		talk,
		stopHand,
		/** Tests and the renderer can read the exact cached frame without causing
		 * another observation. */
		currentRegion: () => (board === null ? null : region()),
	};
};

export const removePrsWorker = (
	...input: Parameters<WorkerDelegation["remove"]>
): ReturnType<WorkerDelegation["remove"]> => defaultDelegation.remove(...input);

export const restorePrsWorker = (
	...input: Parameters<WorkerDelegation["restore"]>
): ReturnType<WorkerDelegation["restore"]> => defaultDelegation.restore(...input);

/** Workers only accepts the handoff here. Its own loop must perform session
 * verbs; the PRs context cannot compact or move a Workers-owned session. */
export const requestWorkerPrBabysitting = async (
	tend: PrsTend, ctx: PrsContext, prNumber: number, caller: PrsCaller,
	options: { config?: PrsConfig; paths?: PrsPaths; seams?: PrsSeams } = {},
) => {
	if (caller.kind !== "agent") throw new Error("Babysit requires the calling Worker session.");
	if (!ctx.sessions.some((session) => session.id === caller.sessionId)) throw new Error("The calling session must belong to Workers.");
	const config = options.config ?? prsConfigFromEnvironment();
	const seams = options.seams ?? createDefaultPrsSeams(defaultDelegation, config);
	const paths = options.paths ?? prsPaths();
	return createPrBabysitting(`${paths.fixList}.handoffs`).request({
		pr: prNumber, sessionId: caller.sessionId, source: "workers",
		prepare: async () => {
			const pr = await seams.readDirectRow(tend, prNumber);
			if (pr.author.toLowerCase() !== config.dev.ghLogin.toLowerCase()) throw new Error("Babysit is only available for your authored PRs.");
			const reason = closedPrReason(prNumber, await seams.readPullRequestState(tend, prNumber));
			if (reason !== null) throw new Error(reason);
			const loaded = await loadBoardState(paths.board);
			if (!loaded.ok) throw new Error(loaded.error);
			const board = loaded.state;
			const owned = board.conversations[String(prNumber)];
			if (owned !== undefined && owned.sessionId !== caller.sessionId) throw new Error("This PR already belongs to another session; continue that session instead.");
			if (board.reviews[String(prNumber)] !== undefined || loadFixList(paths.fixList).entries[String(prNumber)] !== undefined) throw new Error("Stop this PR's existing watch or assignment before transferring a session.");
			return { ...await seams.readBabysitter(tend, caller.sessionId, pr), checkoutOwner: "workers" };
		},
	});
};

export const workerPrBabysitting = () => createPrBabysitting(`${prsPaths().fixList}.handoffs`);
