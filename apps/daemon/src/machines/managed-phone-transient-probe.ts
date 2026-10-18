/** Contract for an explicitly transient machine phone-route probe.
 *
 * The shipped daemon bundle is forbidden here: it hosts stations, owns the
 * normal socket, and may revive sessions. A separately built phone-only
 * artifact must be pinned before this plan may be used. It has its own
 * control socket, no session children, no restart, and a systemd runtime cap.
 * The dedicated artifact is packaged separately. The activation adapter uses
 * this plan behind the home grant lease; ordinary deployment does not call
 * that adapter automatically, so this module opens no door by itself.
 */

import { createHash } from "node:crypto"
import { lstat } from "node:fs/promises"

import { hasExactKeys, isRecord } from "../../../../packages/protocol/src/wire-vocabulary"
import { isRouteId } from "../../../../packages/protocol/src/route-relay-wire"
import { deriveArtifactGenerationFromManifest } from "./artifact-generation"
import { decodeMachineSealBinding, type MachineSealBinding } from "./machine-endpoint"
import { readMachineEndpointKey, routeOfMachineEndpointKey, type MachineEndpointKey } from "./machine-endpoint-key"
import { isRemoteMachineId } from "./machine-id"
import {
  decodeManagedPhoneActivationIntent,
  managedPhoneActivationIntentPath,
  type ManagedPhoneActivationIntent,
} from "./managed-phone-activation-intent"
import type { RemoteUserServicePlan } from "./remote-user-service"
import { readStableRegularFile } from "../state/stable-regular-file"
import { decodeSealKey, sealFingerprint } from "../phone/seal"
import { publishedMachineGateway } from "../phone/gateway-document-format"

const DIGEST = /^[0-9a-f]{64}$/
const TOKEN = /^[0-9a-f]{32}$/
const refused = (check: string): Error => new Error(`The managed machine phone-only probe plan was refused: ${check}.`)
const sha256 = (value: Uint8Array | string): string => createHash("sha256").update(value).digest("hex")

export type ManagedPhoneTransientProbePlan = Readonly<{
  unit: string
  argv: readonly string[]
  stopArgv: readonly string[]
  controlSocketPath: string
  maximumSeconds: number
  intent: ManagedPhoneActivationIntent
  machineRouteId: string
  artifact: Readonly<{ path: string; digest: string; bytes: number }>
}>

/** Preparation boundary owned by the eventual SSH adapter. An ordinary
 * daemon may have passed its startup marker check just before publication,
 * so the client fence and an exact stopped-service proof MUST precede the
 * marker. A lost marker write is not authority to publish phone files; the
 * exact durable marker is re-observed first. Any failure leaves the fence in
 * place for the separate inert recovery path. */
export type ManagedPhoneTransientProbePreparation = Readonly<{
  fenceManagedClient(): Promise<void>
  stopPersistent(): Promise<void>
  provePersistentStopped(): Promise<void>
  publishDurableIntent(): Promise<void>
  observeExactIntent(): Promise<void>
  publishProjection(): Promise<void>
  publishRelay(): Promise<void>
  mintEndpointKey(): Promise<void>
}>

export const prepareManagedPhoneTransientProbe = async (port: ManagedPhoneTransientProbePreparation): Promise<void> => {
  await port.fenceManagedClient()
  await port.stopPersistent()
  await port.provePersistentStopped()
  await port.publishDurableIntent()
  await port.observeExactIntent()
  await port.provePersistentStopped()
  await port.publishProjection()
  await port.publishRelay()
  await port.mintEndpointKey()
  await port.provePersistentStopped()
}

/** A phone-only process rechecks all standing bytes itself. The home-side
 * observations in the adapter are not sufficient: an SSH answer can be lost
 * or a file can change between observation and transient launch. No route is
 * opened by this function; it returns the candidate only after exact custody
 * and identity have been proved. */
