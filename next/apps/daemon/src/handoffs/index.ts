import { at as atCodec, closest, decodeWith, hand as handCodec, list, nullable, RoleId, struct, TendyId, text, type Answer, type At, type Hand, type RoleId as Role } from "../../../../packages/protocol/src/index"
import { doneAll, queued, refused } from "../../../../packages/tend/src/answers"
import type { CallName } from "../../../../packages/tend/src/ids"
import { wearerIn, type Caller, type RoleBook, type RosterEntry, type TendyLookup } from "../../../../packages/tend/src/ports"
import { briefRefusal, report as reportOf, type Work } from "../../../../packages/tend/src/work"
import type { World } from "../../../../packages/world/src/index"
import { partKey } from "../runtime/stores"
import type { Report } from "../scope/task"
import type { Doc, PartKey, Writer } from "../state/index"

export const WAITING_CAP = 100

export type HandoffsOptions = {
  readonly world: Pick<World, "clock" | "ids">
  readonly writer: Writer
  readonly lookup: Pick<TendyLookup, "now" | "get" | "watch">
  readonly roles: Pick<RoleBook, "role" | "roles">
  readonly calls: () => readonly CallName[]
  readonly send: (from: Hand, to: TendyId, body: string, key: string) => Promise<Answer>
  readonly report: Report
  readonly life: AbortSignal
}

export type Handoffs = {
  handOff(caller: Caller, to: Role, work: Work): Promise<Answer>
  look(): Promise<void>
}

type Kept = {
  readonly id: string
  readonly by: Hand
  readonly byName: string
  readonly to: Role
  readonly title: string
  readonly brief: string
  readonly report: string | null
  readonly at: At
}

type Waiting = { readonly garden: TendyId; readonly waiting: readonly Kept[] }

const keptCodec = struct<Kept>({ id: text, by: handCodec, byName: text, to: RoleId, title: text, brief: text, report: nullable(text), at: atCodec })

const waitingCodec = struct<Waiting>({ garden: TendyId, waiting: list(keptCodec) })

const PREFIX = "handoffs/"

const TEND: Hand = { kind: "tend" }

export const handoffPart = (garden: TendyId): PartKey => partKey(["handoffs", garden])

export const handoffParts = (doc: Doc, garden: TendyId): readonly PartKey[] => {
  const part = handoffPart(garden)
  return doc.part(part) === null ? [] : [part]
}

export const handOffLetter = (by: string, to: Role, work: Work, ended: boolean): string => {
  const head = ended ? `${by} handed this work to ${to}, the role you wear, and has ended since, so Tend brings it.` : `${by} handed this work to ${to}, the role you wear.`
  const told = [head, `Title: ${work.title}`, `Brief:\n${work.brief}`]
  return (work.report === null ? told : [...told, `Report:\n${work.report}`]).join("\n\n")
}

const keyOf = (id: string): string => `handoff-${id}`

const workOf = (kept: Kept): Work => ({ title: kept.title, brief: kept.brief, report: kept.report === null ? null : reportOf(kept.report) })

type Read = { readonly kind: "read"; readonly garden: TendyId | null; readonly waiting: readonly Kept[] } | { readonly kind: "unread"; readonly why: string }

const readIn = (doc: Doc, part: PartKey): Read => {
  const kept = doc.part(part)
  if (kept === null) return { kind: "read", garden: null, waiting: [] }
  const read = decodeWith(waitingCodec, kept)
  return read.kind === "decoded" ? { kind: "read", garden: read.value.garden, waiting: read.value.waiting } : { kind: "unread", why: read.why }
}

