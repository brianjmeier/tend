// spec.ts — a ticket specced with Backlog from Day (slice 5, 2026-09-30). Day never files a ticket: it opens Backlog's `file-and-spec` request (tend.requests) — from the assistant's verb, or Brian's press on a row of Later — and Backlog files the ticket and opens a spec conversation with Brian. When it answers, Day keeps the ticket's key and that conversation's session, and a Log line that opens it beside the page; a row of Later becomes the ticket filed, as File as a ticket makes it. Imports block, lib/decode, lib/published-items, log, names, stable-id; types from asked, lib/request-pass, memory and time. No Tend import; nothing here reaches node.

import type { Asked, Opening } from "./asked"
import { titleOf, type BlockName } from "./block"
import { boundedLine, isRecord, isString, isTimestamp } from "./lib/decode"
import { decodeFiledAndSpeccing, FILE_AND_SPEC, fileAndSpecOf, NO_ITEMS, type FileAndSpec, type Items } from "./lib/published-items"
import type { Outcome } from "./lib/request-pass"
import { lineOf, refersTo, refersToSession, type LogLine } from "./log"
import type { State } from "./memory"
import { nameOfItem } from "./names"
import { stableIdOf } from "./stable-id"
import { writtenOf, type Instant } from "./time"

export type SpecState = "asked" | "speccing" | "refused"
/** One `file-and-spec` Day opened: its request id, the title asked, the Later row it came from ("" for the assistant's), where it stands, and — once Backlog answered — the ticket's key and the conversation's session, or the refusal. */
export type SpecAsk = { id: string; title: string; later: string; state: SpecState; key: string; sessionId: string; reason: string; at: Instant }

const STORE = "day.json"
const ID_AT_MOST = 200
const SPEC_STATES: readonly SpecState[] = ["asked", "speccing", "refused"]

export const specRequestOfRow = (rowId: string): string => `spec-${rowId}`
export const specRequestOfTitle = (title: string): string => `spec-${stableIdOf(title)}`

const refuse = (reason: string): never => { throw new Error(reason) }

const standingSpec = (state: State, id: string): SpecAsk | undefined => state.specs.find((spec) => spec.id === id)

/** The request to open with Backlog and the day with it asked; a spec asked again while Backlog has not answered reopens the same request, and one already specced is refused, saying where it is. Open `request`, then save `state`. */
export const askSpec = (state: State, ask: FileAndSpec & { id: string; later: string }, at: Instant): { state: State; request: Opening } => {
  const input = fileAndSpecOf(ask)
  const standing = standingSpec(state, ask.id)
  if (standing?.state === "speccing") return refuse(`${standing.title} is filed as ${standing.key}; its spec conversation opens from Day's Log.`)
  const spec: SpecAsk = { id: ask.id, title: input.title, later: ask.later, state: "asked", key: "", sessionId: "", reason: "", at }
  const refers = ask.later === "" ? undefined : refersTo(ask.later)
  return {
    state: { ...state, specs: [...state.specs.filter((each) => each.id !== ask.id), spec], log: [...state.log, lineOf(at, `asked Backlog to spec · ${input.title}`, refers)] },
    request: { id: ask.id, kind: FILE_AND_SPEC, input },
  }
}

/** A spec from a row of Later: the row's words as the title. */
export const askRowSpec = (state: State, rowId: string, at: Instant): { state: State; request: Opening } => {
  const row = state.later.find((each) => each.id === rowId) ?? refuse(`There is no row ${rowId} in Later.`)
  if (row.purpose === "afk") return refuse("An AFK break is not a ticket idea.")
  if (row.name.kind !== "text") return refuse(`${titleOf(row.name)} is already a ticket or a project; Backlog specs it from its own page.`)
  return askSpec(state, { id: specRequestOfRow(row.id), title: row.name.line, later: row.id }, at)
}

/** What one answer made: the spec after it, its Log line, and — for a row of Later Backlog filed — the ticket the row becomes. */
type Heard = { spec: SpecAsk; line: LogLine; renamed: BlockName | null }

const NOTHING_FILED = "Backlog answered with no ticket and no conversation."

