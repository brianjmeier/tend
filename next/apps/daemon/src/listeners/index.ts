import type { Answer, Json, Published as PublishedLine, RoleId, TendyId } from "../../../../packages/protocol/src/index"
import type { Listener, Published } from "../../../../packages/tend/src/declare"
import { sourceName, toolOf, type CallName, type ToolId } from "../../../../packages/tend/src/ids"
import type { Isolate, MadeBy, Picked, Picks, RosterEntry, TendyLookup } from "../../../../packages/tend/src/ports"
import { runThen, runWhen, TOOL_DEADLINE_MS, withTend, wordsOf, type Look, type Opening, type Tend } from "../../../../packages/tend/src/tend"
import type { ListenerSource } from "../../../../packages/tend/src/work"
import { within, type World } from "../../../../packages/world/src/index"
import type { Diagnostics } from "../diagnostics/index"
import { toolsPicked, type Registry } from "../registry/index"
import type { From } from "../runtime/index"
import { partKey } from "../runtime/stores"
import { lookPart, writtenBy } from "../runtime/written"
import type { Report } from "../scope/task"
import type { Doc, PartKey, Writer } from "../state/index"

export type Hands = {
  readonly tool: (garden: TendyId, tool: ToolId, madeBy: MadeBy) => Opening
  readonly tendy: (entry: RosterEntry, from: From, madeBy: MadeBy) => Opening
  readonly supervisor: (picked: Picked, madeBy: MadeBy) => Opening
}

export type ListenersOptions = {
  readonly world: World
  readonly home: TendyId
  readonly registry: () => Registry
  readonly lookup: Pick<TendyLookup, "now" | "watch">
  readonly picks: () => Picks
  readonly hands: Hands
  readonly writer: Writer
  readonly report: Report
  readonly tell: (tendy: TendyId, words: string) => Promise<Answer>
  readonly touched: () => void
  readonly held: Diagnostics["held"]
  readonly isolate: Isolate
}

export type Listeners = {
  published(): readonly PublishedLine[]
  reload(): void
  changed(): void
  stop(): void
}

type Looker = { readonly kind: "tendy"; readonly entry: RosterEntry; readonly from: From } | { readonly kind: "supervisor"; readonly picker: RosterEntry; readonly role: RoleId }

type Listening = { readonly kind: "listener"; readonly key: string; readonly named: string; readonly looker: Looker; readonly every: number; readonly listener: Listener; readonly part: PartKey; readonly retired: PartKey | null }

type Publishing = { readonly kind: "publish"; readonly key: string; readonly tool: ToolId; readonly named: string; readonly every: number; readonly published: Published }

type Unit = Listening | Publishing

type Held = { readonly line: PublishedLine; readonly text: string }

type Looked = { readonly kind: "looked"; readonly look: Look } | { readonly kind: "late" }

type Read = { readonly kind: "read"; readonly value: Json } | { readonly kind: "failed"; readonly error: unknown } | { readonly kind: "late" }

type Refused = { readonly call: CallName; readonly why: string }

const KINDS = ["roles", "tools", "picks", "written", "looks", "store"]

const idOf = (from: Exclude<From, { readonly kind: "written" }>): string => (from.kind === "role" ? from.role : from.tool)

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
  part: partKey(["listeners", `${from.kind}s`, entry.id, idOf(from), listener.id]),
  retired: from.kind === "tool" ? partKey(["listeners", from.tool, listener.id]) : null,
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
  retired: null,
})

const writtenUnits = (doc: Doc, entries: readonly RosterEntry[], isolate: Isolate): readonly Listening[] => entries.flatMap((entry) => writtenBy(doc, entry.id).map((source) => writing(entry, source, isolate)))

const supervising = (picker: RosterEntry, role: RoleId, listener: Listener): Listening => ({
  kind: "listener",
  key: `supervise:${picker.id}:${role}:${listener.id}`,
  named: `${role}.${listener.id}`,
  looker: { kind: "supervisor", picker, role },
  every: listener.every,
  listener,
  part: partKey(["listeners", "picks", picker.id, role, listener.id]),
  retired: null,
})

