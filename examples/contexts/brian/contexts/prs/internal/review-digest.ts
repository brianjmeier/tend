import { isRecord } from "../lib/durable-file";
import { opt } from "../lib/decode";
import {
	decodePrWorkRules,
	type PrWorkRuleMatch,
} from "./pr-work-rules";

/**
 * The market row: one open pull request as the board sees it.
 *
 * The rows are Tend's own read of GitHub (`market-feed.ts` reads, `market-rows.ts`
 * derives); this module is the shape they land in and the decoder every row
 * passes through, so a row built from a live read, a pressed PR's single read
 * and a test fixture are all held to the same contract. The names are the
 * digest's, from when Alan's watchdog published them — kept so every consumer
 * (the pilot, the detail tier, the fixing list, the view) reads on unchanged.
 *
 * Decoding is strict on the fields the board relies on and silent about the
 * rest, and a malformed optional field reads as absent rather than poisoning
 * every other row.
 */

export type DigestPr = {
	pr: number;
	title: string;
	url: string;
	author: string;
	isDraft: boolean;
	isAdr: boolean;
	headSha: string;
	/** GitHub's PR activity clock. Review submissions and comments move it,
	 * cheaply invalidating the richer diagnosis only for watched PRs. */
	updatedAt?: string;
	/** author | rereview | partial | first | ready | draft. */
	bucket: string;
	waitingHours: number;
	reviewable: boolean;
	needsVolunteer: boolean;
	waitingOnSpecific: boolean;
	named: string[];
	requestedReviewers: string[];
	staleApprovers: string[];
	humansAtHead: string[];
	engagedAtHead: string[];
	mergeState: string | null;
	mergeable?: string | null;
	pushedAt?: string;
	waitStartAt?: string;
	/* Optional on the WIRE so a fixture may omit them, but the detail tier
	   needs every one of them and fails loudly naming whichever is missing:
	   a read that stops carrying these is a regression to be seen, not one to
	   be quietly worked around. */
	ciStatus?: string;
	ciFailures?: string[];
	hasConflict?: boolean;
	authorReasons?: string[];
	/** Canonical, ordered authored-PR rules behind the status words above. */
	workRules?: PrWorkRuleMatch[];
	totalApprovalsAtHead?: number;
	crApprovedAtHead?: boolean;
	changesRequestedAtHead?: string[];
	autoMerge?: boolean;
	headRefName?: string;
	baseRefName?: string;
	isCrossRepository?: boolean;
	/** Nullable position: GitHub can say "queued, position unknown". */
	mergeQueue?: { position: number | null; enqueuedAt?: string | null } | null;
	archPaths?: string[];
};

export type ReviewDigest = {
	generatedAt: string;
	counts: Record<string, number>;
	prs: DigestPr[];
};


const isStringArray = (value: unknown): value is string[] =>
	Array.isArray(value) && value.every((item) => typeof item === "string");

/* The annotation sits on the const: TypeScript only lets a never-returning
   call end a control-flow branch when the callee NAME is declared to return
   never, so `(): never =>` alone would leave every guard un-narrowed. */
const invalidDigest: () => never = () => {
	throw new Error("The market rows are invalid.");
};

const stringOrNull = (value: unknown): value is string | null =>
	typeof value === "string" || value === null;

/* A malformed optional field is treated as ABSENT rather than poisoning the
   whole read: one bad row must not cost the board every other pull request.
   Absent then reaches the detail tier, which refuses loudly and names it. */
const optionalString = (value: unknown): string | undefined =>
	typeof value === "string" ? value : undefined;
const optionalBoolean = (value: unknown): boolean | undefined =>
	typeof value === "boolean" ? value : undefined;
const optionalNumber = (value: unknown): number | undefined =>
	typeof value === "number" && Number.isFinite(value) ? value : undefined;
const optionalStringArray = (value: unknown): string[] | undefined =>
	value === undefined ? undefined : isStringArray(value) ? value : undefined;

