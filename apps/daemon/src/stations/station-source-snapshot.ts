import { digestEncodedStationTransferFiles } from "./station-transfer"
import { STATION_ENTRY_FILENAMES, stationEntryNameIn } from "./station-discovery"
import type { CarriedLoadManifest } from "../../../../packages/tend/src/index"
import type { CarriedSourceFile, CarriedTreeFilter, StationSourceDirectory, StationSourceFilesystem } from "./station-source-filesystem"

export type StationSourceManifest = {
  readonly version: 1
  readonly files: readonly { readonly path: string; readonly byteLength: number; readonly sha256: string }[]
}
export type CapturedStationSource = {
  readonly manifest: StationSourceManifest
  readonly sourceDigest: string
  readonly files: readonly { readonly path: string; readonly contents: string }[]
}

const maximumFiles = 4_096
const maximumBytes = 64 * 1024 * 1024
const invalid = (): never => { throw new Error("The station source manifest is invalid or exceeds its 4,096-file / 64 MiB limit.") }
export const decodeStationSourceManifest = (input: unknown): StationSourceManifest => {
  if (!input || typeof input !== "object" || !("version" in input) || input.version !== 1 || !("files" in input) || !Array.isArray(input.files) || input.files.length > maximumFiles) return invalid()
  const files: StationSourceManifest["files"][number][] = []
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
      throw new Error("Station source path metadata exceeds its 32-component / 256 KiB limit.")
    }
    if (parts.some((part: string) => part.length > 255 || !/^[A-Za-z0-9_-][A-Za-z0-9_.-]*$/.test(part) || part.toLowerCase().endsWith(".bak") || part.toLowerCase() === "node_modules")) invalid()
    const key = file.path.toLowerCase()
    if (paths.has(key)) throw new Error("Station source paths collide.")
    for (let index = 1; index <= parts.length; index++) {
      const prefix = parts.slice(0, index).join("/")
      const previous = spellings.get(prefix.toLowerCase())
      if (previous !== undefined && previous !== prefix) throw new Error("Station source paths collide.")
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
      if (paths.has(parts.slice(0, index).join("/"))) throw new Error("Station source paths collide.")
    }
  }
  if (stationEntryNameIn((name) => files.some(file => file.path === name), "The source manifest") === undefined) {
    throw new Error(`The source manifest must contain ${STATION_ENTRY_FILENAMES[0]} or ${STATION_ENTRY_FILENAMES[1]}.`)
  }
  files.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0)
  return Object.freeze({ version: 1 as const, files: Object.freeze(files) })
}

export const createStationSourceManifest = (
  files: readonly { readonly path: string; readonly bytes: Uint8Array }[],
): StationSourceManifest => {
  if (files.length > maximumFiles) invalid()
  let total = 0
  const entries = files.map(file => {
    total += file.bytes.byteLength
    if (total > maximumBytes) invalid()
    return { path: file.path, byteLength: file.bytes.byteLength, sha256: new Bun.CryptoHasher("sha256").update(file.bytes).digest("hex") }
  })
  return decodeStationSourceManifest({ version: 1, files: entries })
}

export const captureStationSource = (
  filesystem: StationSourceFilesystem,
  directory: StationSourceDirectory,
  expected: unknown,
): CapturedStationSource => {
  const manifest = decodeStationSourceManifest(expected)
  const files = manifest.files.map(file => {
    const bytes = filesystem.readFile(directory, file.path, file.byteLength)
    if (new Bun.CryptoHasher("sha256").update(bytes).digest("hex") !== file.sha256) {
      throw new Error(`Source ${JSON.stringify(file.path)} does not match its expected hash.`)
    }
    return Object.freeze({ path: file.path, contents: Buffer.from(bytes).toString("base64") })
  })
  return Object.freeze({ manifest, files: Object.freeze(files), sourceDigest: digestEncodedStationTransferFiles(files) })
}

export const decodeCapturedStationSource = (input: unknown): CapturedStationSource => {
  const refuse = (): never => { throw new Error("The captured source bytes or digest are invalid.") }
  if (!input || typeof input !== "object" || !("manifest" in input) || !("files" in input) || !Array.isArray(input.files) || !("sourceDigest" in input) || typeof input.sourceDigest !== "string" || !/^[0-9a-f]{64}$/.test(input.sourceDigest)) return refuse()
  const manifest = decodeStationSourceManifest(input.manifest)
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
  if (digestEncodedStationTransferFiles(files) !== input.sourceDigest) return refuse()
  return Object.freeze({ manifest, files: Object.freeze(files), sourceDigest: input.sourceDigest })
}

export type CarriedSourceManifest = CarriedLoadManifest
export type CapturedCarriedSource = {
  readonly manifest: CarriedSourceManifest
  readonly sourceDigest: string
  readonly files: readonly { readonly path: string; readonly contents: string }[]
  readonly skipped: readonly string[]
}

const sha256Of = (bytes: Uint8Array): string => new Bun.CryptoHasher("sha256").update(bytes).digest("hex")
const byPath = <Entry extends { readonly path: string }>(left: Entry, right: Entry): number => left.path < right.path ? -1 : left.path > right.path ? 1 : 0

export const carriedSubtreeDigest = (files: readonly { readonly path: string; readonly sha256: string; readonly executable: boolean }[]): string =>
  sha256Of(Buffer.from(JSON.stringify({ files: [...files].sort(byPath).map(file => [file.path, file.sha256, file.executable]) })))

const invalidCarried = (why: string): never => { throw new Error(`The carried source manifest is invalid: ${why}.`) }
const carriedPathParts = (path: string): readonly string[] => {
  const parts = path.split("/")
  if (path.length > 4096 || parts.length > 32 || parts.some(part => part.length === 0 || part === "." || part === ".." || Buffer.byteLength(part) > 255 || /[\u0000-\u001f\u007f\\]/.test(part))) {
    invalidCarried(`${JSON.stringify(path)} is not a path inside the subtree`)
  }
  return parts
}