const retiring = (units: readonly Listening[]): readonly (readonly [PartKey, null])[] => units.flatMap((unit) => (unit.retired === null ? [] : [[unit.retired, null] as const]))

const publishUnits = (code: Registry): readonly Publishing[] =>
  toolsPicked(code).flatMap((id) =>
    (code.tool(id)?.publishes ?? []).map((published): Publishing => ({ kind: "publish", key: `publish:${id}:${published.name}`, tool: id, named: sourceName(id, published.name), every: published.every, published })),
  )

const supervisingUnits = (code: Registry, entries: readonly RosterEntry[], picks: Picks): readonly Listening[] =>
  entries.flatMap((picker) => (picks.get(picker.id) ?? []).flatMap((role) => (code.role(role)?.listens ?? []).map((listener) => supervising(picker, role, listener))))

const wearingUnits = (code: Registry, entries: readonly RosterEntry[]): readonly Listening[] =>
  entries.flatMap((entry) => {
    const role = code.role(entry.role)
    if (role === null) return []
    const own = role.listens.map((listener) => listening(entry, { kind: "role", role: entry.role }, listener))
    const picked = [...new Set(role.tools.map(toolOf))].flatMap((tool) => (code.tool(tool)?.listens ?? []).map((listener) => listening(entry, { kind: "tool", tool }, listener)))
    return [...own, ...picked]
  })

const lateWords = (named: string): Error => new Error(`${named} ran past its ${TOOL_DEADLINE_MS / 1000} s deadline`)

const titleOf = (unit: Listening): string =>
  unit.looker.kind === "tendy" ? `${unit.named} looking as ${unit.looker.entry.name}` : `${unit.named} looking as ${unit.looker.role}, the supervisor ${unit.looker.picker.name} picked,`

