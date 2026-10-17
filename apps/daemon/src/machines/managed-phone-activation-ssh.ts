import { machinePhoneProjection } from "./machine-phone-projection"
import { realClock } from "../runtime/timers"
/** SSH mechanics for a later phone enable on an already persistent machine.
 * The ordinary gateway must supply an admission fence before invoking this;
 * constructing this adapter alone does not expose a phone route. */

import type { ActiveGenerationIdentity } from "./provision-activation-filesystem"
import { deriveArtifactGeneration, type LinuxArtifactDescriptor } from "./artifact-generation"
import { createDaemonChannelClient } from "../transport/daemon-channel-client"
import { gatewayDocumentAt, encodeGatewayDocument, type HomeGrantLease } from "../phone/phone-gateway"
import { relayOriginOf, relayUrlForStateDirectory } from "../phone/relay-url"
import { routePath } from "../../../../packages/protocol/src/route-relay-wire"
import { openMachineEndpointLedger, recordedRouteOf, type MachineEndpointLedgerOwner, type MachineEndpointIntent } from "./machine-endpoint-ledger"
import { runManagedPhoneActivation, runPendingPhoneReproof, runPendingPhoneRetreat,
  type PendingPhonePin } from "./managed-phone-activation"
import { createManagedPhoneActivationIntent, managedPhoneActivationIntentCommand,
  managedPhoneActivationIntentPublication, type ManagedPhoneActivationIntent } from "./managed-phone-activation-intent"
import { prepareManagedPhoneTransientProbe, planManagedPhoneTransientProbe,
  type ManagedPhoneTransientProbePlan } from "./managed-phone-transient-probe"
import { runManagedPhoneTransientOverSsh } from "./managed-phone-transient-ssh"
import { PHONE_FILES_PROVED, inertPersistentBindingProofCommand,
  publishedPhoneFilesProofCommand } from "./managed-phone-activation-ssh-commands"
import { managedPhoneFilesCommand, endpointKeyCommand, routeFromEndpointKeyAnswer } from "./managed-phone-files"
import { decodeMachineSealBinding, type MachineSealBinding, type MachineSealBindingRequest } from "./machine-endpoint"
import type { SshConnection } from "./machine-ssh"
import { probePhoneEndpoint, publishMachineGatewayCommand } from "./remote-maintenance-bootstrap-ssh"
import { publishPrivateRemoteFileCommand } from "./remote-maintenance-commands"
import { observePersistentRemoteDaemon, provePersistentRemoteDaemonAdoption } from "./persistent-remote-daemon-adoption"
import { proveRemoteUserServiceQuiescent, type RemoteUserServicePlan } from "./remote-user-service"
import type { ManagedPhoneTransitionGate, ManagedPhoneTransitionTurn } from "./managed-phone-transition-gate"
import type { ManagedClientFence } from "./managed-client-admission"
import { managedPhoneRecoveryReadCommand, recoverManagedPhoneInsideTransition } from "./managed-phone-activation-recovery-ssh"
import { TEND_BUILD_ID } from "../../../../packages/protocol/src/wire-vocabulary"

const token = (): string => crypto.randomUUID().replaceAll("-", "")
const cancelled = (): Error => new Error("The managed machine phone activation was cancelled.")
const assertActive = (signal: AbortSignal | undefined): void => { if (signal?.aborted) throw cancelled() }

/** `SshConnection.runRemote` joins its runner after a caller-signal abort.
 * Never race it with the signal: the lease must cover the actual SSH exit. */
const joinedRemote = async (
  connection: SshConnection,
  argv: readonly string[],
  signal: AbortSignal | undefined,
  stdin?: string,
): ReturnType<SshConnection["runRemote"]> => {
  assertActive(signal)
  let answer: Awaited<ReturnType<SshConnection["runRemote"]>>
  try {
    answer = await connection.runRemote(argv, {
      ...(stdin === undefined ? {} : { stdin }),
      ...(signal === undefined ? {} : { signal }),
    })
  } catch (error) {
    assertActive(signal)
    throw error
  }
  assertActive(signal)
  return answer
}

