import { describe, expect, test } from "bun:test"

import { crumbOf, dayDrawOf, LEGEND, presentDay, type DayDrawLike, type DrawnWorker } from "./presentation"
import { laneCountsOf, workersLaneOf } from "./page"

const utc = (iso: string): number => Date.parse(iso)
const MINUTE = 60 * 1000

/** Monday 21 September 2026, 10:12 in Buenos Aires; the rail 09:00 – 17:00. */
const NOW = utc("2026-09-21T13:12:00Z")
const RAIL = { start: utc("2026-09-21T12:00:00Z"), end: utc("2026-09-21T20:00:00Z"), hours: 8 }

const worker = (id: string, over: Partial<DrawnWorker> = {}): DrawnWorker => ({
  id, title: id, standing: "working", needsYou: false, edges: [], children: [],
  span: null, spanLabel: "", state: "working", word: "working", headline: "", headlineTone: "none", chips: [], age: "", press: null, menu: [],
  ...over,
})
const spanned = (id: string, from: string, to: string, over: Partial<DrawnWorker> = {}): DrawnWorker =>
  worker(id, { span: { start: utc(from), end: utc(to) }, edges: [utc(from), utc(to)], createdAt: utc(from), spanLabel: "", ...over })

const readPath = spanned("read-path", "2026-09-21T12:00:00Z", "2026-09-21T15:00:00Z", {
  title: "Day station read path",
  children: [worker("THE-4402", { needsYou: true, state: "needs", word: "needs you", age: "3h" }), worker("THE-4405", { age: "41m" })],
})
const intake = spanned("intake", "2026-09-21T14:00:00Z", "2026-09-21T16:00:00Z", { title: "Backlog intake", children: [worker("THE-4398", { age: "12m" })] })
const review = worker("review-3268", { title: "Review #3268", standing: "outside", word: "outside", createdAt: utc("2026-09-21T12:50:00Z") })
const decoder = worker("decoder", { title: "Speed up the board decoder", standing: "back-burner", word: "back-burner", createdAt: utc("2026-09-18T12:00:00Z") })

const draw: DayDrawLike = {
  day: { label: "Mon 21 Sep", now: NOW, nowLabel: "10:12", rail: RAIL, hours: ["09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00"] },
  zone: "America/Argentina/Buenos_Aires",
  norths: [],
  sources: [],
  names: [],
  afk: "off",
  blocks: [],
  workers: [intake, decoder, review, readPath],
}

describe("the workers' lane is the comparator's order, split between the clock and the foot", () => {
  test("positioned rows come first by the one rule — needs you lifts a parent — and back-burner and outside gather at the foot", () => {
    const lane = workersLaneOf(draw.workers, NOW)
    expect(lane.positioned.map((row) => row.id)).toEqual(["read-path", "intake"])
    expect(lane.foot.map((row) => row.id)).toEqual(["decoder", "review-3268"])
  })

  test("a boundary within fifteen minutes lifts a row over one merely working, in start order otherwise", () => {
    const ending = spanned("ending", "2026-09-21T12:30:00Z", "2026-09-21T13:20:00Z")
    const later = spanned("later", "2026-09-21T11:00:00Z", "2026-09-21T18:00:00Z")
    expect(workersLaneOf([later, ending], NOW).positioned.map((row) => row.id)).toEqual(["ending", "later"])
    expect(workersLaneOf([later, ending], NOW - 30 * MINUTE).positioned.map((row) => row.id)).toEqual(["later", "ending"])
  })

  test("children are ordered by the same rule", () => {
    const lane = workersLaneOf([readPath], NOW)
    expect(lane.positioned[0]!.children.map((row) => row.id)).toEqual(["THE-4402", "THE-4405"])
    expect(workersLaneOf([{ ...readPath, children: [...readPath.children].reverse() }], NOW).positioned[0]!.children.map((row) => row.id)).toEqual(["THE-4402", "THE-4405"])
  })
})

describe("the lane headers count workers, not blocks, and keep the counts apart", () => {
  test("a block's workers are its children; a row without children is one worker", () => {
    expect(laneCountsOf(draw.workers)).toEqual({ total: 5, needYou: 1, working: 2, backBurner: 1, outside: 1 })
  })

  test("the header's words: the total, then each non-zero count in the comparator's order, needs you agreeing in number", () => {
    expect(crumbOf(draw).lanes.workers).toEqual(["5", "1 needs you", "2 working", "1 back-burner", "1 outside"])
    const two = { ...draw, workers: [readPath, { ...intake, children: [worker("THE-4398", { needsYou: true })] }] }
    expect(crumbOf(two).lanes.workers).toEqual(["3", "2 need you", "1 working"])
    expect(crumbOf({ ...draw, workers: [] }).lanes.workers).toEqual(["0"])
  })

  test("the You lane counts the blocks", () => {
    expect(crumbOf(draw).lanes.you).toEqual(["0"])
  })
})

describe("the header's crumb line", () => {
  test("date · time · the sources · N workers · N needs you", () => {
    expect(crumbOf({ ...draw, sources: ["Google Calendar", "Tracker · ONE"] }).crumb).toBe("Mon 21 Sep · 10:12 · Google Calendar · Tracker · ONE · 5 workers · 1 needs you")
  })

  test("with nothing to say about workers the crumb stops at the sources", () => {
    expect(crumbOf({ ...draw, workers: [] }).crumb).toBe("Mon 21 Sep · 10:12")
    expect(crumbOf({ ...draw, workers: [intake] }).crumb).toBe("Mon 21 Sep · 10:12 · 1 worker")
  })
})

describe("what the shell reads", () => {
  test("the draw is Day's when it carries the day, the norths and both lanes; anything else is not", () => {
    expect(dayDrawOf(draw)).toBe(draw)
    expect(dayDrawOf({ ...draw, norths: undefined })).toBeNull()
    expect(dayDrawOf(null)).toBeNull()
    expect(dayDrawOf({ rows: [] })).toBeNull()
  })

  test("the subtitle is the crumb; the header ⋯ holds Refresh", () => {
    expect(presentDay({ draw, sessions: [] })).toMatchObject({ subtitle: "Mon 21 Sep · 10:12 · 5 workers · 1 needs you", menu: [{ id: "refresh", label: "Refresh", action: "refresh", input: {} }] })
    expect(presentDay({ draw: { rows: [] }, sessions: [] })).toEqual({})
  })

  test("the keyboard legend names every key the page answers to", () => {
    expect(LEGEND).toBe("↑↓ move · ↵ open ⌥↵ open beside · P park · L later · T take over · ⌘⇧W wrap up")
  })
})
