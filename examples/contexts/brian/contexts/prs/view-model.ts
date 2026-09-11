import type { PrDetail, PrSize } from "./internal/pr-detail";
import type { DigestPr } from "./internal/review-digest";
import {
	buildPullRequestStacks,
	stackOrder,
	type PullRequestStackPosition,
} from "./internal/pr-stacks";
import { REVIEW_AGENT, REVIEW_AGENT_CONFIG, STALE_FEED_MS } from "./config";
import type { LedgerEntry, ReviewType } from "./internal/review-ledger";
import type { ScreenPlate } from "./internal/pr-stack-screen";
import type { CheckSummary } from "./lib/github";
import { DAYS_FROM_HOURS } from "./lib/text";
import type { WorkerState } from "./lib/worker-delegation";
import type { FixLastReport, FixingView } from "./fixing";
import type { ReviewRun } from "./internal/review-lifecycle";
import type {
	AnswerRecord,
	PrsSwitches,
	ReviewPublicationPolicy,
	ReviewDraft,
	ReviewFinding,
	StoredReviewReport,
} from "./controller";

export const SEVERITIES = ["blocker", "concern", "suggestion", "praise"] as const;

// ---------------------------------------------------------------------------
// the region the loop draws
// ---------------------------------------------------------------------------

/** The landing read: what GitHub says about how close a PR of Brian's
 *  is to landing. Read on demand for his rows only, cached per head inside
 *  its freshness window. */
export type LandingFacts = {
	state: "OPEN" | "CLOSED" | "MERGED";
	isDraft: boolean;
	mergeable: string;
	mergeStateStatus: string;
	autoMerge: boolean;
	queue: { position: number | null; enqueuedAt: string | null } | null;
	headSha: string | null;
	/** The checks GitHub itself reports at this read — null when the PR runs
	 *  none. The one CI fact that does not come from the market read. */
	checks: CheckSummary | null;
	/** When GitHub was asked — the landing's own date, so it can be weighed
	 *  against the digest's. */
	readAt: string;
	/** The read that first saw the merge queue holding this PR, carried by
	 *  the board across reads and restarts (B2.c). Only a PR that wears it
	 *  can read "dropped from the queue". */
	sawQueuedAt?: string;
};

export type LandingState =
	| { kind: "ready" }
	| { kind: "armed" }
	| { kind: "queued"; position: number | null; enqueuedAt: string | null }
	| { kind: "ejected"; reason: string }
	| { kind: "merged" }
	| { kind: "plain" };

/** GitHub's settled merge-state gate. UNKNOWN and every non-CLEAN value stay
 * non-ready until GitHub has finished computing repository policy. */
const MERGE_READY_STATE_STATUS = "CLEAN";

export type BoardRowFacts = {
	pr: DigestPr;
	/** Detail-tier facts — present for the rows the on-demand rule covers
	 *  (Brian's own), absent for market rows. */
	detail: PrDetail | null;
	/** The market desk's size facts (build brief 14), read at this head the
	 *  first time its desk opened; absent until then. */
	size?: PrSize;
	landing: LandingFacts | null;
	ledger: LedgerEntry | null;
	/** The instant this record was last observed — the freshness contract:
	 *  inside its window nothing re-reads it. */
	observedAt: string;
	/** When the market read that produced this row was taken — the date
	 *  every row-borne fact is weighed by. */
	digestAt: string;
	/** The Linear ticket the PR names — title first, branch second — read
	 *  once where the row is built; the project lookup keys on it. */
	ticket: string | null;
	/** How old the row's GitHub facts are, in minutes — present only while
	 *  the market is resting on its cache or the row is past the feed's
	 *  window (B2.a), so every fact line can wear its read age; a current
	 *  row carries none. */
	factsAge?: number;
};

export type LaneChildView = {
	slot: string;
	sessionId: string | null;
	goal: string;
	state: WorkerState;
	startedAt: string | null;
	outcome: string | null;
};

/** One accepted review as the board draws it, from claim through worker life. */
export type ReviewLaneView = Pick<
	ReviewRun,
	"phase" | "mode" | "type" | "headSha" | "attempt" | "startedAt" | "stoppedReason"
> & {
	pr: number;
	worker: string | null;
	sessionId: string | null;
	state: WorkerState;
	children: LaneChildView[];
};

/** What the controller has to say about a review that did not go to plan —
 *  a retryable refusal in the daemon's own words. */
export type ReviewNotice = { kind: "retryable"; reason: string };

const reviewNoticeText = (notice: ReviewNotice): string => notice.reason;

export type PrsRegion = {
	drawnAt: string;
	/** Brian's two switches as the board keeps them. */
	switches: PrsSwitches;
	reviewPublication: ReviewPublicationPolicy;
	dev: { ghLogin: string };
	/** owner/name — the door out for a lane whose PR the feed no longer lists. */
	repository: string;
	feed: { generatedAt: string; fromCache: boolean; stale: boolean; ageMinutes: number } | null;
	feedError: string | null;
	budgetNote: string | null;
	boardError: string | null;
	/** A fixing failure freezes fixing without suppressing the rest of the board. */
	fixingError: string | null;
	/** null while Reviewing is off — the parking assertion only runs armed. */
	cronParked: boolean | null;
	/** With Reviewing off, what the pilot WOULD spawn, drawn as chips. */
	wouldReview: { pr: number; type: ReviewType }[];
	pilotRefusal: string | null;
	reviewNotices: Record<string, ReviewNotice>;
	/** Ticket identifier → Linear project (null: the ticket is in no project).
	 *  Rows whose title and branch name no ticket file under "No project". */
	projects: Record<string, string | null>;
	rows: BoardRowFacts[];
	lanes: ReviewLaneView[];
	fixing: FixingView | null;
	drafts: Record<string, ReviewDraft>;
	reports: Record<string, StoredReviewReport>;
	answers: Record<string, AnswerRecord[]>;
	/** Brian's hands: PR → the conversation he opened on it (spawned ones only). */
	hands: Record<string, HandView>;
	/** The market PRs Brian muted (PR-07), each at the head he muted: a mute
	 *  holds one head, and a row whose head moved on files under its
	 *  obligation again — the board compares on each draw. */
	muted: Record<string, string>;
};

/** A hand as the board carries it: the session the desk talks to. */
type HandView = { sessionId: string };

// ---------------------------------------------------------------------------
// view model — regions, CTAs, chips. Pure; the .tsx is a renderer over this.
// ---------------------------------------------------------------------------

/** CI as the board draws it — a state and the checks that failed, never a
 *  chip string the view has to parse back into a colour. */
type CiFacts = {
	state: "passing" | "running" | "failing";
	failing: string[];
	/** How many checks the read named and how many passed — "12 of 13 green"
	 *  beside the failing one (redesign facts table). Only a read that listed
	 *  every check carries them (the landing read); the digest's rolled-up
	 *  state does not. */
	total?: number;
	passed?: number;
	/** Present when the fact is the stale feed's and nothing fresher speaks:
	 *  how old the picture is, in hours. A current fact carries no age. */
	ageHours?: number;
};

/** A press the daemon runs: its kind for the row's own vocabulary, its label,
 *  and the action + input the view dispatches — decided here, never mapped
 *  back from the kind in the renderer. */
type Press<Kind extends string> = { kind: Kind; label: string; action: string; input: object };

export type Cta =
	| Press<"review">
	| Press<"re-review">
	| Press<"fix">
	| Press<"stop-fixing">
	/** Ends an idle watch — a listed PR with no lane (Brian, 2026-08-27). */
	| Press<"unwatch">
	| Press<"merge">
	| Press<"disarm">
	| Press<"post">
	| Press<"discard">
	| Press<"answer">
	| Press<"skip">
	| Press<"fix-again">
	| (Press<"dismiss"> & { sessionId: string })
	/** Ends Brian's own PR session — the conversation the desk opened. */
	| Press<"stop-hand">;

/* The action a kind runs: Fix and Watch again both watch; Unwatch is Stop
   fixing on a lane-less watch — the same list removal. */
const ACTION_OF_KIND: Partial<Record<Cta["kind"], string>> = {
	fix: "watch",
	"fix-again": "watch",
	unwatch: "stop-fixing",
};

const press = <Kind extends Exclude<Cta["kind"], "dismiss">>(
	kind: Kind,
	label: string,
	pr: number,
): Press<Kind> => ({ kind, label, action: ACTION_OF_KIND[kind] ?? kind, input: { pr } });

const dismissPress = (label: string, sessionId: string): Extract<Cta, { kind: "dismiss" }> => ({
	kind: "dismiss",
	label,
	action: "dismiss",
	input: { sessionId },
	sessionId,
});

/** The one verb a ledger line offers: a press the daemon runs (a Cta), or the
 *  door onto the desk — "open" is the renderer's own, never dispatched. */
export type Verb = Cta | { kind: "open"; label: string };

/** The glance a PR gets on the ledger: a dot for the state's temperature, the
 *  state in words, and the line's one verb. Data, never a sentence. */
export type Glance = {
	dot: "live" | "warn" | "bad" | null;
	word: string;
	/** The word's colour, decided here: a green dot on a resting row is a CI
	 *  fact, not a living state, and stays print. */
	tone: "positive" | "warning" | "critical" | null;
	verb: Verb | null;
	/** The press is on the row (redesign idea 2, ruling 9): true iff the row's
	 *  next move is Brian's press — asked · re-review · a Your-call · work
	 *  owed on his own PR · arming a ready one — so the verb prints without
	 *  hover. Elsewhere the verb waits under the pointer. */
	verbVisible: boolean;
};

const glanceOf = (rowKind: string, glance: Omit<Glance, "tone" | "verbVisible"> & { verbVisible?: boolean }): Glance => ({
	verbVisible: false,
	...glance,
	tone:
		glance.dot === "live"
			? rowKind === "review" || rowKind === "fix"
				? "positive"
				: null
			: glance.dot === "bad"
				? "critical"
				: glance.dot === "warn"
					? "warning"
					: null,
});

type StepFact = { text: string; tone?: "positive" | "warning" | "error" };

/** The temperature of a step, from the same facts the row's glance dot reads
 *  (PR-05): bad is work Brian or a worker owes, warn is a wait, ok is a gate
 *  passed, none is a gate GitHub said nothing about. */
export type StepTone = "bad" | "warn" | "ok" | "none";

/** One step of the desk's ledger — CI, Review, Rebase, Land — the facts
 *  GitHub holds about it and, when a worker moves through it, its state and
 *  the worker's own line. Hollow when nothing moves; the tone paints the
 *  hollow mark so four identical circles never stand over a red CI, a
 *  conflict and three approvals (PR-05). */
export type StepView = {
	id: "ci" | "review" | "rebase" | "land";
	label: string;
	state: "hollow" | "done" | "running";
	tone: StepTone;
	facts: StepFact[];
	hand: string | null;
};

/** The last fix report on one of Brian's PRs, as the desk's first card after
 *  the ledger (PR-06): what the worker concluded, what it asks, the head it
 *  was checked at and the fold it stood in — kept past the lane. */
