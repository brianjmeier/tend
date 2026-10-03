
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

export const DAEMON_IDENTITY_KEYS = Object.freeze(["protocolVersion", "daemonInstanceId", "buildId"] as const)

export const isDaemonInstanceId = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= 128 && value.trim() === value

export const carriesArtifactGeneration = (value: Record<string, unknown>): boolean =>
  Object.prototype.hasOwnProperty.call(value, "artifactGeneration")

export const identityKeysOf = (value: Record<string, unknown>): readonly string[] =>
  carriesArtifactGeneration(value) ? [...DAEMON_IDENTITY_KEYS, "artifactGeneration"] : [...DAEMON_IDENTITY_KEYS]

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
