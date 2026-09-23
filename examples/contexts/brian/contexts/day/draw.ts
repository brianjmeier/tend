// draw.ts — the store as the daemon draws it: the norths with when each was agreed, the rail over now's planning day in the working hours, the hour labels and the now-stamp in Day's zone, and today's blocks with their span and their name's words. Workers, sources and the rail's state arrive with later slices. Imports block, memory (types), north (types), presentation (types), settings (types), time (types).

import { blockWordsOf, type Block } from "./block"
import type { State } from "./memory"
import type { North } from "./north"
import type { DayDrawLike, DrawnBlock, DrawnNorth } from "./presentation"
import type { WorkingHours } from "./settings"
import type { Instant, LocalTime, PlanningClock, PlanningDay } from "./time"

const HOUR = 60 * 60 * 1000

const edgeOf = (clock: PlanningClock, day: PlanningDay, time: LocalTime): Instant => {
  const edge = clock.instantAt(day, time)
  if (edge.kind === "gap") throw new Error(edge.reason)
  return edge.at
}

const overlaps = (block: Block, from: Instant, to: Instant): boolean => block.start < to && block.end > from

const blockDrawn = (clock: PlanningClock, now: Instant) => (block: Block): DrawnBlock => ({
  ...blockWordsOf(block, now),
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

export const dayDrawOf = (state: State, clock: PlanningClock, hours: WorkingHours, now: Instant): DayDrawLike => {
  const day = clock.dayOf(now)
  const bounds = clock.boundsOf(day)
  const start = edgeOf(clock, day, hours.from)
  const end = edgeOf(clock, day, hours.to)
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
    sources: [],
    afk: "off",
    blocks: state.blocks.filter((block) => overlaps(block, bounds.start, bounds.end)).map(blockDrawn(clock, now)),
    workers: [],
  }
}
