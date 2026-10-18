/** The fresh ordinary setup's local-service cutover. The caller owns one
 * managed SSH connection and keeps its client private until this returns.
 * Phone enrollment and credential publication are later, gated steps. */

export type ManagedPersistentSetupPort = Readonly<{
  /** Rejection leaves no admission; success transfers one release obligation. */
  convergeTransient(): Promise<void>
  provePersistentPrerequisites(): Promise<void>
  prepareCandidate(): Promise<void>
  /** Must fence every local route to this transient client before it stops. */
  fenceUnpublishedClient(): Promise<void>
  /** Undo an attempted fence if setup fails before stopping the transient. */
  unfenceUnpublishedClient(): Promise<void>
  /** Idempotent: an uncertain release is retried during cleanup. */
  releaseTransientConvergence(): Promise<void>
  /** Runs the work inside a sealed legacy gate, sealing it first if it is
   * still empty; a seal is never undone. */
  cutover(work: () => Promise<void>): Promise<void>
  stopTransient(): Promise<void>
  migrate(): Promise<void>
  startPersistent(): Promise<void>
  provePersistent(): Promise<void>
  restoreTransient(): Promise<void>
}>

export const runManagedPersistentSetup = async (port: ManagedPersistentSetupPort): Promise<void> => {
  let converged = false
  let released = false
  let fenceAttempted = false
  let stopAttempted = false
  const release = async () => {
    if (!converged || released) return
    await port.releaseTransientConvergence()
    released = true
  }
  let failure: unknown
  let failed = false
  try {
    await port.convergeTransient()
    converged = true
    await port.provePersistentPrerequisites()
    await port.prepareCandidate()
    fenceAttempted = true
    await port.fenceUnpublishedClient()
    await release()
    try {
      stopAttempted = true
      await port.cutover(async () => {
        await port.stopTransient()
        await port.migrate()
        await port.startPersistent()
      })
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
  const cleanup: unknown[] = []
  try { await release() } catch (error) { cleanup.push(error) }
  if (fenceAttempted && !stopAttempted) {
    try { await port.unfenceUnpublishedClient() } catch (error) { cleanup.push(error) }
  }
  if (cleanup.length > 0) throw new AggregateError(failed ? [failure, ...cleanup] : cleanup, "Managed setup cleanup failed.")
  if (failed) throw failure
}