export type FixReportView = {
	verdict: FixLastReport["report"]["verdict"];
	summary: string;
	questions: string[];
	fold: string;
	/** The head the report is good for: Tend's verified read when it has one,
	 *  else the worker's own word — `verified` says which. */
	sha: string;
	verified: boolean;
	at: string;
	/** The worker that wrote it — the transcript folded under the card. */
	sessionId: string;
};

/** What every row carries for the desk's head: who opened it and how long it
 *  has waited. Null hours when the feed no longer lists the PR. `factsAge`
 *  is how many minutes old the row's GitHub facts are, present only while
 *  the market rests on its cache or the row is past the feed's window
 *  (B2.a) — the row's age wears it as its title. */
export type Head = { author: string; initials: string; waitingHours: number | null; factsAge?: number };

/** The branch-tree position every PR row carries. Null means GitHub's open
 * branch graph did not prove that this PR belongs to a stack. */
type PullRequestStackView = PullRequestStackPosition | null;

type StackAwareRow = { stack: PullRequestStackView };

/** The fold a row files under inside Later (redesign rulings 4, 5): the
 *  plate prints these as inline counts (`waiting 1 · with their author 3 ·
 *  drafts 3`), a fold with no rows does not print. */
export type LaterGroup = "waiting" | "with-author" | "drafts" | "muted";

/** Where the page files the row (ruling 1): decided here, once, so the page
 *  never re-ranks. Your-call rows are always Needs you, lanes always
 *  Working; Brian's and the market's rows say which of the five plates. */
type PlatedRow<Plate extends ScreenPlate> = { plate: Plate };

/* Every row variant's `ctas` type names exactly the presses that are valid in
   that state — the invalid pairing ("Fix" on a PR being fixed) is
   unconstructable here, not hidden in the renderer. */

export type CallDraftRow = StackAwareRow & PlatedRow<"needsYou"> & {
	region: "your-call";
	rowKind: "draft";
	pr: number;
	url: string;
	title: string;
	head: Head;
	glance: Glance;
	steps: StepView[];
	/** The verdict Post will submit is recomputed by the VIEW from these
	 *  findings as Brian's ticks stand — the row carries data only, because
	 *  the daemon serves this draw as JSON and a closure cannot ride it. */
	draft: ReviewDraft;
	/** The findings Post would send now, and the ones dropped out of it. */
	standing: number;
	dropped: number;
	/** The lane that drafted the review — still on the roster, claimed by the
	 *  draft — so the desk can talk to the hand that found these. */
	sessionId: string | null;
	hand: HandView | null;
	/** The banner's three facts as data — who reviewed, as whom, under which
	 *  config. The free-text banner never draws (First Light §5); it still
	 *  stamps the posted body. */
	machine: { agent: string; actingLogin: string; config: string };
	ctas: (Extract<Cta, { kind: "post" }> | Extract<Cta, { kind: "discard" }>)[];
};

export type CallQuestionRow = StackAwareRow & PlatedRow<"needsYou"> & {
	region: "your-call";
	rowKind: "question";
	pr: number;
	url: string;
	title: string;
	head: Head;
	glance: Glance;
	steps: StepView[];
	branch: string;
	question: string;
	questions?: string[];
	questionsGenerated?: boolean;
	/** The worker that asked — its transcript is the question's context; the
	 *  answer itself goes through the `answer` action, which records the
	 *  decision and delegates a fresh fold. */
	sessionId: string | null;
	hand: HandView | null;
	next: string | null;
	nextThen: string[];
	fixReport: FixReportView | null;
	ctas: (Extract<Cta, { kind: "answer" }> | Extract<Cta, { kind: "skip" }>)[];
};

type CallDisagreementRow = StackAwareRow & PlatedRow<"needsYou"> & {
	region: "your-call";
	rowKind: "disagreement";
	pr: number;
	url: string;
	title: string;
	head: Head;
	glance: Glance;
	steps: StepView[];
	branch: string;
	report: string;
	state: string;
	reason: string;
	sessionId: string | null;
	next: string | null;
	nextThen: string[];
	fixReport: FixReportView | null;
	/** Watch again re-cuts the lane; Unwatch (a listed failed/refused lane's
	 *  only other exit short of the merge) ends the watch. */
	ctas: (Extract<Cta, { kind: "fix-again" }> | Extract<Cta, { kind: "unwatch" }>)[];
};

type CallStopRow = StackAwareRow & PlatedRow<"needsYou"> & {
	region: "your-call";
	rowKind: "stop";
	pr: number;
	url: string;
	title: string;
	head: Head;
	glance: Glance;
	steps: StepView[];
	branch: string;
	reason: string;
	sessionId: string | null;
	next: string | null;
	nextThen: string[];
	fixReport: FixReportView | null;
	ctas: Extract<Cta, { kind: "fix-again" }>[];
};

export type YourCallRow = CallDraftRow | CallQuestionRow | CallDisagreementRow | CallStopRow;

export type ReviewingRow = StackAwareRow & PlatedRow<"working"> & {
	region: "reviewing";
	rowKind: "review";
	phase: ReviewRun["phase"];
	pr: number;
	url: string;
	title: string;
	head: Head;
	glance: Glance;
	steps: StepView[];
	live: boolean;
	/** The lane's own session — drawn as its card, the title the way in. */
	sessionId: string | null;
	ctas: Extract<Cta, { kind: "dismiss" }>[];
};

export type FixingRow = StackAwareRow & PlatedRow<"working"> & {
	region: "fixing";
	rowKind: "fix";
	pr: number;
	url: string;
	title: string;
	head: Head;
	glance: Glance;
	steps: StepView[];
	/** The worker standing in this lane; the view draws its session card so
	 *  the title is the way in, exactly as a Worker's is. */
	sessionId: string | null;
	/** What to do next, from GitHub's facts (PR-05); null when the feed no
	 *  longer lists the PR. `nextThen` is the rest of the failing gates in
	 *  order — the desk's faint "then …" clause (ruling 18). */
	next: string | null;
	nextThen: string[];
	/** The last report on this PR — a prior fold's while this one runs. */
	fixReport: FixReportView | null;
	ctas: Extract<Cta, { kind: "stop-fixing" }>[];
};

export type YoursRow = StackAwareRow & PlatedRow<"needsYou" | "yours" | "later"> & {
	region: "yours";
	rowKind: "yours";
	pr: number;
	url: string;
	title: string;
	head: Head;
	glance: Glance;
	steps: StepView[];
	/** What the search matches besides the words: the branch. */
	target: { kind: "branch"; branch: string };
	/** The Linear project this PR's ticket files under; null groups it under
	 *  "No project" — the PR matched no ticket, or the ticket has none. */
	project: string | null;
	/** The fold under Later — `drafts` for a draft of his — null on the other
	 *  plates (ruling 4). */
	laterGroup: LaterGroup | null;
	waitingHours: number;
	ci: CiFacts | null;
	listed: boolean;
	landing: LandingState;
	/** Brian's own conversation on this PR, when he opened one from the desk. */
	hand: HandView | null;
	/** The desk's one line above the ledger: the first failing predicate as
	 *  the action it asks for (PR-05), and the row's word (ruling 7).
	 *  `nextThen` is the rest of the failing gates in order — the desk's
	 *  faint "then …" clause (ruling 18). */
	next: string | null;
	nextThen: string[];
	/** The last fix report kept on this PR (PR-06); null when none, or once
	 *  Brian dismissed it. */
	fixReport: FixReportView | null;
	ctas: (
		| Extract<Cta, { kind: "fix" }>
		| Extract<Cta, { kind: "stop-fixing" }>
		| Extract<Cta, { kind: "unwatch" }>
		| Extract<Cta, { kind: "merge" }>
		| Extract<Cta, { kind: "disarm" }>
		| Extract<Cta, { kind: "stop-hand" }>
	)[];
};

export type MarketGroupId =
	| "asked"
	| "re-review"
	| "volunteers"
	| "waiting"
	| "drafts"
	| "with-author";

export type MarketRow = StackAwareRow & PlatedRow<"needsYou" | "volunteers" | "later"> & {
	region: "market";
	rowKind: "market";
	pr: number;
	url: string;
	title: string;
	head: Head;
	glance: Glance;
	steps: StepView[];
	/** What the search matches besides the words: the short head SHA. */
	target: { kind: "sha"; sha: string };
	/** The Linear project this PR's ticket files under, like YoursRow.project. */
	project: string | null;
	/** The obligation Brian has on this PR (PR-01), in the fixed precedence —
	 *  what `plate` is decided from: asked and re-review file under Needs
	 *  you, volunteers under Volunteers, the rest under Later (ruling 1). */
	group: MarketGroupId;
	/** The fold under Later — the obligation's, `muted` once Brian muted it,
	 *  `drafts` for a draft — null on the other plates (ruling 4). */
	laterGroup: LaterGroup | null;
	waitingHours: number;
	/** The other reviewers GitHub still asks, Brian not among them — the
	 *  desk's lead card says `@mariana also asked` (ruling 22, ledger 311). */
	alsoAsked: string[];
	/** Real detail only — a market row read at digest depth has no CI facts. */
	ci: CiFacts | null;
	hand: HandView | null;
	/** Brian muted this PR at its current head (PR-07): the page files it
	 *  under Later's muted fold instead of its obligation's plate, and the one
	 *  extra press is Unmute. `group` stays what it is — the mute hides the
	 *  obligation, it does not change it. */
	muted: boolean;
	/** `N files · +A −D · C commits` for the desk's facts line under the
	 *  ledger (build brief 14); null until the desk's one read at this head. */
	size: PrSize | null;
	ctas: (Extract<Cta, { kind: "review" }> | Extract<Cta, { kind: "re-review" }> | Extract<Cta, { kind: "stop-hand" }>)[];
};

export type PrsBoard = {
	yourCall: YourCallRow[];
	reviewing: ReviewingRow[];
	fixing: FixingRow[];
	/* Rows stay flat on the wire. The view files projects, then turns shared
	   stack metadata into nested card trees without duplicating domain state. */
	yours: YoursRow[];
	market: MarketRow[];
	/** Draft PRs, Brian's and the market's alike, filed off both lists: a
	 *  draft is not up for review and not up for landing, so it never sits
	 *  between the rows that are. Drawn by its rowKind. */
	draftPrs: (YoursRow | MarketRow)[];
	/** Each switch's own fact, for its header pill (ruling 14): what
	 *  Reviewing would start, what Fixing holds queued and running. The
	 *  status strip and the pilot line under Volunteers are cut. */
	switchFacts: SwitchFacts;
	/** How old the GitHub read is — the subtitle's last clause beside the
	 *  refresh glyph (ruling 15): "2m ago", "42m ago · may be stale" past
	 *  ten minutes. Null before the first read. */
	readAge: string | null;
	/** The read is the last-good cache's — a budget rest, or past the feed's
	 *  window (B2.a): the refresh glyph wears amber and says so. */
	readStale: boolean;
	/** What is left for the footer: the legacy cron's parking. */
	status: string[];
	/** What failed or stopped short — the feed, the board read, the fixing
	 *  lane, the GitHub budget, the pilot's refusal — each a sentence for the
	 *  page's banner (h8), never a fact line (ledger 279). */
	errors: string[];
	/** The two switches, drawn as the header's pills. */
	switches: PrsSwitches;
	reviewPublication: ReviewPublicationPolicy;
	/** owner/name — the page's subtitle prints it first (h5). */
	repository: string;
	/** The rows this context publishes to the daemon's inbox feed (h6):
	 *  every PR that needs you, aged by when its call arrived. */
	inbox: PrInboxRow[];
};

