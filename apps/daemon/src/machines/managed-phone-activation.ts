/** Later phone enable on an already persistent managed machine. Enrollment
 * and the read-only inert-file check precede the home grant lease. Every
 * phone-bearing write, bounded phone-only candidate probe, durable pin,
 * marker clear and normal-route proof stay inside it. The ordinary persistent
 * API route stays inert under the marker until the exact pin is durable.
 * This does not open an automatic door. */

import type { MachineSealBinding } from "./machine-endpoint"

/** Optional activation has not crossed a custody boundary. A busy private
 * client keeps its current epoch; the same owner may retry when it is idle. */
export class ManagedPhoneActivationDeferred extends Error {
  constructor() {
    super("Machine phone activation is waiting for an idle private client.")
    this.name = "ManagedPhoneActivationDeferred"
  }
}

export type ManagedPhoneActivationPort = Readonly<{
  proveHomeEnabled(): Promise<void>
  ensureEnrollment(): Promise<void>
  stageProjection(): Promise<void>
  withGrantLease<T>(work: (signal: AbortSignal) => Promise<T>): Promise<T>
  /** Final exact home read after the lease admits this cutover. */
  proveFinalHome(signal: AbortSignal): Promise<void>
  /** Join every already-issued managed handle before changing durable route
   * visibility or publishing a marker. */
  fenceManagedClient(signal: AbortSignal): Promise<void>
  /** A saved pin must not advertise an unproved normal route. */
  markPending(signal: AbortSignal): Promise<void>
  /** Releases the fence only while no pending write has begun: a begun write
   * may be durable even when it failed, and recovery then owns the fence. */
  releaseFenceUnlessPending(): Promise<void>
  /** Fence clients; stop/prove persistent; fsync and re-observe the marker;
   * publish projection, relay and credential only under that marker. */
  prepareMarkedCandidate(signal: AbortSignal): Promise<void>
  startPersistentInert(signal: AbortSignal): Promise<void>
  provePersistentInert(signal: AbortSignal): Promise<void>
  /** Returns only after the bounded phone-only unit stopped and joined. */
  probeTransient(signal: AbortSignal): Promise<MachineSealBinding>
  confirmBinding(binding: MachineSealBinding, signal: AbortSignal): Promise<void>
  stopPersistentInert(signal: AbortSignal): Promise<void>
  provePersistentStopped(signal: AbortSignal): Promise<void>
  clearExactIntent(signal: AbortSignal): Promise<void>
  startPersistentNormal(signal: AbortSignal): Promise<void>
  /** Sealed health, private binding and the same route/seal on the new daemon. */
  proveNormalRoute(transient: MachineSealBinding, signal: AbortSignal): Promise<MachineSealBinding>
  confirmReady(normal: MachineSealBinding, signal: AbortSignal): Promise<void>
  releaseManagedClient(signal: AbortSignal): Promise<void>
  /** Exact inert recovery may release the client; otherwise it refuses and
   * leaves the marker and client fence standing for a later recovery. */
  recoverBeforePin(): Promise<void>
  /** A post-pin/clear failure never deletes a possibly live credential. */
  keepFencedAfterPin(): Promise<void>
}>

const samePinnedRouteWithNewDaemon = (
  transient: MachineSealBinding,
  normal: MachineSealBinding,
): boolean =>
  normal.version === transient.version &&
  normal.machineId === transient.machineId &&
  normal.installationId === transient.installationId &&
  normal.machineRouteId === transient.machineRouteId &&
  normal.fingerprint === transient.fingerprint &&
  normal.daemonInstanceId !== transient.daemonInstanceId