const heardOf = (spec: SpecAsk, outcome: Exclude<Outcome<unknown>, { state: "pending" }>, at: Instant): Heard => {
  if (outcome.state === "refused") return { spec: { ...spec, state: "refused", reason: outcome.refusal }, line: lineOf(at, `Backlog did not spec · ${spec.title} · ${outcome.refusal}`), renamed: null }
  const filed = decodeFiledAndSpeccing(outcome.result)
  if (filed === null || filed.item === null) return { spec: { ...spec, state: "refused", reason: NOTHING_FILED }, line: lineOf(at, `Backlog did not spec · ${spec.title} · ${NOTHING_FILED}`), renamed: null }
  return {
    spec: { ...spec, state: "speccing", key: filed.item.key, sessionId: filed.sessionId },
    line: lineOf(at, `Backlog specs · ${filed.item.key} · ${spec.title}`, refersToSession(filed.sessionId)),
    renamed: spec.later === "" ? null : nameOfItem(filed.item, filed.source),
  }
}

/** One tick's reading of Backlog's answers: each spec it answered stands specced with its key and conversation, or refused with Backlog's words; a row of Later it came from becomes the ticket filed. Save the state, then forget `heard`. */
export const heardSpecs = (state: State, asked: Asked, at: Instant): { state: State; heard: string[] } => {
  const answers = state.specs.filter((spec) => spec.state === "asked").flatMap((spec) => {
    const outcome = asked.get(spec.id) ?? { state: "pending" as const }
    return outcome.state === "pending" ? [] : [heardOf(spec, outcome, at)]
  })
  if (answers.length === 0) return { state, heard: [] }
  const byId = new Map(answers.map((answer) => [answer.spec.id, answer.spec]))
  const renamed = new Map(answers.flatMap((answer) => (answer.renamed === null ? [] : [[answer.spec.later, answer.renamed] as const])))
  return {
    state: {
      ...state,
      specs: state.specs.map((spec) => byId.get(spec.id) ?? spec),
      later: state.later.map((row) => ({ ...row, name: renamed.get(row.id) ?? row.name })),
      log: [...state.log, ...answers.map((answer) => answer.line)],
    },
    heard: answers.map((answer) => answer.spec.id),
  }
}

/** The spec asked from a row of Later, or none. */
export const specOfRow = (specs: readonly SpecAsk[], rowId: string): SpecAsk | undefined => specs.find((spec) => spec.id === specRequestOfRow(rowId))

const isSpecced = (spec: SpecAsk, items: Items): boolean => items.items.some((item) => item.kind === "ticket" && item.key === spec.key && item.spec === "specced")

/** The specs as the assistant reads them, one a line; once Backlog publishes the ticket specced (ruling 6), it says so. */
export const specLinesOf = (specs: readonly SpecAsk[], items: Items = NO_ITEMS): string[] => specs.map((spec) => {
  if (spec.state === "speccing" && isSpecced(spec, items)) return `${spec.key} · ${spec.title} · Specced`
  if (spec.state === "speccing") return `${spec.key} · ${spec.title} · Backlog's spec conversation ${spec.sessionId} is open with Brian`
  if (spec.state === "refused") return `${spec.title} · Backlog refused: ${spec.reason}`
  return `${spec.title} · asked, Backlog has not answered`
})

export const encodeSpec = (spec: SpecAsk) => ({ ...spec, at: writtenOf(spec.at) })

const isLineOrNone = (value: unknown): boolean => value === "" || boundedLine(value, ID_AT_MOST)

export const decodeSpec = (value: unknown): SpecAsk => {
  if (!isRecord(value) || !boundedLine(value.id, ID_AT_MOST) || !boundedLine(value.title, ID_AT_MOST) || !isLineOrNone(value.later) || !SPEC_STATES.includes(value.state as SpecState) ||
      !isString(value.key) || !isLineOrNone(value.sessionId) || !isString(value.reason) || !isTimestamp(value.at)) {
    throw new Error(`A spec Day asked of Backlog in ${STORE} is not one: its request, title, row, state, key, conversation and instant.`)
  }
  return { id: value.id, title: value.title, later: value.later as string, state: value.state as SpecState, key: value.key, sessionId: value.sessionId as string, reason: value.reason, at: Date.parse(value.at) }
}
