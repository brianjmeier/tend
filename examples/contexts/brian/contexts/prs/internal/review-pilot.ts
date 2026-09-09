import { digestAgeMs, type ReviewDigest } from "./review-digest";
import {
	dayCountKey,
	dayKeyFor,
	normalizeReviewType,
	type ReviewLedger,
	type ReviewType,
} from "./review-ledger";
import { reviewStartBlockedReason } from "./review-retry-policy";

/**
 * The pilot: the pure decision engine ported from the cron's `decide()`.
 *
 * Pure means pure — it takes the digest, the ledger, the board's review state,
 * and a clock, and returns decisions. It performs no I/O, spawns nothing, and
 * claims nothing; the context (W2) turns a decision into a lane.
 *
 * Two refusals are reported rather than thrown, because the board must say
 * WHY nothing is moving:
 *
 * - **stale feed** [F15]: a market read older than ten minutes is a picture
 *   GitHub has not confirmed for that long, and acting on it is the failure
 *   this rule prevents. No auto-spawns. (CTAs are still allowed — that is the caller's business;
 *   this lib only reports the refusal with its reason.)
 * - **corrupt ledger** [F17d]: the ledger failed closed at load, so its day
 *   counts cannot be trusted and no auto-spawn may spend against them.
 *
 * The re-review type is normalized ONCE (`review-ledger.ts`), so the daily
 * cap and the concurrent cap both bind — the cron carried `"reReview"` and
 * `"re-review"` side by side and both caps failed open on the mismatch.
 */

/** A market read older than this refuses every auto-spawn. */
import { STALE_FEED_MS } from "../config";
export { STALE_FEED_MS };

export type PilotCaps = {
	review: { concurrent: number; perDay: number };
	reReview: { concurrent: number; perDay: number };
};

export type PilotConfig = {
	dev: { ghLogin: string };
	caps: PilotCaps;
	/** IANA timezone for the per-day cap boundary. */
	dayTimezone: string;
	answerDirectAsks: boolean;
	adrReviews: boolean;
};

type PilotDecision = {
	type: ReviewType;
	pr: number;
	title: string;
	url: string;
	headSha: string;
	reason: "volunteer" | "direct-ask" | "stale-after-push" | "re-requested" | "re-requested-same-head";
};

type PilotOutcome = {
	decisions: PilotDecision[];
	/** Set when auto-spawns were refused this tick; decisions is then empty. */
	refusal: { kind: "feed-stale" | "ledger-corrupt"; reason: string } | null;
};

export type PilotReviewState = {
	type: ReviewType;
	state: "live" | "awaiting-decision";
};

/** The caller supplies review state from the board because save writes the
 *  board before the ledger. Deriving in-flight work from the ledger would
 *  re-decide a PR mid-review after a crash between those writes. */
