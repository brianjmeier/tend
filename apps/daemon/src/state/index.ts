import { BuildId, newerBuild, type Json, type TendyId } from "../../../../packages/protocol/src/index"
import type { Files, Lock, World } from "../../../../packages/world/src/index"
import {
  KEPT,
  asideFolder,
  copyDocument,
  documentName,
  encodeJson,
  hashOf,
  land,
  lockPath,
  partsOnDisk,
  readIndex,
  readParts,
  readSlots,
  setAside,
  sweepParts,
  type Index,
  type Read,
  type Slots,
  type Unreadable,
} from "./disk"
import type { PartKey } from "./key"

export { PART_KEY_LONGEST, parsePartKey, type PartKey } from "./key"

export type Doc = {
  readonly revision: number
  part(key: PartKey): Json | null
  keys(): readonly PartKey[]
}

export type Change = ReadonlyMap<PartKey, Json | null>

export type Claim = (tendy: TendyId) => readonly [PartKey, Json]

export type Writer = {
  doc(): Doc
  commit(change: (doc: Doc) => Change): Promise<Doc>
  watch(heard: (doc: Doc) => void, signal: AbortSignal): void
  close(): Promise<void>
}

export type Kept = { readonly build: BuildId; readonly slot: string }

export type Started =
  | { readonly kind: "generation"; readonly document: string }
  | { readonly kind: "before"; readonly build: BuildId; readonly slot: string }
  | { readonly kind: "empty" }

export type Lost = { readonly kind: "unreadable"; readonly folder: string; readonly documents: readonly string[] } | { readonly kind: "missing"; readonly folder: string }

export type FellBack = { readonly lost: Lost; readonly started: Started }

export type Opened =
  | { readonly kind: "opened"; readonly writer: Writer; readonly fellBack: FellBack | null; readonly kept: Kept | null }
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
  readonly values: ReadonlyMap<PartKey, Json>
  readonly hashes: ReadonlyMap<PartKey, string>
}

const UNNAMED = "a writer that has not named itself yet"

type Writing = { readonly kind: "unnamed" } | { readonly kind: "build"; readonly build: BuildId }

export const BEFORE_SLOT = "before-"

export const beforeSlotOf = (dir: string, build: BuildId): string => `${dir}/${BEFORE_SLOT}${build}`

const writtenAs = (writing: Writing): BuildId | null => (writing.kind === "build" ? writing.build : null)

const VERSION = 1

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

