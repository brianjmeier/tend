import type { Json, Published as PublishedLine, TendyId } from "../../../../packages/protocol/src/index"
import type { Listener, Published } from "../../../../packages/tend/src/declare"
import { sourceName, type ToolId } from "../../../../packages/tend/src/ids"
import type { MadeBy } from "../../../../packages/tend/src/ports"
import { runThen, runWhen, TOOL_DEADLINE_MS, withTend, type Look, type Opening } from "../../../../packages/tend/src/tend"
import { within, type World } from "../../../../packages/world/src/index"
import { toolsPicked, type Registry } from "../registry/index"
import { partKey } from "../runtime/stores"
import type { Report } from "../scope/task"
import type { PartKey, Writer } from "../state/index"

export type ListenersOptions = {
  readonly world: World
  readonly home: TendyId
  readonly registry: () => Registry
  readonly hand: (garden: TendyId, tool: ToolId, madeBy: MadeBy) => Opening
  readonly writer: Writer
  readonly report: Report
  readonly touched: () => void
}

export type Listeners = {
  published(): readonly PublishedLine[]
  reload(): void
  stop(): void
}

type Listening = { readonly kind: "listener"; readonly key: string; readonly tool: ToolId; readonly named: string; readonly every: number; readonly listener: Listener; readonly part: PartKey }

type Publishing = { readonly kind: "publish"; readonly key: string; readonly tool: ToolId; readonly named: string; readonly every: number; readonly published: Published }

type Unit = Listening | Publishing

type Held = { readonly line: PublishedLine; readonly text: string }

type Looked = { readonly kind: "looked"; readonly look: Look } | { readonly kind: "late" }

type Read = { readonly kind: "read"; readonly value: Json } | { readonly kind: "failed"; readonly error: unknown } | { readonly kind: "late" }

const unitsOf = (code: Registry): readonly Unit[] =>
  toolsPicked(code).flatMap((id) => {
    const tool = code.tool(id)
    if (tool === null) return []
    const listening = tool.listens.map((listener): Unit => ({ kind: "listener", key: `listen:${id}:${listener.id}`, tool: id, named: `${id}.${listener.id}`, every: listener.every, listener, part: partKey(["listeners", id, listener.id]) }))
    const publishing = tool.publishes.map((published): Unit => ({ kind: "publish", key: `publish:${id}:${published.name}`, tool: id, named: sourceName(id, published.name), every: published.every, published }))
    return [...listening, ...publishing]
  })

const lateWords = (named: string): Error => new Error(`${named} ran past its ${TOOL_DEADLINE_MS / 1000} s deadline`)

export const listeners = (options: ListenersOptions): Listeners => {
  const { world, home, registry, hand, writer, report, touched } = options
  const clock = world.clock
  const units = new Map<string, Unit>()
  const timers = new Map<string, unknown>()
  const since = new Map<string, number>()
  const running = new Set<string>()
  const values = new Map<string, Held>()
  let stopped = false

  const firstSeen = (unit: Listening): number => {
    const now = clock.now()
    since.set(unit.key, now)
    void writer.commit(() => new Map([[unit.part, now]])).catch((error: unknown) => report(`the listener ${unit.named} could not keep when it was first seen`, error))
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
      clock.setTimeout(() => fire(unit, due), due - clock.now()),
    )
  }

  const fire = (unit: Unit, due: number): void => {
    timers.delete(unit.key)
    const last = due + Math.floor((clock.now() - due) / unit.every) * unit.every
    if (unit.kind === "publish") {
      void Promise.resolve()
        .then(() => read(unit, last))
        .catch((error: unknown) => report(`${unit.named} failed to read`, error))
      return
    }
    void Promise.resolve()
      .then(() => look(unit, last))
      .catch((error: unknown) => {
        report(`the listener ${unit.named} did not look`, error)
        arm(unit.key, last)
      })
  }

  const look = async (unit: Listening, last: number): Promise<void> => {
    await writer.commit(() => new Map([[unit.part, last]]))
    if (running.has(unit.key)) {
      arm(unit.key, last)
      return
    }
    const on = hand(home, unit.tool, { kind: "listener", listener: unit.listener.id })
    const looked = await within(clock, TOOL_DEADLINE_MS, runWhen(on, unit.named, unit.listener.when).then((look): Looked => ({ kind: "looked", look })), (): Looked => ({ kind: "late" }))
    if (looked.kind === "late") report(`the listener ${unit.named} did not answer when it looked, so nothing ran`, lateWords(unit.named))
    if (looked.kind === "looked" && looked.look.kind === "crashed") report(`the listener ${unit.named} crashed`, new Error(looked.look.words))
    if (looked.kind === "looked" && looked.look.kind === "seen") {
      const seen = looked.look.seen
      running.add(unit.key)
      void runThen(on, unit.named, (tend) => unit.listener.then(tend, seen))
        .then((outcome) => {
          if (outcome.kind === "crashed") report(`the listener ${unit.named} crashed`, new Error(outcome.words))
        })
        .finally(() => running.delete(unit.key))
        .catch((error: unknown) => report(`the listener ${unit.named} failed after it ran`, error))
    }
    arm(unit.key, last)
  }

  const keep = (name: string, value: Json): void => {
    const text = JSON.stringify(value)
    const changed = values.get(name)?.text !== text
    values.set(name, { line: { name, value, at: new Date(clock.now()).toISOString() }, text })
    if (changed) touched()
  }

  const read = async (unit: Publishing, last: number): Promise<void> => {
    const reading = withTend(hand(home, unit.tool, { kind: "caller" }), (tend) => unit.published.read(tend)).then(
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

  const rebuild = (): void => {
    if (stopped) return
    timers.forEach((handle) => clock.clearTimeout(handle))
    timers.clear()
    units.clear()
    unitsOf(registry()).forEach((unit) => units.set(unit.key, unit))
    const names = new Set([...units.values()].map((unit) => unit.named))
    const dropped = [...values.keys()].filter((name) => !names.has(name))
    dropped.forEach((name) => values.delete(name))
    if (dropped.length > 0) touched()
    const now = clock.now()
    units.forEach((unit) => {
      if (unit.kind === "publish") {
        void read(unit, now).catch((error: unknown) => report(`${unit.named} failed to read`, error))
        return
      }
      arm(unit.key, lastLookOf(unit))
    })
  }

  rebuild()

  return {
    published: () => [...values.values()].map((held) => held.line),
    reload: rebuild,
    stop: () => {
      stopped = true
      timers.forEach((handle) => clock.clearTimeout(handle))
      timers.clear()
    },
  }
}
