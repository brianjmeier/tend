
import type { Asked, Opening } from "./asked"
import { boundedLine, isRecord, isString, isTimestamp } from "./lib/decode"
import { decodeBlocking, REBLOCK, UNBLOCK, type Blocking } from "./lib/item-shapes"
import type { Outcome } from "./lib/request-pass"
import { lineOf } from "./log"
import type { State } from "./memory"
import { stableIdOf } from "./stable-id"
import { writtenOf, type Instant } from "./time"
import { acted } from "./undo"

export type UnblockState = "asked" | "unblocked" | "refused" | "reblocking"
export type UnblockAsk = Blocking & { id: string; state: UnblockState; reason: string; at: Instant }

const STORE = "day.json"
const ID_AT_MOST = 200
const UNBLOCK_STATES: readonly UnblockState[] = ["asked", "unblocked", "refused", "reblocking"]

const refuse = (reason: string): never => { throw new Error(reason) }

export const reblockRequestOf = (id: string): string => `reblock-${id}`

const pairOf = (ask: Blocking): string => `${ask.blockedBy} blocking ${ask.key}`

const isStanding = (ask: UnblockAsk): boolean => ask.state === "asked" || ask.state === "reblocking"

export const standingUnblockOf = (unblocks: readonly UnblockAsk[], asked: Blocking): UnblockAsk | undefined =>
  unblocks.find((ask) => ask.key === asked.key && ask.blockedBy === asked.blockedBy && isStanding(ask))

export const askUnblock = (state: State, asked: Blocking, at: Instant): { state: State; request: Opening } => {
  const blocking = decodeBlocking({ key: asked.key, blockedBy: asked.blockedBy }) ?? refuse("Name the ticket and the one that blocks it, each by its key.")
  if (standingUnblockOf(state.unblocks, blocking) !== undefined) return refuse(`Backlog was already asked to remove ${pairOf(blocking)}.`)
  const ask: UnblockAsk = { id: `unblock-${stableIdOf(`${pairOf(blocking)} ${at}`)}`, ...blocking, state: "asked", reason: "", at }
  const next = { ...state, unblocks: [...state.unblocks, ask], log: [...state.log, lineOf(at, `asked Backlog to remove ${pairOf(ask)}`)] }
  return {
    state: acted(state, next, { what: `removed ${pairOf(ask)}`, before: [], after: [], unblocks: { before: [], after: [ask] } }, at),
    request: { id: ask.id, kind: UNBLOCK, input: blocking },
  }
}

export const unblockTaken = (state: State, asked: Blocking, at: Instant): { state: State; cut: never[]; asks: Opening[] } => {
  const taken = askUnblock(state, asked, at)
  return { state: taken.state, cut: [], asks: [taken.request] }
}

type Answered = Exclude<Outcome<unknown>, { state: "pending" }>
type Heard = { askId: string; ask: UnblockAsk | null; line: string; requestId: string }

const answerOf = (asked: Asked, id: string): Answered | null => {
  const outcome = asked.get(id)
  return outcome === undefined || outcome.state === "pending" ? null : outcome
}

const heardUnblockOf = (ask: UnblockAsk, outcome: Answered): Heard =>
  outcome.state === "refused"
    ? { askId: ask.id, ask: { ...ask, state: "refused", reason: outcome.refusal }, line: `Backlog did not remove ${pairOf(ask)} · ${outcome.refusal}`, requestId: ask.id }
    : { askId: ask.id, ask: { ...ask, state: "unblocked" }, line: `Backlog removed ${pairOf(ask)}`, requestId: ask.id }

const heardReblockOf = (ask: UnblockAsk, outcome: Answered): Heard =>
  outcome.state === "refused"
    ? { askId: ask.id, ask: { ...ask, reason: outcome.refusal }, line: `Backlog did not put back ${pairOf(ask)} · ${outcome.refusal}`, requestId: reblockRequestOf(ask.id) }
    : { askId: ask.id, ask: null, line: `Backlog put back ${pairOf(ask)}`, requestId: reblockRequestOf(ask.id) }

const HEARINGS: Readonly<Record<UnblockState, (ask: UnblockAsk, asked: Asked) => Heard[]>> = {
  asked: (ask, asked) => {
    const outcome = answerOf(asked, ask.id)
    return outcome === null ? [] : [heardUnblockOf(ask, outcome)]
  },
  reblocking: (ask, asked) => {
    const outcome = ask.reason === "" ? answerOf(asked, reblockRequestOf(ask.id)) : null
    return outcome === null ? [] : [heardReblockOf(ask, outcome)]
  },
  unblocked: () => [],
  refused: () => [],
}

const lateAnswersOf = (state: State, asked: Asked): string[] =>
  state.unblocks.filter((ask) => ask.state === "reblocking" && answerOf(asked, ask.id) !== null).map((ask) => ask.id)

export const heardUnblocks = (state: State, asked: Asked, at: Instant): { state: State; heard: string[] } => {
  const heard = state.unblocks.flatMap((ask) => HEARINGS[ask.state](ask, asked))
  const late = lateAnswersOf(state, asked)
  if (heard.length === 0) return { state, heard: late }
  const byId = new Map(heard.map((each) => [each.askId, each.ask] as const))
  const unblocks = state.unblocks.flatMap((ask) => {
    if (!byId.has(ask.id)) return [ask]
    const next = byId.get(ask.id) ?? null
    return next === null ? [] : [next]
  })
  return { state: { ...state, unblocks, log: [...state.log, ...heard.map((each) => lineOf(at, each.line))] }, heard: [...heard.map((each) => each.requestId), ...late] }
}

export const unblockOpeningsOf = (state: State): Opening[] => state.unblocks.flatMap((ask): Opening[] => {
  const input: Blocking = { key: ask.key, blockedBy: ask.blockedBy }
  if (ask.state === "asked") return [{ id: ask.id, kind: UNBLOCK, input }]
  if (ask.state === "reblocking" && ask.reason === "") return [{ id: reblockRequestOf(ask.id), kind: REBLOCK, input }]
  return []
})

const LINES: Readonly<Record<UnblockState, (ask: UnblockAsk) => string>> = {
  asked: (ask) => `${ask.key} · ${ask.blockedBy} blocks it · asked, Backlog has not answered`,
  unblocked: (ask) => `${ask.key} · ${ask.blockedBy} no longer blocks it`,
  refused: (ask) => `${ask.key} · ${ask.blockedBy} still blocks it · Backlog refused: ${ask.reason}`,
  reblocking: (ask) => `${ask.key} · ${ask.blockedBy} is being put back by Brian's undo`,
}

export const unblockLinesOf = (unblocks: readonly UnblockAsk[]): string[] => unblocks.map((ask) => LINES[ask.state](ask))

export const encodeUnblock = (ask: UnblockAsk) => ({ ...ask, at: writtenOf(ask.at) })

export const decodeUnblock = (value: unknown): UnblockAsk => {
  const blocking = isRecord(value) ? decodeBlocking({ key: value.key, blockedBy: value.blockedBy }) : null
  if (!isRecord(value) || blocking === null || !boundedLine(value.id, ID_AT_MOST) || !UNBLOCK_STATES.includes(value.state as UnblockState) || !isString(value.reason) || !isTimestamp(value.at)) {
    throw new Error(`A blocker Day asked Backlog to remove in ${STORE} is not one: its request, the ticket, its blocker, its state and instant.`)
  }
  return { id: value.id, ...blocking, state: value.state as UnblockState, reason: value.reason, at: Date.parse(value.at) }
}
