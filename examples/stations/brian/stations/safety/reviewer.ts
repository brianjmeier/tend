import type { CallVerdict, GatedCall, SessionRef, Tend, TurnEnd } from "tend";
import type { KitTimers } from "tend/kit";

import { checkPrompt, READY_FOR_CHECKS } from "./brief";

export const REVIEWER_REF: SessionRef = { kind: "safety-reviewer", id: "reviewer" };
const REVIEWS_KIND = "safety-reviews";
export const reviewsRef = (caller: string): SessionRef => ({ kind: REVIEWS_KIND, id: caller });

export type ReviewerSessions = Pick<Tend["sessions"], "spawn" | "prompt" | "delete" | "revive" | "peers">;
type Standing = { id: string; alive: boolean; refs?: readonly SessionRef[]; conversation?: { status: string; turnEnd?: TurnEnd } };
export type HeldCheck = {
	resolve: (verdict: CallVerdict) => void;
	reject: (error: Error) => void;
	cancel: () => void;
	caller: string | null;
	reviewer: string | null;
	words: string;
};
export type HeldChecks = Map<string, HeldCheck>;

export type VerdictInput = { check: string; allow: boolean; reason: string };

export type ReviewerOptions = {
	stationId: string;
	preamble: () => string;
	clock: KitTimers;
	newCheckId: () => string;
	held: HeldChecks;
	maxReviews: number;
	deadlineMs: number;
	promptGraceMs: number;
	restartWaitMs: number;
	restartWaitMostMs: number;
	onFresh: (caller: string) => void;
	report: (line: string) => void;
};

type Assigned = { id: string; reviews: number; briefed: boolean };
type Restart = { failures: number; at: number; why: string };

const isReviewerRef = (ref: SessionRef): boolean => ref.kind === REVIEWER_REF.kind && ref.id === REVIEWER_REF.id;
const callerOf = (session: Standing): string | null => (session.refs ?? []).find((ref) => ref.kind === REVIEWS_KIND)?.id ?? null;
const isReviewerOnBoard = (session: Standing): boolean => (session.refs ?? []).some(isReviewerRef);
const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));
const cannotRun = (why: string): Error => new Error(`The Safety reviewer could not run: ${why}`);

