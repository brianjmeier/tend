/** Contract for an explicitly transient machine phone-route probe.
 *
 * The shipped daemon bundle is forbidden here: it hosts contexts, owns the
 * normal socket, and may revive sessions. A separately built phone-only
 * artifact must be pinned before this plan may be used. It has its own
 * control socket, no session children, no restart, and a systemd runtime cap.
 * The dedicated artifact is packaged separately. The activation adapter uses
 * this plan behind the home grant lease; ordinary deployment does not call
 * that adapter automatically, so this module opens no door by itself.
 */

import { createHash } from "node:crypto"
import { lstat } from "node:fs/promises"
import { isDeepStrictEqual } from "node:util"

import { hasExactKeys, isRecord } from "../../../../packages/protocol/src/wire-vocabulary"
import { deriveArtifactGenerationFromManifest } from "./artifact-generation"
import { decodeMachineSealBinding, type MachineSealBinding } from "./machine-endpoint"
import { encodeMachineEndpointCredential, readMachineEndpointCredential } from "./machine-endpoint-credential"
import { isRemoteMachineId } from "./machine-id"
import {
  decodeManagedPhoneActivationIntent,
  managedPhoneActivationIntentPath,
  type ManagedPhoneActivationIntent,
} from "./managed-phone-activation-intent"
import type { RemoteUserServicePlan } from "./remote-user-service"
import { readStableRegularFile } from "../state/stable-regular-file"
import { decodeSealKey, sealFingerprint } from "../phone/seal"

const DIGEST = /^[0-9a-f]{64}$/
const TOKEN = /^[0-9a-f]{32}$/
const refused = (): Error => new Error("The managed machine phone-only probe plan was refused.")
const sha256 = (value: Uint8Array | string): string => createHash("sha256").update(value).digest("hex")

