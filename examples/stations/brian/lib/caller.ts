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

/** The caller as a delegation origin: a user, or the session that delegated. */
export const originOf = (
	caller: ActionCaller,
): Extract<WorkerOrigin, { kind: "user" | "session" }> =>
	caller.kind === "agent" ? { kind: "session", sessionId: caller.sessionId } : { kind: "user" };