const failureOf = (session: Standing): string | null => {
	const glance = session.conversation;
	if (glance === undefined) return null;
	if (session.alive && glance.status === "failed") return "its last turn ended in an error.";
	const end = glance.turnEnd;
	if (end?.kind === "exited" && end.code !== null && end.code !== 0) return `its program exited with code ${String(end.code)}.`;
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

	const retire = async (sessions: ReviewerSessions, caller: string, id: string, why: string): Promise<void> => {
		retired.add(id);
		const current = assigned.get(caller)?.id ?? id;
		if (current === id) assigned.delete(caller);
		for (const [checkId, check] of [...pending]) {
			const owns = check.reviewer === id || ((check.reviewer ?? null) === null && (check.caller ?? null) === caller && current === id);
			if (!owns) continue;
			pending.delete(checkId);
			check.cancel();
			check.reject(cannotRun(why));
		}
		if (heard.has(id)) restarts.delete(caller);
		else {
			const failures = (restarts.get(caller)?.failures ?? 0) + 1;
			restarts.set(caller, { failures, at: options.clock.now() + Math.min(options.restartWaitMs * 2 ** (failures - 1), options.restartWaitMostMs), why });
		}
		options.report(`The Safety reviewer ${id} for ${caller} could not run: ${why}`);
		await deleteReporting(sessions, id);
	};

	const deleteReporting = async (sessions: ReviewerSessions, id: string): Promise<boolean> => {
		try {
			await sessions.delete(id);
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

	const reconcile = async (sessions: ReviewerSessions, onBoard: readonly Standing[]): Promise<void> => {
		if (swept === null) swept = sweepArchived(sessions).then((done) => { if (!done) swept = null; return done; });
		await swept;
		for (const session of onBoard) {
			if (!isReviewerOnBoard(session) || retired.has(session.id)) continue;
			if (session.alive) revived.delete(session.id);
			const why = failureOf(session);
			const caller = reviewsFor(session.id, onBoard)?.caller ?? null;
			if (caller === null) continue;
			if (why !== null) await retire(sessions, caller, session.id, why);
			else if (!session.alive && !revived.has(session.id) && !waking.has(caller) && heldWordsOf(session.id).length > 0) {
				const standing = standingFor(caller, onBoard);
				if (standing?.id !== session.id) continue;
				await wake(sessions, caller, standing, []).catch((error: unknown) => {
					options.report(`The Safety reviewer ${session.id} for ${caller} could not be woken: ${messageOf(error)}`);
				});
			}
		}
	};

	const heldWordsOf = (id: string): string[] => [...pending.values()].filter((check) => check.reviewer === id && check.words).map((check) => check.words);

	const wake = (sessions: ReviewerSessions, caller: string, standing: Assigned, words: readonly string[]): Promise<string> => {
		const message = [...heldWordsOf(standing.id), ...words].join("\n\n");
		const woken = (async () => {
			try {
				await sessions.revive(standing.id, { then: "words" });
			} catch (error) {
				options.report(`The Safety reviewer ${standing.id} for ${caller} could not be revived, so a fresh one starts: ${messageOf(error)}`);
				const fresh = await start(sessions, caller, `${options.preamble()}\n\n${message}`, 1, standing.id);
				for (const check of pending.values()) if (check.reviewer === standing.id) check.reviewer = fresh.id;
				return fresh.id;
			}
			revived.add(standing.id);
			await sessions.prompt({ id: standing.id, message: standing.briefed ? message : `${options.preamble()}\n\n${message}`, delivery: "steer", recall: null });
			return standing.id;
		})();
		waking.set(caller, woken);
		const clear = () => { if (waking.get(caller) === woken) waking.delete(caller); };
		woken.then(clear, clear);
		return woken;
	};

	const start = (sessions: ReviewerSessions, caller: string, prompt: string, reviews: number, retired: string | null): Promise<Assigned> => {
		const spawning = (async () => {
			const { id } = await sessions.spawn({ displayName: "Safety reviewer", unlisted: true, refs: [REVIEWER_REF, reviewsRef(caller)], conversation: { keepAlive: false, prompt } });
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

	const conversationFor = async (sessions: ReviewerSessions, onBoard: readonly Standing[], caller: string, words: string): Promise<string> => {
		for (let waiting = starting.get(caller) ?? waking.get(caller); waiting !== undefined; waiting = starting.get(caller) ?? waking.get(caller)) await waiting.catch(() => undefined);
		const standing = standingFor(caller, onBoard);
		const isAnswering = heldFor(caller) > 1;
		if (standing !== null && (standing.reviews < options.maxReviews || isAnswering)) {
			assigned.set(caller, { id: standing.id, reviews: standing.reviews + 1, briefed: true });
			if (standing.resting) return wake(sessions, caller, standing, [words]);
			await sessions.prompt({ id: standing.id, message: standing.briefed ? words : `${options.preamble()}\n\n${words}`, delivery: "steer", recall: null });
			return standing.id;
		}
		return (await start(sessions, caller, `${options.preamble()}\n\n${words}`, 1, standing?.id ?? null)).id;
	};

	const deleteIdle = async (sessions: ReviewerSessions, onBoard: readonly Standing[], listed: ReadonlySet<string>): Promise<void> => {
		const owners = new Map<string, string | null>([...assigned].map(([caller, reviewer]) => [reviewer.id, caller]));
		for (const session of onBoard) if (isReviewerOnBoard(session) && !retired.has(session.id) && !owners.has(session.id)) owners.set(session.id, callerOf(session));
		for (const [id, caller] of owners) {
			if ((caller !== null && listed.has(caller)) || (caller !== null && starting.has(caller)) || heldFor(caller) > 0) continue;
			if (await deleteReporting(sessions, id) && caller !== null && assigned.get(caller)?.id === id) assigned.delete(caller);
		}
	};

	return {
		isReviewer: (sessionId: string): boolean => [...assigned.values()].some((reviewer) => reviewer.id === sessionId),
		reconcile,
		gated: async (sessions: ReviewerSessions, onBoard: readonly Standing[], callers: readonly string[]): Promise<void> => {
			await reconcile(sessions, onBoard);
			const missing = callers.filter((caller) => !starting.has(caller) && waitingToRestart(caller) === null && standingFor(caller, onBoard) === null);
			const started = await Promise.allSettled(missing.map((caller) => start(sessions, caller, `${options.preamble()}\n\n${READY_FOR_CHECKS}`, 0, null)));
			started.forEach((outcome, index) => {
				if (outcome.status === "rejected") options.report(`The Safety reviewer for ${missing[index]!} could not be started: ${messageOf(outcome.reason)}`);
			});
			await deleteIdle(sessions, onBoard, new Set(callers));
		},
		review: async (sessions: ReviewerSessions, onBoard: readonly Standing[], call: GatedCall, delta: string): Promise<CallVerdict> => {
			await reconcile(sessions, onBoard);
			const restart = waitingToRestart(call.sessionId);
			if (restart !== null) throw cannotRun(restart.why);
			const checkId = options.newCheckId();
			const words = checkPrompt(options.stationId, checkId, call, delta);
			const answer = new Promise<CallVerdict>((resolve, reject) => {
				const timer = options.clock.setTimeout(() => {
					pending.delete(checkId);
					reject(new Error(`The Safety reviewer did not answer within ${String(options.deadlineMs / 1000)} seconds.`));
				}, options.deadlineMs);
				pending.set(checkId, { resolve, reject, cancel: () => options.clock.clearTimeout(timer), caller: call.sessionId, reviewer: null, words });
			});
			conversationFor(sessions, onBoard, call.sessionId, words).then(
				(reviewer) => {
					const waiting = pending.get(checkId);
					if (waiting !== undefined) waiting.reviewer = reviewer;
				},
				(error: unknown) => {
					const waiting = pending.get(checkId);
					if (waiting === undefined) return;
					const why = messageOf(error);
					options.report(`The Safety reviewer could not be asked about check ${checkId}: ${why}`);
					waiting.cancel();
					const grace = options.clock.setTimeout(() => {
						pending.delete(checkId);
						waiting.reject(new Error(`The Safety reviewer could not be asked: ${why}`));
					}, options.promptGraceMs);
					waiting.cancel = () => options.clock.clearTimeout(grace);
				},
			);
			return answer;
		},
		verdict: (sessionId: string, input: VerdictInput, onBoard: readonly Standing[]): void => {
			const reviewing = reviewsFor(sessionId, onBoard);
			if (reviewing === null) throw new Error("Only the Safety reviewer answers checks.");
			const waiting = pending.get(input.check);
			if (waiting === undefined) throw new Error(`No check ${input.check} is waiting for a verdict.`);
			const reviewer = waiting.reviewer ?? null;
			const owns = reviewer === null ? reviewing.caller === (waiting.caller ?? null) : reviewer === sessionId;
			if (!owns) throw new Error(`Check ${input.check} is not yours: another session's reviewer answers it.`);
			pending.delete(input.check);
			heard.add(sessionId);
			if (reviewing.caller !== null) restarts.delete(reviewing.caller);
			waiting.cancel();
			waiting.resolve(input.allow ? { allow: true, reason: input.reason } : { allow: false, reason: input.reason });
		},
	};
};

export type Reviewer = ReturnType<typeof createReviewer>;
