/** Compose one or more exact provision-lock admission shells. */

export type ProvisionLockIdentity = Readonly<{
  root: string
  lockPath: string
  gatePath: string
  uid: string
  token: string
}>

export type ProvisionGateFileDescriptor = 8 | 9

type ProvisionLockSet =
  | readonly [ProvisionLockIdentity]
  | readonly [ProvisionLockIdentity, ProvisionLockIdentity]

const gateFileDescriptors = [9, 8] as const

export const START_DETACHED_PROVISION_COMMAND = `
set -eu
(
  exec 8>&-
  exec 9>&-
  exec nohup "$@" </dev/null >/dev/null 2>&1
) &
printf '%s\n' "$!"
`

/** Locks are ordered outer-to-inner and receive distinct inherited gate fds. */
export const wrapProvisionLockCommands = (input: {
  readonly locks: ProvisionLockSet
  readonly holderScript: string
  readonly runnerScript: (
    gateFileDescriptor: ProvisionGateFileDescriptor,
  ) => string
  readonly argv: readonly string[]
}): readonly string[] =>
  input.locks.reduceRight<readonly string[]>(
    (argv, lock, index) => [
      "sh",
      "-c",
      input.runnerScript(gateFileDescriptors[index]),
      "tend-transaction-command",
      lock.root,
      lock.lockPath,
      lock.gatePath,
      lock.uid,
      lock.token,
      input.holderScript,
      ...argv,
    ],
    input.argv,
  )
