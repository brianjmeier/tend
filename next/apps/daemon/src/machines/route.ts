import { HOME_MACHINE, PROCEDURES, type Address, type Decoder, type Json, type ProcedureName, type TendyId } from "../../../../packages/protocol/src/index"
import { refusal } from "../../../../packages/tend/src/answers"
import type { Clock, MachineId } from "../../../../packages/world/src/index"
import type { Link } from "../link/index"
import { handOf, type Caller, type Handler, type Read } from "../serve/index"
import type { Host } from "./forward"
import { endedRefusal, forwarded, readOf, refusedAs, type Sent } from "./forwarded"
import type { KeptByTendy } from "./listings"

export const ANSWERED_AT_HOME: readonly ProcedureName[] = [
  "boards.page",
  "boards.propose",
  "boards.drop",
  "boards.discard",
  "boards.lock",
  "comments.send",
]

export const STARTED_FROM_HOME: readonly ProcedureName[] = ["tendies.start", "tendies.restore", "tendies.forget"]

export const KEPT_AT_HOME: readonly ProcedureName[] = [...ANSWERED_AT_HOME, ...STARTED_FROM_HOME]

const HOME = HOME_MACHINE as MachineId

export type Answered = (name: ProcedureName, input: unknown, machine: MachineId, read: Read<unknown>) => Promise<Read<unknown>>

export type RouteOptions = {
  readonly machine: MachineId
  readonly host: (tendy: TendyId) => Host
  readonly keeps: (what: KeptByTendy, id: string) => MachineId | null
  readonly link: (machine: MachineId) => Link | null
  readonly clock: Pick<Clock, "now">
  readonly answered: Answered
}

const addressOf = (name: ProcedureName, input: unknown): Address => (PROCEDURES[name].addresses as (input: unknown) => Address)(input)

type KeptAddress = { readonly kind: "kept"; readonly what: KeptByTendy; readonly id: string }

const isKeptByTendy = (address: Address): address is KeptAddress => address.kind === "kept" && (address.what === "ask" || address.what === "thread")

const sentTo = (to: MachineId, handler: Handler, input: unknown, as: Caller, signal: AbortSignal, { link, clock }: RouteOptions): Promise<Sent<Read<unknown>>> =>
  forwarded(link(to), to, handler.name, input as Json, handOf(as), signal, readOf(PROCEDURES[handler.name].answer as Decoder<unknown>), clock)

const routed = (handler: Handler, options: RouteOptions): Handler => ({
  name: handler.name,
  opens: handler.opens,
  run: async (input, as, signal) => {
    const address = addressOf(handler.name, input)
    if (isKeptByTendy(address)) {
      const keeper = options.keeps(address.what, address.id)
      if (keeper === null || keeper === options.machine) return handler.run(input, as, signal)
      const sent = await sentTo(keeper, handler, input, as, signal, options)
      return sent.kind === "answered" ? sent.value : refusedAs(handler.name, sent.refusal)
    }
    if (address.kind !== "tendy") return handler.run(input, as, signal)
    const at = options.host(address.tendy)
    if (at.kind === "here") return handler.run(input, as, signal)
    if (at.kind === "ended") return refusedAs(handler.name, endedRefusal(at.name, at.machine))
    const sent = await sentTo(at.machine, handler, input, as, signal, options)
    return sent.kind === "answered" ? options.answered(handler.name, input, at.machine, sent.value) : refusedAs(handler.name, sent.refusal)
  },
})

const atHome = (handler: Handler, options: RouteOptions): Handler => ({
  name: handler.name,
  opens: handler.opens,
  run: async (input, as, signal) => {
    const sent = await sentTo(HOME, handler, input, as, signal, options)
    return sent.kind === "answered" ? sent.value : refusedAs(handler.name, sent.refusal)
  },
})

const routedHere = (handler: Handler, options: RouteOptions): Handler => {
  if (STARTED_FROM_HOME.includes(handler.name)) return handler
  if (ANSWERED_AT_HOME.includes(handler.name)) return options.machine === HOME ? handler : atHome(handler, options)
  return routed(handler, options)
}

export const route = (handlers: readonly Handler[], options: RouteOptions): readonly Handler[] => handlers.map((handler) => routedHere(handler, options))

export type PeerOptions = {
  readonly machine: MachineId
  readonly hosts: (tendy: TendyId) => boolean
  readonly root: TendyId
  readonly keptFor: (what: KeptByTendy, id: string) => TendyId | null
}

const PEER_FORWARDS = "a peer forwards only what is about a Tendy this machine hosts"

const aboutOf = (address: Address, keptFor: PeerOptions["keptFor"]): TendyId | null => {
  if (address.kind === "tendy") return address.tendy
  return isKeptByTendy(address) ? keptFor(address.what, address.id) : null
}

const peerRefusal = (name: ProcedureName, input: unknown, { machine, hosts, root, keptFor }: PeerOptions): string | null => {
  const address = addressOf(name, input)
  const about = aboutOf(address, keptFor)
  if (about === root) return `${machine} answers no ${name} about its own root from a peer: what is this machine's own is asked on this machine`
  if (ANSWERED_AT_HOME.includes(name)) return machine === HOME ? null : `${machine} answers no ${name} from a peer: Home answers it, and ${PEER_FORWARDS}`
  if (about !== null && hosts(about)) return null
  if (about !== null) return `${machine} hosts no Tendy ${about}, so it answers no ${name} about it from a peer: ${PEER_FORWARDS}`
  if (isKeptByTendy(address)) return `${machine} keeps no ${address.what} ${address.id}, so it answers no ${name} about it from a peer: ${PEER_FORWARDS}`
  return `${machine} answers no ${name} from a peer: it is about ${address.kind === "kept" ? `a kept ${address.what}` : `the ${address.kind}`}, and ${PEER_FORWARDS}`
}

export const forPeers = (handlers: readonly Handler[], options: PeerOptions): readonly Handler[] =>
  handlers.map((handler) => ({
    name: handler.name,
    opens: handler.opens,
    run: async (input, as, signal) => {
      const why = peerRefusal(handler.name, input, options)
      return why === null ? handler.run(input, as, signal) : refusedAs(handler.name, refusal("denied", why))
    },
  }))
