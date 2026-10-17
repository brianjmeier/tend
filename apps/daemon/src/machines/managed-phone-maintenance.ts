import { isHomeId } from "../../../../packages/protocol/src/home-id"
/** Fixed Linux maintenance operations compiled into the descriptor-pinned
 * runtime launcher. No source code or operation name is read from SSH stdin. */

import { createHash } from "node:crypto"
import type { Stats } from "node:fs"
import { lstat, open, unlink, rename } from "node:fs/promises"
import { basename, dirname, resolve } from "node:path"
import { isRemoteMachineId } from "./machine-id"
import { sealFingerprint } from "../phone/seal"
import { encodeGatewayDocument, publishedMachineGateway } from "../phone/gateway-document-format"
import { isDaemonInstanceId } from "../../../../packages/protocol/src/daemon-identity"
import { isRouteId, mintRelayKey } from "../../../../packages/protocol/src/route-relay-wire"
import { isRecord } from "../../../../packages/protocol/src/wire-vocabulary"
import {
  decodeMachineEndpointKey,
  encodeMachineEndpointKey,
  machineEndpointKeyPath,
  readMachineEndpointKey,
  routeOfMachineEndpointKey,
  type MachineEndpointKey,
} from "./machine-endpoint-key"

const UID = /^(0|[1-9][0-9]{0,9})$/
const DIGEST = /^[0-9a-f]{64}$/
const refused = (): never => { throw new Error("The managed phone maintenance operation was refused.") }
const privatePath = (path: string): boolean =>
  path.length <= 1_024 && /^\/[A-Za-z0-9_./-]+$/.test(path) && resolve(path) === path &&
  !path.slice(1).split("/").some(part => part === "." || part === "..")

const exact = (value: unknown, names: readonly string[]): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value) &&
  Object.keys(value).length === names.length && names.every(name => Object.hasOwn(value, name))

const same = (left: { dev: number; ino: number; size: number; mtimeMs: number; ctimeMs: number },
  right: { dev: number; ino: number; size: number; mtimeMs: number; ctimeMs: number }): boolean =>
  left.dev === right.dev && left.ino === right.ino && left.size === right.size &&
  left.mtimeMs === right.mtimeMs && left.ctimeMs === right.ctimeMs

const readInput = async (maximum: number): Promise<Uint8Array> => {
  const reader = Bun.stdin.stream().getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > maximum) refused()
      chunks.push(value)
    }
  } finally { reader.releaseLock() }
  return Buffer.concat(chunks, size)
}

const noInput = async (): Promise<void> => { if ((await readInput(0)).byteLength !== 0) refused() }

const privateDirectory = async (path: string, uid: number) => {
  const stat = await lstat(path)
  if (!stat.isDirectory() || stat.isSymbolicLink() || stat.uid !== uid || (stat.mode & 0o777) !== 0o700) refused()
  return stat
}

const privateFile = (stat: Stats, uid: number, maximum: number): boolean =>
  stat.isFile() && !stat.isSymbolicLink() && stat.uid === uid && (stat.mode & 0o777) === 0o600 &&
  stat.nlink === 1 && stat.size <= maximum

const stableFile = async (path: string, uid: number, maximum: number) => {
  const stat = await lstat(path)
  if (!privateFile(stat, uid, maximum)) refused()
  const handle = await open(path, "r")
  try {
    if (!same(stat, await handle.stat())) refused()
    const buffer = Buffer.alloc(maximum + 1)
    let length = 0
    for (;;) {
      const { bytesRead } = await handle.read(buffer, length, buffer.length - length, length)
      if (bytesRead === 0) break
      length += bytesRead
      if (length > maximum) refused()
    }
    const source = buffer.subarray(0, length)
    if (!same(stat, await handle.stat())) refused()
    return { stat, source }
  } finally { await handle.close() }
}

const activationIntent = async (args: readonly string[]): Promise<void> => {
  if (args.length !== 6) refused()
  const [action, root, path, uidText, digest, bytesText] = args as [string, string, string, string, string, string]
  if (!["read", "observe", "clear"].includes(action) || !privatePath(root) || !privatePath(path) ||
      path !== `${root}/managed-phone-activation-v1.intent` ||
      !UID.test(uidText) || !DIGEST.test(digest) || !/^(0|[1-9][0-9]*)$/.test(bytesText) || dirname(path) !== root) refused()
  await noInput()
  const uid = Number(uidText), bytes = Number(bytesText)
  await privateDirectory(root, uid)
  let standing: Awaited<ReturnType<typeof stableFile>> | undefined
  try { standing = await stableFile(path, uid, 1_100_000) }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
    if (action === "read") { process.stdout.write("missing-v1\n"); return }
    if (action === "clear") { process.stdout.write("cleared-v1\n"); return }
    refused()
  }
  if (standing === undefined) throw new Error("The managed phone maintenance operation was refused.")
  if (action === "read") { process.stdout.write(standing.source); return }
  if (standing.source.byteLength !== bytes || createHash("sha256").update(standing.source).digest("hex") !== digest) refused()
  if (action === "observe") { process.stdout.write("present-v1\n"); return }
  if (!same(standing.stat, await lstat(path))) refused()
  await unlink(path)
  const rootHandle = await open(root, "r")
  try { await rootHandle.sync() } finally { await rootHandle.close() }
  process.stdout.write("cleared-v1\n")
}

