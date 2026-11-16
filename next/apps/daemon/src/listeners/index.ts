import type { Answer, Json, Published as PublishedLine, TendyId } from "../../../../packages/protocol/src/index"
import type { Listener, Published } from "../../../../packages/tend/src/declare"
import { sourceName, type CallName, type ToolId } from "../../../../packages/tend/src/ids"
import type { MadeBy, RosterEntry, TendyLookup } from "../../../../packages/tend/src/ports"
import { runThen, runWhen, TOOL_DEADLINE_MS, withTend, wordsOf, type Look, type Opening } from "../../../../packages/tend/src/tend"
import { within, type MachineId, type World } from "../../../../packages/world/src/index"
import { toolsPicked, type Registry } from "../registry/index"
import { partKey } from "../runtime/stores"
import type { Report } from "../scope/task"
import type { Doc, PartKey, Writer } from "../state/index"

export type Hands = {
  readonly tool: (garden: TendyId, tool: ToolId, madeBy: MadeBy) => Opening
  readonly wearer: (entry: RosterEntry, madeBy: MadeBy) => Opening
}

export type ListenersOptions = {
  readonly world: World
  readonly home: TendyId
  readonly machine: MachineId
  readonly registry: () => Registry
  readonly lookup: Pick<TendyLookup, "now" | "watch">
  readonly hands: Hands
  readonly writer: Writer
  readonly report: Report
  readonly tell: (tendy: TendyId, words: string) => Promise<Answer>
  readonly touched: () => void
}

export type Listeners = {
  published(): readonly PublishedLine[]
  reload(): void
  stop(): void
}

type Whose = { readonly kind: "tool"; readonly tool: ToolId } | { readonly kind: "wearer"; readonly entry: RosterEntry }

type Listening = { readonly kind: "listener"; readonly key: string; readonly named: string; readonly whose: Whose; readonly every: number; readonly listener: Listener; readonly part: PartKey }

type Publishing = { readonly kind: "publish"; readonly key: string; readonly tool: ToolId; readonly named: string; readonly every: number; readonly published: Published }

type Unit = Listening | Publishing

type Held = { readonly line: PublishedLine; readonly text: string }

type Looked = { readonly kind: "looked"; readonly look: Look } | { readonly kind: "late" }

type Read = { readonly kind: "read"; readonly value: Json } | { readonly kind: "failed"; readonly error: unknown } | { readonly kind: "late" }

type Refused = { readonly call: CallName; readonly why: string }

const WORN = ["listeners", "roles"]

const wornPart = (tendy: TendyId, role: string, listener: string): PartKey => partKey([...WORN, tendy, role, listener])

export const wornParts = (doc: Doc, tendy: TendyId): readonly PartKey[] => {
  const prefix = `${partKey([...WORN, tendy])}/`
  return doc.keys().filter((part) => part.startsWith(prefix))
}

const toolUnits = (code: Registry): readonly Unit[] =>
  toolsPicked(code).flatMap((id) => {
    const tool = code.tool(id)
    if (tool === null) return []
    const whose: Whose = { kind: "tool", tool: id }
    const listening = tool.listens.map((listener): Unit => ({ kind: "listener", key: `listen:${id}:${listener.id}`, named: `${id}.${listener.id}`, whose, every: listener.every, listener, part: partKey(["listeners", id, listener.id]) }))
    const publishing = tool.publishes.map((published): Unit => ({ kind: "publish", key: `publish:${id}:${published.name}`, tool: id, named: sourceName(id, published.name), every: published.every, published }))
    return [...listening, ...publishing]
  })

const wornUnits = (code: Registry, entries: readonly RosterEntry[], machine: MachineId): readonly Listening[] =>
  entries
    .filter((entry) => entry.machine === machine)
    .flatMap((entry) =>
      (code.role(entry.role)?.listens ?? []).map((listener): Listening => ({
        kind: "listener",
        key: `listen:role:${entry.id}:${entry.role}:${listener.id}`,
        named: `${entry.role}.${listener.id}`,
        whose: { kind: "wearer", entry },
        every: listener.every,
        listener,
        part: wornPart(entry.id, entry.role, listener.id),
      })),
    )

const lateWords = (named: string): Error => new Error(`${named} ran past its ${TOOL_DEADLINE_MS / 1000} s deadline`)

