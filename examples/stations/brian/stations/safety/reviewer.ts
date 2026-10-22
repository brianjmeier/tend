import type { CallVerdict, GatedCall, SessionRef, Tend } from "tend";
import type { KitTimers } from "tend/kit";

import { checkPrompt } from "./brief";

export const REVIEWER_REF: SessionRef = { kind: "safety-reviewer", id: "reviewer" };

export type ReviewerSessions = Pick<Tend["sessions"], "spawn" | "prompt" | "archive">;
type Standing = { id: string; alive: boolean; refs?: readonly SessionRef[] };
export type HeldCheck = { resolve: (verdict: CallVerdict) => void; reject: (error: Error) => void; cancel: () => void };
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
	onFresh: () => void;
	report: (line: string) => void;
};

const isReviewerRef = (ref: SessionRef): boolean => ref.kind === REVIEWER_REF.kind && ref.id === REVIEWER_REF.id;

export const createReviewer = (options: ReviewerOptions) => {
	let current: { id: string; reviews: number } | null = null;
	let starting: Promise<{ id: string; reviews: number }> | null = null;
	const pending = options.held;

	const standingOf = (onBoard: readonly Standing[]): { id: string; reviews: number } | null => {
		if (current !== null && onBoard.every((session) => session.id !== current!.id || session.alive)) return current;
		const found = onBoard.find((session) => session.alive && (session.refs ?? []).some(isReviewerRef));
		return found === undefined ? null : { id: found.id, reviews: 0 };
	};

	const conversationFor = async (sessions: ReviewerSessions, onBoard: readonly Standing[], words: string): Promise<void> => {
		while (starting !== null) await starting;
		const standing = standingOf(onBoard);
		const isAnswering = pending.size > 1;
		if (standing !== null && (standing.reviews < options.maxReviews || isAnswering)) {
			current = { id: standing.id, reviews: standing.reviews + 1 };
			const isFound = standing.reviews === 0;
			await sessions.prompt({ id: standing.id, message: isFound ? `${options.preamble()}\n\n${words}` : words, delivery: "steer", recall: null });
			return;
		}
		const retired = standing;
		starting = (async () => {
			if (retired !== null) await sessions.archive(retired.id);
			const { id } = await sessions.spawn({ displayName: "Safety reviewer", unlisted: true, refs: [REVIEWER_REF], conversation: { keepAlive: false, prompt: `${options.preamble()}\n\n${words}` } });
			return { id, reviews: 1 };
		})();
		try {
			current = await starting;
			options.onFresh();
		} finally {
			starting = null;
		}
	};

	return {
		isReviewer: (sessionId: string): boolean => current?.id === sessionId,
		review: async (sessions: ReviewerSessions, onBoard: readonly Standing[], call: GatedCall, delta: string): Promise<CallVerdict> => {
			const checkId = options.newCheckId();
			const answer = new Promise<CallVerdict>((resolve, reject) => {
				const timer = options.clock.setTimeout(() => {
					pending.delete(checkId);
					reject(new Error(`The Safety reviewer did not answer within ${String(options.deadlineMs / 1000)} seconds.`));
				}, options.deadlineMs);
				pending.set(checkId, { resolve, reject, cancel: () => options.clock.clearTimeout(timer) });
			});
			conversationFor(sessions, onBoard, checkPrompt(options.stationId, checkId, call, delta)).catch((error: unknown) => {
				const waiting = pending.get(checkId);
				if (waiting === undefined) return;
				const why = error instanceof Error ? error.message : String(error);
				options.report(`The Safety reviewer could not be asked about check ${checkId}: ${why}`);
				waiting.cancel();
				const grace = options.clock.setTimeout(() => {
					pending.delete(checkId);
					waiting.reject(new Error(`The Safety reviewer could not be asked: ${why}`));
				}, options.promptGraceMs);
				waiting.cancel = () => options.clock.clearTimeout(grace);
			});
			return answer;
		},
		verdict: (sessionId: string, input: VerdictInput, holdsReviewerRef: (sessionId: string) => boolean): void => {
			if (current?.id !== sessionId && !holdsReviewerRef(sessionId)) throw new Error("Only the Safety reviewer answers checks.");
			const waiting = pending.get(input.check);
			if (waiting === undefined) throw new Error(`No check ${input.check} is waiting for a verdict.`);
			pending.delete(input.check);
			waiting.cancel();
			waiting.resolve(input.allow ? { allow: true, reason: input.reason } : { allow: false, reason: input.reason });
		},
	};
};

export type Reviewer = ReturnType<typeof createReviewer>;