export type PrInboxRow = {
	id: string;
	kind: "pr";
	title: string;
	what: string;
	/** ISO — when the call arrived: the draft's drafting, the lane's start. */
	at: string;
	/** Always true: a Your-call row exists only while it wants Brian. The
	 *  daemon reads attention off this fact, never off `kind` (CFG-04) — a
	 *  `pr` row that stays silent is news, and the Inbox would count
	 *  "0 need you" under a board plate that says otherwise (PR-02). */
	unresolved: true;
	target: { kind: "desk"; key: string };
};

/** One inbox row per Needs-you PR: the reason in the glance's own words. */
export const inboxRowsOf = (yourCall: readonly YourCallRow[], laneStartedAt: ReadonlyMap<number, string | undefined>, drawnAt: string): PrInboxRow[] =>
	yourCall.map((row) => ({
		id: `pr:${row.pr}`,
		kind: "pr",
		title: `#${row.pr}`,
		what: row.glance.word,
		at: row.rowKind === "draft" ? row.draft.draftedAt : (laneStartedAt.get(row.pr) ?? drawnAt),
		unresolved: true,
		target: { kind: "desk", key: String(row.pr) },
	}));

const shortSha = (sha: string): string => sha.slice(0, 7);

const initialsOf = (login: string): string => {
	const letters = login.replace(/[^a-z0-9]/gi, "");
	return letters.slice(0, 2).toUpperCase();
};

/** '14m' · '2h' · '2h5m' · '2d' — how long a lane has run. */
export const elapsedOf = (sinceIso: string, now: number): string => {
	const minutes = Math.max(0, Math.round((now - Date.parse(sinceIso)) / 60_000));
	if (minutes < 60) return `${minutes}m`;
	const hours = Math.floor(minutes / 60);
	if (hours >= DAYS_FROM_HOURS) return `${Math.max(1, Math.round(hours / 24))}d`;
	return minutes % 60 === 0 ? `${hours}h` : `${hours}h${minutes % 60}m`;
};

/* The board has one ordering idea: longest-waiting or longest-running first. */
const compareStartedAt = (
	leftPr: number,
	rightPr: number,
	startedAtByPr: ReadonlyMap<number, string>,
): number => {
	const left = startedAtByPr.get(leftPr);
	const right = startedAtByPr.get(rightPr);
	if (left === undefined) return right === undefined ? leftPr - rightPr : 1;
	if (right === undefined) return -1;
	const byStart = Date.parse(left) - Date.parse(right);
	return byStart === 0 ? leftPr - rightPr : byStart;
};

/** The findings a draft would post now — every one not dropped. */
export const standingFindings = (draft: Pick<ReviewDraft, "findings">): ReviewFinding[] =>
	draft.findings.filter((finding) => finding.dropped !== true);

/** The verdict a set of standing findings posts as: request-changes exists
 *  only for a standing blocker — what the two hands left, not the lane's
 *  first judgment. */
export const verdictForFindings = (
	findings: readonly ReviewFinding[],
): "APPROVE" | "REQUEST_CHANGES" =>
	findings.some((finding) => finding.severity === "blocker") ? "REQUEST_CHANGES" : "APPROVE";

/** The posted body, assembled by the context from the ticked findings —
 *  banner first, then the Phase 6 sections. One `gh` call, no second session
 *  between what Brian approved and what lands. */
export const assembleReviewBody = (
	draft: Pick<ReviewDraft, "banner" | "summary">,
	findings: readonly ReviewFinding[],
): string => {
	const verdict = verdictForFindings(findings) === "REQUEST_CHANGES" ? "Request changes" : "Approve";
	const sections: string[] = [];
	for (const severity of SEVERITIES) {
		const mine = findings.filter((finding) => finding.severity === severity);
		if (mine.length === 0) continue;
		sections.push(
			`## [${severity}]\n\n${mine
				.map((finding) => {
					const anchor = finding.file === "" ? "" : `**${finding.file}${finding.lines === "" ? "" : `:${finding.lines}`}** — `;
					return `- ${anchor}${finding.title}. ${finding.why_it_matters}${
						finding.suggested_fix === "" ? "" : ` Suggested fix: ${finding.suggested_fix}`
					}`;
				})
				.join("\n")}`,
		);
	}
	const summary = draft.summary.trim();
	return [
		draft.banner,
		"",
		"## Overall Verdict",
		"",
		verdict,
		...(summary === "" ? [] : ["", summary]),
		...(sections.length === 0 ? [] : ["", ...sections]),
	].join("\n");
};

// ---------------------------------------------------------------------------
// market precedence — total and disjoint, obligations first, ambient market
// last. The obligation decides the plate (PR-01, redesign ruling 1): asked
// and re-review are Needs you — they are waiting on Brian — volunteers its
// own plate, the rest Later; a flat list sorted by waiting hours could not
// tell Brian which PRs he owes a review. The plate says the obligation, the
// row does not repeat it (review 1.2); the chip rides the row only under
// Later's muted fold, and ⌘K reads the group off the row where no plate stands.
// ---------------------------------------------------------------------------

export const MARKET_PRECEDENCE: { id: MarketGroupId; label: string }[] = [
	{ id: "asked", label: "Asked you" },
	{ id: "re-review", label: "Re-review due" },
	{ id: "volunteers", label: "Needs volunteers" },
	{ id: "waiting", label: "Waiting on others" },
	{ id: "drafts", label: "Drafts" },
	{ id: "with-author", label: "With their author" },
];

/** The plate a market obligation files under (ruling 1), and the fold under
 *  Later where that is the plate. A mute and a draft override it at the row. */
const PLATE_OF_GROUP: Record<MarketGroupId, { plate: MarketRow["plate"]; laterGroup: LaterGroup | null }> = {
	asked: { plate: "needsYou", laterGroup: null },
	"re-review": { plate: "needsYou", laterGroup: null },
	volunteers: { plate: "volunteers", laterGroup: null },
	waiting: { plate: "later", laterGroup: "waiting" },
	drafts: { plate: "later", laterGroup: "drafts" },
	"with-author": { plate: "later", laterGroup: "with-author" },
};

/** A market group in one lowered word — the plate's label, a draft's
 *  'draft': ⌘K's state word for a market row (CK-03, `prStateWord`), where
 *  the plate is not in view, and the market desk's lead card. The board's
 *  own word leads with it under Needs you alone (ruling 8; ledger 314). */
export const obligationWord = (group: MarketGroupId): string =>
	group === "drafts" ? "draft" : (MARKET_PRECEDENCE.find((entry) => entry.id === group)?.label ?? "").toLowerCase();

/* The obligations worth a chip on a muted row, whose own plate is out of view.
   "Drafts" already draws its Draft chip, and the catch-all would put "With
   their author" on most of the market — noise. */
const OBLIGATION_CHIPS: Partial<Record<MarketGroupId, string>> = Object.fromEntries(
	MARKET_PRECEDENCE.filter(
		({ id }) => id !== "drafts" && id !== "with-author",
	).map(({ id, label }) => [id, label.toLowerCase()]),
);

/** How many findings a draft card shows before "N more". */

const reReviewDue = (row: BoardRowFacts, dev: string): boolean => {
	const entry = row.ledger;
	if (entry == null || entry.lastReviewedSha === row.pr.headSha) return false;
	return (
		row.pr.staleApprovers.some((login) => login.toLowerCase() === dev) ||
		row.pr.requestedReviewers.some((login) => login.toLowerCase() === dev)
	);
};

/** Review history and market grouping are independent dimensions. A ledger
 * record makes every later pass a re-review, wherever the row sorts. */
/** A re-review is the targeted closure pass over a review we actually posted.
 *  An entry that never reached a posted review — a failed or dismissed attempt
 *  — leaves the next attempt a first review: billing it to the re-review cap
 *  and briefing it to re-check findings nobody ever published would both be
 *  wrong. */
export const reviewTypeFor = (entry: LedgerEntry | null | undefined): ReviewType =>
	entry == null || entry.lastReviewedSha === null ? "review" : "re-review";

/** The one group a market PR belongs to: the first it matches, in the fixed
 *  precedence. The catch-all makes the market total. */
export const marketGroupFor = (row: BoardRowFacts, dev: string): MarketGroupId => {
	const pr = row.pr;
	if (pr.requestedReviewers.some((login) => login.toLowerCase() === dev)) return "asked";
	if (reReviewDue(row, dev)) return "re-review";
	if (pr.needsVolunteer) return "volunteers";
	if (pr.waitingOnSpecific) return "waiting";
	if (pr.isDraft) return "drafts";
	return "with-author";
};

const summaryFacts = (checks: CheckSummary): CiFacts => {
	if (checks.state === "passing") return { state: "passing", failing: [] };
	if (checks.state === "running") return { state: "running", failing: [] };
	/* The counts ride only a read that named every check (`checksFrom`). */
	const counts = checks.total === undefined || checks.passed === undefined ? {} : { total: checks.total, passed: checks.passed };
	return { state: "failing", failing: checks.failing.slice(0, 3), ...counts };
};

/** CI facts, the one rule: the fresher source wins. GitHub's own checks
 *  (the landing read, Brian's rows) beat the market row's when they were read
 *  after the row was; otherwise the row speaks — and when the row is past its
 *  window, the fact wears its age, because a read nobody has confirmed since
 *  says "running" as a memory, not a state. The first three failing checks
 *  are named, the rest are the count the view can infer. */
const ciFactsOf = (row: BoardRowFacts, now: number): CiFacts | null => {
	const feed = row.detail?.checks ?? null;
	const landing = row.landing?.checks ?? null;
	if (
		landing !== null &&
		(feed === null || Date.parse(row.landing?.readAt ?? "") > Date.parse(row.digestAt))
	) {
		return summaryFacts(landing);
	}
	if (feed === null) return null;
	const facts = summaryFacts(feed);
	const ageMs = Math.max(0, now - Date.parse(row.digestAt));
	return ageMs > STALE_FEED_MS ? { ...facts, ageHours: ageMs / 3_600_000 } : facts;
};

