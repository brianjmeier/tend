/** Availability-preserving authority transition from bridge to user service. */

export type RemoteStateAuthority = "legacy" | "persistent" | "conflict"

export type RemoteServiceCutoverLease = Readonly<{
  /** Aborts in-flight remote work when either nested holder is lost. */
  signal: AbortSignal
  /** Re-proves both holders before and after every admitted operation. */
  checkpoint(): void
}>

type ProtectedOperation<T = void> = (
  lease: RemoteServiceCutoverLease,
) => Promise<T>

export type RemoteServiceCutoverOperations = {
  provePrerequisites(): Promise<void>
  /** Owns legacy→persistent acquisition, persistent→legacy release, and
   * release in `finally` for success, failure, cancellation, and rollback. */
  withCutoverLease<T>(
    operation: (lease: RemoteServiceCutoverLease) => Promise<T>,
  ): Promise<T>
  observeAuthority: ProtectedOperation<RemoteStateAuthority>
  convergeLegacyBridge: ProtectedOperation
  preparePersistentCandidate: ProtectedOperation
  sealLegacyProvisioning: ProtectedOperation
  stopLegacyBridge: ProtectedOperation
  migrateState: ProtectedOperation
  startPersistentService: ProtectedOperation
  provePersistentService: ProtectedOperation
  stopPersistentService: ProtectedOperation
  ensureFallbackBridge(
    lease: RemoteServiceCutoverLease,
    authority: Exclude<RemoteStateAuthority, "conflict">,
  ): Promise<void>
  proveFallbackBridge(
    lease: RemoteServiceCutoverLease,
    authority: Exclude<RemoteStateAuthority, "conflict">,
  ): Promise<void>
  cleanupPreviousGeneration: ProtectedOperation
}

export type RemoteServiceCutoverResult = Readonly<{
  authority: "persistent"
  maintenanceFailure?: unknown
}>

export class RemoteServiceCutoverConflict extends Error {
  readonly name = "RemoteServiceCutoverConflict"
  constructor() {
    super("The remote service cutover found conflicting state authority.")
  }
}

const admitted = async <T>(
  lease: RemoteServiceCutoverLease,
  operation: ProtectedOperation<T>,
): Promise<T> => {
  lease.checkpoint()
  const result = await operation(lease)
  lease.checkpoint()
  return result
}

const throwWithRollback = (
  primary: unknown,
  rollbackFailures: readonly unknown[],
): never => {
  if (rollbackFailures.length === 0) throw primary
  throw new AggregateError(
    [primary, ...rollbackFailures],
    "The remote service cutover and availability rollback failed.",
  )
}

const restoreAvailability = async (
  operations: RemoteServiceCutoverOperations,
  lease: RemoteServiceCutoverLease,
  primary: unknown,
): Promise<never> => {
  let authority: RemoteStateAuthority
  try {
    authority = await admitted(lease, operations.observeAuthority)
  } catch (error) {
    return throwWithRollback(primary, [error])
  }
  if (authority === "conflict") {
    return throwWithRollback(primary, [new RemoteServiceCutoverConflict()])
  }

  if (authority === "persistent") {
    try {
      await admitted(lease, operations.stopPersistentService)
    } catch (error) {
      /* An ambiguous live service can share neither its socket nor state with
       * a direct bridge. Stop proof is an absolute handoff prerequisite. */
      return throwWithRollback(primary, [error])
    }
  }

  const rollbackFailures: unknown[] = []
  try {
    await admitted(lease, (held) =>
      operations.ensureFallbackBridge(held, authority),
    )
    await admitted(lease, (held) =>
      operations.proveFallbackBridge(held, authority),
    )
  } catch (error) {
    rollbackFailures.push(error)
  }
  return throwWithRollback(primary, rollbackFailures)
}

const runLockedCutover = async (
  operations: RemoteServiceCutoverOperations,
  lease: RemoteServiceCutoverLease,
): Promise<RemoteServiceCutoverResult> => {
  const initialAuthority = await admitted(lease, operations.observeAuthority)
  if (initialAuthority === "conflict") {
    throw new RemoteServiceCutoverConflict()
  }
  if (initialAuthority === "legacy") {
    await admitted(lease, operations.convergeLegacyBridge)
  }
  await admitted(lease, operations.preparePersistentCandidate)
  await admitted(lease, operations.sealLegacyProvisioning)

  try {
    await admitted(lease, operations.stopLegacyBridge)
    if (initialAuthority === "legacy") {
      await admitted(lease, operations.migrateState)
    }
    await admitted(lease, operations.startPersistentService)
    await admitted(lease, operations.provePersistentService)
  } catch (error) {
    return restoreAvailability(operations, lease, error)
  }

  try {
    await admitted(lease, operations.cleanupPreviousGeneration)
    return { authority: "persistent" }
  } catch (maintenanceFailure) {
    return { authority: "persistent", maintenanceFailure }
  }
}

export const runRemoteServiceCutover = async (
  operations: RemoteServiceCutoverOperations,
): Promise<RemoteServiceCutoverResult> => {
  await operations.provePrerequisites()
  return operations.withCutoverLease((lease) =>
    runLockedCutover(operations, lease),
  )
}
