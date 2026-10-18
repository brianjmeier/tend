/** The current client's custody of the D035 legacy fence: observing it,
 * sealing it under a lease, releasing the sealing holder, and recovering the
 * residue an interrupted seal or cleanup leaves. Every refusal caused by
 * leftover files names them and their directory. */

import { throwFailures } from "../../../../packages/protocol/src/errors"
import { refusedCommand } from "./machine-failures"
import type { SshCommandResult } from "./machine-ssh"
import type { ProvisionLockIdentity } from "./provision-lock-command"
import {
  legacyFenceForwardCompletionCommand,
  legacyFenceObservationCommand,
  legacyFenceResidueRecoveryCommand,
  legacyFenceResidueSurveyCommand,
  legacyGateSealCommand,
  retiredLegacyFenceCleanupCommand,
} from "./provision-gate-seal"

type RunRemote = (argv: readonly string[]) => Promise<SshCommandResult>

export type LegacyFenceObservation =
  | "missing-v1"
  | "legacy-v1"
  | "prepared-v1"
  | "anchored-v1"
  | "lock-sealed-v1"
  | "sealed-v1"

const OBSERVATION = /^(missing|legacy|prepared|anchored|lock-sealed|sealed)-v1\n$/

export const observeLegacyFence = async (execute: RunRemote, fence: ProvisionLockIdentity): Promise<LegacyFenceObservation | undefined> => {
  const answer = await execute(legacyFenceObservationCommand(fence))
  return answer.exitCode === 0 && OBSERVATION.test(answer.stdout)
    ? answer.stdout.slice(0, -1) as LegacyFenceObservation
    : undefined
}

const RESIDUE_NAME = /^provision\.(owner|closing|gate\.unsealed|gate\.sealed-v1\.incoming|lock\.sealed-v1\.incoming)-[0-9a-f]{32}$|^provision\.(gate|lock)\.sealed-v1\.reconstructing$/

/** The leftover cutover names standing in the fence's directory, or undefined
 * when the directory cannot be listed. */
export const surveyLegacyFenceResidue = async (execute: RunRemote, fence: Pick<ProvisionLockIdentity, "root" | "uid">): Promise<readonly string[] | undefined> => {
  const answer = await execute(legacyFenceResidueSurveyCommand(fence))
  const [header, ...names] = answer.stdout.split("\n").slice(0, -1)
  if (answer.exitCode !== 0 || header !== "legacy-fence-residue-v1") return undefined
  return names.map(name => RESIDUE_NAME.test(name) ? name : JSON.stringify(name))
}

/** A sentence naming the leftovers in the fence's directory, or "" when none
 * stand or none can be listed. */
export const describeLegacyFenceResidue = async (execute: RunRemote, fence: Pick<ProvisionLockIdentity, "root" | "uid">): Promise<string> => {
  const names = await surveyLegacyFenceResidue(execute, fence).catch(() => undefined)
  if (names === undefined || names.length === 0) return ""
  return ` Leftover files from an interrupted seal or cleanup stand in ${fence.root}: ${names.join(", ")}.`
}

const UNPROVEN = " Tend left them untouched: it could not prove that no process still owns them, or they are not a state it can finish."

/** Observes the fence with a token no deploy holds. When another token's
 * leftovers make that ambiguous, recovers what is provably abandoned and
 * observes again; leftovers still standing then stay for the caller's own
 * checks to name. */
export const standingLegacyFence = async (input: {
  readonly fence: ProvisionLockIdentity
  readonly persistentGatePath: string
  readonly execute: RunRemote
  readonly refused: (detail: Error) => unknown
}): Promise<LegacyFenceObservation | undefined> => {
  const observed = await observeLegacyFence(input.execute, input.fence)
  if (observed !== undefined) return observed
  const names = await surveyLegacyFenceResidue(input.execute, input.fence)
  if (names === undefined || names.length === 0) return undefined
  const argv = legacyFenceResidueRecoveryCommand(input.fence, input.persistentGatePath)
  const recovered = await input.execute(argv)
  if (recovered.exitCode !== 0 || recovered.stdout !== "recovered-v1\n") {
    const residue = await describeLegacyFenceResidue(input.execute, input.fence)
    throw input.refused(new Error(`The legacy provision gate's leftovers could not be recovered.${residue}${UNPROVEN}`,
      { cause: refusedCommand(argv, recovered) }))
  }
  return observeLegacyFence(input.execute, input.fence)
}

