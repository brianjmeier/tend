/** Local discovery delegated to the machine daemon that will actually host it. */

import type { DaemonChannelClient } from "../transport/daemon-channel-client"
import { createDaemonChannelClient } from "../transport/daemon-channel-client"
import type { ViewStore } from "../contexts/context-view-store"
import {
  decodeLinuxArtifactDescriptor,
  LINUX_ARTIFACT_DESCRIPTOR_MAX_BYTES,
  LINUX_DAEMON_BUNDLE_MAX_BYTES,
  LINUX_RUNTIME_ARCHIVE_MAX_BYTES,
  type LinuxArtifactDescriptor,
} from "./artifact-generation"
import {
  type ContextTransferFile,
  type ContextTransferSnapshot,
} from "../contexts/context-discovery"
import { digestEncodedContextTransferFiles } from "../contexts/context-transfer"
import {
  createRemoteDaemonProvisioner,
  type RemoteDaemonProvisioner,
} from "./machine-provisioner"
import {
  createBunSshProcessRunner,
  createSshConnectionPool,
  type SshProcessRunner,
} from "./machine-ssh"
import { MachineUnavailable, isMachineUnavailable } from "./machine-failures"
import type { SnapshotMerger, RemoteSnapshotMachine } from "../state/snapshot-merge"
import {
  openRemoteOwnershipLedger,
} from "./remote-ownership"
import {
  createRemoteMachineSupervisor,
  type RemoteMachineSupervisor,
} from "./remote-machine-supervisor"
import { readStableRegularFile } from "../state/stable-regular-file"
import type { AttachCommand } from "../../../../packages/tend/src/index"
import { hasExactKeys, isRecord, TEND_BUILD_ID } from "../../../../packages/protocol/src/wire-vocabulary"

import { createRemoteContextOwnership } from "./remote-context-ownership"
import type {
  HostedContext,
  RemoteActivationGeneration,
  RemoteContextInput,
  RemoteMachineGateway,
  RemoteMachineHandle,
} from "./remote-context-types"
export type {
  RemoteContextInput,
  RemoteMachineGateway,
  RemoteMachineHandle,
} from "./remote-context-types"

type ShutdownOutcome =
  | { readonly ok: true }
  | { readonly ok: false; readonly error: unknown }

const settleShutdown = (
  operation: () => Promise<void>,
): Promise<ShutdownOutcome> => {
  try {
    return operation().then(
      () => ({ ok: true as const }),
      (error: unknown) => ({ ok: false as const, error }),
    )
  } catch (error) {
    return Promise.resolve({ ok: false, error })
  }
}

const throwShutdownFailures = (
  outcomes: readonly ShutdownOutcome[],
  fallbackMessage: string,
): void => {
  const failures = outcomes
    .filter(
      (outcome): outcome is Extract<ShutdownOutcome, { readonly ok: false }> =>
        !outcome.ok,
    )
    .map(({ error }) => error)
  if (failures.length === 1) throw failures[0]
  if (failures.length > 1) {
    const first = failures[0]
    throw new AggregateError(
      failures,
      first instanceof Error ? first.message : fallbackMessage,
    )
  }
}

const packagedArtifactRefused = (): Error =>
  new Error("A packaged Tend artifact could not be read safely.")

/** Read one carried product artifact while the opened descriptor still owns
 * the same bounded regular file named by the standing package path. */
export const readPackagedArtifact = async (
  path: string,
  maximumSize: number,
): Promise<Uint8Array<ArrayBuffer>> =>
  readStableRegularFile({
    path,
    maximumSize,
    accepts: (metadata) => (metadata.mode & 0o022) === 0,
    refused: packagedArtifactRefused,
  })

/** One package-owned descriptor promise is shared by every machine behind a
 * gateway. A rejected read remains cached too: package bytes are immutable for
 * the daemon lifetime, and retrying a changed standing path would split the
 * machine fleet across different artifact facts. */
export const createPackagedLinuxArtifactDescriptorReader = (
  path: string,
  read: typeof readPackagedArtifact = readPackagedArtifact,
): (() => Promise<LinuxArtifactDescriptor>) => {
  let reading: Promise<LinuxArtifactDescriptor> | undefined
  return () =>
    (reading ??= read(path, LINUX_ARTIFACT_DESCRIPTOR_MAX_BYTES)
      .then((bytes) => {
        const descriptor = decodeLinuxArtifactDescriptor(bytes)
        if (descriptor === undefined) throw packagedArtifactRefused()
        return descriptor
      })
      .catch(() => {
        throw packagedArtifactRefused()
      }))
}

/** Same law for the package's heavy bytes: the runtime archive and the
 *  daemon bundle are immutable for the daemon lifetime, so every machine
 *  behind the gateway shares one read — and one hash — instead of paying
 *  a fresh 64 MiB disk read inside every deploy. */
