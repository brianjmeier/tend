import { isRecord } from "../lib/durable-file";
import type { ReviewType } from "./review-ledger";

/** Publication contract snapshotted when a review round starts. */
export const REVIEW_MODES = ["agent-choice", "auto-post", "approval-required"] as const;
export type ReviewMode = (typeof REVIEW_MODES)[number];

type ReviewRunBase = {
	mode: ReviewMode;
	type: ReviewType;
	/** Automatic rounds are revalidated against GitHub while they run. */
	automatic?: true;
	headSha: string;
	attempt: number;
	startedAt: string;
	stoppedReason?: string;
};

/** A review is claimed before any remote coordination or workspace work. */
export type StartingReview = ReviewRunBase & {
	phase: "starting";
};

/** Delegation may have spawned a worker even when its reply was lost. */
export type DelegatingReview = ReviewRunBase & {
	phase: "delegating";
	workspace: string;
	checkout: string;
};

export type ActiveReview = ReviewRunBase & {
	phase: "running";
	worker: string;
	/** First consecutive missing roster projection; cleared when the worker returns. */
	missingSince?: string;
};

export type LaunchingReview = StartingReview | DelegatingReview;
export type ReviewRun = LaunchingReview | ActiveReview;
export type ReviewRuns = Record<string, ReviewRun>;

export const isActiveReview = (review: ReviewRun): review is ActiveReview =>
	review.phase === "running";

export const isLaunchingReview = (review: ReviewRun): review is LaunchingReview =>
	review.phase !== "running";

export const activeReviewEntries = (reviews: ReviewRuns): Array<[string, ActiveReview]> =>
	Object.entries(reviews).filter((entry): entry is [string, ActiveReview] =>
		isActiveReview(entry[1]),
	);

export const launchingReviewEntries = (
	reviews: ReviewRuns,
): Array<[string, LaunchingReview]> =>
	Object.entries(reviews).filter((entry): entry is [string, LaunchingReview] =>
		isLaunchingReview(entry[1]),
	);

export const claimReview = (
	reviews: ReviewRuns,
	pr: number,
	input: Omit<StartingReview, "phase">,
): StartingReview => {
	const key = String(pr);
	if (reviews[key] !== undefined) {
		throw new Error(`Pull request #${pr} already has a review in flight.`);
	}
	const review: StartingReview = { phase: "starting", ...input };
	reviews[key] = review;
	return review;
};

export const prepareReview = (
	reviews: ReviewRuns,
	pr: number,
	starting: StartingReview,
	workspace: { slot: string; checkout: string },
): DelegatingReview => {
	const key = String(pr);
	if (reviews[key] !== starting) {
		throw new Error(`Pull request #${pr} review changed while its workspace was prepared.`);
	}
	const review: DelegatingReview = {
		...starting,
		phase: "delegating",
		workspace: workspace.slot,
		checkout: workspace.checkout,
	};
	reviews[key] = review;
	return review;
};

export const activateReview = (
	reviews: ReviewRuns,
	pr: number,
	launching: DelegatingReview,
	worker: string,
): ActiveReview => {
	const key = String(pr);
	if (reviews[key] !== launching) {
		throw new Error(`Pull request #${pr} review changed while its worker was delegated.`);
	}
	const { workspace: _workspace, checkout: _checkout, ...facts } = launching;
	const review: ActiveReview = {
		...facts,
		phase: "running",
		worker,
	};
	reviews[key] = review;
	return review;
};

/** Remove only the attempt the caller observed; a replacement is never erased. */
export const clearReview = (
	reviews: ReviewRuns,
	pr: number,
	expected: ReviewRun,
): boolean => {
	const key = String(pr);
	if (reviews[key] !== expected) return false;
	delete reviews[key];
	return true;
};

const string = (value: unknown): value is string => typeof value === "string";
const grace = (value: unknown): value is string | undefined =>
	value === undefined || (string(value) && !Number.isNaN(Date.parse(value)));

const baseFrom = (raw: Record<string, unknown>): ReviewRunBase => {
	/* Boards written before publication policy existed called approval-required
	   runs `preview`. Migrate at the lifecycle boundary once. */
	const mode = raw.mode === "preview" ? "approval-required" : raw.mode;
	if (
		!REVIEW_MODES.includes(mode as never) ||
		(raw.type !== "review" && raw.type !== "re-review") ||
		!string(raw.headSha) ||
		typeof raw.attempt !== "number" ||
		!string(raw.startedAt) ||
		Number.isNaN(Date.parse(raw.startedAt)) ||
		!(raw.stoppedReason === undefined || string(raw.stoppedReason)) ||
		!(raw.automatic === undefined || raw.automatic === true)
	) {
		throw new Error("The board state is invalid.");
	}
	return {
		mode: mode as ReviewMode,
		type: raw.type,
		...(raw.automatic === true ? { automatic: true as const } : {}),
		headSha: raw.headSha,
		attempt: raw.attempt,
		startedAt: raw.startedAt,
		...(raw.stoppedReason === undefined ? {} : { stoppedReason: raw.stoppedReason }),
	};
};

const decodeRun = (raw: unknown, legacyPhase?: ReviewRun["phase"]): ReviewRun => {
	if (!isRecord(raw)) throw new Error("The board state is invalid.");
	const phase = raw.phase ?? legacyPhase;
	const base = baseFrom(raw);
	if (phase === "starting") return { phase, ...base };
	if (phase === "delegating") {
		if (!string(raw.workspace) || !string(raw.checkout)) {
			throw new Error("The board state is invalid.");
		}
		return { phase, ...base, workspace: raw.workspace, checkout: raw.checkout };
	}
	if (
		phase !== "running" ||
		!string(raw.worker) ||
		!grace(raw.missingSince)
	) {
		throw new Error("The board state is invalid.");
	}
	return {
		phase,
		...base,
		worker: raw.worker,
		...(raw.missingSince === undefined ? {} : { missingSince: raw.missingSince }),
	};
};

const decodeMap = (
	value: unknown,
	legacyPhase?: ReviewRun["phase"],
): ReviewRuns => {
	if (!isRecord(value)) throw new Error("The board state is invalid.");
	const reviews: ReviewRuns = {};
	for (const [key, raw] of Object.entries(value)) {
		const pr = Number(key);
		if (!Number.isSafeInteger(pr) || pr < 1 || String(pr) !== key) {
			throw new Error("The board state is invalid.");
		}
		reviews[key] = decodeRun(raw, legacyPhase);
	}
	return reviews;
};

/** Decode the current one-map store or migrate the former active/launching maps. */
export const decodeReviewRuns = (value: {
	reviews?: unknown;
	active?: unknown;
	launching?: unknown;
}): ReviewRuns => {
	if (value.reviews !== undefined) return decodeMap(value.reviews);
	const active = decodeMap(value.active, "running");
	const launching = decodeMap(value.launching ?? {}, "delegating");
	for (const key of Object.keys(launching)) {
		if (active[key] !== undefined) throw new Error("The board state is invalid.");
	}
	return { ...launching, ...active };
};
