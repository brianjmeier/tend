import { describe, expect, test } from "bun:test"

import { dayDrawOf } from "./draw"
import { NO_ITEMS, type Items } from "./lib/published-items"
import { EMPTY_STATE, type State } from "./memory"
import { planningClockOf } from "./time"

const utc = (iso: string): number => Date.parse(iso)

const clock = planningClockOf({ zone: "America/Argentina/Buenos_Aires" })
const HOURS = { from: "09:00", to: "17:00" }
/** Monday 21 September 2026, 10:12 in Buenos Aires. */
const NOW = utc("2026-09-21T13:12:00Z")

const state: State = {
  ...EMPTY_STATE,
  blocks: [
    { id: "b-day", name: { kind: "project", id: "p-day", name: "Bring the Day station to life", source: "Tracker · ONE", tickets: [{ id: "t-1", key: "ONE-1", title: "Agree on the smallest useful scope", isDone: true }, { id: "t-2", key: "ONE-2", title: "Prototype the focus-group view", isDone: false }, { id: "t-3", key: "ONE-3", title: "Walk through one complete day", isDone: false }] }, start: utc("2026-09-21T12:00:00Z"), end: utc("2026-09-21T14:30:00Z"), reason: "" },
    { id: "b-loop", name: { kind: "text", line: "Close the loop", isResolving: false }, start: utc("2026-09-21T16:00:00Z"), end: utc("2026-09-21T18:00:00Z"), reason: "stop at useful" },
    { id: "b-yesterday", name: { kind: "text", line: "Yesterday's block", isResolving: false }, start: utc("2026-09-20T13:00:00Z"), end: utc("2026-09-20T14:00:00Z"), reason: "" },
  ],
}

describe("the day as the daemon draws it", () => {
  test("the rail runs the working hours of now's planning day, labelled in Day's zone, the now-line stamped", () => {
    const drawn = dayDrawOf(state, clock, HOURS, NOW, NO_ITEMS)
    expect(drawn.day).toEqual({
      label: "Mon 21 Sep",
      now: NOW,
      nowLabel: "10:12",
      rail: { start: utc("2026-09-21T12:00:00Z"), end: utc("2026-09-21T20:00:00Z"), hours: 8 },
      hours: ["09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00"],
    })
    expect(drawn.zone).toBe("America/Argentina/Buenos_Aires")
  })

  test("today's blocks stand in the You lane with their span in words; another day's do not", () => {
    const drawn = dayDrawOf(state, clock, HOURS, NOW, NO_ITEMS)
    expect(drawn.blocks.map((block) => [block.id, block.spanLabel])).toEqual([["b-day", "09:00 – 11:30"], ["b-loop", "13:00 – 15:00"]])
    expect(drawn.blocks[0]).toMatchObject({ title: "Bring the Day station to life", span: { start: utc("2026-09-21T12:00:00Z"), end: utc("2026-09-21T14:30:00Z") }, menu: [], press: null })
  })

  test("each block wears its name's words: a project its chip and its tickets counted, a line of text its reason after the dot", () => {
    const [project, text] = dayDrawOf(state, clock, HOURS, NOW, NO_ITEMS).blocks
    expect(project).toMatchObject({ chips: ["Project · Tracker · ONE"], state: "working", headline: "In progress · 1 of 3 tickets done" })
    expect(project!.children.map((child) => [child.id, child.state])).toEqual([["ONE-1", "settled"], ["ONE-2", "resting"], ["ONE-3", "resting"]])
    expect(text).toMatchObject({ title: "Close the loop", chips: [], state: "resting", headline: "Not started · stop at useful", children: [] })
  })

  test("before the projection there are no workers, no sources, nothing to name a block by, and the rail is off", () => {
    expect(dayDrawOf(EMPTY_STATE, clock, HOURS, NOW, NO_ITEMS)).toMatchObject({ workers: [], sources: [], names: [], afk: "off", blocks: [] })
  })


  test("each north stands in the order it was first agreed, wearing when it was agreed in Day's zone: the time today, the date before", () => {
    const tend = { kind: "project" as const, id: "p-tend", name: "Tend" }
    const repo = { kind: "repo" as const, id: "ai-sharing", name: "ai-sharing" }
    const norths = [
      { scope: repo, line: "Mirror Day once Brian says.", agreedAt: utc("2026-09-20T21:30:00Z"), revision: 1, history: [{ line: "Mirror Day once Brian says.", at: utc("2026-09-20T21:30:00Z") }] },
      { scope: tend, line: "One working station flow, end to end.", agreedAt: utc("2026-09-21T12:05:00Z"), revision: 2, history: [{ line: "The first flow.", at: utc("2026-09-18T12:00:00Z") }, { line: "One working station flow, end to end.", at: utc("2026-09-21T12:05:00Z") }] },
    ]
    expect(dayDrawOf({ ...state, norths }, clock, HOURS, NOW, NO_ITEMS).norths).toEqual([
      { scope: tend, line: "One working station flow, end to end.", agreedLabel: "agreed 09:05", revision: 2 },
      { scope: repo, line: "Mirror Day once Brian says.", agreedLabel: "agreed Sun 20 Sep", revision: 1 },
    ])
  })

  test("a day with no north agreed draws none", () => {
    expect(dayDrawOf(EMPTY_STATE, clock, HOURS, NOW, NO_ITEMS).norths).toEqual([])
  })

  test("working hours the clocks skip on a shift day are refused with the reason, never moved", () => {
    const madrid = planningClockOf({ zone: "Europe/Madrid" })
    expect(() => dayDrawOf(EMPTY_STATE, madrid, { from: "02:30", to: "05:30" }, utc("2026-03-29T08:00:00Z"), NO_ITEMS)).toThrow("02:30 does not happen on 2026-03-29 in Europe/Madrid: the clocks go forward 60 minutes.")
  })

  describe("with the items another station published", () => {
    const published = (minutesAgo: number): Items => ({
      source: "Tracker · ONE",
      publishedAt: NOW - minutesAgo * 60_000,
      items: [
        { kind: "project", id: "p-day", key: "", title: "Bring the Day station to life", isDone: false, tickets: [{ id: "t-1", key: "ONE-1", title: "Agree on the smallest useful scope", isDone: true }, { id: "t-2", key: "ONE-2", title: "Prototype the focus-group view", isDone: true }] },
        { kind: "ticket", id: "t-10", key: "ONE-10", title: "Wire the day cut", isDone: false },
      ],
    })

    test("the crumb names the source by the label it published; past half an hour the label says how old it is", () => {
      expect(dayDrawOf(EMPTY_STATE, clock, HOURS, NOW, published(2)).sources).toEqual(["Tracker · ONE"])
      expect(dayDrawOf(EMPTY_STATE, clock, HOURS, NOW, published(42)).sources).toEqual(["Tracker · ONE 42m old"])
      expect(dayDrawOf(EMPTY_STATE, clock, HOURS, NOW, published(3 * 60 + 5)).sources).toEqual(["Tracker · ONE 3h old"])
    })

    test("every published item stands ready for the name field: its kind and id, the key and title it matches on, and what leads it in the list — its key, or Project · the source", () => {
      expect(dayDrawOf(EMPTY_STATE, clock, HOURS, NOW, published(2)).names).toEqual([
        { kind: "project", id: "p-day", key: "", title: "Bring the Day station to life", lead: "Project · Tracker · ONE" },
        { kind: "ticket", id: "t-10", key: "ONE-10", title: "Wire the day cut", lead: "ONE-10" },
      ])
    })

    test("a block named by an item wears the item as it now stands; a stale projection is still the latest word", () => {
      const [project] = dayDrawOf(state, clock, HOURS, NOW, published(42)).blocks
      expect(project).toMatchObject({ state: "settled", headline: "Done · 2 of 2 tickets done", children: [{ id: "ONE-1" }, { id: "ONE-2" }] })
    })
  })
})

