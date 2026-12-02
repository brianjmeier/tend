import { isRecord, sourceKey, type AgainAnswer, type Answer, type Automations, type Json, type ListenerFailed, type ListenerOf, type ListenerRan, type Published as PublishedLine, type Reading, type SourceBinding, type TendyId } from "../../../../packages/protocol/src/index"
import type { Listener } from "../../../../packages/tend/src/declare"
import { listenerOfHeld, type Handed, type Holding } from "../../../../packages/tend/src/holding"
import type { Published } from "../../../../packages/tend/src/toolkit"
import { sourceName, type CallName, type ToolkitId } from "../../../../packages/tend/src/ids"
import type { Isolate, MadeBy, RosterEntry, TendyLookup } from "../../../../packages/tend/src/ports"
import { keptWords, readSource, runThen, runWhen, TOOL_DEADLINE_MS, wordsOf, type Look, type Opening, type Tend } from "../../../../packages/tend/src/tend"
import { heldAfter, mayReadAgain, nextReadAt, notShownWords, type HeldRead } from "../../../../packages/tend/src/source-reads"
import type { ListenerSource } from "../../../../packages/tend/src/work"
import { stampOf, within, type World } from "../../../../packages/world/src/index"
import type { Diagnostics } from "../diagnostics/index"
import { toolkitsInUse, type Registry } from "../registry/index"
import type { From } from "../runtime/index"
import { partKey } from "../runtime/stores"
import { lookPart, writtenBy } from "../runtime/written"
import type { Report } from "../scope/task"
import type { Shown } from "../boards/index"
import type { Doc, PartKey, Writer } from "../state/index"

export type Hands = {
  readonly toolkit: (garden: TendyId, toolkit: ToolkitId, madeBy: MadeBy) => Opening
  readonly tendy: (entry: RosterEntry, from: From, madeBy: MadeBy) => Opening
  readonly handed: (handed: Handed, holder: TendyId) => Opening
}

export type ListenersOptions = {
  readonly world: World
  readonly root: () => TendyId | null
  readonly registry: () => Registry
  readonly holding: Holding
  readonly lookup: Pick<TendyLookup, "now" | "watch">
  readonly hosts: (tendy: TendyId) => boolean
  readonly moving: (tendy: TendyId) => boolean
  readonly hands: Hands
  readonly writer: Writer
  readonly report: Report
  readonly tell: (tendy: TendyId, words: string) => Promise<Answer>
  readonly touched: () => void
  readonly held: Diagnostics["held"]
  readonly isolate: Isolate
  readonly automations: (tendy: TendyId) => Automations
  readonly shows: () => readonly Shown[]
}

export type Listeners = {
  published(): readonly PublishedLine[]
  readings(garden: TendyId, sources: readonly SourceBinding[]): readonly Reading[]
  ran(tendy: TendyId): readonly ListenerRan[]
  reload(): void
  changed(): void
  boardsChanged(): void
  readShown(source: string): void
  again(garden: TendyId, source: SourceBinding): Promise<AgainAnswer>
  stop(): void
}

type Looker = { readonly kind: "tendy"; readonly entry: RosterEntry; readonly from: From }

type Listening = { readonly kind: "listener"; readonly key: string; readonly named: string; readonly looker: Looker; readonly every: number; readonly listener: Listener; readonly part: PartKey; readonly ran: PartKey; readonly retired: PartKey | null }

type Publishing = { readonly kind: "publish"; readonly key: string; readonly toolkit: ToolkitId; readonly named: string; readonly every: number; readonly published: Published }

type GardenReading = { readonly kind: "reading"; readonly key: string; readonly toolkit: ToolkitId; readonly named: string; readonly every: number; readonly published: Published; readonly garden: TendyId; readonly source: SourceBinding }

type Unit = Listening | Publishing | GardenReading

type Kept = { readonly held: HeldRead; readonly text: string }

type Looked = { readonly kind: "looked"; readonly look: Look } | { readonly kind: "late" }

type Refused = { readonly call: CallName; readonly why: string }

const KEPT_UNDER = { role: "roles", toolkit: "tools" } as const

const RAN = "ran"

const KINDS = [KEPT_UNDER.role, KEPT_UNDER.toolkit, "picks", "written", "looks", "store", RAN]

type Failed = { readonly at: number; readonly what: string; readonly why: string }

