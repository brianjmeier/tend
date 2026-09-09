import type { DigestPr } from "./review-digest";
import {
	isBot,
	isCodeRabbit,
	prWorkRulesFor,
} from "./pr-work-rules";

/**
 * The market's rows, derived from GitHub alone.
 *
 * A port of the watchdog's per-pull-request computation (ai-sharing
 * review-dashboard/scripts/watchdog.ts, `feedRow`) with everything Slack
 * removed: no market thread, no claims, no tagged reviewers, no gate markers.
 * What remains is what GitHub can say about a pull request — who reviewed
 * which head, what the required checks concluded, whether it merges — and
 * the watchdog's rules for turning that into a bucket, a wait clock and the
 * people it is waiting on. Pure: typed input in, `DigestPr`-shaped rows out.
 *
 * Two review lists feed it, and the distinction is the watchdog's hard-won
 * one (#3171, #3158): a COMMENTED review never shadows a verdict, so the
 * verdicts come from GitHub's latest OPINIONATED review per user
 * (APPROVED / CHANGES_REQUESTED / DISMISSED), while engagement — did this
 * person do their part at this head — comes from the latest review of any
 * kind. Comments are engagement, never votes.
 */

export type ReviewWord = {
	login: string;
	state: string;
	submittedAt: string;
	/** The commit the review was left on; null when GitHub lost it. */
	commit: string | null;
};

/** One check, already reduced to the three states a context can be in. */
export type CheckFact = {
	name: string;
	required: boolean;
	state: "passing" | "pending" | "failing";
};

export type MarketPullRequest = {
	number: number;
	title: string;
	url: string;
	author: string;
	isDraft: boolean;
	createdAt: string;
	headSha: string;
	updatedAt?: string;
	headRefName: string;
	baseRefName: string;
	isCrossRepository: boolean;
	mergeable: string | null;
	mergeStateStatus: string | null;
	/** Users only — a team request has no login to wait on, and is dropped. */
	requestedReviewers: string[];
	/** GitHub's latest review per user, any state. */
	latestReviews: ReviewWord[];
	/** GitHub's latest opinionated review per user: no comments, no pending. */
	latestDecisions: ReviewWord[];
	headCommittedAt: string | null;
	headPushedAt: string | null;
	labels: string[];
	/** GitHub's own verdict over every check, required or not; null = none. */
	rollupState: string | null;
	checks: CheckFact[];
	autoMerge: boolean;
	mergeQueue: { position: number | null; enqueuedAt: string | null } | null;
};

/** The ADR owners: an architecture decision is not approved until one of
 *  them has read it (or wrote it). */
const ADR_OWNERS = ["reviewer-two", "reviewer-alpha"] as const;
const ADR_REQUIRED_HUMANS = 3;
const ADR_REQUIRED_HUMANS_WHEN_AUTHOR_IS_OWNER = 2;
const GITHUB_REQUIRED_APPROVALS = 2;
/** The label the monorepo's path labeler puts on a pull request touching
 *  docs/arch — the ADR gate itself runs on every pull request, so its
 *  presence says nothing. */
export const ADR_LABEL = "adr";

type CiStatus = "green" | "failing" | "pending";

const isOwner = (login: string): boolean =>
	(ADR_OWNERS as readonly string[]).includes(login.toLowerCase());

const byLogin = (left: string, right: string): number =>
	left.toLowerCase().localeCompare(right.toLowerCase());

const hoursBetween = (sinceIso: string, now: number): number => {
	const since = Date.parse(sinceIso);
	if (Number.isNaN(since)) return 0;
	return Math.max(0, Math.round(((now - since) / 3_600_000) * 10) / 10);
};

/**
 * CI over the REQUIRED checks — the ones GitHub itself will not merge
 * without (Brian, 2026-08-28: "GitHub's required checks", no workflow names
 * in code). A name is only as good as its worst run: matrix jobs and re-runs
 * report under one name, and a green re-run never clears the failure beside
 * it. With no required check reported at all, GitHub's rollup over every
 * check is the honest answer — and no rollup means nothing was asked: green.
 */
