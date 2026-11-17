import { decodeWith, PROCEDURES, type Address, type Addressing, type Decoder, type Hand, type Json, type KeptName, type MachineReason, type ProcedureName, type Refusal, type TendyId } from "../../../../packages/protocol/src/index"
import { refusal } from "../../../../packages/tend/src/answers"
import type { Clock, Ids, MachineId } from "../../../../packages/world/src/index"
import type { Link } from "../link/index"
import { doorOf, handOf, type Caller, type Handler, type Read } from "../serve/index"
import { callerOf } from "./far"
import type { Host } from "./forward"
import { endedRefusal, forwarded, readOf, refusedAs } from "./forwarded"
import type { KeptByTendy } from "./listings"
import type { AskAgain, Asked, Keeping, Tried, Waits } from "./waiting"

const STARTED_FROM_HOME: readonly ProcedureName[] = ["tendies.start", "tendies.restore", "tendies.forget"]

export type Answered = (name: ProcedureName, input: unknown, machine: MachineId, read: Read<unknown>) => Promise<Read<unknown>>

export type RouteOptions = {
  readonly machine: MachineId
  readonly host: (tendy: TendyId) => Host
  readonly keeps: (what: KeptByTendy, id: string) => MachineId | null
  readonly root: () => TendyId | null
  readonly link: (machine: MachineId) => Link | null
  readonly clock: Pick<Clock, "now">
  readonly ids: Ids
  readonly answered: Answered
  readonly waits: Pick<Waits, "holds" | "keep">
}

type Resolved = { readonly kind: "address"; readonly address: Address } | { readonly kind: "unheard"; readonly why: string }

const addressOf = (name: ProcedureName, input: unknown, root: () => TendyId | null): Resolved => {
  const asked = (PROCEDURES[name].addresses as (input: unknown) => Addressing)(input)
  if (asked.kind !== "root") return { kind: "address", address: asked }
  const tendy = root()
  if (tendy === null) return { kind: "unheard", why: `${name} is about Home's board, and this daemon has not yet heard from Home which Tendy is Home's: ask again once the link to Home has listed it` }
  return { kind: "address", address: { kind: "tendy", tendy } }
}

type KeptAddress = { readonly kind: "kept"; readonly what: KeptByTendy; readonly id: string }

const isKeptByTendy = (address: Address): address is KeptAddress => address.kind === "kept" && (address.what === "ask" || address.what === "thread")

type Target = { readonly kind: "here" } | { readonly kind: "refused"; readonly refusal: Refusal } | { readonly kind: "away"; readonly machine: MachineId; readonly booked: boolean; readonly about: Address }

const HERE: Target = { kind: "here" }

const targetOf = (name: ProcedureName, input: unknown, options: RouteOptions): Target => {
  const resolved = addressOf(name, input, options.root)
  if (resolved.kind === "unheard") return { kind: "refused", refusal: refusal({ kind: "unknown", closest: [] }, resolved.why) }
  const address = resolved.address
  if (isKeptByTendy(address)) {
    const keeper = options.keeps(address.what, address.id)
    return keeper === null || keeper === options.machine ? HERE : { kind: "away", machine: keeper, booked: false, about: address }
  }
  if (address.kind !== "tendy") return HERE
  const at = options.host(address.tendy)
  if (at.kind === "here") return HERE
  if (at.kind === "ended") return { kind: "refused", refusal: endedRefusal(at.name, at.machine) }
  return { kind: "away", machine: at.machine, booked: true, about: address }
}

const UNANSWERED: readonly MachineReason["kind"][] = ["unreachable", "signedOut", "deadline"]

const unanswered = (refusing: Refusal): boolean => refusing.kind.kind === "machine" && UNANSWERED.includes(refusing.kind.fault.reason.kind)

const answeredAs = (name: ProcedureName, refusing: Refusal): Tried => ({ kind: "answered", read: refusedAs(name, refusing) })

const tried = async (handler: Handler, target: Target, id: string, input: unknown, as: Caller, signal: AbortSignal, options: RouteOptions): Promise<Tried> => {
  if (target.kind === "here") return { kind: "answered", read: await handler.run(input, as, signal) }
  if (target.kind === "refused") return answeredAs(handler.name, target.refusal)
  const reached = options.link(target.machine)
  const sent = await forwarded(reached, target.machine, id, handler.name, input as Json, handOf(as), signal, readOf(PROCEDURES[handler.name].answer as Decoder<unknown>), options.clock)
  if (sent.kind === "answered") return { kind: "answered", read: target.booked ? await options.answered(handler.name, input, target.machine, sent.value) : sent.value }
  return reached !== null && unanswered(sent.refusal) ? { kind: "silent", refusal: sent.refusal } : answeredAs(handler.name, sent.refusal)
}

type KeptIn = Keeping | { readonly kind: "unwritten"; readonly why: string }

const keptIn = async (call: Asked, options: RouteOptions): Promise<KeptIn> => {
  try {
    return await options.waits.keep(call)
  } catch (error) {
    return { kind: "unwritten", why: String(error) }
  }
}

