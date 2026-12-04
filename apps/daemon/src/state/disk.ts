import { BuildId, isRecord, type Json } from "../../../../packages/protocol/src/index"
import { FileError, stampOf, type Files } from "../../../../packages/world/src/index"
import { isPartKey, parsePartKey, type PartKey } from "./key"

export const KEPT = 3

export type Index = {
  readonly version: number
  readonly revision: number
  readonly build: BuildId | null
  readonly parts: ReadonlyMap<PartKey, string>
}

export type Slots = (Index | null)[]

export const documentName = (generation: number): string => (generation === 0 ? "state.json" : `state.json.${generation}`)

export const documentPath = (dir: string, generation: number): string => `${dir}/${documentName(generation)}`

export const lockPath = (dir: string): string => `${dir}/writer.lock`

export const partPath = (dir: string, hash: string): string => `${dir}/parts/${hash}.json`

const HASH = /^[0-9a-f]{64}$/

export const hashOf = (bytes: Uint8Array): string => new Bun.CryptoHasher("sha256").update(bytes).digest("hex")

export const encodeJson = (value: Json): Uint8Array => new TextEncoder().encode(JSON.stringify(value))

const decodeJson = (bytes: Uint8Array): Json | null => {
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as Json
  } catch {
    return null
  }
}

const isCount = (value: unknown, least: number): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= least

export const encodeIndex = (index: Index): Uint8Array =>
  encodeJson({ version: index.version, revision: index.revision, build: index.build, parts: Object.fromEntries([...index.parts].sort(([a], [b]) => (a < b ? -1 : 1))) })

const buildOf = (found: unknown): BuildId | null | "broken" => {
  if (found === undefined || found === null) return null
  if (typeof found !== "string") return "broken"
  const parsed = BuildId.parse(found)
  return parsed.kind === "id" ? parsed.id : "broken"
}

const decodeIndex = (bytes: Uint8Array): Index | null => {
  const found = decodeJson(bytes)
  if (!isRecord(found) || !isCount(found.version, 1) || !isCount(found.revision, 0) || !isRecord(found.parts)) return null
  const build = buildOf(found.build)
  if (build === "broken") return null
  const parts = new Map<PartKey, string>()
  for (const [text, hash] of Object.entries(found.parts)) {
    const key = parsePartKey(text)
    if (!isPartKey(key) || typeof hash !== "string" || !HASH.test(hash)) return null
    parts.set(key, hash)
  }
  return { version: found.version, revision: found.revision, build, parts }
}

const readOrNull = async (files: Files, path: string): Promise<Uint8Array | null> => {
  try {
    return await files.read(path)
  } catch (error) {
    if (error instanceof FileError && error.kind === "missing") return null
    throw error
  }
}

export type Read =
  | { readonly kind: "absent" }
  | { readonly kind: "broken"; readonly bytes: Uint8Array; readonly index: Index | null }
  | { readonly kind: "index"; readonly bytes: Uint8Array; readonly index: Index }

export const readIndex = async (files: Files, dir: string, generation: number): Promise<Read> => {
  const bytes = await readOrNull(files, documentPath(dir, generation))
  if (bytes === null) return { kind: "absent" }
  const index = decodeIndex(bytes)
  return index === null ? { kind: "broken", bytes, index: null } : { kind: "index", bytes, index }
}

export const readParts = async (files: Files, dir: string, index: Index): Promise<Map<PartKey, Json> | null> => {
  const values = new Map<PartKey, Json>()
  for (const [key, hash] of index.parts) {
    const bytes = await readOrNull(files, partPath(dir, hash))
    const value = bytes === null || hashOf(bytes) !== hash ? null : decodeJson(bytes)
    if (value === null) return null
    values.set(key, value)
  }
  return values
}

export const readSlots = async (files: Files, dir: string): Promise<Slots> => {
  const slots: Slots = []
  for (let generation = 0; generation <= KEPT; generation += 1) {
    const read = await readIndex(files, dir, generation)
    slots.push(read.kind === "index" ? read.index : null)
  }
  return slots
}

