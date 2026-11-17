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
  type RoleId,
  type TendyStart,
} from "../../../../packages/protocol/src/index"
import { refusal, refused, valueOf } from "../../../../packages/tend/src/answers"
import type { Clock, MachineId } from "../../../../packages/world/src/index"
import type { Place as GardenPlace } from "../boards/index"
import type { Link } from "../link/index"
import { keptFor } from "../tendies/index"
import { place, type Place } from "../tendies/place"
import type { Report } from "../scope/task"
import { procedure, reading, type Handler, type Read, type ReadError } from "../serve/index"
import type { Procedure } from "./far"
import { endedRefusal, forwarded as sendOver, type Sent } from "./forwarded"
import type { Placed, PlacedChange, PlacedTendy } from "./placed"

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

export const FAR_RESTORE = "tendies.restoreFromHome"

export type FarRestore = { readonly tendy: TendyId; readonly place: Place; readonly by: Hand }

const farRestore = struct<FarRestore>({ tendy: TendyId, place, by: hand })

export const FAR_FORGET = "tendies.forgetFromHome"

export type FarForget = { readonly tendy: TendyId; readonly by: Hand }

const farForget = struct<FarForget>({ tendy: TendyId, by: hand })

export type FromHome = {
  startFromHome(start: TendyStart, by: Hand, place: Place): Promise<Answer>
  end(tendy: TendyId, by: Hand, why: string): Promise<Answer>
  restoreFromHome(tendy: TendyId, by: Hand, place: Place): Promise<Answer>
  forget(tendy: TendyId, by: Hand): Promise<Answer>
}

export type Archive = {
  restore(tendy: TendyId, by: Hand): Promise<Answer>
  forget(tendy: TendyId, by: Hand): Promise<Answer>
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
  readonly placed: Placed
  readonly own: (tendy: TendyId) => string | null
  readonly supervisedBy: (role: RoleId) => readonly RoleId[]
  readonly garden: (tendy: TendyId) => GardenPlace
  readonly endedAway: (tendy: TendyId) => Promise<void>
  readonly report: Report
}

export type Router = {
  start(here: (start: TendyStart, by: Hand) => Promise<Answer>): Handler
  startAway(to: MachineId, start: TendyStart, by: Hand, signal: AbortSignal): Promise<Answer>
  endAway(to: MachineId, tendy: TendyId, by: Hand, why: string, signal: AbortSignal): Promise<Answer>
  verbs(verbs: Verbs): readonly Handler[]
  archive(here: Archive): readonly Handler[]
  settling(machine: MachineId, tendy: TendyId): boolean
}

const PERSON: Hand = { kind: "person" }

const TEND: Hand = { kind: "tend" }

const UNNOTED = "Home could not keep its note of where it placed it"

const whyOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

const answerWhy = (answer: Answer): string => (answer.kind === "refused" ? answer.refusal.why : `it answered ${answer.kind}`)

type Noted = { readonly change: PlacedChange; readonly unnoted: (machine: MachineId, was: string) => string }

const notedOf = (name: TendyVerb, input: unknown, supervisedBy: (role: RoleId) => readonly RoleId[]): Noted | null => {
  if (name === "tendies.takeRole") {
    const { role } = input as InputOf<"tendies.takeRole">
    return { change: { kind: "role", role, supervisedBy: supervisedBy(role) }, unnoted: (machine, was) => `${machine} changed this Tendy's role to ${role}, and Home could not note it, so Home still judges it as ${was}` }
  }
  if (name === "tendies.adopt") return { change: { kind: "parent", parent: (input as InputOf<"tendies.adopt">).parent }, unnoted: (machine) => `${machine} gave this Tendy a new parent, and Home could not note it, so Home still judges it in the garden it had` }
  if (name === "tendies.supervise") return { change: { kind: "supervisors", supervisors: (input as InputOf<"tendies.supervise">).supervisors }, unnoted: (machine) => `${machine} kept the new picks over this Tendy, and Home could not note them, so Home still judges it by the picks it had` }
  return null
}

const isDone = (read: Read<unknown>): boolean => read.kind === "read" && (read.answer as Answer).kind === "done"