const sharedPackagedBytesReader = (
  path: string,
  maximumSize: number,
): (() => Promise<Uint8Array<ArrayBuffer>>) => {
  let reading: Promise<Uint8Array<ArrayBuffer>> | undefined
  return () =>
    (reading ??= readPackagedArtifact(path, maximumSize).catch(() => {
      throw packagedArtifactRefused()
    }))
}

/** Production gateway: identity, ControlMaster, carried daemon and tunneled
 * client collapse behind the public Machine-shaped boundary. */
export const createSshMachineGateway = (options: {
  readonly linuxRuntimePath: string
  readonly linuxDaemonBundlePath: string
  readonly linuxArtifactDescriptorPath: string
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
  const readArtifactDescriptor = createPackagedLinuxArtifactDescriptorReader(
    options.linuxArtifactDescriptorPath,
  )
  /* One read — and one hash — per gateway, shared by every machine behind
     it: the package bytes are immutable for the daemon lifetime, so a
     per-machine copy would retain the runtime archive once each. */
  const readRuntimeArchive = sharedPackagedBytesReader(
    options.linuxRuntimePath,
    LINUX_RUNTIME_ARCHIVE_MAX_BYTES,
  )
  const readDaemonBundle = sharedPackagedBytesReader(
    options.linuxDaemonBundlePath,
    LINUX_DAEMON_BUNDLE_MAX_BYTES,
  )
  const pool = createSshConnectionPool({
    runner: options.runner ?? createBunSshProcessRunner(),
    ...(options.uid === undefined ? {} : { uid: options.uid }),
    ...(options.runtimeDirectory === undefined
      ? {}
      : { runtimeDirectory: options.runtimeDirectory }),
    ...(options.sleep === undefined ? {} : { sleep: options.sleep }),
    onState: options.onState,
  })
  const machines = new Map<
    string,
    {
      readonly handle: RemoteMachineHandle
      readonly provisioner: RemoteDaemonProvisioner
    }
  >()
  let stopped = false
  let stopping: Promise<void> | undefined
  const resolutionAbort = new AbortController()

  const unavailable = (machine: string): Error =>
    new MachineUnavailable({ machineId: machine })

  return {
    resolve: async (host) => {
      if (stopped) throw unavailable(host)
      let stopLookup!: () => void
      const stoppedLookup = new Promise<never>((_resolve, reject) => {
        stopLookup = () => reject(unavailable(host))
        resolutionAbort.signal.addEventListener("abort", stopLookup, {
          once: true,
        })
      })
      let connection: Awaited<ReturnType<typeof pool.connection>>
      try {
        connection = await Promise.race([
          pool.connection(host),
          stoppedLookup,
        ])
      } finally {
        resolutionAbort.signal.removeEventListener("abort", stopLookup)
      }
      if (stopped) throw unavailable(connection.id)
      const existing = machines.get(connection.id)
      if (existing !== undefined) return existing.handle
      const localSocketPath = connection.controlPath.replace(/\.ctl$/, ".sock")
      const provisioner = createRemoteDaemonProvisioner({
        connection,
        buildId: TEND_BUILD_ID,
        bunVersion: Bun.version,
        localSocketPath,
        ...(options.remoteRoot === undefined
          ? {}
          : { remoteRoot: options.remoteRoot }),
        readArtifactDescriptor,
        readRuntimeArchive,
        readDaemonBundle,
        ...(options.sleep === undefined ? {} : { sleep: options.sleep }),
      })
      let client: DaemonChannelClient | undefined
      const machine: RemoteMachineHandle = {
        id: connection.id,
        label: host,
        deployDaemon: async () => {
          let channel: Awaited<ReturnType<typeof provisioner.deploy>>
          try {
            channel = await provisioner.deploy()
          } catch (error) {
            /* The frame prints one sentence; the reason lives here, on
               stderr, for whoever runs the daemon by hand — the app's own
               launch discards it. Each cause is one line. */
            const lines: string[] = []
            const describe = (value: unknown, depth: number): void => {
              if (depth > 4 || value === undefined || value === null) return
              const text =
                value instanceof Error
                  ? `${value.name}: ${value.message}${value.stack === undefined ? "" : `\n${value.stack.split("\n").slice(1, 6).join("\n")}`}`
                  : String(value)
              lines.push(`${"  ".repeat(depth)}${text}`)
              if (value instanceof AggregateError) {
                for (const inner of value.errors) describe(inner, depth + 1)
              }
              if (value instanceof Error && value.cause !== undefined) {
                describe(value.cause, depth + 1)
              }
            }
            describe(error, 0)
            console.error(
              `[tend] deploying the daemon to "${connection.id}" failed:\n${lines.join("\n")}`,
            )
            throw error
          }
          client ??= createDaemonChannelClient({
            socketPath: channel.socketPath,
            machineId: connection.id,
            ...(connection.transportRecovery === undefined
              ? {}
              : {
                  transportFailure: {
                    snapshot: connection.transportRecovery.snapshot,
                    report: (generation: number) => {
                      void connection.transportRecovery
                        ?.invalidate(generation)
                        .catch(() => undefined)
                    },
                  },
                }),
          })
          return client
        },
        wrapAttach: (command) => connection.wrapAttach(command),
      }
      machines.set(connection.id, { handle: machine, provisioner })
      return machine
    },
    stop: () => {
      if (stopping !== undefined) return stopping
      stopped = true
      resolutionAbort.abort()
      const owned = [...machines.entries()].sort(([left], [right]) =>
        left.localeCompare(right),
      )
      stopping = (async () => {
        const provisionerOutcomes = await Promise.all(
          owned.map(([, { provisioner }]) =>
            settleShutdown(() => provisioner.stop()),
          ),
        )
        /* Provisioners relinquish connection-owned pending work; the pool must
           therefore remain the final phase that aborts and joins that custody. */
        const poolOutcome = await settleShutdown(() => pool.stop())
        throwShutdownFailures(
          [...provisionerOutcomes, poolOutcome],
          "Remote machine shutdown failed.",
        )
      })()
      return stopping
    },
  }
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
  /** The user's hand on the ledger: drop this context's pin so the next
   *  load honors its definition again. A reachable machine is retired
   *  first; an unreachable one — the case this exists for — loses the pin
   *  anyway. Refuses while the pinned machine still reports live sessions. */
  releaseContext(contextId: string): Promise<void>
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
  readonly sleep?: (
    milliseconds: number,
    signal?: AbortSignal,
  ) => Promise<void>
}): RemoteContextCoordinator => {
  const contexts = new Map<string, HostedContext>()
  const machines = new Map<
    string,
    {
      readonly machine: RemoteMachineHandle
      readonly snapshots: RemoteSnapshotMachine
      readonly supervisor: RemoteMachineSupervisor
    }
  >()
  const viewSources = new Map<string, string>()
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

  const ownership = createRemoteContextOwnership({
    gateway: options.gateway,
    merger: options.merger,
    stateDirectory: options.stateDirectory,
    openOwnershipLedger: options.openOwnershipLedger,
    stopped: () => stopped,
    hostedFor: (contextId) => contexts.get(contextId),
    onForget: (declaration) => {
      contexts.delete(declaration.contextId)
      pruneViewSources(declaration.machine.id, declaration.contextId)
    },
  })
  const ready = ownership.ready()
  const rejectDuplicateSource = (): never => {
    throw new Error("The remote context ownership ledger is invalid.")
  }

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
    const declaration = ownership.get(contextId)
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
    isMachineUnavailable(error, machineId)

  const supervisorFor = (machine: RemoteMachineHandle) => {
    const existing = machines.get(machine.id)
    if (existing !== undefined) return existing
    const snapshots = options.merger.machine(machine.id, machine.label)
    const supervisor = createRemoteMachineSupervisor({
      machine,
      snapshots,
      prepareSnapshot: async (client, snapshot, signal) => {
        for (const context of snapshot.contexts) {
          if (context.view === null) continue
          const key = viewKey(
            machine.id,
            context.id,
            context.view.fingerprint,
          )
          if (!viewSources.has(key)) {
            const source = await client.view(
              context.id,
              context.view.fingerprint,
              { signal },
            )
            if (stopped || signal.aborted) return
            viewSources.set(key, source)
          }
        }
        if (stopped || signal.aborted) return
        return () => pruneViewSources(machine.id)
      },
      ...(options.sleep === undefined
        ? {}
        : { wait: options.sleep }),
    })
    const managed = { machine, snapshots, supervisor }
    /* Canonical installation is deliberately synchronous. Two authored aliases
       cannot cross an await between observing and claiming this machine id. */
    machines.set(machine.id, managed)
    return managed
  }

  const noUpdate = (contextId: string): Error =>
    new Error(`The context "${contextId}" has no update ready to reload.`)

  const notHeld = (contextId: string): Error =>
    new Error(`The context "${contextId}" is not held by another machine.`)

  const sessionsStillLive = (
    contextId: string,
    host: string,
    live: number,
  ): Error =>
    new Error(
      `The context "${contextId}" still has ${live} live session${
        live === 1 ? "" : "s"
      } on ${host}; it can be released once they are gone.`,
    )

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
    const sourceOwner = ownership.forSourceName(input.directoryName)
    if (
      sourceOwner !== undefined &&
      sourceOwner.contextId !== input.contextId
    ) {
      rejectDuplicateSource()
    }
    const running = supervisorFor(machine)
    const snapshots = running.snapshots
    const declaration = await ownership.publish(input, machine, snapshots)
    if (declaration === undefined) return undefined
    if (stopped) return undefined
    /* The boot restore names a machine by its canonical id — the only
       durable spelling — so the merger may still be wearing it as the
       label. The declaration's host is the human name; now that the
       declaration durably stands, hand it over — the merger keeps the
       friendlier of the two. */
    options.merger.machine(machine.id, input.host)
    const client = await running.supervisor.connect()
    if (stopped || client === undefined) return undefined
    return { machine, client, snapshots }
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
    const declaration = ownership.get(contextId)
    if (declaration === undefined) return true
    const hosted = contexts.get(contextId)
    if (!ownership.wasRetired(declaration)) {
      const managed = supervisorFor(declaration.machine)
      const client = hosted?.client ?? (await managed.supervisor.connect())
      if (stopped || client === undefined) return false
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
      ownership.recordRetirement(declaration)
    }
    if (stopped) return false
    return ownership.forget(contextId, declaration)
  }


  return {
    ready: () => ready,
    ownershipForSource: (directoryName) => {
      const declaration = ownership.forSourceName(directoryName)
      return declaration === undefined
        ? undefined
        : { contextId: declaration.contextId }
    },
    ownershipClaims: () =>
      [...ownership.values()]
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
      const sourceOwner = ownership.forSourceName(input.directoryName)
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
      const previous = ownership.get(input.contextId)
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
      const declaration = ownership.get(input.contextId)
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
        await ownership.confirm({
          contextId: input.contextId,
          machineId: machine.id,
          sourceDirectory: input.directory,
          sourceName: input.directoryName,
          fingerprint: input.fingerprint,
          transferDigest,
        })
      } else {
        await ownership.persist()
      }
      if (stopped) return
      pruneViewSources(machine.id, input.contextId)
    }, async () => {}),
    reconcileSources: (directoryNames) => admit(async () => {
      await ready
      if (stopped) return
      const present = new Set(directoryNames)
      const removed = [...ownership.values()].filter(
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
    releaseContext: (contextId) => admit(async () => {
      await ready
      const declaration = ownership.get(contextId)
      if (declaration === undefined) throw notHeld(contextId)
      const live = options.merger.liveSessions(
        contextId,
        declaration.machine.id,
      )
      if (live > 0) throw sessionsStillLive(contextId, declaration.host, live)
      /* Told first, forgotten second: a machine that answers stops running
         the context, and one that cannot be reached is exactly the case
         this verb exists for — the pin goes either way. */
      if (await retireContext(contextId)) return
      if (stopped) throw notHeld(contextId)
      await ownership.forget(contextId, declaration)
    }, async () => {
      throw notHeld(contextId)
    }),
    setReloadFailure: (contextId, detail) => {
      if (stopped) return
      const declaration = ownership.get(contextId)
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
            ? ownership.get(contextId)?.machine.id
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
      const declaration = ownership.get(contextId)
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
          : await ownership.confirm(generation)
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
      if (confirmed && ownership.isCurrentGeneration(generation)) {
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
      const machineId = ownership.get(contextId)?.machine.id
      return machineId === undefined
        ? undefined
        : machines.get(machineId)?.supervisor.currentClient()
    },
    clientForMachine: (machineId) =>
      machines.get(machineId)?.supervisor.currentClient(),
    machineForContext: (contextId) => ownership.get(contextId)?.machine.id,
    terminalForContext: (contextId) => {
      return ownership.get(contextId)?.terminalId
    },
    machineIds: () =>
      [
        ...new Set([
          ...machines.keys(),
          ...[...ownership.values()].map(({ machine }) => machine.id),
        ]),
      ].sort((left, right) => left.localeCompare(right)),
    wrapAttach: (machineId, command) => {
      const machine = machines.get(machineId)?.machine
      if (machine === undefined) {
        throw new MachineUnavailable({ machineId })
      }
      return machine.wrapAttach(command)
    },
    views: {
      get: (contextId, fingerprint) => {
        if (options.merger.contextIsAmbiguous(contextId)) return undefined
        const machineId = ownership.get(contextId)?.machine.id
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
        const supervisorStops = [...machines.entries()]
          .sort(([left], [right]) => left.localeCompare(right))
          .map(([, { supervisor }]) =>
            settleShutdown(() => supervisor.stop()),
          )
        const gatewayStopping = settleShutdown(() => options.gateway.stop())
        const supervisorOutcomes = await Promise.all(supervisorStops)
        await ready.catch(() => undefined)
        await Promise.allSettled([...activeOperations])
        await ownership.drain()
        try {
          const outcome = await gatewayStopping
          throwShutdownFailures(
            [...supervisorOutcomes, outcome],
            "Remote context shutdown failed.",
          )
        } finally {
          viewSources.clear()
        }
      })()
      return stopping
    },
  }
}
