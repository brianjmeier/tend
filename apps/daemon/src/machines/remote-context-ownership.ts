/** Serialized durable declarations and exact generation receipts for remote contexts. */
import type { SnapshotMerger, RemoteSnapshotMachine } from "../state/snapshot-merge"
import {
  openRemoteOwnershipLedger,
  type RemoteContextOwnership,
  type RemoteOwnershipLedger,
} from "./remote-ownership"
import type {
  HostedContext,
  RemoteActivationGeneration,
  RemoteContextInput,
  RemoteDeclaration,
  RemoteMachineGateway,
  RemoteMachineHandle,
} from "./remote-context-types"

export const createRemoteContextOwnership = (options: {
  gateway: Pick<RemoteMachineGateway, "resolve">
  merger: Pick<SnapshotMerger, "machine">
  stateDirectory?: string
  openOwnershipLedger?: typeof openRemoteOwnershipLedger
  stopped(): boolean
  hostedFor(contextId: string): HostedContext | undefined
  onForget(declaration: RemoteDeclaration): void
}) => {
  const declarations = new Map<string, RemoteDeclaration>()
  // The declaration object is the generation token: a newer declaration
  // cannot inherit the previous generation's successful remote tombstone.
  const remotelyRetired = new WeakSet<RemoteDeclaration>()
  let ownershipLedger: RemoteOwnershipLedger | undefined
  let ownershipWrite: Promise<void> = Promise.resolve()
  const ownershipOf = (
    declaration: RemoteDeclaration,
    confirmed = declaration.confirmed,
  ): RemoteContextOwnership => ({
    contextId: declaration.contextId,
    machineId: declaration.machine.id,
    host: declaration.host,
    sourceDirectory: declaration.directory,
    sourceName: declaration.directoryName,
    fingerprint: declaration.fingerprint,
    title: declaration.title,
    terminalId: declaration.terminalId,
    confirmed,
  })

  const serializeOwnership = <T>(operation: () => Promise<T>): Promise<T> => {
    const serialized = ownershipWrite.then(operation)
    ownershipWrite = serialized.then(
      () => undefined,
      () => undefined,
    )
    return serialized
  }

  const replaceOwnership = (): Promise<void> =>
    ownershipLedger === undefined
      ? Promise.resolve()
      : ownershipLedger.replace(
          [...declarations.values()].map((declaration) =>
            ownershipOf(declaration),
          ),
        )

  const persistOwnership = (): Promise<void> =>
    serializeOwnership(replaceOwnership)

  const ownershipForSourceName = (
    directoryName: string,
  ): RemoteDeclaration | undefined =>
    [...declarations.values()].find(
      (candidate) => candidate.directoryName === directoryName,
    )

  const rejectDuplicateSource = (): never => {
    throw new Error("The remote context ownership ledger is invalid.")
  }

  const publishDeclaration = (
    input: RemoteContextInput,
    machine: RemoteMachineHandle,
    snapshots: RemoteSnapshotMachine,
  ): Promise<RemoteDeclaration | undefined> =>
    serializeOwnership(async () => {
      if (options.stopped()) return undefined
      const sourceOwner = ownershipForSourceName(input.directoryName)
      if (
        sourceOwner !== undefined &&
        sourceOwner.contextId !== input.contextId
      ) {
        rejectDuplicateSource()
      }
      const previous = declarations.get(input.contextId)
      const candidate: RemoteDeclaration = {
        ...input,
        machine,
        snapshots,
        confirmed:
          previous?.fingerprint === input.fingerprint
            ? previous.confirmed
            : false,
      }
      const durable = [...declarations.values()].map((declaration) =>
        ownershipOf(
          declaration.contextId === candidate.contextId
            ? candidate
            : declaration,
        ),
      )
      if (previous === undefined) durable.push(ownershipOf(candidate))
      await ownershipLedger?.replace(durable)
      if (options.stopped()) return undefined
      declarations.set(input.contextId, candidate)
      snapshots.registerContext(input.contextId, input.title)
      return candidate
    })

  const isCurrentGeneration = (
    generation: RemoteActivationGeneration,
  ): boolean => {
    const declaration = declarations.get(generation.contextId)
    const hosted = options.hostedFor(generation.contextId)
    return (
      declaration !== undefined &&
      declaration.machine.id === generation.machineId &&
      declaration.directory === generation.sourceDirectory &&
      declaration.directoryName === generation.sourceName &&
      declaration.fingerprint === generation.fingerprint &&
      hosted !== undefined &&
      hosted.machine.id === generation.machineId &&
      hosted.syncedFingerprint === generation.fingerprint &&
      hosted.transferDigest === generation.transferDigest
    )
  }

  const confirmOwnership = (
    generation: RemoteActivationGeneration,
  ): Promise<boolean> =>
    serializeOwnership(async () => {
      if (!isCurrentGeneration(generation)) return false
      const declaration = declarations.get(generation.contextId)!
      const previouslyConfirmed = declaration.confirmed
      declaration.confirmed = true
      try {
        await replaceOwnership()
      } catch (error) {
        if (isCurrentGeneration(generation)) {
          declaration.confirmed = previouslyConfirmed
        }
        throw error
      }
      return true
    })

  const restoreOwnership = async (): Promise<void> => {
    if (options.stateDirectory === undefined) return
    const restoredLedger = await (
      options.openOwnershipLedger ?? openRemoteOwnershipLedger
    )({
      stateDirectory: options.stateDirectory,
    })
    if (options.stopped()) return
    ownershipLedger = restoredLedger
    for (const entry of restoredLedger.entries) {
      if (options.stopped()) return
      /* The canonical id is durable ownership. An authored ssh alias is
         display/input metadata and may be renamed or removed between boots. */
      const machine = await options.gateway.resolve(entry.machineId)
      if (options.stopped()) return
      if (machine.id !== entry.machineId) {
        throw new Error("The remote context ownership ledger is invalid.")
      }
      const snapshots = options.merger.machine(machine.id, machine.label)
      snapshots.registerContext(entry.contextId, entry.title)
      declarations.set(entry.contextId, {
        directoryName: entry.sourceName,
        directory: entry.sourceDirectory,
        contextId: entry.contextId,
        title: entry.title,
        host: entry.host,
        terminalId: entry.terminalId,
        fingerprint: entry.fingerprint,
        machine,
        snapshots,
        confirmed: entry.confirmed,
      })
    }
  }

  const ready = restoreOwnership()

  /** Drop one declaration's durable claim, then everything standing on it.
   *  The ledger write lands first: a claim that outlives its entry is
   *  recoverable, an entry that outlives its claim orphans a machine. */
  const forgetDeclaration = (
    contextId: string,
    declaration: RemoteDeclaration,
  ): Promise<boolean> =>
    serializeOwnership(async () => {
      if (declarations.get(contextId) !== declaration) return false
      await ownershipLedger?.replace(
        [...declarations.values()]
          .filter((candidate) => candidate !== declaration)
          .map((candidate) => ownershipOf(candidate)),
      )
      if (options.stopped() || declarations.get(contextId) !== declaration) return false
      declaration.snapshots.unregisterContext(contextId)
      declarations.delete(contextId)
      options.onForget(declaration)
      return true
    })

  return {
    ready: () => ready,
    get: (contextId: string) => declarations.get(contextId),
    values: () => declarations.values(),
    forSourceName: ownershipForSourceName,
    publish: publishDeclaration,
    confirm: confirmOwnership,
    isCurrentGeneration,
    persist: persistOwnership,
    forget: forgetDeclaration,
    wasRetired: (declaration: RemoteDeclaration) => remotelyRetired.has(declaration),
    recordRetirement: (declaration: RemoteDeclaration) => { remotelyRetired.add(declaration) },
    drain: () => ownershipWrite,
  }
}
