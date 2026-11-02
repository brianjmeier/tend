
import type { SshCommandResult } from "./machine-ssh"
import { decodeReadyHealthIdentity, type DaemonIdentity } from "../../../../packages/protocol/src/daemon-identity"

export type RemoteDaemonHealthIdentity = Omit<DaemonIdentity, "daemonInstanceId">

const HTTP_OK_SUFFIX = "\n200\n"

export const decodeRemoteDaemonHealthIdentity = (
  result: SshCommandResult,
): RemoteDaemonHealthIdentity | undefined => {
  if (
    result.exitCode !== 0 ||
    result.stdout.length > 16_384 + HTTP_OK_SUFFIX.length ||
    !result.stdout.endsWith(HTTP_OK_SUFFIX)
  ) {
    return undefined
  }
  try {
    const value: unknown = JSON.parse(
      result.stdout.slice(0, -HTTP_OK_SUFFIX.length),
    )
    const identity = decodeReadyHealthIdentity(value)
    if (identity === undefined) return undefined
    return {
      buildId: identity.buildId,
      ...(identity.artifactGeneration === undefined ? {} : { artifactGeneration: identity.artifactGeneration }),
    }
  } catch {
    return undefined
  }
}

const CURL_OPERATION_TIMED_OUT = 28

export const isHealthAnswerBusy = (result: SshCommandResult): boolean =>
  result.exitCode === CURL_OPERATION_TIMED_OUT

export const describeHealthAnswer = (result: SshCommandResult): string => {
  if (result.exitCode === 0) {
    const identity = decodeRemoteDaemonHealthIdentity(result)
    return identity === undefined
      ? `/v1/health answered "${result.stdout.trim().slice(0, 200)}"`
      : `/v1/health answered as build ${identity.buildId} generation ${identity.artifactGeneration ?? "(none)"}`
  }
  const stderr = result.stderr.trim().slice(0, 200)
  return `/v1/health exited ${result.exitCode}${stderr === "" ? "" : `: ${stderr}`}`
}

export const remoteDaemonHealthCommand = (
  socketPath: string,
): readonly string[] => [
  "curl",
  "--disable",
  "--silent",
  "--show-error",
  "--fail",
  "--max-time",
  "1",
  "--write-out",
  "\n%{http_code}\n",
  "--unix-socket",
  socketPath,
  "http://localhost/v1/health",
]
