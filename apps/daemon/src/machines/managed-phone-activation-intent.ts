/** Durable phone-activation marker for an ordinary managed machine.
 *
 * The marker precedes every remote phone-file publication. While it exists,
 * ordinary daemon startup must ignore the machine endpoint credential and
 * stay inert, including after a systemd restart. Only an explicitly
 * non-restarting probe may exercise the candidate route before the home has
 * durably saved its pin. D037's maintenance exception does not use this file.
 */

import { createHash } from "node:crypto"
import { lstat } from "node:fs/promises"
import { basename, dirname, isAbsolute, join } from "node:path"
import { isDeepStrictEqual } from "node:util"

import { hasExactKeys, isRecord } from "../../../../packages/protocol/src/wire-vocabulary"
import { decodeGatewayDocument, encodeGatewayDocument, type GatewayDocument } from "../phone/phone-gateway"
import { RELAY_ROUTING_ID_PATTERN } from "../phone/relay-identity"
import { isRemoteMachineId } from "./machine-id"
import { encodeMachineEndpointCredential } from "./machine-endpoint-credential"
import type { MachineEndpointIntent } from "./machine-endpoint-ledger"
import { publishPrivateRemoteFileCommand } from "./remote-maintenance-commands"
import { machinePhoneProjection } from "./remote-maintenance-bootstrap-ssh"

const FILE = "managed-phone-activation-v1.intent"
const MAXIMUM_BYTES = 1_100_000
const MAXIMUM_PROJECTION_BYTES = 1_048_576
const MAXIMUM_RELAY_BYTES = 4_096
const MAXIMUM_CREDENTIAL_BYTES = 4_096
const DIGEST = /^[0-9a-f]{64}$/
const UID = /^(0|[1-9][0-9]{0,9})$/

const refused = (): Error => new Error("The managed machine phone activation intent is invalid or pending recovery.")
const sha256 = (value: string): string => createHash("sha256").update(value).digest("hex")

export type ManagedPhoneActivationIdentity = Readonly<{
  machineId: string
  installationId: string
  machineRouteId: string
  artifactGeneration: string
}>

export type ManagedPhoneActivationDocument = ManagedPhoneActivationIdentity & Readonly<{
  version: 1
  ownerUid: string
  /** Public grant projection only: no home identity, private key or secret. */
  projection: string
  relay: string
  credentialDigest: string
  credentialBytes: number
}>

export type ManagedPhoneActivationIntent = Readonly<{
  path: string
  text: string
  digest: string
  bytes: number
  document: ManagedPhoneActivationDocument
}>

const installationRootOf = (stateDirectory: string): string => {
  if (!isAbsolute(stateDirectory) || basename(stateDirectory) !== "state" || stateDirectory.includes("\0")) throw refused()
  return dirname(stateDirectory)
}

export const managedPhoneActivationIntentPath = (stateDirectory: string): string =>
  join(installationRootOf(stateDirectory), FILE)

const secureRelay = (text: string): boolean => {
  if (Buffer.byteLength(text) > MAXIMUM_RELAY_BYTES || !text.endsWith("\n")) return false
  let url: URL
  try { url = new URL(text.trimEnd()) } catch { return false }
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
  return (url.protocol === "wss:" || (url.protocol === "ws:" && loopback)) &&
    url.username === "" && url.password === "" && url.hash === "" &&
    text === `${url.toString()}\n`
}

const publicProjection = (text: string): boolean => {
  if (Buffer.byteLength(text) > MAXIMUM_PROJECTION_BYTES || !text.endsWith("\n")) return false
  try {
    const raw: unknown = JSON.parse(text)
    if (!isRecord(raw) || !hasExactKeys(raw, ["enabled", "port", "devices", "grantRevision"]) || raw.enabled !== true) return false
    const decoded = decodeGatewayDocument(raw)
    return isDeepStrictEqual(raw, machinePhoneProjection(decoded)) &&
      encodeGatewayDocument(raw as GatewayDocument) === text
  } catch { return false }
}

