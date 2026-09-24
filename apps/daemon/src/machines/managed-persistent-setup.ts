/** The fresh ordinary setup's local-service cutover. The caller owns one
 * managed SSH connection and keeps its client private until this returns.
 * Phone enrollment and credential publication are later, gated steps. */

export type ManagedPersistentSetupPort = Readonly<{
  convergeTransient(): Promise<void>
  provePersistentPrerequisites(): Promise<void>
  prepareCandidate(): Promise<void>
  /** Must fence every local route to this transient client before it stops. */
  fenceUnpublishedClient(): Promise<void>
  releaseTransientConvergence(): Promise<void>
  stopTransient(): Promise<void>
  migrate(): Promise<void>
  startPersistent(): Promise<void>
  provePersistent(): Promise<void>
  restoreTransient(): Promise<void>
}>

export const runManagedPersistentSetup = async (port: ManagedPersistentSetupPort): Promise<void> => {
  let released = false
  const release = async () => {
    if (released) return
    released = true
    await port.releaseTransientConvergence()
  }
  let failure: unknown
  let failed = false
  try {
    await port.convergeTransient()
    await port.provePersistentPrerequisites()
    await port.prepareCandidate()
    await port.fenceUnpublishedClient()
    await release()
    try {
      await port.stopTransient()
      await port.migrate()
      await port.startPersistent()
      await port.provePersistent()
    } catch (primary) {
      try { await port.restoreTransient() }
      catch (restore) { throw new AggregateError([primary, restore], "The persistent setup and transient restore both failed.") }
      throw primary
    }
  } catch (error) {
    failure = error
    failed = true
  }
  try { await release() }
  catch (releaseFailure) {
    if (failed) throw new AggregateError([failure, releaseFailure], "The managed setup and transient release both failed.")
    throw releaseFailure
  }
  if (failed) throw failure
}
