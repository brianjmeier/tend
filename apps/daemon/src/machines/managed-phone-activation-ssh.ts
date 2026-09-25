/** SSH mechanics for a later phone enable on an already persistent machine.
 * The ordinary gateway must supply an admission fence before invoking this;
 * constructing this adapter alone does not expose a phone route. */

import type { ActiveGenerationIdentity } from "./provision-activation-filesystem"
import { deriveArtifactGeneration } from "./artifact-generation"
import { createDaemonChannelClient } from "../transport/daemon-channel-client"
import { gatewayDocumentAt, encodeGatewayDocument } from "../phone/phone-gateway"
import { relayUrlForStateDirectory } from "../phone/relay-url"
import { enrollMachineEndpoint, machineEnrollmentUrl } from "./machine-enrollment-client"
import { encodeMachineEndpointCredential } from "./machine-endpoint-credential"
import { openMachineEndpointLedger, type MachineEndpointIntent } from "./machine-endpoint-ledger"
import { runManagedPhoneActivation } from "./managed-phone-activation"
import { managedPhoneFilesCommand } from "./managed-phone-files"
import type { MachineSealBinding, MachineSealBindingRequest } from "./machine-endpoint"
import type { SshConnection } from "./machine-ssh"
import { probePhoneEndpoint, machinePhoneProjection, publishMachineGatewayCommand } from "./remote-maintenance-bootstrap-ssh"
import { publishPrivateRemoteFileCommand } from "./remote-maintenance-commands"
import { provePersistentRemoteDaemonAdoption } from "./persistent-remote-daemon-adoption"
import type { RemoteUserServicePlan } from "./remote-user-service"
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

