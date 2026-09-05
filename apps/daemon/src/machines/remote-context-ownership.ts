/** Serialized durable declarations and exact generation receipts for remote contexts. */
import { Effect, Queue } from "effect"
import type { DaemonRuntime, DaemonScope } from "../runtime/daemon-runtime"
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
  runtime: DaemonRuntime
  scope: DaemonScope
  gateway: Pick<RemoteMachineGateway, "resolve">
  merger: Pick<SnapshotMerger, "machine">
  stateDirectory?: string
  openOwnershipLedger?: typeof openRemoteOwnershipLedger
  stopped(): boolean
  hostedFor(contextId: string): HostedContext | undefined
  onForget(declaration: RemoteDeclaration): void
}) => {
  const declarations = new Map<string, RemoteDeclaration>()
  const suspended = new Map<string, RemoteContextOwnership>()
  // The declaration object is the generation token: a newer declaration
  // cannot inherit the previous generation's successful remote tombstone.
  const remotelyRetired = new WeakSet<RemoteDeclaration | RemoteContextOwnership>()
  let ownershipLedger: RemoteOwnershipLedger | undefined
  type Request = { execute(): Promise<void> } | "stop"
  const requests = options.runtime.runSync(Queue.unbounded<Request>())
  const scope = options.scope.child()
  let closing: Promise<void> | undefined
  scope.runFork(Effect.gen(function*() {
    for (;;) {
      const request = yield* Queue.take(requests)
      if (request === "stop") return
      yield* Effect.promise(() => request.execute())
    }
  }).pipe(Effect.uninterruptible, Effect.ensuring(Queue.shutdown(requests))))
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

  const allOwnership = (): RemoteContextOwnership[] => [
    ...[...declarations.values()].map((declaration) => ownershipOf(declaration)),
    ...suspended.values(),
  ]

  const suspendedForSourceName = (name: string): RemoteContextOwnership | undefined => {
    for (const entry of suspended.values()) {
      if (entry.sourceName === name) return entry
    }
    return undefined
  }

  const serializeOwnership = <T>(operation: () => Promise<T>): Promise<T> => {
    if (closing !== undefined) return Promise.reject(new Error("Remote context ownership is closed."))
    const reply = Promise.withResolvers<T>()
    void reply.promise.catch(() => undefined)
    Queue.unsafeOffer(requests, { execute: async () => {
      try { reply.resolve(await operation()) }
      catch (error) { reply.reject(error) }
    } })
    return reply.promise
  }

  const close = (): Promise<void> => {
    if (closing !== undefined) return closing
    const completion = Promise.withResolvers<void>()
    closing = completion.promise
    // Producers have drained before this sentinel. The protected worker joins
    // accepted writes even when its parent was already interrupted by shutdown.
    Queue.unsafeOffer(requests, "stop")
    void scope.close().then(completion.resolve, completion.reject)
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
      const retainedSource = suspendedForSourceName(input.directoryName)
      const retained = suspended.get(input.contextId)
      if (
        (retainedSource !== undefined && retainedSource.contextId !== input.contextId) ||
        (retained !== undefined && (
          retained.machineId !== machine.id ||
          retained.sourceDirectory !== input.directory ||
          retained.sourceName !== input.directoryName
        ))
      ) rejectDuplicateSource()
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
      for (const retained of suspended.values()) {
        if (retained.contextId !== candidate.contextId) durable.push(retained)
      }
      await ownershipLedger?.replace(durable)
      if (options.stopped()) return undefined
      suspended.delete(input.contextId)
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
      if (entry.suspended === true) {
        suspended.set(entry.contextId, entry)
        options.merger.machine(entry.machineId, entry.host).suspendContext(entry.contextId)
        continue
      }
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
    contextId: string,
    declaration: RemoteDeclaration,
  ): Promise<boolean> =>
    serializeOwnership(async () => {
      if (declarations.get(contextId) !== declaration) return false
      await ownershipLedger?.replace(
        [...allOwnership()]
          .filter((candidate) => candidate.contextId !== declaration.contextId),
      )
      if (options.stopped() || declarations.get(contextId) !== declaration) return false
      declaration.snapshots.unregisterContext(contextId)
      declarations.delete(contextId)
      options.onForget(declaration)
      return true
    })

  const forgetSuspended = (
    contextId: string,
    entry: RemoteContextOwnership,
  ): Promise<boolean> => serializeOwnership(async () => {
    if (suspended.get(contextId) !== entry) return false
    await ownershipLedger?.replace(allOwnership().filter(candidate => candidate.contextId !== contextId))
    if (options.stopped() || suspended.get(contextId) !== entry) return false
    suspended.delete(contextId)
    return true
  })

  /** Persist first. The caller then masks the old remote snapshot; neither
   * operation reaches the remote daemon or changes its controller. */
  const suspendDeclaration = (contextId: string): Promise<RemoteDeclaration | undefined> =>
    serializeOwnership(async () => {
      const declaration = declarations.get(contextId)
      if (declaration === undefined) return undefined
      const retained: RemoteContextOwnership = { ...ownershipOf(declaration), suspended: true }
      await ownershipLedger?.replace([
        ...[...declarations.values()]
          .filter((candidate) => candidate !== declaration)
          .map((candidate) => ownershipOf(candidate)),
        ...suspended.values(),
        retained,
      ])
      if (options.stopped() || declarations.get(contextId) !== declaration) return undefined
      declarations.delete(contextId)
      suspended.set(contextId, retained)
      return declaration
    })

  return {
    ready: start,
    get: (contextId: string) => declarations.get(contextId),
    values: () => declarations.values(),
    suspended: (contextId: string) => suspended.get(contextId),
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
    wasRetired: (declaration: RemoteDeclaration | RemoteContextOwnership) => remotelyRetired.has(declaration),
    recordRetirement: (declaration: RemoteDeclaration | RemoteContextOwnership) => { remotelyRetired.add(declaration) },
    close,
  }
}
