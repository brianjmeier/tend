/** Local discovery delegated to the machine daemon that will actually host it. */

import { constants } from "node:fs"
import { lstat, open } from "node:fs/promises"

import type { DaemonChannelClient } from "./daemon-channel-client"
import {
  createDaemonChannelClient,
  DaemonStreamCleanupError,
} from "./daemon-channel-client"
import type { ViewStore } from "./daemon-server"
import {
  type ContextTransferFile,
  type ContextTransferSnapshot,
} from "./context-discovery"
import { digestEncodedContextTransferFiles } from "./context-transfer"
import { createRemoteDaemonProvisioner } from "./machine-provisioner"
import {
  createBunSshProcessRunner,
  createSshConnectionPool,
  type SshProcessRunner,
} from "./machine-ssh"
import { machineUnreachableMessage } from "./product-copy"
import type { SnapshotMerger, RemoteSnapshotMachine } from "./snapshot-merge"
import {
  openRemoteOwnershipLedger,
  type RemoteContextOwnership,
  type RemoteOwnershipLedger,
} from "./remote-ownership"
import type { AttachCommand } from "./tend/index"
import { hasExactKeys, isRecord, TEND_BUILD_ID } from "./wire-vocabulary"

export type RemoteMachineHandle = {
  readonly id: string
  readonly label: string
  daemon(): Promise<DaemonChannelClient>
  wrapAttach(command: AttachCommand): AttachCommand
}

export type RemoteMachineGateway = {
  resolve(host: string): Promise<RemoteMachineHandle>
  stop(): Promise<void>
}

const packagedArtifactRefused = (): Error =>
  new Error("A packaged Tend artifact could not be read safely.")

/** Read one carried product artifact while the opened descriptor still owns
 * the same bounded regular file named by the standing package path. */
export const readPackagedArtifact = async (
  path: string,
  maximumSize: number,
): Promise<Uint8Array<ArrayBuffer>> => {
  let handle: Awaited<ReturnType<typeof open>> | undefined
  try {
    handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
    const before = await handle.stat()
    if (
      !before.isFile() ||
      !Number.isSafeInteger(before.size) ||
      before.size < 0 ||
      before.size > maximumSize ||
      (before.mode & 0o022) !== 0
    ) {
      throw packagedArtifactRefused()
    }

    const bytes = new Uint8Array(before.size)
    let offset = 0
    while (offset < bytes.byteLength) {
      const read = await handle.read(
        bytes,
        offset,
        bytes.byteLength - offset,
        offset,
      )
      if (read.bytesRead === 0) throw packagedArtifactRefused()
      offset += read.bytesRead
    }
    const overflow = new Uint8Array(1)
    const extra = await handle.read(overflow, 0, 1, bytes.byteLength)
    const after = await handle.stat()
    const standing = await lstat(path)
    if (
      extra.bytesRead !== 0 ||
      !after.isFile() ||
      after.dev !== before.dev ||
      after.ino !== before.ino ||
      after.uid !== before.uid ||
      after.gid !== before.gid ||
      after.mode !== before.mode ||
      after.size !== before.size ||
      after.mtimeMs !== before.mtimeMs ||
      after.ctimeMs !== before.ctimeMs ||
      bytes.byteLength !== after.size ||
      standing.isSymbolicLink() ||
      !standing.isFile() ||
      standing.dev !== after.dev ||
      standing.ino !== after.ino ||
      standing.uid !== after.uid ||
      standing.gid !== after.gid ||
      standing.mode !== after.mode ||
      standing.size !== after.size ||
      standing.mtimeMs !== after.mtimeMs ||
      standing.ctimeMs !== after.ctimeMs
    ) {
      throw packagedArtifactRefused()
    }
    return bytes
  } catch {
    throw packagedArtifactRefused()
  } finally {
    await handle?.close().catch(() => undefined)
  }
}

/** Production gateway: identity, ControlMaster, carried daemon and tunneled
 * client collapse behind the public Machine-shaped boundary. */
