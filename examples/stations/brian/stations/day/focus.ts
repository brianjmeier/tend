// focus.ts — whether a running block is in today's plan or has left its focus. Back-burner on a block whose worker Workers accepted stamps it `back-burner` with the instant it left focus; Bring back takes the stamp away, and a block with no stamp is planned. Each press is one entry in the edit history; the block, its worker and its span stay as they were. A back-burner block past one day stands on the closure list, in the order each left focus, kept in the store for the planner to word — the list is a rule, never a model's. Imports block, lib/decode, log, start, time, undo; types from memory. No Tend import; nothing here reaches node.

import { titleOf, type Block } from "./block"
import { cutByPlus, hasLength, type Span } from "./cutting"
import { boundedLine, isRecord, isTimestamp } from "./lib/decode"
import { lineOf, logged, refersTo } from "./log"
import type { State } from "./memory"
import { startOf } from "./start"
import { writtenOf, type Instant, type PlanningClock } from "./time"
import { acted } from "./undo"

export type FocusState = "planned" | "back-burner"
/** Where a block stands against today's focus: `leftFocusAt` is the instant Back-burner was pressed. */
export type FocusStamp = { block: string; focusState: FocusState; leftFocusAt: Instant }
/** A back-burner block on the closure list: when it left focus, and when it was listed. */
export type Closing = { block: string; leftFocusAt: Instant; listedAt: Instant }

export const PLANNED: FocusStamp = { block: "", focusState: "planned", leftFocusAt: 0 }

const STORE = "day.json"
const ID_AT_MOST = 200
const CLOSURE_AFTER = 24 * 60 * 60 * 1000

export const focusOf = (focus: readonly FocusStamp[], blockId: string): FocusStamp => focus.find((stamp) => stamp.block === blockId) ?? PLANNED

export const isBackBurner = (stamp: FocusStamp): boolean => stamp.focusState === "back-burner"

const blockIn = (state: State, id: string): Block => {
  const block = state.blocks.find((each) => each.id === id)
  if (block === undefined) throw new Error(`There is no block ${id} in the day.`)
  return block
}

export const backBurner = (state: State, id: string, at: Instant): State => {
  const block = blockIn(state, id)
  const title = titleOf(block.name)
  if (startOf(state.starts, id).state !== "accepted") throw new Error(`${title} has no worker running: Back-burner sets aside a block whose worker runs.`)
  if (isBackBurner(focusOf(state.focus, id))) throw new Error(`${title} is already on the back burner.`)
  const stamp: FocusStamp = { block: id, focusState: "back-burner", leftFocusAt: at }
  const burned = { ...state, focus: [...state.focus, stamp], log: logged(state, at, `back-burner · ${title}`, id) }
  return acted(state, burned, { what: `back-burnered ${title}`, before: [], after: [], focus: { before: [], after: [stamp] } }, at)
}

export const bringBack = (state: State, id: string, clock: PlanningClock, rail: Span, at: Instant): State => {
  const block = blockIn(state, id)
  const title = titleOf(block.name)
  const stamp = focusOf(state.focus, id)
  if (!isBackBurner(stamp)) throw new Error(`${title} is not on the back burner.`)
  const hasPassed = block.end <= at
  const planned = state.blocks.filter((each) => each.id !== id && !isBackBurner(focusOf(state.focus, each.id)))
  const span = hasPassed ? cutByPlus(planned, rail, at) : { start: block.start, end: block.end }
  if (!hasLength(span)) throw new Error(`${title} stays on the back burner: no empty time remains today.`)
  const next = hasPassed ? { ...block, start: span.start, end: span.end } : block
  const oldTime = `${clock.timeOf(block.start)} – ${clock.timeOf(block.end)}`
  const newTime = `${clock.timeOf(next.start)} – ${clock.timeOf(next.end)}`
  const words = `brought back · ${title}${hasPassed ? ` · ${oldTime} → ${newTime}` : ""}`
  const brought = { ...state, blocks: state.blocks.map((each) => each.id === id ? next : each), focus: state.focus.filter((each) => each.block !== id), log: logged(state, at, words, id) }
  return closedState(acted(state, brought, { what: `brought back ${title}`, before: hasPassed ? [block] : [], after: hasPassed ? [next] : [], focus: { before: [stamp], after: [] } }, at), at)
}

const byLeavingFocus = (left: FocusStamp, right: FocusStamp): number => left.leftFocusAt - right.leftFocusAt || (left.block < right.block ? -1 : 1)

const isSameList = (left: readonly Closing[], right: readonly Closing[]): boolean =>
  left.length === right.length && left.every((entry, index) => entry.block === right[index]!.block && entry.listedAt === right[index]!.listedAt)

/** The closure list as the rule stands it now: every back-burner block still in the day that left focus more than a day ago, each newly listed logged. The same state when nothing changed. */
export const closedState = (state: State, now: Instant): State => {
  const inDay = new Set(state.blocks.map((block) => block.id))
  const listed = new Map(state.closure.map((entry) => [entry.block, entry]))
  const aged = state.focus.filter((stamp) => isBackBurner(stamp) && inDay.has(stamp.block) && now - stamp.leftFocusAt > CLOSURE_AFTER).sort(byLeavingFocus)
  const closure = aged.map((stamp): Closing => ({ block: stamp.block, leftFocusAt: stamp.leftFocusAt, listedAt: listed.get(stamp.block)?.listedAt ?? now }))
  if (isSameList(closure, state.closure)) return state
  const added = closure.filter((entry) => !listed.has(entry.block)).map((entry) => lineOf(now, `back-burner past a day · ${titleOf(blockIn(state, entry.block).name)}`, refersTo(entry.block)))
  return { ...state, closure, log: [...state.log, ...added] }
}

export const encodeFocus = (stamp: FocusStamp) => ({ ...stamp, leftFocusAt: writtenOf(stamp.leftFocusAt) })

export const encodeClosing = (entry: Closing) => ({ ...entry, leftFocusAt: writtenOf(entry.leftFocusAt), listedAt: writtenOf(entry.listedAt) })

const FOCUS_STATES: readonly FocusState[] = ["planned", "back-burner"]

const isStampOnDisk = (value: unknown): value is { block: string; focusState: FocusState; leftFocusAt: string } =>
  isRecord(value) && boundedLine(value.block, ID_AT_MOST) && FOCUS_STATES.includes(value.focusState as FocusState) && isTimestamp(value.leftFocusAt)

export const decodeFocus = (value: unknown): FocusStamp => {
  if (!isStampOnDisk(value)) throw new Error(`A back-burner stamp in ${STORE} is not one: a block, back-burner or planned, and the UTC instant it left focus.`)
  return { block: value.block, focusState: value.focusState, leftFocusAt: Date.parse(value.leftFocusAt) }
}

const isClosingOnDisk = (value: unknown): value is { block: string; leftFocusAt: string; listedAt: string } =>
  isRecord(value) && boundedLine(value.block, ID_AT_MOST) && isTimestamp(value.leftFocusAt) && isTimestamp(value.listedAt)

export const decodeClosing = (value: unknown): Closing => {
  if (!isClosingOnDisk(value)) throw new Error(`An entry on the closure list in ${STORE} is not one: a block, when it left focus and when it was listed, UTC instants.`)
  return { block: value.block, leftFocusAt: Date.parse(value.leftFocusAt), listedAt: Date.parse(value.listedAt) }
}
