import { describe, expect, test } from "bun:test"

import { dayDrawOf } from "./draw"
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
    { id: "b-day", name: { kind: "project", id: "p-day", name: "Bring the Day station to life", tickets: [{ id: "THE-4401", title: "Agree on the smallest useful scope", isDone: true }, { id: "THE-4402", title: "Prototype the focus-group view", isDone: false }, { id: "THE-4403", title: "Walk through one complete day", isDone: false }] }, start: utc("2026-09-21T12:00:00Z"), end: utc("2026-09-21T14:30:00Z"), reason: "" },
    { id: "b-loop", name: { kind: "text", line: "Close the loop" }, start: utc("2026-09-21T16:00:00Z"), end: utc("2026-09-21T18:00:00Z"), reason: "stop at useful" },
    { id: "b-yesterday", name: { kind: "text", line: "Yesterday's block" }, start: utc("2026-09-20T13:00:00Z"), end: utc("2026-09-20T14:00:00Z"), reason: "" },
  ],
}

describe("the day as the daemon draws it", () => {
  test("the rail runs the working hours of now's planning day, labelled in Day's zone, the now-line stamped", () => {
    const drawn = dayDrawOf(state, clock, HOURS, NOW)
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
    const drawn = dayDrawOf(state, clock, HOURS, NOW)
    expect(drawn.blocks.map((block) => [block.id, block.spanLabel])).toEqual([["b-day", "09:00 – 11:30"], ["b-loop", "13:00 – 15:00"]])
    expect(drawn.blocks[0]).toMatchObject({ title: "Bring the Day station to life", span: { start: utc("2026-09-21T12:00:00Z"), end: utc("2026-09-21T14:30:00Z") }, menu: [], press: null })
  })

  test("each block wears its name's words: a project its chip and its tickets counted, a line of text its reason after the dot", () => {
    const [project, text] = dayDrawOf(state, clock, HOURS, NOW).blocks
    expect(project).toMatchObject({ chips: ["Project · Linear"], state: "working", headline: "In progress · 1 of 3 tickets done" })
    expect(project!.children.map((child) => [child.id, child.state])).toEqual([["THE-4401", "settled"], ["THE-4402", "resting"], ["THE-4403", "resting"]])
    expect(text).toMatchObject({ title: "Close the loop", chips: [], state: "resting", headline: "Not begun · stop at useful", children: [] })
  })

  test("before the projection there are no workers, no sources, and the rail is off", () => {
    expect(dayDrawOf(EMPTY_STATE, clock, HOURS, NOW)).toMatchObject({ workers: [], sources: [], afk: "off", blocks: [] })
  })

  test("each north stands in the order it was first agreed, wearing when it was agreed in Day's zone: the time today, the date before", () => {
    const tend = { kind: "project" as const, id: "p-tend", name: "Tend" }
    const repo = { kind: "repo" as const, id: "ai-sharing", name: "ai-sharing" }
    const norths = [
      { scope: repo, line: "Mirror Day once Brian says.", agreedAt: utc("2026-09-20T21:30:00Z"), revision: 1, history: [{ line: "Mirror Day once Brian says.", at: utc("2026-09-20T21:30:00Z") }] },
      { scope: tend, line: "One working station flow, end to end.", agreedAt: utc("2026-09-21T12:05:00Z"), revision: 2, history: [{ line: "The first flow.", at: utc("2026-09-18T12:00:00Z") }, { line: "One working station flow, end to end.", at: utc("2026-09-21T12:05:00Z") }] },
    ]
    expect(dayDrawOf({ ...state, norths }, clock, HOURS, NOW).norths).toEqual([
      { scope: tend, line: "One working station flow, end to end.", agreedLabel: "agreed 09:05", revision: 2 },
      { scope: repo, line: "Mirror Day once Brian says.", agreedLabel: "agreed Sun 20 Sep", revision: 1 },
    ])
  })

  test("a day with no north agreed draws none", () => {
    expect(dayDrawOf(EMPTY_STATE, clock, HOURS, NOW).norths).toEqual([])
  })

  test("working hours the clocks skip on a shift day are refused with the reason, never moved", () => {
    const madrid = planningClockOf({ zone: "Europe/Madrid" })
    expect(() => dayDrawOf(EMPTY_STATE, madrid, { from: "02:30", to: "05:30" }, utc("2026-03-29T08:00:00Z"))).toThrow("02:30 does not happen on 2026-03-29 in Europe/Madrid: the clocks go forward 60 minutes.")
  })
})
