/** Local discovery delegated to the machine daemon that will actually host it. */

import { Effect } from "effect"
import { createHash } from "node:crypto"
import { lstat } from "node:fs/promises"
import { basename, dirname, join } from "node:path"
import type { DaemonRuntime } from "../runtime/daemon-runtime"
import type { DaemonChannelClient } from "../transport/daemon-channel-client"
import { createDaemonChannelClient } from "../transport/daemon-channel-client"
import type { ViewStore } from "../contexts/context-view-store"
import {
  decodeLinuxArtifactDescriptor,
  LINUX_ARTIFACT_DESCRIPTOR_MAX_BYTES,
  LINUX_DAEMON_BUNDLE_MAX_BYTES,
  LINUX_PHONE_PROBE_BUNDLE_MAX_BYTES,
  LINUX_RUNTIME_ARCHIVE_MAX_BYTES,
  type LinuxArtifactDescriptor,
} from "./artifact-generation"
import {
  ContextSourceFailure,
  type ContextTransferFile,
  type ContextTransferSnapshot,
} from "../contexts/context-discovery"
import { digestEncodedContextTransferFiles } from "../contexts/context-transfer"
import { downgradeChoiceFor } from "./remote-downgrade-choice"
import {
  createRemoteDaemonProvisioner,
  type BuildSkew,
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
  type RemoteContextOwnership,
} from "./remote-ownership"
import {
  createRemoteMachineSupervisor,
  type RemoteMachineSupervisor,
} from "./remote-machine-supervisor"
import { readStableRegularFile } from "../state/stable-regular-file"
import type { AttachCommand } from "../../../../packages/tend/src/index"
import { hasExactKeys, isRecord, TEND_BUILD_ID } from "../../../../packages/protocol/src/wire-vocabulary"

import { createRemoteContextOwnership } from "./remote-context-ownership"
import { publicationHash, type PublicationProvision } from "./remote-source-publication-protocol"
import type {
  HostedContext,
  RemoteActivationGeneration,
  RemoteContextInput,
  RemoteDeclaration,
  RemoteMachineGateway,
  RemoteMachineHandle,
} from "./remote-context-types"
export type {
  RemoteContextInput,
  RemoteMachineGateway,
  RemoteMachineHandle,
} from "./remote-context-types"
import { report as defaultReport } from "../runtime/report"
import type { HeartbeatPolicy, RearmReason } from "../../../../packages/protocol/src/connection-state"
import { uploadDeadlineMs } from "../../../../packages/protocol/src/request-limits"
import { gatewayDocumentAt, type GatewayDocument, type HomeGrantLease, type PhoneGrantConvergence } from "../phone/phone-gateway"
import { createHomeGrantCapabilities } from "./home-grant-capabilities"
import { createHomeMachineGrantSync } from "./home-machine-grant-sync"
import { machineGrantProjectionOf } from "./machine-device-grants"
import type { MachineGrantAuthority } from "./machine-grant-authority"
import { machineEndpointLedgerPath, openMachineEndpointLedger } from "./machine-endpoint-ledger"
import { createManagedClientAdmission, type ManagedClientFence } from "./managed-client-admission"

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

/** The separate phone-only artifact rides beside the packaged daemon bundle.
 * Its descriptor fact controls whether it exists and which exact bytes may be
 * carried; older two-artifact packages continue without a phone probe. */
export const createPackagedPhoneProbeBundleReader = (
  readDescriptor: () => Promise<LinuxArtifactDescriptor>,
  linuxDaemonBundlePath: string,
): (() => Promise<Uint8Array<ArrayBuffer> | undefined>) => {
  const path = join(dirname(linuxDaemonBundlePath), "tend-phone-probe-linux-x64.mjs")
  const read = sharedPackagedBytesReader(path, LINUX_PHONE_PROBE_BUNDLE_MAX_BYTES)
  let reading: Promise<Uint8Array<ArrayBuffer> | undefined> | undefined
  return () => (reading ??= readDescriptor().then(async descriptor => {
    const expected = descriptor.phoneProbeBundle
    if (expected === undefined) return undefined
    if (basename(linuxDaemonBundlePath) !== "tend-daemon-linux-x64.mjs") throw packagedArtifactRefused()
    const bytes = await read()
    if (bytes.byteLength !== expected.bytes || createHash("sha256").update(bytes).digest("hex") !== expected.sha256) throw packagedArtifactRefused()
    return bytes
  }).catch(() => { throw packagedArtifactRefused() }))
}

/** Production gateway: identity, ControlMaster, carried daemon and tunneled
 * client collapse behind the public Machine-shaped boundary. */
export type ManagedSshMachinePhonePorts = Readonly<{
  fenceManagedClient(machineId: string): Promise<ManagedClientFence>
  releaseManagedClient(machineId: string, token: ManagedClientFence): void
  setHomeGrantLease(lease: HomeGrantLease | undefined): void
  withHomeGrantLease: HomeGrantLease
}>

