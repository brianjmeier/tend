import type { Json } from "../../../../packages/protocol/src/index"
import type { Files, Lock, World } from "../../../../packages/world/src/index"
import {
  KEPT,
  asideFolder,
  encodeJson,
  hashOf,
  land,
  lockPath,
  partsOnDisk,
  readIndex,
  readParts,
  readSlots,
  setAside,
  type Index,
  type Read,
  type Slots,
  type Unreadable,
} from "./disk"
import type { PartKey } from "./key"

export { parsePartKey, type PartKey } from "./key"

export type Doc = {
  readonly revision: number
  part(key: PartKey): Json | null
  keys(): readonly PartKey[]
}

export type Change = ReadonlyMap<PartKey, Json | null>

export type Writer = {
  doc(): Doc
  commit(change: (doc: Doc) => Change): Promise<Doc>
  watch(heard: (doc: Doc) => void, signal: AbortSignal): void
  close(): Promise<void>
}

export type Rung = {
  readonly from: number
  migrate(parts: ReadonlyMap<PartKey, Json>): ReadonlyMap<PartKey, Json>
}

export type Opened =
  | { readonly kind: "opened"; readonly writer: Writer; readonly setAside: string | null }
  | { readonly kind: "held"; readonly holder: string }
  | { readonly kind: "newer"; readonly version: number }

export type Generation = {
  readonly number: number
  readonly revision: number
  readonly version: number
}

export type Restored = { readonly kind: "restored" } | { readonly kind: "held"; readonly holder: string } | { readonly kind: "missing" }

type Place = Pick<World, "files" | "clock">

type Held = {
  readonly doc: Doc
  readonly version: number
  readonly values: ReadonlyMap<PartKey, Json>
  readonly hashes: ReadonlyMap<PartKey, string>
}

const UNNAMED = "a writer that has not named itself yet"

const versionOf = (ladder: readonly Rung[]): number => {
  ladder.forEach((rung, at) => {
    if (rung.from !== at + 1) throw new Error(`rung ${at} of the state ladder starts at ${rung.from}, not ${at + 1}`)
  })
  return ladder.length + 1
}

const docOf = (revision: number, values: ReadonlyMap<PartKey, Json>): Doc => {
  const keys = [...values.keys()].sort()
  return { revision, part: (key) => values.get(key) ?? null, keys: () => keys }
}

const take = async (files: Files, dir: string, holder: string): Promise<{ readonly kind: "locked"; readonly lock: Lock } | { readonly kind: "held"; readonly holder: string }> => {
  const locking = await files.lock(lockPath(dir), holder)
  if (locking.kind === "locked") return locking
  return { kind: "held", holder: locking.by === "" ? UNNAMED : locking.by }
}

const settled = (): void => undefined

type Kept = { readonly writer: Writer; climb(values: ReadonlyMap<PartKey, Json>, version: number): Promise<Doc> }

const writerOn = (files: Files, dir: string, lock: Lock, slots: Slots, first: Held): Kept => {
  let held = first
  let tail: Promise<void> = Promise.resolve()
  let letGo = false
  const watchers = new Set<(doc: Doc) => void>()

  const write = async (values: ReadonlyMap<PartKey, Json>, hashes: ReadonlyMap<PartKey, string>, fresh: ReadonlyMap<string, Uint8Array>, version: number): Promise<Doc> => {
    const revision = held.doc.revision + 1
    await land(files, dir, slots, { version, revision, parts: hashes }, fresh)
    held = { doc: docOf(revision, values), version, values, hashes }
    for (const heard of [...watchers]) heard(held.doc)
    return held.doc
  }

  const apply = async (change: (doc: Doc) => Change): Promise<Doc> => {
    if (letGo) throw new Error(`the writer of ${dir} let go of it`)
    const values = new Map(held.values)
    const hashes = new Map(held.hashes)
    const fresh = new Map<string, Uint8Array>()
    for (const [key, value] of change(held.doc)) {
      if (value === null) {
        values.delete(key)
        hashes.delete(key)
      } else {
        const bytes = encodeJson(value)
        const hash = hashOf(bytes)
        if (hashes.get(key) !== hash) fresh.set(hash, bytes)
        values.set(key, value)
        hashes.set(key, hash)
      }
    }
    const same = hashes.size === held.hashes.size && [...hashes].every(([key, hash]) => held.hashes.get(key) === hash)
    if (same) return held.doc
    return write(values, hashes, fresh, held.version)
  }

  const queued = <T>(work: () => Promise<T>): Promise<T> => {
    const done = tail.then(work)
    tail = done.then(settled, settled)
    return done
  }

  const writer: Writer = {
    doc: () => held.doc,
    commit: (change) => queued(() => apply(change)),
    watch: (heard, signal) => {
      if (signal.aborted) return
      watchers.add(heard)
      signal.addEventListener("abort", () => { watchers.delete(heard) }, { once: true })
    },
    close: async () => {
      const last = tail
      letGo = true
      await last
      await lock.release()
    },
  }
  return {
    writer,
    climb: (values, version) => {
      const hashes = new Map<PartKey, string>()
      const fresh = new Map<string, Uint8Array>()
      for (const [key, value] of values) {
        const bytes = encodeJson(value)
        const hash = hashOf(bytes)
        hashes.set(key, hash)
        fresh.set(hash, bytes)
      }
      return queued(() => write(values, hashes, fresh, version))
    },
  }
}

