import type { DayWorkerFeed, DayWorkerLifecycleFact } from "./lib/day-worker-feed"
import type { State } from "./memory"
import type { WorkerStart } from "./start"
import type { Instant } from "./time"

export type WorkerLifecyclePass = { state: State; transitions: WorkerStart[] }

type ActiveStart = Extract<WorkerStart, { state: "accepted" | "started" }>

/** A duplicate slot is ambiguous, so neither row may move Day's stamp. */
const factsBySlot = (workers: readonly DayWorkerLifecycleFact[]): Map<string, DayWorkerLifecycleFact | null> => {
  const slots = new Map<string, DayWorkerLifecycleFact | null>()
  const visit = (fact: DayWorkerLifecycleFact): void => {
    slots.set(fact.slot, slots.has(fact.slot) ? null : fact)
    fact.children.forEach(visit)
  }
  workers.forEach(visit)
  return slots
}

/** Earlier attempts remain history when Brian retries the same block. */
const latestByBlock = (starts: readonly WorkerStart[]): Map<string, number> => {
  const latest = new Map<string, number>()
  starts.forEach((start, index) => latest.set(start.block, index))
  return latest
}

const continued = (start: ActiveStart, at: Instant) => ({
  requestId: start.requestId, block: start.block, slot: start.slot, at,
  ...(start.goalId === undefined ? {} : { goalId: start.goalId }),
})

const retiredFrom = (start: ActiveStart, fact: DayWorkerLifecycleFact, at: Instant): WorkerStart | null => {
  if (fact.lifecycle !== "retired" || fact.retirement === undefined) return null
  if (start.state === "started" && fact.sessionId !== start.sessionId) return null
  return { ...continued(start, at), state: "retired", sessionId: fact.sessionId, reason: fact.retirement.kind }
}

const hasSession = (fact: DayWorkerLifecycleFact): fact is DayWorkerLifecycleFact & { sessionId: string } =>
  fact.sessionId !== null && fact.sessionId !== "" &&
  ["running", "resting", "dialog-waiting", "returned"].includes(fact.lifecycle)

const advancedFrom = (start: ActiveStart, fact: DayWorkerLifecycleFact, at: Instant): WorkerStart | null => {
  const retired = retiredFrom(start, fact, at)
  if (retired !== null || start.state === "started") return retired
  if (fact.lifecycle === "failed" && fact.failure !== undefined) {
    return { ...continued(start, at), state: "failed", why: fact.failure.message }
  }
  return hasSession(fact) ? { ...continued(start, at), state: "started", sessionId: fact.sessionId, via: "delegate" } : null
}

/** Advance only the latest stamp of each block using a fresh Workers read.
 * Missing slots, stale reads and unknown lifecycle facts change nothing. */
export const advanceWorkerStarts = (state: State, feed: DayWorkerFeed, at: Instant): WorkerLifecyclePass => {
  if (feed.status !== "fresh") return { state, transitions: [] }
  const latest = latestByBlock(state.starts)
  const facts = factsBySlot(feed.workers)
  const transitions: WorkerStart[] = []
  const starts = state.starts.map((start, index) => {
    if (latest.get(start.block) !== index || (start.state !== "accepted" && start.state !== "started")) return start
    const fact = facts.get(start.slot)
    if (fact === undefined || fact === null) return start
    const next = advancedFrom(start, fact, at)
    if (next === null) return start
    transitions.push(next)
    return next
  })
  return transitions.length === 0 ? { state, transitions } : { state: { ...state, starts }, transitions }
}
