/** SSH recovery of one interrupted, ordinary managed machine phone cutover.
 * A present or uncertain marker fences every managed client before its bytes
 * are interpreted. No phone route is opened by this adapter. */

import { createHash } from "node:crypto"

import { deriveArtifactGeneration } from "./artifact-generation"
import { managedPhoneActivationIntentCommand, decodeManagedPhoneActivationIntent,
  managedPhoneActivationIntentPath, type ManagedPhoneActivationIntent } from "./managed-phone-activation-intent"
import { recoverPendingManagedPhoneActivation } from "./managed-phone-activation-recovery"
import { managedPhoneFilesCommand } from "./managed-phone-files"
import { encodeMachineEndpointCredential } from "./machine-endpoint-credential"
import { openMachineEndpointLedger } from "./machine-endpoint-ledger"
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
[ "$#" = 5 ]
root=$1; marker=$2; uid=$3; runtime=$4; script=$5
[ "$marker" = "$root/managed-phone-activation-v1.intent" ]
if [ ! -e "$root" ] && [ ! -L "$root" ]; then printf 'missing-v1\n'; exit 0; fi
[ -d "$root" ]; [ ! -L "$root" ]
file_uid() { stat -c %u "$1" 2>/dev/null || stat -f %u "$1"; }
file_mode() { stat -c %a "$1" 2>/dev/null || stat -f %Lp "$1"; }
[ "$(file_uid "$root")" = "$uid" ]; [ "$(file_mode "$root")" = 700 ]
if [ ! -e "$marker" ] && [ ! -L "$marker" ]; then printf 'missing-v1\n'; exit 0; fi
exec "$runtime" --eval "$script" "$root" "$marker" "$uid"
`, "tend-phone-recovery-read", service.daemon.root,
  managedPhoneActivationIntentPath(service.daemon.stateDirectory), service.owner.uid,
  service.daemon.active.runtimePath, String.raw`
const { lstat, open } = await import("node:fs/promises");
const [root, path, uidText] = process.argv.slice(-3);
const refuse = () => { throw new Error("The managed machine phone activation recovery was refused.") };
const uid = Number(uidText);
if (path !== root + "/managed-phone-activation-v1.intent" || !Number.isSafeInteger(uid)) refuse();
const directory = await lstat(root), stat = await lstat(path);
if (!directory.isDirectory() || directory.isSymbolicLink() || directory.uid !== uid || (directory.mode & 511) !== 448 ||
    !stat.isFile() || stat.isSymbolicLink() || stat.uid !== uid || (stat.mode & 511) !== 384 ||
    stat.nlink !== 1 || stat.size > 1100000) refuse();
const handle = await open(path, "r"); let source;
try {
  const opened = await handle.stat();
  if (opened.dev !== stat.dev || opened.ino !== stat.ino || opened.size !== stat.size ||
      opened.mtimeMs !== stat.mtimeMs || opened.ctimeMs !== stat.ctimeMs) refuse();
  source = await handle.readFile();
  const after = await handle.stat();
  if (after.size !== stat.size || after.mtimeMs !== stat.mtimeMs || after.ctimeMs !== stat.ctimeMs) refuse();
} finally { await handle.close() }
process.stdout.write("present-v1\n"); process.stdout.write(source);
`]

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
  return [service.daemon.active.runtimePath, "--eval", String.raw`
const [prefix, runtime, artifact, stateDirectory, machineId, marker, runtimeDirectory, markerDigest] = process.argv.slice(-8);
const refuse = () => { throw new Error("The managed machine phone transient recovery was refused.") };
if (!/^tend-phone-probe-[0-9a-f]{16}-[0-9a-f]{16}-$/.test(prefix) ||
    !/^[0-9a-f]{64}$/.test(markerDigest)) refuse();