const writerOn = (files: Files, dir: string, lock: Lock, slots: Slots, first: Held, build: BuildId | null): Writer => {
  let held = first
  let tail: Promise<void> = Promise.resolve()
  let letGo = false
  const watchers = new Set<(doc: Doc) => void>()

  const write = async (values: ReadonlyMap<PartKey, Json>, hashes: ReadonlyMap<PartKey, string>, fresh: ReadonlyMap<string, Uint8Array>): Promise<Doc> => {
    const revision = held.doc.revision + 1
    await land(files, dir, slots, { version: VERSION, revision, build, parts: hashes }, fresh)
    held = { doc: docOf(revision, values), values, hashes }
    for (const heard of [...watchers]) heard(held.doc)
    return held.doc
  }

  const apply = async (change: (doc: Doc) => Change): Promise<Doc> => {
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
    return write(values, hashes, fresh)
  }

  const queued = <T>(work: () => Promise<T>): Promise<T> => {
    const done = tail.then(work)
    tail = done.then(settled, settled)
    return done
  }

  return {
    doc: () => held.doc,
    commit: (change) => (letGo ? Promise.reject(new Error(`the writer of ${dir} let go of it`)) : queued(() => apply(change))),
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
}

type Booted = { readonly generation: number; readonly bytes: Uint8Array; readonly index: Index; readonly values: ReadonlyMap<PartKey, Json> }

type Found =
  | { readonly kind: "found"; readonly booted: Booted | null; readonly unreadable: readonly Unreadable[]; readonly slots: Slots }
  | { readonly kind: "newer"; readonly version: number }

const find = async (files: Files, dir: string): Promise<Found> => {
  const reads: Read[] = []
  for (let generation = 0; generation <= KEPT; generation += 1) reads.push(await readIndex(files, dir, generation))
  const unreadable: Unreadable[] = []
  const slots: Slots = reads.map((read) => (read.kind === "index" ? read.index : null))
  let booted: Booted | null = null
  for (const [generation, read] of reads.entries()) {
    if (read.kind === "broken") unreadable.push({ generation, bytes: read.bytes, index: null })
    if (read.kind === "index" && booted === null) {
      if (read.index.version > VERSION) return { kind: "newer", version: read.index.version }
      const values = await readParts(files, dir, read.index)
      if (values === null) {
        unreadable.push({ generation, bytes: read.bytes, index: read.index })
        slots[generation] = null
      } else {
        booted = { generation, bytes: read.bytes, index: read.index, values }
      }
    }
  }
  return { kind: "found", booted, unreadable, slots }
}

const keptBefore = async (files: Files, dir: string, writing: Writing, booted: Booted | null): Promise<Kept | null> => {
  const before = booted?.index.build ?? null
  if (writing.kind !== "build" || booted === null || before === null || !newerBuild(writing.build, before)) return null
  const slot = beforeSlotOf(dir, before)
  const isKeptAlready = (await files.kind(slot)).kind !== "missing"
  if (!isKeptAlready) {
    const landing = `${dir}/keeping-${BEFORE_SLOT}${before}`
    await files.remove(landing)
    await copyDocument(files, dir, landing, 0, booted.bytes, booted.index)
    await files.rename(landing, slot)
    await files.flushFolder(dir)
  }
  // Placing the slot and removing the older ones are two steps; a cut between them is finished here.
  for (const other of await files.list(dir)) {
    if (other !== slot && other.slice(dir.length + 1).startsWith(BEFORE_SLOT)) await files.remove(other)
  }
  return isKeptAlready ? null : { build: before, slot }
}

type KeptCopy = { readonly slot: string; readonly build: BuildId }

const newestFirst = (one: KeptCopy, other: KeptCopy): number => {
  if (newerBuild(one.build, other.build)) return -1
  return newerBuild(other.build, one.build) ? 1 : 0
}

const keptCopies = async (files: Files, dir: string): Promise<readonly KeptCopy[]> =>
  (await files.list(dir))
    .flatMap((slot) => {
      const name = slot.slice(dir.length + 1)
      const parsed = BuildId.parse(name.slice(BEFORE_SLOT.length))
      return name.startsWith(BEFORE_SLOT) && parsed.kind === "id" ? [{ slot, build: parsed.id }] : []
    })
    .sort(newestFirst)

type Fallen = { readonly kind: "fallen"; readonly started: Started; readonly booted: Booted | null } | { readonly kind: "newer"; readonly version: number }

const fallenBack = async (files: Files, dir: string, slots: Slots, booted: Booted | null): Promise<Fallen> => {
  if (booted !== null) return { kind: "fallen", started: { kind: "generation", document: documentName(booted.generation) }, booted }
  for (const { slot, build } of await keptCopies(files, dir)) {
    const read = await readIndex(files, slot, 0)
    if (read.kind === "index" && read.index.version > VERSION) return { kind: "newer", version: read.index.version }
    const values = read.kind === "index" ? await readParts(files, slot, read.index) : null
    if (read.kind === "index" && values !== null) {
      await copyDocument(files, slot, dir, 0, read.bytes, read.index)
      slots[0] = read.index
      return { kind: "fallen", started: { kind: "before", build, slot }, booted: { generation: 0, bytes: read.bytes, index: read.index, values } }
    }
  }
  return { kind: "fallen", started: { kind: "empty" }, booted: null }
}

const holdsKeptCopy = async (files: Files, dir: string): Promise<boolean> => (await files.list(dir)).some((path) => path.slice(dir.length + 1).startsWith(BEFORE_SLOT))

const holdsParts = async (files: Files, dir: string): Promise<boolean> => (await files.kind(`${dir}/parts`)).kind === "folder" && (await files.list(`${dir}/parts`)).length > 0

const heldStateBefore = async (files: Files, dir: string): Promise<boolean> => (await holdsKeptCopy(files, dir)) || (await holdsParts(files, dir))

const lostOf = async (world: Place, dir: string, found: Extract<Found, { readonly kind: "found" }>): Promise<Lost | null> => {
  if (found.unreadable.length > 0) {
    const folder = await asideFolder(world.files, dir, world.clock.now())
    for (const unreadable of found.unreadable) await setAside(world.files, dir, folder, unreadable)
    return { kind: "unreadable", folder, documents: found.unreadable.map((unreadable) => documentName(unreadable.generation)) }
  }
  if (found.booted === null && (await heldStateBefore(world.files, dir))) return { kind: "missing", folder: dir }
  return null
}

const isUnderstood = (slots: Slots): boolean => slots.every((slot) => slot === null || slot.version <= VERSION)

const opening = async (world: Place, dir: string, lock: Lock, writing: Writing): Promise<Opened> => {
  const found = await find(world.files, dir)
  if (found.kind === "newer") return found
  let fell: FellBack | null = null
  let booted = found.booted
  const lost = await lostOf(world, dir, found)
  if (lost !== null) {
    const fallen = await fallenBack(world.files, dir, found.slots, booted)
    if (fallen.kind === "newer") return fallen
    booted = fallen.booted
    fell = { lost, started: fallen.started }
  } else if (booted !== null && isUnderstood(found.slots)) {
    await sweepParts(world.files, dir, found.slots)
  }
  const kept = await keptBefore(world.files, dir, writing, booted)
  const values = booted?.values ?? new Map<PartKey, Json>()
  const writer = writerOn(world.files, dir, lock, found.slots, {
    doc: docOf(booted?.index.revision ?? 0, values),
    values,
    hashes: booted?.index.parts ?? new Map(),
  }, writtenAs(writing))
  return { kind: "opened", writer, fellBack: fell, kept }
}

export const writtenByNewer = (state: string, version: number): string => `${state} was written by a newer daemon (state version ${version})`

const openAs = async (world: Place, dir: string, holder: string, writing: Writing): Promise<Opened> => {
  const taken = await take(world.files, dir, holder)
  if (taken.kind === "held") return taken
  try {
    const opened = await opening(world, dir, taken.lock, writing)
    if (opened.kind !== "opened") await taken.lock.release()
    return opened
  } catch (error) {
    await taken.lock.release()
    throw error
  }
}

export const openWriter = (world: Place, dir: string, holder: string): Promise<Opened> => openAs(world, dir, holder, { kind: "unnamed" })

export const openBuildWriter = (world: Place, dir: string, holder: string, build: BuildId): Promise<Opened> => openAs(world, dir, holder, { kind: "build", build })

export const keptWords = (kept: Kept): string => `Kept the state document written by build ${kept.build} as ${kept.slot}; bun run rollback:local returns to it.`

const startedWords = (started: Started): string => {
  if (started.kind === "generation") return `started on the older document ${started.document} instead`
  if (started.kind === "before") return `started on the copy written by build ${started.build}, kept in ${started.slot}, instead; everything done after that copy was made is gone`
  return "started on an empty document instead, as no older copy could be read"
}

const lostWords = (lost: Lost): string => {
  if (lost.kind === "unreadable") return `Set aside the state that could not be read (${lost.documents.join(", ")}) in ${lost.folder}`
  return `Found no state document in ${lost.folder}, though it has held one before`
}

export const fellBackWords = (fell: FellBack): string => `${lostWords(fell.lost)}, and ${startedWords(fell.started)}.`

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
  await land(files, dir, slots, { version: kept.version, revision, build: kept.build, parts: kept.parts }, new Map())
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
