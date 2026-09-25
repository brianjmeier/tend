import { createDaemonChannelClient } from "../transport/daemon-channel-client"
import { openSealedLine, type SealedLine, type SealSocket } from "../phone/seal-client"
import { MACHINE_SEAL_BINDING_MAX_BYTES, type MachineSealBinding } from "./machine-endpoint"
/** Production SSH adapter for the explicit D037 maintenance bootstrap. */

import { readFile } from "node:fs/promises"
import { createHash } from "node:crypto"
import { createDaemonRuntime } from "../runtime/daemon-runtime"

import {
  decodeLinuxArtifactDescriptor,
  deriveArtifactGeneration,
  type LinuxArtifactDescriptor,
} from "./artifact-generation"
import {
  encodeGatewayDocument,
  gatewayDocumentAt,
  type GatewayDocument,
} from "../phone/phone-gateway"
import {
  enrollMachineEndpoint,
  machineEnrollmentUrl,
} from "./machine-enrollment-client"
import { encodeMachineEndpointCredential } from "./machine-endpoint-credential"
import {
  openMachineEndpointLedger,
  type MachineEndpointIntent,
} from "./machine-endpoint-ledger"
import { createRemoteDaemonProvisioner } from "./machine-provisioner"
import {
  createBunSshProcessRunner,
  createSshConnectionPool,
  type SshCommandResult,
  type SshConnection,
} from "./machine-ssh"
import { provePersistentRemoteDaemonAdoption } from "./persistent-remote-daemon-adoption"
import {
  createRemoteDaemonPlan,
  type RemoteDaemonPlan,
} from "./remote-daemon-plan"
import { runRemoteMaintenanceCutover } from "./remote-maintenance-cutover"
import {
  publishPrivateRemoteFileCommand,
  stopLegacyRemoteDaemonCommand,
  withPersistentRemoteGate,
} from "./remote-maintenance-commands"
import {
  decodeRemoteStateAuthorityProbe,
  remoteStateAuthorityProbeCommand,
} from "./remote-state-authority"
import { REMOTE_STATE_MIGRATION_MODE_FLAG } from "./remote-state-migration-entry"
import {
  createRemoteUserServicePlan,
  type RemoteUserServicePlan,
} from "./remote-user-service"
import { preparePersistentServiceCandidate } from "./persistent-service-candidate"
import { relayUrlForStateDirectory } from "../phone/relay-url"
import {
  TEND_BUILD_ID,
  isRecord,
  type ArtifactGeneration,
} from "../../../../packages/protocol/src/wire-vocabulary"

export type RemoteMaintenanceArtifactPaths = Readonly<{
  descriptor: string
  runtimeArchive: string
  daemonBundle: string
  phoneProbeBundle?: string
}>

type RemoteAccount = Readonly<{
  uid: string
  user: string
  home: string
}>

const token = (): string => crypto.randomUUID().replaceAll("-", "")

const exactLine = (result: SshCommandResult, pattern: RegExp): string | undefined =>
  result.exitCode === 0 && pattern.test(result.stdout)
    ? result.stdout.slice(0, -1)
    : undefined

const requireSuccess = async (
  connection: SshConnection,
  argv: readonly string[],
  stdin?: string,
): Promise<void> => {
  const result = await connection.runRemote(
    argv,
    stdin === undefined ? undefined : { stdin },
  )
  if (result.exitCode !== 0) {
    const detail = result.stderr.trim()
    throw new Error(
      detail.length === 0
        ? "The remote maintenance command was refused."
        : `The remote maintenance command was refused: ${detail}`,
    )
  }
}

const remoteAccount = async (
  connection: SshConnection,
): Promise<RemoteAccount> => {
  const uidResult = await connection.runRemote(["id", "-u"])
  const uid = exactLine(uidResult, /^(0|[1-9][0-9]{0,9})\n$/)
  if (uid === undefined) throw new Error("The remote machine user id was refused.")
  const passwd = await connection.runRemote([
    "/bin/sh",
    "-c",
    'set -eu; command -v getent >/dev/null; exec getent passwd "$1"',
    "tend-maintenance-passwd",
    uid,
  ])
  if (passwd.exitCode !== 0 || !passwd.stdout.endsWith("\n")) {
    throw new Error("The remote machine login account was refused.")
  }
  const fields = passwd.stdout.slice(0, -1).split(":")
  const [user, , recordUid, , , home] = fields
  if (
    fields.length !== 7 ||
    recordUid !== uid ||
    user === undefined ||
    !/^[A-Za-z0-9_][A-Za-z0-9._-]{0,63}$/.test(user) ||
    home === undefined ||
    !/^\/[A-Za-z0-9_./-]{1,1023}$/.test(home)
  ) {
    throw new Error("The remote machine login account was refused.")
  }
  return { uid, user, home }
}

