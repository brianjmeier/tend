import { done, doneAll, placeWordsOf, refused, stampOf, thrownWords, type Answer, type Json, type Tend } from "tend"

import { askKey, asksOf, type Asked } from "./asked"
import { carriedBy, landedIn, mainRead } from "./backlog"
import { ANSWERS_AT_LEAST, ANSWERS_AT_MOST, CONSEQUENCE_CHARS, KEY_CHARS, LABEL_CHARS, NEXT_AT_MOST, PATH_CHARS, QUESTION_CHARS, REASON_CHARS } from "./bounds"
import { drop, keptAll, link, moved, type Changed, type Kept } from "./facts"
import { waitsOn } from "./moves"
import { buildsKept, madeFirst, type Builds } from "./builds"
import { NO_WORK, standingOf, type Held, type Work } from "./work"
import { troublesKept, type Trouble } from "./reports"
import { titleOf, workedOf, type Seen, type Worked } from "./shown"
import { writtenOf, type Read } from "./written"
import {
  AGAIN_WAITS,
  answersWords,
  ASK_ASSUMES,
  ASK_CONTEXT,
  ASKED,
  FIRST_IS_HIS,
  firstWords,
  BOUND_WAITS,
  HELD_EARLIER_WAITS,
  HELD_WAITS,
  notReadyWords,
  spentWaitsWords,
  askHoldsUpWords,
  askOpenWords,
  blankWords,
  closedWords,
  DROPPED,
  droppedLinkedWords,
  handWords,
  JOIN_CUT,
  joinClosedWords,
  joinedItselfWords,
  KEEPER_WAITS,
  linkedElsewhereWords,
  NOTHING_KEPT,
  notOnMainWords,
  notTheKeepersWords,
  overWords,
  TICKETED,
  ticketedClosedWords,
  ticketsJoinedWords,
  TROUBLE_WAITS,
  unknownTroubleWords,
  unreadableWords,
} from "./words"

const KEEPER = "upkeep"

const DAY = 24 * 60 * 60_000

const ANSWER_WITHIN_MS = 3 * DAY

const isKeeper = (tend: Tend): boolean => tend.caller.kind === "tendy" && String(tend.caller.role) === KEEPER

const notKeeper = (tool: string): Answer => refused("denied", notTheKeepersWords(`upkeep.${tool}`))

const lengthOf = (said: string): number => [...said].length

const textWrong = (field: string, said: string, limit: number): string | null => {
  const length = lengthOf(said)
  if (length > limit) return overWords(field, length, limit)
  return said.trim() === "" ? blankWords(field) : null
}

const keyWrong = (key: string): string | null => textWrong("trouble key", key, KEY_CHARS)

const pathWrong = (field: string, path: string): string | null => textWrong(field, path, PATH_CHARS)

type Desk = { readonly seen: readonly Seen[]; readonly asked: Asked; readonly troubles: readonly Trouble[]; readonly kept: readonly Kept[]; readonly worked: Worked }

type DeskRead = { readonly kind: "desk"; readonly desk: Desk } | { readonly kind: "refused"; readonly why: string }

const deskOf = async (tend: Tend): Promise<DeskRead> => {
  const main = await mainRead(tend).then(
    (read) => ({ kind: "read", seen: read.seen }) as const,
    (error: unknown) => ({ kind: "refused", why: thrownWords(error) }) as const,
  )
  if (main.kind === "refused") return main
  const builds: Builds = await buildsKept(tend.store)
  return { kind: "desk", desk: { seen: main.seen, asked: asksOf(tend), troubles: await troublesKept(tend.store), kept: await keptAll(tend.store), worked: workedOf(builds, standingOf(tend)) } }
}

const seenAt = (desk: Desk, path: string): Seen | null => {
  const found = desk.seen.find((one) => one.ticket.path === path)
  return found === undefined ? null : found
}

const titleAt = (desk: Desk, path: string): string => {
  const found = seenAt(desk, path)
  return found === null ? path : titleOf(found.ticket)
}

const factAt = (desk: Desk, key: string): Kept | null => {
  const found = desk.kept.find((one) => one.key === key)
  return found === undefined ? null : found
}

const linkedTo = (kept: Kept | null): string | null => (kept !== null && kept.fact.kind === "ticket" ? kept.fact.path : null)

type Item = { readonly rank: number; readonly order: string; readonly mark: string; readonly json: Json }

const troubleOrder = (trouble: Trouble): string => `${String(1_000_000 - trouble.count).padStart(7, "0")}${trouble.firstAt}${trouble.key}`