export const decodeCarriedSourceManifest = (input: unknown): CarriedSourceManifest => {
  if (!input || typeof input !== "object" || !("version" in input) || input.version !== 1 || !("files" in input) || !Array.isArray(input.files)) return invalidCarried("it is not { version: 1, files }")
  if (input.files.length > maximumFiles) return invalidCarried("it lists more than 4,096 files")
  const files: CarriedSourceManifest["files"][number][] = []
  const paths = new Set<string>()
  const directories = new Set<string>()
  let total = 0
  for (const file of input.files) {
    if (!file || typeof file !== "object" || typeof file.path !== "string" || !Number.isSafeInteger(file.byteLength) || file.byteLength < 0 ||
        typeof file.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(file.sha256) || typeof file.executable !== "boolean") return invalidCarried("a file is not { path, byteLength, sha256, executable }")
    const parts = carriedPathParts(file.path)
    if (paths.has(file.path)) invalidCarried(`${JSON.stringify(file.path)} is listed twice`)
    paths.add(file.path)
    for (let index = 1; index < parts.length; index++) directories.add(parts.slice(0, index).join("/"))
    total += file.byteLength
    if (total > maximumBytes) invalidCarried("it holds more than 64 MiB")
    files.push(Object.freeze({ path: file.path, byteLength: file.byteLength, sha256: file.sha256, executable: file.executable }))
  }
  if ([...paths].some(path => directories.has(path))) invalidCarried("a file is also a directory")
  return Object.freeze({ version: 1 as const, files: Object.freeze(files.sort(byPath)) })
}

const carriedSourceOf = (files: readonly CarriedSourceFile[], skipped: readonly string[]): CapturedCarriedSource => {
  const manifest = decodeCarriedSourceManifest({ version: 1, files: files.map(file => ({ path: file.path, byteLength: file.bytes.byteLength, sha256: sha256Of(file.bytes), executable: file.executable })) })
  const encoded = new Map(files.map(file => [file.path, Buffer.from(file.bytes).toString("base64")]))
  return Object.freeze({
    manifest,
    sourceDigest: carriedSubtreeDigest(manifest.files),
    files: Object.freeze(manifest.files.map(file => Object.freeze({ path: file.path, contents: encoded.get(file.path)! }))),
    skipped: Object.freeze([...skipped].sort()),
  })
}

export const collectCarriedSource = (filesystem: StationSourceFilesystem, directory: StationSourceDirectory, filter: CarriedTreeFilter): CapturedCarriedSource => {
  const tree = filesystem.inspectCarriedTree(directory, filter)
  return carriedSourceOf(tree.files, tree.skipped)
}

export const captureCarriedSource = (filesystem: StationSourceFilesystem, directory: StationSourceDirectory, expected: unknown): CapturedCarriedSource => {
  const manifest = decodeCarriedSourceManifest(expected)
  const listed = new Set(manifest.files.map(file => file.path))
  const directories = new Set(manifest.files.flatMap(file => file.path.split("/").slice(0, -1).map((_, index, parts) => parts.slice(0, index + 1).join("/"))))
  const tree = filesystem.inspectCarriedTree(directory, { visits: path => directories.has(path), lists: path => listed.has(path), names: () => true })
  const standing = new Map(tree.files.map(file => [file.path, file]))
  const files = manifest.files.map(file => {
    const read = standing.get(file.path)
    if (read === undefined) throw new Error(`Source ${JSON.stringify(file.path)} is not a regular file in the carried tree.`)
    if (read.bytes.byteLength !== file.byteLength || sha256Of(read.bytes) !== file.sha256) throw new Error(`Source ${JSON.stringify(file.path)} does not match its expected hash.`)
    if (read.executable !== file.executable) throw new Error(`Source ${JSON.stringify(file.path)} does not match its expected executable bit.`)
    return read
  })
  return carriedSourceOf(files, tree.skipped)
}

export const decodeCapturedCarriedSource = (input: unknown): CapturedCarriedSource => {
  const refuse = (): never => { throw new Error("The captured carried bytes or digest are invalid.") }
  if (!input || typeof input !== "object" || !("manifest" in input) || !("files" in input) || !Array.isArray(input.files) || !("skipped" in input) || !Array.isArray(input.skipped) ||
      !("sourceDigest" in input) || typeof input.sourceDigest !== "string") return refuse()
  const manifest = decodeCarriedSourceManifest(input.manifest)
  if (input.files.length !== manifest.files.length || input.skipped.length > maximumFiles || !input.skipped.every(path => typeof path === "string" && path.length > 0 && path.length <= 4096)) return refuse()
  const entries = new Map<string, string>()
  for (const file of input.files) {
    if (!file || typeof file !== "object" || typeof file.path !== "string" || typeof file.contents !== "string" || entries.has(file.path)) return refuse()
    entries.set(file.path, file.contents)
  }
  const files = manifest.files.map(file => {
    const contents = entries.get(file.path)
    if (contents === undefined || contents.length !== Math.ceil(file.byteLength / 3) * 4) return refuse()
    const bytes = Buffer.from(contents, "base64")
    if (bytes.byteLength !== file.byteLength || bytes.toString("base64") !== contents || sha256Of(bytes) !== file.sha256) return refuse()
    return Object.freeze({ path: file.path, contents })
  })
  if (carriedSubtreeDigest(manifest.files) !== input.sourceDigest) return refuse()
  return Object.freeze({ manifest, files: Object.freeze(files), sourceDigest: input.sourceDigest, skipped: Object.freeze([...(input.skipped as string[])].sort()) })
}
