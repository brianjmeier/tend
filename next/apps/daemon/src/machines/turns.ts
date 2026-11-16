import { decodeWith, hand, nullable, refusal as refusalCodec, struct, TendyId, type Hand, type Json, type Refusal } from "../../../../packages/protocol/src/index"
import type { TendyTurnEvent, TurnEvents } from "../../../../packages/programs/src/index"
import type { Clock, MachineId } from "../../../../packages/world/src/index"
import type { GateTurns } from "../gate/index"
import type { Link } from "../link/index"
import type { Report } from "../scope/task"
import type { Procedure } from "./far"
import { endedRefusal, forwarded } from "./forwarded"
import type { Host } from "./forward"

export const TURNS_STOP = "turns.stop"

export type StopCall = { readonly tendy: TendyId; readonly by: Hand }

const stopCall = struct<StopCall>({ tendy: TendyId, by: hand })

const stopAnswer = nullable(refusalCodec)

export type HomeTurns = GateTurns & {
  spoken(tendy: TendyId, count: number): Promise<void>
}

export type HomeTurnsOptions = {
  readonly own: GateTurns
  readonly host: (tendy: TendyId) => Host
  readonly link: (machine: MachineId) => Link | null
  readonly clock: Pick<Clock, "now">
  readonly signal: AbortSignal
}

type Item = { readonly heard: TendyTurnEvent; readonly taken: () => void }

type Told = { readonly count: number; readonly heard: Promise<void> }

const untaken = (): void => {}

export const homeTurns = (options: HomeTurnsOptions): HomeTurns => {
  const { own, host, link, clock, signal } = options
  const hearers = new Set<(item: Item) => void>()
  const told = new Map<TendyId, Told>()

  const subscribe = (until: AbortSignal): AsyncIterable<TendyTurnEvent> => {
    const inbox: Item[] = []
    const wakes: (() => void)[] = []
    const ended: { failed: { readonly error: unknown } | null } = { failed: null }
    const wake = (): void => {
      for (const woken of wakes.splice(0)) woken()
    }
    const put = (item: Item): void => {
      inbox.push(item)
      wake()
    }
    const close = (): void => {
      hearers.delete(put)
      for (const item of inbox.splice(0)) item.taken()
      wake()
    }
    const theirs = own.subscribe(until)
    if (until.aborted) close()
    else hearers.add(put)
    until.addEventListener("abort", close, { once: true })
    const pump = async (): Promise<void> => {
      for await (const heard of theirs) put({ heard, taken: untaken })
    }
    void pump().catch((error: unknown) => {
      ended.failed = { error }
      wake()
    })
    return (async function* () {
      try {
        while (!until.aborted) {
          const item = inbox.shift()
          if (item === undefined && ended.failed !== null) throw ended.failed.error
          if (item === undefined) await new Promise<void>((resolve) => { wakes.push(resolve) })
          else {
            try {
              yield item.heard
            } finally {
              item.taken()
            }
          }
        }
      } finally {
        close()
      }
    })()
  }

  const spoken = (tendy: TendyId, count: number): Promise<void> => {
    const was = told.get(tendy)
    if (was !== undefined && was.count === count) return was.heard
    const heard: TendyTurnEvent = { tendy, event: { kind: "person-said" } }
    const all = Promise.all([...hearers].map((put) => new Promise<void>((taken) => { put({ heard, taken }) }))).then(() => undefined)
    told.set(tendy, { count, heard: all })
    return all
  }

  const stop = async (tendy: TendyId, by: Hand): Promise<Refusal | null> => {
    const on = host(tendy)
    if (on.kind === "here") return own.stop(tendy, by)
    if (on.kind === "ended") return endedRefusal(on.name, on.machine)
    const sent = await forwarded(link(on.machine), on.machine, TURNS_STOP, { tendy, by } as unknown as Json, by, signal, stopAnswer, clock)
    return sent.kind === "answered" ? sent.value : sent.refusal
  }

  return { subscribe, stop, spoken }
}

export const turnsOverLink = (own: Pick<TurnEvents, "stop">): Readonly<Record<string, Procedure>> => ({
  [TURNS_STOP]: async (_by, input) => {
    const read = decodeWith(stopCall, input)
    if (read.kind === "refused") return { kind: "failed", why: `${TURNS_STOP} was sent something it does not read: ${read.why}` }
    return { kind: "answered", value: (await own.stop(read.value.tendy, read.value.by)) as unknown as Json }
  },
})

export const spokenHere = (own: Pick<TurnEvents, "subscribe">, report: Report, life: AbortSignal): ((tendy: TendyId) => number) => {
  const counts = new Map<TendyId, number>()
  const heard = own.subscribe(life)
  const counting = async (): Promise<void> => {
    for await (const { tendy, event } of heard) if (event.kind === "person-said") counts.set(tendy, (counts.get(tendy) ?? 0) + 1)
  }
  void counting().catch((error: unknown) => report("counting the person's words to each Tendy, which Home hears with each of its calls", error))
  return (tendy) => counts.get(tendy) ?? 0
}
