// wrap-up.ts — the day's end, once per planning day, on Brian's press or at the Wrap up time. What is left over today — not done, and no worker asked for or running — leaves the day for Later, a row each; what finished is filed to the Log, a line each, and stays drawn where it stood; running work stays where it is, and the north is not moved. One press is one entry in the edit history. The planning day keys it: once it ran, nothing runs it again that day, an undo included. Skip tonight skips that evening's run and leaves the press. When the evening run is due: from the instant the Wrap up time is today (a time the clocks skip shifts forward) until it ran or was skipped. Merged blocks join what finished once Day reads review states (B4). Imports block, later, memory, names, start, undo; types from lib/published-items and time. No Tend import; nothing here reaches node.

import { isNameDone, titleOf, type Block } from "./block"
import { laterRowOf } from "./later"
import type { Items } from "./lib/published-items"
import { hasRunOn, ranOn, type State } from "./memory"
import { latestName } from "./names"
import { isStarting, startOf } from "./start"
import type { Instant, LocalTime, PlanningClock, PlanningDay } from "./time"
import { acted } from "./undo"

export const WRAP_UP = "wrap-up"
export const SKIPPED_TONIGHT = "wrap-up-skipped"
export const WRAPPED_UP = "wrapped up"

/** What Wrap up left: the day after it, and the blocks it took out of the day for the calendar to drop. */
export type WrappedUp = { state: State; dropped: Block[] }

const isToday = (block: Block, bounds: { start: Instant; end: Instant }): boolean => block.start < bounds.end && block.end > bounds.start

type LogLine = State["log"][number]

export const NO_WRAP_UP_LINE: LogLine = { at: 0, what: "" }

/** The Log line Wrap up wrote on a planning day, or none. */
export const wrapUpLineOf = (state: State, clock: PlanningClock, day: PlanningDay): LogLine =>
  state.log.find((line) => line.what.startsWith(`${WRAPPED_UP} · `) && clock.dayOf(line.at) === day) ?? NO_WRAP_UP_LINE

export const wrappedUpReasonOf = (clock: PlanningClock, line: LogLine): string => `The day is already wrapped up: it ran at ${clock.timeOf(line.at)}.`

const refuseWrappedUp = (state: State, clock: PlanningClock, day: PlanningDay): void => {
  if (hasRunOn(state, WRAP_UP, day)) throw new Error(wrappedUpReasonOf(clock, wrapUpLineOf(state, clock, day)))
}

export const wrapUp = (state: State, clock: PlanningClock, items: Items, at: Instant): WrappedUp => {
  const day = clock.dayOf(at)
  refuseWrappedUp(state, clock, day)
  const bounds = clock.boundsOf(day)
  const today = state.blocks.filter((block) => isToday(block, bounds))
  const isDone = (block: Block): boolean => isNameDone(latestName(block.name, items))
  const isRunning = (block: Block): boolean => isStarting(startOf(state.starts, block.id))
  const finished = today.filter(isDone)
  const leftovers = today.filter((block) => !isDone(block) && !isRunning(block))
  const rows = leftovers.map((block) => laterRowOf(block, at, false))
  const leaving = new Set(leftovers.map((block) => block.id))
  const summary = `${WRAPPED_UP} · ${leftovers.length} to Later · ${finished.length} to the log`
  const log = [
    ...state.log,
    { at, what: summary },
    ...finished.map((block) => ({ at, what: `done · ${titleOf(block.name)}` })),
    ...leftovers.map((block) => ({ at, what: `to Later · ${titleOf(block.name)}` })),
  ]
  const after = ranOn({ ...state, blocks: state.blocks.filter((block) => !leaving.has(block.id)), later: [...state.later, ...rows], log }, WRAP_UP, day)
  if (leftovers.length === 0) return { state: after, dropped: [] }
  return { state: acted(state, after, { what: summary, before: leftovers, after: [], later: { before: [], after: rows } }, at), dropped: leftovers }
}

export const skipTonight = (state: State, clock: PlanningClock, at: Instant): State => {
  const day = clock.dayOf(at)
  refuseWrappedUp(state, clock, day)
  if (hasRunOn(state, SKIPPED_TONIGHT, day)) throw new Error("Tonight's Wrap up is already skipped.")
  return ranOn({ ...state, log: [...state.log, { at, what: "Wrap up skipped tonight" }] }, SKIPPED_TONIGHT, day)
}

export const isSkippedOn = (state: State, day: PlanningDay): boolean => hasRunOn(state, SKIPPED_TONIGHT, day)

export const isWrappedUpOn = (state: State, day: PlanningDay): boolean => hasRunOn(state, WRAP_UP, day)

export const isWrapUpDue = (state: State, clock: PlanningClock, time: LocalTime, now: Instant): boolean => {
  const day = clock.dayOf(now)
  if (isWrappedUpOn(state, day) || isSkippedOn(state, day)) return false
  return now >= clock.timerAt(day, time)
}
