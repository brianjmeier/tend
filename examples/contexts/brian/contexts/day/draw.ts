// draw.ts — the store as the daemon draws it, and the rail a hand's move is held to: the norths with when each was agreed, the rail over now's planning day in the working hours, the hour labels and the now-stamp in Day's zone, today's blocks with their span and their name's words as the published items now stand — the one in progress leading with Park, each with Later and Drop behind its ⋯ — Later's rows leading with Plan, each wearing its count, its key or when it was parked, with Park, File as a ticket (an idea), Open the ticket (where the source gave a link) and Drop behind its ⋯, the source by the label it published (its age once it is older than half an hour), every published item ready for the name field, and the corner line naming the act or step just done with the press that walks back from it (a refused step's reason on the rows it touched). Workers and the rail's state arrive with later slices. Imports block, names, presentation, undo; types from later, lib/published-items, memory, north, settings, time.

import { blockWordsOf, chipsOf, isNameDone, projectChipOf, ticketsOf, titleOf, type Block, type BlockName } from "./block"
import type { LaterRow } from "./later"
import type { Item, Items } from "./lib/published-items"
import type { State } from "./memory"
import { latestName, linkOf } from "./names"
import type { North } from "./north"
import { NO_CORNER, type DayDrawLike, type DrawnBlock, type DrawnCorner, type DrawnLater, type DrawnMenuItem, type DrawnName, type DrawnNorth, type DrawnPress } from "./presentation"
import type { WorkingHours } from "./settings"
import type { Instant, LocalTime, PlanningClock, PlanningDay } from "./time"
import { PAST, type Direction, type Last } from "./undo"

const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const STALE_AFTER = 30 * MINUTE
const CORNER_STANDS = 30 * 1000

const edgeOf = (clock: PlanningClock, day: PlanningDay, time: LocalTime): Instant => {
  const edge = clock.instantAt(day, time)
  if (edge.kind === "gap") throw new Error(edge.reason)
  return edge.at
}

/** The rail over a planning day's working hours, two instants; working hours the clocks skip that day are refused with the reason. */
export const railOf = (clock: PlanningClock, day: PlanningDay, hours: WorkingHours): { start: Instant; end: Instant } => ({ start: edgeOf(clock, day, hours.from), end: edgeOf(clock, day, hours.to) })

const overlaps = (block: Block, from: Instant, to: Instant): boolean => block.start < to && block.end > from

const refusedOn = (last: Last, id: string): boolean => last.isRefused && last.ids.includes(id)

const PARK: DrawnPress = { action: "park", label: "Park", icon: "square" }
const PLAN: DrawnPress = { action: "plan", label: "Plan", icon: "clock" }
const LATER_ITEM: DrawnMenuItem = { label: "Later", action: "later" }
const PARK_ITEM: DrawnMenuItem = { label: "Park", action: "park" }
const FILE_ITEM: DrawnMenuItem = { label: "File as a ticket", action: "file" }
const DROP_ITEM: DrawnMenuItem = { label: "Drop", action: "drop", danger: true }
const BLOCK_MENU: readonly DrawnMenuItem[] = [LATER_ITEM, DROP_ITEM]

/** The block Brian is in leads with Park; the rest wait for their own leads. */
const blockPressOf = (isInProgress: boolean): DrawnPress | null => (isInProgress ? PARK : null)

const blockDrawn = (clock: PlanningClock, now: Instant, items: Items, last: Last) => (block: Block): DrawnBlock => {
  const words = blockWordsOf({ ...block, name: latestName(block.name, items) }, now)
  const isRefused = refusedOn(last, block.id)
  return {
    ...words,
    headline: isRefused ? `${words.headline} · ${last.reason}` : words.headline,
    headlineTone: isRefused ? "warn" : "none",
    id: block.id,
    span: { start: block.start, end: block.end },
    spanLabel: `${clock.timeOf(block.start)} – ${clock.timeOf(block.end)}`,
    word: "",
    age: "",
    press: blockPressOf(words.state === "working"),
    menu: BLOCK_MENU,
  }
}

const countOf = (name: BlockName): string[] => {
  const tickets = ticketsOf(name)
  return name.kind === "project" ? [`${tickets.filter((ticket) => ticket.isDone).length} of ${tickets.length}`] : []
}

const parkedWordOf = (clock: PlanningClock, row: LaterRow, now: Instant): string[] => {
  if (!row.isParked) return []
  return [`parked ${clock.dayOf(row.at) === clock.dayOf(now) ? clock.timeOf(row.at) : clock.dateOf(row.at)}`]
}

/** Park, then filing an idea while it is not already asked, then Open where the source gave a link, then Drop. */
const laterMenuOf = (row: LaterRow, link: string): DrawnMenuItem[] => [
  PARK_ITEM,
  ...(row.name.kind === "text" && !row.isFiling ? [FILE_ITEM] : []),
  ...(link === "" ? [] : [{ label: "Open the ticket", action: "openTicket", href: link }]),
  DROP_ITEM,
]

const laterDrawn = (clock: PlanningClock, now: Instant, items: Items) => (row: LaterRow): DrawnLater => {
  const name = latestName(row.name, items)
  return {
    id: row.id,
    title: titleOf(name),
    span: null,
    spanLabel: "",
    state: isNameDone(name) ? "settled" : "resting",
    word: [...countOf(name), ...parkedWordOf(clock, row, now), ...(row.isFiling ? ["filing"] : [])].join(" · "),
    headline: row.reason,
    headlineTone: row.reason === "" ? "none" : "warn",
    chips: chipsOf(name),
    age: "",
    press: PLAN,
    menu: laterMenuOf(row, linkOf(name, items)),
  }
}

const PRESSES: Record<Direction, DrawnPress> = {
  undo: { action: "undo", label: "Undo", icon: "chevron_l" },
  redo: { action: "redo", label: "Redo", icon: "chevron_r" },
}
const BACK_FROM: Record<Last["kind"], Direction> = { act: "undo", undo: "redo", redo: "undo" }

const cornerWordsOf = (last: Last): string => {
  if (last.kind === "act") return last.what
  if (last.isRefused) return `${last.what} · not ${PAST[last.kind]}`
  return `${PAST[last.kind]} · ${last.what}`
}

/** The act or step just done, for half a minute after it: its words and the press that walks back from it, or a refused step's own press again. */
const cornerOf = (last: Last, now: Instant): DrawnCorner => {
  if (last.what === "" || now - last.at >= CORNER_STANDS) return NO_CORNER
  const direction = last.isRefused && last.kind !== "act" ? last.kind : BACK_FROM[last.kind]
  return { key: `${last.kind}:${last.at}`, words: cornerWordsOf(last), reason: last.reason, press: PRESSES[direction] }
}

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
    blocks: state.blocks.filter((block) => overlaps(block, bounds.start, bounds.end)).map(blockDrawn(clock, now, items, state.undo.last)),
    later: state.later.map(laterDrawn(clock, now, items)),
    workers: [],
    corner: cornerOf(state.undo.last, now),
  }
}
