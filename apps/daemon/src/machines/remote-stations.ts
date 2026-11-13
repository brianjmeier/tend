
import { Effect } from "effect"
import { createHash } from "node:crypto"
import { lstat } from "node:fs/promises"
import { basename, dirname, join } from "node:path"
import { routePath } from "../../../../packages/protocol/src/route-relay-wire"
import type { DaemonRuntime, DaemonScope } from "../runtime/daemon-runtime"
import { foreignPromise } from "../runtime/foreign-work"
import type { DaemonChannelClient } from "../transport/daemon-channel-client"
import { createDaemonChannelClient, type ForwardTransport } from "../transport/daemon-channel-client"
import type { ViewStore } from "../stations/station-view-store"
import {
  decodeLinuxArtifactDescriptor,
  LINUX_ARTIFACT_DESCRIPTOR_MAX_BYTES,
  LINUX_DAEMON_BUNDLE_MAX_BYTES,
  LINUX_PHONE_PROBE_BUNDLE_MAX_BYTES,
  LINUX_RUNTIME_ARCHIVE_MAX_BYTES,
  type LinuxArtifactDescriptor,
} from "./artifact-generation"
import {
  StationSourceFailure,
  type StationTransferFile,
  type StationTransferSnapshot,
} from "../stations/station-discovery"
import { digestEncodedStationTransferFiles } from "../stations/station-transfer"
import { downgradeChoiceFor } from "./remote-downgrade-choice"
import {
  createRemoteDaemonProvisioner,
  type BuildSkew,
  type Convergence,
  type RemoteDaemonProvisioner,
  type ManagedPersistentPhonePreparation,
} from "./machine-provisioner"
import {
  createBunSshProcessRunner,
  createSshConnectionPool,
  type SshConnection,
  type SshProcessRunner,
} from "./machine-ssh"
import { failureDetail, MachineUnavailable, PublicationAuthorityBusy, isMachineUnavailable } from "./machine-failures"
import { decodeStationActions, listingsFromMachine, STATION_ACTIONS_PROCEDURE } from "./remote-action-listings"
import type { StationActionListing } from "../../../../packages/tend/src/handle"
import type { SnapshotMerger, RemoteSnapshotMachine } from "../../../../packages/protocol/src/snapshot-merge"
import { openRemoteOwnershipLedger } from "./remote-ownership"
import type { RemoteStationOwnership } from "./remote-ownership-format"
import {
  createRemoteMachineSupervisor,
  type RemoteMachineSupervisor,
} from "./remote-machine-supervisor"
import { readStableRegularFile } from "../state/stable-regular-file"
import type { AttachCommand } from "../../../../packages/tend/src/index"
import { hasExactKeys, isRecord, TEND_BUILD_ID, TEND_CUTOVER_FLOOR, type CarryFrameKind } from "../../../../packages/protocol/src/wire-vocabulary"

import { createRemoteStationOwnership } from "./remote-station-ownership"
import { createRemoteCarries, type CarryOwner } from "./remote-carries"
import { publicationHash, type PublicationProvision } from "./remote-source-publication-protocol"
import type {
  HostedStation,
  MachineUpdate,
  RemoteActivationGeneration,
  RemoteStationInput,
  RemoteDeclaration,
  RemoteMachineGateway,
  RemoteMachineHandle,
} from "./remote-station-types"

export type {
  RemoteStationInput,
  RemoteMachineGateway,
  RemoteMachineHandle,
} from "./remote-station-types"
import { report as defaultReport, reportOnChangeOrEvery, stateKeyOf, type Report } from "../runtime/report"
import type { HeartbeatPolicy, RearmRequest } from "../../../../packages/protocol/src/connection-state"
import { uploadDeadlineMs } from "../../../../packages/protocol/src/request-limits"
import { TransferNotHeld } from "../../../../packages/protocol/src/station-refusals"
import type { Clock, Timers } from "../runtime/timers"
import { clampDetail } from "../stations/loop-host"
import type { DaemonLog } from "../runtime/daemon-log"
import { gatewayDocumentAt, type GatewayDocument, type HomeGrantLease, type PhoneGrantConvergence } from "../phone/phone-gateway"
import { createHomeGrantCapabilities } from "./home-grant-capabilities"
import { createHomeMachineGrantSync, type MachineGrantSyncOutcome } from "./home-machine-grant-sync"
import { machineGrantProjectionOf } from "./machine-device-grants"
import type { MachineGrantAuthority } from "./machine-grant-authority"
import { machineEndpointLedgerPath, createMachineEndpointLedgerOwner, recordedRouteOf, type MachineEndpointLedgerOwner } from "./machine-endpoint-ledger"
import { createManagedPhoneTransitionGate, type ManagedPhoneTransitionGate } from "./managed-phone-transition-gate"
import { createPhoneReconcileRetry, describePhonePending, PHONE_PENDING_REMINDER_MS, type PhoneReconcileRetry } from "./phone-reconcile-retry"
import { activateManagedPhoneOverSsh, retreatPendingManagedPhoneOverSsh } from "./managed-phone-activation-ssh"
import { recoverPendingPhoneOrDeployInert } from "./pending-phone-recovery"
import { recoverManagedPhoneInsideTransition } from "./managed-phone-activation-recovery-ssh"
import { existingMachinePhoneRouteProofCommand } from "./remote-maintenance-commands"
import { probePhoneEndpoint } from "./remote-maintenance-bootstrap-ssh"
import { relayUrlForStateDirectory } from "../phone/relay-url"
import { decodeMachineSealBinding, type MachineSealBinding, type MachineSealBindingRequest } from "./machine-endpoint"
import { deriveArtifactGeneration } from "./artifact-generation"
import { createManagedClientAdmission, type ManagedClientFence } from "./managed-client-admission"
import { ManagedPhoneActivationDeferred } from "./managed-phone-activation"

const REARM_LOG_COALESCE_MS = 1_000

type ManagedPhoneOutcome = "off" | "inert" | "ready" | "deferred"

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

const OLDER_HOST_REFUSES_ASK = "host.sync files must be an array."

const isAskedForUpload = (error: unknown): boolean =>
  error instanceof TransferNotHeld || (error instanceof Error && error.message === OLDER_HOST_REFUSES_ASK)

const packagedArtifactRefused = (): Error =>
  new Error("A packaged Tend artifact could not be read safely.")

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
export const reconcileManagedMachinePhone = async (input: {
  readonly machineId: string
  readonly endpointLedgers: MachineEndpointLedgerOwner
  readonly transitionGate: ManagedPhoneTransitionGate
  readonly automaticPhoneActivation?: boolean
  readonly activationCommitted?: boolean
  readonly readHome: () => Promise<GatewayDocument>
  readonly readRelay: (home: GatewayDocument) => Promise<string>
  readonly withHomeGrantLease: HomeGrantLease
  readonly prepare: () => Promise<ManagedPersistentPhonePreparation>
  readonly synchronize: () => Promise<MachineGrantSyncOutcome>
  readonly activate: (prepared: ManagedPersistentPhonePreparation, synchronizeHeld: () => Promise<void>) => Promise<void>
  readonly refreshClient: () => Promise<void>
  readonly readBinding: (request: MachineSealBindingRequest, signal: AbortSignal) => Promise<MachineSealBinding>
  readonly probe: (prepared: ManagedPersistentPhonePreparation, binding: MachineSealBinding, relayUrl: string, signal: AbortSignal) => Promise<void>
}): Promise<ManagedPhoneOutcome> => {
  let home = await input.readHome()
  if (!home.enabled || home.home === undefined) return "off"
  let prepared = await input.prepare()
  const synchronizeHeld = async () => {
    const outcome = await input.synchronize()
    if (outcome.state !== "converged") throw new Error("The machine's current phone grants have not been durably acknowledged.")
  }
  if (prepared.phoneState === "inert") {
    if (input.automaticPhoneActivation !== true || input.activationCommitted !== true) return "inert"
    try { await input.activate(prepared, synchronizeHeld) }
    catch (error) {
      if (error instanceof ManagedPhoneActivationDeferred) return "deferred"
      throw error
    }
    await input.refreshClient()
    prepared = await input.prepare()
    if (prepared.phoneState !== "existing") throw new Error("The managed machine remained phone-inert after activation.")
  }
  home = await input.readHome()
  if (!home.enabled || home.home === undefined) return "off"
  return input.transitionGate.run(input.machineId, () => input.withHomeGrantLease(home, signal =>
    proveManagedMachinePhoneRoute(input, prepared, home, signal)))
}

type ManagedMachinePhoneControllerInput = Parameters<typeof reconcileManagedMachinePhone>[0]

/** Pending-pin callers first prove marker absence and exact phone-file custody
 * under this same gate and lease; ordinary adoption cannot clear pending. */
const proveManagedMachinePhoneRoute = async (input: ManagedMachinePhoneControllerInput,
  prepared: ManagedPersistentPhonePreparation, home: GatewayDocument, signal: AbortSignal, pendingPin = false): Promise<"ready"> => {
    if (signal.aborted) throw new Error("The managed machine phone reconciliation stopped.")
    if ((await input.synchronize()).state !== "converged") throw new Error("The machine's current phone grants have not been durably acknowledged.")
    const ledger = await input.endpointLedgers.forInstallation(home.home!.id)
    const intent = ledger.entries().find(entry => entry.machineId === input.machineId)
    if (intent === undefined || intent.route.kind !== "recorded") throw new Error("The machine phone route is not ready for adoption.")
    const route = intent.route
    if (route.phoneActivationPending === true && (!pendingPin || route.fingerprint === undefined)) throw new Error("The machine phone route is not ready for adoption.")
    const request = { version: 1 as const, machineId: input.machineId, installationId: home.home!.id, machineRouteId: route.machineRouteId }
    const binding = decodeMachineSealBinding(await input.readBinding(request, signal), request)
    if (binding === undefined || (route.fingerprint !== undefined && route.fingerprint !== binding.fingerprint)) {
      throw new Error("The existing machine phone route changed its saved seal or identity.")
    }
    await input.probe(prepared, binding, await input.readRelay(home), signal)
    const after = decodeMachineSealBinding(await input.readBinding(request, signal), request)
    if (after === undefined || after.fingerprint !== binding.fingerprint || after.daemonInstanceId !== binding.daemonInstanceId) {
      throw new Error("The machine phone daemon changed during its sealed adoption proof.")
    }
    if (signal.aborted) throw new Error("The managed machine phone reconciliation stopped.")
    if (route.phoneActivationPending === true) await ledger.confirmPhoneActivationReady(binding)
    else if (route.fingerprint === undefined) await ledger.confirmBinding(binding)
    return "ready" as const
  }

