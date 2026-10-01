/**
 * The named states of a connection to a peer — a remote machine's daemon
 * behind its SSH tunnel, the home's link to the relay, a phone's sealed
 * line — as one discriminated union the desk, the phone status and the
 * mobile shell all read. `native/tend-shell/src/connection/state.rs` is
 * the Rust mirror; both are pinned to `connection-state-cases.json`, so the
 * JSON shape and every sentence agree by test rather than by care.
 *
 * With it, the heartbeat numbers every liveness check shares: a probe every
 * `HEARTBEAT_INTERVAL_MS`, dead only after `HEARTBEAT_MISSES_BEFORE_DEAD`
 * misses — several, never one, so a Wi-Fi hiccup is `heartbeat-missed`
 * rather than a torn-down line. Imports only the decoder primitives.
 */

import { decoderWith, type Refuse } from "./decode"
import { isRecord } from "./wire-vocabulary"

/** Why the last attempt on a peer failed, when the state names one. */
export type ConnectionFailureReason =
  /** The socket dropped, reset or would not open. */
  | "transport"
  /** A stream object was refused because encode or decode capacity is busy. */
  | "backpressure"
  /** The peer stayed silent past a deadline. */
  | "deadline"
  /** The peer answered, and refused: a malformed hello, a protocol refusal. */
  | "refused"
  /** The peer is another Tend build. */
  | "skew"
  /** SSH could not refresh credentials without an interactive sign-in. */
  | "auth-required"
  /** SSH's proxy (gcloud IAP) did not reach the server's banner within the connect budget. */
  | "slow-proxy"
  /** This side failed before reaching the peer — an artifact, a plan, a validation. */
  | "local"
  /** The host answered but its Tend daemon did not come up. */
  | "daemon-not-running"
export const CONNECTION_FAILURE_REASONS: readonly ConnectionFailureReason[] =
  ["transport", "backpressure", "deadline", "refused", "skew", "auth-required", "slow-proxy", "local", "daemon-not-running"]

export type ConnectionState =
  | { readonly kind: "connected" }
  /** Heartbeats went unanswered, fewer than the line tolerates. */
  | { readonly kind: "heartbeat-missed"; readonly missed: number; readonly of: number }
  /** Between attempts, or an attempt in flight; `attempt` counts from 1. */
  | { readonly kind: "reconnecting"; readonly attempt: number; readonly reason?: ConnectionFailureReason }
  /** The named attempt failed and the schedule holds its next rung. */
  | { readonly kind: "reconnect-failed"; readonly attempt: number; readonly reason: ConnectionFailureReason }
  /** Past the grace window (or a terminal refusal): still unreachable after
   *  `attempts`; the desk says so plainly, and the redial keeps its cap. */
  | { readonly kind: "exhausted"; readonly attempts: number }
  /** The peer's host answers, but no Tend daemon is running there. */
  | { readonly kind: "daemon-not-running" }

export type ConnectionStateKind = ConnectionState["kind"]
export const CONNECTION_STATE_KINDS: readonly ConnectionStateKind[] =
  ["connected", "heartbeat-missed", "reconnecting", "reconnect-failed", "exhausted", "daemon-not-running"]

/** A probe every five seconds; dead only at the fourth unanswered one. */
export const HEARTBEAT_INTERVAL_MS = 5_000
export const HEARTBEAT_MISSES_BEFORE_DEAD = 4
/** The bounds a configured policy must sit inside: a probe at least every
 *  second and at most every minute, dead at two to twenty misses — never
 *  one, which is the false positive every comparable product regretted. */
export const HEARTBEAT_INTERVAL_BOUNDS_MS = Object.freeze({ min: 1_000, max: 60_000 })
export const HEARTBEAT_MISSES_BOUNDS = Object.freeze({ min: 2, max: 20 })

export type HeartbeatPolicy = {
  readonly intervalMs: number
  readonly missesBeforeDead: number
}
export const DEFAULT_HEARTBEAT_POLICY: HeartbeatPolicy = Object.freeze({
  intervalMs: HEARTBEAT_INTERVAL_MS,
  missesBeforeDead: HEARTBEAT_MISSES_BEFORE_DEAD,
})

/** Silence the policy tolerates before a line is declared dead. */
export const heartbeatDeadAfterMs = (policy: HeartbeatPolicy): number =>
  policy.intervalMs * policy.missesBeforeDead

/** A policy from configured values, each optional: an absent value takes
 *  the default; one outside its bounds is refused through `refuse`. */
export const decodeHeartbeatPolicy = (
  value: { readonly intervalMs?: unknown; readonly missesBeforeDead?: unknown },
  refuse: Refuse,
): HeartbeatPolicy => {
  const within = (candidate: unknown, bounds: { min: number; max: number }, what: string, fallback: number): number => {
    if (candidate === undefined) return fallback
    if (!Number.isSafeInteger(candidate) || (candidate as number) < bounds.min || (candidate as number) > bounds.max) {
      refuse(`${what} must be an integer between ${bounds.min} and ${bounds.max}`)
    }
    return candidate as number
  }
  return {
    intervalMs: within(value.intervalMs, HEARTBEAT_INTERVAL_BOUNDS_MS, "the heartbeat interval", HEARTBEAT_INTERVAL_MS),
    missesBeforeDead: within(value.missesBeforeDead, HEARTBEAT_MISSES_BOUNDS, "the heartbeat misses before dead", HEARTBEAT_MISSES_BEFORE_DEAD),
  }
}