const troubleFacts = (trouble: Trouble): { readonly [field: string]: Json } => ({
  key: trouble.key,
  fromItsReport: { title: trouble.title, filedLast: `${trouble.latest.name} in ${trouble.latest.garden}, running Tend ${trouble.latest.version}` },
  reported: trouble.count,
  machines: trouble.machines.map(placeWordsOf),
  firstAt: trouble.firstAt,
  lastAt: trouble.lastAt,
})

const troubleItem = (desk: Desk, trouble: Trouble): Item | null => {
  if (factAt(desk, trouble.key) !== null) return null
  return { rank: 0, order: troubleOrder(trouble), mark: `trouble:${trouble.key}`, json: { kind: "trouble", ...troubleFacts(trouble), waits: TROUBLE_WAITS } }
}

type Again = ReadonlySet<string>

const landedOf = (desk: Desk, trouble: Trouble): { readonly seen: Seen; readonly landed: string } | null => {
  const path = linkedTo(factAt(desk, trouble.key))
  const found = path === null ? null : seenAt(desk, path)
  const landed = found === null ? null : landedIn(found.ticket)
  return found === null || landed === null ? null : { seen: found, landed }
}

const againIn = async (tend: Tend, desk: Desk): Promise<Again> => {
  const linked = desk.troubles.flatMap((trouble) => {
    const done = landedOf(desk, trouble)
    return done === null ? [] : [{ key: trouble.key, landed: done.landed, builtFrom: trouble.builtFrom }]
  })
  const builds = [...new Set(linked.flatMap((one) => one.builtFrom))]
  const carried = await Promise.all(builds.map(async (build) => ({ build, holds: await carriedBy(tend, build, [...new Set(linked.filter((one) => one.builtFrom.includes(build)).map((one) => one.landed))]) })))
  return new Set(linked.filter((one) => carried.some((each) => one.builtFrom.includes(each.build) && each.holds.has(one.landed))).map((one) => one.key))
}

const againItem = (desk: Desk, again: Again, trouble: Trouble): Item | null => {
  const done = landedOf(desk, trouble)
  if (done === null || !again.has(trouble.key)) return null
  const path = done.seen.ticket.path
  return { rank: 0, order: troubleOrder(trouble), mark: `again:${trouble.key}@${path}`, json: { kind: "reported again", ...troubleFacts(trouble), ticket: path, title: titleOf(done.seen.ticket), waits: AGAIN_WAITS } }
}

type KeeperKind = keyof typeof KEEPER_WAITS | "held" | "spent"

const RANKS: { readonly [Kind in KeeperKind]: number } = { "needs-triage": 1, held: 2, spent: 2, named: 3, unreadable: 4, "needs-info": 5, "in-review": 5, "before the pass": 6 }

const workKindOf = (work: Work): KeeperKind | null => {
  if (work.kind === "held" || work.kind === "spent" || work.kind === "before the pass") return work.kind
  return null
}

const keeperKindOf = (read: Read, named: number | null, work: Work): KeeperKind | null => {
  if (read.kind === "unreadable") return "unreadable"
  const written = read.written
  if (written === "in-review") return named === null ? "in-review" : "named"
  if (written === "ready-for-agent") return workKindOf(work)
  return written === "needs-triage" || written === "needs-info" ? written : null
}

const waitsWords = (kind: KeeperKind, work: Work): string => {
  if (kind === "spent") return spentWaitsWords(work.kind === "spent" ? work.why : null)
  if (kind === "held") return work.kind === "held" ? heldWaitsWords(work.held) : HELD_WAITS
  return KEEPER_WAITS[kind]
}

const markOf = (path: string, kind: KeeperKind, blob: string): string => (kind === "held" || kind === "spent" ? `ticket:${path}:${kind}:${blob}` : `ticket:${path}:${kind}`)

const heldWaitsWords = (held: Held): string => {
  if (held.by === "upkeep") return BOUND_WAITS[held.bound]
  return held.earlier ? HELD_EARLIER_WAITS : HELD_WAITS
}

const builderSaid = (work: Work): { readonly [field: string]: Json } => (work.kind === "held" && work.held.by === "builder" ? { fromItsBuilder: work.held.reason } : {})

const linkedCount = (desk: Desk, path: string): number => desk.kept.filter((one) => linkedTo(one) === path).length

const ticketItem = (desk: Desk, one: Seen): Item | null => {
  const path = one.ticket.path
  const read = writtenOf(one.ticket.header.status)
  const work = desk.worked(one.ticket)
  const waits = waitsOn(read, desk.asked(path), work)
  if (waits !== "keeper" && waits !== "unreadable") return null
  const kind = keeperKindOf(read, one.named, work)
  if (kind === null) return null
  return {
    rank: RANKS[kind],
    order: `${one.ticket.header.created === null ? "9999" : one.ticket.header.created}${path}`,
    mark: markOf(path, kind, one.ticket.blob),
    json: {
      ...builderSaid(work),
      kind: "ticket",
      ticket: path,
      title: titleOf(one.ticket),
      status: read.kind === "written" ? read.written : `cannot be read: ${read.status}`,
      created: one.ticket.header.created,
      troubles: linkedCount(desk, path),
      namedByCommitAt: one.named === null ? null : new Date(one.named * 1000).toISOString(),
      waits: waitsWords(kind, work),
    },
  }
}