const toldWords = (from: From, named: string, what: string, error: unknown): string => {
  if (from.kind === "tool") return `The listener ${named} of the tool ${from.tool}, which your role picks, ${what}: ${wordsOf(error)}`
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
  const { world, home, registry, lookup, picks, hands, writer, report, tell, touched, held, isolate } = options
  const clock = world.clock
  const life = new AbortController()
  const units = new Map<string, Unit>()
  const timers = new Map<string, unknown>()
  const since = new Map<string, number>()
  const running = new Set<string>()
  const failing = new Set<string>()
  const values = new Map<string, Held>()
  let stopped = false

  const failed = (unit: Listening, what: string, error: unknown): void => {
    report(`the listener ${titleOf(unit)} ${what}`, error)
    const looker = unit.looker
    if (looker.kind === "supervisor" || !units.has(unit.key) || failing.has(unit.key)) return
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
    const madeBy: MadeBy = { kind: looker.kind === "tendy" && looker.from.kind === "written" ? "written" : "listener", listener: unit.listener.id }
    return looker.kind === "tendy" ? hands.tendy(looker.entry, looker.from, madeBy) : hands.supervisor({ role: looker.role, by: looker.picker.id }, madeBy)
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

  const arm = (key: string, last: number): void => {
    clock.clearTimeout(timers.get(key))
    timers.delete(key)
    const unit = units.get(key)
    if (stopped || unit === undefined) return
    const due = last + unit.every
    timers.set(
      key,
      clock.setTimeout(() => fire(key, due), due - clock.now()),
    )
  }

  const fire = (key: string, due: number): void => {
    timers.delete(key)
    const unit = units.get(key)
    if (unit === undefined) return
    const last = due + Math.floor((clock.now() - due) / unit.every) * unit.every
    if (unit.kind === "publish") {
      void Promise.resolve()
        .then(() => read(unit, last))
        .catch((error: unknown) => report(`${unit.named} failed to read`, error))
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
    void ran
      .then((outcome) => {
        if (outcome.kind === "crashed") return failed(unit, "crashed", new Error(outcome.words))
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
    await writer.commit(() => new Map([[unit.part, last]]))
    if (running.has(key)) {
      arm(key, last)
      return
    }
    const on = openingOf(unit)
    const looked = await within(clock, TOOL_DEADLINE_MS, held(`the listener ${titleOf(unit)}`, () => runWhen(on, unit.named, unit.listener.when)).then((look): Looked => ({ kind: "looked", look })), (): Looked => ({ kind: "late" }))
    if (looked.kind === "late") failed(unit, "did not answer when it looked, so nothing ran", lateWords(unit.named))
    if (looked.kind === "looked" && looked.look.kind === "crashed") failed(unit, "crashed", new Error(looked.look.words))
    if (looked.kind === "looked" && looked.look.kind === "nothing") worked(unit)
    if (looked.kind === "looked" && looked.look.kind === "seen") {
      const seen = looked.look.seen
      const refusals: Refused[] = []
      afterThen(unit, runThen(watched(on, refusals), unit.named, (tend) => unit.listener.then(tend, seen)), refusals)
    }
    arm(key, last)
  }

  const keep = (name: string, value: Json): void => {
    const text = JSON.stringify(value)
    const changed = values.get(name)?.text !== text
    values.set(name, { line: { name, value, at: new Date(clock.now()).toISOString() }, text })
    if (changed) touched()
  }

  const read = async (unit: Publishing, last: number): Promise<void> => {
    const reading = withTend(hands.tool(home, unit.tool, { kind: "caller" }), (tend) => unit.published.read(tend)).then(
      (value): Read => ({ kind: "read", value }),
      (error: unknown): Read => ({ kind: "failed", error }),
    )
    const answer = await within(clock, TOOL_DEADLINE_MS, reading, (): Read => ({ kind: "late" }))
    if (units.get(unit.key) === undefined) return
    if (answer.kind === "late") report(`${unit.named} was not read in time, so its last value is kept`, lateWords(unit.named))
    if (answer.kind === "failed") report(`${unit.named} could not be read, so its last value is kept`, answer.error)
    if (answer.kind === "read") keep(unit.named, answer.value)
    arm(unit.key, last)
  }

  const drop = (key: string): void => {
    clock.clearTimeout(timers.get(key))
    timers.delete(key)
    units.delete(key)
    since.delete(key)
    failing.delete(key)
  }

  const follow = (): void => {
    if (stopped) return
    const code = registry()
    const entries = lookup.now().entries
    const next = [...wearingUnits(code, entries), ...writtenUnits(writer.doc(), entries, isolate), ...supervisingUnits(code, entries, picks())]
    const keys = new Set(next.map((unit) => unit.key))
    const gone = [...units.values()].filter((unit): unit is Listening => unit.kind === "listener" && !keys.has(unit.key))
    const fresh = next.filter((unit) => !units.has(unit.key))
    gone.forEach((unit) => drop(unit.key))
    next.forEach((unit) => units.set(unit.key, unit))
    const now = clock.now()
    const doc = writer.doc()
    const firsts = fresh.filter((unit) => typeof doc.part(unit.part) !== "number")
    firsts.forEach((unit) => since.set(unit.key, now))
    const change = new Map<PartKey, Json | null>([...gone.map((unit) => [unit.part, null] as const), ...firsts.map((unit) => [unit.part, now] as const), ...retiring(firsts)])
    if (change.size > 0) void writer.commit(() => change).catch((error: unknown) => report("the listeners of the Tendies on the list could not keep when they started or stopped looking", error))
    fresh.forEach((unit) => arm(unit.key, lastLookOf(unit)))
  }

  const rebuild = (): void => {
    if (stopped) return
    const publishing = [...units.values()].filter((unit) => unit.kind === "publish")
    publishing.forEach((unit) => drop(unit.key))
    const built = publishUnits(registry())
    built.forEach((unit) => units.set(unit.key, unit))
    const names = new Set(built.map((unit) => unit.named))
    const dropped = [...values.keys()].filter((name) => !names.has(name))
    dropped.forEach((name) => values.delete(name))
    if (dropped.length > 0) touched()
    const now = clock.now()
    built.forEach((unit) => {
      void read(unit, now).catch((error: unknown) => report(`${unit.named} failed to read`, error))
    })
    follow()
  }

  rebuild()
  lookup.watch(follow, life.signal)

  return {
    published: () => [...values.values()].map((held) => held.line),
    reload: rebuild,
    changed: follow,
    stop: () => {
      stopped = true
      life.abort()
      timers.forEach((handle) => clock.clearTimeout(handle))
      timers.clear()
    },
  }
}