describe("the corner after an act", () => {
  const LOOP = state.blocks[1]!
  const last = (over: Partial<State["undo"]["last"]>): State => ({ ...state, undo: { ...EMPTY_STATE.undo, last: { kind: "act", isRefused: false, what: "moved Close the loop to 13:00", reason: "", ids: [LOOP.id], at: NOW, ...over } } })

  test("names the act just done with undo; a step with the press that walks back from it", () => {
    expect(dayDrawOf(last({}), clock, HOURS, NOW, NO_ITEMS).corner).toEqual({ key: `act:${NOW}`, words: "moved Close the loop to 13:00", reason: "", press: { action: "undo", label: "Undo", icon: "chevron_l" } })
    expect(dayDrawOf(last({ kind: "undo" }), clock, HOURS, NOW, NO_ITEMS).corner).toMatchObject({ words: "undone · moved Close the loop to 13:00", press: { action: "redo", label: "Redo", icon: "chevron_r" } })
    expect(dayDrawOf(last({ kind: "redo" }), clock, HOURS, NOW, NO_ITEMS).corner).toMatchObject({ words: "redone · moved Close the loop to 13:00", press: { action: "undo", label: "Undo" } })
  })

  test("stands for half a minute after the act, then the draw carries none", () => {
    expect(dayDrawOf(last({}), clock, HOURS, NOW + 29_000, NO_ITEMS).corner.key).toBe(`act:${NOW}`)
    expect(dayDrawOf(last({}), clock, HOURS, NOW + 30_000, NO_ITEMS).corner.key).toBe("")
    expect(dayDrawOf(EMPTY_STATE, clock, HOURS, NOW, NO_ITEMS).corner.key).toBe("")
  })

  test("a refused step offers the same press again, and its reason stands on the rows it touched until the next act", () => {
    const refused = last({ kind: "undo", isRefused: true, reason: "Google refused the write." })
    const drawn = dayDrawOf(refused, clock, HOURS, NOW, NO_ITEMS)
    expect(drawn.corner).toMatchObject({ key: `undo:${NOW}`, words: "moved Close the loop to 13:00 · not undone", reason: "Google refused the write.", press: { action: "undo", label: "Undo" } })
    expect(drawn.blocks.map((block) => [block.id, block.headline, block.headlineTone])).toEqual([["b-day", "In progress · 1 of 3 tickets done", "none"], ["b-loop", "Not started · stop at useful · Google refused the write.", "warn"]])
    expect(dayDrawOf(refused, clock, HOURS, NOW + 3_600_000, NO_ITEMS).blocks[1]!.headline).toContain("Google refused the write.")
    expect(dayDrawOf(last({ kind: "redo", isRefused: true, reason: "No." }), clock, HOURS, NOW, NO_ITEMS).corner).toMatchObject({ words: "moved Close the loop to 13:00 · not redone", press: { action: "redo" } })
  })
})