export const createSshMachineGateway = (options: {
  readonly runtime: DaemonRuntime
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
  readonly heartbeat?: HeartbeatPolicy
  /** The reading daemon's state directory: where a person writes a
   *  machine's downgrade choice (CS-04). Without it no downgrade can be
   *  chosen and the skew sentence says so. */
  readonly stateDirectory?: string
}): RemoteMachineGateway & PhoneGrantConvergence & ManagedSshMachinePhonePorts => {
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
  const readOptionalPhoneProbeBundle = createPackagedPhoneProbeBundleReader(
    readArtifactDescriptor, options.linuxDaemonBundlePath,
  )

  const machines = new Map<
    string,
    {
      readonly handle: RemoteMachineHandle
      readonly provisioner: RemoteDaemonProvisioner
      readonly grantSync: () => ReturnType<typeof createHomeMachineGrantSync> | undefined
      readonly admission: ReturnType<typeof createManagedClientAdmission>
      readonly retireClient: () => void
    }
  >()
  let stopped = false
  let shutdownDrain: Promise<void> | undefined
  const scope = options.runtime.scope("services").child(beginShutdown)
  const resolutions = scope.child()
  let provisionerStops: Promise<ShutdownOutcome[]> | undefined
  let grantCapabilities: Promise<Awaited<ReturnType<typeof createHomeGrantCapabilities>>> | undefined
  let grantStore: Awaited<ReturnType<typeof createHomeGrantCapabilities>> | undefined
  let grantInstallationId: string | undefined
  let enrolledAtBoot: readonly string[] = []
  let homeGrantLease: HomeGrantLease | undefined
  let enrolledRead: Promise<readonly string[]> | undefined
  const prepare = async (installationId: string): Promise<void> => {
    if (options.stateDirectory === undefined || options.remoteRoot !== undefined) return
    if (grantInstallationId !== undefined && grantInstallationId !== installationId) throw new Error("The home grant installation changed.")
    grantInstallationId = installationId
    grantCapabilities ??= createHomeGrantCapabilities({ scope, stateDirectory: options.stateDirectory, installationId })
    grantStore = await grantCapabilities
    /* A previously enrolled endpoint may predate this grant capability
     * ledger. Its old verifier is still a revoke obligation, even when no
     * managed channel can currently contact it. */
    enrolledRead ??= openMachineEndpointLedger({ stateDirectory: options.stateDirectory, installationId })
      .then(endpoints => endpoints.entries().filter(entry => entry.enrolled).map(entry => entry.machineId))
    enrolledAtBoot = await enrolledRead
  }
  const grantStatus = (home: GatewayDocument): NonNullable<ReturnType<PhoneGrantConvergence["status"]>> => {
    if (home.home === undefined || grantInstallationId !== home.home.id || grantStore === undefined) {
      throw new Error("The home grant ledger is not ready.")
    }
    const machineIds = [...new Set([...grantStore.machineIds(), ...enrolledAtBoot])].sort()
    return { revision: home.grantRevision ?? 0,
      machines: machineIds.map(machineId => ({ machineId,
        state: grantStore!.pendingFor(machineGrantProjectionOf(home, machineId, grantInstallationId!)) ? "pending" as const : "confirmed" as const,
      })),
    }
  }
  const changed = (): void => {
    for (const { grantSync } of machines.values()) {
      const sync = grantSync()
      if (sync === undefined) continue
      void sync.synchronize().then(outcome => {
        if (outcome.state === "pending") defaultReport(`[tend] device grants remain pending at revision ${outcome.revision}.`)
      }).catch(error => defaultReport("[tend] device grants could not be reconciled:", error))
    }
  }
  const grantAuthorityFor = async (machineId: string): Promise<{ authority: MachineGrantAuthority; token: string } | undefined> => {
    if (options.stateDirectory === undefined || options.remoteRoot !== undefined) return undefined
    const home = (await gatewayDocumentAt(options.stateDirectory).load()).home
    if (home === undefined) return undefined
    await prepare(home.id)
    const owner = grantStore!
    const token = await owner.getOrCreate(machineId)
    return { token, authority: { version: 1, machineId, installationId: home.id, capabilityDigest: owner.digest(token) } }
  }
  /** The home can restart after the durable pending mark and lose its
   * in-memory client fence. Check the standing owner ledger before every
   * deployment, while the activation-side fence joins a concurrent deploy
   * before it can publish its marker. */
  const phoneActivationPending = async (machineId: string): Promise<boolean> => {
    if (options.stateDirectory === undefined || options.remoteRoot !== undefined) return false
    const home = (await gatewayDocumentAt(options.stateDirectory).load()).home
    if (home === undefined) {
      /* A missing home identity cannot identify which installation owns a
       * standing endpoint directory. Treat any such directory as pending
       * custody until a trusted recovery restores the authority. */
      try { await lstat(dirname(machineEndpointLedgerPath(options.stateDirectory))); return true }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return false
        throw error
      }
    }
    const ledger = await openMachineEndpointLedger({ stateDirectory: options.stateDirectory, installationId: home.id })
    return ledger.entries().some(entry => entry.machineId === machineId && entry.phoneActivationPending === true)
  }
  function stopProvisioners() {
    if (provisionerStops !== undefined) return provisionerStops
    const completion = Promise.withResolvers<ShutdownOutcome[]>()
    provisionerStops = completion.promise
    void Promise.all([...machines.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([, { provisioner }]) => settleShutdown(() => provisioner.stop())))
      .then(completion.resolve, completion.reject)
    return provisionerStops
  }

  const pool = createSshConnectionPool({
    scope,
    beforeStop: async () => { await stopProvisioners() },
    runner: options.runner ?? createBunSshProcessRunner(),
    ...(options.uid === undefined ? {} : { uid: options.uid }),
    ...(options.runtimeDirectory === undefined
      ? {}
      : { runtimeDirectory: options.runtimeDirectory }),
    ...(options.sleep === undefined ? {} : { sleep: options.sleep }),
    ...(options.heartbeat === undefined ? {} : { heartbeat: options.heartbeat }),
    onState: options.onState,
  })

  // The scope memoizes its closing Promise before running this admission
  // callback, so every explicit or root-driven stop observes the same one.
  function stop(): Promise<void> {
    return scope.close()
  }

  function beginShutdown(): void {
    const completion = Promise.withResolvers<void>()
    shutdownDrain = completion.promise
    void shutdownDrain.catch(() => undefined)
    stopped = true
    const resolving = settleShutdown(() => resolutions.close())
    const provisioners = stopProvisioners()
    void (async () => {
      const provisionerOutcomes = await provisioners
      // Pool cancellation releases connection-owned calls before we join
      // lookup producers. Provisioners must relinquish that custody first.
      const poolOutcome = await settleShutdown(() => pool.stop())
      const resolverOutcome = await resolving
      throwShutdownFailures(
        [...provisionerOutcomes, poolOutcome, resolverOutcome],
        "Remote machine shutdown failed.",
      )
    })().then(completion.resolve, completion.reject)
  }
  scope.own(() => shutdownDrain!)

  const unavailable = (machine: string): Error =>
    new MachineUnavailable({ machineId: machine })

  const resolve = async (host: string): Promise<RemoteMachineHandle> => {
    const connection = await pool.connection(host)
    if (stopped) throw unavailable(connection.id)
    const existing = machines.get(connection.id)
    if (existing !== undefined) return existing.handle
    const admission = createManagedClientAdmission({ scope, machineId: connection.id })
    const localSocketPath = connection.controlPath.replace(/\.ctl$/, ".sock")
    const provisioner = createRemoteDaemonProvisioner({
      scope,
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
      readPhoneProbeBundle: async () => {
        const bytes = await readOptionalPhoneProbeBundle()
        if (bytes === undefined) throw packagedArtifactRefused()
        return bytes
      },
      managedFresh: options.remoteRoot === undefined,
      readHomeGrantAuthority: async () => (await grantAuthorityFor(connection.id))?.authority,
      ...(options.sleep === undefined ? {} : { sleep: options.sleep }),
      label: host,
      ...(options.stateDirectory === undefined
        ? {}
        : { downgradeChoice: downgradeChoiceFor(options.stateDirectory, connection.id) }),
    })
    let client: DaemonChannelClient | undefined
    let grantSync: ReturnType<typeof createHomeMachineGrantSync> | undefined
    let skew: BuildSkew | undefined
    const machine: RemoteMachineHandle = {
      id: connection.id,
      label: host,
      skew: () => skew,
      deployDaemon: async () => {
        let pending: boolean
        try { pending = await phoneActivationPending(connection.id) }
        catch (error) {
          client = undefined
          grantSync = undefined
          await admission.fence()
          throw error
        }
        if (pending) {
          client = undefined
          grantSync = undefined
          await admission.fence()
          throw new Error("The managed machine has a pending phone activation.")
        }
        let channel: Awaited<ReturnType<typeof provisioner.deploy>>
        try {
          channel = await admission.runForward(() => provisioner.deploy())
          skew = channel.skew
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
          defaultReport(
            `[tend] deploying the daemon to "${connection.id}" failed:\n${lines.join("\n")}`,
          )
          throw error
        }
        client ??= admission.issue(createDaemonChannelClient({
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
                      .catch((error: unknown) => defaultReport(
                        `[tend] the transport of "${connection.id}" could not be invalidated after a failure:`, error))
                  },
                },
              }),
        }))
        if (grantSync === undefined && options.stateDirectory !== undefined) {
          const grant = await grantAuthorityFor(connection.id)
          if (grant !== undefined) {
            const stateDirectory = options.stateDirectory
            const connectedClient = client
            grantSync = createHomeMachineGrantSync({
              projection: async () => machineGrantProjectionOf(
                await gatewayDocumentAt(stateDirectory).load(), connection.id, grant.authority.installationId),
              send: projection => connectedClient.replaceMachineGrants!(projection, grant.token),
              status: () => connectedClient.readMachineGrantStatus!(grant.token),
              onConverged: async (projection, receipt) => {
                if (!await grantStore!.acknowledge(projection, receipt)) throw new Error("The machine grant acknowledgment was refused.")
              },
            })
          }
        }
        if (grantSync !== undefined) void grantSync.onReconnect().then(outcome => {
          if (outcome.state === "pending") defaultReport(`[tend] device grants for "${connection.id}" remain pending at revision ${outcome.revision}.`)
        }).catch(error => defaultReport(`[tend] device grants for "${connection.id}" could not be reconciled:`, error))
        return client
      },
      wrapAttach: (command) => connection.wrapAttach(command),
    }
    machines.set(connection.id, { handle: machine, provisioner, grantSync: () => grantSync, admission,
      retireClient: () => { client = undefined; grantSync = undefined } })
    return machine
  }

  return {
    prepare,
    status: grantStatus,
    changed,
    fenceManagedClient: async machineId => {
      const managed = machines.get(machineId)
      if (managed === undefined) throw new Error("The managed machine client is unavailable for fencing.")
      managed.retireClient()
      return managed.admission.fence()
    },
    releaseManagedClient: (machineId, token) => {
      const managed = machines.get(machineId)
      if (managed === undefined) throw new Error("The managed machine client is unavailable for release.")
      managed.admission.release(token)
    },
    setHomeGrantLease: lease => {
      if (stopped || !scope.accepting) throw new Error("The home grant lease is unavailable after shutdown.")
      if (lease !== undefined && (options.stateDirectory === undefined || options.remoteRoot !== undefined)) {
        throw new Error("The home grant lease is unavailable for this machine gateway.")
      }
      if (lease !== undefined && homeGrantLease !== undefined && homeGrantLease !== lease) {
        throw new Error("A different home grant lease is already installed.")
      }
      homeGrantLease = lease
    },
    withHomeGrantLease: async (expected, publish) => {
      if (stopped || !scope.accepting) throw new Error("The home grant lease is unavailable after shutdown.")
      const lease = homeGrantLease
      if (lease === undefined || options.stateDirectory === undefined || options.remoteRoot !== undefined) {
        throw new Error("The home grant lease is unavailable while phone access is off.")
      }
      const standing = await gatewayDocumentAt(options.stateDirectory).load()
      if (!standing.enabled || expected.enabled !== true || standing.home?.id !== expected.home?.id ||
          standing.home?.secret !== expected.home?.secret) {
        throw new Error("The home grant lease is unavailable while phone access is off.")
      }
      return lease(expected, publish)
    },
    resolve: (host) => {
      if (!scope.accepting) return Promise.reject(unavailable(host))
      const reply = Promise.withResolvers<RemoteMachineHandle>()
      void reply.promise.catch(() => undefined)
      // Register before entering the pool. Public refusal is prompt, while the
      // uninterruptible producer retains the actual lookup through settlement.
      resolutions.runFork(Effect.promise(async () => {
        try { reply.resolve(await resolve(host)) }
        catch (error) { reply.reject(error) }
      }).pipe(Effect.uninterruptible), () => reply.reject(unavailable(host)))
      return reply.promise
    },
    stop,
  }
}


