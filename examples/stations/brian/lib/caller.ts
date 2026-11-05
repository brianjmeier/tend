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

export const handOf = (caller: ActionCaller, sessions: readonly { id: string }[]): Caller =>
	caller.kind === "agent" && sessions.some((session) => session.id === caller.sessionId) ? { kind: "agent", sessionId: caller.sessionId } : { kind: "user" };

export const originOf = (
	caller: Caller,
): Extract<WorkerOrigin, { kind: "user" | "session" }> =>
	caller.kind === "agent" ? { kind: "session", sessionId: caller.sessionId } : { kind: "user" };
