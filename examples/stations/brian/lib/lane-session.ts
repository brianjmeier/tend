import { AsyncLocalStorage } from "node:async_hooks";

import type { ProvidedSession } from "./find-or-create-session";
import type { Said } from "./lanes/lane";
import type { Session } from "./lanes/memory";
import { promptSessionContinuation, sendSessionContinuation } from "./session-continuation";

/** The activation of the pass or action running now: `within` binds one for
 *  the work and everything it awaits or starts, so two runs at once each read
 *  their own — a pass its own signal, an action its own. */
export const activationScopeOf = <A>(store: string): { within: <R>(activation: A, work: () => R) => R; current: () => A } => {
	const running = new AsyncLocalStorage<A>();
	return {
		within: (activation, work) => running.run(activation, work),
		current: () => {
			const activation = running.getStore();
			if (activation === undefined) throw new Error(`The ${store} store was used outside a pass or an action.`);
			return activation;
		},
	};
};

export const activationOf = <A>(store: string): { current: () => A; set: (activation: A) => void } => {
	let latest: A | null = null;
	return {
		current: () => {
			if (latest === null) throw new Error(`The ${store} store has no activation yet.`);
			return latest;
		},
		set: (activation) => { latest = activation; },
	};
};

const onBoard = ({ offBoard: _, ...session }: Session): Session => session;

export const sessionOfProvided = (provided: ProvidedSession, remembered: Session | null, at: number): { session: Session; isNew: boolean } => {
	if (provided.how === "found") return { session: onBoard(remembered!), isNew: false };
	if (provided.how === "restored") return { session: { ...onBoard(remembered!), running: false }, isNew: false };
	return { session: { id: provided.id, running: true, heldBy: null, checkout: "", startedAt: at, lastActiveAt: at }, isNew: true };
};

type ContinuationSessions = Parameters<typeof sendSessionContinuation>[0] & Parameters<typeof promptSessionContinuation>[0];

export const continueSession = (sessions: ContinuationSessions, session: Pick<Session, "id" | "running">, body: string, tags: string[]): Promise<void> =>
	session.running
		? promptSessionContinuation(sessions, { id: session.id, message: body, revive: false, delivery: "queue", recall: null })
		: sendSessionContinuation(sessions, { id: session.id, body, tags });

export const relaySaid = (sessions: ContinuationSessions, session: { id: string; isAlive: boolean }, said: Said): Promise<void> =>
	said.by === "user"
		? promptSessionContinuation(sessions, { id: session.id, message: said.text, revive: !session.isAlive, delivery: "queue", recall: said.text })
		: sendSessionContinuation(sessions, { id: session.id, body: said.text, tags: [] });