type Ran = { readonly looked: number | null; readonly acted: number | null; readonly failed: Failed | null }

const NOTHING_RAN: Ran = { looked: null, acted: null, failed: null }


const instantIn = (value: Json | undefined): number | null => (typeof value === "number" ? value : null)

const failedIn = (value: Json | undefined): Failed | null => {
  if (value === undefined || !isRecord(value) || typeof value.at !== "number" || typeof value.what !== "string" || typeof value.why !== "string") return null
  return { at: value.at, what: value.what, why: value.why }
}

const ranIn = (value: Json | null): Ran => (isRecord(value) ? { looked: instantIn(value.looked), acted: instantIn(value.acted), failed: failedIn(value.failed) } : NOTHING_RAN)

const ranJson = (ran: Ran): Json => ({ looked: ran.looked, acted: ran.acted, failed: ran.failed })

const stampedOr = (at: number | null): string | null => (at === null ? null : stampOf(at))

const failedShown = (failed: Failed | null): ListenerFailed | null => (failed === null ? null : { at: stampOf(failed.at), what: failed.what, why: failed.why })

const ofUnit = (unit: Listening): ListenerOf => {
  const from = unit.looker.from
  if (from.kind === "toolkit") return { kind: "toolkit", toolkit: from.toolkit, id: unit.listener.id }
  return { kind: from.kind, id: unit.listener.id }
}

const ranShown = (unit: Listening, ran: Ran): ListenerRan => ({ of: ofUnit(unit), every: unit.every, looked: stampedOr(ran.looked), acted: stampedOr(ran.acted), failed: failedShown(ran.failed) })

const idOf = (from: Exclude<From, { readonly kind: "written" }>): string => (from.kind === "role" ? from.role : from.toolkit)

export const listenerParts = (doc: Doc, tendy: TendyId): readonly PartKey[] => {
  const prefixes = KINDS.map((kind) => `${partKey(["listeners", kind, tendy])}/`)
  return doc.keys().filter((part) => prefixes.some((prefix) => part.startsWith(prefix)))
}

const listening = (entry: RosterEntry, from: Exclude<From, { readonly kind: "written" }>, listener: Listener): Listening => ({
  kind: "listener",
  key: `listen:${from.kind}:${entry.id}:${idOf(from)}:${listener.id}`,
  named: `${idOf(from)}.${listener.id}`,
  looker: { kind: "tendy", entry, from },
  every: listener.every,
  listener,
  part: partKey(["listeners", KEPT_UNDER[from.kind], entry.id, idOf(from), listener.id]),
  ran: partKey(["listeners", RAN, entry.id, KEPT_UNDER[from.kind], idOf(from), listener.id]),
  retired: from.kind === "toolkit" ? partKey(["listeners", from.toolkit, listener.id]) : null,
})

const isolated = async (isolate: Isolate, source: string, tend: Tend, args: readonly Json[]): Promise<Json> => {
  const ran = await isolate.run(source, tend, args, TOOL_DEADLINE_MS)
  if (ran.kind === "refused") throw new Error(ran.refusal.why)
  return ran.value
}

const writing = (entry: RosterEntry, source: ListenerSource, isolate: Isolate): Listening => ({
  kind: "listener",
  key: `written:${entry.id}:${source.id}:${JSON.stringify([source.every, source.when, source.then])}`,
  named: source.id,
  looker: { kind: "tendy", entry, from: { kind: "written" } },
  every: source.every,
  listener: {
    id: source.id,
    every: source.every,
    when: (tend) => isolated(isolate, source.when, tend, []),
    then: async (tend, seen) => {
      await isolated(isolate, source.then, tend, [seen as Json])
      return { kind: "settled" }
    },
  },
  part: lookPart(entry.id, source.id),
  ran: partKey(["listeners", RAN, entry.id, "written", source.id]),
  retired: null,
})

const writtenUnits = (doc: Doc, entries: readonly RosterEntry[], isolate: Isolate): readonly Listening[] => entries.flatMap((entry) => writtenBy(doc, entry.id).map((source) => writing(entry, source, isolate)))

const retiring = (units: readonly Listening[]): readonly (readonly [PartKey, null])[] => units.flatMap((unit) => (unit.retired === null ? [] : [[unit.retired, null] as const]))

