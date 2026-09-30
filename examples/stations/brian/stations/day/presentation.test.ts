import { describe, expect, test } from "bun:test"

import { crumbOf, dayDrawOf, dayMenuOf, EMPTY_CATCH_UP, LEGEND, NO_CORNER, NOT_DOUBLED, presentDay, type DayDrawLike, type DrawnBlock, type DrawnWorker } from "./presentation"
import { NO_CALENDAR_SCREEN } from "./calendar/screen"
import { laneCountsOf, myLaneOf, workersLaneOf } from "./page"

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
  calendar: NO_CALENDAR_SCREEN,
  calendarMode: "read-only",
  retiredCalendarWrites: 0,
  repositories: [],
  goals: [],
  norths: [],
  proposals: [],
  goalProposals: [],
  sources: [],
  names: [],
  later: [],
  afk: "off",
  doubled: NOT_DOUBLED,
  catchUp: EMPTY_CATCH_UP,
  blocks: [],
  workers: [intake, decoder, review, readPath],
  wrapUp: { span: { start: utc("2026-09-21T19:00:00Z"), end: utc("2026-09-21T20:00:00Z") }, isOnRail: true, timeLabel: "16:00", state: "resting", headline: "writes the log", press: { action: "wrapUp", label: "Wrap up", icon: "sunset" }, menu: [] },
  corner: NO_CORNER,
  log: { count: 0, day: "2026-09-21", dayLabel: "Mon 21 Sep", filters: [], lines: [], earlier: { day: "", label: "Earlier day", reason: "Nothing is logged before Mon 21 Sep." }, later: { day: "", label: "Later day", reason: "This is today." } },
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

  test("a Held land in my lane counts in needs you (ruling 3)", () => {
    const held = { ...(draw.workers[0] as unknown as DrawnBlock), id: "b-land", needsYou: true }
    expect(crumbOf({ ...draw, blocks: [held] }).crumb).toBe("Mon 21 Sep · 10:12 · 5 workers · 2 need you")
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

  test("the shell reads Day's crumb as the subtitle, the sun as its icon, and Day's entries in the station's one ⋯ (q41)", () => {
    const presented = presentDay({ draw, sessions: [] })
    expect(presented.subtitle).toBe("Mon 21 Sep · 10:12 · 5 workers · 1 needs you")
    expect(presented.icon).toBe("sun")
    expect(presented.menu).toEqual(dayMenuOf(draw.wrapUp.press))
    expect(presentDay({ draw: { rows: [] }, sessions: [] })).toEqual({})
  })

  test("Day's entries: Wrap up now acts; Calendars and Settings open in place; Re-cut and last night's report stand nowhere (q42, q43)", () => {
    const menu = dayMenuOf({ action: "wrapUp", label: "Wrap up", icon: "sunset" })
    expect(menu).toEqual([
      { id: "wrapUp", label: "Wrap up now", action: "wrapUp", group: "acts" },
      { id: "calendars", label: "Calendars", opens: "calendars", group: "reads" },
      { id: "settings", label: "Settings", opens: "settings", group: "reads" },
    ])
  })

  test("a Day with an assistant leads its entries with Talk to Day and Plan with Day, both opened by the page (Q1)", () => {
    expect(dayMenuOf({ action: "wrapUp", label: "Wrap up", icon: "sunset" }, true).slice(0, 2)).toEqual([
      { id: "assistant", label: "Talk to Day", opens: "assistant", group: "assistant" },
      { id: "planWithDay", label: "Plan with Day", opens: "planWithDay", group: "assistant" },
    ])
  })

  test("Wrap up now stays in the menu while the band's press waits, shut with the band's reason (ruling 8)", () => {
    const menu = dayMenuOf({ action: "wrapUp", label: "Wrap up", icon: "sunset", reason: "The day is already wrapped up: it ran at 17:00." })
    expect(menu.map((item) => item.label)).toEqual(["Wrap up now", "Calendars", "Settings"])
    expect(menu[0]).toEqual({ id: "wrapUp", label: "Wrap up now", action: "wrapUp", group: "acts", disabled: { reason: "The day is already wrapped up: it ran at 17:00." } })
  })

  test("the keyboard legend names every key the page answers to", () => {
    expect(LEGEND).toBe("↑↓ move · ↵ open ⌥↵ open beside · double-click a block: Open its workers · ⌘Z undo ⌘⇧Z redo · P park · L later · T take over · ⌘⇧W wrap up")
  })
})

describe("my lane: blocks over the same time fold into one", () => {
  const at = (time: string): number => Date.parse(`2026-09-21T${time}:00-03:00`)
  const block = (id: string, from: string, to: string, over: Partial<DrawnBlock> = {}): DrawnBlock => ({
    id, title: id, span: { start: at(from), end: at(to) }, spanLabel: "", state: "resting", word: "", headline: "", headlineTone: "none", chips: [], age: "", press: null, menu: [], children: [],
    ...over,
  })
  const shape = (lane: ReturnType<typeof myLaneOf>) => lane.map((group) => [group.id, group.blocks.map((member) => member.id), group.span.start, group.span.end])

  test("blocks apart each stand alone, in the order they start", () => {
    expect(shape(myLaneOf([block("loop", "13:00", "15:00"), block("day", "09:00", "11:30")]))).toEqual([
      ["day", ["day"], at("09:00"), at("11:30")],
      ["loop", ["loop"], at("13:00"), at("15:00")],
    ])
  })

  test("two blocks over the same time become one group over both, holding each in the order it starts", () => {
    expect(shape(myLaneOf([block("loop", "13:00", "15:00"), block("wire", "14:30", "15:30"), block("day", "09:00", "11:30")]))).toEqual([
      ["day", ["day"], at("09:00"), at("11:30")],
      ["group:loop", ["loop", "wire"], at("13:00"), at("15:30")],
    ])
  })

  test("a block that ends as another starts shares no time: both stand alone", () => {
    expect(shape(myLaneOf([block("day", "09:00", "11:30"), block("wire", "11:30", "12:00")])).map(([id]) => id)).toEqual(["day", "wire"])
  })

  test("a block over two others joins them all", () => {
    expect(shape(myLaneOf([block("a", "09:00", "10:00"), block("c", "10:45", "12:00"), block("b", "09:30", "11:00")]))).toEqual([["group:a", ["a", "b", "c"], at("09:00"), at("12:00")]])
  })

  test("a group is titled by how many blocks it holds, and its dot is live while any of them is", () => {
    const [working] = myLaneOf([block("a", "09:00", "10:00", { state: "working" }), block("b", "09:30", "11:00")])
    expect([working!.title, working!.state]).toEqual(["2 blocks", "working"])
    const [settled] = myLaneOf([block("a", "09:00", "10:00", { state: "settled" }), block("b", "09:30", "11:00", { state: "settled" })])
    expect(settled!.state).toBe("settled")
    const [resting] = myLaneOf([block("a", "09:00", "10:00", { state: "settled" }), block("b", "09:30", "11:00")])
    expect(resting!.state).toBe("resting")
  })
})