const loadArtifacts = async (
  paths: RemoteMaintenanceArtifactPaths,
): Promise<Readonly<{
  descriptor: LinuxArtifactDescriptor
  runtimeArchive: Uint8Array<ArrayBuffer>
  daemonBundle: Uint8Array<ArrayBuffer>
  phoneProbeBundle?: Uint8Array<ArrayBuffer>
}>> => {
  const descriptorBytes = await readFile(paths.descriptor)
  const descriptor = decodeLinuxArtifactDescriptor(descriptorBytes)
  if (descriptor === undefined) {
    throw new Error("Build Tend's Linux sidecar artifacts before bootstrapping.")
  }
  if (descriptor.phoneProbeBundle !== undefined && paths.phoneProbeBundle === undefined) {
    throw new Error("Build Tend's Linux phone-only probe artifact before bootstrapping.")
  }
  const [runtimeArchive, daemonBundle, phoneProbeBundle] = await Promise.all([
    readFile(paths.runtimeArchive),
    readFile(paths.daemonBundle),
    descriptor.phoneProbeBundle === undefined ? Promise.resolve(undefined) : readFile(paths.phoneProbeBundle!),
  ])
  if (descriptor.phoneProbeBundle !== undefined &&
      (phoneProbeBundle === undefined ||
        phoneProbeBundle.byteLength !== descriptor.phoneProbeBundle.bytes ||
        createHash("sha256").update(phoneProbeBundle).digest("hex") !== descriptor.phoneProbeBundle.sha256)) {
    throw new Error("The Linux phone-only probe artifact does not match its descriptor.")
  }
  return {
    descriptor,
    runtimeArchive: new Uint8Array(runtimeArchive),
    daemonBundle: new Uint8Array(daemonBundle),
    ...(phoneProbeBundle === undefined ? {} : { phoneProbeBundle: new Uint8Array(phoneProbeBundle) }),
  }
}

const secureRelayUrl = (value: string): string => {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new Error("The maintenance relay URL is invalid.")
  }
  const loopback =
    url.hostname === "127.0.0.1" ||
    url.hostname === "localhost" ||
    url.hostname === "[::1]"
  if (url.protocol !== "wss:" && !(url.protocol === "ws:" && loopback)) {
    throw new Error("The maintenance relay must use TLS unless it is loopback.")
  }
  return url.toString()
}

const machineBaseUrl = (
  relayUrl: string,
  intent: MachineEndpointIntent,
): string => {
  const url = new URL(machineEnrollmentUrl(relayUrl))
  url.pathname = `/i/${intent.installationId}/m/${intent.machineRouteId}/`
  return url.toString()
}

const proveAdoptionEventually = async (input: {
  readonly connection: SshConnection
  readonly service: RemoteUserServicePlan
  readonly descriptor: LinuxArtifactDescriptor
  readonly generation: ArtifactGeneration
  readonly sleep: (milliseconds: number) => Promise<void>
}): Promise<void> => {
  let failure: unknown
  for (let attempt = 0; attempt < 30; attempt += 1) {
    try {
      await provePersistentRemoteDaemonAdoption(
        {
          service: input.service,
          expectedActiveIdentity: {
            runtimeDigest: input.descriptor.runtime.sha256,
            runtimeBytes: input.descriptor.runtime.bytes,
            bundleDigest: input.descriptor.daemonBundle.sha256,
            bundleBytes: input.descriptor.daemonBundle.bytes,
          },
          expectedHealth: {
            buildId: TEND_BUILD_ID,
            generation: input.generation,
          },
        },
        (argv) => input.connection.runRemote(argv),
      )
      return
    } catch (error) {
      failure = error
      await input.sleep(500)
    }
  }
  throw failure ?? new Error("The persistent Tend service did not become ready.")
}