const gatewayPublish = async (args: readonly string[], subtle: SubtleCrypto): Promise<void> => {
  if (args.length !== 2) refused()
  const [path, uidText] = args as [string, string]
  if (!privatePath(path) || !path.endsWith("/gateway.json") || !UID.test(uidText)) refused()
  const uid = Number(uidText), parent = dirname(path)
  const directory = await privateDirectory(parent, uid)
  const incoming = await readInput(1_048_576)
  let projection: unknown
  try { projection = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(incoming)) } catch { refused() }
  if (!exact(projection, ["enabled", "port", "devices", "grantRevision"]) || projection.enabled !== true ||
      !Number.isInteger(projection.port) || !Array.isArray(projection.devices) ||
      !Number.isSafeInteger(projection.grantRevision) || (projection.grantRevision as number) < 0) refused()
  const desired = projection as Record<string, unknown>
  let before: Awaited<ReturnType<typeof stableFile>> | undefined
  try { before = await stableFile(path, uid, 1_048_576) }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error }
  let seal: unknown
  if (before !== undefined) {
    let current: unknown
    try { current = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(before.source)) } catch { refused() }
    if (!current || typeof current !== "object" || Array.isArray(current) ||
        typeof Reflect.get(current, "enabled") !== "boolean" || !Number.isInteger(Reflect.get(current, "port")) ||
        !Array.isArray(Reflect.get(current, "devices")) ||
        Object.keys(current).some(key => !["enabled", "port", "devices", "seal", "grantRevision"].includes(key))) refused()
    const previous = current as Record<string, unknown>
    const oldRevision = previous.grantRevision ?? 0
    if (!Number.isSafeInteger(oldRevision) || (oldRevision as number) < 0 || (oldRevision as number) > (desired.grantRevision as number)) refused()
    const grants = (devices: unknown[]) => JSON.stringify(devices.map(device => ({
      id: Reflect.get(device as object, "id"), credential: Reflect.get(device as object, "credential"),
    })))
    if (oldRevision === desired.grantRevision && grants(previous.devices as unknown[]) !== grants(desired.devices as unknown[])) refused()
    seal = previous.seal
    if (seal !== undefined) {
      if (!exact(seal, ["privateJwk", "publicJwk"]) || typeof seal.publicJwk !== "object" || seal.publicJwk === null ||
          typeof seal.privateJwk !== "object" || seal.privateJwk === null ||
          "d" in seal.publicJwk || Reflect.get(seal.privateJwk, "x") !== Reflect.get(seal.publicJwk, "x") ||
          Reflect.get(seal.privateJwk, "y") !== Reflect.get(seal.publicJwk, "y")) refused()
      const storedSeal = seal as Record<string, unknown>
      try {
        await subtle.importKey("jwk", storedSeal.privateJwk as JsonWebKey, { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"])
        await subtle.importKey("jwk", storedSeal.publicJwk as JsonWebKey, { name: "ECDH", namedCurve: "P-256" }, false, [])
      } catch { refused() }
    }
  }
  const next = encodeGatewayDocument({ ...desired, ...(seal === undefined ? {} : { seal }) })
  if (Buffer.byteLength(next) > 1_048_576) refused()
  const stage = `${path}.incoming-${crypto.randomUUID()}`
  const handle = await open(stage, "wx", 0o600)
  await handle.chmod(0o600)
  const staged = await handle.stat()
  try {
    try { await handle.writeFile(next); await handle.sync() } finally { await handle.close() }
    const stageNow = await lstat(stage)
    if (stageNow.dev !== staged.dev || stageNow.ino !== staged.ino || !privateFile(stageNow, uid, 1_048_576)) refused()
    const now = await lstat(parent)
    if (now.dev !== directory.dev || now.ino !== directory.ino) refused()
    if (before !== undefined) { if (!same(before.stat, await lstat(path))) refused() }
    else { try { await lstat(path); refused() } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error } }
    await rename(stage, path)
    const dir = await open(parent, "r")
    try { await dir.sync() } finally { await dir.close() }
  } finally {
    let remaining: Awaited<ReturnType<typeof lstat>> | undefined
    try { remaining = await lstat(stage) } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error }
    if (remaining !== undefined) {
      if (remaining.dev !== staged.dev || remaining.ino !== staged.ino) refused()
      await unlink(stage)
    }
  }
  process.stdout.write("tend-machine-gateway-published\n")
}

