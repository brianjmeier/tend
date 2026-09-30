// later.ts — what is on Brian's radar but not today, and never running — a block with a worker asked for or running is refused, pointed at Back-burner: a row is an item the publisher published (a ticket, a project) or a line of text — an idea — stamped with when it came here, `parked` when Park set it aside. The acts over it and the day, each one entry in the edit history: Later takes a block out of today, Park sets aside the block in progress, Plan puts a row back into today at the first empty time from now (the rule `+` cuts by), Drop takes a block or a row away. Filing an idea as a ticket is a durable `file-ticket` request to the publisher (tend.requests, keyed by the row's id), opened on Brian's press and read back off what Day asked on a later tick — the tracker is the publisher's business, never Day's. Imports block, cutting, lib/decode, lib/published-items, log, names, start, time, undo; types from asked, lib/request-pass and memory. No Tend import; nothing here reaches node.

import type { Asked, Opening } from "./asked"
import { afkBlockOf } from "./afk"
import { decodeName, encodeName, isInProgress, titleOf, type Block, type BlockName } from "./block"
import { cutByPlus, emptyTimeAt, hasLength, NO_SPAN, type Span } from "./cutting"
import { boundedLine, isRecord, isString, isTimestamp } from "./lib/decode"
import { decodeResolved, FILE_TICKET, type FileTicket } from "./lib/published-items"
import type { Outcome } from "./lib/request-pass"
import { lineOf, logged, refersTo } from "./log"
import type { State } from "./memory"
import { nameOfItem } from "./names"
import { isStarting, startOf } from "./start"
import { writtenOf, type Instant, type PlanningClock } from "./time"
import { acted, LATER_UNTOUCHED } from "./undo"

/** `at` is when the row came into Later, or when Park last set it aside; `isFiling` while the publisher has not answered a press to file it, and `reason` what it answered when it refused. */
export type LaterRow = { id: string; name: BlockName; at: Instant; isParked: boolean; isFiling: boolean; reason: string; repository?: string; purpose?: "afk"; durationMs?: number; goalId?: string }

/** What an act took out of the day: the blocks the calendar is to drop. */
export type Moved = { state: State; dropped: Block[] }
/** What Plan put into the day: the block the calendar is to cut. */
export type Planned = { state: State; cut: Block[] }

const STORE = "day.json"
const ID_AT_MOST = 200

export const FILE_REQUEST = (rowId: string): string => `file-${rowId}`

const blockIn = (state: State, id: string): Block => {
  const block = state.blocks.find((each) => each.id === id)
  if (block === undefined) throw new Error(`There is no block ${id} in the day.`)
  return block
}

const rowIn = (state: State, id: string): LaterRow => {
  const row = state.later.find((each) => each.id === id)
  if (row === undefined) throw new Error(`There is no row ${id} in Later.`)
  return row
}

export const laterRowOf = (block: Block, at: Instant, isParked: boolean): LaterRow => ({
  id: block.id, name: block.name, at, isParked, isFiling: false, reason: "",
  ...(block.repository ? { repository: block.repository } : {}),
  ...(block.purpose === undefined ? {} : { purpose: block.purpose }),
  ...(block.purpose === "afk" ? { durationMs: block.end - block.start } : {}),
  ...(block.goalId === undefined ? {} : { goalId: block.goalId }),
})

/** A block out of today into Later, as a row: one act, the block and the row in one entry. A block with a worker asked for or running never goes. */
const intoLater = (state: State, block: Block, row: LaterRow, words: { what: string; log: string }, at: Instant): Moved => {
  if (afkBlockOf(state.afk) === block.id) throw new Error("Back from AFK before moving this planned break.")
  if (isStarting(startOf(state.starts, block.id))) throw new Error(`${titleOf(block.name)} has a worker: Later holds only work that is not running; Back-burner sets it beside the plan.`)
  const moved = { ...state, blocks: state.blocks.filter((each) => each.id !== block.id), later: [...state.later, row], log: logged(state, at, words.log, block.id) }
  return { state: acted(state, moved, { what: words.what, before: [block], after: [], later: { before: [], after: [row] } }, at), dropped: [block] }
}

export const toLater = (state: State, id: string, at: Instant): Moved => {
  const block = blockIn(state, id)
  const title = titleOf(block.name)
  return intoLater(state, block, laterRowOf(block, at, false), { what: `moved ${title} to Later`, log: `block to Later · ${title}` }, at)
}

export const parkBlock = (state: State, id: string, clock: PlanningClock, at: Instant): Moved => {
  const block = blockIn(state, id)
  const title = titleOf(block.name)
  if (!isInProgress(block, at)) throw new Error(`${title} is not in progress: Park sets aside the block you are in; Later moves one out of today.`)
  const time = clock.timeOf(at)
  return intoLater(state, block, laterRowOf(block, at, true), { what: `parked ${title} at ${time}`, log: `block parked · ${title} · ${time}` }, at)
}