const IN_ANSWER: ReadonlySet<string> = new Set<TendyVerb>(["tendies.say", "tendies.end", "tendies.stop", "tendies.resume", "tendies.pin", "tendies.unpin", "tendies.supervise", "tendies.rename", "tendies.startOver", "tendies.takeRole", "tendies.adopt"])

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
  const { machine, host, link, linked, prepare, clock, placed, own, supervisedBy, garden, endedAway, report } = options
  const starting = new Map<MachineId, number>()
  const letGo = new Set<TendyId>()

  const forwarded = <A>(to: MachineId, name: string, input: Json, by: Hand, signal: AbortSignal, decoder: Decoder<A>): Promise<Sent<A>> => sendOver(link(to), to, name, input, by, signal, decoder, clock)

  const routed = <N extends TendyVerb>(name: N, here: Verb<N>): Handler =>
    reading(name, "app", async (input, _as, signal) => {
      const tendy = (input as { readonly tendy: TendyId }).tendy
      const at = host(tendy)
      if (at.kind === "here") return here(input, PERSON, signal)
      if (at.kind === "ended") return refusedAs(name, endedRefusal(at.name, at.machine))
      const named = nameOf(tendy)
      const sent = await forwarded(at.machine, name, input as Json, PERSON, signal, readOf(PROCEDURES[name].answer as Decoder<AnswerOf<N>>))
      if (sent.kind !== "answered") return refusedAs(name, sent.refusal)
      if (name === "tendies.end" && isDone(sent.value)) await gardenGone(tendy, at.machine, named)
      return noting(name, input, at.machine, sent.value)
    })

  const nameOf = (tendy: TendyId): string => {
    const grown = garden(tendy)
    return grown.kind === "unknown" ? "a Tendy" : grown.name
  }

  const gardenGone = async (tendy: TendyId, to: MachineId, name: string): Promise<void> => {
    try {
      await endedAway(tendy)
    } catch (error) {
      report(`${name} ended on ${to}, and Home still keeps its garden's settings`, error)
    }
  }

  const noting = async <N extends TendyVerb>(name: N, input: unknown, to: MachineId, read: Read<AnswerOf<N>>): Promise<Read<AnswerOf<N>>> => {
    const noted = notedOf(name, input, supervisedBy)
    const was = placed.of((input as { readonly tendy: TendyId }).tendy)
    if (noted === null || was === null || !isDone(read)) return read
    try {
      await placed.change(was.tendy, noted.change)
      return read
    } catch (error) {
      return refusedAs(name, refusal("unreachable", `${noted.unnoted(to, was.role)} (${whyOf(error)})`))
    }
  }

  const answered = async (to: MachineId, name: string, input: FarStart | FarEnd | FarRestore | FarForget, by: Hand, signal: AbortSignal): Promise<Answer> => {
    const sent = await forwarded(to, name, input as unknown as Json, by, signal, answerCodec)
    return sent.kind === "answered" ? sent.value : { kind: "refused", refusal: sent.refusal }
  }

  const ended = async (to: MachineId, start: TendyStart, tendy: TendyId, error: unknown, signal: AbortSignal): Promise<Answer> => {
    letGo.add(tendy)
    const why = `${UNNOTED} (${whyOf(error)})`
    const end = await answered(to, FAR_END, { tendy, why: UNNOTED, by: TEND }, TEND, signal)
    if (end.kind === "done") return refused("unreachable", `the ${start.role} started on ${to} was ended there in Tend's hand: ${why}`)
    const left = `the ${start.role} started on ${to} is left running there with no calls`
    const because = `${why}, and ending it failed (${answerWhy(end)})`
    report(left, new Error(because))
    return refused("unreachable", `${left}: ${because}`)
  }

  const heldAs = (tendy: TendyId): string | null => {
    const was = placed.of(tendy)
    if (was !== null) return `Home placed it on ${was.machine} as a ${was.role}`
    const name = own(tendy)
    return name === null ? null : `it is ${name}, on ${machine}`
  }

  const noteStart = async (to: MachineId, start: TendyStart, answer: Answer, signal: AbortSignal): Promise<Answer> => {
    if (answer.kind !== "done") return answer
    const started = valueOf(answer, "started", TendyId)
    if (started.kind !== "value") {
      report(`${to} answered the start of a ${start.role} without naming the Tendy it started, so Home keeps no note of it and refuses its calls`, new Error(answerWhy(started)))
      return started
    }
    const held = heldAs(started.value)
    if (held !== null) {
      const words = `${to} answered the start of a ${start.role} naming a Tendy Home already holds, so Home takes no note of this start`
      report(words, new Error(held))
      return refused("invalid", words)
    }
    try {
      await placed.note({ tendy: started.value, machine: to, role: start.role, parent: start.parent, supervisors: supervisedBy(start.role) })
      return answer
    } catch (error) {
      return ended(to, start, started.value, error, signal)
    }
  }

  const startAway = async (to: MachineId, start: TendyStart, by: Hand, signal: AbortSignal): Promise<Answer> => {
    const ready = prepare(start)
    if (ready.kind === "refused") return { kind: "refused", refusal: ready.refusal }
    starting.set(to, (starting.get(to) ?? 0) + 1)
    try {
      return await noteStart(to, start, await answered(to, FAR_START, { start, place: ready.place, by }, by, signal), signal)
    } finally {
      starting.set(to, (starting.get(to) ?? 1) - 1)
    }
  }

  type Away = { readonly to: MachineId; readonly name: string; readonly noted: PlacedTendy }

  const restoreAway = async ({ to, name, noted }: Away, signal: AbortSignal): Promise<Answer> => {
    const grown = garden(noted.parent)
    if (grown.kind === "ended") return refused("invalid", `${name} grew in ${grown.name}, which has ended: restore ${grown.name} first`)
    if (grown.kind === "unknown") return refused("invalid", `${name} grew in a garden Home no longer keeps, so it is not restored`)
    const ready = prepare({ name: null, role: noted.role, parent: noted.parent, brief: "", machine: to })
    if (ready.kind === "refused") return { kind: "refused", refusal: ready.refusal }
    return answered(to, FAR_RESTORE, { tendy: noted.tendy, place: ready.place, by: PERSON }, PERSON, signal)
  }

  const forgetAway = async ({ to, name, noted }: Away, signal: AbortSignal): Promise<Answer> => {
    const answer = await answered(to, FAR_FORGET, { tendy: noted.tendy, by: PERSON }, PERSON, signal)
    if (answer.kind !== "done") return answer
    await gardenGone(noted.tendy, to, name)
    try {
      await placed.drop(noted.tendy, (doc) => keptFor(doc, noted.tendy))
      return answer
    } catch (error) {
      const words = `${name} is forgotten on ${to}, and Home still keeps its note, board, pages and comments`
      report(words, error)
      return refused("unreachable", `${words}: they could not be removed (${whyOf(error)})`)
    }
  }

  const archived = (name: "tendies.restore" | "tendies.forget", done: string, here: (tendy: TendyId, by: Hand) => Promise<Answer>, away: (at: Away, signal: AbortSignal) => Promise<Answer>): Handler =>
    procedure(name, "app", async (input, _as, signal) => {
      const at = host(input.tendy)
      if (at.kind === "here") return here(input.tendy, PERSON)
      const named = at.kind === "ended" ? at.name : "it"
      const noted = placed.of(input.tendy)
      if (noted === null || noted.machine !== at.machine) return refused("invalid", `Home never placed ${named} on ${at.machine}, so it is not ${done} from Home`)
      return away({ to: at.machine, name: named, noted }, signal)
    })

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
    endAway: async (to, tendy, by, why, signal) => {
      const named = nameOf(tendy)
      const answer = await answered(to, FAR_END, { tendy, why, by }, by, signal)
      if (answer.kind === "done") await gardenGone(tendy, to, named)
      return answer
    },
    verbs: (verbs) => TENDY_VERBS.map((name) => routed(name, verbs[name] as Verb<typeof name>)),
    archive: (here) => [archived("tendies.restore", "restored", here.restore, restoreAway), archived("tendies.forget", "forgotten", here.forget, forgetAway)],
    settling: (to, tendy) => (starting.get(to) ?? 0) > 0 || letGo.has(tendy),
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
  [FAR_RESTORE]: fromHomeAs(FAR_RESTORE, farRestore, (call) => fromHome.restoreFromHome(call.tendy, call.by, call.place)),
  [FAR_FORGET]: fromHomeAs(FAR_FORGET, farForget, (call) => fromHome.forget(call.tendy, call.by)),
})