export const decodeManagedPhoneActivationIntent = (
  source: string,
  expected?: ManagedPhoneActivationIdentity,
): ManagedPhoneActivationDocument => {
  if (Buffer.byteLength(source) > MAXIMUM_BYTES || !source.endsWith("\n")) throw refused()
  let value: unknown
  try { value = JSON.parse(source) } catch { throw refused() }
  if (!isRecord(value) || !hasExactKeys(value, [
    "version", "ownerUid", "machineId", "installationId", "machineRouteId",
    "artifactGeneration", "projection", "relay", "credentialDigest", "credentialBytes",
  ]) || value.version !== 1 || typeof value.ownerUid !== "string" || !UID.test(value.ownerUid) ||
    !isRemoteMachineId(value.machineId) ||
    typeof value.installationId !== "string" || !RELAY_ROUTING_ID_PATTERN.test(value.installationId) ||
    typeof value.machineRouteId !== "string" || !RELAY_ROUTING_ID_PATTERN.test(value.machineRouteId) ||
    typeof value.artifactGeneration !== "string" || !DIGEST.test(value.artifactGeneration) ||
    typeof value.projection !== "string" || !publicProjection(value.projection) ||
    typeof value.relay !== "string" || !secureRelay(value.relay) ||
    typeof value.credentialDigest !== "string" || !DIGEST.test(value.credentialDigest) ||
    !Number.isSafeInteger(value.credentialBytes) || (value.credentialBytes as number) <= 0 ||
    (value.credentialBytes as number) > MAXIMUM_CREDENTIAL_BYTES ||
    (expected !== undefined && (
      value.machineId !== expected.machineId || value.installationId !== expected.installationId ||
      value.machineRouteId !== expected.machineRouteId || value.artifactGeneration !== expected.artifactGeneration
    ))) throw refused()
  return value as ManagedPhoneActivationDocument
}

export const createManagedPhoneActivationIntent = (input: {
  readonly installationRoot: string
  readonly stateDirectory: string
  readonly ownerUid: string
  readonly endpoint: MachineEndpointIntent
  readonly artifactGeneration: string
  readonly gateway: GatewayDocument
  readonly relayUrl: string
}): ManagedPhoneActivationIntent => {
  const { endpoint } = input
  if (installationRootOf(input.stateDirectory) !== input.installationRoot ||
    !UID.test(input.ownerUid) || endpoint.enrolled !== true ||
    !isRemoteMachineId(endpoint.machineId) ||
    !RELAY_ROUTING_ID_PATTERN.test(endpoint.installationId) ||
    !RELAY_ROUTING_ID_PATTERN.test(endpoint.machineRouteId) ||
    !DIGEST.test(input.artifactGeneration) || input.gateway.enabled !== true) throw refused()
  const credential = encodeMachineEndpointCredential(endpoint)
  const projection = encodeGatewayDocument(machinePhoneProjection(input.gateway))
  let relay: string
  try { relay = `${new URL(input.relayUrl).toString()}\n` } catch { throw refused() }
  const document: ManagedPhoneActivationDocument = {
    version: 1, ownerUid: input.ownerUid,
    machineId: endpoint.machineId, installationId: endpoint.installationId,
    machineRouteId: endpoint.machineRouteId, artifactGeneration: input.artifactGeneration,
    projection, relay, credentialDigest: sha256(credential), credentialBytes: Buffer.byteLength(credential),
  }
  const text = `${JSON.stringify(document)}\n`
  decodeManagedPhoneActivationIntent(text)
  return { path: managedPhoneActivationIntentPath(input.stateDirectory), text, digest: sha256(text), bytes: Buffer.byteLength(text), document }
}

/** The existing private-file writer publishes and fsyncs the marker before
 * any gateway, relay, or credential file may be published. */
export const managedPhoneActivationIntentPublication = (input: {
  readonly intent: ManagedPhoneActivationIntent
  readonly ownerUid: string
  readonly token: string
}): ReturnType<typeof publishPrivateRemoteFileCommand> => {
  if (input.ownerUid !== input.intent.document.ownerUid ||
      sha256(input.intent.text) !== input.intent.digest ||
      Buffer.byteLength(input.intent.text) !== input.intent.bytes) throw refused()
  return publishPrivateRemoteFileCommand({
    path: input.intent.path, ownerUid: input.ownerUid,
    contents: input.intent.text, token: input.token,
  })
}

/** Startup checks presence before it attempts credential loading. Even a
 * malformed file or symlink blocks the phone credential; only ENOENT permits
 * the ordinary path. The daemon may continue serving contexts inertly. */