/** Read a finite control answer without letting a remote body grow unbounded. */
const readControlJson = async (response: Response): Promise<unknown> => {
  const reader = response.body?.getReader()
  if (reader === undefined) throw new Error("The machine control answer is empty.")
  const chunks: Uint8Array[] = []; let size = 0
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > MACHINE_SEAL_BINDING_MAX_BYTES) throw new Error("The machine control answer exceeds its bound.")
      chunks.push(value)
    }
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks, size)))
  } finally { try { await reader.cancel() } finally { reader.releaseLock() } }
}

export type ProbePhoneEndpointInput = {
  readonly baseUrl: string
  readonly expectedGeneration: string
  readonly binding: MachineSealBinding
  /** The home grant lease cancels opening, fetch and retry sleep together. */
  readonly signal?: AbortSignal
  readonly sleep?: (milliseconds: number, signal: AbortSignal) => Promise<void>
  /** An injected opener must close and join its attempted line on abort. */
  readonly openLine?: (url: string, fingerprint: string, signal: AbortSignal) => Promise<SealedLine>
}

const probeCancelled = (): Error => new Error("The remote machine sealed phone probe was cancelled.")

const sleepForProbe = (milliseconds: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal.aborted) { reject(probeCancelled()); return }
    const timer = setTimeout(() => { signal.removeEventListener("abort", cancel); resolve() }, milliseconds)
    const cancel = () => { clearTimeout(timer); signal.removeEventListener("abort", cancel); reject(probeCancelled()) }
    signal.addEventListener("abort", cancel, { once: true })
  })

export const probePhoneEndpoint = async (input: ProbePhoneEndpointInput): Promise<void> => {
  const base = new URL(input.baseUrl)
  if (base.pathname !== `/i/${input.binding.installationId}/m/${input.binding.machineRouteId}/` || base.search !== "" || base.hash !== "") {
    throw new Error("The machine phone route does not match its trusted binding.")
  }
  base.protocol = base.protocol === "https:" ? "wss:" : "ws:"
  base.pathname += "pipe"
  const signal = input.signal ?? new AbortController().signal
  const checkLease = () => { if (signal.aborted) throw probeCancelled() }
  const openLine = input.openLine ?? (async (url: string, fingerprint: string, opening: AbortSignal) => {
    const socket = new WebSocket(url) as unknown as SealSocket
    const closeOnAbort = () => { try { socket.close(1001, "activation cancelled") } catch { /* already closed */ } }
    opening.addEventListener("abort", closeOnAbort, { once: true })
    try {
      if (opening.aborted) closeOnAbort()
      return await openSealedLine({ socket, fingerprint, handshakeTimeoutMs: 5_000 })
    } finally { opening.removeEventListener("abort", closeOnAbort) }
  })
  const deadline = Date.now() + 180_000
  for (let attempt = 0; attempt < 720 && Date.now() < deadline; attempt += 1) {
    checkLease()
    let line: SealedLine | undefined
    try {
      line = await openLine(base.toString(), input.binding.fingerprint, signal)
      checkLease()
      const fetchSignal = AbortSignal.any([signal, AbortSignal.timeout(5_000)])
      const health = await line.fetch("/v1/health", { signal: fetchSignal })
      const value = await readControlJson(health)
      checkLease()
      const board = await line.fetch("/v1/board/stream", { signal: fetchSignal })
      const refused = await readControlJson(board)
      checkLease()
      if (health.status === 200 && isRecord(value) && value.status === "ready" && value.gateway === true &&
          value.daemonInstanceId === input.binding.daemonInstanceId && value.buildId === TEND_BUILD_ID &&
          value.artifactGeneration === input.expectedGeneration && board.status === 401 && isRecord(refused) &&
          isRecord(refused.error) && refused.error.code === "device-unpaired") return
    } catch { /* Reconnect only with the same SSH-observed pin; the relay cannot replace it. */ }
    finally {
      if (line !== undefined) { line.close(); await line.closed }
      /* Even a valid proof cannot win a lease abort while its line drains. */
      checkLease()
    }
    checkLease()
    await (input.sleep ?? sleepForProbe)(250, signal)
    checkLease()
  }
  checkLease()
  throw new Error("The remote machine sealed phone endpoint did not become ready.")
}