const machineEndpointKeyFromSource = (source: Uint8Array): MachineEndpointKey => {
  let text: string
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(source) } catch { throw refused() }
  let parsed: unknown
  try { parsed = JSON.parse(text) } catch { throw refused() }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw refused()
  const stored = parsed as Record<string, unknown>
  if (typeof stored.machineId !== "string" || typeof stored.installationId !== "string") throw refused()
  return decodeMachineEndpointKey(text, { machineId: stored.machineId, installationId: stored.installationId })
}

const phoneFiles = async (args: readonly string[], subtle: SubtleCrypto): Promise<void> => {
  if (args.length < 3 || args.length > 4) refused()
  const [root, uidText, action, expectedFingerprint] = args as [string, string, string, string | undefined]
  const pinned = action === "prove"
  if (!privatePath(root) || !UID.test(uidText) || !["prepare", "restore", "check", "prove"].includes(action) ||
      (pinned ? !/^[a-z2-7]{32}$/.test(expectedFingerprint ?? "") || !root.endsWith("/state") : expectedFingerprint !== undefined)) refused()
  const uid = Number(uidText)
  const source = await readInput(1_056_768)
  let expected: unknown
  try { expected = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(source)) } catch { refused() }
  if (!exact(expected, ["gateway", "relay", "route"]) ||
      typeof expected.gateway !== "string" || typeof expected.relay !== "string" ||
      typeof expected.route !== "string") refused()
  const values = expected as Record<"gateway" | "relay" | "route", string>
  if (values.route !== "" && !isRouteId(values.route)) refused()
  const directory = await privateDirectory(root, uid)
  const marker = `${dirname(root)}/managed-phone-activation-v1.intent`
  const noMarker = async () => {
    try { await lstat(marker); refused() }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error }
  }
  if (pinned) {
    await noMarker()
  }
  const paths = ["gateway.json", "relay.url", "machine-endpoint-v2.json"].map(name => `${root}/${name}`)
  const observed: Array<{ stat: Stats; source: Uint8Array } | undefined> = []
  for (const path of paths) {
    try {
      observed.push(await stableFile(path, uid, 1_048_576))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
      observed.push(undefined)
    }
  }
  if (action === "prepare") {
    if (observed.some(value => value !== undefined)) refused()
    process.stdout.write("managed-phone-inert-v1\n")
    return
  }
  if (pinned && observed.some(value => value === undefined)) refused()
  let provedFingerprint: string | undefined
  const gatewayEntry = observed[0]
  if (gatewayEntry !== undefined) {
    const standing = publishedMachineGateway(new TextDecoder("utf-8", { fatal: true }).decode(gatewayEntry.source), values.gateway)
    if (standing.kind === "refused" || (pinned && standing.kind === "unsealed")) refused()
    if (standing.kind === "sealed") {
      const seal = standing.seal
      if (!exact(seal, ["privateJwk", "publicJwk"]) || typeof seal.privateJwk !== "object" || seal.privateJwk === null ||
          typeof seal.publicJwk !== "object" || seal.publicJwk === null || "d" in seal.publicJwk ||
          Reflect.get(seal.privateJwk, "x") !== Reflect.get(seal.publicJwk, "x") ||
          Reflect.get(seal.privateJwk, "y") !== Reflect.get(seal.publicJwk, "y")) refused()
      const storedSeal = seal as Record<string, unknown>
      try {
        await subtle.importKey("jwk", storedSeal.privateJwk as JsonWebKey, { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"])
        await subtle.importKey("jwk", storedSeal.publicJwk as JsonWebKey, { name: "ECDH", namedCurve: "P-256" }, false, [])
        provedFingerprint = await sealFingerprint(subtle, storedSeal.publicJwk as JsonWebKey)
      } catch { refused() }
    }
  }
  const relayEntry = observed[1]
  if (relayEntry !== undefined && new TextDecoder("utf-8", { fatal: true }).decode(relayEntry.source) !== values.relay) refused()
  let removeKey = false
  const keyEntry = observed[2]
  if (keyEntry !== undefined) {
    const key = machineEndpointKeyFromSource(keyEntry.source)
    const keyRoute = await routeOfMachineEndpointKey(subtle, key)
    if (pinned) {
      if (values.route === "" || keyRoute !== values.route) refused()
    } else {
      const { source: markerSource } = await stableFile(marker, uid, 1_100_000)
      let markerValue: unknown
      try { markerValue = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(markerSource)) } catch { refused() }
      if (typeof markerValue !== "object" || markerValue === null || Array.isArray(markerValue)) refused()
      const markerRecord = markerValue as Record<string, unknown>
      if (key.machineId === markerRecord.machineId && key.installationId === markerRecord.installationId &&
          (values.route === "" || keyRoute === values.route)) removeKey = true
    }
  }
  if (pinned) {
    if (provedFingerprint !== expectedFingerprint) refused()
    await noMarker()
    const stillPrivate = await privateDirectory(root, uid)
    if (stillPrivate.dev !== directory.dev || stillPrivate.ino !== directory.ino) refused()
    for (let index = 0; index < observed.length; index += 1) {
      if (!same(observed[index]!.stat, await lstat(paths[index]!))) refused()
    }
    process.stdout.write("phone-files-proved-v1\n")
    return
  }
  const currentDirectory = await privateDirectory(root, uid)
  if (currentDirectory.dev !== directory.dev || currentDirectory.ino !== directory.ino) refused()
  if (action === "check") {
    for (const [index, entry] of observed.entries()) {
      if (entry !== undefined && !same(entry.stat, await lstat(paths[index]!))) refused()
    }
    process.stdout.write("managed-phone-restorable-v1\n")
    return
  }
  const removeAt = async (index: number): Promise<void> => {
    const entry = observed[index]
    if (entry === undefined) return
    if (!same(entry.stat, await lstat(paths[index]!))) refused()
    if (index === 2 && !removeKey) return
    await unlink(paths[index]!)
  }
  await removeAt(2)
  await removeAt(1)
  await removeAt(0)
  const incoming = `${paths[2]!}.incoming`
  try { await lstat(incoming); await unlink(incoming) }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error }
  const directoryHandle = await open(root, "r")
  try { await directoryHandle.sync() } finally { await directoryHandle.close() }
  process.stdout.write("managed-phone-inert-v1\n")
}