export const machinePhoneCredentialAdmission = async (input: {
  readonly stateDirectory: string
  readonly currentUid?: () => number | undefined
}): Promise<"allowed" | "inert"> => {
  const root = installationRootOf(input.stateDirectory)
  const uid = (input.currentUid ?? (() => process.getuid?.()))()
  if (uid === undefined) throw refused()
  let directory: Awaited<ReturnType<typeof lstat>>
  try { directory = await lstat(root) } catch { throw refused() }
  if (!directory.isDirectory() || directory.isSymbolicLink() || directory.uid !== uid || (directory.mode & 0o777) !== 0o700) throw refused()
  try { await lstat(managedPhoneActivationIntentPath(input.stateDirectory)); return "inert" }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "allowed"
    throw refused()
  }
}

/** Bounded Linux Bun command for the authenticated SSH adapter. `read`
 * returns the public marker (or missing-v1); observe/clear require the exact
 * digest and owner. Publication itself uses the existing private-file writer. */
export const managedPhoneActivationIntentCommand = (input: {
  readonly action: "read" | "observe" | "clear"
  readonly runtimePath: string
  readonly stateDirectory: string
  readonly ownerUid: string
  readonly intent: ManagedPhoneActivationIntent
}): readonly string[] => {
  if (input.intent.path !== managedPhoneActivationIntentPath(input.stateDirectory) ||
    !UID.test(input.ownerUid) || input.intent.document.ownerUid !== input.ownerUid ||
    !DIGEST.test(input.intent.digest) || input.intent.bytes !== Buffer.byteLength(input.intent.text) ||
    sha256(input.intent.text) !== input.intent.digest || input.intent.bytes > MAXIMUM_BYTES) throw refused()
  return [input.runtimePath, "--eval", String.raw`
const { createHash } = await import("node:crypto");
const { lstat, open, unlink } = await import("node:fs/promises");
const { dirname } = await import("node:path");
const [action, root, path, uidText, digest, bytesText] = process.argv.slice(-6);
const refuse = () => { throw new Error("The managed machine phone activation intent is invalid or pending recovery.") };
if (!["read", "observe", "clear"].includes(action) || path !== root + "/managed-phone-activation-v1.intent" ||
    !/^(0|[1-9][0-9]{0,9})$/.test(uidText) || !/^[0-9a-f]{64}$/.test(digest) ||
    !/^(0|[1-9][0-9]*)$/.test(bytesText) || dirname(path) !== root) refuse();
const uid = Number(uidText), bytes = Number(bytesText);
const directory = await lstat(root);
if (!directory.isDirectory() || directory.isSymbolicLink() || directory.uid !== uid || (directory.mode & 511) !== 448) refuse();
let stat;
try { stat = await lstat(path) } catch (error) {
  if (error.code !== "ENOENT") throw error;
  if (action === "read") { process.stdout.write("missing-v1\n"); process.exit(0) }
  if (action === "clear") { process.stdout.write("cleared-v1\n"); process.exit(0) }
  refuse();
}
if (!stat.isFile() || stat.isSymbolicLink() || stat.uid !== uid || (stat.mode & 511) !== 384 ||
    stat.nlink !== 1 || stat.size > ${MAXIMUM_BYTES}) refuse();
const handle = await open(path, "r"); let source;
try {
  const opened = await handle.stat();
  if (opened.dev !== stat.dev || opened.ino !== stat.ino || opened.size !== stat.size ||
      opened.mtimeMs !== stat.mtimeMs || opened.ctimeMs !== stat.ctimeMs) refuse();
  source = await handle.readFile();
  const after = await handle.stat();
  if (after.size !== stat.size || after.mtimeMs !== stat.mtimeMs || after.ctimeMs !== stat.ctimeMs) refuse();
} finally { await handle.close() }
if (action === "read") process.stdout.write(source);
else {
  if (source.byteLength !== bytes || createHash("sha256").update(source).digest("hex") !== digest) refuse();
  if (action === "observe") process.stdout.write("present-v1\n");
  else {
    const now = await lstat(path);
    if (now.dev !== stat.dev || now.ino !== stat.ino || now.size !== stat.size ||
        now.mtimeMs !== stat.mtimeMs || now.ctimeMs !== stat.ctimeMs) refuse();
    await unlink(path);
    const rootHandle = await open(root, "r");
    try { await rootHandle.sync() } finally { await rootHandle.close() }
    process.stdout.write("cleared-v1\n");
  }
}
`, input.action, installationRootOf(input.stateDirectory), input.intent.path, input.ownerUid, input.intent.digest, String(input.intent.bytes)]
}