/** The per-fact freshness rule (B2.b), the CI rule above generalised: a
 *  fact read at `at` is current while nothing fresher has been read beside
 *  it, or for the feed's window after it; past that, next to a fresher read,
 *  it is a memory and wears its age in hours. A lane's "22 threads" diagnosed
 *  on 09-01 sat beside a two-minute-old CI mark with nothing telling them
 *  apart (2026-09-11). Undefined when the fact is current or undated. */
export const staleFactAgeHours = (at: string | undefined, freshestReadAt: string, now: number): number | undefined => {
	if (at === undefined) return undefined;
	const readAt = Date.parse(at);
	if (Number.isNaN(readAt) || Date.parse(freshestReadAt) <= readAt) return undefined;
	const ageMs = now - readAt;
	return ageMs > STALE_FEED_MS ? ageMs / 3_600_000 : undefined;
};

/** The facts a PR line prints from the glance word (h5: ≤3 facts): the
 *  compound sentence splits on ' · ', and beside a CI mark the mark's own
 *  glyph goes from every part and a bare colour word that only repeats it
 *  ('green', 'red') goes with it — the ranked glance (PR-07) no longer keeps
 *  CI first, so the failing check's name may stand third — and the first
 *  three stand (ledger 130 a). */
export const lineFactsOf = (word: string, marked: boolean): string[] =>
	word
		.split(" · ")
		.map((part) => part.trim())
		.filter((part) => part.length > 0)
		.map((part) => (marked ? part.replace(/^[✓✕◐] /, "") : part))
		.filter((part) => !(marked && /^(green|red|running)$/i.test(part)))
		.slice(0, 3);

/** A stale fact's age, as the ledger prints ages: minutes under an hour
 *  (a fact past the ten-minute window is not "0h ago"), hours, days past two. */
export const ageWord = (hours: number): string =>
	`${hours >= 48 ? `${Math.round(hours / 24)}d` : hours >= 1 ? `${Math.round(hours)}h` : `${Math.round(hours * 60)}m`} ago`;

/** Honest reviewable wording [F9]: the digest's `reviewable` conflates
 *  CI-green AND CodeRabbit-approved-at-head, so it is never a plain "CI"
 *  fact — a chip that says exactly what it is. The fact is the PR's, from
 *  the market read alone; whether a detail read is cached beside it changes
 *  nothing about the PR (PR-01), so the chip no longer keys on `detail`. */
const marketReviewableChips = (row: BoardRowFacts): string[] =>
	row.pr.reviewable ? ["CI + CodeRabbit at head"] : [];

/** What the ledger knows about Brian's last posted review on a market PR,
 *  said on the row rather than folded into the verb (PR-01): the SHA it
 *  covered and whether the head has moved since. A row without a posted
 *  review says nothing. */
export const reviewedWord = (entry: LedgerEntry | null | undefined, headSha: string): string | null =>
	entry == null || entry.lastReviewedSha === null
		? null
		: joinWords([`you reviewed ${shortSha(entry.lastReviewedSha)}`, entry.lastReviewedSha === headSha ? null : "head moved"]);

/** The press a market row leads with, by obligation, never by history: Review
 *  where Brian is asked or the PR wants volunteers, Re-review where his review
 *  went stale, and the door onto the desk elsewhere — the verb on a PR that
 *  waits on other people or sits with its author is Open; Review stays one
 *  keystroke away on the desk (ruling 2). */
export const marketVerbFor = (
	group: MarketGroupId,
	pr: number,
): Extract<Cta, { kind: "review" | "re-review" }> | Extract<Verb, { kind: "open" }> => {
	if (group === "asked" || group === "volunteers") return press("review", "Review", pr);
	if (group === "re-review") return press("re-review", "Re-review", pr);
	return { kind: "open", label: "Open" };
};

/** Each switch's own fact, for the header pill that is the switch (ruling
 *  14): Reviewing carries the PRs the pilot would start, in its order — the
 *  pill prints the count, the tooltip and ⋯ name them — and Fixing carries
 *  the queue's size and the PRs running now. Numbers, not sentences: the
 *  pill decides how much to say, and a pill with nothing to say prints only
 *  its state. `wouldStart` is empty while Reviewing is on (the pilot spawns
 *  instead of planning); every running lane while Fixing is off is Brian's
 *  own press (fixing.ts: `{ pr }` launches), and the PR itself is on its
 *  Working row. Replaces the status strip and the pilot line under
 *  Volunteers (PR-04, review 1.3 — both cut). */
export type SwitchFacts = {
	reviewing: { on: boolean; wouldStart: number[] };
	fixing: { on: boolean; queued: number; running: number[] };
};

export const switchFactsOf = (region: Pick<PrsRegion, "switches" | "fixing" | "wouldReview">): SwitchFacts => {
	const lanes = region.fixing?.lanes ?? [];
	return {
		reviewing: { on: region.switches.reviewing, wouldStart: region.wouldReview.map((decision) => decision.pr) },
		fixing: {
			on: region.switches.fixing,
			queued: lanes.filter((lane) => lane.state === "queued").length,
			running: lanes.filter((lane) => lane.region === "fixing").map((lane) => lane.pr),
		},
	};
};

/** How old the GitHub read is, for the subtitle's last clause (ruling 15):
 *  "just now" · "2m ago" · "42m ago · may be stale" past the feed's window.
 *  Null before the first read. */
export const readAgeOf = (feed: PrsRegion["feed"]): string | null =>
	feed === null
		? null
		: `${feed.ageMinutes === 0 ? "just now" : `${feed.ageMinutes}m ago`}${feed.stale ? " · may be stale" : ""}`;

const laneChildren = (
	lane: ReviewLaneView,
): { children: LaneChildView[]; progress: { done: number; total: number } | null } => {
	const children = [...lane.children].sort((left, right) =>
		(left.startedAt ?? "").localeCompare(right.startedAt ?? ""),
	);
	if (children.length === 0) return { children: [], progress: null };
	const done = children.filter(
		(child) => child.state === "returned" || child.state === "archived",
	).length;
	const live = children.findIndex(
		(child) => child.state === "running" || child.state === "pending",
	);
	return {
		children,
		/* "n of m" is the step the stack is ON: the live step, or every step
		   when nothing is live. */
		progress: { done: live === -1 ? done : live + 1, total: children.length },
	};
};

// ---------------------------------------------------------------------------
// the glance and the desk — one word per state, one ledger of four steps
// ---------------------------------------------------------------------------

const CI_GLYPH: Record<CiFacts["state"], string> = { passing: "✓", running: "◐", failing: "✕" };

/** CI as one word for the ledger line: the glyph and, when red, the NAME of
 *  the first failing check — the check is the state. */
const ciWord = (ci: CiFacts | null): string | null => {
	if (ci === null) return null;
	const word =
		ci.state === "passing" ? "✓ green" : ci.state === "running" ? "◐ running" : `✕ ${ci.failing[0] ?? "failing"}`;
	return ci.ageHours === undefined ? word : `${word} · ${ageWord(ci.ageHours)}`;
};

/** The line's word for a market row: its facts by rank (PR-07). Under Needs
 *  you the obligation leads it (ruling 8; ledger 314) — `asked you · CI +
 *  CodeRabbit at head`: Needs you holds asks and re-reviews alike, so the
 *  word says which. Under Volunteers and Later the plate or the fold says
 *  it and the word is the next fact — CI, "you reviewed 9f3e2a1 · head
 *  moved", the reviewable chip — or empty (review 1.2 was `needs volunteers`
 *  under Volunteers, `with their author` under With their author); a muted
 *  row carries it behind `muted`, its plate out of view, and ⌘K reads the
 *  group off the row itself (`prStateWord`). */
const marketWord = (facts: readonly GlanceFact[]): string => glanceWord(facts);

/** CI as a ranked glance fact: a red check outranks the watch and the
 *  queue, a running one sits with the queue, green last. */
const ciFact = (ci: CiFacts | null): GlanceFact =>
	fact(ci === null || ci.state === "passing" ? "green" : ci.state === "failing" ? "ci-failing" : "queued", ciWord(ci));

const ciDot = (ci: CiFacts | null): Glance["dot"] =>
	ci === null ? null : ci.state === "passing" ? "live" : ci.state === "running" ? "warn" : "bad";

/** Review and branch facts that require work belong in the same glance as CI.
 *  Keeping them only in the desk's step ledger allowed the headline to call a
 *  watched PR clean while the Review step said changes were requested. */
const fixAttention = (
	row: BoardRowFacts,
): { facts: GlanceFact[]; needsWork: boolean; waiting: boolean } => {
	const detail = row.detail;
	const facts: GlanceFact[] = [];
	if (detail?.changesRequestedAtHead.length) {
		facts.push(
			fact("changes", `changes requested · ${detail.changesRequestedAtHead.map((login) => `@${login}`).join(", ")}`),
		);
	}
	if (detail?.hasConflict) facts.push(fact("conflict", "conflict"));
	/* CI, human changes and conflict already have richer local renderings. The
	   remaining matches still come from the same rule list rather than a
	   second classifier in the view. Old cached rows fall back to their
	   authorReasons until the next market read upgrades them. A rule that
	   waits on someone else ranks as waiting; one that wants work ranks with
	   the change requests it usually is (PR-07). */
	const workRules = row.pr.workRules;
	const extra: GlanceFact[] = workRules === undefined
		? (row.pr.authorReasons ?? [])
			.filter((reason) => reason.startsWith("CR "))
			.map((reason) => fact(reason.toLowerCase().includes("pending") ? "waiting" : "changes", reason))
		: workRules
			.filter((match) =>
				!match.id.startsWith("ci-") &&
				match.id !== "human-changes" &&
				match.id !== "merge-conflict",
			)
			.map((match) => fact(match.disposition === "waiting" ? "waiting" : "changes", match.label));
	for (const entry of extra) if (!facts.some((held) => held.text === entry.text)) facts.push(entry);
	const legacyNeedsWork =
		workRules === undefined &&
		extra.some((entry) => entry.rank !== "waiting");
	return {
		facts,
		needsWork:
			detail?.hasConflict === true ||
			(detail?.changesRequestedAtHead.length ?? 0) > 0 ||
			legacyNeedsWork ||
			(workRules?.some((match) => match.disposition !== "waiting") ?? false),
		waiting: workRules?.some((match) => match.disposition === "waiting") ?? false,
	};
};

/** CI as the desk's step facts: every failing check by name. */
const ciStepFacts = (ci: CiFacts | null): StepFact[] => {
	if (ci === null) return [];
	const facts: StepFact[] =
		ci.state === "passing"
			? [{ text: `${CI_GLYPH.passing} green at head`, tone: "positive" }]
			: ci.state === "running"
				? [{ text: `${CI_GLYPH.running} running`, tone: "warning" }]
				: ci.failing.map((name) => ({ text: `${CI_GLYPH.failing} ${name}`, tone: "error" }));
	/* Beside the failing check, how much of CI is green — a read that named
	   every check says "12 of 13 green"; the digest's rolled-up state cannot. */
	if (ci.state === "failing" && ci.total !== undefined && ci.passed !== undefined) {
		facts.push({ text: `${ci.passed} of ${ci.total} green` });
	}
	/* The age is a fact of its own, in the muted voice: the state stays
	   the state, the reader sees how old it is. */
	return ci.ageHours === undefined ? facts : [...facts, { text: ageWord(ci.ageHours) }];
};