const PRE_CUTOVER_PHONE_FILES = [
  "machine-endpoint-v1.json",
  "machine-endpoint-v2.json.incoming",
  "relay.url",
  "gateway.json",
] as const

const markerVersion = (source: Uint8Array): number | undefined => {
  let parsed: unknown
  try { parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(source)) } catch { return undefined }
  if (!isRecord(parsed)) return undefined
  const version = parsed.version
  return version === 1 || version === 2 ? version : undefined
}

const current = (): void => { process.stdout.write("managed-phone-current-v1\n") }

const retirePreCutoverPhoneFiles = async (args: readonly string[]): Promise<void> => {
  if (args.length !== 2) refused()
  const [state, uidText] = args as [string, string]
  if (!privatePath(state) || !state.endsWith("/state") || !UID.test(uidText)) refused()
  await noInput()
  const uid = Number(uidText)
  const root = dirname(state)
  const directory = await privateDirectory(state, uid)
  const rootDirectory = await privateDirectory(root, uid)
  try {
    if (!(await lstat(`${state}/machine-endpoint-v2.json`)).isFile()) refused()
    return current()
  } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error }
  const marker = `${root}/managed-phone-activation-v1.intent`
  let markerStat: Stats | undefined
  try {
    const standing = await stableFile(marker, uid, 1_100_000)
    const version = markerVersion(standing.source)
    if (version === undefined) refused()
    if (version === 2) return current()
    markerStat = standing.stat
  } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error }
  const observed: Array<{ stat: Stats; path: string }> = []
  for (const name of PRE_CUTOVER_PHONE_FILES) {
    const path = `${state}/${name}`
    try {
      const standing = await stableFile(path, uid, 1_048_576)
      observed.push({ stat: standing.stat, path })
    } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error }
  }
  const currentDirectory = await privateDirectory(state, uid)
  if (currentDirectory.dev !== directory.dev || currentDirectory.ino !== directory.ino) refused()
  for (const entry of observed) {
    if (!same(entry.stat, await lstat(entry.path))) refused()
    await unlink(entry.path)
  }
  const directoryHandle = await open(state, "r")
  try { await directoryHandle.sync() } finally { await directoryHandle.close() }
  if (markerStat !== undefined) {
    const currentRoot = await privateDirectory(root, uid)
    if (currentRoot.dev !== rootDirectory.dev || currentRoot.ino !== rootDirectory.ino) refused()
    if (!same(markerStat, await lstat(marker))) refused()
    await unlink(marker)
    const rootHandle = await open(root, "r")
    try { await rootHandle.sync() } finally { await rootHandle.close() }
  }
  process.stdout.write("managed-phone-inert-v1\n")
}