export const activateManagedPhoneOverSsh = async (input: {
  readonly connection: SshConnection
  readonly service: RemoteUserServicePlan
  readonly stateDirectory: string
  readonly localSocketPath: string
  readonly activeIdentity: ActiveGenerationIdentity
  /** Supplied by the home-grant lease. Forward work stops and joins on abort;
   * rollback still runs to retire any published route before returning. */
  readonly signal?: AbortSignal
  /** Takes admission away from every already-issued managed client. */
  readonly fenceManagedClient: () => Promise<void>
  /** Idempotently reopens admission after a verified pin or safe rollback. */
  readonly restoreManagedClient: () => Promise<void>
  readonly fetch?: typeof globalThis.fetch
  readonly sleep?: (milliseconds: number) => Promise<void>
  readonly relayUrl?: string
  /** Injectable transport operations let the adapter be exercised against a
   * local fake SSH endpoint without opening a relay or daemon socket. */
  readonly operations?: Readonly<{
    provePersistent?: typeof provePersistentRemoteDaemonAdoption
    enroll?: typeof enrollMachineEndpoint
    readBinding?: (request: MachineSealBindingRequest, signal?: AbortSignal) => Promise<MachineSealBinding>
    probeEndpoint?: typeof probePhoneEndpoint
  }>
}): Promise<MachineSealBinding> => {
  const { connection, service } = input
  const gateway = await gatewayDocumentAt(input.stateDirectory).load()
  if (gateway.enabled !== true || gateway.home === undefined) {
    throw new Error("Phone access must be enabled on this Tend installation before machine enrollment.")
  }
  const home = gateway.home
  const projection = encodeGatewayDocument(machinePhoneProjection(gateway))
  const proveHomeProjection = async (): Promise<void> => {
    assertActive(input.signal)
    const latest = await gatewayDocumentAt(input.stateDirectory).load()
    assertActive(input.signal)
    if (latest.enabled !== true || latest.home?.id !== home.id ||
        latest.home.secret !== home.secret ||
        encodeGatewayDocument(machinePhoneProjection(latest)) !== projection) {
      throw new Error("The installation phone grants changed during machine activation.")
    }
  }
  const relayUrl = input.relayUrl ?? await relayUrlForStateDirectory(input.stateDirectory)
  const enrollmentUrl = new URL(machineEnrollmentUrl(relayUrl))
  if (enrollmentUrl.protocol !== "https:" &&
      !(enrollmentUrl.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(enrollmentUrl.hostname))) {
    throw new Error("The machine relay must use TLS unless it is loopback.")
  }
  const ledger = await openMachineEndpointLedger({ stateDirectory: input.stateDirectory, installationId: home.id })
  let intent: MachineEndpointIntent | undefined
  let binding: MachineSealBinding | undefined
  let fenceAttempted = false
  let stopAttempted = false
  const credential = () => {
    if (intent === undefined) throw new Error("The machine endpoint was not enrolled.")
    return encodeMachineEndpointCredential(intent)
  }
  const fileCommand = (action: "prepare" | "restore") => managedPhoneFilesCommand({
    runtimePath: service.daemon.active.runtimePath,
    stateDirectory: service.daemon.stateDirectory,
    ownerUid: service.owner.uid,
    action,
    gateway: projection,
    relay: `${relayUrl}\n`,
    credential: credential(),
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
  await runManagedPhoneActivation({
    proveHomeEnabled: async () => {
      // Re-read at the cutover edge; a disabled or changed home cannot
      // reuse a stale enabled snapshot to enroll a route.
      await proveHomeProjection()
    },
    ensureEnrollment: async () => {
      assertActive(input.signal)
      intent = await ledger.ensure(connection.id)
      assertActive(input.signal)
      if (!intent.enrolled) {
        await (input.operations?.enroll ?? enrollMachineEndpoint)({ relayUrl, home: { ...home, generation: 0 }, intent, fetch: input.fetch })
        assertActive(input.signal)
        intent = await ledger.confirmEnrollment(intent)
        assertActive(input.signal)
      }
    },
    stageProjection: async () => {
      await proveLocal(input.signal)
      const command = fileCommand("prepare")
      await requireRemote(connection, command.argv, input.signal, command.stdin, "managed-phone-inert-v1\n")
    },
    fenceManagedClient: async () => {
      assertActive(input.signal)
      fenceAttempted = true
      await input.fenceManagedClient()
      assertActive(input.signal)
    },
    stopPersistent: async () => {
      stopAttempted = true
      await requireRemote(connection, service.lifecycle.stop, input.signal)
    },
    publishProjection: async () => {
      await proveHomeProjection()
      const command = publishMachineGatewayCommand({
        runtimePath: service.daemon.active.runtimePath,
        path: `${service.daemon.stateDirectory}/gateway.json`,
        ownerUid: service.owner.uid,
        contents: projection,
      })
      await requireRemote(connection, command.argv, input.signal, command.stdin, "tend-machine-gateway-published\n")
    },
    publishRelay: async () => {
      const command = publishPrivateRemoteFileCommand({
        path: `${service.daemon.stateDirectory}/relay.url`, ownerUid: service.owner.uid,
        contents: `${relayUrl}\n`, token: token(),
      })
      await requireRemote(connection, command.argv, input.signal, command.stdin)
    },
    publishCredential: async () => {
      await proveHomeProjection()
      const command = publishPrivateRemoteFileCommand({
        path: service.daemon.machineEndpoint.credentialPath, ownerUid: service.owner.uid,
        contents: credential(), token: token(),
      })
      await requireRemote(connection, command.argv, input.signal, command.stdin)
    },
    startPersistent: async () => {
      // The credential is standing but the service is stopped. A changed
      // grant set still has a chance to retreat without opening the route.
      await proveHomeProjection()
      await requireRemote(connection, service.lifecycle.start, input.signal)
    },
    provePhoneRoute: async () => {
      await proveLocal(input.signal)
      await proveHomeProjection()
      if (intent === undefined) throw new Error("The machine endpoint was not enrolled.")
      assertActive(input.signal)
      await connection.forward(input.localSocketPath, service.daemon.socket.path,
        input.signal === undefined ? undefined : { signal: input.signal })
      assertActive(input.signal)
      const request: MachineSealBindingRequest = {
        version: 1, machineId: connection.id,
        installationId: intent.installationId,
        machineRouteId: intent.machineRouteId,
      }
      if (input.operations?.readBinding !== undefined) {
        binding = await input.operations.readBinding(request, input.signal)
      } else {
        const client = createDaemonChannelClient({ socketPath: input.localSocketPath, machineId: connection.id })
        if (client.readMachineSealBinding === undefined) throw new Error("The machine binding read is unavailable.")
        binding = await client.readMachineSealBinding(request, input.signal === undefined ? undefined : { signal: input.signal })
      }
      assertActive(input.signal)
      const url = new URL(enrollmentUrl)
      url.pathname = `/i/${intent.installationId}/m/${intent.machineRouteId}/`
      await (input.operations?.probeEndpoint ?? probePhoneEndpoint)({
        baseUrl: url.toString(), binding,
        expectedGeneration: expectedHealth.expectedHealth.generation,
        ...(input.signal === undefined ? {} : { signal: input.signal }),
        ...(input.sleep === undefined ? {} : { sleep: input.sleep }),
      })
      assertActive(input.signal)
      await proveHomeProjection()
    },
    confirmBinding: async () => {
      if (binding === undefined) throw new Error("The machine seal was not observed.")
      assertActive(input.signal)
      await ledger.confirmBinding(binding)
      assertActive(input.signal)
    },
    releaseManagedClient: async () => {
      assertActive(input.signal)
      await input.restoreManagedClient()
    },
    restorePriorState: async () => {
      /* Failures after a stop can be ambiguous. Keep admission fenced until
       * the service is stopped, all exact published files are retired, and
       * the prior local service has passed the same identity proof. Rollback
       * uses bounded SSH commands even after the lease signal aborted; the
       * callback does not settle until they finish or refuse. */
      if (stopAttempted) {
        await requireRemote(connection, service.lifecycle.stop, undefined)
        const command = fileCommand("restore")
        await requireRemote(connection, command.argv, undefined, command.stdin, "managed-phone-inert-v1\n")
        await requireRemote(connection, service.lifecycle.start, undefined)
        await proveLocal(undefined)
      }
      if (fenceAttempted) await input.restoreManagedClient()
    },
  })
  if (binding === undefined) throw new Error("The machine seal was not observed.")
  return binding
}