const landingStepFacts = (landing: LandingState | null): StepFact[] => {
	if (landing === null) return [];
	switch (landing.kind) {
		case "armed":
			return [{ text: "auto merge on", tone: "positive" }];
		case "queued":
			return [
				{ text: "auto merge on", tone: "positive" },
				{
					text: `queue ${landing.position ?? "–"}${landing.enqueuedAt === null ? "" : ` · ${landing.enqueuedAt}`}`,
				},
			];
		case "ejected":
			return [{ text: `dropped from the queue · ${landing.reason}`, tone: "error" }];
		case "merged":
			return [{ text: "merged", tone: "positive" }];
		case "ready":
			return [{ text: "ready to merge", tone: "positive" }, { text: "auto merge off" }];
		case "plain":
			return [{ text: "auto merge off" }];
	}
};

/* The feed's hours are how long the PR has WAITED for a review — zero on
   a PR nobody is waiting on — so a zero prints as no age at all rather than
   "0h" (Brian, 2026-08-28). */
const headOf = (row: BoardRowFacts | undefined, author = ""): Head => {
	const login = row?.pr.author ?? author;
	const hours = row?.pr.waitingHours ?? 0;
	/* An age that would print as "0h" is no age: the row says nothing rather
	   than a zero. */
	return {
		author: login,
		initials: initialsOf(login),
		waitingHours: Math.round(hours) > 0 ? hours : null,
		...(row?.factsAge === undefined ? {} : { factsAge: row.factsAge }),
	};
};

/* ——— the four gates as facts, read once for the steps, the glance and the
   Next line (PR-05): one reading of GitHub, never three. ——— */

/** The CodeRabbit words a row carries: the work-rule labels, or the older
 *  cached row's `CR …` reasons until the next market read upgrades it. */
const codeRabbitFactsOf = (row: BoardRowFacts): string[] => {
	const rules = row.pr.workRules;
	return rules === undefined
		? (row.pr.authorReasons ?? []).filter((reason) => reason.startsWith("CR "))
		: rules.filter((match) => match.id.startsWith("coderabbit-")).map((match) => match.label);
};

const CR_CHANGES = "CR requested changes";

/** GitHub's merge-state words as the row carries them: the landing read's
 *  when Brian's row has one, the market read's otherwise. */
const mergeWordsOf = (row: BoardRowFacts): { mergeable: string | null; mergeState: string | null } => ({
	mergeable: row.landing?.mergeable ?? row.pr.mergeable ?? null,
	mergeState: row.landing?.mergeStateStatus ?? row.pr.mergeState ?? null,
});

const hasConflict = (row: BoardRowFacts): boolean =>
	row.detail?.hasConflict === true || mergeWordsOf(row).mergeable === "CONFLICTING";

const isBehind = (row: BoardRowFacts): boolean => mergeWordsOf(row).mergeState === "BEHIND";

const ciTone = (ci: CiFacts | null): StepTone =>
	ci === null ? "none" : ci.state === "failing" ? "bad" : ci.state === "running" ? "warn" : "ok";

/** Review: a change request is work (bad), an open ask or a pending bot pass
 *  is a wait (warn), an approval with nothing outstanding is a gate passed. */
const reviewTone = (row: BoardRowFacts | undefined): StepTone => {
	if (row === undefined) return "none";
	const detail = row.detail;
	const codeRabbit = codeRabbitFactsOf(row);
	if ((detail?.changesRequestedAtHead.length ?? 0) > 0 || codeRabbit.includes(CR_CHANGES)) return "bad";
	if (row.pr.requestedReviewers.length > 0 || codeRabbit.length > 0) return "warn";
	if ((detail?.approvalsAtHead ?? 0) > 0) return "ok";
	return "none";
};

/** Rebase: a conflict is work, behind the base is a wait for a rebase, a
 *  mergeable branch is clean; a row GitHub has not judged says nothing. */
const rebaseTone = (row: BoardRowFacts | undefined): StepTone => {
	if (row === undefined) return "none";
	if (hasConflict(row)) return "bad";
	if (isBehind(row)) return "warn";
	return mergeWordsOf(row).mergeable === "MERGEABLE" ? "ok" : "none";
};

/** Land: the queue dropped it (bad); it is queued, armed, ready or merged
 *  (ok); nothing is set (none). Armed reads ok: the gates above say why it
 *  has not landed. */
const landTone = (landing: LandingState | null): StepTone =>
	landing === null || landing.kind === "plain" ? "none" : landing.kind === "ejected" ? "bad" : "ok";

/** The desk's four steps from GitHub's facts alone — every mark hollow, each
 *  wearing its tone; a worker's folds fill the marks in (`withFolds`). */
export const stepsOf = (
	row: BoardRowFacts | undefined,
	landing: LandingState | null,
	extra: { draft?: ReviewDraft; branch?: string } = {},
	/** The clock a stale feed fact's age is measured by. */
	now: number = Date.now(),
): StepView[] => {
	const detail = row?.detail ?? null;
	const review: StepFact[] = [];
	if (detail !== null && detail.changesRequestedAtHead.length > 0) {
		review.push({
			text: `changes requested · ${detail.changesRequestedAtHead.map((login) => `@${login}`).join(", ")}`,
			tone: "error",
		});
	}
	if (row !== undefined) {
		for (const text of codeRabbitFactsOf(row)) {
			review.push({ text, ...(text === CR_CHANGES ? { tone: "error" as const } : {}) });
		}
	}
	if (detail !== null && detail.approvalsAtHead > 0) {
		review.push({ text: `approved ×${detail.approvalsAtHead}`, tone: "positive" });
	}
	if (row !== undefined && row.pr.requestedReviewers.length > 0) {
		review.push({ text: `asked · ${row.pr.requestedReviewers.map((login) => `@${login}`).join(", ")}` });
	}
	if (extra.draft !== undefined) {
		const standing = standingFindings(extra.draft).length;
		review.push({ text: `this draft · ${standing} finding${standing === 1 ? "" : "s"}` });
	}
	const head = detail?.headRefName ?? row?.pr.headRefName ?? extra.branch ?? "";
	const base = detail?.baseRefName ?? "";
	const rebase: StepFact[] = head === "" ? [] : [{ text: base === "" ? head : `${head} → ${base}` }];
	if (row !== undefined && hasConflict(row)) rebase.push({ text: "conflict", tone: "error" });
	/* An amber mark needs its word: behind the base is a fact of its own. */
	else if (row !== undefined && isBehind(row)) rebase.push({ text: `behind ${base === "" ? "base" : base}`, tone: "warning" });
	const ci = row === undefined ? null : ciFactsOf(row, now);
	return [
		{ id: "ci", label: "CI", state: "hollow", tone: ciTone(ci), facts: ciStepFacts(ci), hand: null },
		{ id: "review", label: "Review", state: "hollow", tone: reviewTone(row), facts: review, hand: null },
		{ id: "rebase", label: "Rebase", state: "hollow", tone: rebaseTone(row), facts: rebase, hand: null },
		{ id: "land", label: "Land", state: "hollow", tone: landTone(landing), facts: landingStepFacts(landing), hand: null },
	];
};

/** The failing gates, in the fixed order draft → conflict → behind → CI →
 *  change requests → approvals, each phrased as the action it asks for
 *  (PR-05); when none fails, the one landing word — armed, queued, ready to
 *  merge — or nothing, when the PR is merged or GitHub has not judged it.
 *  The first is the desk's Next and the row's word (ruling 7), the rest the
 *  desk's faint "then …" clause (ruling 18) — same predicates, one reading.
 *  Pure; only Brian's rows draw it (a market PR is not his to move). */
export const nextStepsOf = (
	row: BoardRowFacts,
	landing: LandingState,
	now: number = Date.now(),
): string[] => {
	const detail = row.detail;
	const base = detail?.baseRefName ?? row.pr.baseRefName ?? "main";
	const gates: string[] = [];
	if (row.pr.isDraft || row.landing?.isDraft === true) gates.push("mark it ready for review — draft");
	if (hasConflict(row)) gates.push(`rebase onto ${base} — conflict`);
	else if (isBehind(row)) gates.push(`rebase onto ${base} — behind`);
	const ci = ciFactsOf(row, now);
	if (ci?.state === "failing") {
		const [first, ...rest] = ci.failing;
		gates.push(`fix CI — ${first ?? "failing"}${rest.length === 0 ? "" : ` +${rest.length}`}`);
	} else if (ci?.state === "running") gates.push("wait for CI — running");
	const requesters = detail?.changesRequestedAtHead ?? [];
	if (requesters.length > 0) {
		gates.push(`answer ${requesters.map((login) => `@${login}`).join(", ")}'s change request${requesters.length === 1 ? "" : "s"}`);
	}
	if (codeRabbitFactsOf(row).includes(CR_CHANGES)) gates.push("answer CodeRabbit's change request");
	/* BLOCKED with green CI, no conflict and no change request is branch
	   protection short of approvals; GitHub does not say how many it wants. */
	if (mergeWordsOf(row).mergeState === "BLOCKED") {
		const approvals = detail?.approvalsAtHead ?? 0;
		gates.push(approvals === 0 ? "needs an approval" : `needs another approval — approved ×${approvals}`);
	}
	if (gates.length > 0) return gates;
	/* Ready says so; the press beside it is Auto merge (ruling 17), never
	   "press On" — On is not a word on a row. */
	if (landing.kind === "ready") return ["ready to merge"];
	if (landing.kind === "armed") return ["auto merge on — lands when the gates pass"];
	if (landing.kind === "queued") return [`in the merge queue${landing.position === null ? "" : ` · ${landing.position}`}`];
	/* An ejected row (the queue held it once, `landingStateOf`) may still be
	   landable now; the facts say so. */
	if (isReadyToMerge(row)) return ["ready to merge"];
	return [];
};

/** The desk's one line above the ledger (PR-05): the first failing gate. */
export const nextStepOf = (row: BoardRowFacts, landing: LandingState, now: number = Date.now()): string | null =>
	nextStepsOf(row, landing, now)[0] ?? null;

/** The kept report as the desk draws it (PR-06). */
const fixReportOf = (kept: FixLastReport | undefined): FixReportView | null =>
	kept === undefined
		? null
		: {
				verdict: kept.report.verdict,
				summary: kept.report.summary,
				questions: kept.report.questions ?? [],
				fold: kept.fold,
				sha: kept.verifiedSha ?? kept.report.headSha,
				verified: kept.verifiedSha !== undefined,
				at: kept.report.observedAt,
				sessionId: kept.sessionId,
			};

type FoldLike = { kind: "rebase" | "conflict" | "ci" | "review"; label: string; state: string; attempt: number; summary?: string };
/** A lane as `withFolds` reads it: its folds and when they were diagnosed. */
type LaneLike = { folds: readonly FoldLike[]; diagnosedAt?: string };