type Booted = { readonly generation: number; readonly index: Index; readonly values: ReadonlyMap<PartKey, Json> }

type Found =
  | { readonly kind: "found"; readonly booted: Booted | null; readonly unreadable: readonly Unreadable[]; readonly slots: Slots }
  | { readonly kind: "newer"; readonly version: number }

const find = async (files: Files, dir: string, ours: number): Promise<Found> => {
  const reads: Read[] = []
  for (let generation = 0; generation <= KEPT; generation += 1) reads.push(await readIndex(files, dir, generation))
  const unreadable: Unreadable[] = []
  const slots: Slots = reads.map((read) => (read.kind === "index" ? read.index : null))
  let booted: Booted | null = null
  for (const [generation, read] of reads.entries()) {
    if (read.kind === "broken") unreadable.push({ generation, bytes: read.bytes, index: null })
    if (read.kind === "index" && booted === null) {
      if (read.index.version > ours) return { kind: "newer", version: read.index.version }
      const values = await readParts(files, dir, read.index)
      if (values === null) {
        unreadable.push({ generation, bytes: read.bytes, index: read.index })
        slots[generation] = null
      } else {
        booted = { generation, index: read.index, values }
      }
    }
  }
  return { kind: "found", booted, unreadable, slots }
}

const opening = async (world: Place, dir: string, lock: Lock, ladder: readonly Rung[]): Promise<Opened> => {
  const ours = versionOf(ladder)
  const found = await find(world.files, dir, ours)
  if (found.kind === "newer") return found
  let aside: string | null = null
  if (found.unreadable.length > 0) {
    const folder = await asideFolder(world.files, dir, world.clock.now())
    for (const unreadable of found.unreadable) await setAside(world.files, dir, folder, unreadable)
    aside = folder
  }
  const booted = found.booted
  const values = booted?.values ?? new Map<PartKey, Json>()
  const version = booted?.index.version ?? ours
  const kept = writerOn(world.files, dir, lock, found.slots, {
    doc: docOf(booted?.index.revision ?? 0, values),
    version,
    values,
    hashes: booted?.index.parts ?? new Map(),
  })
  if (version < ours) {
    const climbed = ladder.slice(version - 1).reduce((parts, rung) => rung.migrate(parts), values)
    await kept.climb(new Map(climbed), ours)
  }
  return { kind: "opened", writer: kept.writer, setAside: aside }
}

export const openWriter = async (world: Place, dir: string, holder: string, ladder: readonly Rung[]): Promise<Opened> => {
  const taken = await take(world.files, dir, holder)
  if (taken.kind === "held") return taken
  try {
    const opened = await opening(world, dir, taken.lock, ladder)
    if (opened.kind !== "opened") await taken.lock.release()
    return opened
  } catch (error) {
    await taken.lock.release()
    throw error
  }
}

export const generations = async (files: Files, dir: string): Promise<readonly Generation[]> => {
  const found: Generation[] = []
  for (let number = 1; number <= KEPT; number += 1) {
    const read = await readIndex(files, dir, number)
    if (read.kind === "index") found.push({ number, revision: read.index.revision, version: read.index.version })
  }
  return found
}

const restoring = async (files: Files, dir: string, generation: Generation): Promise<Restored> => {
  const slots = await readSlots(files, dir)
  const kept = slots[generation.number] ?? null
  if (generation.number < 1 || kept === null || kept.revision !== generation.revision || !(await partsOnDisk(files, dir, kept))) return { kind: "missing" }
  const revision = Math.max(...slots.map((slot) => slot?.revision ?? 0)) + 1
  await land(files, dir, slots, { version: kept.version, revision, parts: kept.parts }, new Map())
  return { kind: "restored" }
}

export const restore = async (world: Place, dir: string, holder: string, generation: Generation): Promise<Restored> => {
  const taken = await take(world.files, dir, holder)
  if (taken.kind === "held") return taken
  try {
    return await restoring(world.files, dir, generation)
  } finally {
    await taken.lock.release()
  }
}
