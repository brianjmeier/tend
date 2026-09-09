import { isRecord, loadDurableFileSync, saveDurableFileSync } from "../lib/durable-file";
import type { ManagedCommandRunner } from "../lib/managed-command";
import type { ReviewDigest } from "./review-digest";
import type { ReviewBackoff, ReviewFailureClass } from "./review-retry-policy";

/**
 * The review ledger: the system's durable memory of what it reviewed.
 *
 * `lastReviewedSha` is what re-review eligibility hangs off, and `dayCounts`
 * is what the daily caps hang off — so this file is never allowed to corrupt
 * or reset silently. Writes are atomic (tmp + rename, with a `.bak` of the
 * previous contents), and the decode is strict and FAILS CLOSED: a corrupt
 * ledger loads as `{ ok: false }`, which means no auto-spawns that tick —
 * never a silent reset, because a silent reset would silently reset the day
 * caps [F17d].
 *
 * The banner substring is the cross-system dedupe key between this system and
 * every other pr-review-agent runner: keep it EXACT.
 */

export const BANNER_SUBSTRING = "Automated review by pr-review-agent";

/** The banner's facts, named once: the draft card draws these as chips
 *  (First Light §5 — contained and deterministic, never free text) while
 *  bannerFor keeps stamping the sentence on the posted body. */
import { REVIEW_AGENT, REVIEW_AGENT_CONFIG } from "../config";
export { REVIEW_AGENT, REVIEW_AGENT_CONFIG };

export const bannerFor = (dev: string): string =>
	`🤖 *Automated review by ${REVIEW_AGENT} running as @${dev} (config: ${REVIEW_AGENT_CONFIG}) — verify before merging.*`;

/** The two kinds of work, with the ONE normalized spelling. The cron carried
 *  both `"reReview"` and `"re-review"` and its caps failed open on the
 *  mismatch; here the type is normalized once, at the boundary, and every
 *  downstream key and filter sees only this spelling. */
export type ReviewType = "review" | "re-review";

export const normalizeReviewType = (type: string): ReviewType =>
	type === "reReview" || type === "re-review" ? "re-review" : "review";

const LEDGER_STATUSES = ["done", "failed", "superseded", "stooddown"] as const;
type LedgerStatus = (typeof LEDGER_STATUSES)[number];
const LEDGER_VERDICTS = ["APPROVED", "CHANGES_REQUESTED", "COMMENTED"] as const;
type LedgerVerdict = (typeof LEDGER_VERDICTS)[number];

export type LedgerEntry = {
	/** Head SHA our last posted review covered; null until one lands. */
	lastReviewedSha: string | null;
	/** Head at spawn — a push past this re-opens a failed attempt. */
	headSha: string | null;
	attempt: number;
	status: LedgerStatus;
	type: ReviewType;
	/** The worker slot that handled the settled attempt. */
	slot: string | null;
	startedAt: string;
	/** Posted review state, needed for same-head re-review signals. */
	lastVerdict?: LedgerVerdict;
	/** Terminal transition time; the same-head scanner ignores older signals. */
	closedAt?: string;
};

export type ReviewLedger = {
	/** Keyed by PR number. */
	reviews: Record<string, LedgerEntry>;
	/** `"<dev-local day>:<normalized type>" -> attempts started that day. */
	dayCounts: Record<string, number>;
	/** Per-PR consecutive failure pacing, shared with the automatic selector. */
	backoff: Record<string, ReviewBackoff>;
	/** Provider failures pause every automatic start for 25 minutes. */
	providerCooldownUntil: string | null;
	/** Fresh same-head request timestamp already accepted into a real lane. */
	reReviewHandledAt: Record<string, string>;
};

export const emptyLedger = (): ReviewLedger => ({
	reviews: {},
	dayCounts: {},
	backoff: {},
	providerCooldownUntil: null,
	reReviewHandledAt: {},
});

/** The dev-local calendar day an attempt counts against — the same en-CA
 *  Intl trick the cron used, so `2026-08-17` means Brian's 2026-08-17 in the
 *  configured zone, not the host's. */
export const dayKeyFor = (now: Date, timeZone: string): string =>
	new Intl.DateTimeFormat("en-CA", {
		timeZone,
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
	}).format(now);

export const dayCountKey = (day: string, type: string): string =>
	`${day}:${normalizeReviewType(type)}`;

// ---------------------------------------------------------------------------
// durable file: atomic writes, strict fail-closed decode
// ---------------------------------------------------------------------------

export const saveLedger = (path: string, ledger: ReviewLedger): void => {
	saveDurableFileSync(path, ledger);
};


const stringOrNull = (value: unknown): value is string | null =>
	typeof value === "string" || value === null;