const STEP_OF_FOLD: Record<FoldLike["kind"], StepView["id"]> = {
	rebase: "rebase",
	conflict: "rebase",
	ci: "ci",
	review: "review",
};

/** A fix lane's folds, laid over the steps: the fold's state is the mark,
 *  its label a fact, its summary the worker's hand. A fold's facts are the
 *  lane's diagnosis, frozen at its time (B2.b): next to a fresher row read
 *  they wear that diagnosis's age, so a ten-day-old thread count no longer
 *  passes for today's. */
const withFolds = (steps: StepView[], lane: LaneLike, row: BoardRowFacts | undefined, now: number): StepView[] =>
	steps.map((step) => {
		const fold = lane.folds.find((candidate) => STEP_OF_FOLD[candidate.kind] === step.id);
		if (fold === undefined) return step;
		/* A fold is labelled `CI · 30 failing suites` — its step's name first;
		   on the step itself that name is the mark's, so the fact drops it. */
		const prefix = `${step.label} · `;
		const facts: StepFact[] = [
			...step.facts,
			{ text: fold.label.startsWith(prefix) ? fold.label.slice(prefix.length) : fold.label },
		];
		if (fold.attempt > 1) facts.push({ text: `attempt ${fold.attempt}` });
		if (fold.state !== "done" && fold.state !== "running" && fold.state !== "queued") {
			facts.push({ text: fold.state, tone: fold.state === "needs-brian" ? "warning" : "error" });
		}
		const ageHours = row === undefined ? undefined : staleFactAgeHours(lane.diagnosedAt, row.observedAt, now);
		if (ageHours !== undefined) facts.push({ text: ageWord(ageHours) });
		return {
			...step,
			state: fold.state === "done" ? "done" : fold.state === "running" ? "running" : "hollow",
			facts,
			hand: fold.summary ?? null,
		};
	});

const joinWords = (words: readonly (string | null)[]): string =>
	words.filter((word): word is string => word !== null && word !== "").join(" · ");

/* The glance's facts by rank (PR-07). A line that printed every fact it knew
   — "✓ green · CR pending · watched · failed · returned without reporting
   after one relaunch · dropped from the queue · BLOCKED" — was a ledger, not
   a glance. Every fact names its rank; the word prints the three that rank
   highest, in rank order, site order among equals. `lead` is the row's own
   state ("with you", "fixing 2 of 3", "draft") and stands first; `note` is
   colour — an attempt count, a reason, a prior review — and is the first
   cut. The desk's step ledger keeps every fact. */
const GLANCE_RANKS = [
	"lead",
	"changes",
	"conflict",
	"ci-failing",
	"blocked",
	"stopped",
	"waiting",
	"watched",
	"queued",
	"green",
	"note",
] as const;
export type GlanceRank = (typeof GLANCE_RANKS)[number];
export type GlanceFact = { rank: GlanceRank; text: string | null };
/** How many facts a glance prints (h5, PR-07). */
const GLANCE_CAP = 3;
const fact = (rank: GlanceRank, text: string | null): GlanceFact => ({ rank, text });

export const glanceWord = (facts: readonly GlanceFact[]): string =>
	facts
		.flatMap((entry, index) => (entry.text === null || entry.text === "" ? [] : [{ text: entry.text, rank: GLANCE_RANKS.indexOf(entry.rank), index }]))
		.sort((left, right) => left.rank - right.rank || left.index - right.index)
		.slice(0, GLANCE_CAP)
		.map((entry) => entry.text)
		.join(" · ");

/* A parked fix lane's state on Brian's row: the queue ranks with the queue,
   a lane that finished is colour, everything else stopped short. */
const LANE_STATE_RANK: Partial<Record<FixingView["lanes"][number]["state"], GlanceRank>> = {
	queued: "queued",
	complete: "note",
	reported: "note",
};

/** The board, decided as data. Region membership is a state: a row rises into
 *  a lane when its work starts and falls back when the work is done AND read —
 *  and the Your-call rows are never drawn as in flight, because work parked on
 *  Brian is not in flight. */