/** Seals the empty legacy gate through the lease, adopting a lost answer at
 * the committed pair or completing an anchored or lock-sealed state forward. */
export const sealLegacyGate = async (input: {
  readonly fence: ProvisionLockIdentity
  readonly persistentGatePath: string
  readonly sealThroughLease: RunRemote
  readonly execute: RunRemote
  readonly isCancellation: (error: unknown) => boolean
  readonly refused: (detail: Error) => unknown
}): Promise<void> => {
  const sealArgv = legacyGateSealCommand(input.fence, input.persistentGatePath)
  const sealed = await input.sealThroughLease(sealArgv).catch((error: unknown) => {
    if (input.isCancellation(error)) throw error
    return undefined
  })
  if (sealed?.exitCode === 0 && sealed.stdout === "sealed-v1\n") return
  const standing = await observeLegacyFence(input.execute, input.fence)
  if (standing === "sealed-v1") return
  if (standing !== "anchored-v1" && standing !== "lock-sealed-v1") {
    const residue = await describeLegacyFenceResidue(input.execute, input.fence)
    throw input.refused(new Error(`The legacy provision gate could not be sealed: the gate stands ${standing ?? "unreadable"}.${residue}`,
      { cause: sealed === undefined ? new Error("The seal's answer was lost.") : refusedCommand(sealArgv, sealed) }))
  }
  const forwardArgv = legacyFenceForwardCompletionCommand(input.fence, input.persistentGatePath)
  const forward = await input.execute(forwardArgv)
  if (forward.exitCode !== 0 || forward.stdout !== "sealed-v1\n") {
    const residue = await describeLegacyFenceResidue(input.execute, input.fence)
    throw input.refused(new Error(`The legacy provision gate could not be sealed: its forward completion from ${standing} was refused.${residue}`,
      { cause: refusedCommand(forwardArgv, forward) }))
  }
}

const UNSEALED: ReadonlySet<LegacyFenceObservation | undefined> = new Set(["missing-v1", "legacy-v1", "prepared-v1"])

/** Releases the legacy holder of a sealed cutover lease. A gate the seal
 * never reached takes the ordinary release; a sealed or unreadable one stops
 * the exact holder and then cleans the retired fence. The observation goes through the
 * caller's custody channel, so a shutdown cannot strand the holder. */
export const releaseLegacyHolder = async (input: {
  readonly fence: ProvisionLockIdentity
  readonly execute: RunRemote
  readonly releaseUnsealed: () => Promise<void>
  readonly stopHolder: () => Promise<void>
  readonly sleep: (milliseconds: number) => Promise<void>
  readonly cleanupPolls: number
  readonly cleanupIntervalMs: number
  readonly refused: (detail: Error) => unknown
}): Promise<void> => {
  const standing = await observeLegacyFence(input.execute, input.fence).catch(() => undefined)
  if (UNSEALED.has(standing)) return input.releaseUnsealed()
  const failures: unknown[] = []
  try {
    await input.stopHolder()
  } catch (error) {
    failures.push(error)
  }
  try {
    await cleanRetiredLegacyFence(input)
  } catch (error) {
    failures.push(error)
  }
  if (failures.length > 0) throwFailures(failures, "Remote lock release failed.")
}

const cleanRetiredLegacyFence = async (input: {
  readonly fence: ProvisionLockIdentity
  readonly execute: RunRemote
  readonly sleep: (milliseconds: number) => Promise<void>
  readonly cleanupPolls: number
  readonly cleanupIntervalMs: number
  readonly refused: (detail: Error) => unknown
}): Promise<void> => {
  const argv = retiredLegacyFenceCleanupCommand(input.fence)
  const cleaned = (answer: SshCommandResult) => answer.exitCode === 0 && answer.stdout === "clean-v1\n"
  let answer = await input.execute(argv)
  for (let poll = 0; poll < input.cleanupPolls && !cleaned(answer); poll += 1) {
    await input.sleep(input.cleanupIntervalMs)
    answer = await input.execute(argv)
  }
  if (cleaned(answer)) return
  const residue = await describeLegacyFenceResidue(input.execute, input.fence)
  throw input.refused(new Error(
    `The sealed legacy provision gate remains fenced for exact forward recovery: its cleanup was refused.${residue}`,
    { cause: refusedCommand(argv, answer) },
  ))
}
