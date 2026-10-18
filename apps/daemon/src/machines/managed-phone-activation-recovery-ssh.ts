/** SSH recovery of one interrupted, ordinary managed machine phone cutover.
 * A present or uncertain marker fences every managed client before its bytes
 * are interpreted. No phone route is opened by this adapter. */

import { createHash } from "node:crypto"

import { deriveArtifactGeneration } from "./artifact-generation"
import { managedPhoneActivationIntentCommand, decodeManagedPhoneActivationIntent,
  managedPhoneActivationIntentPath, type ManagedPhoneActivationIntent } from "./managed-phone-activation-intent"
import { recoverPendingManagedPhoneActivation } from "./managed-phone-activation-recovery"
import { managedPhoneFilesCommand, recoveryEndpointKeyCommand, recoveryEndpointKeyAgrees } from "./managed-phone-files"
import { openMachineEndpointLedger, recordedRouteOf, type MachineEndpointLedgerOwner } from "./machine-endpoint-ledger"
import type { SshConnection, SshCommandResult } from "./machine-ssh"
import { observePersistentRemoteDaemon } from "./persistent-remote-daemon-adoption"
import { decodeActiveGenerationIdentity, READ_ACTIVE_GENERATION_IDENTITY,
  sameActiveGenerationIdentity, type ActiveGenerationIdentity } from "./provision-activation-filesystem"
import { proveRemoteUserServiceQuiescent, type RemoteUserServicePlan } from "./remote-user-service"
import { gatewayDocumentAt } from "../phone/phone-gateway"
import type { ManagedPhoneTransitionGate, ManagedPhoneTransitionTurn } from "./managed-phone-transition-gate"
import type { ManagedClientFence } from "./managed-client-admission"

const refused = (): Error => new Error("The managed machine phone activation recovery was refused.")
const digest = (text: string): string => createHash("sha256").update(text).digest("hex")

/** The shell only handles a missing root/marker; a present marker is read by
 * the active Bun runtime with stable inode, owner and mode checks. A missing
 * runtime under a present marker is an uncertain recovery and stays fenced. */
export const managedPhoneRecoveryReadCommand = (service: RemoteUserServicePlan): readonly string[] => [
  "/bin/sh", "-c", String.raw`
set -eu
set -f
[ "$#" = 4 ]
root=$1; marker=$2; uid=$3; runtime=$4
[ "$marker" = "$root/managed-phone-activation-v1.intent" ]
if [ ! -e "$root" ] && [ ! -L "$root" ]; then printf 'missing-v1\n'; exit 0; fi
[ -d "$root" ]; [ ! -L "$root" ]
file_uid() { stat -c %u "$1" 2>/dev/null || stat -f %u "$1"; }
file_mode() { stat -c %a "$1" 2>/dev/null || stat -f %Lp "$1"; }
[ "$(file_uid "$root")" = "$uid" ]; [ "$(file_mode "$root")" = 700 ]
if [ ! -e "$marker" ] && [ ! -L "$marker" ]; then printf 'missing-v1\n'; exit 0; fi
exec "$runtime" --managed-phone-maintenance-v1 recovery-read "$root" "$marker" "$uid"
`, "tend-phone-recovery-read", service.daemon.root,
  managedPhoneActivationIntentPath(service.daemon.stateDirectory), service.owner.uid,
  service.daemon.active.runtimePath]

/** systemd's transient name carries both the installation-root and exact
 * marker digest. The remote process still proves ExecStart, environment,
 * Restart=no and cgroup custody before stopping each matching unit. A unit
 * from another installation is never addressed. Unknown output refuses. */
export const managedPhoneRecoveryDrainCommand = (
  service: RemoteUserServicePlan,
  intent: ManagedPhoneActivationIntent,
): readonly string[] => {
  if (intent.path !== managedPhoneActivationIntentPath(service.daemon.stateDirectory) ||
      intent.document.ownerUid !== service.owner.uid || digest(intent.text) !== intent.digest) throw refused()
  const rootTag = digest(service.daemon.root).slice(0, 16)
  const prefix = `tend-phone-probe-${rootTag}-${intent.digest.slice(0, 16)}-`
  return [service.daemon.active.runtimePath, "--managed-phone-maintenance-v1", "recovery-drain",
    prefix, service.daemon.active.runtimePath, `${service.daemon.active.directory}/phone-probe.mjs`,
    service.daemon.stateDirectory, intent.document.machineId, intent.path,
    service.daemon.runtimeDirectory, intent.digest]
}