const titleOf = (unit: Listening): string => (unit.whose.kind === "tool" ? unit.named : `${unit.named} looking as ${unit.whose.entry.name}`)

const toldWords = (unit: Listening, what: string, error: unknown): string =>
  unit.whose.kind === "tool" ? `The listener ${unit.named}, which runs in Home, ${what}: ${wordsOf(error)}` : `Your role's listener ${unit.named} ${what}: ${wordsOf(error)}`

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
  const { world, home, machine, registry, lookup, hands, writer, report, tell, touched } = options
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
    if (!units.has(unit.key) || failing.has(unit.key)) return
    failing.add(unit.key)
    const tendy = unit.whose.kind === "tool" ? home : unit.whose.entry.id
    void tell(tendy, toldWords(unit, what, error))
      .then((answer) => {
        if (answer.kind === "refused") report(`the listener ${titleOf(unit)} failed and its Tendy was not told`, new Error(answer.refusal.why))
      })
      .catch((error: unknown) => report(`the listener ${titleOf(unit)} failed and its Tendy was not told`, error))
  }

  const worked = (unit: Listening): void => {
    failing.delete(unit.key)
  }

  const openingOf = (unit: Listening): Opening => {
    const madeBy: MadeBy = { kind: "listener", listener: unit.listener.id }
    return unit.whose.kind === "tool" ? hands.tool(home, unit.whose.tool, madeBy) : hands.wearer(unit.whose.entry, madeBy)
  }

  const firstSeen = (unit: Listening): number => {
    const now = clock.now()
    since.set(unit.key, now)
    void writer.commit(() => new Map([[unit.part, now]])).catch((error: unknown) => report(`the listener ${titleOf(unit)} could not keep when it was first seen`, error))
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
    const looked = await within(clock, TOOL_DEADLINE_MS, runWhen(on, unit.named, unit.listener.when).then((look): Looked => ({ kind: "looked", look })), (): Looked => ({ kind: "late" }))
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
    const next = wornUnits(registry(), lookup.now().entries, machine)
    const keys = new Set(next.map((unit) => unit.key))
    const gone = [...units.values()].filter((unit) => unit.kind === "listener" && unit.whose.kind === "wearer" && !keys.has(unit.key)) as Listening[]
    const fresh = next.filter((unit) => !units.has(unit.key))
    gone.forEach((unit) => drop(unit.key))
    next.forEach((unit) => units.set(unit.key, unit))
    const now = clock.now()
    const doc = writer.doc()
    const firsts = fresh.filter((unit) => typeof doc.part(unit.part) !== "number")
    firsts.forEach((unit) => since.set(unit.key, now))
    const change = new Map<PartKey, Json | null>([...gone.map((unit) => [unit.part, null] as const), ...firsts.map((unit) => [unit.part, now] as const)])
    if (change.size > 0) void writer.commit(() => change).catch((error: unknown) => report("the listeners of the Tendies wearing roles could not keep when they started or stopped looking", error))
    fresh.forEach((unit) => arm(unit.key, lastLookOf(unit)))
  }

  const rebuild = (): void => {
    if (stopped) return
    const tools = [...units.values()].filter((unit) => unit.kind === "publish" || unit.whose.kind === "tool")
    tools.forEach((unit) => drop(unit.key))
    const built = toolUnits(registry())
    built.forEach((unit) => units.set(unit.key, unit))
    const names = new Set(built.map((unit) => unit.named))
    const dropped = [...values.keys()].filter((name) => !names.has(name))
    dropped.forEach((name) => values.delete(name))
    if (dropped.length > 0) touched()
    const now = clock.now()
    built.forEach((unit) => {
      if (unit.kind === "publish") {
        void read(unit, now).catch((error: unknown) => report(`${unit.named} failed to read`, error))
        return
      }
      arm(unit.key, lastLookOf(unit))
    })
    follow()
  }

  rebuild()
  lookup.watch(follow, life.signal)

  return {
    published: () => [...values.values()].map((held) => held.line),
    reload: rebuild,
    stop: () => {
      stopped = true
      life.abort()
      timers.forEach((handle) => clock.clearTimeout(handle))
      timers.clear()
    },
  }
}
