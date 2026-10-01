import type { ActionCaller } from "tend";

import type { WorkerOrigin } from "./worker-roster";

/**
 * Who pressed: the wire's authenticated caller, read once.
 *
 * Every station that cares who is speaking — prs and workers —
 * translated `ActionCaller` for itself into the same two-armed shape. The
 * caller is wire truth (it comes from the credential, never from input), and
 * this is the one place it is read.
 */
export type Caller = { kind: "user" } | { kind: "agent"; sessionId: string };

/** The caller as a station speaks of it: the person, or an agent's session. */
export const callerOf = (caller: ActionCaller): Caller =>
	caller.kind === "agent" ? { kind: "agent", sessionId: caller.sessionId } : { kind: "user" };

/** The agent's session behind a call, or the refusal a person's press meets. */
export const agentSessionOf = (caller: ActionCaller, refusal: string): string => {
	if (caller.kind !== "agent") throw new Error(refusal);
	return caller.sessionId;
};

/** Whose hand pressed a `delegable` action that is not `access: "all"`: an
 *  agent that is none of this station's own sessions reached it only through
 *  the person's grant (ADR 2026-10-01, one action seam), so it acts as the
 *  person. Records still name the agent: read `callerOf` for those. */
export const handOf = (caller: ActionCaller, sessions: readonly { id: string }[]): Caller =>
	caller.kind === "agent" && sessions.some((session) => session.id === caller.sessionId) ? { kind: "agent", sessionId: caller.sessionId } : { kind: "user" };

/** The caller as a delegation origin: a user, or the session that delegated. */
export const originOf = (
	caller: ActionCaller,
): Extract<WorkerOrigin, { kind: "user" | "session" }> =>
	caller.kind === "agent" ? { kind: "session", sessionId: caller.sessionId } : { kind: "user" };