const inertBindingCommand = (service: RemoteUserServicePlan, intent: ManagedPhoneActivationIntent, machineRouteId: string): readonly string[] => [
  service.daemon.active.runtimePath, "--managed-phone-maintenance-v1", "inert-binding",
  service.daemon.socket.path, JSON.stringify({ version: 1, machineId: intent.document.machineId,
    installationId: intent.document.installationId, machineRouteId }),
]

const requireRemote = async (connection: SshConnection, argv: readonly string[], stdin?: string, stdout?: string,
  timeoutMs?: number): Promise<SshCommandResult> => {
  const result = await connection.runRemote(argv, { ...(stdin === undefined ? {} : { stdin }),
    ...(timeoutMs === undefined ? {} : { timeoutMs }) })
  if (result.exitCode !== 0 || (stdout !== undefined && result.stdout !== stdout)) throw refused()
  return result
}

export type ManagedPhoneRecoveryInput = Readonly<{
  readonly connection: SshConnection
  readonly service: RemoteUserServicePlan
  /** The Mac's durable installation state, even if phone access is now off. */
  readonly stateDirectory: string
  readonly endpointLedgers?: MachineEndpointLedgerOwner
  readonly transitionGate: ManagedPhoneTransitionGate
  readonly fenceManagedClient: () => Promise<ManagedClientFence>
  readonly restoreManagedClient: (token: ManagedClientFence) => Promise<void>
  readonly operations?: Readonly<{
    readPending?: () => Promise<string | null>
    readActiveIdentity?: () => Promise<ActiveGenerationIdentity>
    drainTransient?: () => Promise<void>
    proveStopped?: () => Promise<void>
    proveInert?: () => Promise<void>
  }>
}>

/** The activation catch already holds this machine's transition turn. Only
 * that owner may call this inner operation; normal setup uses the gated
 * wrapper below so a late transient cannot race marker retirement. */