export const computeBoard = (region: PrsRegion, now: number): PrsBoard => {
	const dev = region.dev.ghLogin.toLowerCase();
	const rowsByPr = new Map(region.rows.map((row) => [row.pr.pr, row]));
	/* The market digest now carries branch topology, but a durable cache from an
	   older Tend may not. Current detail is equivalent GitHub branch truth, so
	   prefer it and let old cached rows recover their stack on the next draw. */
	const pullRequestStacks = buildPullRequestStacks(
		region.rows.map((row) => ({
			...row.pr,
			headRefName: row.detail?.headRefName ?? row.pr.headRefName,
			baseRefName: row.detail?.baseRefName ?? row.pr.baseRefName,
			isCrossRepository: row.detail?.isCrossRepository ?? row.pr.isCrossRepository,
		})),
	);
	const stackOf = (pr: number): PullRequestStackView => {
		const position = pullRequestStacks.byPr.get(pr);
		return position === undefined
			? null
			: { ...position, prs: [...position.prs] };
	};
	/* Brian's PR session glances "with you" first and offers the press that
	   ends it. `hand` remains the persisted internal vocabulary. */
	const handOf = (pr: number): HandView | null => region.hands[String(pr)] ?? null;
	const endSession = (pr: number): Extract<Cta, { kind: "stop-hand" }> => press("stop-hand", "End session", pr);
	/* Every mention of a PR is a door to GitHub: the feed's own address when
	   the PR is listed, the repository's pull address when a lane outlives
	   its listing. */
	const urlOf = (pr: number): string =>
		rowsByPr.get(pr)?.pr.url ?? `https://github.com/${region.repository}/pull/${pr}`;
	const fixByPr = new Map((region.fixing?.lanes ?? []).map((lane) => [lane.pr, lane]));
	const listed = new Set(region.fixing?.listed ?? []);
	/* The desk's Next line and report card (PR-05, PR-06), for Brian's rows
	   only: a lane that outlived its listing has no facts to read a Next
	   from; the kept report is keyed by PR and outlives the lane. */
	const nextOf = (facts: BoardRowFacts | undefined, landing: LandingState | null): { next: string | null; nextThen: string[] } => {
		const [next = null, ...nextThen] = facts === undefined || landing === null ? [] : nextStepsOf(facts, landing, now);
		return { next, nextThen };
	};
	/* A stack child whose base is another open PR lands after it (ruling
	   13): the fact rides the row's word, never a "1 inside" chip. */
	const landsAfterOf = (stack: PullRequestStackView): string | null =>
		stack !== null && stack.parentPr !== null && rowsByPr.has(stack.parentPr) ? `lands after #${stack.parentPr}` : null;
	const keptReportOf = (pr: number): FixReportView | null => fixReportOf(region.fixing?.reports?.[String(pr)]);
	/* The project a PR files under: its ticket's project, from the title first
	   and the branch second — the same extraction the review brief uses. */
	const projectFor = (row: BoardRowFacts): string | null =>
		row.ticket === null ? null : (region.projects[row.ticket] ?? null);

	/* Your call: parked on a decision only Brian can make. Computed first so
	   nothing below also claims these PRs. */
	const yourCall: YourCallRow[] = [];
	const claimed = new Set<number>();
	for (const draft of Object.values(region.drafts)) {
		const row = rowsByPr.get(draft.pr);
		claimed.add(draft.pr);
		const standing = standingFindings(draft);
		/* Every Your-call verb is Brian's press — Post, Answer, Watch again —
		   so it stands on the row (ruling 9). */
		yourCall.push({
			stack: stackOf(draft.pr),
			plate: "needsYou",
			region: "your-call",
			rowKind: "draft",
			pr: draft.pr,
			url: urlOf(draft.pr),
			title: row?.pr.title ?? draft.summary,
			head: headOf(row),
			glance: glanceOf("draft", {
				dot: "warn",
				word: glanceWord([
					fact("lead", "draft"),
					fact("note", `${standing.length} finding${standing.length === 1 ? "" : "s"}`),
					fact("note", verdictForFindings(standing) === "REQUEST_CHANGES" ? "request changes" : "approve"),
				]),
				verb: { kind: "open", label: "Post" },
				verbVisible: true,
			}),
			steps: stepsOf(row, null, { draft }, now),
			draft,
			standing: standing.length,
			dropped: draft.findings.length - standing.length,
			sessionId:
				draft.sessionId ?? region.lanes.find((lane) => lane.pr === draft.pr)?.sessionId ?? null,
			hand: handOf(draft.pr),
			machine: {
				agent: REVIEW_AGENT,
				actingLogin: region.dev.ghLogin,
				config: REVIEW_AGENT_CONFIG,
			},
			ctas: [press("post", "Post", draft.pr), press("discard", "Discard", draft.pr)],
		});
	}
	for (const lane of region.fixing?.lanes ?? []) {
		if (lane.region !== "your-call") continue;
		claimed.add(lane.pr);
		const laneRow = rowsByPr.get(lane.pr);
		const laneHead = headOf(laneRow, region.dev.ghLogin);
		const laneLanding = laneRow === undefined ? null : landingStateOf(laneRow, true);
		const laneSteps = withFolds(stepsOf(laneRow, laneLanding, { branch: lane.branch }, now), lane, laneRow, now);
		const laneNext = nextOf(laneRow, laneLanding);
		const laneReport = keptReportOf(lane.pr);
		if (lane.state === "needs-brian") {
			yourCall.push({
				stack: stackOf(lane.pr),
				plate: "needsYou",
				region: "your-call",
				rowKind: "question",
				pr: lane.pr,
				url: urlOf(lane.pr),
				title: lane.title,
				head: laneHead,
				glance: glanceOf("question", {
					dot: "warn",
					word: glanceWord([fact("lead", "asks you"), fact("note", lane.reason ?? null)]),
					verb: { kind: "open", label: "Answer" },
					verbVisible: true,
				}),
				steps: laneSteps,
				branch: lane.branch,
				question: lane.reason ?? "",
				questions: lane.report?.questions ?? [],
				sessionId: lane.sessionId ?? null,
				hand: handOf(lane.pr),
				...laneNext,
				fixReport: laneReport,
				ctas: [press("answer", "Answer", lane.pr), press("skip", "Skip", lane.pr)],
			});
			continue;
		}
		if (lane.state === "disagreement" || lane.state === "failed" || lane.state === "refused") {
			/* A failed or refused lane is Brian's call (his ruling, 2026-09-11):
			   it never leaves the watched state quietly. The word is what went
			   wrong — "fix failed · returned without reporting ×2" — and the
			   presses are Watch again or, while listed, Unwatch. */
			const report = lane.report;
			const failed = lane.state !== "disagreement";
			yourCall.push({
				stack: stackOf(lane.pr),
				plate: "needsYou",
				region: "your-call",
				rowKind: "disagreement",
				pr: lane.pr,
				url: urlOf(lane.pr),
				title: lane.title,
				head: laneHead,
				glance: glanceOf("disagreement", {
					dot: "bad",
					word: glanceWord([fact("lead", failed ? `fix ${lane.state}` : "disagrees"), fact("note", lane.reason ?? null)]),
					verb: press("fix-again", "Watch again", lane.pr),
					verbVisible: true,
				}),
				steps: laneSteps,
				branch: lane.branch,
				report: report === undefined ? "" : `reported ${report.verdict}`,
				state: failed ? lane.state : (lane.reason ?? ""),
				reason: lane.reason ?? "",
				sessionId: lane.sessionId ?? null,
				...laneNext,
				fixReport: laneReport,
				ctas: [
					press("fix-again", "Watch again", lane.pr),
					...(failed && lane.listed ? [press("unwatch", "Unwatch", lane.pr)] : []),
				],
			});
			continue;
		}
		const unanswered = lane.state === "stop-unanswered";
		yourCall.push({
			stack: stackOf(lane.pr),
			plate: "needsYou",
			region: "your-call",
			rowKind: "stop",
			pr: lane.pr,
			url: urlOf(lane.pr),
			title: lane.title,
			head: laneHead,
			glance: glanceOf("stop", {
				dot: unanswered ? "bad" : "warn",
				word: unanswered ? "report unanswered" : glanceWord([fact("lead", "stopped"), fact("note", lane.reason ?? null)]),
				verb: unanswered ? press("fix-again", "Watch again", lane.pr) : null,
				verbVisible: unanswered,
			}),
			steps: laneSteps,
			branch: lane.branch,
			reason: lane.reason ?? "",
			sessionId: lane.sessionId ?? null,
			...laneNext,
			fixReport: laneReport,
			/* A lane still answering its stop offers nothing — the reason says
			   what it waits for; an unanswered one can be run again. */
			ctas: lane.state === "stop-unanswered" ? [press("fix-again", "Watch again", lane.pr)] : [],
		});
	}

	/* Reviewing: a review lane is live on the PR, or returned with its outcome
	   unread. A preview draft awaiting Post lives in Your call instead — the
	   lane's outcome needs a decision, not a lane. */
	const reviewing: ReviewingRow[] = [];
	const reviewStartedAt = new Map<number, string>();
	for (const view of region.lanes) {
		if (claimed.has(view.pr)) continue;
		claimed.add(view.pr);
		const row = rowsByPr.get(view.pr);
		const report = region.reports[String(view.pr)] ?? null;
		const failed = row?.ledger?.status === "failed";
		const starting = view.phase !== "running";
		const workerLive = starting || view.state === "running" || view.state === "pending";
		/* Publication completes the review even while its conversation winds down. */
		const live = report?.verdict !== "posted" && workerLive;
		reviewStartedAt.set(view.pr, view.startedAt);
		const { progress } = laneChildren(view);
		const reviewNotice = region.reviewNotices[String(view.pr)];
		const ctas: ReviewingRow["ctas"] = [];
		if (!workerLive && view.sessionId !== null) {
			ctas.push(dismissPress("Dismiss", view.sessionId));
		}
		const reviewSteps = stepsOf(row, null, {}, now).map((step): StepView =>
			step.id !== "review"
				? step
				: {
						...step,
						state: live ? "running" : report?.verdict === "posted" ? "done" : "hollow",
						facts: [
							...step.facts,
							{
								text: joinWords([
									"this review",
									progress === null ? null : `${progress.done} of ${progress.total}`,
									view.attempt > 1 ? `attempt ${view.attempt}` : null,
									report === null ? null : report.verdict,
								]),
							},
						],
						hand: report?.summary ?? null,
					},
		);
		reviewing.push({
			stack: stackOf(view.pr),
			plate: "working",
			region: "reviewing",
			rowKind: "review",
			phase: view.phase,
			pr: view.pr,
			url: urlOf(view.pr),
			title: row?.pr.title ?? `PR #${view.pr}`,
			head: headOf(row),
			glance: glanceOf("review", {
				dot: live ? "live" : null,
				word: glanceWord([
					fact(
						"lead",
						starting
							? `starting review · ${elapsedOf(view.startedAt, now)}`
							: live
								? progress === null
									? `reviewing · ${elapsedOf(view.startedAt, now)}`
									: `reviewing ${progress.done} of ${progress.total} · ${elapsedOf(view.startedAt, now)}`
								: "reviewed",
					),
					fact("note", view.attempt > 1 ? `attempt ${view.attempt}` : null),
					fact("stopped", report?.verdict === "posted" ? null : view.stoppedReason ?? null),
					fact("stopped", failed === true && report?.verdict !== "posted" ? "failed" : null),
					fact("note", report === null ? null : report.verdict),
					fact("stopped", reviewNotice === undefined ? null : reviewNoticeText(reviewNotice)),
				]),
				verb: { kind: "open", label: "Open" },
			}),
			steps: reviewSteps,
			live,
			sessionId: view.sessionId,
			ctas,
		});
	}
	reviewing.sort((left, right) =>
		compareStartedAt(left.pr, right.pr, reviewStartedAt),
	);

	/* Fixing: exactly W3's lanes whose region is "fixing" — a fold is actually
	   running. Terminal and parked states never masquerade as in flight. */
	const fixing: FixingRow[] = [];
	const fixStartedAt = new Map<number, string>();
	for (const lane of region.fixing?.lanes ?? []) {
		if (lane.region !== "fixing") continue;
		claimed.add(lane.pr);
		if (lane.startedAt !== undefined) fixStartedAt.set(lane.pr, lane.startedAt);
		const done = lane.folds.filter((fold) => fold.state === "done").length;
		const fixRow = rowsByPr.get(lane.pr);
		const fixLanding = fixRow === undefined ? null : landingStateOf(fixRow, true);
		const current = lane.folds.find((fold) => fold.state === "running") ?? lane.folds.find((fold) => fold.state !== "done");
		fixing.push({
			stack: stackOf(lane.pr),
			plate: "working",
			region: "fixing",
			rowKind: "fix",
			pr: lane.pr,
			url: urlOf(lane.pr),
			title: lane.title,
			head: headOf(fixRow, region.dev.ghLogin),
			glance: glanceOf("fix", {
				dot: "live",
				word: glanceWord([
					fact("lead", lane.folds.length > 1 ? `fixing ${Math.min(done + 1, lane.folds.length)} of ${lane.folds.length}` : "fixing"),
					fact("lead", current?.label ?? null),
					fact("note", lane.attempt !== undefined && lane.attempt > 1 ? `attempt ${lane.attempt}` : null),
				]),
				verb: { kind: "open", label: "Open" },
			}),
			steps: withFolds(stepsOf(fixRow, fixLanding, { branch: lane.branch }, now), lane, fixRow, now),
			sessionId: lane.sessionId ?? null,
			...nextOf(fixRow, fixLanding),
			fixReport: keptReportOf(lane.pr),
			ctas: [press("stop-fixing", "Stop fixing", lane.pr)],
		});
	}
	fixing.sort((left, right) =>
		compareStartedAt(left.pr, right.pr, fixStartedAt),
	);

	/* Yours and Market: the digest rows nothing above claimed. A draft goes
	   to neither list — it files under Drafts, drawn as the row it would
	   have been. */
	const yours: YoursRow[] = [];
	const marketRows: MarketRow[] = [];
	const draftPrs: (YoursRow | MarketRow)[] = [];
	for (const row of region.rows) {
		if (claimed.has(row.pr.pr)) continue;
		if (row.pr.author.toLowerCase() === dev) {
			const fix = fixByPr.get(row.pr.pr);
			const landing = landingStateOf(row, fix !== undefined);
			if (landing.kind === "merged") continue;
			const ctas: YoursRow["ctas"] = [];
			/* Auto merge is one switch with two presses: On arms GitHub's
			   auto-merge (only when the PR is ready now), Off disarms it (only
			   while the queue does not yet own it). Fix is independent of that
			   switch (Brian, 2026-08-27): a PR with change requests, conflicts
			   or red CI is fixable whether or not auto merge is armed or the
			   queue holds it. Its one scope is "no fold is live" — W3's region
			   field is the only place a live fold exists. */
			/* The arming press is labelled by what it arms (ruling 17): "Auto
			   merge" on the row; the desk's switch keeps its own On / Off. */
			if (landing.kind === "ready") ctas.push(press("merge", "Auto merge", row.pr.pr));
			if (landing.kind === "armed") ctas.push(press("disarm", "Off", row.pr.pr));
			/* A listed PR with no lane is the watch idling: its last diagnosis
			   cut nothing (Fix again on #3218 landed here, 2026-08-27). Brian's
			   ruling: neither Fix nor Stop fixing is a valid press there —
			   nothing runs to stop, and Fix would only diagnose again. The
			   chip says what the watch found, and the one press is Unwatch
			   (Brian's option 2), the watch's only exit short of the merge. */
			const watchedIdle = listed.has(row.pr.pr) && fix === undefined;
			const ci = ciFactsOf(row, now);
			const attention = fixAttention(row);
			/* The press is named by what it does (ruling 9): "Fix" where work is
			   owed — red CI, a conflict, a change request — and "Watch" on a
			   green row, where the babysitter only stands by. One action. */
			if (!watchedIdle && (fix === undefined || fix.live !== true)) {
				ctas.push(press("fix", attention.needsWork || ci?.state === "failing" ? "Fix" : "Watch", row.pr.pr));
			}
			if (listed.has(row.pr.pr)) {
				ctas.push(
					watchedIdle
						? press("unwatch", "Unwatch", row.pr.pr)
						: press("stop-fixing", "Stop fixing", row.pr.pr),
				);
			}
			/* A resting watch means its previous diagnosis found no work, but a
			   fresher board read can already prove otherwise. Never preserve the
			   clean conclusion across red CI, change requests, or conflicts. */
			const attentionNow = ci?.state === "failing" || attention.needsWork || attention.waiting;
			const chips: GlanceFact[] = [];
			if (watchedIdle && !attentionNow) chips.push(fact("watched", "watched · nothing to fix"));
			else if (watchedIdle) chips.push(fact("watched", "watched"));
			else if (listed.has(row.pr.pr)) chips.push(fact("watched", "watched"));
			if (fix !== undefined && fix.live !== true) {
				chips.push(fact(LANE_STATE_RANK[fix.state] ?? "stopped", fix.state));
				if (fix.reason !== undefined) chips.push(fact("note", fix.reason));
			}
			/* The line's word ranks its facts (PR-07): a change request, a
			   conflict or a red check (the failing check's name IS the state)
			   before an ejection, before what the watch or queue says, green
			   last — three at most. The landing fact ranks blocked when the
			   queue dropped the PR and with the queue otherwise. */
			const landingFact =
				landing.kind === "queued"
					? fact("queued", `queue ${landing.position ?? "–"}`)
					: landing.kind === "ejected"
						? fact("blocked", `dropped from the queue · ${landing.reason}`)
						: landing.kind === "ready"
							? fact("queued", "ready to merge")
							: landing.kind === "armed"
								? fact("queued", "auto merge on")
								: null;
			const hand = handOf(row.pr.pr);
			const stack = stackOf(row.pr.pr);
			const { next, nextThen } = nextOf(row, landing);
			/* Needs you holds Brian's own PR when its Next is his press and no
			   lane is on it (ruling 2): work owed — a change request, a conflict,
			   a CodeRabbit ask — or red CI. A live lane never reaches here (it is
			   a Working row); a parked one does not move the PR off his plate.
			   "Needs you 0" over a red #3075 was the rejected reading. */
			const needsYou = attention.needsWork || ci?.state === "failing";
			const plate: YoursRow["plate"] = row.pr.isDraft ? "later" : needsYou ? "needsYou" : "yours";
			/* The row's one press (ruling 9): Fix where work is owed, Auto merge
			   where the PR is ready to arm — both Brian's next move, so both
			   stand on the row; Unwatch on an idle watch and the door onto his
			   own conversation wait under the pointer. */
			const verb: Verb | null =
				hand !== null
					? { kind: "open", label: "Open" }
					: (needsYou ? undefined : ctas.find((cta) => cta.kind === "merge")) ??
						ctas.find((cta) => cta.kind === "fix") ??
						ctas.find((cta) => cta.kind === "unwatch") ??
						null;
			(row.pr.isDraft ? draftPrs : yours).push({
				stack,
				plate,
				region: "yours",
				rowKind: "yours",
				pr: row.pr.pr,
				url: row.pr.url,
				title: row.pr.title,
				head: headOf(row),
				glance: glanceOf("yours", {
					dot:
						hand !== null
							? "live"
							: attention.needsWork
								? "bad"
								: attention.waiting
									? "warn"
									: ciDot(ci),
					/* The word is the Next sentence alone (ruling 7): the landing bar
					   beside it says the rest. Where GitHub has nothing to ask — no
					   gate fails, no landing word — the ranked glance still speaks
					   (PR-07): "watched · nothing to fix". A stack child adds where
					   it lands (ruling 13). */
					word: joinWords([
						next ??
							glanceWord([
								fact("lead", hand === null ? null : "with you"),
								ciFact(ci),
								...attention.facts,
								...chips,
								...(landingFact === null ? [] : [landingFact]),
							]),
						landsAfterOf(stack),
					]),
					verb,
					/* A draft's next move is on GitHub (mark it ready), not a press here. */
					verbVisible: !row.pr.isDraft && hand === null && verb !== null && (verb.kind === "merge" || (needsYou && verb.kind === "fix")),
				}),
				steps: withFolds(stepsOf(row, landing, {}, now), fix === undefined || fix.live === true ? { folds: [] } : fix, row, now),
				target: {
					kind: "branch",
					branch: row.detail?.headRefName ?? row.pr.headRefName ?? "",
				},
				project: projectFor(row),
				laterGroup: row.pr.isDraft ? "drafts" : null,
				waitingHours: row.pr.waitingHours,
				ci,
				listed: listed.has(row.pr.pr),
				landing,
				hand,
				next,
				nextThen,
				fixReport: keptReportOf(row.pr.pr),
				ctas: hand === null ? ctas : [...ctas, endSession(row.pr.pr)],
			});
			continue;
		}
		const group = marketGroupFor(row, dev);
		const reviewNotice = region.reviewNotices[String(row.pr.pr)] ?? null;
		/* A mute holds one head (PR-07): the record names the head Brian muted
		   at, and a row whose head moved on is not muted, whatever the record
		   still says — the loop drops the record on its next draw. */
		const muted = region.muted[String(row.pr.pr)] === row.pr.headSha;
		const marketCi = ciFactsOf(row, now);
		/* The plate is the obligation's (ruling 1) unless the row is a draft
		   or Brian muted it — both Later, in their own fold (rulings 4, 5). */
		const filing: Pick<MarketRow, "plate" | "laterGroup"> = row.pr.isDraft
			? { plate: "later", laterGroup: "drafts" }
			: muted
				? { plate: "later", laterGroup: "muted" }
				: PLATE_OF_GROUP[group];
		/* The row's facts by rank (PR-07): the obligation is what Brian owes.
		   Under Needs you it LEADS the word (ruling 8; ledger 314) — `asked
		   you · CI + CodeRabbit at head`, `re-review due · you reviewed
		   9f3e2a1 · head moved` — the row says why it is his before what
		   stands at head, and a bare ask prints `asked you` rather than
		   nothing. Under Volunteers the plate says it and the word drops it
		   (review 1.2 was `needs volunteers` under Volunteers); under Later it
		   rides only the muted fold, behind `muted`. Then a retryable refusal
		   stopped short, the reviewable chip is good news, and a prior review
		   is colour — the SHA it covered, and "head moved" when it no longer
		   holds, said on the row, never a silent change of verb (PR-01). */
		const obligation = muted || filing.plate === "needsYou" ? OBLIGATION_CHIPS[group] : undefined;
		const chips: GlanceFact[] = [
			fact("lead", muted ? "muted" : null),
			fact(muted ? "waiting" : "lead", obligation ?? null),
			ciFact(marketCi),
			...marketReviewableChips(row).map((chip) => fact("green", chip)),
			fact("stopped", reviewNotice === null ? null : reviewNoticeText(reviewNotice)),
			fact("note", reviewedWord(row.ledger, row.pr.headSha)),
		];
		/* The row leads with its obligation's press; the desk's press keeps the
		   ledger's word for the pass it would run. Both dispatch the one review. */
		const verb = marketVerbFor(group, row.pr.pr);
		const marketCtas: MarketRow["ctas"] =
			row.pr.isDraft
				? []
				: verb.kind === "open"
					? [reviewTypeFor(row.ledger) === "re-review" ? press("re-review", "Re-review", row.pr.pr) : press("review", "Review", row.pr.pr)]
					: [verb];
		const marketHand = handOf(row.pr.pr);
		(row.pr.isDraft ? draftPrs : marketRows).push({
			stack: stackOf(row.pr.pr),
			...filing,
			region: "market",
			rowKind: "market",
			pr: row.pr.pr,
			url: row.pr.url,
			title: row.pr.title,
			head: headOf(row),
			glance: glanceOf("market", {
				dot: marketHand === null ? ciDot(marketCi) : "live",
				word: marketWord([fact("lead", marketHand === null ? null : "with you"), ...chips]),
				verb: row.pr.isDraft ? null : marketHand === null ? verb : { kind: "open", label: "Open" },
				/* Review and Re-review stand on the row where someone waits on
				   Brian — Needs you (ruling 9); under Volunteers nobody does, so
				   the press waits under the pointer. */
				verbVisible: marketHand === null && filing.plate === "needsYou",
			}),
			steps: stepsOf(row, null, {}, now),
			target: { kind: "sha", sha: row.pr.headSha.slice(0, 7) },
			project: projectFor(row),
			group,
			waitingHours: row.pr.waitingHours,
			alsoAsked: row.pr.requestedReviewers.filter((login) => login.toLowerCase() !== dev),
			ci: marketCi,
			hand: marketHand,
			muted,
			size: row.size ?? null,
			ctas: marketHand === null ? marketCtas : [...marketCtas, endSession(row.pr.pr)],
		});
	}
	yours.sort((left, right) => right.waitingHours - left.waitingHours);
	marketRows.sort((left, right) => right.waitingHours - left.waitingHours);
	draftPrs.sort((left, right) => right.waitingHours - left.waitingHours);
	yours.splice(0, yours.length, ...stackOrder(yours, pullRequestStacks));
	marketRows.splice(0, marketRows.length, ...stackOrder(marketRows, pullRequestStacks));
	draftPrs.splice(0, draftPrs.length, ...stackOrder(draftPrs, pullRequestStacks));
	const market = marketRows;

	/* The switch facts ride the header pills (ruling 14); the footer keeps
	   only the cron's parking. */
	const status: string[] = [];
	if (region.cronParked === true) status.push("legacy cron parked");
	if (region.cronParked === false) status.push("legacy cron NOT parked");
	/* What stopped short is a banner sentence (h8), the budget's resting note
	   and the pilot's refusal with the reads that failed — the strip that
	   printed them as facts is cut (ruling 14). */
	const errors = [region.feedError, region.boardError, region.fixingError, region.budgetNote, region.pilotRefusal].filter(
		(error): error is string => error !== null,
	);
	return {
		errors,
		yourCall,
		reviewing,
		fixing,
		yours,
		market,
		draftPrs,
		switchFacts: switchFactsOf(region),
		readAge: readAgeOf(region.feed),
		readStale: region.feed?.stale === true,
		status,
		switches: { ...region.switches },
		reviewPublication: region.reviewPublication,
		repository: region.repository,
		inbox: inboxRowsOf(
			yourCall,
			new Map((region.fixing?.lanes ?? []).map((lane) => [lane.pr, lane.startedAt])),
			region.drawnAt,
		),
	};
};