export const handoffs = (options: HandoffsOptions): Handoffs => {
  const { world, writer, lookup, roles, calls, send, report, life } = options
  let chain: Promise<void> = Promise.resolve()

  const nameOf = (tendy: TendyId): string => lookup.get(tendy)?.name ?? tendy

  const handName = (caller: Caller): string => {
    if (caller.kind === "tendy") return nameOf(caller.who.tendy)
    if (caller.kind === "supervisor") return `the ${caller.role} supervisor`
    return caller.kind === "person" ? "the person" : "Tend"
  }

  const remove = (garden: TendyId, id: string): Promise<Doc> =>
    writer.commit((doc) => {
      const part = handoffPart(garden)
      const read = readIn(doc, part)
      if (read.kind === "unread") return new Map()
      const left = read.waiting.filter((one) => one.id !== id)
      return new Map([[part, left.length === 0 ? null : { garden, waiting: left }]])
    })

  const deliver = async (garden: TendyId, kept: Kept, holder: RosterEntry): Promise<void> => {
    const sender = kept.by.kind === "tendy" ? kept.by.tendy : null
    const alive = sender !== null && lookup.get(sender) !== null
    const letter = handOffLetter(kept.byName, kept.to, workOf(kept), sender !== null && !alive)
    const answer = await send(alive ? kept.by : TEND, holder.id, letter, keyOf(kept.id))
    await remove(garden, kept.id)
    if (answer.kind !== "refused") return
    report(`the work "${kept.title}" handed to ${kept.to} was not delivered to ${holder.name}`, new Error(answer.refusal.why))
    if (sender === null || !alive) return
    const told = await send(TEND, sender, `The work "${kept.title}" you handed to ${kept.to} was not delivered to ${holder.name}, who wears it now: ${answer.refusal.why}`, `handoff-undelivered-${kept.id}`)
    if (told.kind === "refused") report(`${kept.byName} could not hear that its hand-off was not delivered`, new Error(told.refusal.why))
  }

  const deliverIn = async (garden: TendyId, waiting: readonly Kept[]): Promise<void> => {
    for (const kept of waiting) {
      const holder = wearerIn(lookup.now(), garden, kept.to, kept.by)
      if (holder !== null) await deliver(garden, kept, holder)
    }
  }

  const lookNow = async (): Promise<void> => {
    const doc = writer.doc()
    for (const part of doc.keys().filter((key) => key.startsWith(PREFIX))) {
      const read = readIn(doc, part)
      if (read.kind === "unread") report(`the hand-offs waiting at ${part} do not read, so they are left as they are`, new Error(read.why))
      if (read.kind === "read" && read.garden !== null) await deliverIn(read.garden, read.waiting)
    }
  }

  const look = (): Promise<void> => {
    chain = chain.then(() => (life.aborted ? undefined : lookNow())).catch((error: unknown) => report("delivering waiting hand-offs", error))
    return chain
  }

  const wait = async (caller: Caller, to: Role, work: Work): Promise<Answer> => {
    const garden = caller.garden
    const gardenName = nameOf(garden)
    const part = handoffPart(garden)
    const kept: Kept = { id: world.ids.mint(), by: caller.who, byName: handName(caller), to, title: work.title, brief: work.brief, report: work.report, at: new Date(world.clock.now()).toISOString() }
    let refusal: Answer | null = null
    await writer.commit((doc) => {
      const read = readIn(doc, part)
      if (read.kind === "unread") {
        refusal = refused("invalid", `the hand-offs already waiting in the garden of ${gardenName} do not read, so this one was not kept: ${read.why}`)
        return new Map()
      }
      if (read.waiting.length >= WAITING_CAP) {
        refusal = refused("invalid", `the garden of ${gardenName} already holds ${WAITING_CAP} hand-offs waiting for a role nobody there wears, so this one was not kept: start a Tendy wearing one of those roles there first`)
        return new Map()
      }
      return new Map([[part, { garden, waiting: [...read.waiting, kept] }]])
    })
    if (refusal !== null) return refusal
    chain = look()
    return queued(`someone wearing ${to} in the garden of ${gardenName}`, "role")
  }

  const handOff = async (caller: Caller, to: Role, work: Work): Promise<Answer> => {
    const role = roles.role(to)
    if (role === null) return refused({ kind: "unknown", closest: closest(to, roles.roles()) }, `no role is called ${to}`)
    const briefed = briefRefusal(calls(), role.tools, to, work.brief)
    if (briefed !== null) return briefed
    const holder = wearerIn(lookup.now(), caller.garden, to, caller.who)
    if (holder === null) return wait(caller, to, work)
    const letter = handOffLetter(handName(caller), to, work, false)
    const answer = await send(caller.kind === "tendy" ? caller.who : TEND, holder.id, letter, keyOf(world.ids.mint()))
    return answer.kind === "refused" ? answer : doneAll({ handedTo: to, reached: holder.id })
  }

  lookup.watch(() => {
    chain = look()
  }, life)

  return { handOff, look }
}
