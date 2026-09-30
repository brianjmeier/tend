// page.ts — one timed plan for personal blocks and Workers, with overlapping spans grouped. Work without a planned time gathers below the clock. The helpers remain pure and safe in a view bundle.

import type { LifeState, SessionOpening } from "tend/kit"

import { countWord } from "./lib/text"
import type { MeetingBand } from "./calendar/screen"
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

const endOf = (blocks: readonly DrawnBlock[]): number => Math.max(...blocks.map((block) => block.span.end))

const groupOf = (blocks: readonly DrawnBlock[]): BlockGroup => ({
  id: blocks.length === 1 ? blocks[0]!.id : `group:${blocks[0]!.id}`,
  span: { start: blocks[0]!.span.start, end: endOf(blocks) },
  blocks,
  title: countWord(blocks.length, "block"),
  state: groupStateOf(blocks),
})

export const myLaneOf = (blocks: readonly DrawnBlock[]): BlockGroup[] => {
  const runs: DrawnBlock[][] = []
  for (const block of [...blocks].sort(byStart)) {
    const last = runs.at(-1)
    if (last !== undefined && block.span.start < endOf(last)) last.push(block)
    else runs.push([block])
  }
  return runs.map(groupOf)
}

/** Planned work has one clock column. A Worker linked to Day's block is part
 * of that block; a planned Worker from another station keeps its own row. */
export type PlannedEntry =
  | { readonly kind: "block"; readonly id: string; readonly span: Span; readonly state: LifeState; readonly block: DrawnBlock; readonly workers: readonly DrawnWorker[] }
  | { readonly kind: "worker"; readonly id: string; readonly span: Span; readonly state: LifeState; readonly worker: DrawnWorker }
  | { readonly kind: "meeting"; readonly id: string; readonly span: Span; readonly state: LifeState; readonly meeting: MeetingBand }

export type PlannedGroup = { readonly id: string; readonly span: Span; readonly entries: readonly PlannedEntry[]; readonly title: string; readonly state: LifeState }

const plannedGroupOf = (entries: readonly PlannedEntry[]): PlannedGroup => ({
  id: entries.length === 1 ? entries[0]!.id : `group:${entries[0]!.id}`,
  span: { start: entries[0]!.span.start, end: Math.max(...entries.map((entry) => entry.span.end)) },
  entries,
  title: entries.some((entry) => entry.kind === "meeting") ? `${entries.length} at this time` : countWord(entries.length, "block"),
  state: entries.some((entry) => entry.state === "needs") ? "needs" : entries.some((entry) => entry.state === "working") ? "working" : "resting",
})

export const plannedGroupsOf = (blocks: readonly DrawnBlock[], workers: readonly DrawnWorker[], meetings: readonly MeetingBand[] = []): PlannedGroup[] => {
  const blockIds = new Set(blocks.map((block) => block.id))
  const placed = workers.filter((worker) => !standsAtTheFoot(worker))
  const entries: PlannedEntry[] = [
    ...blocks.map((block): PlannedEntry => ({ kind: "block", id: block.id, span: block.span, state: block.state, block, workers: placed.filter((worker) => worker.blockId === block.id) })),
    ...placed.filter((worker) => worker.span !== null && (worker.blockId === undefined || !blockIds.has(worker.blockId))).map((worker): PlannedEntry => ({ kind: "worker", id: worker.id, span: worker.span!, state: worker.state, worker })),
    ...meetings.map((meeting): PlannedEntry => ({ kind: "meeting", id: meeting.key, span: meeting.span, state: meeting.when === "happening" ? "working" : "resting", meeting })),
  ]
  const runs: PlannedEntry[][] = []
  for (const entry of entries.sort((a, b) => a.span.start - b.span.start)) {
    const last = runs.at(-1)
    if (last !== undefined && entry.span.start < Math.max(...last.map((row) => row.span.end))) last.push(entry)
    else runs.push([entry])
  }
  return runs.map(plannedGroupOf)
}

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

/** A session row is itself a Worker even when it delegated children. Authored
 * group rows with no session count their children instead. */
const workersOf = (rows: readonly DrawnWorker[]): DrawnWorker[] => rows.flatMap((row) => [
  ...(row.sessionId !== undefined || row.children.length === 0 ? [row] : []),
  ...workersOf(row.children),
])

/** A top-of-Day read of the same pending rows, never another queue. */
export const needingYouOf = (rows: readonly DrawnWorker[]): DrawnWorker[] => workersOf(rows).filter((worker) => worker.needsYou)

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

/** Where one of a block's Workers opens, and how. */
export type WorkerOpening = { readonly sessionId: string; readonly how: SessionOpening }

/** Q11: a block's Workers open together — one beside the page, several as desk tabs; a block with none opens nothing. */
export const openingsOf = (workers: readonly DrawnWorker[], blockId: string): WorkerOpening[] => {
  const sessions = workers.flatMap((worker) => (worker.blockId === blockId && worker.sessionId !== undefined ? [worker.sessionId] : []))
  const how: SessionOpening = sessions.length === 1 ? "beside" : "tab"
  return sessions.map((sessionId) => ({ sessionId, how }))
}
