import { isRecord, loadDurableFileSync, saveDurableFileSync } from "../lib/durable-file";
import type { DigestPr } from "./review-digest";

/**
 * The durable list of Brian-authored pull requests handed to `prs` fixers.
 *
 * The list sits beside the review ledger but has its own strict shape. It
 * remembers the last diagnosis boundary, so a daemon reload does not turn an
 * unchanged digest into a fresh pass, and the latest observation, so a
 * worker's fresher GitHub read can flow back without an older loop read
 * clobbering it later.
 */

export const DEFAULT_REDIAGNOSIS_FLOOR_MS = 30 * 60_000;
/** Maximum time Tend treats a verified fix push as work still settling. */
const SETTLE_MINUTES = 30;
/** Minimum gap between autonomous fix spawns for one PR at one head. */
const FIX_ALERT_COOLDOWN_MINUTES = 45;

/** A head Tend saw at an instant — the last alert it raised, or the head a
 *  verified fix produced. */
type FixAlert = {
	at: string;
	headSha: string;
};

type ProducedHead = FixAlert;

export type FixAlertBookkeeping = {
	lastAlert?: FixAlert;
	producedHead?: ProducedHead;
};

type FixObservation = {
	observedAt: string;
	source: "loop" | "worker";
	headSha: string;
	ciStatus?: string;
	pushedSha?: string;
	threadsAnswered?: string[];
};

export type FixListEntry = {
	pr: number;
	title: string;
	url: string;
	addedAt: string;
	/** The full digest transition last diagnosed successfully. */
	lastFingerprint?: string;
	lastDiagnosedAt?: string;
	/** Fix on an already-listed idle row asks for a pass now. */
	forceRequestedAt?: string;
	observation?: FixObservation;
};

export type FixList = {
	version: 1;
	entries: Record<string, FixListEntry>;
};

export const emptyFixList = (): FixList => ({ version: 1, entries: {} });


const isTimestamp = (value: unknown): value is string =>
	typeof value === "string" && !Number.isNaN(Date.parse(value));

const isStringArray = (value: unknown): value is string[] =>
	Array.isArray(value) && value.every((item) => typeof item === "string");

const invalid = (): never => {
	throw new Error("The fix list is invalid.");
};

const decodeObservation = (value: unknown): FixObservation => {
	if (
		!isRecord(value) ||
		!isTimestamp(value.observedAt) ||
		(value.source !== "loop" && value.source !== "worker") ||
		typeof value.headSha !== "string" ||
		!(value.ciStatus === undefined || typeof value.ciStatus === "string") ||
		!(value.pushedSha === undefined || typeof value.pushedSha === "string") ||
		!(value.threadsAnswered === undefined || isStringArray(value.threadsAnswered))
	) {
		return invalid();
	}
	return {
		observedAt: value.observedAt,
		source: value.source,
		headSha: value.headSha,
		...(value.ciStatus === undefined ? {} : { ciStatus: value.ciStatus }),
		...(value.pushedSha === undefined ? {} : { pushedSha: value.pushedSha }),
		...(value.threadsAnswered === undefined
			? {}
			: { threadsAnswered: value.threadsAnswered }),
	};
};

const decodeEntry = (value: unknown): FixListEntry => {
	if (
		!isRecord(value) ||
		typeof value.pr !== "number" ||
		!Number.isSafeInteger(value.pr) ||
		value.pr < 1 ||
		typeof value.title !== "string" ||
		typeof value.url !== "string" ||
		!isTimestamp(value.addedAt) ||
		!(value.lastFingerprint === undefined || typeof value.lastFingerprint === "string") ||
		!(value.lastDiagnosedAt === undefined || isTimestamp(value.lastDiagnosedAt)) ||
		!(value.forceRequestedAt === undefined || isTimestamp(value.forceRequestedAt))
	) {
		return invalid();
	}
	return {
		pr: value.pr,
		title: value.title,
		url: value.url,
		addedAt: value.addedAt,
		...(value.lastFingerprint === undefined
			? {}
			: { lastFingerprint: value.lastFingerprint }),
		...(value.lastDiagnosedAt === undefined
			? {}
			: { lastDiagnosedAt: value.lastDiagnosedAt }),
		...(value.forceRequestedAt === undefined
			? {}
			: { forceRequestedAt: value.forceRequestedAt }),
		...(value.observation === undefined
			? {}
			: { observation: decodeObservation(value.observation) }),
	};
};