const publishUnits = (code: Registry, inUse: readonly ToolkitId[]): readonly Publishing[] =>
  inUse.flatMap((id) =>
    (code.toolkit(id)?.publishes ?? []).filter((published) => published.readsFor.kind === "everyone").map((published): Publishing => ({ kind: "publish", key: `publish:${id}:${published.name}`, toolkit: id, named: sourceName(id, published.name), every: published.every, published })),
  )

const wearingUnits = (code: Registry, holding: Holding, handedHand: Hands["handed"], entries: readonly RosterEntry[]): readonly Listening[] =>
  entries.flatMap((entry) => {
    const own = (code.role(entry.role)?.listens ?? []).map((listener) => listening(entry, { kind: "role", role: entry.role }, listener))
    const held = holding.holds(entry).listens.map((one) => listening(entry, { kind: "toolkit", toolkit: one.toolkit }, listenerOfHeld(one, (handed) => handedHand(handed, entry.id))))
    return [...own, ...held]
  })

const readingKey = (garden: TendyId, source: SourceBinding): string => `read:${garden}:${sourceKey(source)}`

const publishedOf = (code: Registry, name: string): { readonly toolkit: ToolkitId; readonly published: Published } | null =>
  code
    .toolkits()
    .flatMap((toolkit) => toolkit.publishes.filter((one) => sourceName(toolkit.id, one.name) === name).map((published) => ({ toolkit: toolkit.id, published })))[0] ?? null

const gardenReadings = (code: Registry, shown: readonly Shown[]): readonly GardenReading[] =>
  shown.flatMap(({ garden, sources }) =>
    sources.flatMap((source): readonly GardenReading[] => {
      const found = publishedOf(code, source.name)
      if (found === null || found.published.readsFor.kind !== "garden") return []
      return [{ kind: "reading", key: readingKey(garden, source), toolkit: found.toolkit, named: source.name, every: found.published.every, published: found.published, garden, source }]
    }),
  )

const lateWords = (named: string): Error => new Error(`${named} ran past its ${TOOL_DEADLINE_MS / 1000} s deadline`)

const titleOf = (unit: Listening): string => `${unit.named} looking as ${unit.looker.entry.name}`

const toldWords = (from: From, named: string, what: string, error: unknown): string => {
  if (from.kind === "toolkit") return `The listener ${named} of the toolkit ${from.toolkit}, which your role picks, ${what}: ${wordsOf(error)}`
  if (from.kind === "written") return `Your listener ${named}, which you wrote with tendy.listen, ${what}: ${wordsOf(error)}`
  return `Your role's listener ${named} ${what}: ${wordsOf(error)}`
}

const watched = (on: Opening, refusals: Refused[]): Opening => ({
  ...on,
  host: {
    ...on.host,
    call: async (tend, call, input) => {
      const answer = await on.host.call(tend, call, input)
      if (answer.kind === "refused") refusals.push({ call, why: answer.refusal.why })
      return answer
    },
  },
})

