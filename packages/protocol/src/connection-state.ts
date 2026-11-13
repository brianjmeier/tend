
import { parseBuildVersion } from "./build-version"
import { decoderWith, type Refuse } from "./decode"
import { isBuildIdentity, isRecord } from "./wire-vocabulary"

export type ConnectionFailureReason =
  | "transport"
  | "backpressure"
  | "deadline"
  | "refused"
  | "skew"
  | "auth-required"
  | "slow-proxy"
  | "local"
  | "daemon-not-running"
export const CONNECTION_FAILURE_REASONS: readonly ConnectionFailureReason[] =
  ["transport", "backpressure", "deadline", "refused", "skew", "auth-required", "slow-proxy", "local", "daemon-not-running"]

export type UpdateProgress = { readonly activated: number; readonly of: number }

export type ConnectionState =
  | { readonly kind: "connected" }
  | { readonly kind: "heartbeat-missed"; readonly missed: number; readonly of: number }
  | { readonly kind: "reconnecting"; readonly attempt: number; readonly reason?: ConnectionFailureReason; readonly cause?: string }
  | { readonly kind: "reconnect-failed"; readonly attempt: number; readonly reason: ConnectionFailureReason; readonly cause?: string }
  | { readonly kind: "exhausted"; readonly attempts: number; readonly reason?: ConnectionFailureReason; readonly cause?: string }
  | { readonly kind: "daemon-not-running" }
  | { readonly kind: "updating"; readonly from: string; readonly to: string; readonly loading: UpdateProgress | null }

export type ConnectionStateKind = ConnectionState["kind"]
export const CONNECTION_STATE_KINDS: readonly ConnectionStateKind[] =
  ["connected", "heartbeat-missed", "reconnecting", "reconnect-failed", "exhausted", "daemon-not-running", "updating"]

export const HEARTBEAT_INTERVAL_MS = 5_000
export const HEARTBEAT_MISSES_BEFORE_DEAD = 4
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

export const heartbeatDeadAfterMs = (policy: HeartbeatPolicy): number =>
  policy.intervalMs * policy.missesBeforeDead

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

export const RECONNECT_GRACE_MS = 5 * 60_000

export const UNREACHABLE_AFTER_MS = 2 * 60_000

export const MACHINE_UNAVAILABLE_CODE = "machine-unavailable"

const TRANSIENT_FAILURE = "TransientFailure"

export class TransientFailure extends Error {
  override readonly name = TRANSIENT_FAILURE
}

export const isTransientFailure = (error: unknown): error is TransientFailure =>
  error instanceof Error && error.name === TRANSIENT_FAILURE

export const isSustainedAway = (awayForMs: number): boolean => awayForMs >= UNREACHABLE_AFTER_MS

export const REARM_REQUESTS = ["wake", "network-path", "manual"] as const
export type RearmRequest = typeof REARM_REQUESTS[number]
export const isRearmRequest = (value: unknown): value is RearmRequest =>
  (REARM_REQUESTS as readonly unknown[]).includes(value)

export const isConnectionState = (value: unknown): value is ConnectionState => {
  try { decodeConnectionState(value, () => { throw new Error() }); return true }
  catch { return false }
}

const positive = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 1

export const CONNECTION_CAUSE_MAX = 400

