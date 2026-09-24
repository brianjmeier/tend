// draw.ts — the store as the daemon draws it, and the rail a hand's move is held to: the norths with when each was agreed, the rail over now's planning day in the working hours, the hour labels and the now-stamp in Day's zone, today's blocks with their span and their name's words as the published items now stand, the source by the label it published (its age once it is older than half an hour), and every published item ready for the name field. Workers and the rail's state arrive with later slices. Imports block, names; types from lib/published-items, memory, north, presentation, settings, time.

import { blockWordsOf, projectChipOf, type Block } from "./block"
import type { Item, Items } from "./lib/published-items"
import type { State } from "./memory"
import { latestName } from "./names"
import type { North } from "./north"
import type { DayDrawLike, DrawnBlock, DrawnName, DrawnNorth } from "./presentation"
import type { WorkingHours } from "./settings"
import type { Instant, LocalTime, PlanningClock, PlanningDay } from "./time"

const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const STALE_AFTER = 30 * MINUTE

const edgeOf = (clock: PlanningClock, day: PlanningDay, time: LocalTime): Instant => {
  const edge = clock.instantAt(day, time)
  if (edge.kind === "gap") throw new Error(edge.reason)
  return edge.at
}

/** The rail over a planning day's working hours, two instants; working hours the clocks skip that day are refused with the reason. */
export const railOf = (clock: PlanningClock, day: PlanningDay, hours: WorkingHours): { start: Instant; end: Instant } => ({ start: edgeOf(clock, day, hours.from), end: edgeOf(clock, day, hours.to) })

const overlaps = (block: Block, from: Instant, to: Instant): boolean => block.start < to && block.end > from

const blockDrawn = (clock: PlanningClock, now: Instant, items: Items) => (block: Block): DrawnBlock => ({
  ...blockWordsOf({ ...block, name: latestName(block.name, items) }, now),
  id: block.id,
  span: { start: block.start, end: block.end },
  spanLabel: `${clock.timeOf(block.start)} – ${clock.timeOf(block.end)}`,
  word: "",
  headlineTone: "none",
  age: "",
  press: null,
  menu: [],
})

const agreedLabelOf = (clock: PlanningClock, agreedAt: Instant, now: Instant): string =>
  `agreed ${clock.dayOf(agreedAt) === clock.dayOf(now) ? clock.timeOf(agreedAt) : clock.dateOf(agreedAt)}`

const firstAgreed = (north: North): Instant => north.history[0]!.at

const northDrawn = (clock: PlanningClock, now: Instant) => (north: North): DrawnNorth => ({
  scope: north.scope,
  line: north.line,
  agreedLabel: agreedLabelOf(clock, north.agreedAt, now),
  revision: north.revision,
})

const ageOf = (elapsed: number): string => {
  if (elapsed < HOUR) return `${Math.floor(elapsed / MINUTE)}m`
  if (elapsed < DAY) return `${Math.floor(elapsed / HOUR)}h`
  return `${Math.floor(elapsed / DAY)}d`
}

/** The source as it named itself; none before it published, and its age once it is older than half an hour. */
const sourcesOf = (items: Items, now: Instant): string[] => {
  if (items.publishedAt === 0 || items.source === "") return []
  const elapsed = now - items.publishedAt
  return [elapsed > STALE_AFTER ? `${items.source} ${ageOf(elapsed)} old` : items.source]
}

const nameDrawn = (source: string) => (item: Item): DrawnName => ({
  kind: item.kind,
  id: item.id,
  key: item.key,
  title: item.title,
  lead: item.kind === "project" ? projectChipOf(source) : item.key,
})

export const dayDrawOf = (state: State, clock: PlanningClock, hours: WorkingHours, now: Instant, items: Items): DayDrawLike => {
  const day = clock.dayOf(now)
  const bounds = clock.boundsOf(day)
  const { start, end } = railOf(clock, day, hours)
  const rows = Math.round((end - start) / HOUR)
  return {
    day: {
      label: clock.dateOf(now),
      now,
      nowLabel: clock.timeOf(now),
      rail: { start, end, hours: rows },
      hours: Array.from({ length: rows }, (_, index) => clock.timeOf(start + index * HOUR)),
    },
    zone: clock.zone,
    norths: [...state.norths].sort((a, b) => firstAgreed(a) - firstAgreed(b)).map(northDrawn(clock, now)),
    sources: sourcesOf(items, now),
    names: items.items.map(nameDrawn(items.source)),
    afk: "off",
    blocks: state.blocks.filter((block) => overlaps(block, bounds.start, bounds.end)).map(blockDrawn(clock, now, items)),
    workers: [],
  }
}