const activationMarkerStands = async (args: readonly string[]): Promise<void> => {
  if (args.length !== 2) refused()
  const [state, uidText] = args as [string, string]
  if (!privatePath(state) || !state.endsWith("/state") || !UID.test(uidText)) refused()
  await noInput()
  const root = dirname(state)
  await privateDirectory(root, Number(uidText))
  await lstat(`${root}/managed-phone-activation-v1.intent`)
  process.stdout.write("managed-phone-marker-standing-v1\n")
}

const ENDPOINT_KEY_BYTES = 8 * 1024

const markerPresent = async (path: string): Promise<boolean> => {
  try { return (await lstat(path)).isFile() }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return false; throw error }
}

const endpointKey = async (args: readonly string[], subtle: SubtleCrypto): Promise<void> => {
  if (args.length !== 5) refused()
  const [state, uidText, machineId, installationId, action] = args as [string, string, string, string, string]
  if (!privatePath(state) || !state.endsWith("/state") || !UID.test(uidText) ||
      !isRemoteMachineId(machineId) || !isHomeId(installationId) || !["mint", "read"].includes(action)) refused()
  await noInput()
  const uid = Number(uidText)
  await privateDirectory(state, uid)
  const standing = await readMachineEndpointKey({ stateDirectory: state, expected: { machineId, installationId }, ownerUid: uid })
  if (standing !== undefined) {
    process.stdout.write(`endpoint-key-v1 ${await routeOfMachineEndpointKey(subtle, standing)}\n`)
    return
  }
  if (action === "read") refused()
  if (!(await markerPresent(`${dirname(state)}/managed-phone-activation-v1.intent`))) refused()
  const path = machineEndpointKeyPath(state)
  const incoming = `${path}.incoming`
  try { await stableFile(incoming, uid, ENDPOINT_KEY_BYTES); await unlink(incoming) }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error }
  const key: MachineEndpointKey = { version: 2, machineId, installationId, relayKey: await mintRelayKey(subtle) }
  const handle = await open(incoming, "wx", 0o600)
  try { await handle.chmod(0o600); await handle.writeFile(encodeMachineEndpointKey(key)); await handle.sync() } finally { await handle.close() }
  await rename(incoming, path)
  const directory = await open(state, "r")
  try { await directory.sync() } finally { await directory.close() }
  process.stdout.write(`endpoint-key-v1 ${await routeOfMachineEndpointKey(subtle, key)}\n`)
}

/** Same-authority adoption of a phone route that already exists. No grant
 * snapshot, home identity, credential or seal is created by this operation. */
