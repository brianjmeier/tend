// wrap-up.ts — the day's end, once per planning day, on Brian's press or in the hour after the scheduled Wrap up time. A later return leaves the choice to Brian on Day. Unfinished blocks without a running Worker go to Later; running work stays, and so does a block on tonight's list (slice 8). No Tend import.

import { isNameDone, overlaps, titleOf, type Block } from "./block"
import { laterRowOf } from "./later"
import type { Items } from "./lib/published-items"
import { lineOf, refersTo, type LogLine } from "./log"
import { hasRunOn, ranOn, type State } from "./memory"
import { latestName } from "./names"
import { isOnTonight } from "./night"
import { isStarting, startOf } from "./start"
import type { Instant, LocalTime, PlanningClock, PlanningDay } from "./time"
import { acted } from "./undo"

export const WRAP_UP = "wrap-up"
export const SKIPPED_TONIGHT = "wrap-up-skipped"
export const WRAPPED_UP = "wrapped up"
export const SKIPPED_REASON = "Tonight's Wrap up is already skipped."

/** What Wrap up left: the day after it, and the blocks it took out of the day for the calendar to drop. */
export type WrappedUp = { state: State; dropped: Block[] }

export const NO_WRAP_UP_LINE: LogLine = lineOf(0, "")

/** The Log line Wrap up wrote on a planning day, or none. */
export const wrapUpLineOf = (state: State, clock: PlanningClock, day: PlanningDay): LogLine =>
  state.log.filter((line) => line.what.startsWith(`${WRAPPED_UP} · `) && clock.dayOf(line.at) === day).at(-1) ?? NO_WRAP_UP_LINE

export const wrappedUpReasonOf = (clock: PlanningClock, line: LogLine): string => `The day is already wrapped up: it ran at ${clock.timeOf(line.at)}.`

const refuseWrappedUp = (state: State, clock: PlanningClock, day: PlanningDay): void => {
  if (isWrappedUpOn(state, day)) throw new Error(wrappedUpReasonOf(clock, wrapUpLineOf(state, clock, day)))
}

export const wrapUp = (state: State, clock: PlanningClock, items: Items, at: Instant): WrappedUp => {
  const day = clock.dayOf(at)
  const bounds = clock.boundsOf(day)
  const today = state.blocks.filter((block) => overlaps(block, bounds.start, bounds.end))
  const isDone = (block: Block): boolean => isNameDone(latestName(block.name, items))
  const isRunning = (block: Block): boolean => isStarting(startOf(state.starts, block.id))
  const isTonight = (block: Block): boolean => isOnTonight(state.night, { kind: "block", id: block.id })
  const previouslyLogged = new Set(state.log.filter((line) => line.what.startsWith("done · ") && line.refers.kind === "block" && clock.dayOf(line.at) === day).map((line) => line.refers.id))
  const finished = today.filter((block) => isDone(block) && !previouslyLogged.has(block.id))
  const leftovers = today.filter((block) => !isDone(block) && !isRunning(block) && !isTonight(block))
  const rows = leftovers.map((block) => laterRowOf(block, at, false))
  const leaving = new Set(leftovers.map((block) => block.id))
  const summary = `${WRAPPED_UP} · ${leftovers.length} to Later · ${finished.length} to the log`
  const log = [
    ...state.log,
    lineOf(at, summary),
    ...finished.map((block) => lineOf(at, `done · ${titleOf(block.name)}`, refersTo(block.id))),
    ...leftovers.map((block) => lineOf(at, `to Later · ${titleOf(block.name)}`, refersTo(block.id))),
  ]
  const after = ranOn({ ...state, blocks: state.blocks.filter((block) => !leaving.has(block.id)), later: [...state.later, ...rows], log }, WRAP_UP, day)
  if (leftovers.length === 0) return { state: after, dropped: [] }
  return { state: acted(state, after, { what: summary, before: leftovers, after: [], later: { before: [], after: rows } }, at), dropped: leftovers }
}

export const skipTonight = (state: State, clock: PlanningClock, at: Instant): State => {
  const day = clock.dayOf(at)
  refuseWrappedUp(state, clock, day)
  if (isSkippedOn(state, day)) throw new Error(SKIPPED_REASON)
  const before = state.ran[SKIPPED_TONIGHT]
  const skipped = ranOn({ ...state, log: [...state.log, lineOf(at, "Wrap up skipped tonight")] }, SKIPPED_TONIGHT, day)
  return acted(state, skipped, { what: "skipped tonight's Wrap up", before: [], after: [], rules: { before: before === undefined ? [] : [{ rule: SKIPPED_TONIGHT, day: before }], after: [{ rule: SKIPPED_TONIGHT, day }] } }, at)
}

export const isSkippedOn = (state: State, day: PlanningDay): boolean => hasRunOn(state, SKIPPED_TONIGHT, day)

export const isWrappedUpOn = (state: State, day: PlanningDay): boolean => hasRunOn(state, WRAP_UP, day)

export const isWrapUpDue = (state: State, clock: PlanningClock, time: LocalTime, now: Instant): boolean => {
  const day = clock.dayOf(now)
  if (isWrappedUpOn(state, day) || isSkippedOn(state, day)) return false
  const due = clock.timerAt(day, time)
  return now >= due && now <= due + 60 * 60 * 1000
}
