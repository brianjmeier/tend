import type { AgentModel, CallVerdict, ConversationTranscriptRow, GatedCall, SessionRef, Tend, TurnEnd } from "tend";
import type { KitTimers } from "tend/kit";

import { checkPrompt, readyCheck } from "./brief";
import type { CitedComment } from "./cited-comments";
import type { DecisionInForce } from "./decisions";
import { LIMIT_DEFAULT_WAIT_MS, limitEndOf, limitWordsOf, type LimitEnd, type LimitKindOf } from "./limit-ended";
import { CONVERSATION_MOVED, isStaleRead, readFresh } from "./lib/fresh-read";
import { PassStopped, passSteps } from "./lib/pass-step";
import { providerRefusalOf, type ProviderRefusal } from "./lib/provider-refusal";
import { clip } from "./lib/text";
import { createOutage } from "./outage";

export const REVIEWER_REF: SessionRef = { kind: "safety-reviewer", id: "reviewer" };
const REVIEWS_KIND = "safety-reviews";
export const reviewsRef = (caller: string): SessionRef => ({ kind: REVIEWS_KIND, id: caller });

type TranscriptRead = (input: { id: string }) => Promise<{ items: readonly ConversationTranscriptRow[] }>;
export type ReviewerSessions = Pick<Tend["sessions"], "spawn" | "prompt" | "delete" | "revive" | "peers" | "send"> & { transcript?: TranscriptRead };
export type ReviewerTend = { sessions: ReviewerSessions; reports: Pick<Tend["reports"], "file">; memory?: object };
type Ahead = (session: string) => Promise<void>;
const NOT_AHEAD: Ahead = async () => {};
type Standing = { id: string; alive: boolean; refs?: readonly SessionRef[]; conversation?: { status: string; revision: number; turnEnd?: TurnEnd; waitingForAgent?: { until: string | null; waitsFor?: string } } };
export type HeldCheck = {
	resolve: (verdict: CallVerdict) => void;
	reject: (error: Error) => void;
	cancel: () => void;
	caller: string | null;
	reviewer: string | null;
	words: string;
	offered: readonly string[];
};
export type HeldChecks = Map<string, HeldCheck>;

export type VerdictInput = { check: string; allow: boolean; reason: string };

/** Where reviewers run while the station's own model key is over its budget:
 *  a program and model billed elsewhere, and the name its verdicts carry. */
export type ReviewerFallback = { program: string; account: string | null; model: AgentModel; label: string };

export type ReviewerRoutes = { route: ReviewerFallback | null; standIns: readonly ReviewerFallback[] };

export type ReviewerOptions = {
	stationId: string;
	preamble: () => string;
	standing: (caller: string) => Promise<string>;
	clock: KitTimers;
	newCheckId: () => string;
	held: HeldChecks;
	maxReviews: number;
	deadlineMs: number;
	promptGraceMs: number;
	restartWaitMs: number;
	restartWaitMostMs: number;
	settleMs: number;
	outageAlertMs: number;
	onFresh: (caller: string) => void;
	report: (line: string) => void;
	/** Builds `{ unjudged: true, reason }` on a Tend whose gate understands it;
	 *  null on one that does not, where a stopped check is denied and a timed
	 *  out or crashed one fails, as before. */
	unjudged: ((reason: string) => CallVerdict) | null;
	/** null: reviewers start on whatever the station's agent policy picks. */
	route: ReviewerFallback | null;
	/** Walked in order while the routes before them are over budget or cannot start; empty: an over-budget key opens the outage at once. */
	standIns: readonly ReviewerFallback[];
	/** Tend's recognizer for a provider's limit words; null on a Tend that does not export it, where a limit-ended turn reads as a reviewer without a verdict. */
	limitKindOf: LimitKindOf | null;
};

type Assigned = { id: string; reviews: number; briefed: boolean };
type Failure = { why: string; error: Error; refusal: ProviderRefusal | null };
type Restart = { failures: number; at: number; failure: Failure };

export const HEALTH_WINDOW_MS = 10 * 60_000;
export const OUTAGE_COOL_DOWN_MS = 10 * 60_000;
type DownCause = "budget" | "key" | "missing" | "outage" | "limit";
type Down = { why: string; retryAt: number; waitMs: number; cause: DownCause };
type GoingDown = { cause: DownCause; waitMs: number };
const REMEDIES: Readonly<Record<DownCause, string | null>> = {
	budget: "Raise or reset the budget.",
	key: "Fix or replace the key.",
	missing: "Change the reviewer steps on the Safety page.",
	outage: null,
	limit: null,
};
const MODEL_NOT_FOUND = "model not found";
const RETURNING: readonly DownCause[] = ["outage", "limit"];
export type StepState = { state: "in use" | "standing by" | "down"; why: string | null; retryAt: string | null };
export type ReviewerHealth = { lastVerdictAt: string | null; answered: number; route: string | null };

