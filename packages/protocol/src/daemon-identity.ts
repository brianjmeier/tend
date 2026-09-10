/**
 * Who a daemon says it is — on `/v1/health` and on a stream's `hello` — and
 * the one decoder for it. Five call sites used to restate these checks
 * (which keys, which shapes, which version); `native/tend-shell/src/desktop/
 * daemon_identity.rs` is the Rust mirror, pinned to the same
 * `build-identity-cases.json`. Imports only the vocabulary.
 */

import {
  decodeArtifactGeneration,
  hasExactKeys,
  isBuildIdentity,
  isRecord,
  WIRE_PROTOCOL_VERSION,
  type ArtifactGeneration,
} from "./wire-vocabulary"

export type DaemonIdentity = Readonly<{
  daemonInstanceId: string
  buildId: string
  artifactGeneration?: ArtifactGeneration
}>

/** The keys an identity occupies on a health answer or a `hello`, in wire
 *  order; `artifactGeneration` only when the daemon carries one. */
export const DAEMON_IDENTITY_KEYS = Object.freeze(["protocolVersion", "daemonInstanceId", "buildId"] as const)

export const isDaemonInstanceId = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= 128 && value.trim() === value

export const carriesArtifactGeneration = (value: Record<string, unknown>): boolean =>
  Object.prototype.hasOwnProperty.call(value, "artifactGeneration")

/** The identity keys this record occupies (with or without the generation). */
export const identityKeysOf = (value: Record<string, unknown>): readonly string[] =>
  carriesArtifactGeneration(value) ? [...DAEMON_IDENTITY_KEYS, "artifactGeneration"] : [...DAEMON_IDENTITY_KEYS]

/** The identity fields of a record, or `undefined` when any is malformed.
 *  Other keys are the caller's to check (`identityKeysOf` names ours). */
export const decodeDaemonIdentity = (value: unknown): DaemonIdentity | undefined => {
  if (!isRecord(value)) return undefined
  if (value.protocolVersion !== WIRE_PROTOCOL_VERSION) return undefined
  if (!isDaemonInstanceId(value.daemonInstanceId)) return undefined
  if (!isBuildIdentity(value.buildId)) return undefined
  if (!carriesArtifactGeneration(value)) {
    return { daemonInstanceId: value.daemonInstanceId, buildId: value.buildId }
  }
  const artifactGeneration = decodeArtifactGeneration(value.artifactGeneration)
  if (artifactGeneration === undefined) return undefined
  return { daemonInstanceId: value.daemonInstanceId, buildId: value.buildId, artifactGeneration }
}

/** A ready daemon's `/v1/health` body: exactly the identity keys and
 *  `status: "ready"`, plus whichever `extraKeys` the caller admits. */
export const decodeReadyHealthIdentity = (
  value: unknown,
  extraKeys: readonly string[] = [],
): DaemonIdentity | undefined => {
  if (!isRecord(value)) return undefined
  const identity = decodeDaemonIdentity(value)
  if (identity === undefined) return undefined
  if (!hasExactKeys(value, [...identityKeysOf(value), "status", ...extraKeys])) return undefined
  if (value.status !== "ready") return undefined
  return identity
}
