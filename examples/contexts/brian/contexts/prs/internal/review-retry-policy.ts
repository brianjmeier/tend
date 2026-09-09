/** The automatic reviewer prices repeated uncertainty instead of hot-looping. */
export type ReviewFailureClass = "provider" | "prep" | "session" | "unknown";

export type ReviewBackoff = {
	failures: number;
	lastFailureAt: string;
	lastClass: ReviewFailureClass;
	nextEligibleAt: string;
	headSha: string | null;
};

export const classifyFailure = (reason: string): ReviewFailureClass => {
	if (/request timed out|timed out|\b429\b|rate limit|5\d\d|overloaded|econnreset|enotfound|dial tcp/i.test(reason)) {
		return "provider";
	}
	if (/workspace prep failed|clone|credential|git-lfs/i.test(reason)) return "prep";
	if (/ENAMETOOLONG|pi-npm-realprefix|extensions install|No space left|ENOSPC/i.test(reason)) {
		return "session";
	}
	return "unknown";
};

/** 5m, 10m, 20m, 40m, 80m, then a constant 120m ceiling. */
export const backoffDelayMs = (failures: number): number =>
	Math.min(5 * 60_000 * 2 ** (Math.min(Math.max(failures, 1), 6) - 1), 2 * 3_600_000);

export const nextReviewBackoff = (
	prior: ReviewBackoff | undefined,
	failureClass: ReviewFailureClass,
	headSha: string | null,
	now: Date,
): ReviewBackoff => {
	const quietForTwoHours =
		prior !== undefined && now.getTime() - Date.parse(prior.lastFailureAt) > 2 * 3_600_000;
	const failures = prior === undefined || quietForTwoHours ? 1 : prior.failures + 1;
	return {
		failures,
		lastFailureAt: now.toISOString(),
		lastClass: failureClass,
		nextEligibleAt: new Date(now.getTime() + backoffDelayMs(failures)).toISOString(),
		headSha,
	};
};

export const reviewStartBlockedReason = (
	backoff: ReviewBackoff | undefined,
	providerCooldownUntil: string | null,
	headSha: string,
	now: Date,
): string | null => {
	if (providerCooldownUntil !== null && now.getTime() < Date.parse(providerCooldownUntil)) {
		return `provider cooldown until ${providerCooldownUntil.slice(11, 16)} UTC`;
	}
	if (backoff === undefined || (backoff.headSha !== null && backoff.headSha !== headSha)) {
		return null;
	}
	if (now.getTime() < Date.parse(backoff.nextEligibleAt)) {
		return `backoff after ${backoff.failures} consecutive failure(s), eligible ${backoff.nextEligibleAt.slice(11, 16)} UTC`;
	}
	return null;
};

export const providerCooldownAfter = (now: Date): string =>
	new Date(now.getTime() + 25 * 60_000).toISOString();
