import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";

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

const onBoard = ({ offBoard: _, ...session }: Session): Session => session;

export const sessionOfProvided = (provided: ProvidedSession, remembered: Session | null, at: number): { session: Session; isNew: boolean } => {
	if (provided.how === "found") return { session: onBoard(remembered!), isNew: false };
	if (provided.how === "restored") return { session: { ...onBoard(remembered!), running: false }, isNew: false };
	return { session: { id: provided.id, running: true, heldBy: null, checkout: "", startedAt: at, lastActiveAt: at }, isNew: true };
};

type ContinuationSessions = Parameters<typeof sendSessionContinuation>[0] & Parameters<typeof promptSessionContinuation>[0];

type RelayingSessions = ContinuationSessions & {
	relay(input: { id: string; body: string; delivery: "queue"; when: "now"; requestId: string; said: { kind: "agent"; session: string } }): Promise<unknown>;
};

/** `requestId` names one logical send: a retry of it with the same words is
 *  heard once, as mail or as a prompt; other words under it are a send of
 *  their own, never a refused retry. */
export const continueSession = (sessions: ContinuationSessions, session: Pick<Session, "id" | "running">, body: string, tags: string[], requestId: string): Promise<void> => {
	const sendId = `${requestId}-${createHash("sha256").update(body).digest("hex").slice(0, 16)}`;
	return session.running
		? promptSessionContinuation(sessions, { id: session.id, message: body, revive: false, delivery: "queue", recall: null, requestId: sendId })
		: sendSessionContinuation(sessions, { id: session.id, body, tags, requestId: sendId });
};

export const relaySaid = async (sessions: RelayingSessions, session: { id: string; isAlive: boolean }, said: Said, requestId: string): Promise<void> => {
	if (said.by === "user") return promptSessionContinuation(sessions, { id: session.id, message: said.text, revive: !session.isAlive, delivery: "queue", recall: said.text, requestId });
	if (said.by === "station") return sendSessionContinuation(sessions, { id: session.id, body: said.text, tags: [], requestId });
	await sessions.relay({ id: session.id, body: said.text, delivery: "queue", when: "now", requestId, said: { kind: "agent", session: said.callsign } });
};
