import type { ActionCaller } from "tend";

import type { Speaker } from "./lanes/lane";
import type { WorkerOrigin } from "./worker-roster";

export type Caller = { kind: "user" } | { kind: "agent"; sessionId: string };

export const callerOf = (caller: ActionCaller): Caller =>
	caller.kind === "agent" ? { kind: "agent", sessionId: caller.sessionId } : { kind: "user" };

export const speakerOf = (caller: ActionCaller): Speaker =>
	caller.kind === "agent" ? { by: "agent", callsign: caller.callsign, sessionId: caller.sessionId, brian: null } : { by: "user" };

export const agentSessionOf =(caller: ActionCaller, refusal: string): string => {
	if (caller.kind !== "agent") throw new Error(refusal);
	return caller.sessionId;
};

type Ref = { readonly kind: string; readonly id: string };
type Worn = { readonly id: string; readonly refs?: readonly Ref[] };

export const callerRefsOf = (caller: ActionCaller): readonly Ref[] => (caller as { readonly refs?: readonly Ref[] }).refs ?? [];

export const callerWears = (caller: ActionCaller, sessions: readonly Worn[], wears: (session: Worn) => boolean): boolean => {
	if (caller.kind !== "agent") return false;
	return wears({ id: caller.sessionId, refs: callerRefsOf(caller) }) || sessions.some((session) => session.id === caller.sessionId && wears(session));
};

export const handOf = (caller: ActionCaller, sessions: readonly { id: string }[]): Caller =>
	caller.kind === "agent" && sessions.some((session) => session.id === caller.sessionId) ? { kind: "agent", sessionId: caller.sessionId } : { kind: "user" };

export const originOf = (
	caller: Caller,
): Extract<WorkerOrigin, { kind: "user" | "session" }> =>
	caller.kind === "agent" ? { kind: "session", sessionId: caller.sessionId } : { kind: "user" };