const decodeEntry = (value: unknown): LedgerEntry => {
	if (
		!isRecord(value) ||
		!stringOrNull(value.lastReviewedSha) ||
		!(value.headSha === undefined || stringOrNull(value.headSha)) ||
		typeof value.attempt !== "number" ||
		!Number.isSafeInteger(value.attempt) ||
		value.attempt < 0 ||
		!LEDGER_STATUSES.includes(value.status as never) ||
		typeof value.type !== "string" ||
		!stringOrNull(value.slot) ||
		typeof value.startedAt !== "string" ||
		!(value.lastVerdict === undefined || LEDGER_VERDICTS.includes(value.lastVerdict as never)) ||
		!(value.closedAt === undefined || typeof value.closedAt === "string")
	) {
		throw new Error("The review ledger is invalid.");
	}
	return {
		lastReviewedSha: value.lastReviewedSha,
		headSha: value.headSha ?? null,
		attempt: value.attempt,
		status: value.status as LedgerEntry["status"],
		type: normalizeReviewType(value.type),
		slot: value.slot,
		startedAt: value.startedAt,
		...(value.lastVerdict === undefined
			? {}
			: { lastVerdict: value.lastVerdict as NonNullable<LedgerEntry["lastVerdict"]> }),
		...(value.closedAt === undefined ? {} : { closedAt: value.closedAt as string }),
	};
};

const FAILURE_CLASSES = ["provider", "prep", "session", "unknown"] as const;

const decodeBackoff = (value: unknown): ReviewBackoff => {
	if (!isRecord(value) || typeof value.failures !== "number" || !Number.isSafeInteger(value.failures) ||
		value.failures < 1 || typeof value.lastFailureAt !== "string" ||
		!FAILURE_CLASSES.includes(value.lastClass as ReviewFailureClass) ||
		typeof value.nextEligibleAt !== "string" ||
		!(value.headSha === null || typeof value.headSha === "string")) {
		throw new Error("The review ledger is invalid.");
	}
	return {
		failures: value.failures,
		lastFailureAt: value.lastFailureAt,
		lastClass: value.lastClass as ReviewFailureClass,
		nextEligibleAt: value.nextEligibleAt,
		headSha: value.headSha,
	};
};

/** Strict decode — exported so the pilot's fail-closed rule can be applied to
 *  ledgers from any source, not only the file. Throws on anything invalid. */
const decodeLedger = (value: unknown): ReviewLedger => {
	if (!isRecord(value) || !isRecord(value.reviews) || !isRecord(value.dayCounts)) {
		throw new Error("The review ledger is invalid.");
	}
	const reviews: Record<string, LedgerEntry> = {};
	for (const [pr, entry] of Object.entries(value.reviews)) reviews[pr] = decodeEntry(entry);
	const dayCounts: Record<string, number> = {};
	for (const [key, count] of Object.entries(value.dayCounts)) {
		if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0) {
			throw new Error("The review ledger is invalid.");
		}
		dayCounts[key] = count;
	}
	const backoff: Record<string, ReviewBackoff> = {};
	const rawBackoff = value.backoff === undefined ? {} : value.backoff;
	if (!isRecord(rawBackoff)) throw new Error("The review ledger is invalid.");
	for (const [pr, record] of Object.entries(rawBackoff)) backoff[pr] = decodeBackoff(record);
	const providerCooldownUntil = value.providerCooldownUntil ?? null;
	if (!(providerCooldownUntil === null || typeof providerCooldownUntil === "string")) {
		throw new Error("The review ledger is invalid.");
	}
	const rawHandled = value.reReviewHandledAt === undefined ? {} : value.reReviewHandledAt;
	if (!isRecord(rawHandled)) throw new Error("The review ledger is invalid.");
	const reReviewHandledAt: Record<string, string> = {};
	for (const [pr, at] of Object.entries(rawHandled)) {
		if (typeof at !== "string") throw new Error("The review ledger is invalid.");
		reReviewHandledAt[pr] = at;
	}
	return { reviews, dayCounts, backoff, providerCooldownUntil, reReviewHandledAt };
};

type LedgerLoad =
	| { ok: true; ledger: ReviewLedger }
	| {
			ok: false;
			error: string;
	  };

/** Load the ledger. A missing file is an empty ledger; a CORRUPT file is
 *  `{ ok: false }` — the caller must treat that as "no auto-spawns this
 *  tick", never as a fresh start. */
export const loadLedger = (path: string): LedgerLoad => {
	const loaded = loadDurableFileSync(path, {
		decode: decodeLedger,
		missing: emptyLedger,
	});
	return loaded.ok
		? { ok: true, ledger: loaded.value }
		: { ok: false, error: loaded.error };
};

// ---------------------------------------------------------------------------
// the posted-review probe (paginated — no bare per_page=100)
// ---------------------------------------------------------------------------

export type PostedReview = {
	id: number;
	state: string;
	body: string;
	commitId: string | null;
	submittedAt: string;
	author: string;
};

const decodeReview = (value: unknown): PostedReview | null => {
	if (
		!isRecord(value) ||
		typeof value.id !== "number" ||
		typeof value.state !== "string" ||
		typeof value.body !== "string" ||
		typeof value.submitted_at !== "string" ||
		!(value.commit_id === null || typeof value.commit_id === "string") ||
		!isRecord(value.user) ||
		typeof value.user.login !== "string"
	) {
		return null;
	}
	return {
		id: value.id,
		state: value.state,
		body: value.body,
		commitId: value.commit_id,
		submittedAt: value.submitted_at,
		author: value.user.login,
	};
};