/** The Mac's phones as a machine's gateway document holds them: only those
 * that hold a device key. An empty projection lets a machine enroll before a
 * phone pairs. A LAN secret never leaves the Mac (D038, amended by LD-10a). */
export const machinePhoneProjection = (
  gateway: Pick<GatewayDocument, "port" | "devices" | "grantRevision">,
): Readonly<{ enabled: true; port: number; devices: GatewayDocument["devices"]; grantRevision: number }> => {
  if (gateway.grantRevision !== undefined && (!Number.isSafeInteger(gateway.grantRevision) || gateway.grantRevision < 0)) throw new Error("The home phone grant revision is invalid.")
  const devices = gateway.devices.filter((device) => device.credential.kind === "publicKey")
  return { enabled: true, port: gateway.port, devices, grantRevision: gateway.grantRevision ?? 0 }
}

/** Runs on the stopped target. Only the public projection crosses SSH; the
 * existing remote seal remains inside its private gateway document. */
export const publishMachineGatewayCommand = (input: {
  readonly runtimePath: string; readonly path: string; readonly ownerUid: string; readonly contents: string
}): Readonly<{ argv: readonly string[]; stdin: string }> => ({
  argv: [input.runtimePath, "--eval", String.raw`
const { lstat, open, rename, unlink } = await import("node:fs/promises");
const { dirname } = await import("node:path");
const [path, uidText] = process.argv.slice(-2); const uid = Number(uidText);
const refuse = () => { throw new Error("The remote gateway projection was refused.") };
const exact = (x, keys) => x && typeof x === "object" && !Array.isArray(x) && Object.keys(x).length === keys.length && keys.every(k => Object.hasOwn(x,k));
const same = (a,b) => a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtimeMs === b.mtimeMs && a.ctimeMs === b.ctimeMs;
const privateFile = s => s.isFile() && !s.isSymbolicLink() && s.uid === uid && (s.mode & 511) === 384 && s.nlink === 1 && s.size <= 1048576;
const parent = dirname(path), directory = await lstat(parent);
if (!directory.isDirectory() || directory.isSymbolicLink() || directory.uid !== uid || (directory.mode & 511) !== 448) refuse();
const reader = Bun.stdin.stream().getReader(); let size=0; const chunks=[];
for (;;) { const {value,done}=await reader.read(); if(done) break; size+=value.length; if(size>1048576) refuse(); chunks.push(value); }
const projection = JSON.parse(Buffer.concat(chunks).toString("utf8"));
if (!exact(projection,["enabled","port","devices","grantRevision"]) || projection.enabled !== true || !Number.isInteger(projection.port) || !Array.isArray(projection.devices) || !Number.isSafeInteger(projection.grantRevision) || projection.grantRevision < 0) refuse();
let before; try { before = await lstat(path) } catch(e) { if(e.code !== "ENOENT") throw e }
let seal;
if (before !== undefined) {
  if (!privateFile(before)) refuse();
  const handle = await open(path,"r"); let raw;
  try {
    if (!same(before,await handle.stat())) refuse();
    const buffer=Buffer.alloc(1048577); let length=0;
    for (;;) { const {bytesRead}=await handle.read(buffer,length,buffer.length-length,length); if(bytesRead===0) break; length+=bytesRead; if(length>1048576) refuse(); }
    raw=buffer.subarray(0,length);
    if (!same(before,await handle.stat())) refuse();
  } finally { await handle.close() }
  const current=JSON.parse(raw.toString("utf8"));
  if (!current || typeof current!=="object" || Array.isArray(current) || typeof current.enabled !== "boolean" || !Number.isInteger(current.port) || !Array.isArray(current.devices) || Object.keys(current).some(k => !["enabled","port","devices","seal","grantRevision"].includes(k))) refuse();
  const oldRevision=current.grantRevision??0;
  if (!Number.isSafeInteger(oldRevision) || oldRevision<0 || oldRevision>projection.grantRevision) refuse();
  const grants=devices=>JSON.stringify(devices.map(device=>({id:device.id,credential:device.credential})));
  if (oldRevision===projection.grantRevision && grants(current.devices)!==grants(projection.devices)) refuse();
  seal=current.seal;
  if (seal !== undefined) {
    if (!exact(seal,["privateJwk","publicJwk"]) || "d" in seal.publicJwk || seal.privateJwk.x !== seal.publicJwk.x || seal.privateJwk.y !== seal.publicJwk.y) refuse();
    await crypto.subtle.importKey("jwk",seal.privateJwk,{name:"ECDH",namedCurve:"P-256"},false,["deriveBits"]);
    await crypto.subtle.importKey("jwk",seal.publicJwk,{name:"ECDH",namedCurve:"P-256"},false,[]);
  }
}
const next=JSON.stringify({...projection,...(seal===undefined?{}:{seal})})+"\n";
if(Buffer.byteLength(next)>1048576) refuse();
const stage=path+".incoming-"+crypto.randomUUID();
const handle=await open(stage,"wx",384); const staged=await handle.stat();
try {
  try { await handle.writeFile(next); await handle.sync() } finally { await handle.close() }
  const stageNow=await lstat(stage); if(stageNow.dev!==staged.dev || stageNow.ino!==staged.ino || !privateFile(stageNow)) refuse();
  const now=await lstat(parent); if(now.dev!==directory.dev || now.ino!==directory.ino) refuse();
  if(before !== undefined) { if(!same(before,await lstat(path))) refuse() }
  else { try { await lstat(path); refuse() } catch(e) { if(e.code!=="ENOENT") throw e } }
  await rename(stage,path);
  const dir=await open(parent,"r"); try { await dir.sync() } finally { await dir.close() }
} finally {
  let remaining; try { remaining=await lstat(stage) } catch(e) { if(e.code!=="ENOENT") throw e }
  if(remaining!==undefined) {
    if(remaining.dev!==staged.dev || remaining.ino!==staged.ino) refuse();
    await unlink(stage);
  }
}
process.stdout.write("tend-machine-gateway-published\n");
`, input.path, input.ownerUid],
  stdin: input.contents,
})

