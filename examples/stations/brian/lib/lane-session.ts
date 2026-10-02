// lane-session.ts — a lane's session spellings: the store's one activation, the session find-or-create provided, the words that continue it, and a caller's own words relayed in its voice. Imports lanes/lane, lanes/memory, find-or-create-session, session-continuation.

import type { ProvidedSession } from "./find-or-create-session";
import type { Said } from "./lanes/lane";
import type { Session } from "./lanes/memory";
import { promptSessionContinuation, sendSessionContinuation } from "./session-continuation";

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
	return { session: { id: provided.id, running: true, checkout: "", startedAt: at, lastActiveAt: at }, isNew: true };
};

type ContinuationSessions = Parameters<typeof sendSessionContinuation>[0] & Parameters<typeof promptSessionContinuation>[0];

/** A running session hears the words as a follow-up prompt; a resting one as
 *  mail carrying `tags`. */
export const continueSession = (sessions: ContinuationSessions, session: Pick<Session, "id" | "running">, body: string, tags: string[]): Promise<void> =>
	session.running
		? promptSessionContinuation(sessions, { id: session.id, message: body, revive: false, mode: "followUp", recall: null })
		: sendSessionContinuation(sessions, { id: session.id, body, tags });

/** Words a caller said on its press, in its own voice: the person's are his
 *  own prompt — a resting session revived to hear them, kept in his sent
 *  history — and an agent's are mail, stamped with the agent. */
export const relaySaid = (sessions: ContinuationSessions, session: { id: string; isAlive: boolean }, said: Said): Promise<void> =>
	said.by === "user"
		? promptSessionContinuation(sessions, { id: session.id, message: said.text, revive: !session.isAlive, mode: "followUp", recall: said.text })
		: sendSessionContinuation(sessions, { id: session.id, body: said.text, tags: [] });