export const createSshMachineGateway = (options: {
  readonly linuxRuntimePath: string
  readonly linuxDaemonBundlePath: string
  readonly remoteRoot?: string
  readonly runner?: SshProcessRunner
  readonly uid?: number
  readonly runtimeDirectory?: string
  readonly sleep?: (milliseconds: number) => Promise<void>
  readonly onState?: (
    machineId: string,
    state: "ready" | "reconnecting",
  ) => void
}): RemoteMachineGateway => {
  const pool = createSshConnectionPool({
    runner: options.runner ?? createBunSshProcessRunner(),
    ...(options.uid === undefined ? {} : { uid: options.uid }),
    ...(options.runtimeDirectory === undefined
      ? {}
      : { runtimeDirectory: options.runtimeDirectory }),
    ...(options.sleep === undefined ? {} : { sleep: options.sleep }),
    onState: options.onState,
  })
  const machines = new Map<string, RemoteMachineHandle>()

  return {
    resolve: async (host) => {
      const connection = await pool.connection(host)
      const existing = machines.get(connection.id)
      if (existing !== undefined) return existing
      const localSocketPath = connection.controlPath.replace(/\.ctl$/, ".sock")
      const provisioner = createRemoteDaemonProvisioner({
        connection,
        buildId: TEND_BUILD_ID,
        bunVersion: Bun.version,
        localSocketPath,
        ...(options.remoteRoot === undefined
          ? {}
          : { remoteRoot: options.remoteRoot }),
        readRuntimeArchive: () =>
          readPackagedArtifact(options.linuxRuntimePath, 64 * 1024 * 1024),
        readDaemonBundle: () =>
          readPackagedArtifact(options.linuxDaemonBundlePath, 1024 * 1024),
        ...(options.sleep === undefined ? {} : { sleep: options.sleep }),
      })
      let client: DaemonChannelClient | undefined
      const machine: RemoteMachineHandle = {
        id: connection.id,
        label: host,
        daemon: async () => {
          const channel = await provisioner.ensure()
          client ??= createDaemonChannelClient({
            socketPath: channel.socketPath,
            machineId: connection.id,
          })
          return client
        },
        wrapAttach: (command) => connection.wrapAttach(command),
      }
      machines.set(connection.id, machine)
      return machine
    },
    stop: () => pool.stop(),
  }
}

export type RemoteContextInput = {
  readonly directoryName: string
  readonly directory: string
  readonly contextId: string
  readonly title: string
  readonly host: string
  readonly terminalId: string
  readonly fingerprint: string
}

type HostedContext = RemoteContextInput & {
  readonly machine: RemoteMachineHandle
  readonly client: DaemonChannelClient
  syncedFingerprint: string
  transferDigest: string
  activeFingerprint: string | null
}

type RemoteDeclaration = RemoteContextInput & {
  readonly machine: RemoteMachineHandle
  readonly snapshots: RemoteSnapshotMachine
  /** The declared fingerprint is known to be active on this machine. */
  confirmed: boolean
}

type RemoteActivationGeneration = {
  readonly contextId: string
  readonly machineId: string
  readonly sourceDirectory: string
  readonly sourceName: string
  readonly fingerprint: string
  readonly transferDigest: string
}

export type RemoteContextCoordinator = {
  ready(): Promise<void>
  ownershipForSource(directoryName: string):
    | { readonly contextId: string }
    | undefined
  ownershipClaims(): readonly {
    readonly contextId: string
    readonly sourceName: string
  }[]
  syncContext(input: RemoteContextInput): Promise<void>
  reconcileSources(directoryNames: readonly string[]): Promise<void>
  /** Retire the hosting activation before local discovery forgets it. False
   *  keeps the declaration eligible for the next reconciliation attempt. */
  removeContext(contextId: string): Promise<boolean>
  setReloadFailure(contextId: string, detail: string | null): void
  setCollision(
    contextId: string,
    detail: string | null,
    frozenOwner?: "local" | "remote",
  ): void
  activate(
    contextId: string,
    expectedFingerprint: string,
    retainedInvocationId?: string,
  ): Promise<{ fingerprint: string; revision: number }>
  clientForContext(contextId: string): DaemonChannelClient | undefined
  clientForMachine(machineId: string): DaemonChannelClient | undefined
  machineForContext(contextId: string): string | undefined
  terminalForContext(contextId: string): string | undefined
  machineIds(): string[]
  wrapAttach(machineId: string, command: AttachCommand): AttachCommand
  views: ViewStore
  stop(): Promise<void>
}

