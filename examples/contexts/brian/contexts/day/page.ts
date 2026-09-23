// page.ts — the workers' lane as the page stands it up: every row in the comparator's order, the ones Brian placed on the clock apart from the ones he never placed (back-burner, outside — they gather at the lane's foot), and the counts the lane header prints. Imports ordering; types from presentation. Safe in a view bundle.

import { byLaneOrder, type Standing } from "./ordering"
import type { DrawnWorker } from "./presentation"

export type WorkersLane = { readonly positioned: readonly DrawnWorker[]; readonly foot: readonly DrawnWorker[] }
export type LaneCounts = { readonly total: number; readonly needYou: number; readonly working: number; readonly backBurner: number; readonly outside: number }

const AT_THE_FOOT: readonly Standing[] = ["back-burner", "outside"]
const standsAtTheFoot = (row: DrawnWorker): boolean => AT_THE_FOOT.includes(row.standing)

const ordered = (rows: readonly DrawnWorker[], now: number): DrawnWorker[] =>
  rows.map((row) => ({ ...row, children: ordered(row.children, now) })).sort(byLaneOrder(now))

export const workersLaneOf = (rows: readonly DrawnWorker[], now: number): WorkersLane => {
  const lane = ordered(rows, now)
  return { positioned: lane.filter((row) => !standsAtTheFoot(row)), foot: lane.filter(standsAtTheFoot) }
}

/** A block's workers are its children; a row with none is one worker itself. */
const workersOf = (rows: readonly DrawnWorker[]): DrawnWorker[] => rows.flatMap((row) => (row.children.length === 0 ? [row] : workersOf(row.children)))

const tally = (workers: readonly DrawnWorker[], holds: (worker: DrawnWorker) => boolean): number => workers.filter(holds).length

export const laneCountsOf = (rows: readonly DrawnWorker[]): LaneCounts => {
  const workers = workersOf(rows)
  const needYou = tally(workers, (worker) => worker.needsYou)
  return {
    total: workers.length,
    needYou,
    working: tally(workers, (worker) => !worker.needsYou && worker.standing === "working"),
    backBurner: tally(workers, (worker) => !worker.needsYou && worker.standing === "back-burner"),
    outside: tally(workers, (worker) => !worker.needsYou && worker.standing === "outside"),
  }
}