const causeOf = (value: unknown, refuse: Refuse): { readonly cause?: string } => {
  if (value === undefined) return {}
  if (typeof value !== "string" || value === "" || value.length > CONNECTION_CAUSE_MAX || /[\0\r\n]/.test(value)) {
    refuse(`connection.cause must be one line of at most ${CONNECTION_CAUSE_MAX} characters`)
  }
  return { cause: value as string }
}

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
      keys(["attempt", "reason", "cause"])
      if (!positive(value.attempt)) refuse("connection.attempt must be a positive integer")
      return {
        kind,
        attempt: value.attempt,
        ...(value.reason === undefined ? {} : { reason: decode.expectOneOf(value.reason, CONNECTION_FAILURE_REASONS, "connection.reason") }),
        ...causeOf(value.cause, refuse),
      }
    }
    case "reconnect-failed": {
      keys(["attempt", "reason", "cause"])
      if (!positive(value.attempt)) refuse("connection.attempt must be a positive integer")
      return { kind, attempt: value.attempt, reason: decode.expectOneOf(value.reason, CONNECTION_FAILURE_REASONS, "connection.reason"), ...causeOf(value.cause, refuse) }
    }
    case "exhausted": {
      keys(["attempts", "reason", "cause"])
      if (!positive(value.attempts)) refuse("connection.attempts must be a positive integer")
      return { kind, attempts: value.attempts, ...(value.reason === undefined ? {} : { reason: decode.expectOneOf(value.reason, CONNECTION_FAILURE_REASONS, "connection.reason") }), ...causeOf(value.cause, refuse) }
    }
    case "updating": {
      decode.expectKeys(value, ["kind", "from", "to", "loading"], [], "connection")
      if (!isBuildIdentity(value.from) || !isBuildIdentity(value.to)) refuse("connection.from and connection.to must be build identities")
      return { kind, from: value.from, to: value.to, loading: decodeUpdateProgress(value.loading, refuse) }
    }
  }
}

const decodeUpdateProgress = (value: unknown, refuse: Refuse): UpdateProgress | null => {
  if (value === null) return null
  if (!isRecord(value)) refuse("connection.loading must be an object or null")
  decoderWith(refuse).expectKeys(value, ["activated", "of"], [], "connection.loading")
  const { activated, of } = value
  if (!Number.isSafeInteger(activated) || !positive(of) || (activated as number) < 0 || (activated as number) >= (of as number)) {
    refuse("connection.loading.activated must be a whole number below connection.loading.of")
  }
  return { activated: activated as number, of: of as number }
}

export const spokenBuild = (buildId: string): string => {
  const version = parseBuildVersion(buildId)
  if (version === undefined) return buildId
  return version.prerelease.length === 0
    ? `${version.major}.${version.minor}.${version.patch}`
    : version.prerelease.join(".")
}

export const failureReasonWords = (reason: ConnectionFailureReason): string => {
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

const clauseOf = (state: { readonly reason?: ConnectionFailureReason; readonly cause?: string }): string | undefined =>
  state.cause ?? (state.reason === undefined ? undefined : failureReasonWords(state.reason))

const lastFailure = (state: { readonly reason?: ConnectionFailureReason; readonly cause?: string }): string => {
  const clause = clauseOf(state)
  return clause === undefined ? "" : ` Last failure: ${clause}.`
}

const needsSignIn = (state: ConnectionState): boolean =>
  "reason" in state && state.reason === "auth-required"

export const describeConnectionState = (state: ConnectionState, subject: string): string => {
  if (needsSignIn(state)) return `${subject} needs you to sign in again.`
  switch (state.kind) {
    case "connected":
      return `${subject} is connected.`
    case "heartbeat-missed":
      return `${subject} missed ${state.missed} of ${state.of} heartbeats.`
    case "reconnecting": {
      const progress = state.attempt > 1 ? ` Reconnecting, attempt ${state.attempt}` : ""
      const clause = clauseOf(state)
      const why = clause === undefined ? "" : progress === "" ? ` Reconnecting (${clause})` : ` (${clause})`
      const tail = progress === "" && why === "" ? "" : `${progress}${why}.`
      return `${subject} is unreachable.${tail}`
    }
    case "reconnect-failed":
      return `${subject} is unreachable. Reconnect attempt ${state.attempt} failed: ${state.cause ?? failureReasonWords(state.reason)}.`
    case "exhausted":
      return `${subject} is still unreachable after ${state.attempts} reconnect attempts; Tend keeps trying.${lastFailure(state)}`
    case "daemon-not-running":
      return `${subject} answers, but no Tend daemon is running there.`
    case "updating":
      return state.loading === null
        ? `${subject} · updating to ${spokenBuild(state.to)}`
        : `${subject} · ${spokenBuild(state.to)} · loading ${state.loading.activated} of ${state.loading.of} stations`
  }
}

export const machineUpdatingRefusal = (label: string, to: string): string =>
  `${label} is updating to ${spokenBuild(to)}`

export const isDisconnectedState = (state: ConnectionState): boolean =>
  state.kind !== "connected" && state.kind !== "heartbeat-missed" && state.kind !== "updating"