export type ManagedPhoneTransientProbePlan = Readonly<{
  unit: string
  argv: readonly string[]
  stopArgv: readonly string[]
  controlSocketPath: string
  maximumSeconds: number
  intent: ManagedPhoneActivationIntent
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
  publishCredential(): Promise<void>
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
  await port.publishCredential()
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
  credential: Awaited<ReturnType<typeof readMachineEndpointCredential>>
  sealFingerprint: string | undefined
}>> => {
  const { service } = input
  if (input.stateDirectory !== service.daemon.stateDirectory ||
      !isRemoteMachineId(input.machineId) ||
      input.probeArtifactPath !== `${service.daemon.active.directory}/phone-probe.mjs` ||
      input.probeArtifactPath === service.daemon.active.bundlePath ||
      !DIGEST.test(input.markerDigest) || !DIGEST.test(input.probeArtifactDigest)) throw refused()
  const uid = process.getuid?.()
  if (uid === undefined || String(uid) !== service.owner.uid) throw refused()
  const privateDir = async (path: string) => {
    let stat: Awaited<ReturnType<typeof lstat>>
    try { stat = await lstat(path) } catch { throw refused() }
    if (!stat.isDirectory() || stat.isSymbolicLink() || stat.uid !== uid || (stat.mode & 0o777) !== 0o700) throw refused()
  }
  await privateDir(service.daemon.root)
  await privateDir(service.daemon.stateDirectory)
  await privateDir(service.daemon.active.directory)
  const privateBytes = (path: string, maximumSize: number) => readStableRegularFile({
    path, maximumSize, refused,
    accepts: (stat) => stat.uid === uid && (stat.mode & 0o777) === 0o600 && stat.nlink === 1,
  })
  const utf8 = (bytes: Uint8Array): string => {
    try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes) }
    catch { throw refused() }
  }
  const marker = await privateBytes(managedPhoneActivationIntentPath(input.stateDirectory), 1_100_000)
  if (sha256(marker) !== input.markerDigest) throw refused()
  let intent: ReturnType<typeof decodeManagedPhoneActivationIntent>
  try { intent = decodeManagedPhoneActivationIntent(utf8(marker)) } catch { throw refused() }
  if (intent.ownerUid !== service.owner.uid || intent.machineId !== input.machineId) throw refused()
  const [manifest, probeArtifact, gateway, relay] = await Promise.all([
    privateBytes(service.daemon.active.manifestPath, 256),
    privateBytes(input.probeArtifactPath, 64 * 1024 * 1024),
    privateBytes(`${input.stateDirectory}/gateway.json`, 1_048_576),
    privateBytes(`${input.stateDirectory}/relay.url`, 4_096),
  ])
  let gatewayValue: unknown
  try { gatewayValue = JSON.parse(utf8(gateway)) } catch { throw refused() }
  if (!isRecord(gatewayValue) ||
      !(hasExactKeys(gatewayValue, ["enabled", "port", "devices", "grantRevision"]) ||
        hasExactKeys(gatewayValue, ["enabled", "port", "devices", "grantRevision", "seal"]))) throw refused()
  const { seal, ...publicFields } = gatewayValue
  let projection: unknown
  try { projection = JSON.parse(intent.projection) } catch { throw refused() }
  if (!isDeepStrictEqual(publicFields, projection)) throw refused()
  let existingSealFingerprint: string | undefined
  if (seal === undefined) {
    if (utf8(gateway) !== intent.projection) throw refused()
  } else {
    if (!isRecord(seal) || !hasExactKeys(seal, ["privateJwk", "publicJwk"])) throw refused()
    const decoded = decodeSealKey(seal)
    if (decoded === undefined ||
        decoded.privateJwk.x !== decoded.publicJwk.x ||
        decoded.privateJwk.y !== decoded.publicJwk.y) throw refused()
    try {
      await crypto.subtle.importKey("jwk", decoded.privateJwk, { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"])
      existingSealFingerprint = await sealFingerprint(crypto.subtle, decoded.publicJwk)
    } catch { throw refused() }
  }
  if (deriveArtifactGenerationFromManifest(utf8(manifest)) !== intent.artifactGeneration ||
      sha256(probeArtifact) !== input.probeArtifactDigest ||
      utf8(relay) !== intent.relay) throw refused()
  let credential: Awaited<ReturnType<typeof readMachineEndpointCredential>>
  try { credential = await readMachineEndpointCredential({ stateDirectory: input.stateDirectory, expectedMachineId: input.machineId }) }
  catch { throw refused() }
  const canonicalCredential = encodeMachineEndpointCredential({ ...credential, enrolled: true })
  if (Buffer.byteLength(canonicalCredential) !== intent.credentialBytes ||
      sha256(canonicalCredential) !== intent.credentialDigest) throw refused()
  if (credential.installationId !== intent.installationId ||
      credential.machineRouteId !== intent.machineRouteId) throw refused()
  return { intent, credential, sealFingerprint: existingSealFingerprint }
}

/** A foreground `systemd-run` request stays open while the adapter probes
 * over a separate SSH command. The transient unit itself cannot restart and
 * is collected after exit; the service manager kills it at its runtime cap
 * even when the home disappears. The normal persistent unit is never named. */
export const planManagedPhoneTransientProbe = (input: {
  readonly service: RemoteUserServicePlan
  readonly machineId: string
  readonly intent: ManagedPhoneActivationIntent
  readonly artifact: Readonly<{ path: string; digest: string; bytes: number }>
  readonly token: string
  readonly maximumSeconds: number
}): ManagedPhoneTransientProbePlan => {
  const { service, intent, artifact } = input
  const expected = {
    machineId: input.machineId,
    installationId: intent.document.installationId,
    machineRouteId: intent.document.machineRouteId,
    artifactGeneration: intent.document.artifactGeneration,
  }
  if (!isRemoteMachineId(input.machineId) || !TOKEN.test(input.token) || !Number.isInteger(input.maximumSeconds) ||
      input.maximumSeconds < 10 || input.maximumSeconds > 60 ||
      artifact.path !== `${service.daemon.active.directory}/phone-probe.mjs` ||
      artifact.path === service.daemon.active.bundlePath || !DIGEST.test(artifact.digest) ||
      !Number.isSafeInteger(artifact.bytes) || artifact.bytes <= 0 || artifact.bytes > 64 * 1024 * 1024 ||
      intent.path !== managedPhoneActivationIntentPath(service.daemon.stateDirectory) ||
      intent.document.ownerUid !== service.owner.uid ||
      intent.digest !== createHash("sha256").update(intent.text).digest("hex") ||
      intent.bytes !== Buffer.byteLength(intent.text) ||
      intent.document.machineId !== expected.machineId) throw refused()
  try { decodeManagedPhoneActivationIntent(intent.text, expected) } catch { throw refused() }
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
    maximumSeconds: input.maximumSeconds, intent, artifact }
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
      machineRouteId: plan.intent.document.machineRouteId,
    })
    if (binding === undefined) throw refused()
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