export type RemoteContextCoordinator = {
  ready(): Promise<void>
  ownershipForSource(directoryName: string):
    | { readonly contextId: string }
    | undefined
  publicationOwnershipForSource(directoryName: string): { contextId: string; sourceDirectory: string; machineId: string; fingerprint: string } | undefined
  /** Confirm remote retirement while retaining the existing ledger's recovery custody. */
  retirePublication(contextId: string): Promise<void>
  ownershipClaims(): readonly {
    readonly contextId: string
    readonly sourceName: string
    readonly host: string
  }[]
  syncContext(input: RemoteContextInput, beforeSync?: () => Promise<void | boolean>): Promise<void>
  reconcileSources(
    directoryNames: readonly string[],
    localSources?: readonly { sourceName: string; contextId: string }[],
  ): Promise<void>
  /** Retain the remote machine's last-good sessions as history while a local
   * profile activates the same context id. Never contacts the remote host. */
  suspendContext(contextId: string): Promise<void>
  /** Retire the hosting activation before local discovery forgets it. False
   *  keeps the declaration eligible for the next reconciliation attempt. */
  removeContext(contextId: string): Promise<boolean>
  /** The user's hand on the ledger: drop this context's pin so the next
   *  load honors its definition again. A reachable machine is retired
   *  first; an unreachable one — the case this exists for — loses the pin
   *  anyway. Refuses while the pinned machine still reports live sessions. */
  releaseContext(contextId: string): Promise<void>
  setReloadFailure(contextId: string, detail: string | null): void
  /** Start every machine's redial over from its first rung — a wake from
   *  sleep or a network-path change, told by the shell. */
  rearm(reason: RearmReason): void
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
  publicationReceipt(contextId: string, fingerprint: string, invocationId: string): Promise<{
    fingerprint: string; revision: number; machine: string; viewStatus: "absent" | "built" | "failed"
  }>
  clientForContext(contextId: string): DaemonChannelClient | undefined
  clientForMachine(machineId: string): DaemonChannelClient | undefined
  connectForMachine(machineId: string): Promise<DaemonChannelClient | undefined>
  machineForContext(contextId: string): string | undefined
  terminalForContext(contextId: string): string | undefined
  machineIds(): string[]
  withPublicationAuthorityGate<Result>(machineId: string, run: (references: readonly { contextId: string; generation: string }[]) => Promise<Result>): Promise<Result>
  publicationAuthorityReferenceDigest(machineId: string): string
  wrapAttach(machineId: string, command: AttachCommand): AttachCommand
  views: ViewStore
  stop(): Promise<void>
}