const requireRemote = async (
  connection: SshConnection,
  argv: readonly string[],
  signal: AbortSignal | undefined,
  stdin?: string,
  expected?: string,
): Promise<void> => {
  const answer = await joinedRemote(connection, argv, signal, stdin)
  if (answer.exitCode !== 0 || (expected !== undefined && answer.stdout !== expected)) {
    throw new Error("The managed machine phone activation command was refused.")
  }
}

/** An explicit repair action for a disabled home may retreat a failed first
 * cutover that never saved a pin. It stops and restarts the persistent service,
 * so ordinary background setup must not invoke it silently. The caller
 * supplies the standing managed connection and service plan; this function
 * proves the exact running service from remote unit/process/active
 * artifact/health observations before clearing durable pending admission. */
export const retreatPendingManagedPhoneOverSsh = async (input: Readonly<{
  connection: SshConnection
  service: RemoteUserServicePlan
  stateDirectory: string
  endpointLedgers?: MachineEndpointLedgerOwner
  transitionGate: ManagedPhoneTransitionGate
  fenceManagedClient: () => Promise<ManagedClientFence>
  restoreManagedClient: (token: ManagedClientFence) => Promise<void>
  operations?: Readonly<{
    provePersistentStopped?: () => Promise<void>
    observePersistent?: typeof observePersistentRemoteDaemon
  }>
}>): Promise<void> => {
  const { connection, service } = input
  if (typeof input.fenceManagedClient !== "function" ||
      typeof input.restoreManagedClient !== "function" || input.transitionGate === undefined) {
    throw new Error("Pending machine phone retreat needs its client fence and transition gate.")
  }
  await input.transitionGate.run(connection.id, async () => {
    const gateway = await gatewayDocumentAt(input.stateDirectory).load()
    if (gateway.enabled === true || gateway.home === undefined) {
      throw new Error("Only a disabled home can retreat an unpinned machine phone activation.")
    }
    const ledger = await (input.endpointLedgers?.forInstallation(gateway.home.id) ?? openMachineEndpointLedger({ stateDirectory: input.stateDirectory, installationId: gateway.home.id }))
    const prior = ledger.entries().find(entry => entry.machineId === connection.id)
    if (prior === undefined || prior.route.kind !== "recorded" ||
        prior.route.phoneActivationPending !== true || prior.route.fingerprint !== undefined) {
      throw new Error("There is no unpinned pending machine phone route to retreat.")
    }
    const priorRoute = prior.route.machineRouteId
    let fenceToken: ManagedClientFence | undefined
    await runPendingPhoneRetreat({
      fenceManagedClient: async () => {
        fenceToken = await input.fenceManagedClient()
        if (fenceToken === undefined) throw new Error("The managed client fence has no committed generation.")
      },
      proveMarkerAbsent: async () => {
        await requireRemote(connection, managedPhoneRecoveryReadCommand(service), undefined,
          undefined, "missing-v1\n")
      },
      stopAndProvePersistent: async () => {
        await requireRemote(connection, service.lifecycle.stop, undefined)
        if (input.operations?.provePersistentStopped !== undefined) {
          await input.operations.provePersistentStopped()
        } else {
          await proveRemoteUserServiceQuiescent(service, argv => joinedRemote(connection, argv, undefined))
        }
      },
      provePhoneFilesAbsent: async () => {
        const command = managedPhoneFilesCommand({ runtimePath: service.daemon.active.runtimePath,
          stateDirectory: service.daemon.stateDirectory, ownerUid: service.owner.uid,
          action: "prepare", gateway: "", relay: "", route: "" })
        await requireRemote(connection, command.argv, undefined, command.stdin, "managed-phone-inert-v1\n")
      },
      provePersistentInert: async () => {
        await requireRemote(connection, service.lifecycle.start, undefined)
        await (input.operations?.observePersistent ?? observePersistentRemoteDaemon)(
          service, argv => joinedRemote(connection, argv, undefined))
        const command = inertPersistentBindingProofCommand({ runtimePath: service.daemon.active.runtimePath,
          socketPath: service.daemon.socket.path,
          request: { version: 1, machineId: connection.id, installationId: prior.installationId,
            machineRouteId: priorRoute },
        })
        await requireRemote(connection, command, undefined, undefined, "inert-v1\n")
      },
      clearPendingWithoutPin: async () => {
        const cleared = await ledger.clearPhoneActivationPendingWithoutPin(connection.id)
        if (cleared.route.kind !== "recorded" || cleared.route.phoneActivationPending === true || cleared.route.fingerprint !== undefined) {
          throw new Error("The unpinned machine phone route remains pending after retreat.")
        }
      },
      releaseManagedClient: async () => {
        if (fenceToken === undefined) throw new Error("The managed client was not fenced before retreat.")
        await input.restoreManagedClient(fenceToken)
      },
    })
  })
}