/** The landing state of one of Brian's PRs, from the landing read plus the
 *  fix lane's own knowledge. Ejected is observed, never assumed: the queue
 *  was seen holding the row (`sawQueuedAt`, the board's memory) and it is
 *  no longer queued, armed or merged. A fix lane alone said "dropped from
 *  the queue · BLOCKED" of 3402 and 3439, which never had auto merge armed
 *  (B2.c, 2026-09-11); such a row reads its plain landing facts, and the
 *  Next line says what blocks it. */
export const landingStateOf = (row: BoardRowFacts, hasFixLane: boolean): LandingState => {
	const landing = row.landing;
	if (landing === null) return { kind: "plain" };
	if (landing.state === "MERGED") return { kind: "merged" };
	if (landing.queue !== null) {
		return {
			kind: "queued",
			position: landing.queue.position,
			enqueuedAt: landing.queue.enqueuedAt,
		};
	}
	if (landing.autoMerge) return { kind: "armed" };
	if (hasFixLane && landing.sawQueuedAt !== undefined) return { kind: "ejected", reason: landing.mergeStateStatus };
	if (isReadyToMerge(row)) {
		return { kind: "ready" };
	}
	return { kind: "plain" };
};

/** The single readiness predicate for both the board and the user-only Merge
 * action. Repository approval policy belongs to GitHub's mergeStateStatus;
 * outstanding change requests remain an explicit additional block. */
export const isReadyToMerge = (row: BoardRowFacts): boolean => {
	const landing = row.landing;
	return (
		landing !== null &&
		landing.state === "OPEN" &&
		!landing.isDraft &&
		landing.mergeable === "MERGEABLE" &&
		landing.mergeStateStatus === MERGE_READY_STATE_STATUS &&
		!landing.autoMerge &&
		landing.queue === null &&
		row.detail !== null &&
		landing.headSha !== null &&
		row.detail.headSha === landing.headSha &&
		row.detail.checks.state === "passing" &&
		row.detail.changesRequestedAtHead.length === 0
	);
};
