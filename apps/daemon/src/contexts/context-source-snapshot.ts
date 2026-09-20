/** Capture an author's intended generation, never infer one from live scans.
 * This is a bytes-only boundary: compilation, dependency closure, publication,
 * authorization and activation are deliberately owned by later integration.
 */
import { digestEncodedContextTransferFiles } from "./context-transfer"
import { STATION_ENTRY_FILENAMES, stationEntryNameIn } from "./context-discovery"
import type { ContextSourceDirectory, ContextSourceFilesystem } from "./context-source-filesystem"

export type ContextSourceManifest = {
  readonly version: 1
  readonly files: readonly { readonly path: string; readonly byteLength: number; readonly sha256: string }[]
}
export type CapturedContextSource = {
  readonly manifest: ContextSourceManifest
  readonly sourceDigest: string
  readonly files: readonly { readonly path: string; readonly contents: string }[]
}

const maximumFiles = 4_096
const maximumBytes = 64 * 1024 * 1024
const invalid = (): never => { throw new Error("The context source manifest is invalid or exceeds its 4,096-file / 64 MiB limit.") }
export const decodeContextSourceManifest = (input: unknown): ContextSourceManifest => {
  if (!input || typeof input !== "object" || !("version" in input) || input.version !== 1 || !("files" in input) || !Array.isArray(input.files) || input.files.length > maximumFiles) return invalid()
  const files: ContextSourceManifest["files"][number][] = []
  const paths = new Set<string>()
  const spellings = new Map<string, string>()
  let total = 0
  let pathBytes = 0
  for (const file of input.files) {
    if (!file || typeof file !== "object" || typeof file.path !== "string" || !Number.isSafeInteger(file.byteLength) || file.byteLength < 0 || typeof file.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(file.sha256)) invalid()
    if (file.path.length > 4096) invalid()
    const parts = file.path.split("/")
    pathBytes += Buffer.byteLength(file.path)
    if (parts.length > 32 || pathBytes > 256 * 1024) {
      throw new Error("Context source path metadata exceeds its 32-component / 256 KiB limit.")
    }
    // The initial publication format deliberately uses portable ASCII names.
    // Hidden/backup/deployment files are not authored discovery inputs.
    if (parts.some((part: string) => part.length > 255 || !/^[A-Za-z0-9_-][A-Za-z0-9_.-]*$/.test(part) || part.toLowerCase().endsWith(".bak") || part.toLowerCase() === "node_modules")) invalid()
    const key = file.path.toLowerCase()
    if (paths.has(key)) throw new Error("Context source paths collide.")
    for (let index = 1; index <= parts.length; index++) {
      const prefix = parts.slice(0, index).join("/")
      const previous = spellings.get(prefix.toLowerCase())
      if (previous !== undefined && previous !== prefix) throw new Error("Context source paths collide.")
      spellings.set(prefix.toLowerCase(), prefix)
    }
    paths.add(key)
    total += file.byteLength
    if (total > maximumBytes) invalid()
    files.push(Object.freeze({ path: file.path, byteLength: file.byteLength, sha256: file.sha256 }))
  }
  for (const path of paths) {
    const parts = path.split("/")
    for (let index = 1; index < parts.length; index++) {
      if (paths.has(parts.slice(0, index).join("/"))) throw new Error("Context source paths collide.")
    }
  }
  if (stationEntryNameIn((name) => files.some(file => file.path === name), "The source manifest") === undefined) {
    throw new Error(`The source manifest must contain ${STATION_ENTRY_FILENAMES[0]} or ${STATION_ENTRY_FILENAMES[1]}.`)
  }
  files.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0)
  return Object.freeze({ version: 1 as const, files: Object.freeze(files) })
}

/** Call with intended bytes before writing source files, not with a scan of an
 * independently changing directory. Internal proof helper, not a new SDK verb. */
export const createContextSourceManifest = (
  files: readonly { readonly path: string; readonly bytes: Uint8Array }[],
): ContextSourceManifest => {
  if (files.length > maximumFiles) invalid()
  let total = 0
  const entries = files.map(file => {
    total += file.bytes.byteLength
    if (total > maximumBytes) invalid()
    return { path: file.path, byteLength: file.bytes.byteLength, sha256: new Bun.CryptoHasher("sha256").update(file.bytes).digest("hex") }
  })
  return decodeContextSourceManifest({ version: 1, files: entries })
}

export const captureContextSource = (
  filesystem: ContextSourceFilesystem,
  directory: ContextSourceDirectory,
  expected: unknown,
): CapturedContextSource => {
  const manifest = decodeContextSourceManifest(expected)
  const files = manifest.files.map(file => {
    const bytes = filesystem.readFile(directory, file.path, file.byteLength)
    if (new Bun.CryptoHasher("sha256").update(bytes).digest("hex") !== file.sha256) {
      throw new Error(`Source ${JSON.stringify(file.path)} does not match its expected hash.`)
    }
    return Object.freeze({ path: file.path, contents: Buffer.from(bytes).toString("base64") })
  })
  return Object.freeze({ manifest, files: Object.freeze(files), sourceDigest: digestEncodedContextTransferFiles(files) })
}

/** Re-establish byte identity after serialization, before a worker compiles it. */
export const decodeCapturedContextSource = (input: unknown): CapturedContextSource => {
  const refuse = (): never => { throw new Error("The captured source bytes or digest are invalid.") }
  if (!input || typeof input !== "object" || !("manifest" in input) || !("files" in input) || !Array.isArray(input.files) || !("sourceDigest" in input) || typeof input.sourceDigest !== "string" || !/^[0-9a-f]{64}$/.test(input.sourceDigest)) return refuse()
  const manifest = decodeContextSourceManifest(input.manifest)
  if (input.files.length !== manifest.files.length) return refuse()
  const entries = new Map<string, string>()
  for (const file of input.files) {
    if (!file || typeof file !== "object" || typeof file.path !== "string" || typeof file.contents !== "string" || entries.has(file.path)) return refuse()
    entries.set(file.path, file.contents)
  }
  const files = manifest.files.map(file => {
    const contents = entries.get(file.path)
    if (contents === undefined || contents.length !== Math.ceil(file.byteLength / 3) * 4) return refuse()
    const bytes = Buffer.from(contents, "base64")
    if (bytes.byteLength !== file.byteLength || bytes.toString("base64") !== contents || new Bun.CryptoHasher("sha256").update(bytes).digest("hex") !== file.sha256) return refuse()
    return Object.freeze({ path: file.path, contents })
  })
  if (digestEncodedContextTransferFiles(files) !== input.sourceDigest) return refuse()
  return Object.freeze({ manifest, files: Object.freeze(files), sourceDigest: input.sourceDigest })
}