const kept = async (name: KeptName, id: string, input: unknown, as: Caller, machine: MachineId, about: Address, options: RouteOptions): Promise<Read<unknown>> => {
  const keeping = await keptIn({ id, procedure: name, about, input: input as Json, hand: handOf(as), machine }, options)
  if (keeping.kind === "unwritten") return refusedAs(name, refusal("unreachable", `the link to ${machine} gave no answer, and this daemon's state document did not keep ${name} to ask again: ${keeping.why}`))
  if (keeping.kind === "full") return refusedAs(name, refusal("unreachable", `the link to ${machine} gave no answer, and ${keeping.waiting} calls already wait for ${machine}, as many as this daemon keeps for one machine, so ${name} is not kept`))
  return { kind: "waits", id, machine }
}

const waitsAlready = (machine: MachineId, options: RouteOptions): boolean => {
  const reached = options.link(machine)
  return reached !== null && (options.waits.holds(machine) || reached.state().kind !== "connected")
}

const keptOrTried = async (handler: Handler, input: unknown, as: Caller, signal: AbortSignal, options: RouteOptions): Promise<Read<unknown>> => {
  const name = handler.name as KeptName
  const target = targetOf(name, input, options)
  const id = options.ids.mint()
  if (target.kind === "away" && waitsAlready(target.machine, options)) return kept(name, id, input, as, target.machine, target.about, options)
  const answer = await tried(handler, target, id, input, as, signal, options)
  if (answer.kind === "answered") return answer.read
  return target.kind === "away" ? kept(name, id, input, as, target.machine, target.about, options) : refusedAs(name, answer.refusal)
}

const routed = (handler: Handler, options: RouteOptions): Handler => ({
  name: handler.name,
  opens: handler.opens,
  run: async (input, as, signal) => {
    if (PROCEDURES[handler.name].silent === "kept") return keptOrTried(handler, input, as, signal, options)
    const answer = await tried(handler, targetOf(handler.name, input, options), options.ids.mint(), input, as, signal, options)
    return answer.kind === "answered" ? answer.read : refusedAs(handler.name, answer.refusal)
  },
})

export const askedAgain =
  (handlers: readonly Handler[], options: RouteOptions): AskAgain =>
  async (call, signal) => {
    const as = callerOf(call.hand)
    const door = doorOf(handlers, call.procedure, as)
    if (door.kind !== "open") return answeredAs(call.procedure, refusal("invalid", `${call.procedure} is not asked again here in the hand of ${call.hand.kind}`))
    const read = decodeWith(PROCEDURES[call.procedure].input as Decoder<unknown>, call.input)
    if (read.kind === "refused") return answeredAs(call.procedure, refusal("invalid", `${call.procedure} was kept with something it no longer reads: ${read.why}`))
    return tried(door.handler, targetOf(call.procedure, read.value, options), call.id, read.value, as, signal, options)
  }

const routedHere = (handler: Handler, options: RouteOptions): Handler => (STARTED_FROM_HOME.includes(handler.name) ? handler : routed(handler, options))

export const route = (handlers: readonly Handler[], options: RouteOptions): readonly Handler[] => handlers.map((handler) => routedHere(handler, options))

type Peers = {
  readonly machine: MachineId
  readonly hosts: (tendy: TendyId) => boolean
  readonly root: () => TendyId | null
}

export type PeerOptions = Peers & {
  readonly keptFor: (what: KeptByTendy, id: string) => TendyId | null
}

const PEER_FORWARDS = "a peer forwards only what is about a Tendy this machine hosts"

const aboutRefusal = (name: string, about: TendyId, by: Hand, { machine, hosts, root }: Peers): string | null => {
  if (name === "settings.write" && about === root() && by.kind !== "tendy") return `${machine} answers no ${name} about its own root from a peer: what is this machine's own is asked on this machine`
  return hosts(about) ? null : `${machine} hosts no Tendy ${about}, so it answers no ${name} about it from a peer: ${PEER_FORWARDS}`
}

const aboutOf = (address: Address, keptFor: PeerOptions["keptFor"]): TendyId | null => {
  if (address.kind === "tendy") return address.tendy
  return isKeptByTendy(address) ? keptFor(address.what, address.id) : null
}

const peerRefusal = (name: ProcedureName, input: unknown, by: Hand, options: PeerOptions): string | null => {
  const { machine, keptFor } = options
  const resolved = addressOf(name, input, options.root)
  if (resolved.kind === "unheard") return resolved.why
  const address = resolved.address
  const about = aboutOf(address, keptFor)
  if (about !== null) return aboutRefusal(name, about, by, options)
  if (isKeptByTendy(address)) return `${machine} keeps no ${address.what} ${address.id}, so it answers no ${name} about it from a peer: ${PEER_FORWARDS}`
  return `${machine} answers no ${name} from a peer: it is about ${address.kind === "kept" ? `a kept ${address.what}` : `the ${address.kind}`}, and ${PEER_FORWARDS}`
}

export const forPeers = (handlers: readonly Handler[], options: PeerOptions): readonly Handler[] =>
  handlers.map((handler) => ({
    name: handler.name,
    opens: handler.opens,
    run: async (input, as, signal) => {
      const why = peerRefusal(handler.name, input, handOf(as), options)
      return why === null ? handler.run(input, as, signal) : refusedAs(handler.name, refusal("denied", why))
    },
  }))