export const recoverManagedPhoneInsideTransition = async (
  input: ManagedPhoneRecoveryInput,
  turn: ManagedPhoneTransitionTurn,
): Promise<boolean> => {
  const { connection, service } = input
  input.transitionGate.assertHeld(turn, connection.id)
  let fenceToken: ManagedClientFence | undefined
  const holdClient = async () => { fenceToken ??= await input.fenceManagedClient() }
  let source: string | null
  try {
    if (input.operations?.readPending !== undefined) source = await input.operations.readPending()
    else {
      const result = await requireRemote(connection, managedPhoneRecoveryReadCommand(service))
      if (result.stdout === "missing-v1\n") source = null
      else if (result.stdout.startsWith("present-v1\n")) source = result.stdout.slice("present-v1\n".length)
      else throw refused()
    }
  } catch (error) {
    await holdClient()
    throw error
  }
  if (source === null) return false
  await holdClient()
  const document = decodeManagedPhoneActivationIntent(source)
  if (document.machineId !== connection.id || document.ownerUid !== service.owner.uid) throw refused()
  const home = await gatewayDocumentAt(input.stateDirectory).load()
  if (home.home?.id !== document.installationId) throw refused()
  const ledger = await (input.endpointLedgers?.forInstallation(home.home.id) ?? openMachineEndpointLedger({ stateDirectory: input.stateDirectory, installationId: home.home.id }))
  const endpoint = ledger.entries().find(entry => entry.machineId === connection.id)
  if (endpoint === undefined || endpoint.installationId !== document.installationId) throw refused()
  // A saved pin may name a route that has already served authorized phones.
  // Generic pre-pin rollback must never delete its key or seal.
  if (endpoint.route.kind === "recorded" && endpoint.route.fingerprint !== undefined) {
    throw new Error("A pinned activation marker remains fenced for exact forward recovery.")
  }
  if (endpoint.route.kind === "recorded") {
    const read = await connection.runRemote(recoveryEndpointKeyCommand({
      runtimePath: service.daemon.active.runtimePath, stateDirectory: service.daemon.stateDirectory,
      ownerUid: service.owner.uid, machineId: connection.id, installationId: endpoint.installationId,
    }))
    if (!recoveryEndpointKeyAgrees(read, endpoint.route.machineRouteId)) {
      throw new Error("The managed machine phone activation recovery was refused: the machine's endpoint key does not name the pending route.")
    }
  }
  const route = recordedRouteOf(endpoint)
  const activeIdentity = input.operations?.readActiveIdentity === undefined
    ? decodeActiveGenerationIdentity(await requireRemote(connection, ["/bin/sh", "-c", READ_ACTIVE_GENERATION_IDENTITY,
        "tend-active-generation-proof", service.daemon.active.directory, service.owner.uid]))
    : await input.operations.readActiveIdentity()
  if (activeIdentity === undefined) throw refused()
  const activeGeneration = deriveArtifactGeneration(activeIdentity.runtimeDigest, activeIdentity.bundleDigest)
  const intent: ManagedPhoneActivationIntent = { path: managedPhoneActivationIntentPath(service.daemon.stateDirectory),
    text: source, document, digest: digest(source), bytes: Buffer.byteLength(source) }
  const filesCommand = (action: "check" | "restore") => managedPhoneFilesCommand({ runtimePath: service.daemon.active.runtimePath,
    stateDirectory: service.daemon.stateDirectory, ownerUid: service.owner.uid,
    action, gateway: document.projection, relay: document.relay,
    route: route === undefined ? "" : route })
  return recoverPendingManagedPhoneActivation({ expected: {
    machineId: connection.id, installationId: endpoint.installationId,
  }, port: {
    readPending: async () => source,
    observeExact: async () => { await requireRemote(connection, managedPhoneActivationIntentCommand({
      action: "observe", runtimePath: service.daemon.active.runtimePath,
      stateDirectory: service.daemon.stateDirectory, ownerUid: service.owner.uid, intent,
    }), undefined, "present-v1\n") },
    fenceManagedClient: async () => {}, // Already fenced before decoding any marker bytes.
    proveRetirable: async () => {
      const command = filesCommand("check")
      await requireRemote(connection, command.argv, command.stdin, "managed-phone-restorable-v1\n")
    },
    stopPersistent: async () => {
      if (input.operations?.drainTransient !== undefined) await input.operations.drainTransient()
      else await requireRemote(connection, managedPhoneRecoveryDrainCommand(service, intent), undefined, "transient-inert-v1\n", 75_000)
      await requireRemote(connection, service.lifecycle.stop)
    },
    proveStopped: async () => {
      if (input.operations?.proveStopped !== undefined) await input.operations.proveStopped()
      else await proveRemoteUserServiceQuiescent(service, argv => connection.runRemote(argv))
    },
    retireExactFiles: async () => {
      const command = filesCommand("restore")
      await requireRemote(connection, command.argv, command.stdin, "managed-phone-inert-v1\n")
    },
    startPersistentInert: async () => { await requireRemote(connection, service.lifecycle.start) },
    provePersistentInert: async () => {
      if (input.operations?.proveInert !== undefined) await input.operations.proveInert()
      else {
        const standing = await observePersistentRemoteDaemon(service, argv => connection.runRemote(argv))
        if (!sameActiveGenerationIdentity(standing.activeIdentity, activeIdentity) ||
            standing.health.generation !== activeGeneration) throw refused()
        if (route !== undefined) await requireRemote(connection, inertBindingCommand(service, intent, route), undefined, "inert-v1\n")
      }
    },
    clearExactIntent: async () => { await requireRemote(connection, managedPhoneActivationIntentCommand({
      action: "clear", runtimePath: service.daemon.active.runtimePath,
      stateDirectory: service.daemon.stateDirectory, ownerUid: service.owner.uid, intent,
    }), undefined, "cleared-v1\n") },
    releaseManagedClient: async () => {
      if (fenceToken === undefined) throw refused()
      await input.restoreManagedClient(fenceToken)
    },
  } })
}

export const recoverManagedPhoneOverSsh = (input: ManagedPhoneRecoveryInput): Promise<boolean> =>
  input.transitionGate.run(input.connection.id, turn => recoverManagedPhoneInsideTransition(input, turn))
