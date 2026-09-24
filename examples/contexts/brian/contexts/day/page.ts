// page.ts — the two lanes as the page stands them up. Mine: blocks in the order they start, those over the same time folded into one group over all of them. The workers': every row in the comparator's order, the ones Brian placed on the clock apart from the ones he never placed (back-burner, outside — they gather at the lane's foot), and the counts the lane header prints. Imports lib/text, ordering; types from presentation and tend/kit. Safe in a view bundle.

import type { LifeState } from "tend/kit"

import { countWord } from "./lib/text"
import { byLaneOrder, type Standing } from "./ordering"
import type { DrawnBlock, DrawnWorker } from "./presentation"

type Span = { readonly start: number; readonly end: number }

/** Blocks that share time, drawn as one over the span of them all; a block that shares none is a group of one. */
export type BlockGroup = { readonly id: string; readonly span: Span; readonly blocks: readonly DrawnBlock[]; readonly title: string; readonly state: LifeState }

const byStart = (a: DrawnBlock, b: DrawnBlock): number => a.span.start - b.span.start

const isLive = (block: DrawnBlock): boolean => block.state === "working"
const isSettled = (block: DrawnBlock): boolean => block.state === "settled"

const groupStateOf = (blocks: readonly DrawnBlock[]): LifeState => {
  if (blocks.some(isLive)) return "working"
  if (blocks.every(isSettled)) return "settled"
  return "resting"
}

const groupOf = (blocks: readonly DrawnBlock[]): BlockGroup => ({
  id: blocks.length === 1 ? blocks[0]!.id : `group:${blocks[0]!.id}`,
  span: { start: blocks[0]!.span.start, end: Math.max(...blocks.map((block) => block.span.end)) },
  blocks,
  title: countWord(blocks.length, "block"),
  state: groupStateOf(blocks),
})

const sharesTime = (runs: readonly DrawnBlock[][], block: DrawnBlock): boolean => {
  const last = runs.at(-1)
  return last !== undefined && block.span.start < Math.max(...last.map((member) => member.span.end))
}

export const myLaneOf = (blocks: readonly DrawnBlock[]): BlockGroup[] =>
  [...blocks]
    .sort(byStart)
    .reduce<DrawnBlock[][]>((runs, block) => (sharesTime(runs, block) ? [...runs.slice(0, -1), [...runs.at(-1)!, block]] : [...runs, [block]]), [])
    .map(groupOf)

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
