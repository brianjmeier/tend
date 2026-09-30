/** Serialized durable declarations and exact generation receipts for remote stations. */
import { createSerialWorker } from "../runtime/serial-worker"
import type { DaemonScope } from "../runtime/daemon-runtime"
import type { SnapshotMerger, RemoteSnapshotMachine } from "../state/snapshot-merge"
import {
  openRemoteOwnershipLedger,
  type RemoteStationOwnership,
  type RemoteOwnershipLedger,
} from "./remote-ownership"
import type {
  HostedStation,
  RemoteActivationGeneration,
  RemoteStationInput,
  RemoteDeclaration,
  RemoteMachineGateway,
  RemoteMachineHandle,
} from "./remote-station-types"

export const createRemoteStationOwnership = (options: {
  scope: DaemonScope
  gateway: Pick<RemoteMachineGateway, "resolve">
  merger: Pick<SnapshotMerger, "machine">
  stateDirectory?: string
  openOwnershipLedger?: typeof openRemoteOwnershipLedger
  stopped(): boolean
  hostedFor(stationId: string): HostedStation | undefined
  onForget(declaration: RemoteDeclaration): void
}) => {
  const declarations = new Map<string, RemoteDeclaration>()
  const suspended = new Map<string, RemoteStationOwnership>()
  // The declaration object is the generation token: a newer declaration
  // cannot inherit the previous generation's successful remote tombstone.
  const remotelyRetired = new WeakSet<RemoteDeclaration | RemoteStationOwnership>()
  let ownershipLedger: RemoteOwnershipLedger | undefined
  const requests = createSerialWorker({ parent: options.scope, closedMessage: "Remote station ownership is closed." })
  let closing: Promise<void> | undefined
  const ownershipOf = (
    declaration: RemoteDeclaration,
    confirmed = declaration.confirmed,
  ): RemoteStationOwnership => ({
    stationId: declaration.stationId,
    machineId: declaration.machine.id,
    host: declaration.host,
    sourceDirectory: declaration.directory,
    sourceName: declaration.directoryName,
    fingerprint: declaration.fingerprint,
    title: declaration.title,
    terminalId: declaration.terminalId,
    confirmed,
  })

  const allOwnership = (): RemoteStationOwnership[] => [
    ...[...declarations.values()].map((declaration) => ownershipOf(declaration)),
    ...suspended.values(),
  ]

  const suspendedForSourceName = (name: string): RemoteStationOwnership | undefined => {
    for (const entry of suspended.values()) {
      if (entry.sourceName === name) return entry
    }
    return undefined
  }

  const serializeOwnership = <T>(operation: () => Promise<T>): Promise<T> =>
    closing !== undefined
      ? Promise.reject(new Error("Remote station ownership is closed."))
      : requests.serialize(operation)

  const close = (): Promise<void> => {
    if (closing !== undefined) return closing
    // Producers have drained before the worker's stop. The protected worker
    // joins accepted writes even when its parent was already interrupted.
    closing = requests.close()
    return closing
  }

  const replaceOwnership = (): Promise<void> =>
    ownershipLedger === undefined
      ? Promise.resolve()
      : ownershipLedger.replace(allOwnership())

  const persistOwnership = (): Promise<void> =>
    serializeOwnership(replaceOwnership)

  const ownershipForSourceName = (
    directoryName: string,
  ): RemoteDeclaration | undefined =>
    [...declarations.values()].find(
      (candidate) => candidate.directoryName === directoryName,
    )

  const rejectDuplicateSource = (): never => {
    throw new Error("The remote station ownership ledger is invalid.")
  }

  const publishDeclaration = (
    input: RemoteStationInput,
    machine: RemoteMachineHandle,
    snapshots: RemoteSnapshotMachine,
  ): Promise<RemoteDeclaration | undefined> =>
    serializeOwnership(async () => {
      if (options.stopped()) return undefined
      const sourceOwner = ownershipForSourceName(input.directoryName)
      if (
        sourceOwner !== undefined &&
        sourceOwner.stationId !== input.stationId
      ) {
        rejectDuplicateSource()
      }
      const retainedSource = suspendedForSourceName(input.directoryName)
      const retained = suspended.get(input.stationId)
      if (
        (retainedSource !== undefined && retainedSource.stationId !== input.stationId) ||
        (retained !== undefined && (
          retained.machineId !== machine.id ||
          retained.sourceDirectory !== input.directory ||
          retained.sourceName !== input.directoryName
        ))
      ) rejectDuplicateSource()
      const previous = declarations.get(input.stationId)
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
          declaration.stationId === candidate.stationId
            ? candidate
            : declaration,
        ),
      )
      if (previous === undefined) durable.push(ownershipOf(candidate))
      for (const retained of suspended.values()) {
        if (retained.stationId !== candidate.stationId) durable.push(retained)
      }
      await ownershipLedger?.replace(durable)
      if (options.stopped()) return undefined
      suspended.delete(input.stationId)
      declarations.set(input.stationId, candidate)
      snapshots.registerStation(input.stationId, input.title)
      return candidate
    })

  const isCurrentGeneration = (
    generation: RemoteActivationGeneration,
  ): boolean => {
    const declaration = declarations.get(generation.stationId)
    const hosted = options.hostedFor(generation.stationId)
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
      const declaration = declarations.get(generation.stationId)!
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
      if (entry.suspended === true) {
        suspended.set(entry.stationId, entry)
        options.merger.machine(entry.machineId, entry.host).suspendStation(entry.stationId)
        continue
      }
      /* The canonical id is durable ownership. An authored ssh alias is
         display/input metadata and may be renamed or removed between boots. */
      const machine = await options.gateway.resolve(entry.machineId)
      if (options.stopped()) return
      if (machine.id !== entry.machineId) {
        throw new Error("The remote station ownership ledger is invalid.")
      }
      const snapshots = options.merger.machine(machine.id, machine.label)
      snapshots.registerStation(entry.stationId, entry.title)
      declarations.set(entry.stationId, {
        directoryName: entry.sourceName,
        directory: entry.sourceDirectory,
        stationId: entry.stationId,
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

  let ready: Promise<void> | undefined
  const start = (): Promise<void> => {
    if (ready !== undefined) return ready
    const completion = Promise.withResolvers<void>()
    ready = completion.promise
    void ready.catch(() => undefined)
    void serializeOwnership(restoreOwnership).then(completion.resolve, completion.reject)
    return ready
  }

  /** Drop one declaration's durable claim, then everything standing on it.
   *  The ledger write lands first: a claim that outlives its entry is
   *  recoverable, an entry that outlives its claim orphans a machine. */
  const forgetDeclaration = (
    stationId: string,
    declaration: RemoteDeclaration,
  ): Promise<boolean> =>
    serializeOwnership(async () => {
      if (declarations.get(stationId) !== declaration) return false
      await ownershipLedger?.replace(
        [...allOwnership()]
          .filter((candidate) => candidate.stationId !== declaration.stationId),
      )
      if (options.stopped() || declarations.get(stationId) !== declaration) return false
      declaration.snapshots.unregisterStation(stationId)
      declarations.delete(stationId)
      options.onForget(declaration)
      return true
    })

  const forgetSuspended = (
    stationId: string,
    entry: RemoteStationOwnership,
  ): Promise<boolean> => serializeOwnership(async () => {
    if (suspended.get(stationId) !== entry) return false
    await ownershipLedger?.replace(allOwnership().filter(candidate => candidate.stationId !== stationId))
    if (options.stopped() || suspended.get(stationId) !== entry) return false
    suspended.delete(stationId)
    return true
  })

  /** Persist first. The caller then masks the old remote snapshot; neither
   * operation reaches the remote daemon or changes its controller. */
  const suspendDeclaration = (stationId: string): Promise<RemoteDeclaration | undefined> =>
    serializeOwnership(async () => {
      const declaration = declarations.get(stationId)
      if (declaration === undefined) return undefined
      const retained: RemoteStationOwnership = { ...ownershipOf(declaration), suspended: true }
      await ownershipLedger?.replace([
        ...[...declarations.values()]
          .filter((candidate) => candidate !== declaration)
          .map((candidate) => ownershipOf(candidate)),
        ...suspended.values(),
        retained,
      ])
      if (options.stopped() || declarations.get(stationId) !== declaration) return undefined
      declarations.delete(stationId)
      suspended.set(stationId, retained)
      return declaration
    })

  return {
    ready: start,
    get: (stationId: string) => declarations.get(stationId),
    values: () => declarations.values(),
    suspended: (stationId: string) => suspended.get(stationId),
    suspendedValues: () => suspended.values(),
    suspendedForSourceName,
    forgetSuspended,
    forSourceName: ownershipForSourceName,
    publish: publishDeclaration,
    confirm: confirmOwnership,
    isCurrentGeneration,
    persist: persistOwnership,
    forget: forgetDeclaration,
    suspend: suspendDeclaration,
    wasRetired: (declaration: RemoteDeclaration | RemoteStationOwnership) => remotelyRetired.has(declaration),
    recordRetirement: (declaration: RemoteDeclaration | RemoteStationOwnership) => { remotelyRetired.add(declaration) },
    close,
  }
}