const waitingIn = async (tend: Tend, desk: Desk): Promise<readonly Item[]> => {
  const again = await againIn(tend, desk)
  return [...desk.troubles.flatMap((trouble) => [troubleItem(desk, trouble), againItem(desk, again, trouble)]), ...desk.seen.map((one) => ticketItem(desk, one))]
    .flatMap((item) => (item === null ? [] : [item]))
    .sort((one, other) => one.rank - other.rank || one.order.localeCompare(other.order))
}

export const next = async (tend: Tend): Promise<Answer> => {
  if (!isKeeper(tend)) return notKeeper("next")
  const read = await deskOf(tend)
  if (read.kind === "refused") return refused("unreachable", read.why)
  const items = await waitingIn(tend, read.desk)
  return doneAll({ items: items.slice(0, NEXT_AT_MOST).map((item) => item.json), total: items.length })
}

export const waitingFor = async (tend: Tend): Promise<Answer> => {
  if (!isKeeper(tend)) return notKeeper("waiting")
  const read = await deskOf(tend)
  if (read.kind === "refused") return refused("unreachable", read.why)
  const items = await waitingIn(tend, read.desk)
  return done("waiting", { marks: items.map((item) => item.mark), words: handWords(items.length) })
}

const keptOr = (changed: Changed, desk: Desk, then: Answer, linkedWords: (title: string) => string): Answer => {
  if (changed.kind === "closed") return refused("unreachable", NOTHING_KEPT)
  return changed.kind === "linked elsewhere" ? refused("invalid", linkedWords(titleAt(desk, changed.path))) : then
}

const closedOf = (desk: Desk): ReadonlySet<string> => new Set(desk.seen.filter((one) => waitsOn(writtenOf(one.ticket.header.status), "not open", NO_WORK) === "closed").map((one) => one.ticket.path))

const ticketedOf = (found: Seen, closed: ReadonlySet<string>): Answer => {
  if (!closed.has(found.ticket.path)) return done("ticketed", TICKETED)
  const read = writtenOf(found.ticket.header.status)
  return done("ticketed", ticketedClosedWords(read.kind === "written" && read.written === "wontfix" ? "dropped" : "done"))
}

const troubleIn = (desk: Desk, key: string): Trouble | null => {
  const found = desk.troubles.find((one) => one.key === key)
  return found === undefined ? null : found
}

export const ticket = async (tend: Tend, input: { readonly ticket: string; readonly trouble: string }): Promise<Answer> => {
  const wrong = pathWrong("ticket", input.ticket) ?? keyWrong(input.trouble)
  if (wrong !== null) return refused("invalid", wrong)
  if (!isKeeper(tend)) return notKeeper("ticket")
  const read = await deskOf(tend)
  if (read.kind === "refused") return refused("unreachable", read.why)
  const desk = read.desk
  const found = seenAt(desk, input.ticket)
  if (found === null) return refused("invalid", notOnMainWords(input.ticket))
  if (troubleIn(desk, input.trouble) === null) return refused("invalid", unknownTroubleWords(input.trouble))
  const closed = closedOf(desk)
  const linked = linkedTo(factAt(desk, input.trouble))
  if (linked !== null && linked !== input.ticket && !closed.has(linked)) return refused("invalid", linkedElsewhereWords(titleAt(desk, linked)))
  return keptOr(await link(tend.store, input.trouble, input.ticket, closed), desk, ticketedOf(found, closed), linkedElsewhereWords)
}

export const join = async (tend: Tend, input: { readonly ticket: string; readonly into: string }): Promise<Answer> => {
  const wrong = pathWrong("ticket", input.ticket) ?? pathWrong("ticket to join into", input.into)
  if (wrong !== null) return refused("invalid", wrong)
  if (!isKeeper(tend)) return notKeeper("join")
  if (input.ticket === input.into) return refused("invalid", joinedItselfWords)
  const read = await deskOf(tend)
  if (read.kind === "refused") return refused("unreachable", read.why)
  const desk = read.desk
  if (seenAt(desk, input.ticket) === null) return refused("invalid", notOnMainWords(input.ticket))
  if (closedOf(desk).has(input.ticket)) return refused("invalid", joinClosedWords(input.ticket))
  if (seenAt(desk, input.into) === null) return refused("invalid", notOnMainWords(input.into))
  const linked = desk.kept.filter((one) => linkedTo(one) === input.ticket)
  const changed = await Promise.all(linked.map((one) => moved(tend.store, one.key, input.ticket, input.into)))
  if (changed.some((one) => one.kind === "closed")) return refused("unreachable", JOIN_CUT)
  return done("joined", ticketsJoinedWords(linked.length))
}