/** The grace window: reconnecting up to here is ordinary and narrated as
 *  such; past it the state is `exhausted` and the desk says how long. The
 *  redial itself never stops — VS Code's server grace is three hours, and a
 *  laptop lid closed overnight must find its machines in the morning. */
export const RECONNECT_GRACE_MS = 5 * 60_000

/** Why a redial schedule is told to start over from its first rung. */
export type RearmReason = "wake" | "network-path" | "manual"
export const REARM_REASONS: readonly RearmReason[] = ["wake", "network-path", "manual"]

export const isConnectionState = (value: unknown): value is ConnectionState => {
  try { decodeConnectionState(value, () => { throw new Error() }); return true }
  catch { return false }
}

const positive = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 1

/** The typed state from its wire record; refuses through `refuse`. */
export const decodeConnectionState = (value: unknown, refuse: Refuse): ConnectionState => {
  if (!isRecord(value)) refuse("the connection state must be an object")
  const decode = decoderWith(refuse)
  const kind = decode.expectOneOf(value.kind, CONNECTION_STATE_KINDS, "connection.kind")
  const keys = (known: readonly string[]) => decode.expectKeys(value, ["kind"], known, "connection")
  switch (kind) {
    case "connected":
    case "daemon-not-running":
      keys([])
      return { kind }
    case "heartbeat-missed": {
      keys(["missed", "of"])
      if (!positive(value.missed) || !positive(value.of) || value.missed >= value.of) {
        refuse("connection.missed must be a positive integer below connection.of")
      }
      return { kind, missed: value.missed, of: value.of }
    }
    case "reconnecting": {
      keys(["attempt", "reason"])
      if (!positive(value.attempt)) refuse("connection.attempt must be a positive integer")
      return {
        kind,
        attempt: value.attempt,
        ...(value.reason === undefined ? {} : { reason: decode.expectOneOf(value.reason, CONNECTION_FAILURE_REASONS, "connection.reason") }),
      }
    }
    case "reconnect-failed": {
      keys(["attempt", "reason"])
      if (!positive(value.attempt)) refuse("connection.attempt must be a positive integer")
      return { kind, attempt: value.attempt, reason: decode.expectOneOf(value.reason, CONNECTION_FAILURE_REASONS, "connection.reason") }
    }
    case "exhausted": {
      keys(["attempts"])
      if (!positive(value.attempts)) refuse("connection.attempts must be a positive integer")
      return { kind, attempts: value.attempts }
    }
  }
}

const reasonClause = (reason: ConnectionFailureReason): string => {
  switch (reason) {
    case "transport": return "the connection dropped"
    case "backpressure": return "the stream is busy; retrying"
    case "deadline": return "the connection went silent past its deadline"
    case "refused": return "the daemon refused the connection"
    case "skew": return "the daemon is another Tend build"
    case "auth-required": return "SSH credentials need interactive reauthentication"
    case "slow-proxy": return "the IAP proxy took too long to connect"
    case "local": return "this side failed before reaching it"
    case "daemon-not-running": return "no Tend daemon is running there"
  }
}

/** The sentence a frame or a status shows for `state`, about `subject`
 *  (`The machine "brian@dev"`, `Tend at home`). A first reconnect keeps the
 *  bare unreachable sentence the desk has always shown; later attempts,
 *  failures and exhaustion say how far along they are. Pinned across
 *  languages by `connection-state-cases.json`. */
export const describeConnectionState = (state: ConnectionState, subject: string): string => {
  switch (state.kind) {
    case "connected":
      return `${subject} is connected.`
    case "heartbeat-missed":
      return `${subject} missed ${state.missed} of ${state.of} heartbeats.`
    case "reconnecting": {
      const progress = state.attempt > 1 ? ` Reconnecting, attempt ${state.attempt}` : ""
      const why = state.reason === undefined ? "" : progress === "" ? ` Reconnecting (${reasonClause(state.reason)})` : ` (${reasonClause(state.reason)})`
      const tail = progress === "" && why === "" ? "" : `${progress}${why}.`
      return `${subject} is unreachable.${tail}`
    }
    case "reconnect-failed":
      return `${subject} is unreachable. Reconnect attempt ${state.attempt} failed: ${reasonClause(state.reason)}.`
    case "exhausted":
      return `${subject} is still unreachable after ${state.attempts} reconnect attempts; Tend keeps trying.`
    case "daemon-not-running":
      return `${subject} answers, but no Tend daemon is running there.`
  }
}

/** Whether `state` means the peer is not to be relied on right now. */
export const isDisconnectedState = (state: ConnectionState): boolean =>
  state.kind !== "connected" && state.kind !== "heartbeat-missed"