export const bootstrapRemoteOverSsh = async (options: {
  readonly host: string
  readonly macStateDirectory: string
  readonly artifacts: RemoteMaintenanceArtifactPaths
  readonly proveMacClientClosed: (input: {
    readonly allowedControlPath: string
  }) => Promise<void>
  readonly relayUrl?: string
  readonly fetch?: typeof globalThis.fetch
  readonly sleep?: (milliseconds: number) => Promise<void>
  readonly report?: (message: string) => void
}): Promise<Readonly<{
  status: "ready"
  machineId: string
  url: string
}>> => {
  const artifacts = await loadArtifacts(options.artifacts)
  const runtime = createDaemonRuntime()
  const scope = runtime.scope("services")
  let provisioner: ReturnType<typeof createRemoteDaemonProvisioner> | undefined
  const pool = createSshConnectionPool({
    scope,
    runner: createBunSshProcessRunner(),
    beforeStop: async () => {
      await provisioner?.stop().catch((error: unknown) =>
        report(`The remote provisioner did not stop cleanly: ${error instanceof Error ? error.message : String(error)}`))
    },
  })
  scope.own(() => pool.stop())
  const sleep = options.sleep ?? Bun.sleep
  const report = options.report ?? (() => {})
  const fetch = options.fetch ?? globalThis.fetch
  const localSocketPath = `/tmp/tend-bootstrap-${process.pid}-${token().slice(0, 8)}.sock`

  try {
    const connection = await pool.connection(options.host)
    await connection.ensureMaster()
    const account = await remoteAccount(connection)
    const legacy = createRemoteDaemonPlan({
      remoteUid: account.uid,
      machineId: connection.id,
    })
    const service = createRemoteUserServicePlan({
      remoteUid: account.uid,
      remoteHome: account.home,
      machineId: connection.id,
    })
    const observed = await connection.runRemote(
      remoteStateAuthorityProbeCommand({
        remoteUid: account.uid,
        legacyStateDirectory: legacy.stateDirectory,
        persistentStateDirectory: service.daemon.stateDirectory,
      }),
    )
    const authority = decodeRemoteStateAuthorityProbe(
      observed.exitCode,
      observed.stdout,
    )
    if (authority === undefined || authority === "fresh") {
      throw new Error("The remote machine does not have an adoptable Tend installation.")
    }
    const linger = await connection.runRemote(service.preflight.linger)
    if (linger.exitCode !== 0 || linger.stdout !== "yes\n") {
      throw new Error(
        `Before rerunning, execute on the remote machine: sudo loginctl enable-linger ${account.user}`,
      )
    }
    const manager = await connection.runRemote(service.preflight.manager)
    if (manager.exitCode !== 0) {
      throw new Error("The remote machine systemd user manager is unavailable.")
    }
    const gateway = await gatewayDocumentAt(options.macStateDirectory).load()
    const home = gateway.home
    if (gateway.enabled !== true || home === undefined) {
      throw new Error("This Mac has no active Tend home identity.")
    }
    const machineGateway = machinePhoneProjection(gateway)
    const relayUrl = secureRelayUrl(
      options.relayUrl ??
        (await relayUrlForStateDirectory(options.macStateDirectory)),
    )
    const managerRelay = manager.stdout
      .split("\n")
      .find((line) => line.startsWith("TEND_RELAY_URL="))
      ?.slice("TEND_RELAY_URL=".length)
    if (
      managerRelay !== undefined &&
      secureRelayUrl(managerRelay) !== relayUrl
    ) {
      throw new Error(
        "The remote machine systemd manager has a conflicting TEND_RELAY_URL.",
      )
    }
    const ledger = await openMachineEndpointLedger({
      stateDirectory: options.macStateDirectory,
      installationId: home.id,
    })
    let intent = await ledger.ensure(connection.id)
    report(`preflight: ${connection.id} (${authority})`)

    const migrationRuntime: RemoteDaemonPlan =
      authority === "persistent" ? service.daemon : legacy
    const generation = deriveArtifactGeneration(
      artifacts.descriptor.runtime.sha256,
      artifacts.descriptor.daemonBundle.sha256,
    )
    const url = machineBaseUrl(relayUrl, intent)
    let machineBinding: MachineSealBinding | undefined
    await runRemoteMaintenanceCutover({
      authority,
      enrolled: intent.enrolled,
      convergeLegacy: async () => {
        provisioner = createRemoteDaemonProvisioner({
          scope,
          connection,
          buildId: TEND_BUILD_ID,
          bunVersion: Bun.version,
          localSocketPath,
          readArtifactDescriptor: async () => artifacts.descriptor,
          readRuntimeArchive: async () => artifacts.runtimeArchive,
          readDaemonBundle: async () => artifacts.daemonBundle,
        })
        await provisioner.deploy()
        report("legacy daemon: current and healthy")
      },
      enroll: async () => {
        await enrollMachineEndpoint({
          relayUrl,
          home: { ...home, generation: 0 },
          intent,
          fetch,
        })
        intent = await ledger.confirmEnrollment(intent)
        report(`relay endpoint: enrolled (${intent.machineRouteId})`)
      },
      prepareCandidate: async () => {
        await preparePersistentServiceCandidate({
          source: legacy, service, ownerUid: account.uid,
          descriptor: artifacts.descriptor, token,
          ...(artifacts.phoneProbeBundle === undefined ? {} : { phoneProbeBundle: artifacts.phoneProbeBundle }),
          runRemote: (argv, options) => connection.runRemote(argv, options),
        })
        report("persistent candidate: artifacts and inert service prepared")
      },
      proveMacClientClosed: async () => {
        await options.proveMacClientClosed({
          allowedControlPath: connection.controlPath,
        })
        report("maintenance boundary: Mac Tend client is closed")
      },
      releaseLegacyConvergence: async () => {
        if (provisioner === undefined) return
        await provisioner.stop()
        provisioner = undefined
      },
      stopLegacy: async () => {
        await requireSuccess(
          connection,
          stopLegacyRemoteDaemonCommand({
            daemon: legacy,
            ownerUid: account.uid,
          }),
        )
        report("legacy daemon: stopped; source ready for durable migration")
      },
      restoreLegacy: async () => {
        /* Availability is whatever the provisioner converges: a fresh
           deployment restarts the daemon from the carried artifacts and
           proves its health, exactly as the first run did. Before the
           migration published, the authority probe still says legacy and
           the legacy daemon comes back on its own state; once the persistent
           state directory stands, the probe says persistent and the
           provisioner starts that service instead — the legacy state is
           stale by then, and a second legacy writer would lose its writes
           at the adoption the rerun performs. */
        const restorer = createRemoteDaemonProvisioner({
          scope,
          connection,
          buildId: TEND_BUILD_ID,
          bunVersion: Bun.version,
          localSocketPath,
          readArtifactDescriptor: async () => artifacts.descriptor,
          readRuntimeArchive: async () => artifacts.runtimeArchive,
          readDaemonBundle: async () => artifacts.daemonBundle,
        })
        try {
          await restorer.deploy()
        } finally {
          await restorer.stop()
        }
        report(
          "remote daemon: restored after the cutover failed (the authority the machine now holds)",
        )
      },
      migrate: async () => {
        const migration = await connection.runRemote(
          withPersistentRemoteGate({
            daemon: service.daemon,
            ownerUid: account.uid,
            argv: [
              migrationRuntime.active.runtimePath,
              migrationRuntime.active.bundlePath,
              REMOTE_STATE_MIGRATION_MODE_FLAG,
              account.uid,
              legacy.stateDirectory,
              service.daemon.stateDirectory,
              token(),
            ],
          }),
        )
        const outcome = /^tend-remote-state-migration-v1 (published|adopted)\n$/.exec(
          migration.stdout,
        )?.[1]
        if (
          migration.exitCode !== 0 ||
          (outcome !== "published" && outcome !== "adopted")
        ) {
          throw new Error("The remote state migration was refused.")
        }
        report(migration.stdout.trim())
        return outcome
      },
      publishGateway: async () => {
        const publication = publishMachineGatewayCommand({
          runtimePath: service.daemon.active.runtimePath,
          path: `${service.daemon.stateDirectory}/gateway.json`,
          ownerUid: account.uid,
          contents: encodeGatewayDocument(machineGateway),
        })
        await requireSuccess(connection, publication.argv, publication.stdin)
      },
      publishRelay: async () => {
        const publication = publishPrivateRemoteFileCommand({
          path: `${service.daemon.stateDirectory}/relay.url`,
          ownerUid: account.uid,
          contents: `${relayUrl}\n`,
          token: token(),
        })
        await requireSuccess(connection, publication.argv, publication.stdin)
      },
      publishCredential: async () => {
        const publication = publishPrivateRemoteFileCommand({
          path: service.daemon.machineEndpoint.credentialPath,
          ownerUid: account.uid,
          contents: encodeMachineEndpointCredential(intent),
          token: token(),
        })
        await requireSuccess(connection, publication.argv, publication.stdin)
        report(
          "persistent state: paired phones, relay, and machine credential installed",
        )
      },
      restart: async () => {
        await requireSuccess(connection, service.lifecycle.restart)
      },
      proveReady: async () => {
        await proveAdoptionEventually({
          connection,
          service,
          descriptor: artifacts.descriptor,
          generation,
          sleep,
        })
        await connection.forward(localSocketPath, service.daemon.socket.path)
        const client = createDaemonChannelClient({ socketPath: localSocketPath, machineId: connection.id })
        if (client.readMachineSealBinding === undefined) throw new Error("The managed machine binding read is unavailable.")
        const binding = await client.readMachineSealBinding({ version: 1, machineId: connection.id, installationId: intent.installationId, machineRouteId: intent.machineRouteId })
        const health = await fetch("http://tend.local/v1/health", { unix: localSocketPath, signal: AbortSignal.timeout(5_000) })
        const identity = await readControlJson(health)
        if (!health.ok || !isRecord(identity) || identity.daemonInstanceId !== binding.daemonInstanceId || identity.buildId !== TEND_BUILD_ID || identity.artifactGeneration !== generation) throw new Error("The observed machine changed during sealed adoption.")
        await probePhoneEndpoint({
          binding,
          baseUrl: url,
          expectedGeneration: generation,
          sleep,
        })
        await ledger.confirmBinding(binding)
        machineBinding = binding
      },
    })
    if (machineBinding === undefined) throw new Error("The machine seal was not observed.")
    report("phone endpoint: app, session door, and daemon route are ready")
    return { status: "ready", machineId: connection.id, url: `${url}#key=${machineBinding.fingerprint}` }
  } finally {
    await runtime.dispose()
  }
}
