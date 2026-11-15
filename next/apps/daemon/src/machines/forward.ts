import {
  answer as answerCodec,
  closest,
  decodeWith,
  list,
  machineFaultWords,
  PROCEDURES,
  RoleId,
  struct,
  tendyStart,
  text,
  union,
  words,
  type Answer,
  type AnswerOf,
  type Decoder,
  type Hand,
  type InputOf,
  type Json,
  type MachineFault,
  type MachineReason,
  type ProcedureName,
  type Refusal,
  type TendyId,
  type TendyStart,
} from "../../../../packages/protocol/src/index"
import { refusal, refused } from "../../../../packages/tend/src/answers"
import type { Clock, MachineId } from "../../../../packages/world/src/index"
import type { Link } from "../link/index"
import { reading, type Handler, type Read, type ReadError } from "../serve/index"
import type { Procedure } from "./far"

export const TENDY_VERBS = [
  "tendies.say",
  "tendies.transcript",
  "tendies.state",
  "tendies.end",
  "tendies.stop",
  "tendies.resume",
  "tendies.pin",
  "tendies.unpin",
  "tendies.supervise",
  "tendies.rename",
  "tendies.startOver",
  "tendies.takeRole",
  "tendies.adopt",
  "tendies.hosting",
  "tendies.settings",
  "settings.write",
] as const

export type TendyVerb = (typeof TENDY_VERBS)[number]

export type Verb<N extends ProcedureName> = (input: InputOf<N>, by: Hand, signal: AbortSignal) => Promise<Read<AnswerOf<N>>>

export type Verbs = { readonly [N in TendyVerb]: Verb<N> }

export const FAR_START = "tendies.startFromHome"

export type FarStart = { readonly start: TendyStart; readonly supervisors: readonly RoleId[] }

export const farStart = struct<FarStart>({ start: tendyStart, supervisors: list(RoleId) })

export type Host = { readonly kind: "here" } | { readonly kind: "away"; readonly machine: MachineId } | { readonly kind: "ended"; readonly machine: MachineId; readonly name: string }

export type Prepared = { readonly kind: "ready"; readonly supervisors: readonly RoleId[] } | { readonly kind: "refused"; readonly refusal: Refusal }

export type RouterOptions = {
  readonly machine: MachineId
  readonly host: (tendy: TendyId) => Host
  readonly link: (machine: MachineId) => Link | null
  readonly linked: () => readonly string[]
  readonly prepare: (start: TendyStart) => Prepared
  readonly clock: Pick<Clock, "now">
}

export type Router = {
  start(here: (start: TendyStart, by: Hand) => Promise<Answer>): Handler
  verbs(verbs: Verbs): readonly Handler[]
}

const PERSON: Hand = { kind: "person" }

const IN_ANSWER: ReadonlySet<string> = new Set<TendyVerb>(["tendies.say", "tendies.end", "tendies.stop", "tendies.resume", "tendies.pin", "tendies.unpin", "tendies.supervise", "tendies.rename", "tendies.startOver", "tendies.takeRole", "tendies.adopt", "settings.write"])

const errorOf = (refusing: Refusal): ReadError => {
  if (refusing.kind.kind === "gone") return "gone"
  return refusing.kind.kind === "machine" ? "machine" : "unknown"
}

export const refusedAs = <N extends TendyVerb>(name: N, refusing: Refusal): Read<AnswerOf<N>> => {
  if (IN_ANSWER.has(name)) return { kind: "read", answer: { kind: "refused", refusal: refusing } as AnswerOf<N> }
  return { kind: "refused", error: errorOf(refusing), why: refusing.why }
}

const readOf = <A>(answer: Decoder<A>): Decoder<Read<A>> => union<Read<A>>({ read: { answer }, refused: { error: words<ReadError>(["unknown", "gone", "machine", "invalid"]), why: text } })

const reasonOf = (link: Link, why: string): MachineReason => {
  const state = link.state()
  if (state.kind === "signed-out") return { kind: "signedOut" }
  if (state.kind === "connected") return { kind: "refused", why }
  return { kind: "unreachable" }
}

const machineRefusal = (fault: MachineFault): Refusal => refusal({ kind: "machine", fault }, machineFaultWords(fault))