const ownedName = new RegExp("^" + prefix + "([0-9a-f]{32})[.]service$");
const run = async (...args) => {
  const child = Bun.spawn(["systemctl", "--user", ...args], { stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [out, err, status] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  if (status !== 0 || out.length > 65536 || err.length > 65536) refuse();
  return out;
};
const list = async () => {
  const text = await run("list-units", "--all", "--type=service", "--plain", "--no-legend");
  const names = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    const name = line.trim().split(/\s+/)[0];
    if (line.includes(prefix) && !ownedName.test(name)) refuse();
    if (ownedName.test(name)) names.push(name);
  }
  if (names.length > 64 || new Set(names).size !== names.length) refuse();
  return names;
};
const show = async (unit, token) => {
  const text = await run("show", unit, "--property=ExecStart", "--property=Environment",
    "--property=ActiveState", "--property=MainPID", "--property=Restart", "--property=KillMode");
  const props = new Map();
  for (const line of text.trimEnd().split("\n")) {
    const at = line.indexOf("=");
    if (at < 1 || props.has(line.slice(0, at))) refuse();
    props.set(line.slice(0, at), line.slice(at + 1));
  }
  if (props.size !== 6 || props.get("Restart") !== "no" || props.get("KillMode") !== "control-group") refuse();
  const shown = props.get("ExecStart") ?? "";
  const argv = shown.match(/(?:^|[ ;])argv\[\]=([^;]+?)(?: ;| \}|$)/)?.[1]?.trim();
  const expected = [runtime, artifact, "--state-directory", stateDirectory, "--machine-id", machineId,
    "--activation-intent-path", marker, "--control-socket-path", runtimeDirectory + "/phone-probe-" + token + ".sock", "--maximum-seconds"];
  const parts = argv?.split(" ") ?? [];
  const seconds = Number(parts.at(-1));
  if (parts.length !== expected.length + 1 || expected.some((value, index) => parts[index] !== value) ||
      !Number.isInteger(seconds) || seconds < 10 || seconds > 60 ||
      !shown.includes("path=" + runtime + " ;")) refuse();
  const environment = (props.get("Environment") ?? "").split(" ");
  if (environment.filter(value => value.startsWith("TEND_MACHINE_PHONE_PROBE_INTENT_SHA256=")).length !== 1 ||
      !environment.includes("TEND_MACHINE_PHONE_PROBE_INTENT_SHA256=" + markerDigest) ||
      environment.filter(value => value.startsWith("TEND_MACHINE_PHONE_PROBE_ARTIFACT_SHA256=")).length !== 1 ||
      !environment.some(value => /^TEND_MACHINE_PHONE_PROBE_ARTIFACT_SHA256=[0-9a-f]{64}$/.test(value))) refuse();
  const active = props.get("ActiveState"), pid = props.get("MainPID");
  if (!/^(active|activating|deactivating|inactive|failed)$/.test(active ?? "") || !/^(0|[1-9][0-9]*)$/.test(pid ?? "")) refuse();
  return { active, pid };
};
for (const unit of await list()) {
  const token = ownedName.exec(unit)?.[1];
  if (!token) refuse();
  const before = await show(unit, token);
  if (before.active !== "inactive" && before.active !== "failed") await run("stop", unit);
  // --collect may remove the transient immediately after stop; if it still
  // stands, its cgroup must have no main process before the marker can clear.
  if ((await list()).includes(unit)) {
    const after = await show(unit, token);
    if (after.active !== "inactive" && after.active !== "failed" || after.pid !== "0") refuse();
  }
}
for (const unit of await list()) {
  const token = ownedName.exec(unit)?.[1];
  if (!token) refuse();
  const after = await show(unit, token);
  if (after.active !== "inactive" && after.active !== "failed" || after.pid !== "0") refuse();
}
process.stdout.write("transient-inert-v1\n");
`, prefix, service.daemon.active.runtimePath, `${service.daemon.active.directory}/phone-probe.mjs`,
  service.daemon.stateDirectory, intent.document.machineId, intent.path,
  service.daemon.runtimeDirectory, intent.digest]
}

const inertBindingCommand = (service: RemoteUserServicePlan, intent: ManagedPhoneActivationIntent): readonly string[] => [
  service.daemon.active.runtimePath, "--eval", String.raw`
const [socket, machineId, installationId, machineRouteId] = process.argv.slice(-4);
const answer = await fetch("http://tend.local/v1/machines/seal-binding", {
  unix: socket, method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({ version: 1, machineId, installationId, machineRouteId }),
  signal: AbortSignal.timeout(5000),
});
if (answer.status !== 503) throw new Error("The persistent machine phone route is not inert.");
process.stdout.write("inert-v1\n");
`, service.daemon.socket.path, intent.document.machineId,
  intent.document.installationId, intent.document.machineRouteId]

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
  const ledger = await openMachineEndpointLedger({ stateDirectory: input.stateDirectory, installationId: home.home.id })
  const endpoint = ledger.entries().find(entry => entry.machineId === connection.id)
  if (endpoint === undefined || !endpoint.enrolled || endpoint.installationId !== document.installationId ||
      endpoint.machineRouteId !== document.machineRouteId) throw refused()
  const credential = encodeMachineEndpointCredential(endpoint)
  if (digest(credential) !== document.credentialDigest || Buffer.byteLength(credential) !== document.credentialBytes) throw refused()
  const activeIdentity = input.operations?.readActiveIdentity === undefined
    ? decodeActiveGenerationIdentity(await requireRemote(connection, ["/bin/sh", "-c", READ_ACTIVE_GENERATION_IDENTITY,
        "tend-active-generation-proof", service.daemon.active.directory, service.owner.uid]))
    : await input.operations.readActiveIdentity()
  if (activeIdentity === undefined || deriveArtifactGeneration(activeIdentity.runtimeDigest, activeIdentity.bundleDigest) !== document.artifactGeneration) throw refused()
  const intent: ManagedPhoneActivationIntent = { path: managedPhoneActivationIntentPath(service.daemon.stateDirectory),
    text: source, document, digest: digest(source), bytes: Buffer.byteLength(source) }
  return recoverPendingManagedPhoneActivation({ expected: {
    machineId: connection.id, installationId: endpoint.installationId,
    machineRouteId: endpoint.machineRouteId, artifactGeneration: document.artifactGeneration,
  }, port: {
    readPending: async () => source,
    observeExact: async () => { await requireRemote(connection, managedPhoneActivationIntentCommand({
      action: "observe", runtimePath: service.daemon.active.runtimePath,
      stateDirectory: service.daemon.stateDirectory, ownerUid: service.owner.uid, intent,
    }), undefined, "present-v1\n") },
    fenceManagedClient: async () => {}, // Already fenced before decoding any marker bytes.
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
      const command = managedPhoneFilesCommand({ runtimePath: service.daemon.active.runtimePath,
        stateDirectory: service.daemon.stateDirectory, ownerUid: service.owner.uid,
        action: "restore", gateway: document.projection, relay: document.relay, credential })
      await requireRemote(connection, command.argv, command.stdin, "managed-phone-inert-v1\n")
    },
    startPersistentInert: async () => { await requireRemote(connection, service.lifecycle.start) },
    provePersistentInert: async () => {
      if (input.operations?.proveInert !== undefined) await input.operations.proveInert()
      else {
        const standing = await observePersistentRemoteDaemon(service, argv => connection.runRemote(argv))
        if (!sameActiveGenerationIdentity(standing.activeIdentity, activeIdentity) ||
            standing.health.generation !== document.artifactGeneration) throw refused()
        await requireRemote(connection, inertBindingCommand(service, intent), undefined, "inert-v1\n")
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