export type ManagedPhoneActivationSshInput = Readonly<{
  readonly connection: SshConnection
  readonly service: RemoteUserServicePlan
  readonly stateDirectory: string
  readonly endpointLedgers?: MachineEndpointLedgerOwner
  readonly localSocketPath: string
  readonly activeIdentity: ActiveGenerationIdentity
  /** Installed only after the home gateway exists; never found via global
   * state. The adapter refuses before enrollment when it is absent. */
  readonly withHomeGrantLease: HomeGrantLease
  /** Converge the sole machine grant owner while this exact home snapshot is leased. */
  readonly synchronizeGrants?: (signal: AbortSignal) => Promise<void>
  readonly transitionGate: ManagedPhoneTransitionGate
  /** The validated local descriptor of this exact active generation; its
   * distinct phone-only artifact must also prove on the remote machine. */
  readonly artifactDescriptor: LinuxArtifactDescriptor
  /** Takes admission away from every already-issued managed client. */
  readonly fenceManagedClient: () => Promise<ManagedClientFence>
  /** Reopen only the exact fence generation returned by that admission. */
  readonly restoreManagedClient: (fence: ManagedClientFence) => Promise<void>
  readonly sleep?: (milliseconds: number) => Promise<void>
  readonly relayUrl?: string
  readonly environment: Readonly<Record<string, string | undefined>>
  readonly transientMaximumSeconds?: number
  /** Injectable transport operations let the adapter be exercised against a
   * local fake SSH endpoint without opening a relay or daemon socket. */
  readonly operations?: Readonly<{
    provePersistent?: typeof provePersistentRemoteDaemonAdoption
    readBinding?: (request: MachineSealBindingRequest, signal?: AbortSignal) => Promise<MachineSealBinding>
    probeEndpoint?: typeof probePhoneEndpoint
    provePersistentStopped?: (signal?: AbortSignal) => Promise<void>
    provePersistentInert?: (signal: AbortSignal) => Promise<void>
    probeTransient?: (plan: ManagedPhoneTransientProbePlan, signal: AbortSignal) => Promise<MachineSealBinding>
    recoverInsideTransition?: (turn: ManagedPhoneTransitionTurn,
      restoreAfterInertProof: (token: ManagedClientFence) => Promise<void>) => Promise<boolean>
    confirmBinding?: (binding: MachineSealBinding, persist: () => Promise<void>) => Promise<void>
    clearPendingWithoutPin?: (machineId: string) => Promise<void>
  }>
}>