const existingPhoneRoute = async (args: readonly string[], subtle: SubtleCrypto): Promise<void> => {
  if (args.length !== 3) refused()
  const [state, uidText, expectedFingerprint] = args as [string, string, string]
  if (!privatePath(state) || !state.endsWith("/state") || !UID.test(uidText) ||
      (expectedFingerprint !== "unrecorded" && !/^[a-z2-7]{32}$/.test(expectedFingerprint))) refused()
  const uid = Number(uidText)
  const root = dirname(state)
  const directory = await privateDirectory(state, uid)
  const rootDirectory = await privateDirectory(root, uid)
  const noMarker = async () => {
    try { await lstat(`${root}/managed-phone-activation-v1.intent`); refused() }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error }
  }
  await noMarker()
  let expected: unknown
  try { expected = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await readInput(8_192))) }
  catch { refused() }
  if (!exact(expected, ["relay", "route"]) || typeof expected.relay !== "string" ||
      typeof expected.route !== "string" || Buffer.byteLength(expected.relay) > 4_096 ||
      !isRouteId(expected.route)) refused()
  const values = expected as Record<"relay" | "route", string>
  const paths = ["gateway.json", "relay.url", "machine-endpoint-v2.json"].map(name => `${state}/${name}`)
  const gatewayFile = await stableFile(paths[0]!, uid, 1_048_576)
  const relayFile = await stableFile(paths[1]!, uid, 4_096)
  const keyFile = await stableFile(paths[2]!, uid, 4_096)
  const text = (bytes: Uint8Array) => new TextDecoder("utf-8", { fatal: true }).decode(bytes)
  if (text(relayFile.source) !== values.relay) refused()
  const key = machineEndpointKeyFromSource(keyFile.source)
  if (await routeOfMachineEndpointKey(subtle, key) !== values.route) refused()
  let gateway: unknown
  try { gateway = JSON.parse(text(gatewayFile.source)) } catch { refused() }
  if (!gateway || typeof gateway !== "object" || Array.isArray(gateway) ||
      Reflect.get(gateway, "enabled") !== true || !Number.isInteger(Reflect.get(gateway, "port")) ||
      Reflect.get(gateway, "port") < 1 || Reflect.get(gateway, "port") > 65_535 ||
      !Array.isArray(Reflect.get(gateway, "devices")) ||
      Object.keys(gateway).some(key => !["enabled", "port", "devices", "seal", "grantRevision"].includes(key))) refused()
  const document = gateway as Record<string, unknown>
  if (document.grantRevision !== undefined && (!Number.isSafeInteger(document.grantRevision) ||
      (document.grantRevision as number) < 0)) refused()
  for (const device of document.devices as unknown[]) {
    if (!device || typeof device !== "object" || Array.isArray(device)) refused()
    const credential = Reflect.get(device as object, "credential")
    if (!credential || typeof credential !== "object" || Array.isArray(credential) ||
        Reflect.get(credential, "kind") !== "publicKey") refused()
  }
  const seal = document.seal
  if (!exact(seal, ["privateJwk", "publicJwk"]) || typeof seal.publicJwk !== "object" || seal.publicJwk === null ||
      typeof seal.privateJwk !== "object" || seal.privateJwk === null || "d" in seal.publicJwk ||
      Reflect.get(seal.privateJwk, "x") !== Reflect.get(seal.publicJwk, "x") ||
      Reflect.get(seal.privateJwk, "y") !== Reflect.get(seal.publicJwk, "y")) refused()
  const storedSeal = seal as Record<string, unknown>
  let fingerprint: string
  try {
    await subtle.importKey("jwk", storedSeal.privateJwk as JsonWebKey, { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"])
    await subtle.importKey("jwk", storedSeal.publicJwk as JsonWebKey, { name: "ECDH", namedCurve: "P-256" }, false, [])
    fingerprint = await sealFingerprint(subtle, storedSeal.publicJwk as JsonWebKey)
  } catch { return refused() }
  if (expectedFingerprint !== "unrecorded" && fingerprint !== expectedFingerprint) refused()
  await noMarker()
  const directoryNow = await privateDirectory(state, uid)
  const rootNow = await privateDirectory(root, uid)
  if (directoryNow.dev !== directory.dev || directoryNow.ino !== directory.ino ||
      rootNow.dev !== rootDirectory.dev || rootNow.ino !== rootDirectory.ino) refused()
  for (const [index, observed] of [gatewayFile, relayFile, keyFile].entries()) {
    if (!same(observed.stat, await lstat(paths[index]!))) refused()
  }
  process.stdout.write(`existing-phone-route-proved-v1 ${fingerprint}\n`)
}

const recoveryRead = async (args: readonly string[]): Promise<void> => {
  if (args.length !== 3) refused()
  const [root, path, uidText] = args as [string, string, string]
  if (!privatePath(root) || !privatePath(path) || path !== `${root}/managed-phone-activation-v1.intent` || !UID.test(uidText)) refused()
  await noInput()
  const uid = Number(uidText)
  await privateDirectory(root, uid)
  const { source } = await stableFile(path, uid, 1_100_000)
  process.stdout.write("present-v1\n")
  process.stdout.write(source)
}

const probeArtifact = async (args: readonly string[]): Promise<void> => {
  if (args.length !== 4) refused()
  const [activeDirectory, uidText, digest, bytesText] = args as [string, string, string, string]
  if (!privatePath(activeDirectory) || !activeDirectory.endsWith("/active") || !UID.test(uidText) ||
      !DIGEST.test(digest) || !/^[1-9][0-9]*$/.test(bytesText)) refused()
  const bytes = Number(bytesText), uid = Number(uidText)
  if (!Number.isSafeInteger(bytes) || bytes > 8 * 1024 * 1024) refused()
  await noInput()
  await privateDirectory(activeDirectory, uid)
  const artifact = await stableFile(`${activeDirectory}/phone-probe.mjs`, uid, 8 * 1024 * 1024)
  if (artifact.source.byteLength !== bytes || createHash("sha256").update(artifact.source).digest("hex") !== digest) refused()
  process.stdout.write("tend-phone-probe-artifact-v1\n")
}

const bindingRequest = (source: string): Record<"version" | "machineId" | "installationId" | "machineRouteId", string | number> => {
  let parsed: unknown
  try { parsed = JSON.parse(source) } catch { refused() }
  if (!exact(parsed, ["version", "machineId", "installationId", "machineRouteId"]) || parsed.version !== 1 ||
      !isRemoteMachineId(parsed.machineId) || typeof parsed.installationId !== "string" ||
      !isHomeId(parsed.installationId) || !isRouteId(parsed.machineRouteId)) refused()
  return parsed as Record<"version" | "machineId" | "installationId" | "machineRouteId", string | number>
}

const privateSocket = async (path: string, kind: "transient" | "normal") => {
  const directory = dirname(path), name = basename(path), uid = process.getuid?.()
  if (uid === undefined) throw new Error("The managed phone maintenance operation was refused.")
  if (directory !== `/tmp/tend-daemon-${uid}` ||
      (kind === "transient" ? !/^phone-probe-[0-9a-f]{32}[.]sock$/.test(name) : name !== "tend.sock")) refused()
  await privateDirectory(directory, uid)
  const stat = await lstat(path)
  if (!stat.isSocket() || stat.isSymbolicLink() || stat.uid !== uid || (stat.mode & 0o777) !== 0o600) refused()
  return stat
}

const boundedResponse = async (response: Response, maximum: number): Promise<string> => {
  const reader = response.body?.getReader()
  if (reader === undefined) throw new Error("The managed phone maintenance operation was refused.")
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > maximum) refused()
      chunks.push(value)
    }
  } finally { await reader.cancel().catch(() => undefined); reader.releaseLock() }
  return new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks, size))
}

