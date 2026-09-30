import { titleOf } from "../block"
import { goalOf } from "../goal"
import type { DayWorkerFeed, DayWorkerLifecycleFact } from "../lib/day-worker-feed"
import type { State } from "../memory"

type FoundWorker = { worker: DayWorkerLifecycleFact; root: DayWorkerLifecycleFact }

const workerIn = (workers: readonly DayWorkerLifecycleFact[], sessionId: string, root?: DayWorkerLifecycleFact): FoundWorker | null => {
  for (const worker of workers) {
    const ancestor = root ?? worker
    if (worker.sessionId === sessionId) return { worker, root: ancestor }
    const child = workerIn(worker.children, sessionId, ancestor)
    if (child !== null) return child
  }
  return null
}

/** A double reads current Day authority, including a child's root block.
 * A Worker absent from the projection has no brief to guess from. */
export const doubleBriefOf = (state: State, feed: DayWorkerFeed, workerId: string) => {
  if (feed.status !== "fresh") return null
  const found = workerIn(feed.workers, workerId)
  if (found === null) return null
  const start = state.starts.filter((entry) => entry.state === "started" && entry.slot === found.root.slot && entry.sessionId === found.root.sessionId).at(-1)
  const block = state.blocks.find((entry) => entry.id === start?.block)
  const goal = block?.goalId === undefined ? null : goalOf(state.goals, block.goalId)
  return {
    workerId,
    workerTitle: found.worker.title,
    sourceStatus: feed.status,
    block: block === undefined ? null : { id: block.id, title: titleOf(block.name) },
    goal: goal === null ? null : { id: goal.id, line: goal.line, revision: goal.revision },
  }
}
