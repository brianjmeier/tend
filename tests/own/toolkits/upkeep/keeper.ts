import { done, doneAll, placeWordsOf, refused, stampOf, thrownWords, type Answer, type Json, type Tend } from "tend"

import { askKey, asksOf, type Asked } from "./asked"
import { mainRead } from "./backlog"
import { ANSWERS_AT_LEAST, ANSWERS_AT_MOST, CONSEQUENCE_CHARS, KEY_CHARS, LABEL_CHARS, NEXT_AT_MOST, PATH_CHARS, QUESTION_CHARS, REASON_CHARS, TROUBLES_LINKED } from "./bounds"
import { drop, keptAll, link, moved, type Changed, type Kept, type Part } from "./facts"
import { waitsOn } from "./moves"
import { troublesKept, type Trouble } from "./reports"
import { titleOf, type Seen } from "./shown"
import { writtenOf, type Read } from "./written"
import {
  againWords,
  answersWords,
  ASK_ASSUMES,
  ASK_CONTEXT,
  ASKED,
  askHoldsUpWords,
  askOpenWords,
  blankWords,
  closedWords,
  DROPPED,
  handWords,
  joinedItselfWords,
  KEEPER_WAITS,
  linkedElsewhereWords,
  manyTroublesWords,
  NOTHING_KEPT,
  notOnMainWords,
  notTheKeepersWords,
  overWords,
  TICKETED,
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

const keysWrong = (keys: readonly string[]): string | null => {
  if (keys.length === 0) return blankWords("list of trouble keys")
  if (keys.length > TROUBLES_LINKED) return manyTroublesWords(keys.length, TROUBLES_LINKED)
  return keys.reduce<string | null>((found, key) => found ?? textWrong("trouble key", key, KEY_CHARS), null)
}

const pathWrong = (field: string, path: string): string | null => textWrong(field, path, PATH_CHARS)

type Desk = { readonly seen: readonly Seen[]; readonly asked: Asked; readonly troubles: readonly Trouble[]; readonly kept: readonly Kept[] }

type DeskRead = { readonly kind: "desk"; readonly desk: Desk } | { readonly kind: "refused"; readonly why: string }

const deskOf = async (tend: Tend): Promise<DeskRead> => {
  const main = await mainRead(tend).then(
    (read) => ({ kind: "read", seen: read.seen }) as const,
    (error: unknown) => ({ kind: "refused", why: thrownWords(error) }) as const,
  )
  if (main.kind === "refused") return main
  return { kind: "desk", desk: { seen: main.seen, asked: asksOf(tend), troubles: await troublesKept(tend.store), kept: await keptAll(tend.store) } }
}

const seenAt = (desk: Desk, path: string): Seen | null => {
  const found = desk.seen.find((one) => one.ticket.path === path)
  return found === undefined ? null : found
}

const titleAt = (desk: Desk, path: string): string => {
  const found = seenAt(desk, path)
  return found === null ? path : titleOf(found.ticket)
}

const factAt = (desk: Desk, part: Part): Kept | null => {
  const found = desk.kept.find((one) => one.key === part.key && one.machine === part.machine)
  return found === undefined ? null : found
}

const linkedTo = (kept: Kept | null): string | null => (kept !== null && kept.fact.kind === "ticket" ? kept.fact.path : null)

const partsOf = (trouble: Trouble): readonly Part[] => trouble.machines.map((machine) => ({ key: trouble.key, machine }))

const linkedAmong = (desk: Desk, parts: readonly Part[], but: string | null): string | null => {
  const found = parts.flatMap((part) => {
    const path = linkedTo(factAt(desk, part))
    return path === null || path === but ? [] : [path]
  })[0]
  return found === undefined ? null : found
}

type Item = { readonly rank: number; readonly order: string; readonly mark: string; readonly json: Json }

const troubleItem = (desk: Desk, trouble: Trouble): Item | null => {
  const parts = partsOf(trouble)
  const loose = parts.filter((part) => factAt(desk, part) === null)
  if (loose.length === 0) return null
  const linked = linkedAmong(desk, parts, null)
  return {
    rank: 0,
    order: `${String(1_000_000 - trouble.count).padStart(7, "0")}${trouble.firstAt}${trouble.key}`,
    mark: `trouble:${trouble.key}:${loose.map((part) => part.machine).join(",")}`,
    json: {
      kind: "trouble",
      key: trouble.key,
      title: trouble.title,
      reported: trouble.count,
      machines: trouble.machines.map(placeWordsOf),
      firstAt: trouble.firstAt,
      lastAt: trouble.lastAt,
      filedLast: `${trouble.latest.name} in ${trouble.latest.garden}, running Tend ${trouble.latest.version}`,
      waits: linked === null ? TROUBLE_WAITS : againWords(linked),
    },
  }
}

type KeeperKind = keyof typeof KEEPER_WAITS

const RANKS: { readonly [Kind in KeeperKind]: number } = { "needs-triage": 1, "in-review": 2, unreadable: 3, "needs-info": 4 }

const keeperKindOf = (read: Read): KeeperKind | null => {
  if (read.kind === "unreadable") return "unreadable"
  const written = read.written
  return written === "needs-triage" || written === "in-review" || written === "needs-info" ? written : null
}

const linkedCount = (desk: Desk, path: string): number => new Set(desk.kept.filter((one) => linkedTo(one) === path).map((one) => one.key)).size

const ticketItem = (desk: Desk, one: Seen): Item | null => {
  const path = one.ticket.path
  const read = writtenOf(one.ticket.header.status)
  const waits = waitsOn(read, desk.asked(path))
  if (waits !== "keeper" && waits !== "unreadable") return null
  const kind = keeperKindOf(read)
  if (kind === null) return null
  return {
    rank: RANKS[kind],
    order: `${one.ticket.header.created === null ? "9999" : one.ticket.header.created}${path}`,
    mark: `ticket:${path}:${kind}`,
    json: {
      kind: "ticket",
      ticket: path,
      title: titleOf(one.ticket),
      status: read.kind === "written" ? read.written : `cannot be read: ${read.status}`,
      created: one.ticket.header.created,
      troubles: linkedCount(desk, path),
      namedByCommitAt: one.named === null ? null : new Date(one.named * 1000).toISOString(),
      waits: KEEPER_WAITS[kind],
    },
  }
}

const waitingIn = (desk: Desk): readonly Item[] =>
  [...desk.troubles.map((trouble) => troubleItem(desk, trouble)), ...desk.seen.map((one) => ticketItem(desk, one))]
    .flatMap((item) => (item === null ? [] : [item]))
    .sort((one, other) => one.rank - other.rank || one.order.localeCompare(other.order))

export const next = async (tend: Tend): Promise<Answer> => {
  if (!isKeeper(tend)) return notKeeper("next")
  const read = await deskOf(tend)
  if (read.kind === "refused") return refused("unreachable", read.why)
  const items = waitingIn(read.desk)
  return doneAll({ items: items.slice(0, NEXT_AT_MOST).map((item) => item.json), total: items.length })
}

export const waitingFor = async (tend: Tend): Promise<Answer> => {
  if (!isKeeper(tend)) return notKeeper("waiting")
  const read = await deskOf(tend)
  if (read.kind === "refused") return refused("unreachable", read.why)
  const items = waitingIn(read.desk)
  return done("waiting", { marks: items.map((item) => item.mark), words: handWords(items.length) })
}

const keptOr = (changed: readonly Changed[], desk: Desk, then: Answer): Answer => {
  if (changed.some((one) => one.kind === "closed")) return refused("unreachable", NOTHING_KEPT)
  const lost = changed.find((one) => one.kind === "linked elsewhere")
  return lost !== undefined && lost.kind === "linked elsewhere" ? refused("invalid", linkedElsewhereWords(titleAt(desk, lost.path))) : then
}

const troubleIn = (desk: Desk, key: string): Trouble | null => {
  const found = desk.troubles.find((one) => one.key === key)
  return found === undefined ? null : found
}

export const ticket = async (tend: Tend, input: { readonly ticket: string; readonly troubles: readonly string[] }): Promise<Answer> => {
  const wrong = pathWrong("ticket", input.ticket) ?? keysWrong(input.troubles)
  if (wrong !== null) return refused("invalid", wrong)
  if (!isKeeper(tend)) return notKeeper("ticket")
  const read = await deskOf(tend)
  if (read.kind === "refused") return refused("unreachable", read.why)
  const desk = read.desk
  if (seenAt(desk, input.ticket) === null) return refused("invalid", notOnMainWords(input.ticket))
  const unknown = input.troubles.find((key) => troubleIn(desk, key) === null)
  if (unknown !== undefined) return refused("invalid", unknownTroubleWords(unknown))
  const parts = desk.troubles.filter((one) => input.troubles.includes(one.key)).flatMap(partsOf)
  const elsewhere = linkedAmong(desk, parts, input.ticket)
  if (elsewhere !== null) return refused("invalid", linkedElsewhereWords(titleAt(desk, elsewhere)))
  return keptOr(await Promise.all(parts.map((part) => link(tend.store, part, input.ticket))), desk, done("ticketed", TICKETED))
}

export const join = async (tend: Tend, input: { readonly ticket: string; readonly into: string }): Promise<Answer> => {
  const wrong = pathWrong("ticket", input.ticket) ?? pathWrong("ticket to join into", input.into)
  if (wrong !== null) return refused("invalid", wrong)
  if (!isKeeper(tend)) return notKeeper("join")
  if (input.ticket === input.into) return refused("invalid", joinedItselfWords)
  const read = await deskOf(tend)
  if (read.kind === "refused") return refused("unreachable", read.why)
  const desk = read.desk
  if (seenAt(desk, input.into) === null) return refused("invalid", notOnMainWords(input.into))
  const parts = desk.kept.filter((one) => linkedTo(one) === input.ticket)
  const changed = await Promise.all(parts.map((part) => moved(tend.store, part, input.ticket, input.into)))
  return keptOr(changed, desk, done("joined", ticketsJoinedWords(new Set(parts.map((part) => part.key)).size)))
}

type Given = { readonly label: string; readonly consequence: string }

const answersWrong = (answers: readonly Given[]): string | null => {
  if (answers.length < ANSWERS_AT_LEAST || answers.length > ANSWERS_AT_MOST) return answersWords(answers.length, ANSWERS_AT_LEAST, ANSWERS_AT_MOST)
  return answers.reduce<string | null>((found, one, at) => found ?? textWrong(`label of answer ${at + 1}`, one.label, LABEL_CHARS) ?? textWrong(`consequence of answer ${at + 1}`, one.consequence, CONSEQUENCE_CHARS), null)
}

const askWrong = (desk: Desk, path: string): string | null => {
  const found = seenAt(desk, path)
  if (found === null) return notOnMainWords(path)
  const waits = waitsOn(writtenOf(found.ticket.header.status), desk.asked(path))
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
  const wrong = keysWrong([input.trouble]) ?? textWrong("reason", input.why, REASON_CHARS)
  if (wrong !== null) return refused("invalid", wrong)
  if (!isKeeper(tend)) return notKeeper("drop")
  const read = await deskOf(tend)
  if (read.kind === "refused") return refused("unreachable", read.why)
  const desk = read.desk
  const trouble = troubleIn(desk, input.trouble)
  if (trouble === null) return refused("invalid", unknownTroubleWords(input.trouble))
  const linked = linkedAmong(desk, partsOf(trouble), null)
  if (linked !== null) return refused("invalid", linkedElsewhereWords(titleAt(desk, linked)))
  return keptOr(await Promise.all(partsOf(trouble).map((part) => drop(tend.store, part, input.why))), desk, done("dropped", DROPPED))
}