export const ciOf = (
	checks: readonly CheckFact[],
	rollupState: string | null,
): { status: CiStatus; failures: string[] } => {
	const required = checks.filter((check) => check.required);
	if (required.length === 0) {
		if (rollupState === null || rollupState === "SUCCESS") return { status: "green", failures: [] };
		if (rollupState === "FAILURE" || rollupState === "ERROR") return { status: "failing", failures: [] };
		return { status: "pending", failures: [] };
	}
	const worst = new Map<string, CheckFact["state"]>();
	const rank = { passing: 0, pending: 1, failing: 2 } as const;
	for (const check of required) {
		const standing = worst.get(check.name);
		if (standing === undefined || rank[check.state] > rank[standing]) worst.set(check.name, check.state);
	}
	const failures = [...worst.entries()]
		.filter(([, state]) => state === "failing")
		.map(([name]) => name)
		.sort(byLogin);
	if (failures.length > 0) return { status: "failing", failures };
	return {
		status: [...worst.values()].every((state) => state === "passing") ? "green" : "pending",
		failures: [],
	};
};

/** One pull request's market row. */
export const marketRow = (pr: MarketPullRequest, now: number): DigestPr => {
	const author = pr.author.toLowerCase();
	const atHead = (review: ReviewWord): boolean => review.commit === pr.headSha;
	/* Self-reviews never count, in either list. */
	const decisions = pr.latestDecisions.filter((review) => review.login.toLowerCase() !== author);
	const latest = pr.latestReviews.filter((review) => review.login.toLowerCase() !== author);

	const humansAtHead = decisions
		.filter((review) => review.state === "APPROVED" && atHead(review) && !isBot(review.login))
		.map((review) => review.login)
		.sort(byLogin);
	/* main dismisses stale reviews on push, so a push turns APPROVED into
	   DISMISSED; approvals and change requests on an older commit are stale
	   the same way (races, non-main bases, the author pushed fixes). */
	const staleApprovers = decisions
		.filter(
			(review) =>
				!isBot(review.login) &&
				(review.state === "DISMISSED" ||
					((review.state === "APPROVED" || review.state === "CHANGES_REQUESTED") &&
						!atHead(review))),
		)
		.map((review) => review.login)
		.sort(byLogin);
	const totalApprovalsAtHead = decisions.filter(
		(review) => review.state === "APPROVED" && atHead(review),
	).length;
	const humanChangesAtHead = decisions.filter(
		(review) => review.state === "CHANGES_REQUESTED" && atHead(review) && !isBot(review.login),
	);
	const changesRequestedAtHead = humanChangesAtHead.map((review) => review.login).sort(byLogin);
	const codeRabbit = decisions.find((review) => isCodeRabbit(review.login) && atHead(review));
	const crApprovedAtHead = codeRabbit?.state === "APPROVED";
	const crRequestedAtHead = codeRabbit?.state === "CHANGES_REQUESTED";
	const engagedAtHead = latest
		.filter(
			(review) =>
				atHead(review) &&
				!isBot(review.login) &&
				(review.state === "APPROVED" ||
					review.state === "CHANGES_REQUESTED" ||
					review.state === "COMMENTED"),
		)
		.map((review) => review.login.toLowerCase())
		.sort(byLogin);

	const isAdr = pr.labels.some((label) => label.toLowerCase() === ADR_LABEL);
	const authorIsOwner = isOwner(pr.author);
	const adrRequired = authorIsOwner
		? ADR_REQUIRED_HUMANS_WHEN_AUTHOR_IS_OWNER
		: ADR_REQUIRED_HUMANS;
	const adrHasOwner = authorIsOwner || humansAtHead.some(isOwner);
	const githubBar = totalApprovalsAtHead >= GITHUB_REQUIRED_APPROVALS;
	const adrBar = !isAdr || (humansAtHead.length >= adrRequired && adrHasOwner);
	const ready = githubBar && adrBar;

	const hasConflict = pr.mergeable === "CONFLICTING" || pr.mergeStateStatus === "DIRTY";
	const ci = ciOf(pr.checks, pr.rollupState);

	const workRules = prWorkRulesFor(
		{
			headSha: pr.headSha,
			mergeable: pr.mergeable,
			mergeStateStatus: pr.mergeStateStatus,
			ciStatus: ci.status,
			ciFailures: ci.failures,
			requestedReviewers: pr.requestedReviewers,
			latestReviews: latest,
			latestDecisions: decisions,
		},
		now,
	);
	const authorReasons = workRules.map((match) => match.label);

	const hardAuthorReasons =
		humanChangesAtHead.length > 0 || crRequestedAtHead || hasConflict || ci.status === "failing";
	let bucket: string;
	if (pr.isDraft) bucket = "draft";
	else if (ready && !hardAuthorReasons) bucket = "ready";
	else if (authorReasons.length > 0) bucket = "author";
	else if (staleApprovers.length > 0 && humansAtHead.length === 0) bucket = "rereview";
	else if (humansAtHead.length > 0) bucket = "partial";
	else bucket = "first";

	/* The wait clock starts when the ball moved to whoever holds it: the
	   author's from the latest of the last push and the change requests at
	   head; a reviewer's from the push. */
	const pushedAt = pr.headPushedAt ?? pr.headCommittedAt ?? pr.createdAt;
	const changesRequestedAts = decisions
		.filter((review) => review.state === "CHANGES_REQUESTED" && atHead(review))
		.map((review) => review.submittedAt);
	const waitStartAt =
		bucket === "author" && changesRequestedAts.length > 0
			? [pushedAt, ...changesRequestedAts].sort().at(-1)!
			: pushedAt;

	/* Who the pull request waits on, and whether a volunteer could help:
	   the explicit asks and the stale approvers, the ADR owners when the ADR
	   has none, minus the author, minus anyone approved at head, minus anyone
	   who already did their part at this head unless GitHub re-asks them. */
	const actionable = bucket === "first" || bucket === "rereview" || bucket === "partial";
	let named: string[] = [];
	let needsVolunteer = false;
	let waitingOnSpecific = false;
	if (actionable) {
		const namedBy = new Map<string, string>();
		for (const login of pr.requestedReviewers) namedBy.set(login.toLowerCase(), login);
		for (const login of staleApprovers) namedBy.set(login.toLowerCase(), login);
		if (isAdr && !adrHasOwner) for (const owner of ADR_OWNERS) namedBy.set(owner, owner);
		namedBy.delete(author);
		for (const login of humansAtHead) namedBy.delete(login.toLowerCase());
		const requested = new Set(pr.requestedReviewers.map((login) => login.toLowerCase()));
		for (const login of engagedAtHead) if (!requested.has(login)) namedBy.delete(login);
		named = [...namedBy.values()].sort(byLogin);
		const ghRemaining = Math.max(0, GITHUB_REQUIRED_APPROVALS - totalApprovalsAtHead);
		const adrRemaining = isAdr ? Math.max(0, adrRequired - humansAtHead.length) : 0;
		const volunteerSlots = Math.max(0, Math.max(ghRemaining, adrRemaining) - named.length);
		needsVolunteer = named.length === 0 || volunteerSlots > 0;
		waitingOnSpecific = named.length > 0;
	}

	return {
		pr: pr.number,
		title: pr.title,
		url: pr.url,
		author: pr.author,
		isDraft: pr.isDraft,
		isAdr,
		headSha: pr.headSha,
		...(pr.updatedAt === undefined ? {} : { updatedAt: pr.updatedAt }),
		bucket,
		waitingHours: hoursBetween(waitStartAt, now),
		reviewable: ci.status === "green" && crApprovedAtHead && !hasConflict,
		needsVolunteer,
		waitingOnSpecific,
		named,
		requestedReviewers: [...pr.requestedReviewers].sort(byLogin),
		staleApprovers,
		humansAtHead,
		engagedAtHead,
		mergeState: pr.mergeStateStatus,
		mergeable: pr.mergeable,
		pushedAt,
		waitStartAt,
		ciStatus: ci.status,
		ciFailures: ci.failures,
		hasConflict,
		authorReasons,
		workRules,
		totalApprovalsAtHead,
		crApprovedAtHead,
		changesRequestedAtHead,
		autoMerge: pr.autoMerge,
		headRefName: pr.headRefName,
		baseRefName: pr.baseRefName,
		isCrossRepository: pr.isCrossRepository,
		mergeQueue: pr.mergeQueue,
	};
};

/** Every row, in pull-request order, plus the bucket counts the feed carries. */
export const marketRows = (
	prs: readonly MarketPullRequest[],
	now: number,
): { rows: DigestPr[]; counts: Record<string, number> } => {
	const rows = prs.map((pr) => marketRow(pr, now));
	const counts: Record<string, number> = { open: rows.length };
	for (const row of rows) counts[row.bucket] = (counts[row.bucket] ?? 0) + 1;
	return { rows, counts };
};