/** Every review on a PR, following pagination to exhaustion. A PR with more
 *  than one page of reviews is exactly where an unpaginated probe loses the
 *  banner-marked one and double-reviews. `--slurp` wraps each page in its
 *  own array, so the pages are flattened here. */
export const listReviews = async (
	runner: ManagedCommandRunner,
	repo: string,
	pr: number,
): Promise<PostedReview[]> => {
	const result = await runner.run([
		"gh",
		"api",
		"--paginate",
		"--slurp",
		`repos/${repo}/pulls/${pr}/reviews`,
	], { source: "prs.review-ledger.list-reviews" });
	if (result.exitCode !== 0) {
		throw new Error(`gh exited with status ${result.exitCode}. ${result.stderr.trim()}`);
	}
	const pages: unknown = JSON.parse(result.stdout);
	if (!Array.isArray(pages)) throw new Error("GitHub returned an invalid response.");
	const reviews: PostedReview[] = [];
	for (const page of pages) {
		if (!Array.isArray(page)) throw new Error("GitHub returned an invalid response.");
		for (const raw of page) {
			const review = decodeReview(raw);
			if (review !== null) reviews.push(review);
		}
	}
	return reviews;
};

/** The dev's newest review at or after `sinceIso`, if any. */
export const findPostedReview = async (
	runner: ManagedCommandRunner,
	repo: string,
	pr: number,
	devLogin: string,
	sinceIso: string,
): Promise<PostedReview | null> => {
	const since = Date.parse(sinceIso);
	const mine = (await listReviews(runner, repo, pr))
		.filter(
			(review) =>
				review.author.toLowerCase() === devLogin.toLowerCase() &&
				Date.parse(review.submittedAt) >= since,
		)
		.sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
	return mine[0] ?? null;
};

// ---------------------------------------------------------------------------
// reconcile: seed the ledger from banner-marked posted reviews on first arm
// ---------------------------------------------------------------------------

/** Port of the cron's `reconcile` subcommand [F10]. GitHub is the durable
 *  record of what this system reviewed — the banner-marked review under the
 *  dev's login — so on first arm the ledger is seeded from it. In-flight
 *  attempts are never clobbered, and `dayCounts` is intentionally NOT
 *  restored: the caps are a guard against future spend, not a history. */
/** GitHub's review state as the ledger's verdict, and as the review event
 *  that produced it — the one place the three vocabularies meet. */
export const ledgerVerdictOf = (state: string): LedgerVerdict =>
	state === "APPROVED" ? "APPROVED" : state === "CHANGES_REQUESTED" ? "CHANGES_REQUESTED" : "COMMENTED";

export const reviewEventOf = (state: string): "APPROVE" | "REQUEST_CHANGES" | "COMMENT" =>
	state === "APPROVED" ? "APPROVE" : state === "CHANGES_REQUESTED" ? "REQUEST_CHANGES" : "COMMENT";

/** The verdict a posted event leaves in the ledger. */
export const verdictOfEvent = (event: "APPROVE" | "REQUEST_CHANGES" | "COMMENT"): LedgerVerdict =>
	event === "APPROVE" ? "APPROVED" : event === "REQUEST_CHANGES" ? "CHANGES_REQUESTED" : "COMMENTED";

export const reconcileLedger = async (options: {
	ledger: ReviewLedger;
	digest: ReviewDigest;
	devLogin: string;
	livePrs: ReadonlySet<number>;
	listReviews: (pr: number) => Promise<PostedReview[]>;
}): Promise<{ ledger: ReviewLedger; seeded: number[] }> => {
	const dev = options.devLogin.toLowerCase();
	const reviews: Record<string, LedgerEntry> = { ...options.ledger.reviews };
	const seeded: number[] = [];
	for (const pr of options.digest.prs) {
		if (pr.author.toLowerCase() === dev) continue;
		const mine = (await options.listReviews(pr.pr))
			.filter(
				(review) =>
					review.author.toLowerCase() === dev && review.body.includes(BANNER_SUBSTRING),
			)
			.sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
		const latest = mine[0];
		if (latest === undefined) continue;
		const existing = reviews[String(pr.pr)];
		if (options.livePrs.has(pr.pr)) continue; // never clobber in-flight
		reviews[String(pr.pr)] = {
			lastReviewedSha: latest.commitId ?? existing?.lastReviewedSha ?? null,
			headSha: latest.commitId ?? existing?.headSha ?? null,
			attempt: existing?.attempt ?? 1,
			status: "done",
			type: existing?.type ?? "review",
			slot: existing?.slot ?? null,
			startedAt: latest.submittedAt,
			lastVerdict: ledgerVerdictOf(latest.state),
			closedAt: latest.submittedAt,
		};
		seeded.push(pr.pr);
	}
	return {
		ledger: {
			...options.ledger,
			reviews,
			dayCounts: { ...options.ledger.dayCounts },
			backoff: { ...options.ledger.backoff },
			reReviewHandledAt: { ...options.ledger.reReviewHandledAt },
		},
		seeded,
	};
};
