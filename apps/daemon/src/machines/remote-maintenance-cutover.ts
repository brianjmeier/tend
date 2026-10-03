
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
  restoreLegacy(): Promise<void>
  migrate(): Promise<RemoteMaintenanceMigration>
  publishGateway(): Promise<void>
  publishRelay(): Promise<void>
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

    await port.proveMacClientClosed()
    await releaseLegacyConvergence()
    if (port.authority === "legacy") await port.stopLegacy()

    try {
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