export const authorizeManagedPhoneTransientProbe = async (input: {
  readonly service: RemoteUserServicePlan
  readonly stateDirectory: string
  readonly machineId: string
  readonly markerDigest: string
  readonly probeArtifactPath: string
  readonly probeArtifactDigest: string
}): Promise<Readonly<{
  intent: ReturnType<typeof decodeManagedPhoneActivationIntent>
  key: MachineEndpointKey
  route: string
  sealFingerprint: string | undefined
}>> => {
  const { service } = input
  if (input.stateDirectory !== service.daemon.stateDirectory ||
      !isRemoteMachineId(input.machineId) ||
      input.probeArtifactPath !== `${service.daemon.active.directory}/phone-probe.mjs` ||
      input.probeArtifactPath === service.daemon.active.bundlePath ||
      !DIGEST.test(input.markerDigest) || !DIGEST.test(input.probeArtifactDigest)) throw refused("its state directory, machine id, artifact path or digests are not this installation's")
  const uid = process.getuid?.()
  if (uid === undefined || String(uid) !== service.owner.uid) throw refused("it runs as another user than the installation's owner")
  const privateDir = async (path: string) => {
    let stat: Awaited<ReturnType<typeof lstat>>
    try { stat = await lstat(path) } catch { throw refused(`${path} is missing`) }
    if (!stat.isDirectory() || stat.isSymbolicLink() || stat.uid !== uid || (stat.mode & 0o777) !== 0o700) throw refused(`${path} is not a private directory`)
  }
  await privateDir(service.daemon.root)
  await privateDir(service.daemon.stateDirectory)
  await privateDir(service.daemon.active.directory)
  const privateBytes = (path: string, maximumSize: number) => readStableRegularFile({
    path, maximumSize, refused: () => refused(`${path} is missing or not a private regular file with one link`),
    accepts: (stat) => stat.uid === uid && (stat.mode & 0o777) === 0o600 && stat.nlink === 1,
  })
  const utf8 = (bytes: Uint8Array): string => {
    try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes) }
    catch { throw refused("a private file is not UTF-8") }
  }
  const marker = await privateBytes(managedPhoneActivationIntentPath(input.stateDirectory), 1_100_000)
  if (sha256(marker) !== input.markerDigest) throw refused("the activation marker differs from the one the home published")
  let intent: ReturnType<typeof decodeManagedPhoneActivationIntent>
  try { intent = decodeManagedPhoneActivationIntent(utf8(marker)) } catch { throw refused("the activation marker does not decode") }
  if (intent.ownerUid !== service.owner.uid || intent.machineId !== input.machineId) throw refused("the activation marker names another owner or machine")
  const [manifest, probeArtifact, gateway, relay] = await Promise.all([
    privateBytes(service.daemon.active.manifestPath, 256),
    privateBytes(input.probeArtifactPath, 64 * 1024 * 1024),
    privateBytes(`${input.stateDirectory}/gateway.json`, 1_048_576),
    privateBytes(`${input.stateDirectory}/relay.url`, 4_096),
  ])
  const standing = publishedMachineGateway(utf8(gateway), intent.projection)
  if (standing.kind === "refused") throw refused("gateway.json is not the projection the marker names")
  let existingSealFingerprint: string | undefined
  if (standing.kind === "sealed") {
    const seal = standing.seal
    if (!isRecord(seal) || !hasExactKeys(seal, ["privateJwk", "publicJwk"])) throw refused("gateway.json carries a malformed seal")
    const decoded = decodeSealKey(seal)
    if (decoded === undefined ||
        decoded.privateJwk.x !== decoded.publicJwk.x ||
        decoded.privateJwk.y !== decoded.publicJwk.y) throw refused("gateway.json carries a seal whose halves differ")
    try {
      await crypto.subtle.importKey("jwk", decoded.privateJwk, { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"])
      existingSealFingerprint = await sealFingerprint(crypto.subtle, decoded.publicJwk)
    } catch { throw refused("gateway.json carries a seal that does not import") }
  }
  if (deriveArtifactGenerationFromManifest(utf8(manifest)) !== intent.artifactGeneration) throw refused("the active manifest is another generation than the marker names")
  if (sha256(probeArtifact) !== input.probeArtifactDigest) throw refused("phone-probe.mjs differs from the pinned probe artifact")
  if (utf8(relay) !== intent.relay) throw refused("relay.url differs from the relay the marker names")
  let key: MachineEndpointKey | undefined
  try { key = await readMachineEndpointKey({ stateDirectory: input.stateDirectory, expected: { machineId: input.machineId, installationId: intent.installationId }, ownerUid: uid }) }
  catch { throw refused("the machine endpoint key could not be read") }
  if (key === undefined) throw refused("the machine endpoint key is missing")
  const route = await routeOfMachineEndpointKey(crypto.subtle, key)
  return { intent, key, route, sealFingerprint: existingSealFingerprint }
}

/** A foreground `systemd-run` request stays open while the adapter probes
 * over a separate SSH command. The transient unit itself cannot restart and
 * is collected after exit; the service manager kills it at its runtime cap
 * even when the home disappears. The normal persistent unit is never named. */
export const planManagedPhoneTransientProbe = (input: {
  readonly service: RemoteUserServicePlan
  readonly machineId: string
  readonly machineRouteId: string
  readonly intent: ManagedPhoneActivationIntent
  readonly artifact: Readonly<{ path: string; digest: string; bytes: number }>
  readonly token: string
  readonly maximumSeconds: number
}): ManagedPhoneTransientProbePlan => {
  const { service, intent, artifact } = input
  const expected = {
    machineId: input.machineId,
    installationId: intent.document.installationId,
    artifactGeneration: intent.document.artifactGeneration,
  }
  if (!isRemoteMachineId(input.machineId) || !isRouteId(input.machineRouteId) || !TOKEN.test(input.token) || !Number.isInteger(input.maximumSeconds) ||
      input.maximumSeconds < 10 || input.maximumSeconds > 60 ||
      artifact.path !== `${service.daemon.active.directory}/phone-probe.mjs` ||
      artifact.path === service.daemon.active.bundlePath || !DIGEST.test(artifact.digest) ||
      !Number.isSafeInteger(artifact.bytes) || artifact.bytes <= 0 || artifact.bytes > 64 * 1024 * 1024 ||
      intent.path !== managedPhoneActivationIntentPath(service.daemon.stateDirectory) ||
      intent.document.ownerUid !== service.owner.uid ||
      intent.digest !== createHash("sha256").update(intent.text).digest("hex") ||
      intent.bytes !== Buffer.byteLength(intent.text) ||
      intent.document.machineId !== expected.machineId) throw refused("its service, marker or artifact facts are not this installation's")
  try { decodeManagedPhoneActivationIntent(intent.text, expected) } catch { throw refused("the activation marker does not decode") }
  /* The unit name carries only hashes of this installation root and exact
   * marker, then its random token. Crash recovery can identify its own
   * transient without stopping another installation's probe under the same
   * Linux user; it still verifies ExecStart and marker custody before stop. */
  const rootTag = sha256(service.daemon.root).slice(0, 16)
  const intentTag = intent.digest.slice(0, 16)
  const unit = `tend-phone-probe-${rootTag}-${intentTag}-${input.token}.service`
  const controlSocketPath = `${service.daemon.runtimeDirectory}/phone-probe-${input.token}.sock`
  const argv = [
    "systemd-run", "--user", "--wait", "--collect", "--pipe", "--service-type=exec",
    `--unit=${unit}`, "--property=Restart=no",
    `--property=RuntimeMaxSec=${input.maximumSeconds}s`,
    "--property=TimeoutStopSec=5s", "--property=KillMode=control-group",
    "--property=NoNewPrivileges=yes", "--property=UMask=0077",
    `--setenv=TEND_MACHINE_PHONE_PROBE_INTENT_SHA256=${intent.digest}`,
    `--setenv=TEND_MACHINE_PHONE_PROBE_ARTIFACT_SHA256=${artifact.digest}`,
    "--", service.daemon.active.runtimePath, artifact.path,
    "--state-directory", service.daemon.stateDirectory,
    "--machine-id", intent.document.machineId,
    "--activation-intent-path", intent.path,
    "--control-socket-path", controlSocketPath,
    "--maximum-seconds", String(input.maximumSeconds),
  ]
  return { unit, argv, stopArgv: ["systemctl", "--user", "stop", unit], controlSocketPath,
    maximumSeconds: input.maximumSeconds, intent, machineRouteId: input.machineRouteId, artifact }
}

export type ManagedPhoneTransientProbePort = Readonly<{
  /** The persistent service was restarted under the durable marker and is
   *  ready without a phone gateway. The phone-only entry reads its exact
   *  health, while ordinary startup still denies its saved credential. */
  provePersistentInert(): Promise<void>
  /** Digest and phone-only entry identity, from the active artifact manifest. */
  proveProbeArtifact(plan: ManagedPhoneTransientProbePlan): Promise<void>
  observeExactIntent(plan: ManagedPhoneTransientProbePlan): Promise<void>
  /** Must acknowledge only once the distinct transient unit is active, while
   * retaining its foreground `--wait` handle for stop/join. */
  launchTransient(plan: ManagedPhoneTransientProbePlan): Promise<void>
  proveTransientActive(plan: ManagedPhoneTransientProbePlan): Promise<void>
  probeSealedRoute(plan: ManagedPhoneTransientProbePlan): Promise<unknown>
  /** Idempotently stop and join even after an ambiguous launch response. */
  stopAndJoinTransient(plan: ManagedPhoneTransientProbePlan): Promise<void>
  proveTransientStopped(plan: ManagedPhoneTransientProbePlan): Promise<void>
}>

/** Returns a binding only after the short-lived probe is gone. It does not
 * save a pin, retire the marker, or start the ordinary persistent service;
 * those are later home-owned commit steps. Any attempted launch gets exact
 * stop/join cleanup, including a lost start acknowledgement. */
export const runManagedPhoneTransientProbe = async (input: {
  readonly plan: ManagedPhoneTransientProbePlan
  readonly port: ManagedPhoneTransientProbePort
}): Promise<MachineSealBinding> => {
  const { plan, port } = input
  await port.provePersistentInert()
  await port.proveProbeArtifact(plan)
  await port.observeExactIntent(plan)
  let attempted = false
  try {
    attempted = true
    await port.launchTransient(plan)
    await port.proveTransientActive(plan)
    const raw = await port.probeSealedRoute(plan)
    const binding = decodeMachineSealBinding(raw, {
      version: 1, machineId: plan.intent.document.machineId,
      installationId: plan.intent.document.installationId,
      machineRouteId: plan.machineRouteId,
    })
    if (binding === undefined) throw refused("the transient answered a malformed binding")
    await port.stopAndJoinTransient(plan)
    await port.proveTransientStopped(plan)
    return binding
  } catch (primary) {
    if (!attempted) throw primary
    try {
      await port.stopAndJoinTransient(plan)
      await port.proveTransientStopped(plan)
    } catch (cleanup) {
      throw new AggregateError([primary, cleanup], "The transient phone probe and exact cleanup both failed.")
    }
    throw primary
  }
}