export const partsOnDisk = async (files: Files, dir: string, index: Index): Promise<boolean> => {
  for (const hash of new Set(index.parts.values())) {
    if ((await files.kind(partPath(dir, hash))).kind !== "file") return false
  }
  return true
}

const named = (slots: Slots): ReadonlySet<string> => new Set(slots.flatMap((slot) => (slot === null ? [] : [...slot.parts.values()])))

const PART_FILE = /^[0-9a-f]{64}\.json$/

// A commit cut short leaves its new parts, or the parts of the generation it dropped, named by no
// document. Only the writer holding the lock calls this, before its first commit, so no part it
// removes is being written or about to be named.
export const sweepParts = async (files: Files, dir: string, slots: Slots): Promise<void> => {
  if ((await files.kind(`${dir}/parts`)).kind !== "folder") return
  const kept = named(slots)
  for (const path of await files.list(`${dir}/parts`)) {
    const name = path.slice(`${dir}/parts/`.length)
    if (PART_FILE.test(name) && !kept.has(name.slice(0, -".json".length))) await files.remove(path)
  }
}

export type Unreadable = { readonly generation: number; readonly bytes: Uint8Array; readonly index: Index | null }

const durableParts = async (files: Files, to: string, parts: ReadonlyMap<string, Uint8Array>): Promise<void> => {
  for (const [hash, bytes] of parts) await files.writeDurable(partPath(to, hash), bytes)
  if (parts.size > 0) await files.flushFolder(`${to}/parts`)
}

const durableIndex = async (files: Files, to: string, generation: number, bytes: Uint8Array): Promise<void> => {
  await files.writeDurable(documentPath(to, generation), bytes)
  await files.flushFolder(to)
}

export const copyDocument = async (files: Files, dir: string, to: string, generation: number, bytes: Uint8Array, index: Index | null): Promise<void> => {
  const parts = new Map<string, Uint8Array>()
  for (const hash of new Set(index?.parts.values() ?? [])) {
    const part = await readOrNull(files, partPath(dir, hash))
    if (part !== null) parts.set(hash, part)
  }
  await durableParts(files, to, parts)
  await durableIndex(files, to, generation, bytes)
}

export const setAside = async (files: Files, dir: string, aside: string, unreadable: Unreadable): Promise<void> => {
  await copyDocument(files, dir, aside, unreadable.generation, unreadable.bytes, unreadable.index)
  await files.remove(documentPath(dir, unreadable.generation))
}

export const ASIDE = "aside-"

export const asideFolder = async (files: Files, dir: string, now: number): Promise<string> => {
  const stamp = stampOf(now).replaceAll(":", "-")
  let path = `${dir}/${ASIDE}${stamp}`
  let tries = 1
  while ((await files.kind(path)).kind !== "missing") {
    tries += 1
    path = `${dir}/${ASIDE}${stamp}-${tries}`
  }
  return path
}

export const land = async (files: Files, dir: string, slots: Slots, index: Index, fresh: ReadonlyMap<string, Uint8Array>): Promise<void> => {
  const before = named(slots)
  await durableParts(files, dir, new Map([...fresh].filter(([hash]) => !before.has(hash))))
  const dropped: Index[] = []
  const free = slots.slice(0, KEPT).indexOf(null)
  const gap = free === -1 ? KEPT : free
  for (let generation = gap; generation >= 1; generation -= 1) {
    const moving = slots[generation - 1] ?? null
    const replaced = slots[generation] ?? null
    if (moving !== null) {
      await files.rename(documentPath(dir, generation - 1), documentPath(dir, generation))
      if (replaced !== null) dropped.push(replaced)
      slots[generation] = moving
      slots[generation - 1] = null
    }
  }
  await durableIndex(files, dir, 0, encodeIndex(index))
  slots[0] = index
  const after = named(slots)
  const gone = new Set(dropped.flatMap((slot) => [...slot.parts.values()]).filter((hash) => !after.has(hash)))
  for (const hash of gone) await files.remove(partPath(dir, hash))
}