export const listeners = (options: ListenersOptions): Listeners => {
  const { world, root, registry, holding, lookup, hosts, moving, hands, writer, report, tell, touched, held, isolate, automations, shows } = options
  const clock = world.clock
  const life = new AbortController()
  const units = new Map<string, Unit>()
  const timers = new Map<string, unknown>()
  const since = new Map<string, number>()
  const running = new Set<string>()
  const failing = new Set<string>()
  const everyone = new Map<string, Kept>()
  const kept = new Map<string, Kept>()
  const unheard = new Set<string>()
  let stopped = false

  const noted = (unit: Listening, change: (ran: Ran) => Ran): void => {
    const kept = { now: false }
    void writer
      .commit((doc) => {
        kept.now = units.has(unit.key)
        return kept.now ? new Map([[unit.ran, ranJson(change(ranIn(doc.part(unit.ran))))]]) : new Map()
      })
      .then(() => {
        if (kept.now) touched()
      })
      .catch((error: unknown) => report(`the listener ${titleOf(unit)} could not keep what it last did`, error))
  }

  const failed = (unit: Listening, what: string, error: unknown): void => {
    if (stopped) return
    report(`the listener ${titleOf(unit)} ${what}`, error)
    const looker = unit.looker
    if (!units.has(unit.key)) return
    const at = clock.now()
    noted(unit, (ran) => ({ ...ran, failed: { at, what, why: keptWords(wordsOf(error)) } }))
    if (failing.has(unit.key)) return
    failing.add(unit.key)
    void tell(looker.entry.id, toldWords(looker.from, unit.named, what, error))
      .then((answer) => {
        if (answer.kind === "refused") report(`the listener ${titleOf(unit)} failed and its Tendy was not told`, new Error(answer.refusal.why))
      })
      .catch((error: unknown) => report(`the listener ${titleOf(unit)} failed and its Tendy was not told`, error))
  }

  const worked = (unit: Listening): void => {
    failing.delete(unit.key)
  }

  const openingOf = (unit: Listening): Opening => {
    const looker = unit.looker
    const madeBy: MadeBy = { kind: looker.from.kind === "written" ? "written" : "listener", listener: unit.listener.id }
    return hands.tendy(looker.entry, looker.from, madeBy)
  }

  const firstSeen = (unit: Listening): number => {
    const now = clock.now()
    since.set(unit.key, now)
    void writer.commit(() => new Map<PartKey, Json | null>([[unit.part, now], ...retiring([unit])])).catch((error: unknown) => report(`the listener ${titleOf(unit)} could not keep when it was first seen`, error))
    return now
  }

  const lastLookOf = (unit: Listening): number => {
    const kept = writer.doc().part(unit.part)
    return typeof kept === "number" ? kept : (since.get(unit.key) ?? firstSeen(unit))
  }

  const heldOf = (unit: Publishing | GardenReading): HeldRead | null => (unit.kind === "publish" ? everyone.get(unit.named) : kept.get(unit.key))?.held ?? null

  const arm = (key: string, last: number): void => {
    clock.clearTimeout(timers.get(key))
    timers.delete(key)
    const unit = units.get(key)
    if (stopped || unit === undefined) return
    const due = unit.kind === "listener" ? last + unit.every : nextReadAt(heldOf(unit), unit.every, last)
    timers.set(
      key,
      clock.setTimeout(() => fire(key, due), Math.max(0, due - clock.now())),
    )
  }

  const fire = (key: string, due: number): void => {
    timers.delete(key)
    const unit = units.get(key)
    if (unit === undefined) return
    const last = due + Math.floor((clock.now() - due) / unit.every) * unit.every
    if (unit.kind === "reading") {
      void Promise.resolve()
        .then(() => readFor(unit, last))
        .catch((error: unknown) => report(`${unit.named} failed to read for ${unit.garden}`, error))
      return
    }
    if (unit.kind === "publish") {
      void Promise.resolve()
        .then(() => read(unit, last))
        .catch((error: unknown) => report(`${unit.named} failed to read`, error))
      return
    }
    if (moving(unit.looker.entry.id)) {
      arm(key, last)
      return
    }
    void Promise.resolve()
      .then(() => look(key, last))
      .catch((error: unknown) => {
        const now = units.get(key)
        if (now === undefined || now.kind !== "listener") return
        failed(now, "did not look", error)
        arm(key, last)
      })
  }

  const afterThen = (unit: Listening, ran: Promise<Awaited<ReturnType<typeof runThen>>>, refusals: readonly Refused[]): void => {
    running.add(unit.key)
    const at = clock.now()
    noted(unit, (was) => ({ ...was, acted: at }))
    void ran
      .then((outcome) => {
        if (outcome.kind === "crashed") return failed(unit, "crashed", new Error(outcome.words))
        if (outcome.kind === "failed") return failed(unit, "failed", new Error(outcome.refusal.why))
        const first = refusals[0]
        if (first !== undefined) return failed(unit, `was refused ${first.call}`, new Error(first.why))
        worked(unit)
      })
      .finally(() => running.delete(unit.key))
      .catch((error: unknown) => report(`the listener ${titleOf(unit)} failed after it ran`, error))
  }

  const look = async (key: string, last: number): Promise<void> => {
    const unit = units.get(key)
    if (unit === undefined || unit.kind !== "listener") return
    if (automations(unit.looker.entry.id) === "off") {
      arm(key, last)
      return
    }
    if (running.has(key)) {
      await writer.commit(() => new Map([[unit.part, last]]))
      arm(key, last)
      return
    }
    const at = clock.now()
    const first = { looked: false }
    await writer.commit((doc) => {
      const was = ranIn(doc.part(unit.ran))
      first.looked = was.looked === null
      return new Map([[unit.part, last], [unit.ran, ranJson({ ...was, looked: at })]])
    })
    if (first.looked) touched()
    const on = openingOf(unit)
    const looked = await within(clock, TOOL_DEADLINE_MS, held(`the listener ${titleOf(unit)}`, () => runWhen(on, unit.listener.when)).then((look): Looked => ({ kind: "looked", look })), (): Looked => ({ kind: "late" }))
    if (looked.kind === "late") failed(unit, "did not answer when it looked, so nothing ran", lateWords(unit.named))
    if (looked.kind === "looked" && looked.look.kind === "crashed") failed(unit, "crashed while it looked", new Error(looked.look.words))
    if (looked.kind === "looked" && looked.look.kind === "nothing") worked(unit)
    if (looked.kind === "looked" && looked.look.kind === "seen") {
      const seen = looked.look.seen
      const refusals: Refused[] = []
      afterThen(unit, runThen(watched(on, refusals), (tend) => unit.listener.then(tend, seen)), refusals)
    }
    arm(key, last)
  }

  const keepHeld = (into: Map<string, Kept>, key: string, after: HeldRead): void => {
    const text = JSON.stringify(after.read.kind === "read" ? after.read.value : after.read)
    const changed = into.get(key)?.text !== text
    into.set(key, { held: after, text })
    if (changed) touched()
  }

  const read = async (unit: Publishing, last: number): Promise<void> => {
    const garden = root()
    if (garden === null) {
      unheard.add(unit.key)
      return
    }
    const outcome = await readSource(clock, hands.toolkit(garden, unit.toolkit, { kind: "caller" }), (tend) => unit.published.read(tend, {}))
    if (units.get(unit.key) === undefined) return
    keepHeld(everyone, unit.named, heldAfter(everyone.get(unit.named)?.held ?? null, outcome, clock.now()))
    if (outcome.kind === "failed") report(`${unit.named} could not be read, so its last value is kept`, new Error(outcome.why))
    arm(unit.key, last)
  }

  const readFor = async (unit: GardenReading, last: number): Promise<void> => {
    const outcome = await readSource(clock, hands.toolkit(unit.garden, unit.toolkit, { kind: "caller" }), (tend) => unit.published.read(tend, unit.source.params))
    if (units.get(unit.key) !== unit) return
    keepHeld(kept, unit.key, heldAfter(kept.get(unit.key)?.held ?? null, outcome, clock.now()))
    arm(unit.key, last)
  }

  const readEach = (readings: readonly GardenReading[]): void => {
    const now = clock.now()
    readings.forEach((unit) => {
      void readFor(unit, now).catch((error: unknown) => report(`${unit.named} failed to read for ${unit.garden}`, error))
    })
  }

  const showing = (): void => {
    if (stopped) return
    const next = gardenReadings(registry(), shows())
    const keys = new Set(next.map((unit) => unit.key))
    const gone = [...units.values()].filter((unit): unit is GardenReading => unit.kind === "reading" && !keys.has(unit.key))
    gone.forEach((unit) => drop(unit.key))
    const unshown = [...kept.keys()].filter((key) => !keys.has(key))
    unshown.forEach((key) => kept.delete(key))
    const fresh = next.filter((unit) => !units.has(unit.key) && next.find((other) => other.key === unit.key) === unit)
    fresh.forEach((unit) => units.set(unit.key, unit))
    if (unshown.length > 0) touched()
    readEach(fresh)
  }

  const readingsOf = (garden: TendyId, sources: readonly SourceBinding[]): readonly Reading[] => {
    const code = registry()
    return sources.flatMap((source): readonly Reading[] => {
      const found = publishedOf(code, source.name)
      if (found === null) return []
      const one = found.published.readsFor.kind === "garden" ? kept.get(readingKey(garden, source)) : everyone.get(source.name)
      return one === undefined ? [] : [{ source, every: found.published.every, read: one.held.read }]
    })
  }

  const againUnit = (garden: TendyId, source: SourceBinding): Publishing | GardenReading | null => {
    const shown = shows().some((one) => one.garden === garden && one.sources.some((each) => sourceKey(each) === sourceKey(source)))
    const unit = [...units.values()].find((one) => (one.kind === "reading" && one.key === readingKey(garden, source)) || (one.kind === "publish" && one.named === source.name))
    return shown && unit !== undefined && unit.kind !== "listener" ? unit : null
  }

  const again = async (garden: TendyId, source: SourceBinding): Promise<AgainAnswer> => {
    const unit = againUnit(garden, source)
    if (unit === null) return notShownWords(source, lookup.now().entries.find((entry) => entry.id === garden)?.name ?? garden)
    const may = mayReadAgain(heldOf(unit), clock.now())
    if (may.kind !== "read") return may
    if (unit.kind === "reading") await readFor(unit, clock.now())
    if (unit.kind === "publish") await read(unit, clock.now())
    touched()
    return may
  }

  const drop = (key: string): void => {
    clock.clearTimeout(timers.get(key))
    timers.delete(key)
    units.delete(key)
    since.delete(key)
    failing.delete(key)
  }

  const readHeard = (): void => {
    if (root() === null) return
    const keys = [...unheard]
    unheard.clear()
    const now = clock.now()
    keys.flatMap((key) => {
      const unit = units.get(key)
      return unit?.kind === "publish" ? [unit] : []
    }).forEach((unit) => {
      void read(unit, now).catch((error: unknown) => report(`${unit.named} failed to read`, error))
    })
  }

  const follow = (): void => {
    if (stopped) return
    readHeard()
    const code = registry()
    if (toolkitsInUse(code, holding, lookup.now().entries).join(" ") !== publishedFor) rebuild()
    const entries = lookup.now().entries.filter((entry) => hosts(entry.id))
    const next = [...wearingUnits(code, holding, hands.handed, entries), ...writtenUnits(writer.doc(), entries, isolate)]
    const keys = new Set(next.map((unit) => unit.key))
    const gone = [...units.values()].filter((unit): unit is Listening => unit.kind === "listener" && !keys.has(unit.key))
    const fresh = next.filter((unit) => !units.has(unit.key))
    gone.forEach((unit) => drop(unit.key))
    next.forEach((unit) => units.set(unit.key, unit))
    const now = clock.now()
    const doc = writer.doc()
    const firsts = fresh.filter((unit) => typeof doc.part(unit.part) !== "number")
    firsts.forEach((unit) => since.set(unit.key, now))
    const change = new Map<PartKey, Json | null>([...gone.flatMap((unit) => [[unit.part, null] as const, [unit.ran, null] as const]), ...firsts.map((unit) => [unit.part, now] as const), ...retiring(firsts)])
    if (change.size > 0) void writer.commit(() => change).catch((error: unknown) => report("the listeners of the Tendies on the list could not keep when they started or stopped looking", error))
    fresh.forEach((unit) => arm(unit.key, lastLookOf(unit)))
    showing()
  }

  let publishedFor = ""

  const rebuild = (): void => {
    if (stopped) return
    const publishing = [...units.values()].filter((unit) => unit.kind === "publish")
    publishing.forEach((unit) => drop(unit.key))
    const code = registry()
    const inUse = toolkitsInUse(code, holding, lookup.now().entries)
    publishedFor = inUse.join(" ")
    const built = publishUnits(code, inUse)
    built.forEach((unit) => units.set(unit.key, unit))
    const names = new Set(built.map((unit) => unit.named))
    const dropped = [...everyone.keys()].filter((name) => !names.has(name))
    dropped.forEach((name) => everyone.delete(name))
    if (dropped.length > 0) touched()
    const now = clock.now()
    built.forEach((unit) => {
      void read(unit, now).catch((error: unknown) => report(`${unit.named} failed to read`, error))
    })
    follow()
  }

  const reload = (): void => {
    const readings = [...units.values()].filter((unit) => unit.kind === "reading")
    readings.forEach((unit) => drop(unit.key))
    rebuild()
  }

  rebuild()
  lookup.watch(follow, life.signal)

  return {
    published: () => [...everyone].flatMap(([name, one]): readonly PublishedLine[] => (one.held.read.kind === "failed" ? [] : [{ name, value: one.held.read.value, at: one.held.read.at }])),
    readings: readingsOf,
    ran: (tendy) => {
      const doc = writer.doc()
      return [...units.values()].flatMap((unit) => (unit.kind === "listener" && unit.looker.entry.id === tendy ? [ranShown(unit, ranIn(doc.part(unit.ran)))] : []))
    },
    reload,
    changed: follow,
    boardsChanged: showing,
    again,
    readShown: (source) => readEach([...units.values()].filter((unit): unit is GardenReading => unit.kind === "reading" && unit.named === source)),
    stop: () => {
      stopped = true
      life.abort()
      timers.forEach((handle) => clock.clearTimeout(handle))
      timers.clear()
    },
  }
}