/* A source transfer is a body-sized upload, not a control command: the
   carried tree rides the upload deadline the provisioner's artifacts use. */
const transferBytes = (files: readonly ContextTransferFile[]): number =>
  files.reduce((total, file) => total + Buffer.byteLength(file.path) + file.contents.length, 0)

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
  readonly runtime: DaemonRuntime
  readonly gateway: RemoteMachineGateway
  readonly merger: SnapshotMerger
  readonly collectSnapshot?: (
    directory: string,
  ) => Promise<ContextTransferSnapshot>
  readonly collectFiles?: (directory: string) => Promise<ContextTransferFile[]>
  readonly stateDirectory?: string
  readonly issuePublication?: (machineId: string, contextId: string, generation: string) => Promise<PublicationProvision>
  readonly openOwnershipLedger?: typeof openRemoteOwnershipLedger
  readonly sleep?: (
    milliseconds: number,
    signal?: AbortSignal,
  ) => Promise<void>
  readonly onLinkUp?: () => void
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
  /* Source discovery can be paused before it owns a declaration. A local
   * handoff invalidates that admission synchronously, so it cannot later
   * publish a fresh remote claim when its bytes or machine lookup arrive. */
  const sourceIntents = new Map<string, number>()
  let stopped = false
  let shutdownDrain: Promise<void> | undefined
  const readyCompletion = Promise.withResolvers<void>()
  const ready = readyCompletion.promise
  void ready.catch(() => undefined)
  const scope = options.runtime.scope("services").child(beginShutdown)
  const operations = scope.child()
  let publicationAuthorityGated = false
  let admittedOperations = 0

  // The scope memoizes its closing Promise before running this admission
  // callback, so every explicit or root-driven stop observes the same one.
  function stop(): Promise<void> {
    return scope.close()
  }

  function beginShutdown(): void {
    const completion = Promise.withResolvers<void>()
    shutdownDrain = completion.promise
    void shutdownDrain.catch(() => undefined)
    stopped = true
    const supervisorStops = [...machines.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([, { supervisor }]) => settleShutdown(() => supervisor.stop()))
    const gatewayStopping = settleShutdown(() => options.gateway.stop())
    void (async () => {
      const supervisorOutcomes = await Promise.all(supervisorStops)
      const producers = await settleShutdown(async () => {
        await ready.catch(() => undefined)
        await operations.close()
      })
      const ledger = await settleShutdown(() => ownership.close())
      const gateway = await gatewayStopping
      viewSources.clear()
      throwShutdownFailures([...supervisorOutcomes, gateway, producers, ledger], "Remote context shutdown failed.")
    })().then(completion.resolve, completion.reject)
  }
  scope.own(() => shutdownDrain!)

  const admit = <T>(
    operation: (signal: AbortSignal) => Promise<T>,
    afterStop: () => Promise<T>,
    authorityOperation = false,
  ): Promise<T> => {
    if (!scope.accepting) return afterStop()
    if (publicationAuthorityGated && !authorityOperation) return Promise.reject(new Error("Publication authority reconciliation is busy; retry."))
    admittedOperations += 1
    const controller = new AbortController()
    const reply = Promise.withResolvers<T>()
    void reply.promise.catch(() => undefined)
    // The child is registered before the foreign call. Cancellation starts
    // synchronously, but its actual Promise remains owned through settlement.
    operations.runFork(Effect.promise(async () => {
      try { reply.resolve(await operation(controller.signal)) }
      catch (error) { reply.reject(error) }
      finally { admittedOperations -= 1 }
    }).pipe(Effect.uninterruptible), () => controller.abort())
    return reply.promise
  }

  const ownership = createRemoteContextOwnership({
    scope,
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
      runtime: options.runtime,
      machine: {
        id: machine.id,
        deployDaemon: async () => {
          const client = await machine.deployDaemon()
          /* The skew a deployment adopted is the machine's visible fact
             from here on (CS-04): the frame names it while reconnecting. */
          snapshots.setSkew(machine.skew?.() ?? null)
          return client
        },
      },
      snapshots,
      ...(options.onLinkUp === undefined ? {} : { onLinkUp: options.onLinkUp }),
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

  const supervisorForSuspended = (entry: RemoteContextOwnership) => {
    const existing = machines.get(entry.machineId)
    if (existing !== undefined) return existing
    let resolved: RemoteMachineHandle | undefined
    return supervisorFor({
      id: entry.machineId,
      label: entry.host,
      deployDaemon: async () => {
        const machine = resolved ?? await options.gateway.resolve(entry.machineId)
        if (stopped) throw new MachineUnavailable({ machineId: entry.machineId })
        if (machine.id !== entry.machineId) rejectDuplicateSource()
        resolved = machine
        return machine.deployDaemon()
      },
      skew: () => resolved?.skew?.(),
      wrapAttach: command => {
        if (resolved === undefined) throw new MachineUnavailable({ machineId: entry.machineId })
        return resolved.wrapAttach(command)
      },
    })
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
    current: () => boolean = () => true,
  ): Promise<{
    machine: RemoteMachineHandle
    client: DaemonChannelClient
    snapshots: RemoteSnapshotMachine
    declaration: RemoteDeclaration
  } | undefined> => {
    const machine =
      resolvedMachine ?? (await options.gateway.resolve(input.host))
    if (stopped || !current()) return undefined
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
    if (declaration === undefined || !current()) return undefined
    if (stopped) return undefined
    /* The boot restore names a machine by its canonical id — the only
       durable spelling — so the merger may still be wearing it as the
       label. The declaration's host is the human name; now that the
       declaration durably stands, hand it over — the merger keeps the
       friendlier of the two. */
    options.merger.machine(machine.id, input.host)
    const client = await running.supervisor.connect()
    if (stopped || client === undefined) return undefined
    return { machine, client, snapshots, declaration }
  }

  const removalFingerprint = (
    contextId: string,
    fingerprint: string,
  ): string =>
    new Bun.CryptoHasher("sha256")
      .update(`removed\0${contextId}\0${fingerprint}`)
      .digest("hex")

  const retireContext = async (contextId: string, signal: AbortSignal, retain = false): Promise<boolean> => {
    if (stopped) return false
    const declaration = ownership.get(contextId)
    const retained = ownership.suspended(contextId)
    const generation = declaration ?? retained
    if (generation === undefined) return true
    const current = () => declaration === undefined
      ? ownership.suspended(contextId) === retained
      : ownership.get(contextId) === declaration
    const managed = declaration === undefined
      ? supervisorForSuspended(retained!)
      : supervisorFor(declaration.machine)
    const hosted = contexts.get(contextId)
    if (!ownership.wasRetired(generation)) {
      const client = hosted?.client ?? (await managed.supervisor.connect())
      if (stopped || !current() || client === undefined) return false
      const fingerprint = removalFingerprint(
        contextId,
        hosted?.activeFingerprint ?? hosted?.fingerprint ?? generation.fingerprint,
      )
      const transferDigest = digestEncodedContextTransferFiles([])
      try {
        decodeSync(
          await client.rpc("host.sync", {
            machineId: managed.machine.id,
            contextId,
            fingerprint,
            transferDigest,
            removed: true,
          }, { signal }),
          fingerprint,
          transferDigest,
        )
        if (stopped || !current()) return false
        decodeActivation(
          await client.rpc("host.activate", {
            machineId: managed.machine.id,
            contextId,
            fingerprint,
            transferDigest,
          }, { signal }),
          fingerprint,
          transferDigest,
        )
      } catch (error) {
        if (stopped || !current()) return false
        if (!isUnavailable(managed.machine.id, error)) throw error
        managed.snapshots.setState("reconnecting")
        return false
      }
      ownership.recordRetirement(generation)
    }
    if (stopped || !current()) return false
    if (retain) {
      if (declaration !== undefined) {
        const suspended = await ownership.suspend(contextId)
        if (stopped || suspended !== declaration) return false
        contexts.delete(contextId)
        suspended.snapshots.suspendContext(contextId)
        pruneViewSources(managed.machine.id, contextId)
        const retained = ownership.suspended(contextId)
        if (retained) ownership.recordRetirement(retained)
      }
      return true
    }
    if (declaration !== undefined) return ownership.forget(contextId, declaration)
    const forgotten = await ownership.forgetSuspended(contextId, retained!)
    if (forgotten) pruneViewSources(managed.machine.id, contextId)
    return forgotten
  }


  void ownership.ready().then(() => {
    if (stopped) return
    // Restored ownership must reconcile the carried daemon build even when
    // changed context source is waiting for an explicit reload. Connectivity
    // runs in the background; it does not activate authored code or gate ready.
    const reportConnect = (machineId: string) => (error: unknown) =>
      defaultReport(`[tend] the machine "${machineId}" could not be reached at boot:`, error instanceof Error ? error.message : error)
    for (const declaration of ownership.values()) {
      void supervisorFor(declaration.machine).supervisor.connect().catch(reportConnect(declaration.machine.id))
    }
    for (const entry of ownership.suspendedValues()) {
      // Restoration owns the machine immediately, but connectivity never gates
      // local readiness or grants the suspended context an active declaration.
      void supervisorForSuspended(entry).supervisor.connect().catch(reportConnect(entry.machineId))
    }
  }).then(readyCompletion.resolve, readyCompletion.reject)

  const publicationReferences = (machineId: string) => {
    const references = new Map<string, { contextId: string; generation: string }>()
    for (const declaration of ownership.values()) if (declaration.machine.id === machineId) references.set(`${declaration.contextId}:${declaration.fingerprint}`, { contextId: declaration.contextId, generation: declaration.fingerprint })
    for (const retained of ownership.suspendedValues()) if (retained.machineId === machineId) references.set(`${retained.contextId}:${retained.fingerprint}`, { contextId: retained.contextId, generation: retained.fingerprint })
    for (const hosted of contexts.values()) if (hosted.machine.id === machineId) {
      references.set(`${hosted.contextId}:${hosted.syncedFingerprint}`, { contextId: hosted.contextId, generation: hosted.syncedFingerprint })
      if (hosted.activeFingerprint) references.set(`${hosted.contextId}:${hosted.activeFingerprint}`, { contextId: hosted.contextId, generation: hosted.activeFingerprint })
    }
    return [...references.values()]
  }
  return {
    ready: () => ready,
    ownershipForSource: (directoryName) => {
      const declaration = ownership.forSourceName(directoryName)
      return declaration === undefined
        ? undefined
        : { contextId: declaration.contextId }
    },
    publicationOwnershipForSource: directoryName => {
      const active = ownership.forSourceName(directoryName), retained = ownership.suspendedForSourceName(directoryName)
      return active ? { contextId: active.contextId, sourceDirectory: active.directory, machineId: active.machine.id, fingerprint: active.fingerprint }
        : retained ? { contextId: retained.contextId, sourceDirectory: retained.sourceDirectory, machineId: retained.machineId, fingerprint: retained.fingerprint } : undefined
    },
    retirePublication: contextId => {
      sourceIntents.set(contextId, (sourceIntents.get(contextId) ?? 0) + 1)
      return admit(async signal => { if (!(await retireContext(contextId, signal, true))) throw new Error("The publication's previous execution host is not retired yet.") },
        async () => { throw new Error("Remote publication retirement is shutting down.") })
    },
    ownershipClaims: () =>
      [...ownership.values()]
        .map((declaration) => ({
          contextId: declaration.contextId,
          sourceName: declaration.directoryName,
          host: declaration.host,
        }))
        .sort(
          (left, right) =>
            left.contextId.localeCompare(right.contextId) ||
            left.sourceName.localeCompare(right.sourceName),
        ),
    syncContext: (input, beforeSync) => {
      const intent = sourceIntents.get(input.contextId) ?? 0
      const current = () => (sourceIntents.get(input.contextId) ?? 0) === intent
      return admit(async signal => {
      await ready
      if (stopped || !current()) return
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
        throw new ContextSourceFailure("The hosted context transfer was refused.")
      }
      if (!current()) return
      if (await beforeSync?.() === false) return
      if (stopped || !current()) return
      const sourceOwner = ownership.forSourceName(input.directoryName)
      if (
        sourceOwner !== undefined &&
        sourceOwner.contextId !== input.contextId
      ) {
        if (sourceOwner.directory !== input.directory) {
          rejectDuplicateSource()
        }
        if (!(await retireContext(sourceOwner.contextId, signal))) return
      }
      const retainedSource = ownership.suspendedForSourceName(input.directoryName)
      if (retainedSource !== undefined && retainedSource.contextId !== input.contextId) {
        if (retainedSource.sourceDirectory !== input.directory) rejectDuplicateSource()
        if (!(await retireContext(retainedSource.contextId, signal))) return
      }
      const candidateMachine = await options.gateway.resolve(input.host)
      if (stopped || !current()) return
      let publication: PublicationProvision | undefined
      try { publication = await options.issuePublication?.(candidateMachine.id, input.contextId, input.fingerprint) }
      catch (error) {
        if (!(error instanceof Error) || !error.message.startsWith("Publication permissions are full while recovery waits for ")) throw error
        // Establish the trusted managed channel after a full-authority refusal.
        // The relay can register and retire old grants before the exact sync is
        // retried, without publishing an ownership declaration for an ungranted
        // generation.
        await supervisorFor(candidateMachine).supervisor.connect()
        throw error
      }
      if (stopped || !current()) return
      const retained = ownership.suspended(input.contextId)
      if (retained !== undefined && (
        retained.machineId !== candidateMachine.id ||
        retained.sourceDirectory !== input.directory ||
        retained.sourceName !== input.directoryName
      )) {
        if (!(await retireContext(input.contextId, signal))) return
        if (stopped || !current()) return
      }
      const existing = contexts.get(input.contextId)
      const previous = ownership.get(input.contextId)
      const ownershipOnlyMove =
        previous?.confirmed === true &&
        previous.fingerprint === input.fingerprint &&
        previous.machine.id === candidateMachine.id &&
        (previous.directory !== input.directory ||
          previous.directoryName !== input.directoryName)
      if (ownershipOnlyMove) {
        const resolved = await resolveMachine(input, candidateMachine, current)
        if (stopped) return
        if (
          resolved !== undefined &&
          existing !== undefined &&
          ownership.get(input.contextId) === resolved.declaration
        ) {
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
        const resolved = await resolveMachine(input, candidateMachine, current)
        if (stopped || resolved === undefined) return
        try {
          decodeActivation(
            await resolved.client.rpc("host.activate", {
              machineId: resolved.machine.id,
              contextId: input.contextId,
              fingerprint: input.fingerprint,
              transferDigest,
              ...(publication === undefined ? {} : { publication }),
            }, { signal }),
            input.fingerprint,
            transferDigest,
          )
          if (stopped) return
          if (ownership.get(input.contextId) !== resolved.declaration) return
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
        !(await retireContext(input.contextId, signal))
      ) {
        return
      }
      if (stopped) return
      const resolved = await resolveMachine(input, candidateMachine, current)
      if (resolved === undefined) return
      const { machine, client, snapshots, declaration } = resolved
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
            ...(input.source === undefined ? {} : { source: input.source }),
            ...(input.history === undefined ? {} : { history: input.history }),
          }, { signal, deadlineMs: uploadDeadlineMs(transferBytes(files)) }),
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
      if (ownership.get(input.contextId) !== declaration) return
      if (stopped) return
      const hosted: HostedContext = {
        ...input,
        machine,
        client,
        syncedFingerprint: sync.fingerprint,
        transferDigest: sync.transferDigest,
        activeFingerprint: sync.activeFingerprint,
      }
      let activated:
        | {
            fingerprint: string
            transferDigest: string
            revision: number
          }
        | undefined
      /* The host already runs this exact generation but its receipt never
         reached the ledger — a `host.activate` answer lost on a channel
         drop (live-observed 2026-09-10: "outdated" chips a reload alone
         could clear). Asking again is idempotent: the host answers its
         active generation with the same proof, so the receipt is recovered
         here rather than left to a person's reload. */
      const recoveringReceipt =
        sync.activeFingerprint === input.fingerprint &&
        declaration?.confirmed !== true
      if (sync.activeFingerprint === null || recoveringReceipt) {
        try {
          activated = decodeActivation(
            await client.rpc("host.activate", {
              machineId: machine.id,
              contextId: input.contextId,
              fingerprint: input.fingerprint,
              transferDigest,
              ...(publication === undefined ? {} : { publication }),
            }, { signal }),
            input.fingerprint,
            transferDigest,
          )
        } catch (error) {
          if (stopped) return
          if (isUnavailable(machine.id, error)) {
            /* Lost again: still unconfirmed, so still pending — the next
               reconnect asks once more. */
            if (recoveringReceipt) snapshots.setPending(input.contextId, input.fingerprint)
            snapshots.setState("reconnecting")
            return
          }
          /* A refused proof for the generation the host says it runs is a
             real disagreement, not a lost answer: the version stays pending
             and the reload speaks the refusal. A fresh activation refused
             is the caller's to hear. */
          if (!recoveringReceipt) throw error
        }
        if (stopped) return
        if (ownership.get(input.contextId) !== declaration) return
        if (activated === undefined) {
          snapshots.setPending(input.contextId, input.fingerprint)
        }
      } else if (sync.activeFingerprint !== input.fingerprint) {
        snapshots.setPending(input.contextId, input.fingerprint)
      } else {
        snapshots.setPending(input.contextId, null)
      }
      contexts.set(input.contextId, hosted)
      if (activated === undefined) {
        await ownership.persist()
      } else {
        /* A proof in hand is not yet a confirmation: the version clears only
           once the receipt is durably in the ledger for the generation still
           held. A failed write or a fenced generation leaves it pending, so
           the next sync asks again instead of the chip lying "current". */
        const generation: RemoteActivationGeneration = {
          contextId: input.contextId,
          machineId: machine.id,
          sourceDirectory: input.directory,
          sourceName: input.directoryName,
          fingerprint: input.fingerprint,
          transferDigest,
        }
        let confirmed = false
        try {
          confirmed = await ownership.confirm(generation)
        } catch (error) {
          snapshots.setPending(input.contextId, input.fingerprint)
          throw error
        }
        if (stopped) return
        if (confirmed && ownership.isCurrentGeneration(generation)) {
          hosted.activeFingerprint = activated.fingerprint
          snapshots.setPending(input.contextId, null)
        } else {
          snapshots.setPending(input.contextId, input.fingerprint)
        }
      }
      if (stopped) return
      pruneViewSources(machine.id, input.contextId)
      }, async () => {})
    },
    reconcileSources: (directoryNames, localSources = []) => admit(async signal => {
      await ready
      if (stopped) return
      const present = new Set(directoryNames)
      const removed = [...ownership.values()].filter(
        (declaration) => !present.has(declaration.directoryName),
      )
      const retainedRemoved = [...ownership.suspendedValues()].filter(
        entry => !present.has(entry.sourceName) || localSources.some(
          source => source.sourceName === entry.sourceName && source.contextId !== entry.contextId,
        ),
      )
      const outcomes = await Promise.allSettled(
        [...removed, ...retainedRemoved].map(entry => retireContext(entry.contextId, signal)),
      )
      for (const outcome of outcomes) {
        if (outcome.status === "rejected") throw outcome.reason
      }
      }, async () => {}),
    suspendContext: (contextId) => {
      sourceIntents.set(contextId, (sourceIntents.get(contextId) ?? 0) + 1)
      return admit(async () => {
      await ready
      const declaration = await ownership.suspend(contextId)
      if (declaration === undefined) return
      /* The ledger now fences stale confirmations before the presentation
       * changes. Keep the supervisor alive for retained session routing. */
      contexts.delete(contextId)
      declaration.snapshots.suspendContext(contextId)
      pruneViewSources(declaration.machine.id, contextId)
      }, async () => {})
    },
    removeContext: (contextId) =>
      admit(signal => retireContext(contextId, signal), async () => false),
    releaseContext: (contextId) => admit(async signal => {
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
      if (await retireContext(contextId, signal)) return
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
    ) => {
      const intent = sourceIntents.get(contextId) ?? 0
      const currentIntent = () =>
        (sourceIntents.get(contextId) ?? 0) === intent
      return admit(async signal => {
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
          ...(options.issuePublication === undefined ? {} : { publication: await options.issuePublication(hosted.machine.id, contextId, expectedFingerprint) }),
          ...(retainedInvocationId === undefined
            ? {}
            : {
                invocationId: retainedInvocationId,
                retainAnswer: true,
              }),
        }, { signal }),
        expectedFingerprint,
        hosted.transferDigest,
      )
      if (stopped || !currentIntent()) throw noUpdate(contextId)
      const currentDeclaration = ownership.get(contextId)
      if (currentDeclaration !== declaration) {
        const historicalCompletion =
          declaration !== undefined &&
          currentDeclaration !== undefined &&
          currentDeclaration.machine.id === declaration.machine.id &&
          currentDeclaration.directory === declaration.directory &&
          currentDeclaration.directoryName === declaration.directoryName
        if (!historicalCompletion) throw noUpdate(contextId)
        if (retainedInvocationId !== undefined) {
          decodeActivation(
            await hosted.client.rpc("host.activate", {
              invocationId: retainedInvocationId,
              acknowledgeAnswer: true,
            }, { signal }),
            expectedFingerprint,
            hosted.transferDigest,
          )
          if (stopped || !currentIntent()) throw noUpdate(contextId)
        }
        return { fingerprint: receipt.fingerprint, revision: receipt.revision }
      }
      const confirmed =
        declaration === undefined
          ? false
          : await ownership.confirm(generation)
      if (stopped || !currentIntent()) throw noUpdate(contextId)
      const confirmedDeclaration = ownership.get(contextId)
      if (confirmedDeclaration !== declaration) throw noUpdate(contextId)
      if (retainedInvocationId !== undefined) {
        decodeActivation(
          await hosted.client.rpc("host.activate", {
            invocationId: retainedInvocationId,
            acknowledgeAnswer: true,
          }, { signal }),
          expectedFingerprint,
          hosted.transferDigest,
        )
        if (stopped || !currentIntent()) throw noUpdate(contextId)
        const acknowledgedDeclaration = ownership.get(contextId)
        if (acknowledgedDeclaration !== declaration) throw noUpdate(contextId)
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
      })
    },
    publicationReceipt: (contextId, fingerprint, invocationId) => admit(async signal => {
      const hosted = contexts.get(contextId), declaration = ownership.get(contextId)
      if (!hosted || !declaration || hosted.syncedFingerprint !== fingerprint) throw noUpdate(contextId)
      const generation: RemoteActivationGeneration = { contextId, machineId: hosted.machine.id, sourceDirectory: hosted.directory,
        sourceName: hosted.directoryName, fingerprint, transferDigest: hosted.transferDigest }
      const decode = (value: unknown) => {
        if (!isRecord(value) || !hasExactKeys(value, ["fingerprint", "transferDigest", "revision", "machine", "viewStatus"]) ||
            value.machine !== hosted.machine.id || !["absent", "built", "failed"].includes(value.viewStatus as string)) throw new Error("The hosted publication receipt was refused.")
        const activation = decodeActivation({ fingerprint: value.fingerprint, transferDigest: value.transferDigest, revision: value.revision }, fingerprint, hosted.transferDigest)
        if (activation.revision < 1) throw new Error("The hosted publication receipt was refused.")
        return { fingerprint, revision: activation.revision, machine: hosted.machine.id, viewStatus: value.viewStatus as "absent" | "built" | "failed" }
      }
      const publication = await options.issuePublication?.(hosted.machine.id, contextId, fingerprint)
      const receipt = decode(await hosted.client.rpc("host.activate", { machineId: hosted.machine.id, contextId, fingerprint,
        transferDigest: hosted.transferDigest, publicationReceipt: true, invocationId, retainAnswer: true,
        ...(publication === undefined ? {} : { publication }) }, { signal }))
      if (stopped || ownership.get(contextId) !== declaration) throw noUpdate(contextId)
      if (!(await ownership.confirm(generation)) || !ownership.isCurrentGeneration(generation)) throw noUpdate(contextId)
      const acknowledged = decode(await hosted.client.rpc("host.activate", { invocationId, acknowledgeAnswer: true }, { signal }))
      if (stopped || ownership.get(contextId) !== declaration || JSON.stringify(acknowledged) !== JSON.stringify(receipt)) throw noUpdate(contextId)
      hosted.activeFingerprint = fingerprint
      machines.get(hosted.machine.id)?.snapshots.setPending(contextId, null)
      pruneViewSources(hosted.machine.id, contextId)
      return receipt
    }, async () => { throw noUpdate(contextId) }),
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
    connectForMachine: (machineId) => admit(async () => {
      const existing = machines.get(machineId)
      if (existing) return existing.supervisor.connect()
      const machine = await options.gateway.resolve(machineId)
      if (!scope.accepting) return undefined
      if (machine.id !== machineId) rejectDuplicateSource()
      return supervisorFor(machine).supervisor.connect()
    }, async () => undefined),
    rearm: (reason) => {
      if (stopped) return
      defaultReport(`[tend] connections re-armed (${reason}): ${machines.size} machine(s) start their redial over.`)
      for (const { supervisor } of machines.values()) supervisor.rearm()
    },
    machineForContext: (contextId) => ownership.get(contextId)?.machine.id,
    terminalForContext: (contextId) => {
      return ownership.get(contextId)?.terminalId
    },
    machineIds: () => {
      const ids = new Set(machines.keys())
      for (const { machine } of ownership.values()) ids.add(machine.id)
      for (const entry of ownership.suspendedValues()) ids.add(entry.machineId)
      return [...ids].sort((left, right) => left.localeCompare(right))
    },
    withPublicationAuthorityGate: async (machineId, run) => {
      if (!scope.accepting) throw new Error("Publication authority reconciliation is shutting down.")
      if (publicationAuthorityGated || admittedOperations !== 0) throw new Error("Remote context ownership is busy; publication recovery will retry.")
      publicationAuthorityGated = true
      const references = publicationReferences(machineId)
      return admit(async () => {
        try { return await run(Object.freeze(references)) }
        finally { publicationAuthorityGated = false }
      }, async () => {
        publicationAuthorityGated = false
        throw new Error("Publication authority reconciliation is shutting down.")
      }, true)
    },
    publicationAuthorityReferenceDigest: machineId => publicationHash(publicationReferences(machineId).sort((left, right) => `${left.contextId}:${left.generation}`.localeCompare(`${right.contextId}:${right.generation}`))),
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
    stop,
  }
}