export const runManagedPhoneActivation = async (
  port: ManagedPhoneActivationPort,
): Promise<MachineSealBinding> => {
  await port.proveHomeEnabled()
  await port.ensureEnrollment()
  await port.stageProjection()
  return port.withGrantLease(async signal => {
    await port.proveFinalHome(signal)
    /* Join every issued managed client before the durable pending bit. A
     * concurrent deploy that read the old ledger cannot issue past this
     * fence; an uncertain fence or pending write never reaches the marker. */
    try {
      await port.fenceManagedClient(signal)
      await port.markPending(signal)
    } catch (primary) {
      try { await port.releaseFenceUnlessPending() }
      catch (cleanup) { throw new AggregateError([primary, cleanup], "Machine phone activation and its fence release both failed.") }
      throw primary
    }
    let preparationAttempted = false
    let pinCommitted = false
    try {
      preparationAttempted = true
      await port.prepareMarkedCandidate(signal)
      await port.startPersistentInert(signal)
      await port.provePersistentInert(signal)
      const transient = await port.probeTransient(signal)
      await port.confirmBinding(transient, signal)
      pinCommitted = true
      await port.stopPersistentInert(signal)
      await port.provePersistentStopped(signal)
      await port.clearExactIntent(signal)
      await port.startPersistentNormal(signal)
      const normal = await port.proveNormalRoute(transient, signal)
      if (!samePinnedRouteWithNewDaemon(transient, normal)) {
        throw new Error("The persistent machine phone route did not keep the verified seal and exact machine.")
      }
      await port.confirmReady(normal, signal)
      await port.releaseManagedClient(signal)
      return normal
    } catch (primary) {
      if (!preparationAttempted) throw primary
      try {
        if (pinCommitted) await port.keepFencedAfterPin()
        else await port.recoverBeforePin()
      } catch (cleanup) {
        throw new AggregateError([primary, cleanup], "Machine phone activation and safe recovery both failed.")
      }
      throw primary
    }
  })
}

/** A crash after pin+marker-clear may leave exact phone files and a pending
 * ledger row, but no marker. Reprove that standing route instead of replaying
 * first publication or overwriting its seal. The caller has already done a
 * presence-first marker read under the machine transition gate. Pending is a
 * final availability state, not a relay revocation: this exact pinned route
 * may already be live and callable by an authorized, audience-bound phone. */
export type PendingPhonePin = Readonly<Pick<MachineSealBinding,
  "machineId" | "installationId" | "machineRouteId" | "fingerprint">>

export type PendingPhoneReproofPort = Readonly<{
  withGrantLease<T>(work: (signal: AbortSignal) => Promise<T>): Promise<T>
  fenceManagedClient(signal: AbortSignal): Promise<void>
  proveFinalHome(signal: AbortSignal): Promise<void>
  provePublishedFiles(signal: AbortSignal): Promise<void>
  startPersistentNormal(signal: AbortSignal): Promise<void>
  proveNormalRoute(signal: AbortSignal): Promise<MachineSealBinding>
  confirmReady(binding: MachineSealBinding, signal: AbortSignal): Promise<void>
  releaseManagedClient(signal: AbortSignal): Promise<void>
  keepFenced(): Promise<void>
}>

export const runPendingPhoneReproof = (
  pin: PendingPhonePin,
  port: PendingPhoneReproofPort,
): Promise<MachineSealBinding> => port.withGrantLease(async signal => {
  let fenceAttempted = false
  try {
    fenceAttempted = true
    await port.fenceManagedClient(signal)
    await port.proveFinalHome(signal)
    await port.provePublishedFiles(signal)
    await port.startPersistentNormal(signal)
    const normal = await port.proveNormalRoute(signal)
    if (normal.version !== 1 || normal.machineId !== pin.machineId ||
        normal.installationId !== pin.installationId || normal.machineRouteId !== pin.machineRouteId ||
        normal.fingerprint !== pin.fingerprint) {
      throw new Error("The pending machine phone route did not keep its durable pin.")
    }
    await port.confirmReady(normal, signal)
    await port.releaseManagedClient(signal)
    return normal
  } catch (primary) {
    if (!fenceAttempted) throw primary
    try { await port.keepFenced() }
    catch (fence) { throw new AggregateError([primary, fence], "Pending machine phone reproof and client fence both failed.") }
    throw primary
  }
})

/** Phone access may be disabled after a pending cutover failed before its
 * marker or phone files appeared. The owner can restore ordinary client
 * admission only after exact inert remote proof and a durable pending clear.
 * A failure leaves the client fence standing for explicit reconciliation. */
export type PendingPhoneRetreatPort = Readonly<{
  fenceManagedClient(): Promise<void>
  proveMarkerAbsent(): Promise<void>
  stopAndProvePersistent(): Promise<void>
  provePhoneFilesAbsent(): Promise<void>
  provePersistentInert(): Promise<void>
  clearPendingWithoutPin(): Promise<void>
  releaseManagedClient(): Promise<void>
}>

export const runPendingPhoneRetreat = async (port: PendingPhoneRetreatPort): Promise<void> => {
  await port.fenceManagedClient()
  await port.proveMarkerAbsent()
  await port.stopAndProvePersistent()
  await port.provePhoneFilesAbsent()
  await port.provePersistentInert()
  await port.clearPendingWithoutPin()
  await port.releaseManagedClient()
}