const decodeFixList = (value: unknown): FixList => {
	if (!isRecord(value) || value.version !== 1 || !isRecord(value.entries)) return invalid();
	const entries: Record<string, FixListEntry> = {};
	for (const [key, raw] of Object.entries(value.entries)) {
		const entry = decodeEntry(raw);
		if (key !== String(entry.pr)) return invalid();
		entries[key] = entry;
	}
	return { version: 1, entries };
};

/** A missing list is an empty list. A corrupt list throws instead of silently
 * forgetting which pull requests Brian handed to the fixers. */
export const loadFixList = (path: string): FixList => {
	const loaded = loadDurableFileSync(path, {
		decode: decodeFixList,
		missing: emptyFixList,
	});
	if (loaded.ok) return loaded.value;
	if (loaded.phase === "read") throw loaded.cause;
	if (loaded.cause instanceof Error && loaded.cause.message === "The fix list is invalid.") {
		throw loaded.cause;
	}
	return invalid();
};

/** Atomic save with the same previous-file backup convention as the review
 * ledger. */
export const saveFixList = (path: string, list: FixList): void => {
	const decoded = decodeFixList(list);
	saveDurableFileSync(path, decoded);
};

/** Fix adds a Brian-authored PR. Pressing Fix again keeps the durable entry
 * and marks it for an immediate pass. */
export const addToFixList = (
	list: FixList,
	pr: DigestPr,
	at: string,
	devLogin: string,
): FixList => {
	if (pr.author.toLowerCase() !== devLogin.toLowerCase()) {
		throw new Error(`Only a pull request authored by ${devLogin} can enter the fix list.`);
	}
	if (!isTimestamp(at)) throw new Error("The fix-list timestamp is invalid.");
	const previous = list.entries[String(pr.pr)];
	const entry: FixListEntry =
		previous === undefined
			? { pr: pr.pr, title: pr.title, url: pr.url, addedAt: at }
			: {
					...previous,
					title: pr.title,
					url: pr.url,
					forceRequestedAt: at,
				};
	return {
		...list,
		entries: { ...list.entries, [String(pr.pr)]: entry },
	};
};

export const removeFromFixList = (list: FixList, pr: number): FixList => {
	const entries = { ...list.entries };
	delete entries[String(pr)];
	return { ...list, entries };
};

/**
 * The digest transition that earns a fast diagnosis.
 *
 * `bucket` alone is deliberately insufficient: it collapses pending CI,
 * failing CI, conflicts and requested changes into `author`. Optional
 * ai-sharing#2 facts participate only when the feed actually carries them.
 */
export const transitionFingerprint = (pr: DigestPr): string =>
	JSON.stringify({
		headSha: pr.headSha,
		bucket: pr.bucket,
		mergeState: pr.mergeState,
		updatedAt: pr.updatedAt ?? null,
		waitStartAt: pr.waitStartAt ?? null,
		...(pr.ciStatus === undefined ? {} : { ciStatus: pr.ciStatus }),
		...(pr.hasConflict === undefined ? {} : { hasConflict: pr.hasConflict }),
	});

/** GitHub's PR activity clock is the cheap invalidation signal for facts that
 * are absent from the digest, notably a new review on an unchanged head. Old
 * persisted fingerprints intentionally count as changed once so deployments
 * adopting `updatedAt` refresh their watched PRs instead of staying stale. */
export const githubActivityChanged = (entry: FixListEntry, pr: DigestPr): boolean => {
	if (pr.updatedAt === undefined) return false;
	if (entry.lastFingerprint === undefined) return true;
	try {
		const previous = JSON.parse(entry.lastFingerprint) as unknown;
		if (!isRecord(previous)) return true;
		return previous.updatedAt !== pr.updatedAt;
	} catch {
		return true;
	}
};

type DiagnosisCause = "forced" | "transition" | "periodic";

/** A transition is the fast path. The periodic floor is independent and
 * eventually re-checks an unchanged fingerprint because no digest can carry
 * every fact forever. */