export const decide = (
	digest: ReviewDigest,
	ledger: ReviewLedger | null,
	config: PilotConfig,
	now: Date,
	reviewStates: ReadonlyMap<number, PilotReviewState>,
	freshReReviews: ReadonlySet<number> = new Set(),
): PilotOutcome => {
	const ageMs = digestAgeMs(digest, now.getTime());
	if (ageMs > STALE_FEED_MS) {
		return {
			decisions: [],
			refusal: {
				kind: "feed-stale",
				reason: `GitHub last answered ${Math.round(ageMs / 60_000)}m ago (at ${digest.generatedAt}) — not safe to act on`,
			},
		};
	}
	if (ledger === null) {
		return {
			decisions: [],
			refusal: {
				kind: "ledger-corrupt",
				reason: "the review ledger failed to decode — no auto-spawns until it is repaired by hand",
			},
		};
	}

	const dev = config.dev.ghLogin.toLowerCase();
	const dayKey = dayKeyFor(now, config.dayTimezone);

	/* Per-type budgets, keyed on the NORMALIZED type: re-reviews get their own
	   (higher) daily cap, and both kinds have their own concurrency slot. Both
	   guards read the same spelling the spend was written under. */
	const budgetFor = (type: ReviewType): number => {
		const caps = type === "review" ? config.caps.review : config.caps.reReview;
		const activeOfType = [...reviewStates.values()].filter(
			(review) => review.state === "live" && normalizeReviewType(review.type) === type,
		).length;
		const spentToday = ledger.dayCounts[dayCountKey(dayKey, type)] ?? 0;
		return Math.max(0, Math.min(caps.concurrent - activeOfType, caps.perDay - spentToday));
	};

	const hasActive = (pr: number): boolean => reviewStates.has(pr);
	const blocked = (pr: number, headSha: string): boolean =>
		reviewStartBlockedReason(
			ledger.backoff?.[String(pr)],
			ledger.providerCooldownUntil ?? null,
			headSha,
			now,
		) !== null;
	const adrAllowed = (isAdr: boolean): boolean => !isAdr || config.adrReviews;

	/* Re-review: a PR the ledger knows, whose head moved past our last posted
	   review, with Brian needed again (stale approval after push, or
	   re-requested in GitHub). Continuations beat new starts. */
	const reReviews: PilotDecision[] = digest.prs
		.filter((p) => {
			const entry = ledger.reviews[String(p.pr)];
			if (!entry) return false;
			if (entry.status === "stooddown") return false;
			const sameHead = entry.lastReviewedSha === p.headSha;
			if (sameHead && !freshReReviews.has(p.pr)) return false;
			if (!sameHead && entry.lastReviewedSha === null) return false;
			if (!p.reviewable || !adrAllowed(p.isAdr) || p.isDraft || p.author.toLowerCase() === dev) return false;
			if (hasActive(p.pr)) return false;
			if (blocked(p.pr, p.headSha)) return false;
			if (sameHead) return true;
			return (
				p.staleApprovers.some((login) => login.toLowerCase() === dev) ||
				p.requestedReviewers.some((login) => login.toLowerCase() === dev)
			);
		})
		.sort((a, b) => b.waitingHours - a.waitingHours)
		.map((p) => ({
			type: "re-review" as const,
			pr: p.pr,
			title: p.title,
			url: p.url,
			headSha: p.headSha,
			reason: ledger.reviews[String(p.pr)]?.lastReviewedSha === p.headSha
				? ("re-requested-same-head" as const)
				: p.staleApprovers.some((login) => login.toLowerCase() === dev)
				? ("stale-after-push" as const)
				: ("re-requested" as const),
		}));

	/* Volunteer first review: the dashboard's 🙋 list, nobody on the hook,
	   never reviewed by this system — or a failed attempt whose head has since
	   moved (new push = fresh content worth retrying). */
	const directAsk = (p: ReviewDigest["prs"][number]): boolean =>
		p.named.some((login) => login.toLowerCase() === dev) ||
		p.requestedReviewers.some((login) => login.toLowerCase() === dev);
	const volunteerBlocked = (p: ReviewDigest["prs"][number]): boolean => {
		const prior = ledger.reviews[String(p.pr)];
		/* A push starts a new round immediately, even if an obsolete backoff
		   record from the failed head has not been cleaned up yet. */
		if (prior?.status === "failed" && prior.headSha !== p.headSha) return false;
		return blocked(p.pr, p.headSha);
	};
	const volunteers: PilotDecision[] = digest.prs
		.filter(
			(p) =>
				(p.needsVolunteer || (config.answerDirectAsks && directAsk(p))) &&
				p.reviewable &&
				adrAllowed(p.isAdr) &&
				!p.isDraft &&
				p.author.toLowerCase() !== dev &&
				(p.named.length === 0 || p.named.some((login) => login.toLowerCase() === dev)) &&
				!p.engagedAtHead.includes(dev) &&
				!p.humansAtHead.some((login) => login.toLowerCase() === dev) &&
				!p.staleApprovers.some((login) => login.toLowerCase() === dev) &&
				(config.answerDirectAsks || !p.requestedReviewers.some((login) => login.toLowerCase() === dev)) &&
				!volunteerBlocked(p) &&
				/* A prior round on this PR must have failed; volunteerBlocked above
				   already settles whether its head moved or its backoff cleared. */
				(ledger.reviews[String(p.pr)] === undefined || ledger.reviews[String(p.pr)]!.status === "failed") &&
				!hasActive(p.pr),
		)
		.sort((a, b) => b.waitingHours - a.waitingHours)
		.map((p) => ({
			type: "review" as const,
			pr: p.pr,
			title: p.title,
			url: p.url,
			headSha: p.headSha,
			reason: p.needsVolunteer ? ("volunteer" as const) : ("direct-ask" as const),
		}));

	const seen = new Set<number>();
	const uniqueReReviews = reReviews.filter((decision) =>
		seen.has(decision.pr) ? false : (seen.add(decision.pr), true));
	const uniqueVolunteers = volunteers.filter((decision) =>
		seen.has(decision.pr) ? false : (seen.add(decision.pr), true));

	return {
		decisions: [
			...uniqueReReviews.slice(0, budgetFor("re-review")),
			...uniqueVolunteers.slice(0, budgetFor("review")),
		],
		refusal: null,
	};
};
