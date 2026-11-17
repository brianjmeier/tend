import { decodeWith, HOME_MACHINE, PROCEDURES, type Decoder, type Hand, type Json, type ProcedureName, type TendyId } from "../../../../packages/protocol/src/index"
import { farEnds } from "../../../../packages/pipe/src/far"
import type { MachineId, World } from "../../../../packages/world/src/index"
import { farLink, type Link, type LinkCredential, type Served } from "../link/index"
import type { Report } from "../scope/task"
import { doorOf, type Caller, type Handler } from "../serve/index"
import type { Pulse } from "../serve/pulse"

export type Procedure = (by: Hand, input: Json, signal: AbortSignal) => ReturnType<Served["call"]>

type Answered = ReturnType<Served["call"]>

const failed = (why: string): Answered => Promise.resolve({ kind: "failed", why })

export const callerOf = (by: Hand): Caller | null => {
  if (by.kind === "person") return { kind: "app" }
  return by.kind === "machine" ? null : { kind: "runtime", hand: by }
}

export type RunsOn = (tendy: TendyId) => readonly MachineId[]

const unbelieved = (by: Hand, from: MachineId, runsOn: RunsOn): string | null => {
  if (by.kind !== "tendy") return null
  const others = runsOn(by.tendy).filter((on) => on !== from)
  return others.length === 0 ? null : `${from} spoke in the hand of ${by.tendy}, which runs on ${others.join(" and ")}: a Tendy's hand is believed only from the machine that hosts it`
}

const answering = async (handler: Handler, as: Caller, input: Json, signal: AbortSignal): Answered => {
  const read = decodeWith(PROCEDURES[handler.name].input as Decoder<unknown>, input)
  if (read.kind === "refused") return { kind: "failed", why: `${handler.name} was sent something it does not read: ${read.why}` }
  return { kind: "answered", value: (await handler.run(read.value, as, signal)) as unknown as Json }
}

export const farServed = (procedures: Readonly<Record<string, Procedure>>, socket: readonly Handler[], frames: Served["frames"], runsOn: RunsOn): Served => ({
  call: (by, procedure, input, signal, from) => {
    const own = Object.hasOwn(procedures, procedure) ? procedures[procedure] : undefined
    if (own !== undefined) return own(by.kind === "person" ? by : { kind: "machine", machine: from }, input, signal)
    const unserved = (): Answered => failed(`this machine serves no ${procedure} over its link: it serves ${Object.keys(procedures).join(", ")} and its socket's own procedures`)
    const as = callerOf(by)
    if (as === null) return socket.some((handler) => handler.name === procedure) ? failed(`this machine serves no ${procedure as ProcedureName} over its link in a machine's own hand: a procedure runs here in the person's hand, a Tendy's or Tend's`) : unserved()
    const door = doorOf(socket, procedure, as)
    if (door.kind === "none") return unserved()
    if (door.kind === "closed") return failed(door.why)
    const doubted = unbelieved(by, from, runsOn)
    return doubted === null ? answering(door.handler, as, input, signal) : failed(doubted)
  },
  frames,
})

export const onceStarted = (served: Served, started: () => boolean): Served => ({
  call: (by, procedure, input, signal, from) => (started() ? served.call(by, procedure, input, signal, from) : failed(`${procedure} did not run: this machine's daemon has not finished starting, so it answers nothing over its link yet`)),
  frames: served.frames,
})

export const ticksOf = (pulse: Pick<Pulse, "after">): Served["frames"] =>
  async function* (from, signal) {
    let seen = from
    let at = await pulse.after(seen, signal)
    while (at !== null) {
      yield { revision: at, body: null }
      seen = at
      at = await pulse.after(seen, signal)
    }
  }

export type FarSide = { readonly machine: MachineId; readonly credential: LinkCredential | null; readonly socket: string; readonly served: Served }

export type Serving = { readonly kind: "serving"; readonly link: Link } | { readonly kind: "not-serving"; readonly why: string } | { readonly kind: "refused"; readonly why: string }

export const serveFar = async (side: FarSide, world: Pick<World, "sockets" | "clock" | "ids">, report: Report, life: AbortSignal): Promise<Serving> => {
  if (side.machine === HOME_MACHINE) return { kind: "not-serving", why: "Home serves no far ends: other machines are reached from Home, never the other way" }
  if (side.credential === null) return { kind: "not-serving", why: `${side.machine} was handed no link credential when it started, so it serves no far ends` }
  const ends = await farEnds(world, side.socket)
  if (ends.kind !== "serving") return ends
  life.addEventListener("abort", () => { void ends.close().catch((error: unknown) => report(`the far ends on ${side.socket} would not close`, error)) }, { once: true })
  const linked = farLink(ends.ends, HOME_MACHINE as MachineId, side.credential, side.served, world, report, life)
  void linked.served.catch((error: unknown) => report(`serving the link from Home on ${side.socket} failed`, error))
  return { kind: "serving", link: linked.link }
}