const decodePr = (value: unknown): DigestPr => {
	if (!isRecord(value)) invalidDigest();
	if (
		typeof value.pr !== "number" ||
		!Number.isSafeInteger(value.pr) ||
		value.pr < 1 ||
		typeof value.title !== "string" ||
		typeof value.url !== "string" ||
		typeof value.author !== "string" ||
		typeof value.isDraft !== "boolean" ||
		typeof value.isAdr !== "boolean" ||
		typeof value.headSha !== "string" ||
		typeof value.bucket !== "string" ||
		typeof value.waitingHours !== "number" ||
		typeof value.reviewable !== "boolean" ||
		typeof value.needsVolunteer !== "boolean" ||
		typeof value.waitingOnSpecific !== "boolean" ||
		!isStringArray(value.named) ||
		!isStringArray(value.requestedReviewers) ||
		!isStringArray(value.staleApprovers) ||
		!isStringArray(value.humansAtHead) ||
		!isStringArray(value.engagedAtHead) ||
		!stringOrNull(value.mergeState)
	) {
		invalidDigest();
	}
	/* A queued pull request whose position GitHub has not settled yet still
	   answers "queued". Dropping it to undefined would read as "not queued"
	   once the detail tier stopped covering for the feed. */
	const mergeQueue = isRecord(value.mergeQueue)
		? {
				position: typeof value.mergeQueue.position === "number" ? value.mergeQueue.position : null,
				...(value.mergeQueue.enqueuedAt === undefined
					? {}
					: { enqueuedAt: typeof value.mergeQueue.enqueuedAt === "string" ? value.mergeQueue.enqueuedAt : null }),
			}
		: value.mergeQueue === null
			? null
			: undefined;
	const workRules = decodePrWorkRules(value.workRules);
	return {
		pr: value.pr,
		title: value.title,
		url: value.url,
		author: value.author,
		isDraft: value.isDraft,
		isAdr: value.isAdr,
		headSha: value.headSha,
		...opt("updatedAt", optionalString(value.updatedAt)),
		bucket: value.bucket,
		waitingHours: value.waitingHours,
		reviewable: value.reviewable,
		needsVolunteer: value.needsVolunteer,
		waitingOnSpecific: value.waitingOnSpecific,
		named: value.named,
		requestedReviewers: value.requestedReviewers,
		staleApprovers: value.staleApprovers,
		humansAtHead: value.humansAtHead,
		engagedAtHead: value.engagedAtHead,
		mergeState: value.mergeState,
		...(stringOrNull(value.mergeable) ? { mergeable: value.mergeable } : {}),
		...(optionalString(value.pushedAt) !== undefined ? { pushedAt: value.pushedAt as string } : {}),
		...opt("waitStartAt", optionalString(value.waitStartAt)),
		...(optionalString(value.ciStatus) !== undefined ? { ciStatus: value.ciStatus as string } : {}),
		...(optionalStringArray(value.ciFailures) !== undefined
			? { ciFailures: value.ciFailures as string[] }
			: {}),
		...(optionalBoolean(value.hasConflict) !== undefined
			? { hasConflict: value.hasConflict as boolean }
			: {}),
		...(optionalStringArray(value.authorReasons) !== undefined
			? { authorReasons: value.authorReasons as string[] }
			: {}),
		...(workRules === undefined ? {} : { workRules }),
		...(optionalNumber(value.totalApprovalsAtHead) !== undefined
			? { totalApprovalsAtHead: value.totalApprovalsAtHead as number }
			: {}),
		...(optionalBoolean(value.crApprovedAtHead) !== undefined
			? { crApprovedAtHead: value.crApprovedAtHead as boolean }
			: {}),
		...(optionalStringArray(value.changesRequestedAtHead) !== undefined
			? { changesRequestedAtHead: value.changesRequestedAtHead as string[] }
			: {}),
		...(optionalBoolean(value.autoMerge) !== undefined
			? { autoMerge: value.autoMerge as boolean }
			: {}),
		...opt("headRefName", optionalString(value.headRefName)),
		...opt("baseRefName", optionalString(value.baseRefName)),
		...(optionalBoolean(value.isCrossRepository) !== undefined
			? { isCrossRepository: value.isCrossRepository as boolean }
			: {}),
		...(mergeQueue !== undefined ? { mergeQueue } : {}),
		...(optionalStringArray(value.archPaths) === undefined
			? {}
			: { archPaths: value.archPaths as string[] }),
	};
};

/** Strict on the fields this tier relies on, silent about the rest. */
export const decodeDigest = (value: unknown): ReviewDigest => {
	if (!isRecord(value)) invalidDigest();
	if (
		typeof value.generatedAt !== "string" ||
		Number.isNaN(Date.parse(value.generatedAt)) ||
		!isRecord(value.counts) ||
		!Array.isArray(value.prs)
	) {
		invalidDigest();
	}
	return {
		generatedAt: value.generatedAt,
		counts: value.counts as Record<string, number>,
		prs: value.prs.map(decodePr),
	};
};

/** How old the picture is, in milliseconds. Negative ages (a clock ahead of
 *  this one) read as zero — fresh. */
export const digestAgeMs = (digest: Pick<ReviewDigest, "generatedAt">, now: number): number =>
	Math.max(0, now - Date.parse(digest.generatedAt));

export type DigestFetch =
	| {
			ok: true;
			digest: ReviewDigest;
			/** True when this is the last-good cache standing in for a fetch that
			 *  just failed — the stale chip the board draws. */
			fromCache: boolean;
			fetchedAt: string;
	  }
	| { ok: false; error: string };
