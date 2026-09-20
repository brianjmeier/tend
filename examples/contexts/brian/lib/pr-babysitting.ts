// pr-babysitting.ts — a Worker that opened a PR hands its session to the PRs
// context: one `babysit` request in PRs' inbox (lib/requests). The source
// context compacts and moves the session; only the destination binds the
// watch and settles the request. Nothing is written after a move: the
// destination may own the session even when the move's reply was lost. A
// compaction pi refuses is reported, not a reason to keep the session.

import { messageOf } from "./errors";
import type { Inbox, Request } from "./requests";

export type Babysitter = { sessionId: string; slot: string; checkout: string; checkoutOwner?: "workers" };
export type Handoff = Babysitter & { pr: number; source: string };
type Session = { id: string; alive: boolean; conversation?: { status: string } };
type Sessions = readonly Session[];

const BABYSIT = "babysit";
const idOf = (pr: number) => `babysit-${pr}`;
const isPr = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 1;
const isWord = (value: unknown): value is string => typeof value === "string" && value !== "";

const decodeHandoff = (raw: unknown): Handoff => {
	if (typeof raw !== "object" || raw === null) throw new Error("Invalid PR babysitting handoff.");
	const item = raw as Record<string, unknown>;
	if (!isPr(item.pr) || !["sessionId", "slot", "checkout", "source"].every((key) => isWord(item[key])) ||
		!(item.checkoutOwner === undefined || item.checkoutOwner === "workers")) throw new Error("Invalid PR babysitting handoff.");
	return item as Handoff;
};
const withHandoff = (request: Request): Request<Handoff> => ({ ...request, input: decodeHandoff(request.input) });

const ACCEPTED = "Handoff saved. End your turn so Tend can compact this session and start watching; do not launch another worker or polling loop.";
const WATCHING = "This session is already babysitting the PR.";
const answerOf = (request: Request<Handoff>) => {
	const watching = request.outcome.state !== "pending";
	return { pr: request.input.pr, sessionId: request.input.sessionId, status: watching ? "watching" : "accepted", message: watching ? WATCHING : ACCEPTED };
};

/** Where the session stands this tick: on the roster or not, and whether this context is the one it left or the one it goes to. */
type Facts = { session: Session | null; isSource: boolean; isDestination: boolean };
const isIdle = (session: Session) => session.conversation?.status === "idle";

export type Advance = {
	contextId: string; destination: string; sessions: Sessions;
	move(sessionId: string): Promise<void>; compact(sessionId: string): Promise<void>; revive(sessionId: string): Promise<void>;
	watch(item: Handoff): Promise<void>;
};

export const createPrBabysitting = (inbox: Inbox) => {
	let tail: Promise<unknown> = Promise.resolve();
	const serial = <T>(run: () => Promise<T>): Promise<T> => {
		const next = tail.then(run, run); tail = next.catch(() => {}); return next;
	};
	const standing = (): Request<Handoff>[] => inbox.opened(BABYSIT).map(withHandoff);
	const heldFor = (pr: number): Request<Handoff> | null => {
		const request = inbox.status(idOf(pr));
		return request === null ? null : withHandoff(request);
	};
	const babysitsAnotherPr = (pr: number, sessionId: string) => standing().some((held) => held.input.sessionId === sessionId && held.input.pr !== pr);
	/** The request standing on this PR, once it is this session's to stand on. */
	const heldBy = (pr: number, sessionId: string): Request<Handoff> | null => {
		const held = heldFor(pr);
		if (held !== null && held.input.sessionId !== sessionId) throw new Error("This PR already has another babysitting session.");
		if (babysitsAnotherPr(pr, sessionId)) throw new Error("This session already babysits another PR.");
		return held;
	};
	type Act = (item: Request<Handoff>, input: Advance, report: (error: string) => void) => Promise<void>;
	const leaveBe: Act = async () => {};
	const revive: Act = (item, input) => input.revive(item.input.sessionId);
	const move: Act = (item, input) => input.move(item.input.sessionId);
	const adopt: Act = async (item, input) => { await input.watch(item.input); inbox.settle(item.id, { result: { sessionId: item.input.sessionId } }); };
	const compactThen = (next: Act): Act => async (item, input, report) => {
		try { await input.compact(item.input.sessionId); } catch (error) { report(`The session goes on uncompacted: ${messageOf(error)}`); }
		await next(item, input, report);
	};
	/** What this tick does with a handoff, read top-down; the last entry always holds. */
	const STEPS: readonly { holds: (facts: Facts) => boolean; act: Act }[] = [
		{ holds: ({ session, isSource, isDestination }) => session === null || !(isSource || isDestination), act: leaveBe },
		{ holds: ({ session }) => session !== null && !session.alive, act: revive },
		{ holds: ({ session }) => session !== null && !isIdle(session), act: leaveBe },
		{ holds: ({ isDestination }) => !isDestination, act: compactThen(move) },
		{ holds: ({ isSource }) => isSource, act: compactThen(adopt) },
		{ holds: () => true, act: adopt },
	];
	const actOn = (facts: Facts): Act => (STEPS.find((entry) => entry.holds(facts)) ?? STEPS[STEPS.length - 1]!).act;
	return {
		request: async (input: { pr: number; sessionId: string; source: string; prepare(): Promise<Babysitter> }) => {
			if (!isPr(input.pr)) throw new Error("Supply a positive PR number.");
			const held = heldBy(input.pr, input.sessionId);
			if (held !== null) return answerOf(held);
			const worker = await input.prepare();
			if (worker.sessionId !== input.sessionId) throw new Error("The babysitter must be the calling session.");
			heldBy(input.pr, input.sessionId);
			return answerOf(inbox.open(BABYSIT, { ...worker, pr: input.pr, source: input.source }, { id: idOf(input.pr), from: input.source }));
		},
		advance: (input: Advance) => serial(async () => {
			const errors: { pr: number; error: string }[] = [];
			for (const item of inbox.pending(BABYSIT).map(withHandoff)) {
				const session = input.sessions.find((candidate) => candidate.id === item.input.sessionId) ?? null;
				const facts: Facts = { session, isSource: input.contextId === item.input.source, isDestination: input.contextId === input.destination };
				const report = (error: string) => { errors.push({ pr: item.input.pr, error }); };
				try { await actOn(facts)(item, input, report); } catch (error) { report(messageOf(error)); }
			}
			return errors;
		}),
	};
};
