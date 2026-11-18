import { at, decodedOr, flag, list, ModelId, nullable, struct, text, type At, type Decoder, type Json, type ProgramName, type TendyId } from "../../../../packages/protocol/src/index"
import type { ProgramEntry } from "../../../../packages/programs/src/entries"
import { Effort, type ModelOffer, type ModelsAnswer } from "../../../../packages/programs/src/index"
import type { Clock, MachineId } from "../../../../packages/world/src/index"
import { partKey } from "../runtime/stores"
import type { Report } from "../scope/task"
import { hashOf } from "../state/disk"
import type { PartKey, Writer } from "../state/index"

export const ANSWERED_AGAIN_MS = 60 * 60_000

export const FAILED_AGAIN_MS = 60_000

export type KeptModels = {
  readonly listed: { readonly models: readonly ModelOffer[]; readonly at: At } | null
  readonly failed: { readonly why: string; readonly at: At } | null
}

export type CatalogsOptions = {
  readonly writer: Writer
  readonly clock: Clock
  readonly machine: MachineId
  readonly gardens: () => readonly TendyId[]
  readonly entries: (garden: TendyId) => readonly ProgramEntry[]
  readonly ask: (entry: ProgramEntry, signal: AbortSignal) => Promise<ModelsAnswer>
  readonly report: Report
}

export type Catalogs = {
  kept(garden: TendyId, program: ProgramName): KeptModels | null
  heard(): void
  start(): void
  stop(): Promise<void>
}

const SCOPE = "catalogs"

const offerDecoder: Decoder<ModelOffer> = struct<ModelOffer>({ id: ModelId, name: text, efforts: list(Effort), defaultEffort: nullable(Effort), preferred: flag })

const keptDecoder: Decoder<KeptModels> = struct<KeptModels>({
  listed: nullable(struct({ models: list(offerDecoder), at })),
  failed: nullable(struct({ why: text, at })),
})

const keyOf = (entry: ProgramEntry): string =>
  hashOf(new TextEncoder().encode(JSON.stringify([entry.kind, entry.machine, entry.executable, entry.kind === "pi" ? entry.passes : []])))

const partOf = (key: string): PartKey => partKey([SCOPE, key])

const stampOf = (ms: number): At => new Date(ms).toISOString()

const keptAfter = (before: KeptModels | null, answer: ModelsAnswer, stamp: At): KeptModels => {
  if (answer.kind === "listed") return { listed: { models: answer.models, at: stamp }, failed: null }
  return { listed: before?.listed ?? null, failed: { why: answer.why, at: stamp } }
}

const jsonOf = (kept: KeptModels): Json => JSON.parse(JSON.stringify(kept)) as Json

type Watch = { asking: boolean; timer: unknown }

const byKey = (entries: readonly ProgramEntry[]): ReadonlyMap<string, ProgramEntry> => {
  const keyed = new Map<string, ProgramEntry>()
  for (const entry of entries) if (!keyed.has(keyOf(entry))) keyed.set(keyOf(entry), entry)
  return keyed
}

export const catalogs = (options: CatalogsOptions): Catalogs => {
  const { writer, clock, report } = options
  const life = new AbortController()
  const watches = new Map<string, Watch>()
  const flying = new Set<Promise<void>>()
  let started = false
  let listed: ReadonlyMap<string, ProgramEntry> = new Map()
  let active: ReadonlyMap<string, ProgramEntry> = new Map()

  const read = (key: string): KeptModels | null => decodedOr(keptDecoder, writer.doc().part(partOf(key)), null)

  const kept = async (key: string, answer: ModelsAnswer): Promise<void> => {
    const stamp = stampOf(clock.now())
    await writer.commit((doc) => new Map([[partOf(key), jsonOf(keptAfter(decodedOr(keptDecoder, doc.part(partOf(key)), null), answer, stamp))]]))
  }

  const later = (key: string, watch: Watch, delayMs: number): void => {
    watch.timer = clock.setTimeout(() => {
      watch.timer = null
      const entry = active.get(key)
      if (entry === undefined) watches.delete(key)
      else asked(key, entry, watch)
    }, delayMs)
  }

  const handled = async (key: string, entry: ProgramEntry, watch: Watch): Promise<void> => {
    const answer = await options.ask(entry, life.signal)
    watch.asking = false
    if (life.signal.aborted) return
    if (listed.has(key)) await kept(key, answer).catch((error: unknown) => report(`keeping the models of ${entry.name}`, error))
    if (life.signal.aborted) return
    if (active.has(key) && watches.get(key) === watch) later(key, watch, answer.kind === "listed" ? ANSWERED_AGAIN_MS : FAILED_AGAIN_MS)
    else if (watches.get(key) === watch) watches.delete(key)
  }

  const asked = (key: string, entry: ProgramEntry, watch: Watch): void => {
    watch.asking = true
    const flight: Promise<void> = handled(key, entry, watch)
      .catch((error: unknown) => report(`asking ${entry.name} for its models`, error))
      .finally(() => {
        flying.delete(flight)
      })
    flying.add(flight)
  }

  const removed = async (): Promise<void> => {
    const prefix = `${SCOPE}/`
    const gone = writer.doc().keys().filter((part) => part.startsWith(prefix) && !listed.has(part.slice(prefix.length)))
    if (gone.length === 0) return
    await writer.commit(() => new Map(gone.map((part) => [part, null])))
  }

  const refresh = (): void => {
    const here = options.gardens().flatMap((garden) => options.entries(garden)).filter((entry) => entry.machine === options.machine)
    listed = byKey(here)
    active = byKey(here.filter((entry) => entry.on))
    void removed().catch((error: unknown) => report("removing the models of programs no garden lists", error))
    for (const [key, watch] of watches) {
      if (!active.has(key) && !watch.asking) {
        clock.clearTimeout(watch.timer)
        watches.delete(key)
      }
    }
    for (const [key, entry] of active) {
      if (!watches.has(key)) {
        const watch: Watch = { asking: false, timer: null }
        watches.set(key, watch)
        asked(key, entry, watch)
      }
    }
  }

  return {
    kept: (garden, program) => {
      const entry = options.entries(garden).find((one) => one.name === program) ?? null
      return entry === null ? null : read(keyOf(entry))
    },
    heard: () => {
      if (started && !life.signal.aborted) refresh()
    },
    start: () => {
      if (started || life.signal.aborted) return
      started = true
      refresh()
    },
    stop: async () => {
      life.abort()
      for (const watch of watches.values()) clock.clearTimeout(watch.timer)
      watches.clear()
      await Promise.all([...flying])
    },
  }
}