const decodeSync = (
  value: unknown,
  fingerprint: string,
  transferDigest: string,
): {
  fingerprint: string
  transferDigest: string
  activeFingerprint: string | null
} => {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, [
      "fingerprint",
      "transferDigest",
      "activeFingerprint",
    ]) ||
    value.fingerprint !== fingerprint ||
    value.transferDigest !== transferDigest ||
    (value.activeFingerprint !== null &&
      typeof value.activeFingerprint !== "string")
  ) {
    throw new Error("The hosted context transfer was refused.")
  }
  return value as {
    fingerprint: string
    transferDigest: string
    activeFingerprint: string | null
  }
}

const decodeActivation = (
  value: unknown,
  fingerprint: string,
  transferDigest: string,
): { fingerprint: string; transferDigest: string; revision: number } => {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ["fingerprint", "transferDigest", "revision"]) ||
    value.fingerprint !== fingerprint ||
    value.transferDigest !== transferDigest ||
    !Number.isSafeInteger(value.revision) ||
    (value.revision as number) < 0
  ) {
    throw new Error("The hosted context transfer was refused.")
  }
  return value as { fingerprint: string; transferDigest: string; revision: number }
}

export const createRemoteContextCoordinator = (options: {
  readonly gateway: RemoteMachineGateway
  readonly merger: SnapshotMerger
  readonly collectSnapshot?: (
    directory: string,
  ) => Promise<ContextTransferSnapshot>
  readonly collectFiles?: (directory: string) => Promise<ContextTransferFile[]>
  readonly stateDirectory?: string
  readonly openOwnershipLedger?: typeof openRemoteOwnershipLedger
  readonly sleep?: (milliseconds: number) => Promise<void>
}): RemoteContextCoordinator => {
  const sleep = options.sleep ?? Bun.sleep
  const contexts = new Map<string, HostedContext>()
  const declarations = new Map<string, RemoteDeclaration>()
  const machines = new Map<
    string,
    {
      readonly machine: RemoteMachineHandle
      readonly client: DaemonChannelClient
      readonly snapshots: RemoteSnapshotMachine
      readonly abort: AbortController
      readonly stream: Promise<void>
    }
  >()
  const viewSources = new Map<string, string>()
  /** A remote tombstone that succeeded remains an exact, idempotent receipt
   *  while its local ownership-ledger removal is retried. The declaration
   *  object is the generation token: a later declaration can never inherit
   *  an older generation's retirement. */
  const remotelyRetired = new WeakSet<RemoteDeclaration>()
  let ownershipLedger: RemoteOwnershipLedger | undefined
  let ownershipWrite: Promise<void> = Promise.resolve()
  const activeOperations = new Set<Promise<unknown>>()
  const operationAbort = new AbortController()
  let stopped = false
  let stopping: Promise<void> | undefined

  const admit = <T>(
    operation: () => Promise<T>,
    afterStop: () => Promise<T>,
  ): Promise<T> => {
    if (stopped) return afterStop()
    const admitted = operation()
    activeOperations.add(admitted)
    void admitted.then(
      () => activeOperations.delete(admitted),
      () => activeOperations.delete(admitted),
    )
    return admitted
  }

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
      if (stopped) return undefined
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
      declarations.set(input.contextId, candidate)
      snapshots.registerContext(input.contextId, input.title)
      return candidate
    })

  const isCurrentGeneration = (
    generation: RemoteActivationGeneration,
  ): boolean => {
    const declaration = declarations.get(generation.contextId)
    const hosted = contexts.get(generation.contextId)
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
    if (stopped) return
    ownershipLedger = restoredLedger
    for (const entry of restoredLedger.entries) {
      if (stopped) return
      /* The canonical id is durable ownership. An authored ssh alias is
         display/input metadata and may be renamed or removed between boots. */
      const machine = await options.gateway.resolve(entry.machineId)
      if (stopped) return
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

  const viewKey = (
    machineId: string,
    contextId: string,
    fingerprint: string,
  ) => `${machineId}\0${contextId}\0${fingerprint}`

  const retainedViewFingerprints = (
    machineId: string,
    contextId: string,
  ): Set<string> => {
    const fingerprints = new Set(
      machines
        .get(machineId)
        ?.snapshots.referencedViewFingerprints(contextId) ?? [],
    )
    const declaration = declarations.get(contextId)
    if (declaration?.machine.id === machineId) {
      fingerprints.add(declaration.fingerprint)
    }
    const hosted = contexts.get(contextId)
    if (hosted?.machine.id === machineId) {
      fingerprints.add(hosted.syncedFingerprint)
      if (hosted.activeFingerprint !== null) {
        fingerprints.add(hosted.activeFingerprint)
      }
    }
    return fingerprints
  }

  const pruneViewSources = (
    onlyMachineId?: string,
    onlyContextId?: string,
  ): void => {
    const retained = new Map<string, Set<string>>()
    for (const key of viewSources.keys()) {
      const machineSeparator = key.indexOf("\0")
      const contextSeparator = key.indexOf("\0", machineSeparator + 1)
      if (machineSeparator < 0 || contextSeparator < 0) {
        viewSources.delete(key)
        continue
      }
      const machineId = key.slice(0, machineSeparator)
      const contextId = key.slice(machineSeparator + 1, contextSeparator)
      if (
        (onlyMachineId !== undefined && machineId !== onlyMachineId) ||
        (onlyContextId !== undefined && contextId !== onlyContextId)
      ) {
        continue
      }
      const slot = `${machineId}\0${contextId}`
      let fingerprints = retained.get(slot)
      if (fingerprints === undefined) {
        fingerprints = retainedViewFingerprints(machineId, contextId)
        retained.set(slot, fingerprints)
      }
      if (!fingerprints.has(key.slice(contextSeparator + 1))) {
        viewSources.delete(key)
      }
    }
  }

  const isUnavailable = (machineId: string, error: unknown): boolean =>
    error instanceof Error &&
    !(error instanceof AggregateError) &&
    error.message === machineUnreachableMessage(machineId)

  const startMachine = (
    machine: RemoteMachineHandle,
    client: DaemonChannelClient,
    snapshots: RemoteSnapshotMachine,
  ) => {
    const abort = new AbortController()
    const stream = (async () => {
      let attempt = 0
      while (!stopped && !abort.signal.aborted) {
        let publisher:
          | ReturnType<RemoteSnapshotMachine["beginStream"]>
          | undefined
        try {
          /* Re-enter the Machine boundary on every stream generation. The
             provisioner re-probes health here, so a daemon that died while
             the SSH master survived is restored before the stream retries. */
          const streamClient = await machine.daemon()
          await streamClient.readSnapshots({
            signal: abort.signal,
            onOpen: ({ daemonInstanceId, streamId }) => {
              publisher = snapshots.beginStream(daemonInstanceId, streamId)
              attempt = 0
            },
            onSnapshot: async (snapshot) => {
              if (publisher === undefined) {
                throw new Error(machineUnreachableMessage(machine.id))
              }
              for (const context of snapshot.contexts) {
                if (context.view === null) continue
                const key = viewKey(
                  machine.id,
                  context.id,
                  context.view.fingerprint,
                )
                if (!viewSources.has(key)) {
                  const source = await streamClient.view(
                    context.id,
                    context.view.fingerprint,
                    { signal: abort.signal },
                  )
                  if (stopped || abort.signal.aborted) return
                  viewSources.set(key, source)
                }
              }
              if (stopped || abort.signal.aborted) return
              publisher.publish(snapshot)
              pruneViewSources(machine.id)
            },
            onClosed: () => {
              if (!stopped && !abort.signal.aborted) {
                snapshots.setState("reconnecting")
              }
            },
          })
        } catch (error) {
          if (error instanceof DaemonStreamCleanupError) throw error
          if (!stopped && !abort.signal.aborted) {
            snapshots.setState("reconnecting")
          }
        }
        if (stopped || abort.signal.aborted) return
        await sleep(Math.min(100 * 2 ** attempt, 2_000))
        attempt = Math.min(attempt + 1, 5)
      }
    })()
    machines.set(machine.id, { machine, client, snapshots, abort, stream })
  }

  const noUpdate = (contextId: string): Error =>
    new Error(`The context "${contextId}" has no update ready to reload.`)

  const resolveMachine = async (
    input: RemoteContextInput,
    resolvedMachine?: RemoteMachineHandle,
  ): Promise<{
    machine: RemoteMachineHandle
    client: DaemonChannelClient
    snapshots: RemoteSnapshotMachine
  } | undefined> => {
    const machine =
      resolvedMachine ?? (await options.gateway.resolve(input.host))
    if (stopped) return undefined
    const sourceOwner = ownershipForSourceName(input.directoryName)
    if (
      sourceOwner !== undefined &&
      sourceOwner.contextId !== input.contextId
    ) {
      rejectDuplicateSource()
    }
    let running = machines.get(machine.id)
    const snapshots = options.merger.machine(machine.id, machine.label)
    const declaration = await publishDeclaration(input, machine, snapshots)
    if (declaration === undefined) return undefined
    if (stopped) return undefined
    if (running === undefined) {
      let client: DaemonChannelClient
      try {
        client = await machine.daemon()
      } catch (error) {
        if (stopped) return undefined
        if (!isUnavailable(machine.id, error)) throw error
        snapshots.setState("reconnecting")
        return undefined
      }
      if (stopped) return undefined
      startMachine(machine, client, snapshots)
      running = machines.get(machine.id)!
    }
    return { machine, client: running.client, snapshots: running.snapshots }
  }

  const removalFingerprint = (
    contextId: string,
    fingerprint: string,
  ): string =>
    new Bun.CryptoHasher("sha256")
      .update(`removed\0${contextId}\0${fingerprint}`)
      .digest("hex")

  const retireContext = async (contextId: string): Promise<boolean> => {
    if (stopped) return false
    const declaration = declarations.get(contextId)
    if (declaration === undefined) return true
    const hosted = contexts.get(contextId)
    if (!remotelyRetired.has(declaration)) {
      let client: DaemonChannelClient
      try {
        client = hosted?.client ?? (await declaration.machine.daemon())
      } catch (error) {
        if (stopped) return false
        if (!isUnavailable(declaration.machine.id, error)) throw error
        declaration.snapshots.setState("reconnecting")
        return false
      }
      if (stopped) return false
      const fingerprint = removalFingerprint(
        contextId,
        hosted?.activeFingerprint ?? hosted?.fingerprint ?? declaration.fingerprint,
      )
      const transferDigest = digestEncodedContextTransferFiles([])
      try {
        decodeSync(
          await client.rpc("host.sync", {
            machineId: declaration.machine.id,
            contextId,
            fingerprint,
            transferDigest,
            removed: true,
          }, { signal: operationAbort.signal }),
          fingerprint,
          transferDigest,
        )
        if (stopped) return false
        decodeActivation(
          await client.rpc("host.activate", {
            machineId: declaration.machine.id,
            contextId,
            fingerprint,
            transferDigest,
          }, { signal: operationAbort.signal }),
          fingerprint,
          transferDigest,
        )
      } catch (error) {
        if (stopped) return false
        if (!isUnavailable(declaration.machine.id, error)) throw error
        declaration.snapshots.setState("reconnecting")
        return false
      }
      remotelyRetired.add(declaration)
    }
    if (stopped) return false
    return serializeOwnership(async () => {
      if (declarations.get(contextId) !== declaration) return false
      await ownershipLedger?.replace(
        [...declarations.values()]
          .filter((candidate) => candidate !== declaration)
          .map((candidate) => ownershipOf(candidate)),
      )
      if (stopped || declarations.get(contextId) !== declaration) return false
      declaration.snapshots.unregisterContext(contextId)
      contexts.delete(contextId)
      declarations.delete(contextId)
      pruneViewSources(declaration.machine.id, contextId)
      return true
    })
  }

  return {
    ready: () => ready,
    ownershipForSource: (directoryName) => {
      const declaration = ownershipForSourceName(directoryName)
      return declaration === undefined
        ? undefined
        : { contextId: declaration.contextId }
    },
    ownershipClaims: () =>
      [...declarations.values()]
        .map((declaration) => ({
          contextId: declaration.contextId,
          sourceName: declaration.directoryName,
        }))
        .sort(
          (left, right) =>
            left.contextId.localeCompare(right.contextId) ||
            left.sourceName.localeCompare(right.sourceName),
        ),
    syncContext: (input) => admit(async () => {
      await ready
      if (stopped) return
      let files: ContextTransferFile[] | undefined
      let transferDigest: string | undefined
      if (options.collectSnapshot !== undefined) {
        let collectionError: unknown
        for (let attempt = 0; attempt < 2; attempt += 1) {
          try {
            const candidate = await options.collectSnapshot(input.directory)
            const candidateFiles = [...candidate.files]
            const candidateDigest =
              digestEncodedContextTransferFiles(candidateFiles)
            if (
              candidateDigest === candidate.transferDigest &&
              candidate.fingerprint.whole === input.fingerprint
            ) {
              files = candidateFiles
              transferDigest = candidateDigest
              break
            }
          } catch (error) {
            collectionError = error
          }
        }
        if (files === undefined && collectionError !== undefined) {
          throw collectionError
        }
      } else if (options.collectFiles !== undefined) {
        files = await options.collectFiles(input.directory)
        transferDigest = digestEncodedContextTransferFiles(files)
      }
      if (stopped) return
      if (files === undefined || transferDigest === undefined) {
        throw new Error("The hosted context transfer was refused.")
      }
      const sourceOwner = ownershipForSourceName(input.directoryName)
      if (
        sourceOwner !== undefined &&
        sourceOwner.contextId !== input.contextId
      ) {
        if (sourceOwner.directory !== input.directory) {
          rejectDuplicateSource()
        }
        if (!(await retireContext(sourceOwner.contextId))) return
      }
      const candidateMachine = await options.gateway.resolve(input.host)
      if (stopped) return
      const existing = contexts.get(input.contextId)
      const previous = declarations.get(input.contextId)
      const ownershipOnlyMove =
        previous?.confirmed === true &&
        previous.fingerprint === input.fingerprint &&
        previous.machine.id === candidateMachine.id &&
        (previous.directory !== input.directory ||
          previous.directoryName !== input.directoryName)
      if (ownershipOnlyMove) {
        const resolved = await resolveMachine(input, candidateMachine)
        if (stopped) return
        if (resolved !== undefined && existing !== undefined) {
          contexts.set(input.contextId, {
            ...existing,
            ...input,
            machine: candidateMachine,
            client: resolved.client,
          })
        }
        return
      }
      const confirmedUnchanged =
        previous?.confirmed === true &&
        previous.fingerprint === input.fingerprint &&
        previous.machine.id === candidateMachine.id
      if (confirmedUnchanged) {
        const resolved = await resolveMachine(input, candidateMachine)
        if (stopped || resolved === undefined) return
        try {
          decodeActivation(
            await resolved.client.rpc("host.activate", {
              machineId: resolved.machine.id,
              contextId: input.contextId,
              fingerprint: input.fingerprint,
              transferDigest,
            }, { signal: operationAbort.signal }),
            input.fingerprint,
            transferDigest,
          )
          if (stopped) return
          contexts.set(input.contextId, {
            ...input,
            machine: resolved.machine,
            client: resolved.client,
            syncedFingerprint: input.fingerprint,
            transferDigest,
            activeFingerprint: input.fingerprint,
          })
          resolved.snapshots.setPending(input.contextId, null)
          pruneViewSources(resolved.machine.id, input.contextId)
          return
        } catch (error) {
          if (stopped) return
          if (isUnavailable(resolved.machine.id, error)) {
            resolved.snapshots.setState("reconnecting")
            return
          }
          if (
            !(error instanceof Error) ||
            error.message !==
              "The requested context fingerprint has not been synced."
          ) {
            throw error
          }
        }
      }
      if (
        previous !== undefined &&
        previous.machine.id !== candidateMachine.id &&
        !(await retireContext(input.contextId))
      ) {
        return
      }
      if (stopped) return
      const resolved = await resolveMachine(input, candidateMachine)
      if (resolved === undefined) return
      const { machine, client, snapshots } = resolved
      let sync: {
        fingerprint: string
        transferDigest: string
        activeFingerprint: string | null
      }
      try {
        sync = decodeSync(
          await client.rpc("host.sync", {
            machineId: machine.id,
            contextId: input.contextId,
            fingerprint: input.fingerprint,
            transferDigest,
            files,
          }, { signal: operationAbort.signal }),
          input.fingerprint,
          transferDigest,
        )
      } catch (error) {
        if (stopped) return
        if (isUnavailable(machine.id, error)) {
          snapshots.setState("reconnecting")
          return
        }
        throw error
      }
      if (stopped) return
      const hosted: HostedContext = {
        ...input,
        machine,
        client,
        syncedFingerprint: sync.fingerprint,
        transferDigest: sync.transferDigest,
        activeFingerprint: sync.activeFingerprint,
      }
      const declaration = declarations.get(input.contextId)
      let confirmationReceived = false
      if (sync.activeFingerprint === null) {
        let activated: {
          fingerprint: string
          transferDigest: string
          revision: number
        }
        try {
          activated = decodeActivation(
            await client.rpc("host.activate", {
              machineId: machine.id,
              contextId: input.contextId,
              fingerprint: input.fingerprint,
              transferDigest,
            }, { signal: operationAbort.signal }),
            input.fingerprint,
            transferDigest,
          )
        } catch (error) {
          if (stopped) return
          if (!isUnavailable(machine.id, error)) throw error
          snapshots.setState("reconnecting")
          return
        }
        if (stopped) return
        hosted.activeFingerprint = activated.fingerprint
        confirmationReceived = true
        snapshots.setPending(input.contextId, null)
      } else if (sync.activeFingerprint !== input.fingerprint) {
        snapshots.setPending(input.contextId, input.fingerprint)
      } else if (declaration?.confirmed === true) {
        snapshots.setPending(input.contextId, null)
      } else {
        snapshots.setPending(input.contextId, input.fingerprint)
      }
      contexts.set(input.contextId, hosted)
      if (declaration !== undefined && confirmationReceived) {
        await confirmOwnership({
          contextId: input.contextId,
          machineId: machine.id,
          sourceDirectory: input.directory,
          sourceName: input.directoryName,
          fingerprint: input.fingerprint,
          transferDigest,
        })
      } else {
        await persistOwnership()
      }
      if (stopped) return
      pruneViewSources(machine.id, input.contextId)
    }, async () => {}),
    reconcileSources: (directoryNames) => admit(async () => {
      await ready
      if (stopped) return
      const present = new Set(directoryNames)
      const removed = [...declarations.values()].filter(
        (declaration) => !present.has(declaration.directoryName),
      )
      const outcomes = await Promise.allSettled(
        removed.map((declaration) => retireContext(declaration.contextId)),
      )
      for (const outcome of outcomes) {
        if (outcome.status === "rejected") throw outcome.reason
      }
    }, async () => {}),
    removeContext: (contextId) =>
      admit(() => retireContext(contextId), async () => false),
    setReloadFailure: (contextId, detail) => {
      if (stopped) return
      const declaration = declarations.get(contextId)
      declaration?.snapshots.setCondition(
        contextId,
        "reload-failing",
        detail,
      )
    },
    setCollision: (contextId, detail, frozenOwner) => {
      if (stopped) return
      const frozenMachineId =
        frozenOwner === "local"
          ? "local"
          : frozenOwner === "remote"
            ? declarations.get(contextId)?.machine.id
            : undefined
      options.merger.setContextCollision(
        contextId,
        detail,
        frozenMachineId,
      )
      pruneViewSources(undefined, contextId)
    },
    activate: (
      contextId,
      expectedFingerprint,
      retainedInvocationId,
    ) => admit(async () => {
      const hosted = contexts.get(contextId)
      const declaration = declarations.get(contextId)
      if (
        hosted === undefined ||
        hosted.syncedFingerprint !== expectedFingerprint ||
        (hosted.activeFingerprint === expectedFingerprint &&
          declaration?.confirmed !== false)
      ) {
        throw noUpdate(contextId)
      }
      const generation: RemoteActivationGeneration = {
        contextId,
        machineId: hosted.machine.id,
        sourceDirectory: hosted.directory,
        sourceName: hosted.directoryName,
        fingerprint: expectedFingerprint,
        transferDigest: hosted.transferDigest,
      }
      const receipt = decodeActivation(
        await hosted.client.rpc("host.activate", {
          machineId: hosted.machine.id,
          contextId,
          fingerprint: expectedFingerprint,
          transferDigest: hosted.transferDigest,
          ...(retainedInvocationId === undefined
            ? {}
            : {
                invocationId: retainedInvocationId,
                retainAnswer: true,
              }),
        }, { signal: operationAbort.signal }),
        expectedFingerprint,
        hosted.transferDigest,
      )
      if (stopped) throw noUpdate(contextId)
      const confirmed =
        declaration === undefined
          ? false
          : await confirmOwnership(generation)
      if (stopped) throw noUpdate(contextId)
      if (retainedInvocationId !== undefined) {
        decodeActivation(
          await hosted.client.rpc("host.activate", {
            invocationId: retainedInvocationId,
            acknowledgeAnswer: true,
          }, { signal: operationAbort.signal }),
          expectedFingerprint,
          hosted.transferDigest,
        )
        if (stopped) throw noUpdate(contextId)
      }
      if (confirmed && isCurrentGeneration(generation)) {
        hosted.activeFingerprint = receipt.fingerprint
        machines.get(hosted.machine.id)?.snapshots.setPending(contextId, null)
        pruneViewSources(hosted.machine.id, contextId)
      }
      return {
        fingerprint: receipt.fingerprint,
        revision: receipt.revision,
      }
    }, async () => {
      throw noUpdate(contextId)
    }),
    clientForContext: (contextId) => {
      const hosted = contexts.get(contextId)
      if (hosted !== undefined) return hosted.client
      const machineId = declarations.get(contextId)?.machine.id
      return machineId === undefined ? undefined : machines.get(machineId)?.client
    },
    clientForMachine: (machineId) => machines.get(machineId)?.client,
    machineForContext: (contextId) => declarations.get(contextId)?.machine.id,
    terminalForContext: (contextId) => {
      return declarations.get(contextId)?.terminalId
    },
    machineIds: () =>
      [
        ...new Set([
          ...machines.keys(),
          ...[...declarations.values()].map(({ machine }) => machine.id),
        ]),
      ].sort((left, right) => left.localeCompare(right)),
    wrapAttach: (machineId, command) => {
      const machine = machines.get(machineId)?.machine
      if (machine === undefined) {
        throw new Error(machineUnreachableMessage(machineId))
      }
      return machine.wrapAttach(command)
    },
    views: {
      get: (contextId, fingerprint) => {
        if (options.merger.contextIsAmbiguous(contextId)) return undefined
        const machineId = declarations.get(contextId)?.machine.id
        return machineId === undefined
          ? undefined
          : viewSources.get(viewKey(machineId, contextId, fingerprint))
      },
    },
    stop: () => {
      if (stopping !== undefined) return stopping
      stopped = true
      operationAbort.abort()
      stopping = (async () => {
        for (const machine of machines.values()) machine.abort.abort()
        let gatewayStopping:
          | Promise<{ readonly ok: true } | { readonly ok: false; error: unknown }>
        try {
          gatewayStopping = options.gateway.stop().then(
            () => ({ ok: true as const }),
            (error: unknown) => ({ ok: false as const, error }),
          )
        } catch (error) {
          gatewayStopping = Promise.resolve({ ok: false as const, error })
        }
        await ready.catch(() => undefined)
        await Promise.allSettled([...activeOperations])
        await ownershipWrite.catch(() => undefined)
        const streamOutcomes = await Promise.allSettled(
          [...machines.values()].map((machine) => machine.stream),
        )
        try {
          const outcome = await gatewayStopping
          const streamFailure = streamOutcomes.find(
            (
              streamOutcome,
            ): streamOutcome is PromiseRejectedResult =>
              streamOutcome.status === "rejected",
          )
          if (streamFailure !== undefined) throw streamFailure.reason
          if (!outcome.ok) throw outcome.error
        } finally {
          viewSources.clear()
        }
      })()
      return stopping
    },
  }
}