export const byHost = (options: RouterOptions): Router => {
  const { machine, host, link, linked, prepare, clock } = options

  const forwarded = async <A>(to: MachineId, name: string, input: Json, by: Hand, signal: AbortSignal, decoder: Decoder<A>): Promise<{ readonly kind: "answered"; readonly value: A } | { readonly kind: "refused"; readonly refusal: Refusal }> => {
    const began = clock.now()
    const reached = link(to)
    if (reached === null) return { kind: "refused", refusal: machineRefusal({ id: to, procedure: name, reason: { kind: "unreachable" }, waited: 0 }) }
    const sent = await reached.request(by, name, input, signal)
    if (sent.kind === "fault") return { kind: "refused", refusal: machineRefusal({ id: to, procedure: name, reason: reasonOf(reached, sent.fault.reason), waited: clock.now() - began }) }
    const read = decodeWith(decoder, sent.value)
    if (read.kind === "refused") return { kind: "refused", refusal: refusal("invalid", `${to} answered ${name} with something Home does not read: ${read.why}`) }
    return { kind: "answered", value: read.value }
  }

  const routed = <N extends TendyVerb>(name: N, here: Verb<N>): Handler =>
    reading(name, "app", async (input, _as, signal) => {
      const at = host((input as { readonly tendy: TendyId }).tendy)
      if (at.kind === "here") return here(input, PERSON, signal)
      if (at.kind === "ended") return refusedAs(name, refusal("gone", `${at.name} has ended on ${at.machine}`))
      const sent = await forwarded(at.machine, name, input as Json, PERSON, signal, readOf(PROCEDURES[name].answer as Decoder<AnswerOf<N>>))
      return sent.kind === "answered" ? sent.value : refusedAs(name, sent.refusal)
    })

  return {
    start: (here) =>
      reading("tendies.start", "app", async (input, _as, signal) => {
        if (input.machine === machine) return { kind: "read", answer: await here(input, PERSON) }
        const to = input.machine as MachineId
        if (link(to) === null) {
          return { kind: "read", answer: refused({ kind: "unknown", closest: closest(input.machine, [machine, ...linked()]) }, `Tend links no machine ${input.machine}, so no Tendy is started there`) }
        }
        const ready = prepare(input)
        if (ready.kind === "refused") return { kind: "read", answer: { kind: "refused", refusal: ready.refusal } as Answer }
        const sent = await forwarded(to, FAR_START, { start: input, supervisors: ready.supervisors } as unknown as Json, PERSON, signal, answerCodec)
        const answer: Answer = sent.kind === "answered" ? sent.value : { kind: "refused", refusal: sent.refusal }
        return { kind: "read", answer }
      }),
    verbs: (verbs) => TENDY_VERBS.map((name) => routed(name, verbs[name] as Verb<typeof name>)),
  }
}

type Served = Awaited<ReturnType<Procedure>>

const served = async <N extends TendyVerb>(name: N, verb: Verb<N>, by: Hand, input: Json, signal: AbortSignal): Promise<Served> => {
  const read = decodeWith(PROCEDURES[name].input as Decoder<InputOf<N>>, input)
  if (read.kind === "refused") return { kind: "failed", why: `${name} was sent something it does not read: ${read.why}` }
  return { kind: "answered", value: (await verb(read.value, by, signal)) as unknown as Json }
}

export const overLink = (verbs: Verbs, startFromHome: (start: TendyStart, by: Hand, supervisors: readonly RoleId[]) => Promise<Answer>): Readonly<Record<string, Procedure>> => ({
  ...Object.fromEntries(TENDY_VERBS.map((name) => [name, (by: Hand, input: Json, signal: AbortSignal) => served(name, verbs[name] as Verb<typeof name>, by, input, signal)])),
  [FAR_START]: async (by, input) => {
    const read = decodeWith(farStart, input)
    if (read.kind === "refused") return { kind: "failed", why: `${FAR_START} was sent something it does not read: ${read.why}` }
    return { kind: "answered", value: (await startFromHome(read.value.start, by, read.value.supervisors)) as unknown as Json }
  },
})