const bindingAt = async (args: readonly string[], kind: "transient" | "normal"): Promise<void> => {
  if (args.length !== 2) refused()
  const [socket, source] = args as [string, string]
  const request = bindingRequest(source)
  await noInput()
  const before = await privateSocket(socket, kind)
  const answer = await fetch("http://tend.local/v1/machines/seal-binding", {
    unix: socket, method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify(request), signal: AbortSignal.timeout(5_000),
  })
  if (answer.status !== (kind === "transient" ? 200 : 503)) refused()
  let responseText: string
  if (kind === "transient") {
    let parsed: unknown
    try { parsed = JSON.parse(await boundedResponse(answer, 2_048)) } catch { refused() }
    if (!exact(parsed, ["version", "machineId", "installationId", "machineRouteId", "fingerprint", "daemonInstanceId"]) ||
        parsed.version !== request.version || parsed.machineId !== request.machineId ||
        parsed.installationId !== request.installationId || parsed.machineRouteId !== request.machineRouteId ||
        typeof parsed.fingerprint !== "string" || !/^[a-z2-7]{32}$/.test(parsed.fingerprint) ||
        !isDaemonInstanceId(parsed.daemonInstanceId)) refused()
    responseText = `${JSON.stringify(parsed)}\n`
  } else {
    await boundedResponse(answer, 2_048)
    responseText = "inert-v1\n"
  }
  const after = await privateSocket(socket, kind)
  if (before.dev !== after.dev || before.ino !== after.ino) refused()
  process.stdout.write(responseText)
}

const inertBinding = async (args: readonly string[]): Promise<void> => {
  await bindingAt(args, "normal")
}

