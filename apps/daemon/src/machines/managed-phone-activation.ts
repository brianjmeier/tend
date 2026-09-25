/** A later, enabled home may add the phone carrier to an already persistent
 * managed machine. The SSH adapter must keep the local client fenced through
 * stop, publication, restart and proof. This coordinator never runs while
 * the home phone switch is off. */

export type ManagedPhoneActivationPort = Readonly<{
  proveHomeEnabled(): Promise<void>
  ensureEnrollment(): Promise<void>
  stageProjection(): Promise<void>
  fenceManagedClient(): Promise<void>
  stopPersistent(): Promise<void>
  publishProjection(): Promise<void>
  publishRelay(): Promise<void>
  /** The activation bit: no endpoint credential before public state is durable. */
  publishCredential(): Promise<void>
  startPersistent(): Promise<void>
  provePhoneRoute(): Promise<void>
  /** Persist the pin only after the route served the expected daemon. */
  confirmBinding(): Promise<void>
  /** Reopen existing client admission after the route and pin are proven. */
  releaseManagedClient(): Promise<void>
  /** Restore the exact prior gateway, credential and running service. */
  restorePriorState(): Promise<void>
}>

export const runManagedPhoneActivation = async (port: ManagedPhoneActivationPort): Promise<void> => {
  await port.proveHomeEnabled()
  await port.ensureEnrollment()
  await port.stageProjection()
  try {
    /* A fence can fail after taking effect; the prior client still needs its
     * admission restored even though no service stop has been attempted. */
    await port.fenceManagedClient()
    await port.stopPersistent()
    await port.publishProjection()
    await port.publishRelay()
    await port.publishCredential()
    await port.startPersistent()
    await port.provePhoneRoute()
    await port.confirmBinding()
    await port.releaseManagedClient()
  } catch (primary) {
    try { await port.restorePriorState() }
    catch (restore) { throw new AggregateError([primary, restore], "Machine phone activation and prior-state restore both failed.") }
    throw primary
  }
}