type Given = { readonly label: string; readonly consequence: string }

const answersWrong = (answers: readonly Given[]): string | null => {
  if (answers.length < ANSWERS_AT_LEAST || answers.length > ANSWERS_AT_MOST) return answersWords(answers.length, ANSWERS_AT_LEAST, ANSWERS_AT_MOST)
  return answers.reduce<string | null>((found, one, at) => found ?? textWrong(`label of answer ${at + 1}`, one.label, LABEL_CHARS) ?? textWrong(`consequence of answer ${at + 1}`, one.consequence, CONSEQUENCE_CHARS), null)
}

const askWrong = (desk: Desk, path: string): string | null => {
  const found = seenAt(desk, path)
  if (found === null) return notOnMainWords(path)
  const waits = waitsOn(writtenOf(found.ticket.header.status), desk.asked(path), NO_WORK)
  if (waits === "closed") return closedWords(path)
  if (waits === "unreadable") return unreadableWords(path)
  return desk.asked(path) === "open" ? askOpenWords(path) : null
}

export const ask = async (tend: Tend, input: { readonly ticket: string; readonly question: string; readonly answers: readonly Given[] }): Promise<Answer> => {
  const wrong = pathWrong("ticket", input.ticket) ?? textWrong("question", input.question, QUESTION_CHARS) ?? answersWrong(input.answers)
  if (wrong !== null) return refused("invalid", wrong)
  if (!isKeeper(tend)) return notKeeper("ask")
  const read = await deskOf(tend)
  if (read.kind === "refused") return refused("unreachable", read.why)
  const refusal = askWrong(read.desk, input.ticket)
  if (refusal !== null) return refused("invalid", refusal)
  const raised = await tend.ask({
    key: askKey(input.ticket),
    holdsUp: askHoldsUpWords(titleAt(read.desk, input.ticket)),
    context: ASK_CONTEXT,
    questions: [{ question: input.question, options: input.answers.map((one, at) => ({ label: one.label, consequence: one.consequence, lean: at === 0, whole: null })), several: false, ownWords: "none" }],
    wait: { kind: "assumption", assumption: ASK_ASSUMES },
    answerBy: stampOf(tend.world.clock.now() + ANSWER_WITHIN_MS),
    argument: { kind: "none" },
    field: { kind: "choice" },
  })
  return raised.kind === "refused" ? raised : done("asked", ASKED)
}

export const dropTrouble = async (tend: Tend, input: { readonly trouble: string; readonly why: string }): Promise<Answer> => {
  const wrong = keyWrong(input.trouble) ?? textWrong("reason", input.why, REASON_CHARS)
  if (wrong !== null) return refused("invalid", wrong)
  if (!isKeeper(tend)) return notKeeper("drop")
  const read = await deskOf(tend)
  if (read.kind === "refused") return refused("unreachable", read.why)
  const desk = read.desk
  const trouble = troubleIn(desk, input.trouble)
  if (trouble === null) return refused("invalid", unknownTroubleWords(input.trouble))
  const linked = linkedTo(factAt(desk, trouble.key))
  if (linked !== null) return refused("invalid", droppedLinkedWords(titleAt(desk, linked)))
  return keptOr(await drop(tend.store, trouble.key, input.why), desk, done("dropped", DROPPED), droppedLinkedWords)
}

export const first = async (tend: Tend, input: { readonly ticket: string }): Promise<Answer> => {
  const wrong = pathWrong("ticket", input.ticket)
  if (wrong !== null) return refused("invalid", wrong)
  if (tend.caller.kind !== "person") return refused("denied", FIRST_IS_HIS)
  const read = await deskOf(tend)
  if (read.kind === "refused") return refused("unreachable", read.why)
  const desk = read.desk
  const found = seenAt(desk, input.ticket)
  if (found === null) return refused("invalid", notOnMainWords(input.ticket))
  const title = titleOf(found.ticket)
  if (waitsOn(writtenOf(found.ticket.header.status), desk.asked(input.ticket), desk.worked(found.ticket)) !== "ready") return refused("invalid", notReadyWords(title))
  const written = await madeFirst(tend.store, input.ticket, tend.world.clock.now())
  return written.kind === "closed" ? refused("unreachable", NOTHING_KEPT) : done("first", firstWords(title))
}