/** A new row straight into Later, one act: an idea Brian took from a proposal. */
export const addLaterRow = (state: State, row: LaterRow, at: Instant): State => {
  if (state.later.some((each) => each.id === row.id) || state.blocks.some((each) => each.id === row.id)) throw new Error(`${row.id} already stands in the day or in Later.`)
  const title = titleOf(row.name)
  const added = { ...state, later: [...state.later, row], log: logged(state, at, `into Later · ${title}`, row.id) }
  return acted(state, added, { what: `put ${title} in Later`, before: [], after: [], later: { before: [], after: [row] } }, at)
}

/** The rows of Later older than yesterday, on the closure list beside the back-burner blocks past a day. */
export const staleLaterOf = (state: State, clock: PlanningClock, now: Instant): LaterRow[] => {
  const yesterday = clock.dayOf(clock.boundsOf(clock.dayOf(now)).start - 1)
  return state.later.filter((row) => clock.dayOf(row.at) < yesterday)
}

const withRow = (state: State, row: LaterRow): LaterRow[] => state.later.map((each) => (each.id === row.id ? row : each))

export const parkRow = (state: State, id: string, at: Instant): State => {
  const row = rowIn(state, id)
  const title = titleOf(row.name)
  const parked = { ...row, at, isParked: true }
  return acted(state, { ...state, later: withRow(state, parked), log: logged(state, at, `parked · ${title}`, id) }, { what: `parked ${title}`, before: [], after: [], later: { before: [row], after: [parked] } }, at)
}

export const planRow = (state: State, id: string, rail: Span, clock: PlanningClock, at: Instant): Planned => {
  const row = rowIn(state, id)
  const title = titleOf(row.name)
  const span = row.purpose === "afk" && row.durationMs !== undefined
    ? freeForDuration(state.blocks, rail, at, row.durationMs)
    : cutByPlus(state.blocks, rail, at)
  if (!hasLength(span)) throw new Error(row.purpose === "afk" ? `There is no free span long enough today to plan ${title} into.` : `There is no empty time left today to plan ${title} into.`)
  return planRowAt(state, id, span, clock, at)
}

/** A row of Later put into today at a span already chosen — by the rule Plan cuts by, or in a proposal Brian took. */
export const planRowAt = (state: State, id: string, span: Span, clock: PlanningClock, at: Instant, goalId = ""): Planned => {
  const row = rowIn(state, id)
  const title = titleOf(row.name)
  if (!hasLength(span)) throw new Error("A block ends after it starts.")
  const goal = goalId === "" ? row.goalId : goalId
  const block: Block = { id: row.id, name: row.name, start: span.start, end: span.end, reason: "", repository: row.repository ?? "", ...(row.purpose === undefined ? {} : { purpose: row.purpose }), ...(goal === undefined ? {} : { goalId: goal }) }
  const label = `${clock.timeOf(span.start)} – ${clock.timeOf(span.end)}`
  const planned = { ...state, blocks: [...state.blocks, block], later: state.later.filter((each) => each.id !== id), log: logged(state, at, `planned · ${title} · ${label}`, id) }
  return { state: acted(state, planned, { what: `planned ${title} ${label}`, before: [], after: [block], later: { before: [row], after: [] } }, at), cut: [block] }
}

/** A planned break keeps its duration after Later; skip short gaps rather than quietly shorten it. */
export const freeForDuration = (blocks: readonly Block[], rail: Span, at: Instant, durationMs: number): Span => {
  let cursor = at
  while (cursor < rail.end) {
    const first = cutByPlus(blocks, rail, cursor)
    if (!hasLength(first)) return NO_SPAN
    const empty = emptyTimeAt(first.start, blocks, rail)
    if (empty.end - first.start >= durationMs) return { start: first.start, end: first.start + durationMs }
    cursor = empty.end
  }
  return NO_SPAN
}

export const dropBlock = (state: State, id: string, at: Instant): Moved => {
  const block = blockIn(state, id)
  if (afkBlockOf(state.afk) === block.id) throw new Error("Back from AFK before dropping this planned break.")
  const title = titleOf(block.name)
  const dropped = { ...state, blocks: state.blocks.filter((each) => each.id !== id), log: logged(state, at, `block dropped · ${title}`, id) }
  return { state: acted(state, dropped, { what: `dropped ${title}`, before: [block], after: [], later: LATER_UNTOUCHED }, at), dropped: [block] }
}

export const dropRow = (state: State, id: string, at: Instant): State => {
  const row = rowIn(state, id)
  const title = titleOf(row.name)
  const dropped = { ...state, later: state.later.filter((each) => each.id !== id), log: logged(state, at, `dropped from Later · ${title}`, id) }
  return acted(state, dropped, { what: `dropped ${title} from Later`, before: [], after: [], later: { before: [row], after: [] } }, at)
}

