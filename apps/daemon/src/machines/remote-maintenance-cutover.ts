/**
 * The small two-run coordinator for D037.
 *
 * Filesystem/process/network mechanics stay in the SSH adapter. This seam owns
 * only the safety order that spans them: prepare before the Mac-off boundary,
 * stop only after it, publish the machine credential last — and, when a step
 * after the legacy stop fails, restore the legacy daemon so the machine is
 * available again (CS-04; the order `remote-service-cutover.ts` proved). The
 * primary cause is what the caller hears; a restore that also fails joins it.
 */

export type RemoteMaintenanceAuthority = "legacy" | "persistent"
export type RemoteMaintenanceMigration = "published" | "adopted"

export type RemoteMaintenanceCutoverPort = Readonly<{
  authority: RemoteMaintenanceAuthority
  enrolled: boolean
  convergeLegacy(): Promise<void>
  enroll(): Promise<void>
  prepareCandidate(): Promise<void>
  proveMacClientClosed(): Promise<void>
  releaseLegacyConvergence(): Promise<void>
  stopLegacy(): Promise<void>
  /** Bring the stopped legacy daemon back after a failure past `stopLegacy`. */
  restoreLegacy(): Promise<void>
  migrate(): Promise<RemoteMaintenanceMigration>
  publishGateway(): Promise<void>
  publishRelay(): Promise<void>
  /** Activation bit: this must be the final standing-state publication. */
  publishCredential(): Promise<void>
  restart(): Promise<void>
  proveReady(): Promise<void>
}>

export const runRemoteMaintenanceCutover = async (
  port: RemoteMaintenanceCutoverPort,
): Promise<Readonly<{
  status: "ready"
  migration: RemoteMaintenanceMigration
}>> => {
  let released = false
  const releaseLegacyConvergence = async (): Promise<void> => {
    if (released) return
    await port.releaseLegacyConvergence()
    released = true
  }

  try {
    if (port.authority === "legacy") await port.convergeLegacy()
    if (!port.enrolled) await port.enroll()
    await port.prepareCandidate()

    /* Everything above is safe while the current Mac client still owns the
       legacy launcher. Nothing below may race that owner. */
    await port.proveMacClientClosed()
    await releaseLegacyConvergence()
    if (port.authority === "legacy") await port.stopLegacy()

    try {
      /* Migration also runs for persistent authority: its adoption branch
         completes a receipt left missing by an interrupted first publication. */
      const migration = await port.migrate()
      await port.publishGateway()
      await port.publishRelay()
      await port.publishCredential()
      await port.restart()
      await port.proveReady()
      return { status: "ready", migration }
    } catch (primary) {
      if (port.authority !== "legacy") throw primary
      try {
        await port.restoreLegacy()
      } catch (restoreFailure) {
        throw new AggregateError(
          [primary, restoreFailure],
          "The remote maintenance cutover and its legacy restore failed.",
        )
      }
      throw primary
    }
  } finally {
    await releaseLegacyConvergence()
  }
}