const isReviewerRef = (ref: SessionRef): boolean => ref.kind === REVIEWER_REF.kind && ref.id === REVIEWER_REF.id;
const callerOf = (session: Standing): string | null => (session.refs ?? []).find((ref) => ref.kind === REVIEWS_KIND)?.id ?? null;
const isReviewerOnBoard = (session: Standing): boolean => (session.refs ?? []).some(isReviewerRef);
const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));
const cannotRun = (why: string): Error => new Error(`The Safety reviewer could not run: ${why}`);
const NO_VERDICT = "The Safety reviewer could not deliver a verdict";
const followUpOf = (stationId: string, checks: readonly string[]): string => `Call actions.${stationId}.verdict for check ${checks.join(", ")} now, allow or deny with your reason.`;
const STOPPED_REASON = "Safety was stopped before it judged this call.";
export const STOPPED_VERDICT: CallVerdict = { allow: false, reason: STOPPED_REASON };
export const stoppedVerdict = (unjudged: ((reason: string) => CallVerdict) | null): CallVerdict => unjudged?.(STOPPED_REASON) ?? STOPPED_VERDICT;
const readyIdOf = (caller: string): string => `ready-${caller}`;
const FAILED_TURN = "its last turn ended in an error";
const UNSAID = `${FAILED_TURN}, and neither its turn end nor its transcript said why.`;
const ERROR_TEXT_MAX = 300;
const STANDING_UNREADABLE = `${CONVERSATION_MOVED}, so Brian's standing words are not here. If a check rests on his words, refuse it with this reason: "${CONVERSATION_MOVED}; make the call again."`;

const routeOf = (route: ReviewerFallback | null) => {
	if (route === null) return {};
	return { program: route.program, model: route.model, ...(route.account === null ? {} : { account: route.account }) };
};

const plainFailure = (why: string): Failure => ({ why, error: cannotRun(why), refusal: null });
const movesOn = (refusal: ProviderRefusal | null): refusal is ProviderRefusal => refusal !== null && refusal.routeDown;
const causeOf = (refusal: ProviderRefusal): DownCause => {
	if (refusal.modelMissing) return "missing";
	if (!refusal.lasting) return "outage";
	return refusal.status === 429 ? "budget" : "key";
};
const providerOf = (route: ReviewerFallback): string => ("provider" in route.model ? route.model.provider : "");
const isSameModel = (one: ReviewerFallback | null, other: ReviewerFallback | null): boolean =>
	one !== null && other !== null && one.program === other.program && providerOf(one) === providerOf(other) && one.model.modelId === other.model.modelId;

const lastTurnErrorOf = (rows: readonly ConversationTranscriptRow[]): string | null => {
	for (const { item } of [...rows].reverse()) {
		if (item.role === "user") return null;
		const error = [...item.parts].reverse().find((part) => part.kind === "note" && part.note === "error" && part.text.trim() !== "");
		if (error?.kind === "note") return error.text.trim();
	}
	return null;
};

const errorTextOf = async (sessions: ReviewerSessions, id: string): Promise<string | null> => {
	if (typeof sessions.transcript !== "function") return null;
	const page = await sessions.transcript({ id }).catch(() => null);
	return page === null ? null : lastTurnErrorOf(page.items);
};

const turnFailureOf = async (sessions: ReviewerSessions, id: string): Promise<Failure> => {
	const text = await errorTextOf(sessions, id);
	if (text === null) return plainFailure(UNSAID);
	const refusal = providerRefusalOf(text);
	if (refusal === null) return plainFailure(`${FAILED_TURN}: ${clip(text, ERROR_TEXT_MAX)}`);
	return { why: refusal.line, error: refusal.lasting ? new Error(`Safety is unavailable: ${refusal.line}.`) : cannotRun(refusal.line), refusal };
};

const failureOf = async (sessions: ReviewerSessions, session: Standing): Promise<Failure | null> => {
	const glance = session.conversation;
	if (glance === undefined) return null;
	if (session.alive && glance.status === "failed") return turnFailureOf(sessions, session.id);
	const end = glance.turnEnd;
	if (end?.kind === "exited" && end.code !== null && end.code !== 0) return plainFailure(`its program exited with code ${String(end.code)}.`);
	return null;
};