export const diagnosisCause = (
	entry: FixListEntry,
	pr: DigestPr,
	now: number,
	floorMs: number = DEFAULT_REDIAGNOSIS_FLOOR_MS,
): DiagnosisCause | null => {
	if (entry.forceRequestedAt !== undefined) return "forced";
	if (entry.lastFingerprint !== transitionFingerprint(pr)) return "transition";
	if (entry.lastDiagnosedAt === undefined) return "periodic";
	return now - Date.parse(entry.lastDiagnosedAt) >= floorMs ? "periodic" : null;
};

const withinMinutes = (at: string, now: number, minutes: number): boolean =>
	now - Date.parse(at) < minutes * 60_000;

/**
 * Suppression means work already done is still settling, never that a PR is
 * ignored. A verified Tend-produced head is authoritative for at most the
 * settle window. Without attribution, the feed push time and same-head alert
 * cooldown are conservative fallbacks. Any head absent from Tend's records
 * re-arms immediately, even inside both fallback windows.
 */
export const shouldSuppressFixAlert = (
	bookkeeping: FixAlertBookkeeping | undefined,
	pr: Pick<DigestPr, "headSha" | "pushedAt" | "reviewable">,
	now: number,
): boolean => {
	if (pr.reviewable) return false;

	const produced = bookkeeping?.producedHead;
	if (produced?.headSha === pr.headSha) {
		return withinMinutes(produced.at, now, SETTLE_MINUTES);
	}

	const lastAlert = bookkeeping?.lastAlert;
	const alertMatches = lastAlert?.headSha === pr.headSha;
	const hasKnownHead = produced !== undefined || lastAlert !== undefined;
	if (hasKnownHead && !alertMatches) return false;

	if (!hasKnownHead && pr.pushedAt !== undefined) {
		const pushedAt = Date.parse(pr.pushedAt);
		if (
			Number.isFinite(pushedAt) &&
			withinMinutes(pr.pushedAt, now, SETTLE_MINUTES)
		) {
			return true;
		}
	}

	return lastAlert !== undefined && withinMinutes(lastAlert.at, now, FIX_ALERT_COOLDOWN_MINUTES);
};

export const recordFixAlert = (
	bookkeeping: FixAlertBookkeeping | undefined,
	headSha: string,
	at: string,
): FixAlertBookkeeping => {
	if (!isTimestamp(at)) throw new Error("The fix alert timestamp is invalid.");
	return {
		...(bookkeeping ?? {}),
		lastAlert: { at, headSha },
	};
};

export const recordProducedHead = (
	bookkeeping: FixAlertBookkeeping | undefined,
	headSha: string,
	at: string,
): FixAlertBookkeeping => {
	if (!isTimestamp(at)) throw new Error("The produced-head timestamp is invalid.");
	return {
		...(bookkeeping ?? {}),
		producedHead: { at, headSha },
	};
};

/** Persist the transition only after its diagnosis succeeded. A failed read
 * therefore retries on the next tick instead of hiding behind the floor. */
export const recordFixDiagnosis = (
	entry: FixListEntry,
	pr: DigestPr,
	at: string,
): FixListEntry => {
	if (!isTimestamp(at)) throw new Error("The diagnosis timestamp is invalid.");
	const { forceRequestedAt, ...rest } = entry;
	void forceRequestedAt;
	return mergeFixObservation(
		{
			...rest,
			lastFingerprint: transitionFingerprint(pr),
			lastDiagnosedAt: at,
		},
		{
			observedAt: at,
			source: "loop",
			headSha: pr.headSha,
			...(pr.ciStatus === undefined ? {} : { ciStatus: pr.ciStatus }),
		},
	);
};

/** Freshest observation wins. Worker time is authoritative only when it is
 * newer than the record it is joining — narrative never gets to travel back
 * in time and overwrite a later GitHub read. */
export const mergeFixObservation = (
	entry: FixListEntry,
	observation: FixObservation,
): FixListEntry => {
	decodeObservation(observation);
	if (
		entry.observation !== undefined &&
		Date.parse(entry.observation.observedAt) > Date.parse(observation.observedAt)
	) {
		return entry;
	}
	return { ...entry, observation: structuredClone(observation) };
};
