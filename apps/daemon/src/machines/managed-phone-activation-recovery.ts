/** Resume an interrupted later-enable cutover toward a proven inert service.
 *
 * Every remote operation must be idempotent and bound to the exact marker.
 * The adapter supplies the managed-client admission fence and a stopped-
 * service proof; neither a lost SSH answer nor a failed rollback may clear
 * the marker early. Ordinary daemon startup ignores the phone credential
 * while the marker stands, so even systemd's automatic restart stays inert.
 */

import { bothFailures } from "./machine-failures"
import {
  decodeManagedPhoneActivationIntent,
  type ManagedPhoneActivationDocument,
} from "./managed-phone-activation-intent"

export type ManagedPhoneActivationRecoveryPort = Readonly<{
  /** Authenticated remote read. Null means the marker is absent; malformed
   * content is decoded here and refuses before any mutation. */
  readPending(): Promise<string | null>
  /** Remote digest/ownership recheck before the local client is fenced. */
  observeExact(intent: ManagedPhoneActivationDocument): Promise<void>
  fenceManagedClient(): Promise<void>
  /** Refuses exactly where retirement would, without touching a file. */
  proveRetirable(intent: ManagedPhoneActivationDocument): Promise<void>
  stopPersistent(): Promise<void>
  /** An ambiguous stop must not let file retirement run against a live door. */
  proveStopped(): Promise<void>
  /** Credential first, then relay and projection; each present file must
   * match this exact marker and private owner, even after partial cleanup. */
  retireExactFiles(intent: ManagedPhoneActivationDocument): Promise<void>
  /** Startup may run under the marker only with its phone credential denied. */
  startPersistentInert(): Promise<void>
  provePersistentInert(): Promise<void>
  /** Only after inert proof; an uncertain clear is safe because the carrier
   * credential was retired before the service restarted. */
  clearExactIntent(intent: ManagedPhoneActivationDocument): Promise<void>
  releaseManagedClient(): Promise<void>
}>

/** Returns true only when an exact pending intent was recovered. Failures
 * leave admission fenced and the marker standing wherever possible; callers
 * must not expose or return a managed client on a rejected recovery. */
export const recoverPendingManagedPhoneActivation = async (input: {
  readonly expected: Readonly<{ machineId: string; installationId: string }>
  readonly port: ManagedPhoneActivationRecoveryPort
}): Promise<boolean> => {
  const source = await input.port.readPending()
  if (source === null) return false
  const intent = decodeManagedPhoneActivationIntent(source)
  if (intent.machineId !== input.expected.machineId || intent.installationId !== input.expected.installationId) {
    throw new Error("The managed machine phone activation intent is invalid or pending recovery.")
  }
  await input.port.observeExact(intent)
  await input.port.fenceManagedClient()
  await input.port.proveRetirable(intent)
  try {
    await input.port.stopPersistent()
    await input.port.proveStopped()
    await input.port.retireExactFiles(intent)
  } catch (primary) {
    try { await input.port.startPersistentInert() }
    catch (restart) {
      throw bothFailures(primary, restart, "The phone activation recovery and the inert restart that followed it both failed.")
    }
    throw primary
  }
  await input.port.startPersistentInert()
  await input.port.provePersistentInert()
  await input.port.clearExactIntent(intent)
  await input.port.releaseManagedClient()
  return true
}
