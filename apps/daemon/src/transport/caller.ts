/**
 * Who is calling — the one vocabulary every verb reads.
 *
 * Four hands reach the daemon: the user at the private socket (no header
 * is the user, §5), a paired phone through the gateway's door (it acts
 * with the user's authority and is named by its pairing), an agent through
 * its session credential (narrowed to one session), and context code from
 * the hosting side. The door decides which, once; everything after —
 * mail, boards, presence, routing — reads the same `Caller` and ignores
 * what it does not care about. A verb that treats a phone as the user
 * asks `isPerson`; one that needs the phone's face reads `kind === "device"`.
 */

import type { ProcedureExecutionContext } from "./daemon-server"

/** A paired phone as the gateway's door resolved it. */
export type PairedPhone = { readonly deviceId: string; readonly name: string }

export type Caller =
  | { readonly kind: "user" }
  | ({ readonly kind: "device" } & PairedPhone)
  | { readonly kind: "agent"; readonly sessionId: string }
  | { readonly kind: "context"; readonly contextId: string }

const USER: Caller = { kind: "user" }

/** The caller an execution carries; a call with none is the user. */
export const callerOf = (execution: ProcedureExecutionContext | undefined): Caller =>
  execution?.caller ?? USER

/** The user and a paired phone are the same person at the wire. */
export const isPerson = (caller: Caller): boolean =>
  caller.kind === "user" || caller.kind === "device"