const recoveryDrain = async (args: readonly string[]): Promise<void> => {
  if (args.length !== 8) refused()
  const [prefix, runtime, artifact, stateDirectory, machineId, marker, runtimeDirectory, markerDigest] = args as
    [string, string, string, string, string, string, string, string]
  const root = dirname(stateDirectory)
  if (!/^tend-phone-probe-[0-9a-f]{16}-[0-9a-f]{16}-$/.test(prefix) || !DIGEST.test(markerDigest) ||
      ![runtime, artifact, stateDirectory, marker, runtimeDirectory].every(privatePath) ||
      !isRemoteMachineId(machineId) || marker !== `${root}/managed-phone-activation-v1.intent` ||
      runtime !== `${root}/active/runtime` || artifact !== `${root}/active/phone-probe.mjs` ||
      !runtimeDirectory.startsWith("/tmp/tend-daemon-") ||
      prefix !== `tend-phone-probe-${createHash("sha256").update(root).digest("hex").slice(0, 16)}-${markerDigest.slice(0, 16)}-`) refused()
  await noInput()
  const ownedName = new RegExp(`^${prefix}([0-9a-f]{32})[.]service$`)
  const run = async (...command: string[]): Promise<string> => {
    const child = Bun.spawn(["systemctl", "--user", ...command], { stdin: "ignore", stdout: "pipe", stderr: "pipe" })
    const [out, err, status] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
    if (status !== 0 || out.length > 65_536 || err.length > 65_536) refused()
    return out
  }
  const list = async (): Promise<string[]> => {
    const output = await run("list-units", "--all", "--type=service", "--plain", "--no-legend")
    const names: string[] = []
    for (const line of output.split("\n")) {
      if (!line.trim()) continue
      const name = line.trim().split(/\s+/)[0]!
      if (line.includes(prefix) && !ownedName.test(name)) refused()
      if (ownedName.test(name)) names.push(name)
    }
    if (names.length > 64 || new Set(names).size !== names.length) refused()
    return names
  }
  const show = async (unit: string, token: string): Promise<{ active: string; pid: string }> => {
    const output = await run("show", unit, "--property=ExecStart", "--property=Environment",
      "--property=ActiveState", "--property=MainPID", "--property=Restart", "--property=KillMode")
    const props = new Map<string, string>()
    for (const line of output.trimEnd().split("\n")) {
      const at = line.indexOf("=")
      if (at < 1 || props.has(line.slice(0, at))) refused()
      props.set(line.slice(0, at), line.slice(at + 1))
    }
    if (props.size !== 6 || props.get("Restart") !== "no" || props.get("KillMode") !== "control-group") refused()
    const shown = props.get("ExecStart") ?? ""
    const argv = shown.match(/(?:^|[ ;])argv\[\]=([^;]+?)(?: ;| \}|$)/)?.[1]?.trim()
    const expected = [runtime, artifact, "--state-directory", stateDirectory, "--machine-id", machineId,
      "--activation-intent-path", marker, "--control-socket-path", `${runtimeDirectory}/phone-probe-${token}.sock`, "--maximum-seconds"]
    const parts = argv?.split(" ") ?? []
    const seconds = Number(parts.at(-1))
    if (parts.length !== expected.length + 1 || expected.some((value, index) => parts[index] !== value) ||
        !Number.isInteger(seconds) || seconds < 10 || seconds > 60 || !shown.includes(`path=${runtime} ;`)) refused()
    const environment = (props.get("Environment") ?? "").split(" ")
    if (environment.filter(value => value.startsWith("TEND_MACHINE_PHONE_PROBE_INTENT_SHA256=")).length !== 1 ||
        !environment.includes(`TEND_MACHINE_PHONE_PROBE_INTENT_SHA256=${markerDigest}`) ||
        environment.filter(value => value.startsWith("TEND_MACHINE_PHONE_PROBE_ARTIFACT_SHA256=")).length !== 1 ||
        !environment.some(value => /^TEND_MACHINE_PHONE_PROBE_ARTIFACT_SHA256=[0-9a-f]{64}$/.test(value))) refused()
    const active = props.get("ActiveState"), pid = props.get("MainPID")
    if (!/^(active|activating|deactivating|inactive|failed)$/.test(active ?? "") || !/^(0|[1-9][0-9]*)$/.test(pid ?? "")) refused()
    return { active: active!, pid: pid! }
  }
  for (const unit of await list()) {
    const token = ownedName.exec(unit)?.[1]
    if (token === undefined) throw new Error("The managed phone maintenance operation was refused.")
    const before = await show(unit, token)
    if (before.active !== "inactive" && before.active !== "failed") await run("stop", unit)
    if ((await list()).includes(unit)) {
      const after = await show(unit, token)
      if (after.active !== "inactive" && after.active !== "failed" || after.pid !== "0") refused()
    }
  }
  for (const unit of await list()) {
    const token = ownedName.exec(unit)?.[1]
    if (token === undefined) throw new Error("The managed phone maintenance operation was refused.")
    const after = await show(unit, token)
    if (after.active !== "inactive" && after.active !== "failed" || after.pid !== "0") refused()
  }
  process.stdout.write("transient-inert-v1\n")
}

export const runManagedPhoneMaintenance = async (
  operation: string | undefined,
  args: readonly string[],
  io: { readonly subtle: SubtleCrypto },
): Promise<void> => {
  switch (operation) {
    case "activation-intent": return activationIntent(args)
    case "gateway-publish": return gatewayPublish(args, io.subtle)
    case "phone-files": return phoneFiles(args, io.subtle)
    case "retire-pre-cutover-phone-files": return retirePreCutoverPhoneFiles(args)
    case "activation-marker-stands": return activationMarkerStands(args)
    case "phone-files-prove": {
      if (args.length !== 3) refused()
      return phoneFiles([args[0]!, args[1]!, "prove", args[2]!], io.subtle)
    }
    case "endpoint-key": return endpointKey(args, io.subtle)
    case "existing-phone-route": return existingPhoneRoute(args, io.subtle)
    case "recovery-read": return recoveryRead(args)
    case "probe-artifact": return probeArtifact(args)
    case "transient-binding": return bindingAt(args, "transient")
    case "inert-binding": return inertBinding(args)
    case "recovery-drain": return recoveryDrain(args)
    default: throw new Error("unknown managed phone maintenance operation")
  }
}