export const createReviewer = (options: ReviewerOptions) => {
	const assigned = new Map<string, Assigned>();
	const starting = new Map<string, Promise<Assigned>>();
	const pending = options.held;
	const retired = new Set<string>();
	const heard = new Set<string>();
	const restarts = new Map<string, Restart>();
	const waking = new Map<string, Promise<string>>();
	const revived = new Set<string>();
	const quiet = new Map<string, { revision: number; at: number }>();
	const replaced = new Map<string, { id: string; label: string }>();
	const alarmed = new Set<string>();
	const shown = new Map<string, string>();
	const stopped = stoppedVerdict(options.unjudged);
	const notJudged = (check: Pick<HeldCheck, "resolve" | "reject">, error: Error): void => {
		if (options.unjudged === null) check.reject(error);
		else check.resolve(options.unjudged(error.message));
	};
	const PRIMARY = -1;
	let routes: ReviewerRoutes = { route: options.route, standIns: options.standIns };
	const onOldRoute = new Set<string>();
	const rungOn = new Map<string, number>();
	const followedUp = new Set<string>();
	const down = new Map<number, Down>();
	const labelOf = (rung: number): string => (rung === PRIMARY ? routes.route?.label ?? "Safety's own model" : routes.standIns[rung]!.label);
	const rungOf = (sessionId: string): number => rungOn.get(sessionId) ?? PRIMARY;
	const isDown = (rung: number): boolean => down.has(rung) && options.clock.now() < down.get(rung)!.retryAt;
	const rungs = (): number[] => [PRIMARY, ...routes.standIns.map((_, at) => at)];
	const nextRung = (after: number): number | null => rungs().find((rung) => rung > after && !isDown(rung)) ?? null;
	const everyRouteOut = (): string => `every reviewer route is out. ${rungs().map((rung) => `${labelOf(rung)}: ${down.get(rung)?.why ?? "not tried"}`).join("; ")}.`;
	const isAllOut = (): boolean => routes.standIns.length > 0 && down.has(PRIMARY) && nextRung(PRIMARY) === null;
	const verdictsAt: number[] = [];
	const heardVerdict = (): void => {
		const now = options.clock.now();
		verdictsAt.push(now);
		while (verdictsAt.length > 1 && verdictsAt[0]! < now - HEALTH_WINDOW_MS) verdictsAt.shift();
	};
	const routeNow = (): string | null => {
		if (outage.standing() !== null) return null;
		const primary = down.get(PRIMARY);
		if (primary === undefined) return labelOf(PRIMARY);
		const on = nextRung(PRIMARY);
		return on === null ? null : `${labelOf(on)}: ${labelOf(PRIMARY)} is out, ${primary.why}`;
	};
	const allOutRemedy = (): string => {
		const remedies = [...new Set([...down.values()].map((out) => REMEDIES[out.cause]).filter((remedy) => remedy !== null))];
		return remedies.length === 0 ? "Safety tries them again on its own." : remedies.join(" ");
	};
	const allOutNote = (): string | null => (isAllOut() ? `Safety is unavailable: ${everyRouteOut()} ${allOutRemedy()}` : null);
	const namedDown = (cause: DownCause): string => {
		if (cause === "limit") return `${labelOf(PRIMARY)}: `;
		if (cause !== "missing") return "";
		return `${rungs().filter((rung) => down.get(rung)?.cause === "missing").map(labelOf).join(", ")}: `;
	};
	const runningNote = (): string | null => {
		const primary = down.get(PRIMARY);
		const on = nextRung(PRIMARY);
		if (primary === undefined || on === null) return null;
		const remedy = REMEDIES[primary.cause] ?? `Safety tries ${labelOf(PRIMARY)} again on its own.`;
		return `Safety's reviewers run on ${labelOf(on)}: ${namedDown(primary.cause)}${primary.why}. ${remedy}`;
	};
	/** The route a fresh reviewer starts on: the first not over budget, and a route whose wait has passed once each probe wait. */
	const rungForStart = (): number => {
		for (const rung of rungs()) {
			const out = down.get(rung);
			if (out === undefined) return rung;
			if (options.clock.now() >= out.retryAt) {
				out.retryAt = options.clock.now() + out.waitMs;
				return rung;
			}
		}
		return PRIMARY;
	};
	const routeAt = (rung: number): ReviewerFallback | null => (rung === PRIMARY ? routes.route : routes.standIns[rung]!);
	const isBehind = (sessionId: string): boolean => rungs().some((rung) => rung < rungOf(sessionId) && !isDown(rung) && RETURNING.includes(down.get(rung)?.cause ?? "outage"));
	const whyOnStandIn = (): string => (down.get(PRIMARY)?.cause === "budget" ? "Safety's model key is over its budget" : "Safety's own model is out");
	const labelled = (sessionId: string, reason: string): string =>
		rungOf(sessionId) === PRIMARY ? reason : `${reason} (reviewed by ${labelOf(rungOf(sessionId))} while ${whyOnStandIn()})`;
	const outage = createOutage({ stationId: options.stationId, clock: options.clock, alertAfterMs: options.outageAlertMs, probeEveryMs: options.restartWaitMostMs, report: options.report });

	const aheadOf = (tend: ReviewerTend): Ahead => {
		const ahead: unknown = tend.memory !== undefined && "ahead" in tend.memory ? tend.memory.ahead : undefined;
		if (typeof ahead !== "function") return NOT_AHEAD;
		return (session) => Promise.resolve().then(() => ahead({ session })).catch((error: unknown) => {
			options.report(`The Safety reviewer ${session} could not be moved ahead of other starts waiting for memory: ${messageOf(error)}`);
		});
	};

	const standingOf = (caller: string): Promise<string | null> => readFresh(() => options.standing(caller)).catch((error: unknown) => {
		options.report(`Brian's standing words for ${caller} could not be read: ${messageOf(error)}`);
		return isStaleRead(error) ? STANDING_UNREADABLE : null;
	});

	const briefed = (preamble: boolean, standing: string | null, seen: string | undefined, words: string): string => {
		const parts = preamble ? [options.preamble()] : [];
		if (standing !== null && standing !== seen) parts.push(standing);
		return [...parts, words].filter((part) => part !== "").join("\n\n");
	};

	const promptWith = async (sessions: ReviewerSessions, caller: string, id: string, preamble: boolean, words: string): Promise<void> => {
		const standing = await standingOf(caller);
		await sessions.prompt({ id, message: briefed(preamble, standing, preamble ? undefined : shown.get(id), words), delivery: "steer", recall: null });
		if (standing !== null) shown.set(id, standing);
	};

	const heldFor = (caller: string | null): number => [...pending.values()].filter((check) => (check.caller ?? null) === caller).length;

	const standingFor = (caller: string, onBoard: readonly Standing[]): (Assigned & { resting: boolean }) | null => {
		const known = assigned.get(caller);
		if (known !== undefined) return { ...known, resting: onBoard.find((session) => session.id === known.id)?.alive === false && !revived.has(known.id) };
		const found = onBoard.find((session) => isReviewerOnBoard(session) && !retired.has(session.id) && callerOf(session) === caller);
		return found === undefined ? null : { id: found.id, reviews: 0, briefed: false, resting: !found.alive && !revived.has(found.id) };
	};

	const reviewsFor = (sessionId: string, onBoard: readonly Standing[]): { caller: string | null } | null => {
		const known = [...assigned].find(([, reviewer]) => reviewer.id === sessionId);
		if (known !== undefined) return { caller: known[0] };
		const found = onBoard.find((session) => session.id === sessionId && isReviewerOnBoard(session));
		return found === undefined ? null : { caller: callerOf(found) };
	};

	const waitingToRestart = (caller: string): Restart | null => {
		const restart = restarts.get(caller);
		return restart !== undefined && options.clock.now() < restart.at ? restart : null;
	};

	/** The checks a reviewer leaving now holds; it stops being the caller's reviewer. */
	const heldBy = (caller: string, id: string): Array<[string, HeldCheck]> => {
		const current = assigned.get(caller)?.id ?? id;
		if (current === id) assigned.delete(caller);
		return [...pending].filter(([, check]) => check.reviewer === id || ((check.reviewer ?? null) === null && (check.caller ?? null) === caller && current === id));
	};

	const retire = async (sessions: ReviewerSessions, caller: string, id: string, failure: Failure): Promise<void> => {
		retired.add(id);
		quiet.delete(id);
		shown.delete(id);
		for (const [checkId, check] of heldBy(caller, id)) {
			pending.delete(checkId);
			check.cancel();
			if (failure.refusal?.lasting === true) check.reject(failure.error);
			else notJudged(check, failure.error);
		}
		if (heard.has(id)) restarts.delete(caller);
		else {
			const failures = (restarts.get(caller)?.failures ?? 0) + 1;
			restarts.set(caller, { failures, at: options.clock.now() + Math.min(options.restartWaitMs * 2 ** (failures - 1), options.restartWaitMostMs), failure });
		}
		options.report(`The Safety reviewer ${id} for ${caller} could not run: ${failure.why}`);
		if (failure.refusal?.lasting === true) outage.refused(caller, failure.refusal);
		await deleteReporting(sessions, id);
	};

	const coolDownOf = (refusal: ProviderRefusal, cause: DownCause): number => {
		if (cause === "missing") return Number.POSITIVE_INFINITY;
		if (cause !== "outage") return options.restartWaitMostMs;
		return refusal.retryAfterMs === null ? OUTAGE_COOL_DOWN_MS : Math.min(refusal.retryAfterMs, OUTAGE_COOL_DOWN_MS);
	};

	const goingDownOf = (refusal: ProviderRefusal): GoingDown => {
		const cause = causeOf(refusal);
		return { cause, waitMs: coolDownOf(refusal, cause) };
	};

	/** A reviewer whose route refused it (over budget, rate limited, refused key, missing model, provider out) hands what it holds to a fresh reviewer on the next route that is up. */
	const fallBack = async (tend: ReviewerTend, caller: string, id: string, refusal: ProviderRefusal, going: GoingDown): Promise<void> => {
		retired.add(id);
		quiet.delete(id);
		shown.delete(id);
		const owed = heldBy(caller, id);
		const wasPrimaryUp = !down.has(PRIMARY);
		const failed = rungOf(id);
		const { cause, waitMs } = going;
		const out = refusal.upstream || refusal.modelMissing ? rungs().filter((rung) => rung === failed || isSameModel(routeAt(rung), routeAt(failed))) : [failed];
		const why = refusal.modelMissing ? MODEL_NOT_FOUND : refusal.line;
		for (const rung of out) down.set(rung, { why, retryAt: options.clock.now() + waitMs, waitMs, cause });
		const words = owed.map(([, check]) => check.words).filter((each) => each !== "").join("\n\n");
		const note = wasPrimaryUp ? runningNote() : null;
		if (note !== null) options.report(note);
		for (let rung = nextRung(rungOf(id)); rung !== null && owed.length > 0; rung = nextRung(rung)) {
			try {
				const fresh = await start(tend.sessions, aheadOf(tend), caller, words, owed.length, null, rung);
				for (const [checkId, check] of owed) if (pending.get(checkId) === check) check.reviewer = fresh.id;
				await deleteReporting(tend.sessions, id);
				return;
			} catch (error) {
				down.set(rung, { why: messageOf(error), retryAt: options.clock.now() + options.restartWaitMostMs, waitMs: options.restartWaitMostMs, cause: "outage" });
			}
		}
		if (owed.length > 0 || nextRung(PRIMARY) === null) {
			const error = new Error(`Safety is unavailable: ${everyRouteOut()}`);
			for (const [checkId, check] of owed) {
				pending.delete(checkId);
				check.cancel();
				check.reject(error);
			}
			outage.refused(caller, refusal);
		}
		await deleteReporting(tend.sessions, id);
	};

	const deleteReporting = async (sessions: ReviewerSessions, id: string): Promise<boolean> => {
		try {
			await sessions.delete(id);
			shown.delete(id);
			rungOn.delete(id);
			onOldRoute.delete(id);
			followedUp.delete(id);
			return true;
		} catch (error) {
			options.report(`The Safety reviewer ${id} could not be deleted: ${messageOf(error)}`);
			return false;
		}
	};

	let swept: Promise<boolean> | null = null;
	const sweepArchived = async (sessions: ReviewerSessions): Promise<boolean> => {
		const found = await sessions.peers(REVIEWER_REF).then((answer) => answer.sessions, () => null);
		if (found === null) return false;
		for (const session of found) if (session.archived && session.station.id === options.stationId) await deleteReporting(sessions, session.id);
		return true;
	};

	const owedBy = (id: string): Array<[string, HeldCheck]> => [...pending].filter(([, check]) => check.reviewer === id);

	const isQuietWithoutVerdict = (session: Standing): boolean => {
		const glance = session.conversation;
		if (!session.alive || glance === undefined || glance.status !== "idle" || glance.turnEnd?.kind !== "ended" || owedBy(session.id).length === 0) {
			quiet.delete(session.id);
			return false;
		}
		const seen = quiet.get(session.id);
		if (seen !== undefined && seen.revision === glance.revision) return options.clock.now() - seen.at >= options.settleMs;
		quiet.set(session.id, { revision: glance.revision, at: options.clock.now() });
		return false;
	};

	const isHeldForLimit = (session: Standing): boolean => session.conversation?.waitingForAgent !== undefined && owedBy(session.id).length > 0;

	const limitOf = async (sessions: ReviewerSessions, session: Standing): Promise<LimitEnd | null> => {
		const held = session.conversation?.waitingForAgent;
		if (held !== undefined) return { kind: held.waitsFor === "sign-in" ? "signed out" : "usage limit", until: held.until === null ? null : Date.parse(held.until) };
		if (options.limitKindOf === null || typeof sessions.transcript !== "function") return null;
		const page = await sessions.transcript({ id: session.id }).catch(() => null);
		return page === null ? null : limitEndOf(page.items, options.limitKindOf, options.clock.now());
	};

	/** A reviewer whose turn its usage limit ended: its route is down until the limit resets, and its checks move on to the next route at once. */
	const limitEnded = async (tend: ReviewerTend, caller: string, id: string, limit: LimitEnd): Promise<void> => {
		const now = options.clock.now();
		const retryAt = limit.until ?? now + LIMIT_DEFAULT_WAIT_MS;
		const why = limitWordsOf(limit, retryAt);
		if (routes.standIns.length === 0) return retire(tend.sessions, caller, id, plainFailure(`${labelOf(rungOf(id))}: ${why}.`));
		await fallBack(tend, caller, id, { status: null, key: null, lasting: false, upstream: false, routeDown: true, modelMissing: false, retryAfterMs: null, line: why }, { cause: "limit", waitMs: Math.max(retryAt - now, options.restartWaitMostMs) });
	};

	const giveUp = async (tend: ReviewerTend, caller: string, id: string, first: { id: string; label: string }): Promise<void> => {
		const owed = owedBy(id);
		const why = `the reviewer on ${first.label} gave no verdict twice, and so did a fresh one on ${labelOf(rungOf(id))}.`;
		for (const [checkId, check] of owed) {
			pending.delete(checkId);
			check.cancel();
			check.reject(new Error(`${NO_VERDICT}: ${why}`));
		}
		if (!alarmed.has(caller)) {
			alarmed.add(caller);
			const ids = owed.map(([checkId]) => checkId);
			await Promise.resolve().then(() => tend.reports.file({
				title: "The Safety reviewer could not deliver a verdict",
				tried: `Safety handed ${caller}'s checks to its reviewer ${first.id}, then to a fresh reviewer, ${id}, asking each once more to call its verdict.`,
				happened: `Reviewers ${first.id} and ${id} both ended their turns without calling actions.${options.stationId}.verdict, so ${String(ids.length)} check(s) were answered unavailable at once: ${ids.join(", ")}.`,
				expected: "A Safety reviewer calls its verdict tool for every check it is handed.",
				evidence: [`caller ${caller}`, `reviewers ${first.id} on ${first.label}, ${id} on ${labelOf(rungOf(id))}`, ...ids.map((checkId) => `check ${checkId}`)],
			})).catch((error: unknown) => { options.report(`The Safety reviewer's failure for ${caller} could not be reported: ${messageOf(error)}`); });
		}
		await retire(tend.sessions, caller, id, plainFailure(why));
	};

	const unanswered = async (tend: ReviewerTend, caller: string, id: string): Promise<void> => {
		quiet.delete(id);
		if (!followedUp.has(id)) {
			followedUp.add(id);
			const checks = owedBy(id).map(([checkId]) => checkId);
			options.report(`The Safety reviewer ${id} for ${caller} ended its turn without a verdict, so it is asked once more.`);
			try {
				await tend.sessions.prompt({ id, message: followUpOf(options.stationId, checks), delivery: "steer", recall: null });
				return;
			} catch (error) {
				options.report(`The Safety reviewer ${id} could not be asked again: ${messageOf(error)}`);
			}
		}
		const first = replaced.get(id);
		replaced.delete(id);
		if (first !== undefined) return giveUp(tend, caller, id, first);
		retired.add(id);
		const owed = owedBy(id);
		options.report(`The Safety reviewer ${id} for ${caller} ended its turn without a verdict, so a fresh reviewer takes its ${String(owed.length)} check(s).`);
		try {
			const fresh = await start(tend.sessions, aheadOf(tend), caller, owed.map(([, check]) => check.words).filter((words) => words !== "").join("\n\n"), owed.length, null);
			replaced.set(fresh.id, { id, label: labelOf(rungOf(id)) });
			for (const [checkId, check] of owed) if (pending.get(checkId) === check) check.reviewer = fresh.id;
		} catch (error) {
			for (const [checkId, check] of owed) {
				pending.delete(checkId);
				check.cancel();
				check.reject(cannotRun(messageOf(error)));
			}
		}
		await deleteReporting(tend.sessions, id);
	};

	const reconcile = async (tend: ReviewerTend, onBoard: readonly Standing[]): Promise<void> => {
		const { sessions } = tend;
		await outage.flush(tend);
		if (swept === null) swept = sweepArchived(sessions).then((done) => { if (!done) swept = null; return done; });
		await swept;
		for (const session of onBoard) {
			if (!isReviewerOnBoard(session) || retired.has(session.id)) continue;
			if (session.alive) revived.delete(session.id);
			const caller = reviewsFor(session.id, onBoard)?.caller ?? null;
			if (caller === null) continue;
			const failure = await failureOf(sessions, session);
			if (failure !== null && routes.standIns.length > 0 && movesOn(failure.refusal)) await fallBack(tend, caller, session.id, failure.refusal, goingDownOf(failure.refusal));
			else if (failure !== null) await retire(sessions, caller, session.id, failure);
			else if (isHeldForLimit(session) || isQuietWithoutVerdict(session)) {
				const limit = await limitOf(sessions, session);
				if (limit === null) await unanswered(tend, caller, session.id);
				else await limitEnded(tend, caller, session.id, limit);
			}
			else if (!session.alive && !revived.has(session.id) && !waking.has(caller) && heldWordsOf(session.id).length > 0) {
				const standing = standingFor(caller, onBoard);
				if (standing?.id !== session.id) continue;
				await wake(sessions, aheadOf(tend), caller, standing, []).catch((error: unknown) => {
					options.report(`The Safety reviewer ${session.id} for ${caller} could not be woken: ${messageOf(error)}`);
				});
			}
		}
	};

	const heldWordsOf = (id: string): string[] => [...pending.values()].filter((check) => check.reviewer === id && check.words).map((check) => check.words);

	const wake = (sessions: ReviewerSessions, ahead: Ahead, caller: string, standing: Assigned, words: readonly string[]): Promise<string> => {
		const message = [...heldWordsOf(standing.id), ...words].join("\n\n");
		const woken = (async () => {
			try {
				await ahead(standing.id);
				await sessions.revive(standing.id, { then: "words" });
			} catch (error) {
				options.report(`The Safety reviewer ${standing.id} for ${caller} could not be revived, so a fresh one starts: ${messageOf(error)}`);
				const fresh = await start(sessions, ahead, caller, message, 1, standing.id);
				for (const check of pending.values()) if (check.reviewer === standing.id) check.reviewer = fresh.id;
				return fresh.id;
			}
			revived.add(standing.id);
			await promptWith(sessions, caller, standing.id, !standing.briefed, message);
			return standing.id;
		})();
		waking.set(caller, woken);
		const clear = () => { if (waking.get(caller) === woken) waking.delete(caller); };
		woken.then(clear, clear);
		return woken;
	};

	const start = (sessions: ReviewerSessions, ahead: Ahead, caller: string, words: string, reviews: number, retired: string | null, on: number | null = null): Promise<Assigned> => {
		const spawning = (async () => {
			const down = outage.standing();
			if (down !== null && !outage.mayStart(caller)) {
				outage.turnedAway(caller);
				throw new Error(down);
			}
			const standing = await standingOf(caller);
			const prompt = briefed(true, standing, undefined, words);
			const rung = on ?? rungForStart();
			const route = routeOf(routeAt(rung));
			const { id } = await sessions.spawn({ displayName: "Safety reviewer", unlisted: true, refs: [REVIEWER_REF, reviewsRef(caller)], conversation: { keepAlive: false, prompt, ...route } });
			if (rung !== PRIMARY) rungOn.set(id, rung);
			await ahead(id);
			if (standing !== null) shown.set(id, standing);
			const fresh = { id, reviews, briefed: true };
			assigned.set(caller, fresh);
			options.onFresh(caller);
			if (retired !== null) await sessions.delete(retired);
			return fresh;
		})();
		starting.set(caller, spawning);
		const clear = () => { if (starting.get(caller) === spawning) starting.delete(caller); };
		spawning.then(clear, clear);
		return spawning;
	};

	const conversationFor = async (sessions: ReviewerSessions, ahead: Ahead, onBoard: readonly Standing[], caller: string, words: string): Promise<string> => {
		for (let waiting = starting.get(caller) ?? waking.get(caller); waiting !== undefined; waiting = starting.get(caller) ?? waking.get(caller)) await waiting.catch(() => undefined);
		const standing = standingFor(caller, onBoard);
		const isAnswering = heldFor(caller) > 1;
		if (standing !== null && !onOldRoute.has(standing.id) && (isAnswering || (standing.reviews < options.maxReviews && !isBehind(standing.id)))) {
			assigned.set(caller, { id: standing.id, reviews: standing.reviews + 1, briefed: true });
			if (standing.resting) return wake(sessions, ahead, caller, standing, [words]);
			await promptWith(sessions, caller, standing.id, !standing.briefed, words);
			return standing.id;
		}
		return (await start(sessions, ahead, caller, words, 1, standing?.id ?? null)).id;
	};

	const startReady = async (sessions: ReviewerSessions, caller: string): Promise<void> => {
		try {
			const fresh = await start(sessions, NOT_AHEAD, caller, ready(caller), 0, null);
			const probe = pending.get(readyIdOf(caller));
			if (probe !== undefined) probe.reviewer = fresh.id;
		} catch (error) {
			options.report(`The Safety reviewer for ${caller} could not be started: ${messageOf(error)}`);
		}
	};

	const ready = (caller: string): string => {
		const checkId = readyIdOf(caller);
		const words = readyCheck(options.stationId, checkId);
		if (pending.has(checkId)) return words;
		const timer = options.clock.setTimeout(() => { pending.delete(checkId); }, options.deadlineMs);
		pending.set(checkId, { resolve: () => {}, reject: () => {}, cancel: () => options.clock.clearTimeout(timer), caller, reviewer: null, words, offered: [] });
		return words;
	};

	const deleteIdle = async (sessions: ReviewerSessions, onBoard: readonly Standing[], listed: ReadonlySet<string>): Promise<void> => {
		for (const [checkId, check] of [...pending]) {
			if (check.caller === null || listed.has(check.caller) || checkId !== readyIdOf(check.caller)) continue;
			pending.delete(checkId);
			check.cancel();
		}
		const owners = new Map<string, string | null>([...assigned].map(([caller, reviewer]) => [reviewer.id, caller]));
		for (const session of onBoard) if (isReviewerOnBoard(session) && !retired.has(session.id) && !owners.has(session.id)) owners.set(session.id, callerOf(session));
		for (const [id, caller] of owners) {
			if ((caller !== null && listed.has(caller)) || (caller !== null && starting.has(caller)) || heldFor(caller) > 0) continue;
			if (await deleteReporting(sessions, id) && caller !== null && assigned.get(caller)?.id === id) assigned.delete(caller);
		}
	};

	const owned = (sessionId: string, checkId: string, onBoard: readonly Standing[], refusal: string): { reviewing: { caller: string | null }; waiting: HeldCheck } => {
		const reviewing = reviewsFor(sessionId, onBoard);
		if (reviewing === null) throw new Error(refusal);
		const waiting = pending.get(checkId);
		if (waiting === undefined) throw new Error(`No check ${checkId} is waiting for a verdict.`);
		const reviewer = waiting.reviewer ?? null;
		const owns = reviewer === null ? reviewing.caller === (waiting.caller ?? null) : reviewer === sessionId;
		if (!owns) throw new Error(`Check ${checkId} is not yours: another session's reviewer answers it.`);
		return { reviewing, waiting };
	};

	return {
		flushOutage: (tend: ReviewerTend): Promise<void> => outage.flush(tend),
		alert: (): string | null => allOutNote() ?? outage.alert() ?? runningNote(),
		back: (): string | null => outage.back(),
		health: (): ReviewerHealth => {
			const since = options.clock.now() - HEALTH_WINDOW_MS;
			const last = verdictsAt.at(-1);
			return { lastVerdictAt: last === undefined ? null : new Date(last).toISOString(), answered: verdictsAt.filter((at) => at >= since).length, route: routeNow() };
		},
		/** Each route, in order: down with why and when it is tried again, the one a fresh reviewer starts on, or standing by. */
		steps: (): StepState[] => {
			const inUse = outage.standing() === null ? nextRung(PRIMARY - 1) : null;
			return rungs().map((rung) => {
				const out = down.get(rung);
				if (out !== undefined && isDown(rung)) return { state: "down", why: out.why, retryAt: Number.isFinite(out.retryAt) ? new Date(out.retryAt).toISOString() : null };
				return { state: rung === inUse ? "in use" : "standing by", why: null, retryAt: null };
			});
		},
		isReviewer: (sessionId: string): boolean => [...assigned.values()].some((reviewer) => reviewer.id === sessionId),
		reconcile,
		/** Brian moved the reviewers: each one now running hands over to a fresh one on the new routes at its caller's next check. */
		reroute: (next: ReviewerRoutes): void => {
			routes = next;
			down.clear();
			for (const reviewer of assigned.values()) onOldRoute.add(reviewer.id);
			for (const id of rungOn.keys()) onOldRoute.add(id);
			rungOn.clear();
		},
		gated: async (tend: ReviewerTend, onBoard: readonly Standing[], callers: readonly string[], signal: AbortSignal): Promise<void> => {
			const { sessions } = tend;
			const step = passSteps(signal);
			try {
				await step("reconcile", reconcile(tend, onBoard));
				const missing = outage.standing() !== null ? [] : callers.filter((caller) => !starting.has(caller) && waitingToRestart(caller) === null && standingFor(caller, onBoard) === null);
				for (const caller of missing) await step(`the reviewer for ${caller}`, startReady(sessions, caller));
				await step("deleteIdle", deleteIdle(sessions, onBoard, new Set(callers)));
			} catch (error) {
				if (error instanceof PassStopped) return;
				throw error;
			}
		},
		review: async (tend: ReviewerTend, onBoard: readonly Standing[], call: GatedCall, delta: string, parent: string | null, decisions: readonly DecisionInForce[], cited: readonly CitedComment[], linear: string | null, signal: AbortSignal): Promise<CallVerdict> => {
			const { sessions } = tend;
			await reconcile(tend, onBoard);
			if (signal.aborted) return stopped;
			const restart = waitingToRestart(call.sessionId);
			if (restart !== null) throw new Error(restart.failure.error.message);
			const down = outage.standing();
			if (down !== null && !outage.probe(call.sessionId)) {
				outage.turnedAway(call.sessionId);
				throw new Error(down);
			}
			const checkId = options.newCheckId();
			const words = checkPrompt(options.stationId, checkId, call, delta, parent, decisions, cited, linear);
			const answer = new Promise<CallVerdict>((resolve, reject) => {
				const timer = options.clock.setTimeout(() => {
					pending.delete(checkId);
					notJudged({ resolve, reject }, new Error(`The Safety reviewer did not answer within ${String(options.deadlineMs / 1000)} seconds.`));
				}, options.deadlineMs);
				pending.set(checkId, { resolve, reject, cancel: () => options.clock.clearTimeout(timer), caller: call.sessionId, reviewer: null, words, offered: decisions.map((decision) => decision.id) });
			});
			const stop = () => {
				const waiting = pending.get(checkId);
				if (waiting === undefined) return;
				pending.delete(checkId);
				waiting.cancel();
				waiting.resolve(stopped);
			};
			signal.addEventListener("abort", stop, { once: true });
			const unhooked = answer.finally(() => signal.removeEventListener("abort", stop));
			if (down !== null) {
				const probed = () => { outage.probeEnded(call.sessionId); };
				answer.then(probed, probed);
			}
			conversationFor(sessions, aheadOf(tend), onBoard, call.sessionId, words).then(
				(reviewer) => {
					const waiting = pending.get(checkId);
					if (waiting !== undefined) waiting.reviewer = reviewer;
				},
				(error: unknown) => {
					const waiting = pending.get(checkId);
					if (waiting === undefined) return;
					const why = messageOf(error);
					waiting.cancel();
					const grace = options.clock.setTimeout(() => {
						pending.delete(checkId);
						outage.failed(call.sessionId, why);
						void outage.flush(tend);
						waiting.reject(new Error(`The Safety reviewer could not be asked: ${why}`));
					}, options.promptGraceMs);
					waiting.cancel = () => options.clock.clearTimeout(grace);
				},
			);
			return unhooked;
		},
		reviewing: (sessionId: string, onBoard: readonly Standing[]): string | null => reviewsFor(sessionId, onBoard)?.caller ?? null,
		owned,
		ask: async (tend: ReviewerTend, onBoard: readonly Standing[], caller: string, words: string): Promise<string> => {
			await reconcile(tend, onBoard);
			return conversationFor(tend.sessions, aheadOf(tend), onBoard, caller, words);
		},
		verdict: (sessionId: string, input: VerdictInput, onBoard: readonly Standing[]): void => {
			const { reviewing, waiting } = owned(sessionId, input.check, onBoard, "Only the Safety reviewer answers checks.");
			pending.delete(input.check);
			heard.add(sessionId);
			heardVerdict();
			replaced.delete(sessionId);
			outage.reviewed(reviewing.caller);
			if (reviewing.caller !== null) {
				restarts.delete(reviewing.caller);
				alarmed.delete(reviewing.caller);
			}
			const rung = rungOf(sessionId);
			const wasDown = down.has(PRIMARY);
			down.delete(rung);
			if (wasDown && rung === PRIMARY) options.report("Safety's reviewers run on their own model again.");
			const reason = labelled(sessionId, input.reason);
			waiting.cancel();
			waiting.resolve(input.allow ? { allow: true, reason } : { allow: false, reason });
		},
	};
};

export type Reviewer = ReturnType<typeof createReviewer>;