/** Brian's press to file an idea: the request to open with the publisher, and the row filing until it answers. A request to another station, not an edit of the day: no entry in the edit history. Open `request`, then save `state`. */
export const fileRow = (state: State, id: string, at: Instant): { state: State; request: Opening } => {
  const row = rowIn(state, id)
  if (row.purpose === "afk") throw new Error("An AFK break is not a ticket idea.")
  const title = titleOf(row.name)
  if (row.name.kind !== "text") throw new Error(`${title} is already a ticket or a project; only an idea is filed.`)
  return {
    state: { ...state, later: withRow(state, { ...row, isFiling: true, reason: "" }), log: logged(state, at, `filing as a ticket · ${title}`, id) },
    request: { id: FILE_REQUEST(row.id), kind: FILE_TICKET, input: { title: row.name.line } satisfies FileTicket },
  }
}

type Answered = { row: LaterRow; log: string }

const answeredOf = (row: LaterRow, outcome: Outcome<unknown>): Answered => {
  const title = titleOf(row.name)
  if (outcome.state === "refused") return { row: { ...row, isFiling: false, reason: outcome.refusal }, log: `not filed · ${title} · ${outcome.refusal}` }
  const filed = decodeResolved(outcome.state === "settled" ? outcome.result : null)
  if (filed.item === null) return { row: { ...row, isFiling: false, reason: "Nothing was filed." }, log: `not filed · ${title} · Nothing was filed.` }
  return { row: { ...row, name: nameOfItem(filed.item, filed.source), isFiling: false, reason: "" }, log: `filed as a ticket · ${title} · ${filed.item.key}` }
}

const isFiling = (row: LaterRow): boolean => row.isFiling

/** One tick's reading of the publisher's answers: each filing row it answered becomes the ticket it filed, or keeps its words with the reason. Save the state, then forget `heard`: the requests whose answers were read here. */
export const filedState = (state: State, asked: Asked, at: Instant): { state: State; heard: string[] } => {
  const answers = state.later.filter(isFiling).flatMap((row): Answered[] => {
    const outcome = asked.get(FILE_REQUEST(row.id)) ?? { state: "pending" }
    return outcome.state === "pending" ? [] : [answeredOf(row, outcome)]
  })
  if (answers.length === 0) return { state, heard: [] }
  const byId = new Map(answers.map((answer) => [answer.row.id, answer.row]))
  return {
    state: { ...state, later: state.later.map((row) => byId.get(row.id) ?? row), log: [...state.log, ...answers.map((answer) => lineOf(at, answer.log, refersTo(answer.row.id)))] },
    heard: answers.map((answer) => FILE_REQUEST(answer.row.id)),
  }
}

/** Whether an answer Day did not read is kept for its row: the row stands in Later but is not filing — the press opened the request and Day stopped before it saved the row filing — so the next press opens the same id, finds the answer that stands and reads it back, and the publisher never files a second ticket. Any other answer nothing will read is forgotten. */
export const isKeptForRow = (state: State, requestId: string): boolean =>
  state.later.some((row) => FILE_REQUEST(row.id) === requestId && !row.isFiling)

export const encodeLaterRow = (row: LaterRow) => ({ ...row, name: encodeName(row.name), at: writtenOf(row.at) })

const isLaterRow = (value: unknown): value is Record<string, unknown> & { id: string; at: string; isParked: boolean; isFiling: boolean; reason: string; repository?: string; purpose?: "afk"; durationMs?: number; goalId?: string } =>
  isRecord(value) && boundedLine(value.id, ID_AT_MOST) && isTimestamp(value.at) && typeof value.isParked === "boolean" && typeof value.isFiling === "boolean" && isString(value.reason) && (value.repository === undefined || boundedLine(value.repository, ID_AT_MOST)) && (value.purpose === undefined || value.purpose === "afk") && (value.durationMs === undefined || (Number.isSafeInteger(value.durationMs) && (value.durationMs as number) > 0)) && (value.goalId === undefined || boundedLine(value.goalId, ID_AT_MOST))

export const decodeLaterRow = (value: unknown): LaterRow => {
  if (!isLaterRow(value)) throw new Error(`A row in Later in ${STORE} is not one: an id, a name, a UTC instant, and whether it is parked or filing.`)
  return { id: value.id, name: decodeName(value.name), at: Date.parse(value.at), isParked: value.isParked, isFiling: value.isFiling, reason: value.reason, ...(value.repository ? { repository: value.repository } : {}), ...(value.purpose === undefined ? {} : { purpose: value.purpose }), ...(value.durationMs === undefined ? {} : { durationMs: value.durationMs }), ...(value.goalId === undefined ? {} : { goalId: value.goalId }) }
}
