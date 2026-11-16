import {
  answer as answerCodec,
  closest,
  decodeWith,
  hand,
  PROCEDURES,
  struct,
  TendyId,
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
  type ProcedureName,
  type Refusal,
  type TendyStart,
} from "../../../../packages/protocol/src/index"
import { refused } from "../../../../packages/tend/src/answers"
import type { Clock, MachineId } from "../../../../packages/world/src/index"
import type { Link } from "../link/index"
import { place, type Place } from "../tendies/place"
import { reading, type Handler, type Read, type ReadError } from "../serve/index"
import type { Procedure } from "./far"
import { endedRefusal, forwarded as sendOver, type Sent } from "./forwarded"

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

export type FarStart = { readonly start: TendyStart; readonly place: Place; readonly by: Hand }

export const farStart = struct<FarStart>({ start: tendyStart, place, by: hand })

export const FAR_END = "tendies.endFromHome"

export type FarEnd = { readonly tendy: TendyId; readonly why: string; readonly by: Hand }

const farEnd = struct<FarEnd>({ tendy: TendyId, why: text, by: hand })

export type FromHome = {
  startFromHome(start: TendyStart, by: Hand, place: Place): Promise<Answer>
  end(tendy: TendyId, by: Hand, why: string): Promise<Answer>
}

export type Host = { readonly kind: "here" } | { readonly kind: "away"; readonly machine: MachineId } | { readonly kind: "ended"; readonly machine: MachineId; readonly name: string }

export type Prepared = { readonly kind: "ready"; readonly place: Place } | { readonly kind: "refused"; readonly refusal: Refusal }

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
  startAway(to: MachineId, start: TendyStart, by: Hand, signal: AbortSignal): Promise<Answer>
  endAway(to: MachineId, tendy: TendyId, by: Hand, why: string, signal: AbortSignal): Promise<Answer>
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

export const byHost = (options: RouterOptions): Router => {
  const { machine, host, link, linked, prepare, clock } = options

  const forwarded = <A>(to: MachineId, name: string, input: Json, by: Hand, signal: AbortSignal, decoder: Decoder<A>): Promise<Sent<A>> => sendOver(link(to), to, name, input, by, signal, decoder, clock)

  const routed = <N extends TendyVerb>(name: N, here: Verb<N>): Handler =>
    reading(name, "app", async (input, _as, signal) => {
      const at = host((input as { readonly tendy: TendyId }).tendy)
      if (at.kind === "here") return here(input, PERSON, signal)
      if (at.kind === "ended") return refusedAs(name, endedRefusal(at.name, at.machine))
      const sent = await forwarded(at.machine, name, input as Json, PERSON, signal, readOf(PROCEDURES[name].answer as Decoder<AnswerOf<N>>))
      return sent.kind === "answered" ? sent.value : refusedAs(name, sent.refusal)
    })

  const answered = async (to: MachineId, name: string, input: FarStart | FarEnd, by: Hand, signal: AbortSignal): Promise<Answer> => {
    const sent = await forwarded(to, name, input as unknown as Json, by, signal, answerCodec)
    return sent.kind === "answered" ? sent.value : { kind: "refused", refusal: sent.refusal }
  }

  const startAway = async (to: MachineId, start: TendyStart, by: Hand, signal: AbortSignal): Promise<Answer> => {
    const ready = prepare(start)
    if (ready.kind === "refused") return { kind: "refused", refusal: ready.refusal }
    return answered(to, FAR_START, { start, place: ready.place, by }, by, signal)
  }

  return {
    start: (here) =>
      reading("tendies.start", "app", async (input, _as, signal) => {
        if (input.machine === machine) return { kind: "read", answer: await here(input, PERSON) }
        const to = input.machine as MachineId
        if (link(to) === null) {
          return { kind: "read", answer: refused({ kind: "unknown", closest: closest(input.machine, [machine, ...linked()]) }, `Tend links no machine ${input.machine}, so no Tendy is started there`) }
        }
        return { kind: "read", answer: await startAway(to, input, PERSON, signal) }
      }),
    startAway,
    endAway: (to, tendy, by, why, signal) => answered(to, FAR_END, { tendy, why, by }, by, signal),
    verbs: (verbs) => TENDY_VERBS.map((name) => routed(name, verbs[name] as Verb<typeof name>)),
  }
}

type Served = Awaited<ReturnType<Procedure>>

const served = async <N extends TendyVerb>(name: N, verb: Verb<N>, by: Hand, input: Json, signal: AbortSignal): Promise<Served> => {
  const read = decodeWith(PROCEDURES[name].input as Decoder<InputOf<N>>, input)
  if (read.kind === "refused") return { kind: "failed", why: `${name} was sent something it does not read: ${read.why}` }
  return { kind: "answered", value: (await verb(read.value, by, signal)) as unknown as Json }
}

const fromHomeAs = <C>(name: string, decoder: Decoder<C>, act: (call: C) => Promise<Answer>): Procedure => async (_by, input) => {
  const read = decodeWith(decoder, input)
  if (read.kind === "refused") return { kind: "failed", why: `${name} was sent something it does not read: ${read.why}` }
  return { kind: "answered", value: (await act(read.value)) as unknown as Json }
}

export const overLink = (verbs: Verbs, fromHome: FromHome): Readonly<Record<string, Procedure>> => ({
  ...Object.fromEntries(TENDY_VERBS.map((name) => [name, (by: Hand, input: Json, signal: AbortSignal) => served(name, verbs[name] as Verb<typeof name>, by, input, signal)])),
  [FAR_START]: fromHomeAs(FAR_START, farStart, (call) => fromHome.startFromHome(call.start, call.by, call.place)),
  [FAR_END]: fromHomeAs(FAR_END, farEnd, (call) => fromHome.end(call.tendy, call.by, call.why)),
})