export type ManagedSshMachinePhonePorts = Readonly<{
  activationCommitted(machineId: string): void
  rearmPhoneAccess(): void
  fenceManagedClient(machineId: string): Promise<ManagedClientFence>
  releaseManagedClient(machineId: string, token: ManagedClientFence): void
  setHomeGrantLease(lease: HomeGrantLease | undefined): void
  withHomeGrantLease: HomeGrantLease
}>

export type MachineDeploys = Readonly<{ deploying(): string | null }>

const describeDeployFailure = (error: unknown): string => {
  const lines: string[] = []
  const describe = (value: unknown, depth: number): void => {
    if (depth > 4 || value === undefined || value === null) return
    const reason =
      value instanceof MachineUnavailable && value.reason !== undefined ? ` (${value.reason})` : ""
    const text =
      value instanceof Error
        ? `${value.name}: ${value.message}${reason}${value.stack === undefined ? "" : `\n${value.stack.split("\n").slice(1, 6).join("\n")}`}`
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
  return lines.join("\n")
}

const plainFailure = (error: unknown): unknown =>
  error instanceof MachineUnavailable ? failureDetail(error) : stateKeyOf(error)

type TransportRecovery = NonNullable<SshConnection["transportRecovery"]>

export const forwardTransportOver = (
  connection: Pick<SshConnection, "id">,
  recovery: TransportRecovery,
  report: Report,
): ForwardTransport => ({
  snapshot: recovery.snapshot,
  failure: recovery.failure,
  restoreForward: recovery.restoreForward,
  report: (generation) => {
    void recovery
      .invalidate(generation)
      .catch((error: unknown) => {
        if (isMachineUnavailable(error, connection.id)) return
        report(`[tend] the transport of "${connection.id}" could not be invalidated after a failure:`, error)
      })
  },
})

export const createSshMachineGateway = (options: {
  readonly runtime: DaemonRuntime
  readonly linuxRuntimePath: string
  readonly linuxDaemonBundlePath: string
  readonly linuxArtifactDescriptorPath: string
  readonly remoteRoot?: string
  readonly runner?: SshProcessRunner
  readonly timers: Timers
  readonly now: () => number
  readonly randomId: () => string
  readonly uid?: number
  readonly pid?: number
  readonly platform?: NodeJS.Platform
  readonly runtimeDirectory?: string
  readonly sleep?: (milliseconds: number) => Promise<void>
  readonly onState?: (
    machineId: string,
    state: "ready" | "reconnecting",
  ) => void
  readonly heartbeat?: HeartbeatPolicy
  readonly stateDirectory?: string
  readonly endpointLedgers?: MachineEndpointLedgerOwner
  /** Release preparation keeps first phone activation off until the D038 proof. */
  readonly automaticPhoneActivation?: boolean
  /** The current authenticated home's greeting, not a global relay mode. */
  readonly canActivateMachinePhone?: () => boolean
  readonly probePhoneEndpoint?: typeof probePhoneEndpoint
  readonly leaseOpen: () => boolean
  readonly environment: Readonly<Record<string, string | undefined>>
}): RemoteMachineGateway & PhoneGrantConvergence & ManagedSshMachinePhonePorts & MachineDeploys => {
  const readArtifactDescriptor = createPackagedLinuxArtifactDescriptorReader(
    options.linuxArtifactDescriptorPath,
  )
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
      readonly label: string
      readonly provisioner: RemoteDaemonProvisioner
      readonly grantSync: () => ReturnType<typeof createHomeMachineGrantSync> | undefined
      readonly admission: ReturnType<typeof createManagedClientAdmission>
      readonly retireClient: () => void
      readonly phoneRetry: PhoneReconcileRetry<ManagedPhoneOutcome>
    }
  >()
  const activatedMachines = new Set<string>()
  let stopped = false
  let shutdownDrain: Promise<void> | undefined
  const phoneAbort = new AbortController()
  let phoneWork: DaemonScope
  const scope = options.runtime.scope("services").child(beginShutdown, () => phoneWork?.close())
  phoneWork = scope.child(() => {
    phoneAbort.abort()
    for (const { phoneRetry } of machines.values()) phoneRetry.stop()
  })
  const resolutions = scope.child()
  const phoneTransitions = createManagedPhoneTransitionGate({ scope })
  let provisionerStops: Promise<ShutdownOutcome[]> | undefined
  let grantCapabilities: Promise<Awaited<ReturnType<typeof createHomeGrantCapabilities>>> | undefined
  let grantStore: Awaited<ReturnType<typeof createHomeGrantCapabilities>> | undefined
  let grantInstallationId: string | undefined
  let enrolledAtBoot: readonly string[] = []
  let homeGrantLease: HomeGrantLease | undefined
  let enrolledRead: Promise<readonly string[]> | undefined
  const endpointLedgers = options.endpointLedgers ?? (options.stateDirectory === undefined ? undefined : createMachineEndpointLedgerOwner({ stateDirectory: options.stateDirectory }))
  const prepare = async (installationId: string): Promise<void> => {
    if (options.stateDirectory === undefined || options.remoteRoot !== undefined) return
    if (grantInstallationId !== undefined && grantInstallationId !== installationId) throw new Error("The home grant installation changed.")
    grantInstallationId = installationId
    grantCapabilities ??= createHomeGrantCapabilities({ scope, stateDirectory: options.stateDirectory, installationId })
    grantStore = await grantCapabilities
    /* A previously enrolled endpoint may predate this grant capability
     * ledger. Its old verifier is still a revoke obligation, even when no
     * managed channel can currently contact it. */
    enrolledRead ??= endpointLedgers!.forInstallation(installationId)
      .then(endpoints => endpoints.entries().filter(entry => entry.route.kind === "recorded").map(entry => entry.machineId))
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
    if (!phoneWork.accepting) return
    for (const { grantSync, phoneRetry } of machines.values()) {
      const sync = grantSync()
      if (sync === undefined) continue
      void sync.synchronize().then(outcome => {
        if (outcome.state === "pending") defaultReport(`[tend] device grants remain pending at revision ${outcome.revision}.`)
        else phoneRetry.trigger()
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
    const ledger = await endpointLedgers!.forInstallation(home.id)
    return ledger.entries().some(entry => entry.machineId === machineId && entry.route.kind === "recorded" && entry.route.phoneActivationPending === true)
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
    beforeStop: async () => { await phoneWork.close(); await stopProvisioners() },
    runner: options.runner ?? createBunSshProcessRunner(),
    timers: options.timers,
    now: options.now,
    ...(options.uid === undefined ? {} : { uid: options.uid }),
    ...(options.pid === undefined ? {} : { pid: options.pid }),
    ...(options.platform === undefined ? {} : { platform: options.platform }),
    ...(options.stateDirectory === undefined ? {} : { stateDirectory: options.stateDirectory }),
    ...(options.runtimeDirectory === undefined
      ? {}
      : { runtimeDirectory: options.runtimeDirectory }),
    ...(options.sleep === undefined ? {} : { sleep: options.sleep }),
    ...(options.heartbeat === undefined ? {} : { heartbeat: options.heartbeat }),
    onState: options.onState,
  })

  function stop(): Promise<void> {
    return scope.close()
  }

  function beginShutdown(): void {
    const completion = Promise.withResolvers<void>()
    shutdownDrain = completion.promise
    void shutdownDrain.catch(() => undefined)
    stopped = true
    const resolving = settleShutdown(() => resolutions.close())
    const phoneWasActive = phoneWork.activeChildren > 0
    const phones = settleShutdown(() => phoneWork.close())
    const provisioners = phoneWasActive ? undefined : stopProvisioners()
    void (async () => {
      const phoneOutcome = await phones
      const provisionerOutcomes = await (provisioners ?? stopProvisioners())
      const poolOutcome = await settleShutdown(() => pool.stop())
      const resolverOutcome = await resolving
      throwShutdownFailures(
        [phoneOutcome, ...provisionerOutcomes, poolOutcome, resolverOutcome],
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
    const convergenceObservers = new Set<(convergence: Convergence) => void>()
    const provisioner = createRemoteDaemonProvisioner({
      converging: (convergence) => { for (const observe of convergenceObservers) observe(convergence) },
      leaseOpen: options.leaseOpen,
      timers: options.timers,
      now: options.now,
      randomId: options.randomId,
      scope,
      connection,
      buildId: TEND_BUILD_ID,
      cutoverFloor: TEND_CUTOVER_FLOOR,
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
      readManagedPhoneEndpoint: async () => {
        if (options.stateDirectory === undefined || endpointLedgers === undefined || options.remoteRoot !== undefined) return undefined
        const home = await gatewayDocumentAt(options.stateDirectory).load()
        if (home.home === undefined) return undefined
        const intent = (await endpointLedgers.forInstallation(home.home.id)).entries().find(entry => entry.machineId === connection.id)
        if (intent === undefined || intent.route.kind !== "recorded") return undefined
        const route = intent.route
        return { intent, relayUrl: home.relayUrl ?? await relayUrlForStateDirectory(options.stateDirectory, options.environment),
          ...(route.fingerprint === undefined ? {} : { savedFingerprint: route.fingerprint }) }
      },
      ...(options.sleep === undefined ? {} : { sleep: options.sleep }),
      label: host,
      ...(options.stateDirectory === undefined
        ? {}
        : { downgradeChoice: downgradeChoiceFor(options.stateDirectory, connection.id) }),
    })
    let client: DaemonChannelClient | undefined
    let grantSync: ReturnType<typeof createHomeMachineGrantSync> | undefined
    let skew: BuildSkew | undefined
    let channelSocketPath: string | undefined
    let phoneReconciliation: Promise<ManagedPhoneOutcome> | undefined
    let phoneRequests = 0
    let pendingRecovery: Promise<void> | undefined
    let unreadPendingFence: ManagedClientFence | undefined
    const makeGrantSync = async (connectedClient: DaemonChannelClient) => {
      const grant = await grantAuthorityFor(connection.id)
      if (grant === undefined || options.stateDirectory === undefined) return undefined
      const stateDirectory = options.stateDirectory
      return createHomeMachineGrantSync({
        projection: async () => machineGrantProjectionOf(await gatewayDocumentAt(stateDirectory).load(), connection.id, grant.authority.installationId),
        send: projection => connectedClient.replaceMachineGrants!(projection, grant.token, { signal: phoneAbort.signal }),
        status: () => connectedClient.readMachineGrantStatus!(grant.token, { signal: phoneAbort.signal }),
        onConverged: async (projection, receipt) => { if (!await grantStore!.acknowledge(projection, receipt)) throw new Error("The machine grant acknowledgment was refused.") },
      })
    }
    const unavailableGrantChannel = (): Error => new Error("The managed machine grant channel is unavailable.")
    const grantSyncForPhoneProof = async (): Promise<NonNullable<typeof grantSync>> => {
      if (grantSync !== undefined) return grantSync
      if (channelSocketPath === undefined) throw unavailableGrantChannel()
      const held = await makeGrantSync(createDaemonChannelClient({ timers: options.timers, now: options.now, socketPath: channelSocketPath, machineId: connection.id }))
      if (held === undefined) throw unavailableGrantChannel()
      return held
    }
    const recoverPendingPhone = (): Promise<void> => {
      if (pendingRecovery !== undefined) return pendingRecovery
      const run = async () => {
        client = undefined; grantSync = undefined
        const held = await admission.fence()
        if (options.stateDirectory === undefined || endpointLedgers === undefined || homeGrantLease === undefined) throw new Error("The managed machine has a pending phone activation; its recovery waits for this home's phone door to open.")
        const stateDirectory = options.stateDirectory
        const { facts: prepared, recovered } = await phoneTransitions.run(connection.id, turn => recoverPendingPhoneOrDeployInert({
          prepare: () => provisioner.prepareManagedPhoneRecovery(),
          recover: facts => recoverManagedPhoneInsideTransition({ connection, service: facts.service, stateDirectory, endpointLedgers,
            transitionGate: phoneTransitions, fenceManagedClient: async () => held,
            restoreManagedClient: async token => {
              const home = await gatewayDocumentAt(stateDirectory).load()
              if (home.home === undefined) throw new Error("The recovery home identity is unavailable.")
              const ledger = await endpointLedgers.forInstallation(home.home.id)
              const intent = ledger.entries().find(entry => entry.machineId === connection.id)
              if (intent !== undefined && intent.route.kind === "recorded" && intent.route.fingerprint !== undefined) throw new Error("A pinned phone route needs exact normal-route reproof.")
              await ledger.clearPhoneActivationPendingWithoutPin(connection.id)
              admission.release(token)
            },
          }, turn),
          deployInert: async () => { await provisioner.deploy() },
        }))
        if (recovered) return
        const home = await gatewayDocumentAt(stateDirectory).load()
        if (home.home === undefined) throw new Error("The recovery home identity is unavailable.")
        const ledger = await endpointLedgers.forInstallation(home.home.id)
        const intent = ledger.entries().find(entry => entry.machineId === connection.id)
        if (intent === undefined || intent.route.kind !== "recorded" || intent.route.phoneActivationPending !== true) throw new Error("The pending endpoint changed during recovery.")
        if (intent.route.fingerprint === undefined && !home.enabled) {
          await retreatPendingManagedPhoneOverSsh({ connection, service: prepared.service, stateDirectory, endpointLedgers,
            transitionGate: phoneTransitions, fenceManagedClient: async () => held, restoreManagedClient: async token => admission.release(token) })
          return
        }
        if (!home.enabled || (intent.route.fingerprint === undefined && options.automaticPhoneActivation !== true)) throw new Error("The pending phone route remains fenced while activation is unavailable.")
        // This raw private channel is owned only by recovery while ordinary
        // clients remain fenced; no SDK/client handle is handed out.
        const channel = await provisioner.deploy()
        const current = await phoneTransitions.run(connection.id, () => provisioner.prepareManagedPhoneRecovery())
        const deployed = { service: current.service, activeIdentity: current.activeIdentity, artifactDescriptor: current.desiredDescriptor }
        const privateClient = createDaemonChannelClient({ timers: options.timers, now: options.now, socketPath: channel.socketPath, machineId: connection.id })
        const synchronize = await makeGrantSync(privateClient)
        if (synchronize === undefined) throw new Error("Pending phone recovery has no managed grant capability.")
        if (intent.route.fingerprint === undefined) {
          await activateManagedPhoneOverSsh({ connection, ...deployed, stateDirectory, endpointLedgers, localSocketPath, environment: options.environment,
            transitionGate: phoneTransitions, withHomeGrantLease: (expected, work) => homeGrantLease!(expected, work),
            synchronizeGrants: async () => { if ((await synchronize.synchronize()).state !== "converged") throw new Error("Recovery grants remain pending.") },
            fenceManagedClient: async () => held, restoreManagedClient: async token => admission.release(token),
          })
          return
        }
        const route = intent.route
        await phoneTransitions.run(connection.id, () => homeGrantLease!(home, async signal => {
          const proof = existingMachinePhoneRouteProofCommand({ runtimePath: deployed.service.daemon.active.runtimePath,
            stateDirectory: deployed.service.daemon.stateDirectory, ownerUid: deployed.service.owner.uid,
            machineRouteId: route.machineRouteId,
            relayUrl: home.relayUrl ?? await relayUrlForStateDirectory(stateDirectory, options.environment), savedFingerprint: route.fingerprint })
          const answer = await connection.runRemote(proof.argv, { stdin: proof.stdin, signal })
          if (answer.exitCode !== 0 || answer.stdout !== `existing-phone-route-proved-v1 ${route.fingerprint}\n`) throw new Error("The pending pinned route files were refused.")
          await proveManagedMachinePhoneRoute({ machineId: connection.id, endpointLedgers, transitionGate: phoneTransitions,
            readHome: async () => home, readRelay: async () => home.relayUrl ?? await relayUrlForStateDirectory(stateDirectory, options.environment),
            withHomeGrantLease: (expected, work) => homeGrantLease!(expected, work), prepare: async () => ({ ...deployed, phoneState: "existing" }),
            synchronize: synchronize.synchronize, activate: async () => { throw new Error("A pinned route cannot run first activation.") },
            refreshClient: async () => {}, readBinding: (request, signal) => privateClient.readMachineSealBinding!(request, { signal }),
            probe: async (facts, binding, relayUrl, signal) => {
              const base = new URL(relayUrl); base.protocol = base.protocol === "wss:" ? "https:" : "http:"; base.pathname = routePath(binding.machineRouteId, "pipe")
              await (options.probePhoneEndpoint ?? probePhoneEndpoint)({ clock: { now: options.now, ...options.timers }, baseUrl: base.toString(), binding, signal,
                expectedGeneration: deriveArtifactGeneration(facts.activeIdentity.runtimeDigest, facts.activeIdentity.bundleDigest) })
            },
          }, { ...deployed, phoneState: "existing" }, home, signal, true)
          admission.release(held)
        }))
      }
      const started = run()
      pendingRecovery = started
      void started.then(() => { if (pendingRecovery === started) pendingRecovery = undefined },
        () => { if (pendingRecovery === started) pendingRecovery = undefined })
      return started
    }
    const reconcilePhone = (): Promise<ManagedPhoneOutcome> => {
      if (!phoneWork.accepting) return Promise.resolve("off")
      phoneRequests += 1
      if (phoneReconciliation !== undefined) return phoneReconciliation
      if (options.stateDirectory === undefined || endpointLedgers === undefined || options.remoteRoot !== undefined || homeGrantLease === undefined) return Promise.resolve("off")
      const stateDirectory = options.stateDirectory
      const runOnce = (signal: AbortSignal) => reconcileManagedMachinePhone({ machineId: connection.id, endpointLedgers, transitionGate: phoneTransitions,
        automaticPhoneActivation: options.automaticPhoneActivation === true && options.canActivateMachinePhone?.() === true,
        activationCommitted: activatedMachines.has(connection.id),
        readHome: async () => { signal.throwIfAborted(); const home = await gatewayDocumentAt(stateDirectory).load(); signal.throwIfAborted(); return home },
        readRelay: home => home.relayUrl === undefined ? relayUrlForStateDirectory(stateDirectory, options.environment) : Promise.resolve(home.relayUrl),
        withHomeGrantLease: (expected, work) => homeGrantLease!(expected, leased => work(AbortSignal.any([leased, signal]))),
        prepare: async () => { signal.throwIfAborted(); const prepared = await provisioner.prepareManagedPhone(); signal.throwIfAborted(); return prepared },
        synchronize: async () => (await grantSyncForPhoneProof()).synchronize(),
        activate: async (prepared, synchronizeHeld) => {
          signal.throwIfAborted()
          await activateManagedPhoneOverSsh({ connection, ...prepared, stateDirectory, endpointLedgers, localSocketPath, environment: options.environment,
            transitionGate: phoneTransitions, withHomeGrantLease: (expected, work) => homeGrantLease!(expected, leased => work(AbortSignal.any([leased, signal]))),
            synchronizeGrants: async () => synchronizeHeld(),
            fenceManagedClient: async () => {
              signal.throwIfAborted()
              const held = await admission.tryFenceWhenIdle()
              if (held === undefined) throw new ManagedPhoneActivationDeferred()
              client = undefined
              grantSync = undefined
              return held
            },
            restoreManagedClient: async token => { admission.release(token) },
          })
        },
        refreshClient: async () => {
          await machine.deployDaemon(({ from, to }) => defaultReport(`[tend] "${connection.id}" updates from ${from} to ${to} while its phone access is reconciled.`))
        },
        readBinding: async (request, signal) => {
          if (client?.readMachineSealBinding === undefined) throw new Error("The private machine binding channel is unavailable.")
          return client.readMachineSealBinding(request, { signal })
        },
        probe: async (prepared, binding, relayUrl, signal) => {
          const base = new URL(relayUrl)
          base.protocol = base.protocol === "wss:" ? "https:" : "http:"
          base.pathname = routePath(binding.machineRouteId, "pipe")
          await (options.probePhoneEndpoint ?? probePhoneEndpoint)({ clock: { now: options.now, ...options.timers }, baseUrl: base.toString(), binding, signal,
            expectedGeneration: deriveArtifactGeneration(prepared.activeIdentity.runtimeDigest, prepared.activeIdentity.bundleDigest) })
        },
      })
      const reply = Promise.withResolvers<ManagedPhoneOutcome>()
      void reply.promise.catch(() => undefined)
      const started = reply.promise
      phoneReconciliation = started
      const clearCurrent = () => { if (phoneReconciliation === started) phoneReconciliation = undefined }
      phoneWork.runFork(Effect.gen(function*() {
        let round = 0
        for (;;) {
          const request = phoneRequests
          const outcome = yield* foreignPromise(runOnce, "settled")
          if (outcome === "deferred") return yield* Effect.fail(new ManagedPhoneActivationDeferred())
          round += 1
          if (request === phoneRequests || round >= 4) { clearCurrent(); reply.resolve(outcome); return }
        }
      }).pipe(
        Effect.catchAll(error => Effect.sync(() => { clearCurrent(); reply.reject(error) })),
        Effect.ensuring(Effect.sync(clearCurrent)),
      ), () => reply.reject(unavailable(connection.id)))
      return started
    }
    const phoneState = reportOnChangeOrEvery(defaultReport, { now: options.now, everyMs: PHONE_PENDING_REMINDER_MS })
    const deployState = reportOnChangeOrEvery(defaultReport, { now: options.now, everyMs: PHONE_PENDING_REMINDER_MS })
    const phoneRetry = createPhoneReconcileRetry({ timers: options.timers, now: options.now, reconcile: reconcilePhone,
      report: (error, pending) => phoneState.note(describePhonePending(connection.id, pending), failureDetail(error)),
      settled: (outcome, failedAttempts) => {
        phoneState.settled()
        if (failedAttempts > 0) defaultReport(`[tend] phone access for "${connection.id}" recovered after ${failedAttempts} failed attempt(s) and is now ${outcome}.`)
      } })
    const machine: RemoteMachineHandle = {
      id: connection.id,
      label: host,
      skew: () => skew,
      deployDaemon: async (converging, cancel) => {
        const cancelDeploy = () => provisioner.cancelDeploy()
        cancel?.addEventListener("abort", cancelDeploy, { once: true })
        convergenceObservers.add(converging)
        try { return await deploy() }
        finally {
          convergenceObservers.delete(converging)
          cancel?.removeEventListener("abort", cancelDeploy)
        }
      },
      wrapAttach: (command) => connection.wrapAttach(command),
    }
    const releaseUnreadPendingFence = (): Promise<void> => phoneTransitions.run(connection.id, async () => {
      const held = unreadPendingFence
      if (held === undefined) return
      const owned = admission.holds(held) && !await phoneActivationPending(connection.id)
      unreadPendingFence = undefined
      if (owned) admission.release(held)
    })
    const deploy = async (): Promise<DaemonChannelClient> => {
      if (!scope.accepting) throw unavailable(connection.id)
      let pending: boolean
      try { pending = await phoneActivationPending(connection.id) }
      catch (error) {
        client = undefined
        grantSync = undefined
        unreadPendingFence = await admission.fence()
        deployState.note(`[tend] whether "${connection.id}" has a pending phone activation could not be read:`, plainFailure(error))
        throw error
      }
      if (pending) unreadPendingFence = undefined
      else if (unreadPendingFence !== undefined) await releaseUnreadPendingFence()
      if (pending) {
        try {
          await recoverPendingPhone()
          if (await phoneActivationPending(connection.id)) throw new Error("The managed machine still has a pending phone activation.")
        } catch (error) {
          deployState.note(`[tend] the pending phone activation on "${connection.id}" could not be recovered:`, plainFailure(error))
          throw error
        }
      }
      if (!scope.accepting) throw unavailable(connection.id)
      let channel: Awaited<ReturnType<typeof provisioner.deploy>>
      try {
        channel = await admission.runForward(() => provisioner.deploy())
        skew = channel.skew
        channelSocketPath = channel.socketPath
      } catch (error) {
        const detail = error instanceof MachineUnavailable ? failureDetail(error) : describeDeployFailure(error)
        deployState.note(`[tend] deploying the daemon to "${connection.id}" failed:`, detail)
        throw error
      }
      deployState.settled()
      const reportingTo = (recovery: TransportRecovery): ForwardTransport =>
        forwardTransportOver(connection, recovery, defaultReport)
      const bulk = connection.bulk
      client ??= admission.issue(createDaemonChannelClient({
        timers: options.timers, now: options.now,
        socketPath: channel.socketPath,
        machineId: connection.id,
        ...(connection.transportRecovery === undefined
          ? {}
          : { transportFailure: reportingTo(connection.transportRecovery) }),
        ...(bulk === undefined
          ? {}
          : {
              bulk: {
                socketPath: bulk.socketPath,
                open: () => bulk.open(),
                transportFailure: reportingTo(bulk.transportRecovery),
              },
            }),
      }))
      if (grantSync === undefined && options.stateDirectory !== undefined) grantSync = await makeGrantSync(client)
      if (grantSync !== undefined) {
        try {
          const outcome = await grantSync.onReconnect()
          if (outcome.state === "pending") defaultReport(`[tend] device grants for "${connection.id}" remain pending at revision ${outcome.revision}.`)
          else if (phoneReconciliation === undefined) {
            phoneRetry.reconnected()
          }
        } catch (error) { defaultReport(`[tend] phone authority for "${connection.id}" could not be reconciled:`, error) }
      }
      if (client === undefined || !admission.isOpen()) throw unavailable(connection.id)
      return client
    }
    machines.set(connection.id, { handle: machine, label: host, provisioner, grantSync: () => grantSync, admission, phoneRetry,
      retireClient: () => { client = undefined; grantSync = undefined } })
    return machine
  }

  return {
    deploying: () => [...machines.values()].find(managed => managed.provisioner.deploying())?.label ?? null,
    activationCommitted: machineId => {
      if (stopped || !scope.accepting) return
      const managed = machines.get(machineId)
      if (managed === undefined) return
      if (activatedMachines.has(machineId)) {
        managed.phoneRetry.reconnected()
        return
      }
      activatedMachines.add(machineId)
      managed.phoneRetry.trigger()
    },
    rearmPhoneAccess: () => {
      if (!phoneWork.accepting) return
      for (const managed of machines.values()) {
        managed.phoneRetry.trigger()
      }
    },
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
      if (lease === undefined) for (const { phoneRetry } of machines.values()) phoneRetry.cancel()
      if (lease !== undefined) for (const managed of machines.values()) {
        managed.phoneRetry.trigger()
      }
    },
    withHomeGrantLease: async (expected, publish) => {
      if (stopped || !scope.accepting) throw new Error("The home grant lease is unavailable after shutdown.")
      const lease = homeGrantLease
      if (lease === undefined || options.stateDirectory === undefined || options.remoteRoot !== undefined) {
        throw new Error("The home grant lease is unavailable while phone access is off.")
      }
      const standing = await gatewayDocumentAt(options.stateDirectory).load()
      if (!standing.enabled || expected.enabled !== true || standing.home?.id !== expected.home?.id) {
        throw new Error("The home grant lease is unavailable while phone access is off.")
      }
      return lease(expected, publish)
    },
    resolve: (host) => {
      if (!scope.accepting) return Promise.reject(unavailable(host))
      const reply = Promise.withResolvers<RemoteMachineHandle>()
      void reply.promise.catch(() => undefined)
      resolutions.runFork(Effect.promise(async () => {
        try { reply.resolve(await resolve(host)) }
        catch (error) { reply.reject(error) }
      }).pipe(Effect.uninterruptible), () => reply.reject(unavailable(host)))
      return reply.promise
    },
    stop,
  }
}


export type RearmReason = RearmRequest | "sign-in" | "phone door"

export type RemoteStationCoordinator = {
  ready(): Promise<void>
  admittedOperations(): number
  ownershipForSource(directoryName: string):
    | { readonly stationId: string }
    | undefined
  publicationOwnershipForSource(directoryName: string): { stationId: string; sourceDirectory: string; machineId: string; fingerprint: string; host: string } | undefined
  retirePublication(stationId: string): Promise<void>
  ownershipClaims(): readonly {
    readonly stationId: string
    readonly sourceName: string
    readonly host: string
  }[]
  syncStation(input: RemoteStationInput, beforeSync?: () => Promise<void | boolean>, publication?: true): Promise<void>
  onResyncWanted(listener: () => void): void
  reconcileSources(
    directoryNames: readonly string[],
    localSources?: readonly { sourceName: string; stationId: string }[],
  ): Promise<void>
  suspendStation(stationId: string): Promise<void>
  removeStation(stationId: string): Promise<boolean>
  releaseStation(stationId: string): Promise<void>
  setReloadFailure(stationId: string, detail: string | null): void
  setCarryCondition(stationId: string, kind: CarryFrameKind, detail: string | null): void
  rearm(reason: RearmReason): void
  setCollision(
    stationId: string,
    detail: string | null,
    frozenOwner?: "local" | "remote",
  ): void
  activate(
    stationId: string,
    expectedFingerprint: string | null,
    retainedInvocationId?: string,
  ): Promise<{ fingerprint: string; revision: number }>
  publicationReceipt(stationId: string, fingerprint: string, invocationId: string): Promise<{
    fingerprint: string; revision: number; machine: string; viewStatus: "absent" | "built" | "failed"
  }>
  clientForStation(stationId: string): DaemonChannelClient | undefined
  clientForMachine(machineId: string): DaemonChannelClient | undefined
  linkGeneration(machineId: string): number | undefined
  updatingTo(machineId: string): MachineUpdate | null
  unreachableCause(machineId: string): string | undefined
  connectForMachine(machineId: string): Promise<DaemonChannelClient | undefined>
  machineForStation(stationId: string): string | undefined
  terminalForStation(stationId: string): string | undefined
  machineIds(): string[]
  actionListings(): Promise<StationActionListing[]>
  withPublicationAuthorityGate<Result>(machineId: string, run: (references: readonly { stationId: string; generation: string }[]) => Promise<Result>): Promise<Result>
  publicationAuthorityReferenceDigest(machineId: string): string
  wrapAttach(machineId: string, command: AttachCommand): AttachCommand
  views: ViewStore
  stop(): Promise<void>
}


const transferBytes = (files: readonly StationTransferFile[]): number =>
  files.reduce((total, file) => total + Buffer.byteLength(file.path) + file.contents.length, 0)

const answerMismatch = (
  value: unknown,
  keys: readonly string[],
  fingerprint: string,
  transferDigest: string,
): string | undefined => {
  if (!isRecord(value) || !hasExactKeys(value, keys)) return "the host's answer was malformed"
  if (value.fingerprint !== fingerprint) return `the host answered fingerprint ${JSON.stringify(value.fingerprint)} for ${JSON.stringify(fingerprint)}`
  if (value.transferDigest !== transferDigest) return `the host answered transfer digest ${JSON.stringify(value.transferDigest)} for ${JSON.stringify(transferDigest)}`
  return undefined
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
  const mismatch = answerMismatch(value, ["fingerprint", "transferDigest", "activeFingerprint"], fingerprint, transferDigest)
  if (mismatch !== undefined) throw new Error(`The hosted station transfer was refused: ${mismatch}.`)
  const answer = value as { fingerprint: string; transferDigest: string; activeFingerprint: unknown }
  if (answer.activeFingerprint !== null && typeof answer.activeFingerprint !== "string") {
    throw new Error("The hosted station transfer was refused: the host's active fingerprint was unreadable.")
  }
  return answer as { fingerprint: string; transferDigest: string; activeFingerprint: string | null }
}

const decodeActivation = (
  value: unknown,
  fingerprint: string,
  transferDigest: string,
): { fingerprint: string; transferDigest: string; revision: number } => {
  const mismatch = answerMismatch(value, ["fingerprint", "transferDigest", "revision"], fingerprint, transferDigest)
  if (mismatch !== undefined) throw new Error(`The hosted station activation was refused: ${mismatch}.`)
  const answer = value as { fingerprint: string; transferDigest: string; revision: unknown }
  if (!Number.isSafeInteger(answer.revision) || (answer.revision as number) < 0) {
    throw new Error("The hosted station activation was refused: the host's revision was unreadable.")
  }
  return answer as { fingerprint: string; transferDigest: string; revision: number }
}

export const createRemoteStationCoordinator = (options: {
  readonly runtime: DaemonRuntime
  readonly randomId: () => string
  readonly gateway: RemoteMachineGateway
  readonly merger: SnapshotMerger
  readonly collectSnapshot?: (
    directory: string,
  ) => Promise<StationTransferSnapshot>
  readonly collectFiles?: (directory: string) => Promise<StationTransferFile[]>
  readonly stateDirectory?: string
  readonly issuePublication?: (machineId: string, stationId: string, generation: string) => Promise<PublicationProvision>
  readonly openOwnershipLedger?: typeof openRemoteOwnershipLedger
  readonly sleep?: (
    milliseconds: number,
    signal?: AbortSignal,
  ) => Promise<void>
  readonly onLinkUp?: () => void
  readonly clock: Pick<Clock, "now">
  readonly log: Pick<DaemonLog, "info">
  readonly carries: CarryOwner
}): RemoteStationCoordinator => {
  const stampSync = (stationId: string, machineId: string, bytes: number, startedAt: number, activation: "settled" | "refused"): void =>
    options.log.info(`Synced station "${stationId}" to ${machineId}: ${bytes} bytes in ${options.clock.now() - startedAt} ms${activation === "refused" ? ", but the host refused to activate it" : ""}.`)
  const machineActivationCommitted = (machineId: string): void => {
    try {
      (options.gateway as RemoteMachineGateway & Partial<Pick<ManagedSshMachinePhonePorts, "activationCommitted">>).activationCommitted?.(machineId)
    } catch (error) { defaultReport(`[tend] phone access for "${machineId}" remains pending after committed station activation:`, error) }
  }

  const stations = new Map<string, HostedStation>()
  const collectedSources = new Map<string, { readonly directory: string; readonly fingerprint: string; readonly files: readonly StationTransferFile[]; readonly transferDigest: string }>()
  const assertedSyncs = new Map<string, { readonly key: string; readonly grant: string; readonly client: DaemonChannelClient; readonly daemonInstance: string | undefined }>()
  const assertedKeyOf = (input: RemoteStationInput, transferDigest: string): string => {
    const { carries: _carries, ...shipped } = input
    return publicationHash({ shipped, transferDigest })
  }
  const grantKeyOf = (publication: PublicationProvision | undefined): string => publicationHash({ publication: publication ?? null })
  const refreshGrant = async (
    input: RemoteStationInput,
    machineId: string,
    client: DaemonChannelClient,
    transferDigest: string,
    publication: PublicationProvision,
    signal: AbortSignal,
  ): Promise<boolean> => {
    try {
      decodeActivation(
        await client.rpc("host.activate", { machineId, stationId: input.stationId, fingerprint: input.fingerprint, transferDigest, publication }, { signal }),
        input.fingerprint,
        transferDigest,
      )
      return true
    } catch {
      return false
    }
  }
  const daemonInstanceOf = (machineId: string): string | undefined => machines.get(machineId)!.supervisor.daemonInstance()
  const machines = new Map<
    string,
    {
      readonly machine: RemoteMachineHandle
      readonly snapshots: RemoteSnapshotMachine
      readonly supervisor: RemoteMachineSupervisor
    }
  >()
  const currentHostedClient = (hosted: HostedStation): DaemonChannelClient | undefined =>
    machines.get(hosted.machine.id)?.supervisor.currentClient()
  const hostedUnreachable = (hosted: HostedStation): MachineUnavailable => {
    const said = machines.get(hosted.machine.id)?.supervisor.unreachableCause()
    return new MachineUnavailable({ machineId: hosted.machine.id, ...(said === undefined ? {} : { said }) })
  }
  const viewSources = new Map<string, string>()
  const sourceIntents = new Map<string, number>()
  const refusedActivations = new Map<string, { readonly machineId: string; readonly fingerprint: string; readonly detail: string }>()
  const refusalOf = (stationId: string, machineId: string, fingerprint: string): string | undefined => {
    const refused = refusedActivations.get(stationId)
    return refused?.machineId === machineId && refused.fingerprint === fingerprint ? refused.detail : undefined
  }
  const refuseActivation = (stationId: string, machineId: string, fingerprint: string, error: unknown): void => {
    const detail = clampDetail(
      `The new version would not load: ${error instanceof Error ? error.message : String(error)}`,
      "The new version would not load.",
    )
    refusedActivations.set(stationId, { machineId, fingerprint, detail })
    awaitingMachines.delete(stationId)
    machines.get(machineId)?.snapshots.setCondition(stationId, "reload-failing", detail)
  }
  const resyncListeners = new Set<() => void>()
  const wantResync = (): void => {
    for (const listener of resyncListeners) listener()
  }
  const movedSources = new Map<string, string>()
  const awaitingMachines = new Map<string, { readonly machineId: string; readonly detail: string; retrying: boolean }>()
  const awaitMachine = (stationId: string, machine: RemoteMachineHandle): void => {
    const detail = `The last sync did not reach ${machine.label}; this station keeps its current code and will retry when ${machine.label} answers.`
    awaitingMachines.set(stationId, { machineId: machine.id, detail, retrying: false })
    machines.get(machine.id)?.snapshots.setCondition(stationId, "reload-failing", refusedActivations.get(stationId)?.detail ?? detail)
  }
  const reached = (stationId: string): void => {
    const awaiting = awaitingMachines.get(stationId)
    if (awaiting === undefined) return
    awaitingMachines.delete(stationId)
    machines.get(awaiting.machineId)?.snapshots.setCondition(stationId, "reload-failing", refusedActivations.get(stationId)?.detail ?? null)
  }
  const machineAnswered = (machineId: string): void => {
    let awaited = false
    for (const awaiting of awaitingMachines.values()) {
      if (awaiting.machineId !== machineId || awaiting.retrying) continue
      awaiting.retrying = true
      awaited = true
    }
    if (awaited) wantResync()
  }
  const forgetRefusal = (stationId: string): void => {
    const refused = refusedActivations.get(stationId)
    if (refused === undefined) return
    refusedActivations.delete(stationId)
    machines.get(refused.machineId)?.snapshots.setCondition(stationId, "reload-failing", null)
  }
  let stopped = false
  let lastRearm: { readonly reason: RearmReason; readonly at: number } | undefined
  let shutdownDrain: Promise<void> | undefined
  const readyCompletion = Promise.withResolvers<void>()
  const ready = readyCompletion.promise
  void ready.catch(() => undefined)
  const scope = options.runtime.scope("services").child(beginShutdown)
  const operations = scope.child()
  let publicationAuthorityGated = false
  let admittedOperations = 0
  const probe = (machineId: string): void => machines.get(machineId)?.supervisor.probe()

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
      throwShutdownFailures([...supervisorOutcomes, gateway, producers, ledger], "Remote station shutdown failed.")
    })().then(completion.resolve, completion.reject)
  }
  scope.own(() => shutdownDrain!)

  const admit = <T>(
    operation: (signal: AbortSignal) => Promise<T>,
    afterStop: () => Promise<T>,
    authorityOperation = false,
  ): Promise<T> => {
    if (!scope.accepting) return afterStop()
    if (publicationAuthorityGated && !authorityOperation) return Promise.reject(new PublicationAuthorityBusy())
    admittedOperations += 1
    const controller = new AbortController()
    const reply = Promise.withResolvers<T>()
    void reply.promise.catch(() => undefined)
    operations.runFork(Effect.promise(async () => {
      try { reply.resolve(await operation(controller.signal)) }
      catch (error) { reply.reject(error) }
      finally { admittedOperations -= 1 }
    }).pipe(Effect.uninterruptible), () => controller.abort())
    return reply.promise
  }

  const ownership = createRemoteStationOwnership({
    randomId: options.randomId,
    scope,
    gateway: options.gateway,
    merger: options.merger,
    stateDirectory: options.stateDirectory,
    openOwnershipLedger: options.openOwnershipLedger,
    stopped: () => stopped,
    hostedFor: (stationId) => stations.get(stationId),
    onForget: (declaration) => {
      stations.delete(declaration.stationId)
      pruneViewSources(declaration.machine.id, declaration.stationId)
    },
  })
  const rejectDuplicateSource = (): never => {
    throw new Error("The remote station ownership ledger is invalid.")
  }

  const viewKey = (
    machineId: string,
    stationId: string,
    fingerprint: string,
  ) => `${machineId}\0${stationId}\0${fingerprint}`

  const retainedViewFingerprints = (
    machineId: string,
    stationId: string,
  ): Set<string> => {
    const fingerprints = new Set(
      machines
        .get(machineId)
        ?.snapshots.referencedViewFingerprints(stationId) ?? [],
    )
    const declaration = ownership.get(stationId)
    if (declaration?.machine.id === machineId) {
      fingerprints.add(declaration.fingerprint)
    }
    const hosted = stations.get(stationId)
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
    onlyStationId?: string,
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
      const stationId = key.slice(machineSeparator + 1, contextSeparator)
      if (
        (onlyMachineId !== undefined && machineId !== onlyMachineId) ||
        (onlyStationId !== undefined && stationId !== onlyStationId)
      ) {
        continue
      }
      const slot = `${machineId}\0${stationId}`
      let fingerprints = retained.get(slot)
      if (fingerprints === undefined) {
        fingerprints = retainedViewFingerprints(machineId, stationId)
        retained.set(slot, fingerprints)
      }
      if (!fingerprints.has(key.slice(contextSeparator + 1))) {
        viewSources.delete(key)
      }
    }
  }

  const carries = createRemoteCarries({ owner: options.carries, stopped: () => stopped, probe })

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
        deployDaemon: async (converging, cancel) => {
          const client = await machine.deployDaemon(converging, cancel)
          snapshots.setSkew(machine.skew?.() ?? null)
          return client
        },
      },
      snapshots,
      ...(options.onLinkUp === undefined ? {} : { onLinkUp: options.onLinkUp }),
      prepareSnapshot: async (client, snapshot, signal) => {
        for (const station of snapshot.stations) {
          if (station.view === null) continue
          const key = viewKey(
            machine.id,
            station.id,
            station.view.fingerprint,
          )
          if (!viewSources.has(key)) {
            const source = await client.view(
              station.id,
              station.view.fingerprint,
              { signal },
            )
            if (stopped || signal.aborted) return
            viewSources.set(key, source)
          }
        }
        if (stopped || signal.aborted) return
        return () => {
          pruneViewSources(machine.id)
          ownership.retain(machine.id, snapshot)
          machineAnswered(machine.id)
        }
      },
      ...(options.sleep === undefined
        ? {}
        : { wait: options.sleep }),
    })
    const managed = { machine, snapshots, supervisor }
    machines.set(machine.id, managed)
    return managed
  }

  const supervisorForSuspended = (entry: RemoteStationOwnership) => {
    const existing = machines.get(entry.machineId)
    if (existing !== undefined) return existing
    let resolved: RemoteMachineHandle | undefined
    return supervisorFor({
      id: entry.machineId,
      label: entry.host,
      deployDaemon: async (converging, cancel) => {
        const machine = resolved ?? await options.gateway.resolve(entry.machineId)
        if (stopped) throw new MachineUnavailable({ machineId: entry.machineId })
        if (machine.id !== entry.machineId) rejectDuplicateSource()
        resolved = machine
        return machine.deployDaemon(converging, cancel)
      },
      skew: () => resolved?.skew?.(),
      wrapAttach: command => {
        if (resolved === undefined) throw new MachineUnavailable({ machineId: entry.machineId })
        return resolved.wrapAttach(command)
      },
    })
  }

  const noUpdate = (stationId: string): Error =>
    new Error(`The station "${stationId}" has no update ready to reload.`)

  const notHeld = (stationId: string): Error =>
    new Error(`The station "${stationId}" is not held by another machine.`)

  const sessionsStillLive = (
    stationId: string,
    host: string,
    live: number,
  ): Error =>
    new Error(
      `The station "${stationId}" still has ${live} live session${
        live === 1 ? "" : "s"
      } on ${host}; it can be released once they are gone.`,
    )

  const resolveMachine = async (
    input: RemoteStationInput,
    resolvedMachine?: RemoteMachineHandle,
    current: () => boolean = () => true,
    publicationSync = false,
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
      sourceOwner.stationId !== input.stationId
    ) {
      rejectDuplicateSource()
    }
    const running = supervisorFor(machine)
    const snapshots = running.snapshots
    const declaration = await ownership.publish(input, machine, snapshots)
    if (declaration === undefined || !current()) return undefined
    if (stopped) return undefined
    options.merger.machine(machine.id, input.host)
    const client = await running.supervisor.connect()
    if (stopped || !current()) return undefined
    if (client === undefined) {
      if (publicationSync) throw new MachineUnavailable({ machineId: machine.id })
      awaitMachine(input.stationId, machine)
      return undefined
    }
    return { machine, client, snapshots, declaration }
  }

  const removalFingerprint = (
    stationId: string,
    fingerprint: string,
  ): string =>
    new Bun.CryptoHasher("sha256")
      .update(`removed\0${stationId}\0${fingerprint}`)
      .digest("hex")

  const retireStation = async (stationId: string, signal: AbortSignal, retain = false): Promise<boolean> => {
    carries.forget(stationId)
    collectedSources.delete(stationId)
    assertedSyncs.delete(stationId)
    forgetRefusal(stationId)
    reached(stationId)
    if (stopped) return false
    const declaration = ownership.get(stationId)
    const retained = ownership.suspended(stationId)
    const generation = declaration ?? retained
    if (generation === undefined) return true
    const current = () => declaration === undefined
      ? ownership.suspended(stationId) === retained
      : ownership.get(stationId) === declaration
    const managed = declaration === undefined
      ? supervisorForSuspended(retained!)
      : supervisorFor(declaration.machine)
    const hosted = stations.get(stationId)
    if (!ownership.wasRetired(generation)) {
      const client = (hosted === undefined ? undefined : currentHostedClient(hosted)) ?? (await managed.supervisor.connect())
      if (stopped || !current() || client === undefined) return false
      const fingerprint = removalFingerprint(
        stationId,
        hosted?.activeFingerprint ?? hosted?.fingerprint ?? generation.fingerprint,
      )
      const transferDigest = digestEncodedStationTransferFiles([])
      try {
        decodeSync(
          await client.rpc("host.sync", {
            machineId: managed.machine.id,
            stationId,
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
            stationId,
            fingerprint,
            transferDigest,
          }, { signal }),
          fingerprint,
          transferDigest,
        )
      } catch (error) {
        if (stopped || !current()) return false
        if (!isUnavailable(managed.machine.id, error)) throw error
        managed.supervisor.probe()
        return false
      }
      ownership.recordRetirement(generation)
    }
    if (stopped || !current()) return false
    if (retain) {
      if (declaration !== undefined) {
        const suspended = await ownership.suspend(stationId)
        if (stopped || suspended !== declaration) return false
        stations.delete(stationId)
        suspended.snapshots.suspendStation(stationId)
        pruneViewSources(managed.machine.id, stationId)
        const retained = ownership.suspended(stationId)
        if (retained) ownership.recordRetirement(retained)
      }
      return true
    }
    if (declaration !== undefined) return ownership.forget(stationId, declaration)
    const forgotten = await ownership.forgetSuspended(stationId, retained!)
    if (forgotten) pruneViewSources(managed.machine.id, stationId)
    return forgotten
  }


  void ownership.ready().then(() => {
    if (stopped) return
    const reportConnect = (machineId: string) => (error: unknown) =>
      defaultReport(`[tend] the machine "${machineId}" could not be reached at boot:`, error instanceof Error ? error.message : error)
    for (const declaration of ownership.values()) {
      void supervisorFor(declaration.machine).supervisor.connect().catch(reportConnect(declaration.machine.id))
    }
    for (const entry of ownership.suspendedValues()) {
      void supervisorForSuspended(entry).supervisor.connect().catch(reportConnect(entry.machineId))
    }
  }).then(readyCompletion.resolve, readyCompletion.reject)


  const publicationReferences = (machineId: string) => {
    const references = new Map<string, { stationId: string; generation: string }>()
    for (const declaration of ownership.values()) if (declaration.machine.id === machineId) references.set(`${declaration.stationId}:${declaration.fingerprint}`, { stationId: declaration.stationId, generation: declaration.fingerprint })
    for (const retained of ownership.suspendedValues()) if (retained.machineId === machineId) references.set(`${retained.stationId}:${retained.fingerprint}`, { stationId: retained.stationId, generation: retained.fingerprint })
    for (const hosted of stations.values()) if (hosted.machine.id === machineId) {
      references.set(`${hosted.stationId}:${hosted.syncedFingerprint}`, { stationId: hosted.stationId, generation: hosted.syncedFingerprint })
      if (hosted.activeFingerprint) references.set(`${hosted.stationId}:${hosted.activeFingerprint}`, { stationId: hosted.stationId, generation: hosted.activeFingerprint })
    }
    return [...references.values()]
  }
  return {
    ready: () => ready,
    admittedOperations: () => admittedOperations,
    ownershipForSource: (directoryName) => {
      const declaration = ownership.forSourceName(directoryName)
      return declaration === undefined
        ? undefined
        : { stationId: declaration.stationId }
    },
    publicationOwnershipForSource: directoryName => {
      const active = ownership.forSourceName(directoryName), retained = ownership.suspendedForSourceName(directoryName)
      return active ? { stationId: active.stationId, sourceDirectory: active.directory, machineId: active.machine.id, fingerprint: active.fingerprint, host: active.host }
        : retained ? { stationId: retained.stationId, sourceDirectory: retained.sourceDirectory, machineId: retained.machineId, fingerprint: retained.fingerprint, host: retained.host } : undefined
    },
    retirePublication: stationId => {
      sourceIntents.set(stationId, (sourceIntents.get(stationId) ?? 0) + 1)
      return admit(async signal => {
        if (!(await retireStation(stationId, signal, true))) throw new Error("The publication's previous execution host is not retired yet.")
      },
        async () => { throw new Error("Remote publication retirement is shutting down.") })
    },
    onResyncWanted: listener => {
      resyncListeners.add(listener)
    },
    ownershipClaims: () =>
      [...ownership.values()]
        .map((declaration) => ({
          stationId: declaration.stationId,
          sourceName: declaration.directoryName,
          host: declaration.host,
        }))
        .sort(
          (left, right) =>
            left.stationId.localeCompare(right.stationId) ||
            left.sourceName.localeCompare(right.sourceName),
        ),
    syncStation: (input, beforeSync, publicationSync) => {
      const intent = sourceIntents.get(input.stationId) ?? 0
      const current = () => (sourceIntents.get(input.stationId) ?? 0) === intent
      return admit(async signal => {
      await ready
      if (stopped || !current()) return
      let files: StationTransferFile[] | undefined
      let transferDigest: string | undefined
      const unchanged = collectedSources.get(input.stationId)
      if (unchanged?.directory === input.directory && unchanged.fingerprint === input.fingerprint) {
        files = [...unchanged.files]
        transferDigest = unchanged.transferDigest
      } else if (options.collectSnapshot !== undefined) {
        let collectionError: unknown
        let movedTo: string | undefined
        for (let attempt = 0; attempt < 2; attempt += 1) {
          try {
            const candidate = await options.collectSnapshot(input.directory)
            if (candidate.fingerprint.whole !== input.fingerprint) {
              movedTo = candidate.fingerprint.whole
              continue
            }
            files = [...candidate.files]
            transferDigest = candidate.transferDigest
            collectedSources.set(input.stationId, { directory: input.directory, fingerprint: input.fingerprint, files: candidate.files, transferDigest })
            break
          } catch (error) {
            collectionError = error
          }
        }
        if (files === undefined && collectionError !== undefined) {
          throw collectionError
        }
        if (files === undefined && movedTo !== undefined) {
          if (stopped || !current()) return
          if (movedSources.get(input.stationId) === movedTo) {
            movedSources.delete(input.stationId)
            throw new StationSourceFailure("The station's files do not match the version Tend found for it.")
          }
          movedSources.set(input.stationId, movedTo)
          wantResync()
          return
        }
        if (files !== undefined) movedSources.delete(input.stationId)
      } else if (options.collectFiles !== undefined) {
        files = await options.collectFiles(input.directory)
        transferDigest = digestEncodedStationTransferFiles(files)
      }
      if (stopped) return
      if (files === undefined || transferDigest === undefined) {
        throw new StationSourceFailure("The station's files changed each time they were collected for transfer.")
      }
      if (!current()) return
      if (await beforeSync?.() === false) return
      if (stopped || !current()) return
      const sourceOwner = ownership.forSourceName(input.directoryName)
      if (
        sourceOwner !== undefined &&
        sourceOwner.stationId !== input.stationId
      ) {
        if (sourceOwner.directory !== input.directory) {
          rejectDuplicateSource()
        }
        if (!(await retireStation(sourceOwner.stationId, signal))) return
      }
      const retainedSource = ownership.suspendedForSourceName(input.directoryName)
      if (retainedSource !== undefined && retainedSource.stationId !== input.stationId) {
        if (retainedSource.sourceDirectory !== input.directory) rejectDuplicateSource()
        if (!(await retireStation(retainedSource.stationId, signal))) return
      }
      const candidateMachine = await options.gateway.resolve(input.host)
      if (stopped || !current()) return
      let publication: PublicationProvision | undefined
      try { publication = await options.issuePublication?.(candidateMachine.id, input.stationId, input.fingerprint) }
      catch (error) {
        if (!(error instanceof Error) || !error.message.startsWith("Publication permissions are full while recovery waits for ")) throw error
        await supervisorFor(candidateMachine).supervisor.connect()
        throw error
      }
      if (stopped || !current()) return
      const retained = ownership.suspended(input.stationId)
      if (retained !== undefined && (
        retained.machineId !== candidateMachine.id ||
        retained.sourceDirectory !== input.directory ||
        retained.sourceName !== input.directoryName
      )) {
        if (!(await retireStation(input.stationId, signal))) return
        if (stopped || !current()) return
      }
      const existing = stations.get(input.stationId)
      const previous = ownership.get(input.stationId)
      const ownershipOnlyMove =
        previous?.confirmed === true &&
        previous.fingerprint === input.fingerprint &&
        previous.machine.id === candidateMachine.id &&
        (previous.directory !== input.directory ||
          previous.directoryName !== input.directoryName)
      if (ownershipOnlyMove) {
        const resolved = await resolveMachine(input, candidateMachine, current, publicationSync)
        if (stopped) return
        if (
          resolved !== undefined &&
          existing !== undefined &&
          ownership.get(input.stationId) === resolved.declaration
        ) {
          stations.set(input.stationId, {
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
      const assertedKey = assertedKeyOf(input, transferDigest)
      const grant = grantKeyOf(publication)
      const asserted = assertedSyncs.get(input.stationId)
      const managed = machines.get(candidateMachine.id)
      const hostedBefore = stations.get(input.stationId)
      if (
        confirmedUnchanged && publicationSync !== true && hostedBefore !== undefined && managed !== undefined &&
        asserted?.key === assertedKey &&
        asserted.daemonInstance === managed.supervisor.daemonInstance() &&
        asserted.client === hostedBefore.client &&
        [asserted.client, undefined].includes(managed.supervisor.currentClient()) &&
        (asserted.grant === grant || (
          publication !== undefined &&
          await refreshGrant(input, candidateMachine.id, asserted.client, transferDigest, publication, signal) &&
          !stopped && current() && assertedSyncs.get(input.stationId) === asserted
        ))
      ) {
        if (asserted.grant !== grant) assertedSyncs.set(input.stationId, { ...asserted, grant })
        stations.set(input.stationId, { ...hostedBefore, ...input })
        await carries.carryTrees(input, hostedBefore.machine, asserted.client, managed.snapshots, signal)
        return
      }
      assertedSyncs.delete(input.stationId)
      if (confirmedUnchanged) {
        const resolved = await resolveMachine(input, candidateMachine, current, publicationSync)
        if (stopped || resolved === undefined) return
        const daemonInstance = daemonInstanceOf(resolved.machine.id)
        const syncStartedAt = options.clock.now()
        try {
          decodeActivation(
            await resolved.client.rpc("host.activate", {
              machineId: resolved.machine.id,
              stationId: input.stationId,
              fingerprint: input.fingerprint,
              transferDigest,
              ...(publication === undefined ? {} : { publication }),
            }, { signal }),
            input.fingerprint,
            transferDigest,
          )
          if (stopped) return
          if (ownership.get(input.stationId) !== resolved.declaration) return
          if (input.source !== undefined) {
            decodeSync(await resolved.client.rpc("host.sync", {
              machineId: resolved.machine.id,
              stationId: input.stationId,
              fingerprint: input.fingerprint,
              transferDigest,
              source: input.source,
              ...(input.history === undefined ? {} : { history: input.history }),
            }, { signal }), input.fingerprint, transferDigest)
            if (stopped || !current()) return
            if (ownership.get(input.stationId) !== resolved.declaration) return
          }
          stampSync(input.stationId, resolved.machine.id, 0, syncStartedAt, "settled")
          reached(input.stationId)
          stations.set(input.stationId, {
            ...input,
            machine: resolved.machine,
            client: resolved.client,
            syncedFingerprint: input.fingerprint,
            transferDigest,
            activeFingerprint: input.fingerprint,
          })
          assertedSyncs.set(input.stationId, { key: assertedKey, grant, client: resolved.client, daemonInstance })
          machineActivationCommitted(resolved.machine.id)
          pruneViewSources(resolved.machine.id, input.stationId)
          await carries.carryTrees(input, resolved.machine, resolved.client, resolved.snapshots, signal)
          return
        } catch (error) {
          if (stopped || !current()) return
          if (isUnavailable(resolved.machine.id, error)) {
            probe(resolved.machine.id)
            if (publicationSync) throw error
            awaitMachine(input.stationId, resolved.machine)
            return
          }
          if (
            !(error instanceof Error) ||
            error.message !==
              "The requested station fingerprint has not been synced."
          ) {
            throw error
          }
        }
      }
      if (
        previous !== undefined &&
        previous.machine.id !== candidateMachine.id &&
        !(await retireStation(input.stationId, signal))
      ) {
        return
      }
      if (stopped) return
      const resolved = await resolveMachine(input, candidateMachine, current, publicationSync)
      if (resolved === undefined) return
      const { machine, client, snapshots, declaration } = resolved
      const daemonInstance = daemonInstanceOf(machine.id)
      let sync: {
        fingerprint: string
        transferDigest: string
        activeFingerprint: string | null
      }
      const transfer = {
        machineId: machine.id,
        stationId: input.stationId,
        fingerprint: input.fingerprint,
        transferDigest,
        ...(input.source === undefined ? {} : { source: input.source }),
        ...(input.history === undefined ? {} : { history: input.history }),
      }
      if (refusalOf(input.stationId, machine.id, input.fingerprint) === undefined) forgetRefusal(input.stationId)
      let isUploading = false
      const syncStartedAt = options.clock.now()
      try {
        let answer: unknown
        try {
          answer = await client.rpc("host.sync", transfer, { signal })
        } catch (error) {
          if (!isAskedForUpload(error)) throw error
          isUploading = true
          answer = await client.rpc("host.sync", { ...transfer, files }, {
            signal, deadlineMs: uploadDeadlineMs(transferBytes(files)), lane: "bulk",
          })
        }
        sync = decodeSync(answer, input.fingerprint, transferDigest)
      } catch (error) {
        if (stopped || !current()) return
        if (isUnavailable(machine.id, error)) {
          if (!isUploading) probe(machine.id)
          if (publicationSync) throw error
          awaitMachine(input.stationId, machine)
          return
        }
        throw error
      }
      if (ownership.get(input.stationId) !== declaration) return
      if (stopped) return
      const hosted: HostedStation = {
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
      let activation: "settled" | "refused" = "settled"
      const recoveringReceipt =
        sync.activeFingerprint === input.fingerprint &&
        declaration?.confirmed !== true
      const refused = refusalOf(input.stationId, machine.id, input.fingerprint)
      if (refused !== undefined && sync.activeFingerprint !== input.fingerprint) {
        stations.set(input.stationId, hosted)
        snapshots.setCondition(input.stationId, "reload-failing", refused)
        return
      }
      if (sync.activeFingerprint !== input.fingerprint || recoveringReceipt) {
        try {
          activated = decodeActivation(
            await client.rpc("host.activate", {
              machineId: machine.id,
              stationId: input.stationId,
              fingerprint: input.fingerprint,
              transferDigest,
              ...(publication === undefined ? {} : { publication }),
            }, { signal }),
            input.fingerprint,
            transferDigest,
          )
        } catch (error) {
          if (stopped || !current()) return
          if (isUnavailable(machine.id, error)) {
            probe(machine.id)
            if (publicationSync) throw error
            awaitMachine(input.stationId, machine)
            return
          }
          if (!recoveringReceipt) {
            stations.set(input.stationId, hosted)
            if (publicationSync) throw error
            refuseActivation(input.stationId, machine.id, input.fingerprint, error)
            return
          }
          activation = "refused"
        }
        if (stopped) return
        if (ownership.get(input.stationId) !== declaration) return
      }
      stampSync(input.stationId, machine.id, isUploading ? transferBytes(files) : 0, syncStartedAt, activation)
      reached(input.stationId)
      forgetRefusal(input.stationId)
      stations.set(input.stationId, hosted)
      if (activated === undefined) {
        await ownership.persist()
      } else {
        const generation: RemoteActivationGeneration = {
          stationId: input.stationId,
          machineId: machine.id,
          sourceDirectory: input.directory,
          sourceName: input.directoryName,
          fingerprint: input.fingerprint,
          transferDigest,
        }
        const confirmed = await ownership.confirm(generation)
        if (stopped) return
        if (confirmed && ownership.isCurrentGeneration(generation)) {
          hosted.activeFingerprint = activated.fingerprint
          machineActivationCommitted(machine.id)
        }
      }
      if (stopped) return
      if (activation === "settled" && hosted.activeFingerprint === input.fingerprint && ownership.get(input.stationId)?.confirmed === true) {
        assertedSyncs.set(input.stationId, { key: assertedKey, grant, client, daemonInstance })
      }
      pruneViewSources(machine.id, input.stationId)
      await carries.carryTrees(input, machine, client, snapshots, signal)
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
          source => source.sourceName === entry.sourceName && source.stationId !== entry.stationId,
        ),
      )
      const outcomes = await Promise.allSettled(
        [...removed, ...retainedRemoved].map(entry => retireStation(entry.stationId, signal)),
      )
      for (const outcome of outcomes) {
        if (outcome.status === "rejected") throw outcome.reason
      }
      }, async () => {}),
    suspendStation: (stationId) => {
      sourceIntents.set(stationId, (sourceIntents.get(stationId) ?? 0) + 1)
      return admit(async () => {
      await ready
      carries.forget(stationId)
      assertedSyncs.delete(stationId)
      const declaration = await ownership.suspend(stationId)
      if (declaration === undefined) return
      stations.delete(stationId)
      declaration.snapshots.suspendStation(stationId)
      pruneViewSources(declaration.machine.id, stationId)
      }, async () => {})
    },
    removeStation: (stationId) =>
      admit(signal => retireStation(stationId, signal), async () => false),
    releaseStation: (stationId) => admit(async signal => {
      await ready
      const declaration = ownership.get(stationId)
      if (declaration === undefined) throw notHeld(stationId)
      const live = options.merger.liveSessions(
        stationId,
        declaration.machine.id,
      )
      if (live > 0) throw sessionsStillLive(stationId, declaration.host, live)
      if (await retireStation(stationId, signal)) return
      if (stopped) throw notHeld(stationId)
      await ownership.forget(stationId, declaration)
    }, async () => {
      throw notHeld(stationId)
    }),
    setReloadFailure: (stationId, detail) => {
      if (stopped) return
      const declaration = ownership.get(stationId)
      declaration?.snapshots.setCondition(
        stationId,
        "reload-failing",
        detail ?? refusedActivations.get(stationId)?.detail ?? awaitingMachines.get(stationId)?.detail ?? null,
      )
    },
    setCarryCondition: (stationId, kind, detail) => {
      if (stopped) return
      ownership.get(stationId)?.snapshots.setCondition(stationId, kind, detail)
    },
    setCollision: (stationId, detail, frozenOwner) => {
      if (stopped) return
      const frozenMachineId =
        frozenOwner === "local"
          ? "local"
          : frozenOwner === "remote"
            ? ownership.get(stationId)?.machine.id
            : undefined
      options.merger.setStationCollision(
        stationId,
        detail,
        frozenMachineId,
      )
      pruneViewSources(undefined, stationId)
    },
    activate: (
      stationId,
      requestedFingerprint,
      retainedInvocationId,
    ) => {
      const intent = sourceIntents.get(stationId) ?? 0
      const currentIntent = () =>
        (sourceIntents.get(stationId) ?? 0) === intent
      return admit(async signal => {
      assertedSyncs.delete(stationId)
      const hosted = stations.get(stationId)
      const declaration = ownership.get(stationId)
      const expectedFingerprint = requestedFingerprint ?? hosted?.syncedFingerprint
      if (
        hosted === undefined ||
        expectedFingerprint === undefined ||
        hosted.syncedFingerprint !== expectedFingerprint ||
        (hosted.activeFingerprint === expectedFingerprint &&
          declaration?.confirmed !== false)
      ) {
        throw noUpdate(stationId)
      }
      const generation: RemoteActivationGeneration = {
        stationId,
        machineId: hosted.machine.id,
        sourceDirectory: hosted.directory,
        sourceName: hosted.directoryName,
        fingerprint: expectedFingerprint,
        transferDigest: hosted.transferDigest,
      }
      const client = currentHostedClient(hosted)
      if (client === undefined) throw hostedUnreachable(hosted)
      const receipt = decodeActivation(
        await client.rpc("host.activate", {
          machineId: hosted.machine.id,
          stationId,
          fingerprint: expectedFingerprint,
          transferDigest: hosted.transferDigest,
          ...(options.issuePublication === undefined ? {} : { publication: await options.issuePublication(hosted.machine.id, stationId, expectedFingerprint) }),
          ...(retainedInvocationId === undefined
            ? {}
            : {
                invocationId: retainedInvocationId,
                retainAnswer: true,
              }),
        }, { signal }).catch((error: unknown) => {
          if (!stopped && currentIntent() && !isUnavailable(hosted.machine.id, error) && refusalOf(stationId, hosted.machine.id, expectedFingerprint) !== undefined) {
            refuseActivation(stationId, hosted.machine.id, expectedFingerprint, error)
          }
          throw error
        }),
        expectedFingerprint,
        hosted.transferDigest,
      )
      if (stopped || !currentIntent()) throw noUpdate(stationId)
      const currentDeclaration = ownership.get(stationId)
      if (currentDeclaration !== declaration) {
        const historicalCompletion =
          declaration !== undefined &&
          currentDeclaration !== undefined &&
          currentDeclaration.machine.id === declaration.machine.id &&
          currentDeclaration.directory === declaration.directory &&
          currentDeclaration.directoryName === declaration.directoryName
        if (!historicalCompletion) throw noUpdate(stationId)
        if (retainedInvocationId !== undefined) {
          decodeActivation(
            await client.rpc("host.activate", {
              invocationId: retainedInvocationId,
              acknowledgeAnswer: true,
            }, { signal }),
            expectedFingerprint,
            hosted.transferDigest,
          )
          if (stopped || !currentIntent()) throw noUpdate(stationId)
        }
        return { fingerprint: receipt.fingerprint, revision: receipt.revision }
      }
      const confirmed =
        declaration === undefined
          ? false
          : await ownership.confirm(generation)
      if (stopped || !currentIntent()) throw noUpdate(stationId)
      const confirmedDeclaration = ownership.get(stationId)
      if (confirmedDeclaration !== declaration) throw noUpdate(stationId)
      if (retainedInvocationId !== undefined) {
        decodeActivation(
          await client.rpc("host.activate", {
            invocationId: retainedInvocationId,
            acknowledgeAnswer: true,
          }, { signal }),
          expectedFingerprint,
          hosted.transferDigest,
        )
        if (stopped || !currentIntent()) throw noUpdate(stationId)
        const acknowledgedDeclaration = ownership.get(stationId)
        if (acknowledgedDeclaration !== declaration) throw noUpdate(stationId)
      }
      if (confirmed && ownership.isCurrentGeneration(generation)) {
        hosted.activeFingerprint = receipt.fingerprint
        forgetRefusal(stationId)
        machineActivationCommitted(hosted.machine.id)
        pruneViewSources(hosted.machine.id, stationId)
      }
      return {
        fingerprint: receipt.fingerprint,
        revision: receipt.revision,
      }
      }, async () => {
        throw noUpdate(stationId)
      })
    },
    publicationReceipt: (stationId, fingerprint, invocationId) => admit(async signal => {
      const hosted = stations.get(stationId), declaration = ownership.get(stationId)
      if (!hosted || !declaration || hosted.syncedFingerprint !== fingerprint) throw noUpdate(stationId)
      const client = currentHostedClient(hosted)
      if (client === undefined) throw hostedUnreachable(hosted)
      const generation: RemoteActivationGeneration = { stationId, machineId: hosted.machine.id, sourceDirectory: hosted.directory,
        sourceName: hosted.directoryName, fingerprint, transferDigest: hosted.transferDigest }
      const decode = (value: unknown) => {
        if (!isRecord(value) || !hasExactKeys(value, ["fingerprint", "transferDigest", "revision", "machine", "viewStatus"]) ||
            value.machine !== hosted.machine.id || !["absent", "built", "failed"].includes(value.viewStatus as string)) throw new Error("The hosted publication receipt was refused.")
        const activation = decodeActivation({ fingerprint: value.fingerprint, transferDigest: value.transferDigest, revision: value.revision }, fingerprint, hosted.transferDigest)
        if (activation.revision < 1) throw new Error("The hosted publication receipt was refused.")
        return { fingerprint, revision: activation.revision, machine: hosted.machine.id, viewStatus: value.viewStatus as "absent" | "built" | "failed" }
      }
      const publication = await options.issuePublication?.(hosted.machine.id, stationId, fingerprint)
      const receipt = decode(await client.rpc("host.activate", { machineId: hosted.machine.id, stationId, fingerprint,
        transferDigest: hosted.transferDigest, publicationReceipt: true, invocationId, retainAnswer: true,
        ...(publication === undefined ? {} : { publication }) }, { signal }))
      if (stopped || ownership.get(stationId) !== declaration) throw noUpdate(stationId)
      if (!(await ownership.confirm(generation)) || !ownership.isCurrentGeneration(generation)) throw noUpdate(stationId)
      const acknowledged = decode(await client.rpc("host.activate", { invocationId, acknowledgeAnswer: true }, { signal }))
      if (stopped || ownership.get(stationId) !== declaration || JSON.stringify(acknowledged) !== JSON.stringify(receipt)) throw noUpdate(stationId)
      hosted.activeFingerprint = fingerprint
      machineActivationCommitted(hosted.machine.id)
      pruneViewSources(hosted.machine.id, stationId)
      return receipt
    }, async () => { throw noUpdate(stationId) }),
    clientForStation: (stationId) => {
      const hosted = stations.get(stationId)
      if (hosted !== undefined) return currentHostedClient(hosted)
      const machineId = ownership.get(stationId)?.machine.id
      return machineId === undefined
        ? undefined
        : machines.get(machineId)?.supervisor.currentClient()
    },
    clientForMachine: (machineId) =>
      machines.get(machineId)?.supervisor.currentClient(),
    linkGeneration: (machineId) => machines.get(machineId)?.supervisor.linkGeneration(),
    updatingTo: (machineId) => {
      const managed = machines.get(machineId)
      if (managed === undefined) return null
      const to = managed.supervisor.updatingTo()
      return to === null ? null : { label: managed.machine.label, to }
    },
    unreachableCause: (machineId) => machines.get(machineId)?.supervisor.unreachableCause(),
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
      const at = options.clock.now()
      if (lastRearm?.reason !== reason || at - lastRearm.at >= REARM_LOG_COALESCE_MS) {
        lastRearm = { reason, at }
        options.log.info(`[tend] connections re-armed (${reason}): ${machines.size} machine(s) start their redial over.`)
      }
      for (const { supervisor } of machines.values()) supervisor.rearm()
    },
    machineForStation: (stationId) => ownership.get(stationId)?.machine.id,
    terminalForStation: (stationId) => {
      return ownership.get(stationId)?.terminalId
    },
    actionListings: async () => {
      const hosts = new Map<string, Map<string, string>>()
      for (const declaration of ownership.values()) {
        const owned = hosts.get(declaration.machine.id) ?? new Map<string, string>()
        owned.set(declaration.stationId, declaration.host)
        hosts.set(declaration.machine.id, owned)
      }
      const read = async ([machineId, owned]: [string, ReadonlyMap<string, string>]): Promise<StationActionListing[]> => {
        const client = machines.get(machineId)?.supervisor.currentClient()
        if (client === undefined) return []
        try {
          return listingsFromMachine(decodeStationActions(await client.rpc(STATION_ACTIONS_PROCEDURE, {})), owned)
        } catch {
          return []
        }
      }
      return (await Promise.all([...hosts].map(read))).flat()
    },
    machineIds: () => {
      const ids = new Set(machines.keys())
      for (const { machine } of ownership.values()) ids.add(machine.id)
      for (const entry of ownership.suspendedValues()) ids.add(entry.machineId)
      return [...ids].sort((left, right) => left.localeCompare(right))
    },
    withPublicationAuthorityGate: async (machineId, run) => {
      if (!scope.accepting) throw new Error("Publication authority reconciliation is shutting down.")
      if (publicationAuthorityGated || admittedOperations !== 0) throw new PublicationAuthorityBusy()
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
    publicationAuthorityReferenceDigest: machineId => publicationHash(publicationReferences(machineId).sort((left, right) => `${left.stationId}:${left.generation}`.localeCompare(`${right.stationId}:${right.generation}`))),
    wrapAttach: (machineId, command) => {
      const machine = machines.get(machineId)?.machine
      if (machine === undefined) {
        throw new MachineUnavailable({ machineId })
      }
      return machine.wrapAttach(command)
    },
    views: {
      get: (stationId, fingerprint) => {
        if (options.merger.stationIsAmbiguous(stationId)) return undefined
        const machineId = ownership.get(stationId)?.machine.id
        return machineId === undefined
          ? undefined
          : viewSources.get(viewKey(machineId, stationId, fingerprint))
      },
    },
    stop,
  }
}