export const activateManagedPhoneOverSsh = async (input: ManagedPhoneActivationSshInput): Promise<MachineSealBinding> => {
  const { connection, service } = input
  if (typeof input.withHomeGrantLease !== "function" || input.transitionGate === undefined ||
      typeof input.fenceManagedClient !== "function" || typeof input.restoreManagedClient !== "function") {
    throw new Error("The managed machine phone activation needs its home lease, client fence and exact recovery.")
  }
  const descriptor = input.artifactDescriptor
  const probeFact = descriptor?.phoneProbeBundle
  if (probeFact === undefined || descriptor.runtime.sha256 !== input.activeIdentity.runtimeDigest ||
      descriptor.runtime.bytes !== input.activeIdentity.runtimeBytes ||
      descriptor.daemonBundle.sha256 !== input.activeIdentity.bundleDigest ||
      descriptor.daemonBundle.bytes !== input.activeIdentity.bundleBytes) {
    throw new Error("The active managed machine has no descriptor-pinned phone-only probe.")
  }
  return input.transitionGate.run(connection.id, async turn => {
  const clearRecoveredPending = async (): Promise<void> => {
    const currentHome = await gatewayDocumentAt(input.stateDirectory).load()
    if (currentHome.home === undefined) throw new Error("The recovered machine phone home identity is unavailable.")
    const currentLedger = await (input.endpointLedgers?.forInstallation(currentHome.home.id) ?? openMachineEndpointLedger({ stateDirectory: input.stateDirectory, installationId: currentHome.home.id }))
    const standing = currentLedger.entries().find(entry => entry.machineId === connection.id)
    if (standing === undefined) {
      throw new Error("The recovered machine phone endpoint is missing.")
    }
    if (standing.route.phoneActivationPending !== true) return
    if (standing.route.kind === "recorded" && standing.route.fingerprint !== undefined) {
      throw new Error("A durable phone pin was observed after an unacknowledged confirmation; explicit reconciliation is required.")
    }
    if (input.operations?.clearPendingWithoutPin !== undefined) {
      await input.operations.clearPendingWithoutPin(connection.id)
    } else {
      await currentLedger.clearPhoneActivationPendingWithoutPin(connection.id)
    }
  }
  const restoreAfterInertProof = async (token: ManagedClientFence): Promise<void> => {
    await clearRecoveredPending()
    await input.restoreManagedClient(token)
  }
  const recoverPending = () => input.operations?.recoverInsideTransition === undefined
    ? recoverManagedPhoneInsideTransition({ connection, service, stateDirectory: input.stateDirectory,
        endpointLedgers: input.endpointLedgers, transitionGate: input.transitionGate, fenceManagedClient: input.fenceManagedClient,
        restoreManagedClient: restoreAfterInertProof }, turn)
    : input.operations.recoverInsideTransition(turn, restoreAfterInertProof)
  const recoveredAtEntry = await recoverPending()
  const gateway = await gatewayDocumentAt(input.stateDirectory).load()
  if (gateway.enabled !== true || gateway.home === undefined) {
    throw new Error("Phone access must be enabled on this Tend installation before machine enrollment.")
  }
  const home = gateway.home
  const projection = encodeGatewayDocument(machinePhoneProjection(gateway))
  const proveHomeProjection = async (signal?: AbortSignal): Promise<void> => {
    assertActive(signal)
    const latest = await gatewayDocumentAt(input.stateDirectory).load()
    assertActive(signal)
    if (latest.enabled !== true || latest.home?.id !== home.id ||
        encodeGatewayDocument(machinePhoneProjection(latest)) !== projection) {
      throw new Error("The installation phone grants changed during machine activation.")
    }
  }
  const configuredRelayUrl = input.relayUrl ?? await relayUrlForStateDirectory(input.stateDirectory, input.environment)
  const relayUrl = relayOriginOf(configuredRelayUrl)
  const ledger = await (input.endpointLedgers?.forInstallation(home.id) ?? openMachineEndpointLedger({ stateDirectory: input.stateDirectory, installationId: home.id }))
  const prior = ledger.entries().find(entry => entry.machineId === connection.id)
  if (prior !== undefined && prior.route.kind === "recorded" &&
      prior.route.fingerprint !== undefined && prior.route.phoneActivationPending !== true) {
    throw new Error("The managed machine phone route is already ready.")
  }
  let intent: MachineEndpointIntent | undefined
  let activationIntent: ManagedPhoneActivationIntent | undefined
  let transientPlan: ManagedPhoneTransientProbePlan | undefined
  let fenceAttempted = false
  let stopAttempted = false
  let fenceToken: ManagedClientFence | undefined
  let earlyPendingFence = false
  let pendingOwnsFence = prior !== undefined && prior.route.kind === "recorded" && prior.route.phoneActivationPending === true
  if (prior !== undefined && prior.route.kind === "recorded" && prior.route.phoneActivationPending === true &&
      (recoveredAtEntry || prior.route.fingerprint === undefined)) {
    /* A crashed pending row can have partial files even without a marker or
     * pin. Revoke every issued managed handle before the read-only custody
     * check; an uncertain fence never releases admission. */
    fenceAttempted = true
    fenceToken = await input.fenceManagedClient()
    if (fenceToken === undefined) throw new Error("The managed client fence has no committed generation.")
    earlyPendingFence = true
  }
  const recordedRoute = (): string => {
    if (intent === undefined) return ""
    const route = recordedRouteOf(intent)
    return route === undefined ? "" : route
  }
  const fileCommand = (action: "prepare" | "restore") => managedPhoneFilesCommand({
    runtimePath: service.daemon.active.runtimePath,
    stateDirectory: service.daemon.stateDirectory,
    ownerUid: service.owner.uid,
    action,
    gateway: projection,
    relay: `${relayUrl}\n`,
    route: recordedRoute(),
  })
  const expectedHealth = {
    service,
    expectedActiveIdentity: input.activeIdentity,
    expectedHealth: {
      buildId: TEND_BUILD_ID,
      generation: deriveArtifactGeneration(input.activeIdentity.runtimeDigest, input.activeIdentity.bundleDigest),
    },
  }
  const proveLocal = async (signal: AbortSignal | undefined) => {
    assertActive(signal)
    await (input.operations?.provePersistent ?? provePersistentRemoteDaemonAdoption)(expectedHealth, argv => joinedRemote(connection, argv, signal))
    assertActive(signal)
  }
  const proveStopped = async (signal: AbortSignal | undefined) => {
    if (input.operations?.provePersistentStopped !== undefined) {
      await input.operations.provePersistentStopped(signal)
    } else {
      await proveRemoteUserServiceQuiescent(service, argv => joinedRemote(connection, argv, signal))
    }
    assertActive(signal)
  }
  const bindingRequest = (): MachineSealBindingRequest => {
    if (intent === undefined) throw new Error("The machine endpoint was not recorded.")
    const route = recordedRouteOf(intent)
    if (route === undefined) throw new Error("The machine endpoint route was not recorded.")
    return { version: 1, machineId: connection.id, installationId: intent.installationId,
      machineRouteId: route }
  }
  const marker = (): ManagedPhoneActivationIntent => {
    if (activationIntent === undefined) throw new Error("The machine phone activation marker was not prepared.")
    return activationIntent
  }
  const plan = (): ManagedPhoneTransientProbePlan => {
    if (transientPlan === undefined) throw new Error("The phone-only transient was not planned.")
    return transientPlan
  }
  const proveInert = async (signal: AbortSignal): Promise<void> => {
    assertActive(signal)
    if (input.operations?.provePersistentInert !== undefined) {
      await input.operations.provePersistentInert(signal)
    } else {
      await proveLocal(signal)
      const command = inertPersistentBindingProofCommand({
        runtimePath: service.daemon.active.runtimePath,
        socketPath: service.daemon.socket.path, request: bindingRequest(),
      })
      await requireRemote(connection, command, signal, undefined, "inert-v1\n")
    }
    assertActive(signal)
  }
  const proveNormalRoute = async (signal: AbortSignal, pin: PendingPhonePin,
    previousDaemonId?: string): Promise<MachineSealBinding> => {
    await proveLocal(signal)
    await proveHomeProjection(signal)
    await connection.forward(input.localSocketPath, service.daemon.socket.path, { signal })
    assertActive(signal)
    const request = bindingRequest()
    const raw = input.operations?.readBinding === undefined
      ? await (async () => {
          const client = createDaemonChannelClient({ timers: realClock, now: realClock.now, socketPath: input.localSocketPath, machineId: connection.id })
          if (client.readMachineSealBinding === undefined) throw new Error("The machine binding read is unavailable.")
          return client.readMachineSealBinding(request, { signal })
        })()
      : await input.operations.readBinding(request, signal)
    assertActive(signal)
    const normal = decodeMachineSealBinding(raw, request)
    if (normal === undefined || normal.machineId !== pin.machineId ||
        normal.installationId !== pin.installationId || normal.machineRouteId !== pin.machineRouteId ||
        normal.fingerprint !== pin.fingerprint ||
        (previousDaemonId !== undefined && normal.daemonInstanceId === previousDaemonId)) {
      throw new Error("The normal machine phone binding did not retain the durable pin and exact route.")
    }
    const url = new URL(relayUrl)
    if (url.protocol === "ws:") url.protocol = "http:"
    else if (url.protocol === "wss:") url.protocol = "https:"
    url.pathname = routePath(request.machineRouteId, "pipe")
    url.search = ""
    url.hash = ""
    await (input.operations?.probeEndpoint ?? probePhoneEndpoint)({ clock: realClock, baseUrl: url.toString(), binding: normal,
      expectedGeneration: expectedHealth.expectedHealth.generation, signal,
      ...(input.sleep === undefined ? {} : { sleep: input.sleep }),
    })
    await proveHomeProjection(signal)
    return normal
  }
  if (prior !== undefined && prior.route.kind === "recorded" && prior.route.phoneActivationPending === true &&
      prior.route.fingerprint !== undefined && !recoveredAtEntry) {
    const priorRoute = prior.route
    const priorFingerprint = prior.route.fingerprint
    intent = prior
    activationIntent = createManagedPhoneActivationIntent({
      installationRoot: service.daemon.root, stateDirectory: service.daemon.stateDirectory,
      ownerUid: service.owner.uid, endpoint: { machineId: prior.machineId, installationId: prior.installationId },
      artifactGeneration: expectedHealth.expectedHealth.generation, gateway, relayUrl,
    })
    const pin: PendingPhonePin = { machineId: prior.machineId, installationId: prior.installationId,
      machineRouteId: priorRoute.machineRouteId, fingerprint: priorFingerprint }
    return runPendingPhoneReproof(pin, {
      withGrantLease: work => input.withHomeGrantLease(gateway, work),
      fenceManagedClient: async signal => {
        assertActive(signal)
        fenceAttempted = true
        fenceToken = await input.fenceManagedClient()
        if (fenceToken === undefined) throw new Error("The managed client fence has no committed generation.")
        assertActive(signal)
      },
      proveFinalHome: async signal => { await proveHomeProjection(signal); await input.synchronizeGrants?.(signal) },
      provePublishedFiles: async signal => {
        const command = managedPhoneActivationIntentCommand({ action: "read",
          runtimePath: service.daemon.active.runtimePath, stateDirectory: service.daemon.stateDirectory,
          ownerUid: service.owner.uid, intent: marker(),
        })
        await requireRemote(connection, command, signal, undefined, "missing-v1\n")
        const proof = publishedPhoneFilesProofCommand({
          runtimePath: service.daemon.active.runtimePath,
          stateDirectory: service.daemon.stateDirectory, ownerUid: service.owner.uid,
          fingerprint: pin.fingerprint, gateway: projection, relay: `${relayUrl}\n`,
          route: priorRoute.machineRouteId,
        })
        await requireRemote(connection, proof.argv, signal, proof.stdin, PHONE_FILES_PROVED)
      },
      startPersistentNormal: signal => requireRemote(connection, service.lifecycle.start, signal),
      proveNormalRoute: signal => proveNormalRoute(signal, pin),
      confirmReady: async (normal, signal) => {
        assertActive(signal)
        const ready = await ledger.confirmPhoneActivationReady(normal)
        if (ready.route.kind !== "recorded" || ready.route.phoneActivationPending === true) throw new Error("The machine phone route remains pending after proof.")
        assertActive(signal)
      },
      releaseManagedClient: async signal => {
        assertActive(signal)
        if (fenceToken === undefined) throw new Error("The managed client was not fenced.")
        await input.restoreManagedClient(fenceToken)
        assertActive(signal)
      },
      keepFenced: async () => {
        fenceToken = await input.fenceManagedClient()
        if (fenceToken === undefined) throw new Error("The managed client fence is uncertain during reproof.")
      },
    })
  }
  return runManagedPhoneActivation({
    proveHomeEnabled: () => proveHomeProjection(),
    ensureEnrollment: async () => {
      intent = await ledger.ensure(connection.id)
      activationIntent = createManagedPhoneActivationIntent({
        installationRoot: service.daemon.root, stateDirectory: service.daemon.stateDirectory,
        ownerUid: service.owner.uid, endpoint: { machineId: connection.id, installationId: intent.installationId },
        artifactGeneration: expectedHealth.expectedHealth.generation, gateway, relayUrl,
      })
    },
    stageProjection: async () => {
      await proveLocal(undefined)
      const command = fileCommand("prepare")
      await requireRemote(connection, command.argv, undefined, command.stdin, "managed-phone-inert-v1\n")
    },
    withGrantLease: work => input.withHomeGrantLease(gateway, work),
    proveFinalHome: async signal => { await proveHomeProjection(signal); await input.synchronizeGrants?.(signal) },
    fenceManagedClient: async signal => {
      assertActive(signal)
      if (earlyPendingFence && fenceToken !== undefined) return
      fenceAttempted = true
      fenceToken = await input.fenceManagedClient()
      if (fenceToken === undefined) throw new Error("The managed client fence has no committed generation.")
      assertActive(signal)
    },
    markPending: async signal => {
      assertActive(signal)
      pendingOwnsFence = true
      const marked = await ledger.markPhoneActivationPending(connection.id)
      if (marked.route.phoneActivationPending !== true) throw new Error("The machine phone route did not enter pending admission.")
      assertActive(signal)
    },
    releaseFenceUnlessPending: async () => {
      if (fenceToken === undefined || pendingOwnsFence) return
      const token = fenceToken
      fenceToken = undefined
      await input.restoreManagedClient(token)
    },
    prepareMarkedCandidate: signal => prepareManagedPhoneTransientProbe({
      fenceManagedClient: async () => {
        assertActive(signal)
        /* The coordinator joined this exact fence before committing the
         * pending ledger bit. The preparation helper rechecks its custody
         * immediately before it stops the persistent unit. */
        if (!fenceAttempted || fenceToken === undefined) throw new Error("The managed client fence was not held before marker publication.")
      },
      stopPersistent: async () => {
        stopAttempted = true
        await requireRemote(connection, service.lifecycle.stop, signal)
      },
      provePersistentStopped: () => proveStopped(signal),
      publishDurableIntent: async () => {
        const command = managedPhoneActivationIntentPublication({
          intent: marker(), ownerUid: service.owner.uid, token: token(),
        })
        await requireRemote(connection, command.argv, signal, command.stdin)
      },
      observeExactIntent: async () => {
        const command = managedPhoneActivationIntentCommand({
          action: "observe", runtimePath: service.daemon.active.runtimePath,
          stateDirectory: service.daemon.stateDirectory, ownerUid: service.owner.uid, intent: marker(),
        })
        await requireRemote(connection, command, signal, undefined, "present-v1\n")
      },
      publishProjection: async () => {
        await proveHomeProjection(signal)
        const command = publishMachineGatewayCommand({
          runtimePath: service.daemon.active.runtimePath,
          path: service.daemon.stateDirectory + "/gateway.json",
          ownerUid: service.owner.uid, contents: projection,
        })
        await requireRemote(connection, command.argv, signal, command.stdin, "tend-machine-gateway-published\n")
      },
      publishRelay: async () => {
        const command = publishPrivateRemoteFileCommand({
          path: service.daemon.stateDirectory + "/relay.url", ownerUid: service.owner.uid,
          contents: relayUrl + "\n", token: token(),
        })
        await requireRemote(connection, command.argv, signal, command.stdin)
      },
      mintEndpointKey: async () => {
        const command = endpointKeyCommand({
          runtimePath: service.daemon.active.runtimePath,
          stateDirectory: service.daemon.stateDirectory,
          ownerUid: service.owner.uid,
          machineId: connection.id,
          installationId: home.id,
          action: "mint",
        })
        const answer = await joinedRemote(connection, command, signal)
        const route = answer.exitCode === 0 ? routeFromEndpointKeyAnswer(answer.stdout) : undefined
        if (route === undefined) throw new Error("The managed machine phone activation command was refused.")
        intent = await ledger.recordRoute(connection.id, route)
        transientPlan = planManagedPhoneTransientProbe({
          service, machineId: connection.id, machineRouteId: route, intent: marker(),
          artifact: { path: service.daemon.active.directory + "/phone-probe.mjs",
            digest: probeFact.sha256, bytes: probeFact.bytes },
          token: token(), maximumSeconds: input.transientMaximumSeconds ?? 45,
        })
      },
    }),
    startPersistentInert: signal => requireRemote(connection, service.lifecycle.start, signal),
    provePersistentInert: proveInert,
    probeTransient: async signal => input.operations?.probeTransient === undefined
      ? runManagedPhoneTransientOverSsh({
          connection, service, plan: plan(), descriptor, relayUrl,
          expectedGeneration: expectedHealth.expectedHealth.generation, signal,
          provePersistentInert: proveInert,
          ...(input.operations?.probeEndpoint === undefined ? {} :
            { operations: { probeEndpoint: input.operations.probeEndpoint } }),
        })
      : input.operations.probeTransient(plan(), signal),
    confirmBinding: async (observed, signal) => {
      assertActive(signal)
      if (input.operations?.confirmBinding !== undefined) {
        await input.operations.confirmBinding(observed, async () => { await ledger.confirmBinding(observed) })
      }
      else await ledger.confirmBinding(observed)
      assertActive(signal)
    },
    stopPersistentInert: async signal => {
      stopAttempted = true
      await requireRemote(connection, service.lifecycle.stop, signal)
    },
    provePersistentStopped: signal => proveStopped(signal),
    clearExactIntent: async signal => {
      const command = managedPhoneActivationIntentCommand({
        action: "clear", runtimePath: service.daemon.active.runtimePath,
        stateDirectory: service.daemon.stateDirectory, ownerUid: service.owner.uid, intent: marker(),
      })
      await requireRemote(connection, command, signal, undefined, "cleared-v1\n")
    },
    startPersistentNormal: signal => requireRemote(connection, service.lifecycle.start, signal),
    proveNormalRoute: (transient, signal) => proveNormalRoute(signal, transient, transient.daemonInstanceId),
    confirmReady: async (normal, signal) => {
      assertActive(signal)
      const ready = await ledger.confirmPhoneActivationReady(normal)
      if (ready.route.kind !== "recorded" || ready.route.phoneActivationPending === true) throw new Error("The machine phone route remains pending after proof.")
      assertActive(signal)
    },
    releaseManagedClient: async signal => {
      assertActive(signal)
      if (fenceToken === undefined) throw new Error("The managed client was not fenced.")
      await input.restoreManagedClient(fenceToken)
      assertActive(signal)
    },
    recoverBeforePin: async () => {
      const recovered = await recoverPending()
      if (recovered) return
      if (fenceAttempted && fenceToken === undefined) {
        throw new Error("The managed client fence is uncertain; explicit reconciliation is required.")
      }
      if (stopAttempted) {
        await requireRemote(connection, service.lifecycle.stop, undefined)
        await proveStopped(undefined)
        const command = fileCommand("restore")
        await requireRemote(connection, command.argv, undefined, command.stdin, "managed-phone-inert-v1\n")
        await requireRemote(connection, service.lifecycle.start, undefined)
      }
      await proveLocal(undefined)
      const empty = fileCommand("prepare")
      await requireRemote(connection, empty.argv, undefined, empty.stdin, "managed-phone-inert-v1\n")
      if (recordedRoute() !== "") {
        const inert = inertPersistentBindingProofCommand({ runtimePath: service.daemon.active.runtimePath,
          socketPath: service.daemon.socket.path, request: bindingRequest() })
        await requireRemote(connection, inert, undefined, undefined, "inert-v1\n")
      }
      await clearRecoveredPending()
      if (fenceToken !== undefined) await input.restoreManagedClient(fenceToken)
    },
    keepFencedAfterPin: async () => {
      fenceToken = await input.fenceManagedClient()
      if (fenceToken === undefined) throw new Error("The managed client fence is uncertain after pinning.")
    },
  })
  })
}
