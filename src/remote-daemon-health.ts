/** Exact remote daemon health identity shared by every process owner. */

import type { SshCommandResult } from "./machine-ssh"
import {
  decodeArtifactGeneration,
  hasExactKeys,
  isBuildIdentity,
  isRecord,
  type ArtifactGeneration,
} from "./wire-vocabulary"

export type RemoteDaemonHealthIdentity = Readonly<{
  buildId: string
  artifactGeneration?: ArtifactGeneration
}>

export const decodeRemoteDaemonHealthIdentity = (
  result: SshCommandResult,
): RemoteDaemonHealthIdentity | undefined => {
  if (result.exitCode !== 0 || result.stdout.length > 16_384) return undefined
  try {
    const value: unknown = JSON.parse(result.stdout)
    if (!isRecord(value)) return undefined
    const carriesGeneration = Object.prototype.hasOwnProperty.call(
      value,
      "artifactGeneration",
    )
    const artifactGeneration = carriesGeneration
      ? decodeArtifactGeneration(value.artifactGeneration)
      : undefined
    if (
      !hasExactKeys(value, [
        "protocolVersion",
        "daemonInstanceId",
        "buildId",
        ...(carriesGeneration ? ["artifactGeneration"] : []),
        "status",
      ]) ||
      value.protocolVersion !== 1 ||
      typeof value.daemonInstanceId !== "string" ||
      value.daemonInstanceId.length === 0 ||
      value.daemonInstanceId.length > 128 ||
      value.daemonInstanceId.trim() !== value.daemonInstanceId ||
      !isBuildIdentity(value.buildId) ||
      (carriesGeneration && artifactGeneration === undefined) ||
      value.status !== "ready"
    ) {
      return undefined
    }
    return {
      buildId: value.buildId,
      ...(artifactGeneration === undefined ? {} : { artifactGeneration }),
    }
  } catch {
    return undefined
  }
}

export const remoteDaemonHealthCommand = (
  socketPath: string,
): readonly string[] => [
  "curl",
  "--silent",
  "--show-error",
  "--max-time",
  "1",
  "--unix-socket",
  socketPath,
  "http://localhost/v1/health",
]
