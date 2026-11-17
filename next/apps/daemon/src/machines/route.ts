import { PROCEDURES, type Address, type Decoder, type Json, type ProcedureName, type TendyId } from "../../../../packages/protocol/src/index"
import type { Clock, MachineId } from "../../../../packages/world/src/index"
import type { Link } from "../link/index"
import { handOf, type Handler, type Read } from "../serve/index"
import type { Host } from "./forward"
import { endedRefusal, forwarded, readOf, refusedAs } from "./forwarded"

export const KEPT_AT_HOME: readonly ProcedureName[] = [
  "settings.write",
  "tendies.settings",
  "boards.page",
  "boards.propose",
  "boards.drop",
  "boards.discard",
  "boards.lock",
  "comments.send",
  "tendies.start",
  "tendies.restore",
  "tendies.forget",
]

export type Answered = (name: ProcedureName, input: unknown, machine: MachineId, read: Read<unknown>) => Promise<Read<unknown>>

export type RouteOptions = {
  readonly host: (tendy: TendyId) => Host
  readonly link: (machine: MachineId) => Link | null
  readonly clock: Pick<Clock, "now">
  readonly answered: Answered
}

const addressOf = (name: ProcedureName, input: unknown): Address => (PROCEDURES[name].addresses as (input: unknown) => Address)(input)

const routed = (handler: Handler, { host, link, clock, answered }: RouteOptions): Handler => ({
  name: handler.name,
  opens: handler.opens,
  run: async (input, as, signal) => {
    const address = addressOf(handler.name, input)
    if (address.kind !== "tendy") return handler.run(input, as, signal)
    const at = host(address.tendy)
    if (at.kind === "here") return handler.run(input, as, signal)
    if (at.kind === "ended") return refusedAs(handler.name, endedRefusal(at.name, at.machine))
    const sent = await forwarded(link(at.machine), at.machine, handler.name, input as Json, handOf(as), signal, readOf(PROCEDURES[handler.name].answer as Decoder<unknown>), clock)
    if (sent.kind !== "answered") return refusedAs(handler.name, sent.refusal)
    return answered(handler.name, input, at.machine, sent.value)
  },
})

export const route = (handlers: readonly Handler[], options: RouteOptions): readonly Handler[] => handlers.map((handler) => (KEPT_AT_HOME.includes(handler.name) ? handler : routed(handler, options)))
