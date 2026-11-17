import { decodeWith, HOME_MACHINE, PROCEDURES, type Decoder, type Hand, type Json, type ProcedureName } from "../../../../packages/protocol/src/index"
import { farEnds } from "../../../../packages/pipe/src/far"
import type { MachineId, World } from "../../../../packages/world/src/index"
import { farLink, type Link, type LinkCredential, type Served, type ToHome } from "../link/index"
import type { Report } from "../scope/task"
import { unopened, type Caller, type Handler } from "../serve/index"
import type { Pulse } from "../serve/pulse"

export type Procedure = (by: Hand, input: Json, signal: AbortSignal) => ReturnType<Served["call"]>

type Answered = ReturnType<Served["call"]>

const failed = (why: string): Answered => Promise.resolve({ kind: "failed", why })

const callerOf = (by: Hand): Caller | null => {
  if (by.kind === "person") return { kind: "app" }
  return by.kind === "tendy" ? { kind: "tendy", tendy: by.tendy } : null
}

const answering = async (handler: Handler, as: Caller, input: Json, signal: AbortSignal): Answered => {
  const closed = unopened(handler, as)
  if (closed !== null) return { kind: "failed", why: closed }
  const read = decodeWith(PROCEDURES[handler.name].input as Decoder<unknown>, input)
  if (read.kind === "refused") return { kind: "failed", why: `${handler.name} was sent something it does not read: ${read.why}` }
  return { kind: "answered", value: (await handler.run(read.value, as, signal)) as unknown as Json }
}

export const farServed = (procedures: Readonly<Record<string, Procedure>>, socket: readonly Handler[], frames: Served["frames"]): Served => {
  const handlers = new Map<string, Handler>(socket.map((handler) => [handler.name, handler]))
  return {
    call: (by, procedure, input, signal, from) => {
      const own = Object.hasOwn(procedures, procedure) ? procedures[procedure] : undefined
      if (own !== undefined) return own(by.kind === "person" ? by : { kind: "machine", machine: from }, input, signal)
      const handler = handlers.get(procedure)
      if (handler === undefined) return failed(`this machine serves no ${procedure} over its link: it serves ${Object.keys(procedures).join(", ")} and its socket's own procedures`)
      const as = callerOf(by)
      if (as === null) return failed(`this machine serves no ${procedure as ProcedureName} over its link in a machine's own hand: a procedure runs here as the person or as a Tendy`)
      return answering(handler, as, input, signal)
    },
    frames,
  }
}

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

export type Serving = { readonly kind: "serving"; readonly home: ToHome; readonly link: Link } | { readonly kind: "not-serving"; readonly why: string } | { readonly kind: "refused"; readonly why: string }

export const serveFar = async (side: FarSide, world: Pick<World, "sockets" | "clock" | "ids">, report: Report, life: AbortSignal): Promise<Serving> => {
  if (side.machine === HOME_MACHINE) return { kind: "not-serving", why: "Home serves no far ends: other machines are reached from Home, never the other way" }
  if (side.credential === null) return { kind: "not-serving", why: `${side.machine} was handed no link credential when it started, so it serves no far ends` }
  const ends = await farEnds(world, side.socket)
  if (ends.kind !== "serving") return ends
  life.addEventListener("abort", () => { void ends.close().catch((error: unknown) => report(`the far ends on ${side.socket} would not close`, error)) }, { once: true })
  const linked = farLink(ends.ends, HOME_MACHINE as MachineId, side.credential, side.served, world, report, life)
  void linked.served.catch((error: unknown) => report(`serving the link from Home on ${side.socket} failed`, error))
  return { kind: "serving", home: linked.home, link: linked.link }
}
