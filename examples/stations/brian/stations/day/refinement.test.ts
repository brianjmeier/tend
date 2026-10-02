/**
 * Day's side of a backlog refinement (DAY-03): the meeting recognised by a
 * title pattern; reminders, never a start — more of them the heavier the
 * speccing looks; Brian starts the prep one project at a time and Day asks
 * Backlog; what Backlog publishes of the prep becomes Needs you rows in its
 * group with a hop to the agent on each, and at the meeting one summary per
 * project; a block named for the meeting carries the prep's progress.
 */

import { describe, expect, test } from "bun:test"

import type { CalendarOccurrence } from "./calendar/occurrence"
import { NO_ITEMS, type Items } from "./lib/published-items"
import { NO_REFINEMENT, type Refinement } from "./lib/refinement-items"
import type { DrawnBlock, Hop } from "./presentation"
import { askPrep, heardPreps, keptAsks, laterProposalsOf, leadOf, nextRefinementOf, refinementDrawnOf, refinementPatternOf, refinementRowsOf, remindersDue, reopeningsOf, weightOf, type RefinementInputs } from "./refinement"
import { planningClockOf } from "./time"

const HOUR = 3_600_000
const clock = planningClockOf({ zone: "America/Argentina/Buenos_Aires" })
const at = (day: string, time: string): number => Date.parse(`2026-10-${day}T${time}:00-03:00`)
const MEETING = { title: "Sprint Grooming", start: at("02", "10:00"), end: at("02", "11:00") }

const occurrence = (changes: Partial<CalendarOccurrence> = {}): CalendarOccurrence => ({
  calendarId: "work", eventId: "e", uid: "grooming", originalStart: MEETING.start, start: MEETING.start, end: MEETING.end, title: "Sprint Grooming",
  response: "accepted", organizer: false, allDay: false, cancelled: false, updatedAt: MEETING.start - HOUR, ...changes,
})

const ITEMS: Items = {
  source: "Tracker · THE", publishedAt: at("01", "09:00"),
  items: [
    { kind: "project", id: "p1", key: "", title: "Deadlines", isDone: false, url: "", repository: "monorepo", tickets: [{ id: "THE-1", key: "THE-1", title: "Emit", isDone: false }, { id: "THE-2", key: "THE-2", title: "Digest", isDone: false }] },
    { kind: "project", id: "p2", key: "", title: "Billing", isDone: false, url: "", repository: "monorepo", tickets: [{ id: "THE-7", key: "THE-7", title: "Export", isDone: false }] },
    { kind: "ticket", id: "THE-1", key: "THE-1", title: "Emit", isDone: false, url: "", repository: "monorepo", spec: "specced" },
    { kind: "ticket", id: "THE-2", key: "THE-2", title: "Digest", isDone: false, url: "", repository: "monorepo", spec: "none" },
    { kind: "ticket", id: "THE-7", key: "THE-7", title: "Export", isDone: false, url: "", repository: "monorepo", spec: "specced" },
  ],
}

const PREP: Refinement = {
  publishedAt: at("01", "12:00"), meeting: MEETING, presenter: { sessionId: "s-presenter", isAlive: true }, isFollowedUp: false,
  projects: [{
    name: "Deadlines", agent: { sessionId: "s-deadlines", isAlive: true },
    summary: { specced: 1, speccing: 0, none: 1, open: 1, proposed: 1, split: 1 },
    tickets: [
      { key: "THE-1", title: "Emit", spec: "specced", blockedBy: [], questions: [], assignee: "Brian", proposals: [] },
      { key: "THE-2", title: "Digest", spec: "none", blockedBy: ["THE-1"], questions: ["Weekly or daily?", "Who reads it?"], assignee: "Alan", proposals: ["split", "assign", "split"] },
    ],
  }],
}

const talkToDay = (compose: string): Hop => ({ label: "Ask Day about this", to: { kind: "day" }, compose })
const inputs = (over: Partial<RefinementInputs> = {}): RefinementInputs => ({
  meeting: MEETING, refinement: NO_REFINEMENT, items: ITEMS, asks: [], stations: { day: { id: "day", title: "Day", icon: "sun" }, backlog: { id: "backlog", title: "Backlog", icon: "list" } },
  clock, now: at("01", "09:00"), talkToDay, ...over,
})

describe("recognising the meeting", () => {
  test("the default pattern is the meeting's current title, any case; a setting that is no pattern matches its words as they are", () => {
    expect(refinementPatternOf("").test("SPRINT GROOMING")).toBe(true)
    expect(refinementPatternOf("refinement|grooming").test("Backlog refinement")).toBe(true)
    expect(refinementPatternOf("grooming (").test("Team grooming (weekly)")).toBe(true)
  })

  test("the next matching meeting on Day's calendar that has not ended; declined ones and others are not it", () => {
    const pattern = refinementPatternOf("sprint grooming")
    expect(nextRefinementOf([occurrence(), occurrence({ uid: "standup", title: "Standup" })], ["work"], pattern, at("01", "09:00"))).toEqual(MEETING)
    expect(nextRefinementOf([occurrence({ response: "declined" })], ["work"], pattern, at("01", "09:00"))).toBeNull()
    expect(nextRefinementOf([occurrence()], ["work"], pattern, MEETING.end)).toBeNull()
  })
})

describe("reminding, never starting", () => {
  test("the weight is Backlog's tickets not specced and the projects they sit in", () => {
    expect(weightOf(ITEMS)).toEqual({ tickets: 1, projects: ["Deadlines"] })
    expect(weightOf(NO_ITEMS)).toEqual({ tickets: 0, projects: [] })
  })

  test("the first reminder comes earlier the heavier the speccing: half an hour a ticket, an hour a project, within two hours and three days", () => {
    expect(leadOf({ tickets: 0, projects: [] })).toBe(2 * HOUR)
    expect(leadOf({ tickets: 10, projects: ["a", "b"] })).toBe(7 * HOUR)
    expect(leadOf({ tickets: 400, projects: [] })).toBe(72 * HOUR)
  })

  test("three reminders — at the lead, half of it, a quarter of it — and none once the meeting started", () => {
    const weight = { tickets: 10, projects: ["a", "b"] }
    expect(remindersDue(MEETING, weight, MEETING.start - 8 * HOUR)).toBe(0)
    expect(remindersDue(MEETING, weight, MEETING.start - 7 * HOUR)).toBe(1)
    expect(remindersDue(MEETING, weight, MEETING.start - 3.5 * HOUR)).toBe(2)
    expect(remindersDue(MEETING, weight, MEETING.start - HOUR)).toBe(3)
    expect(remindersDue(MEETING, weight, MEETING.start)).toBe(0)
  })

  test("a due reminder is a Day row that offers Start prep by project and hops to Backlog by project; each reminder is a row of its own, so it comes back new", () => {
    const early = refinementRowsOf(inputs({ now: MEETING.start - 2 * HOUR }))
    expect(early).toHaveLength(1)
    const [row] = early
    expect(row).toMatchObject({ station: { title: "Day" }, title: `Sprint Grooming · ${clock.dateOf(MEETING.start)} 10:00`, word: "Prep not started", headline: "1 ticket not specced in 1 project", canDismiss: true })
    expect(row!.menu).toEqual([{ label: "Start prep", action: "prepareRefinement", subject: String(MEETING.start), picks: { field: "projects", verb: "Start with these", options: [{ value: "Deadlines", label: "Deadlines" }, { value: "Billing", label: "Billing" }] } }])
    expect(row!.hop.lead).toEqual({ label: "Open Backlog by project", to: { kind: "desk", station: "backlog", desk: "refinement" }, compose: "" })
    expect(row!.hop.others[0]!.compose).toContain('prep blocks named "Sprint Grooming prep"')
    const later = refinementRowsOf(inputs({ now: MEETING.start - 30 * 60_000 }))
    expect(later[0]!.id).not.toBe(row!.id)
    expect(refinementRowsOf(inputs({ now: MEETING.start - 10 * HOUR }))).toEqual([])
  })

  test("once Backlog publishes the prep for that meeting, the reminder leaves", () => {
    expect(refinementRowsOf(inputs({ now: MEETING.start - 2 * HOUR, refinement: PREP })).filter((row) => row.id.startsWith("refinement-remind"))).toEqual([])
  })
})

describe("Brian starts it, Day asks Backlog", () => {
  test("several projects are started with one press, each asked once; the reminder says what was asked and offers only the rest", () => {
    const both = askPrep([], MEETING, ["Deadlines", "Billing"], at("01", "10:00"))
    expect(both.opening).toEqual({ id: both.asks[0]!.id, kind: "prepare-refinement", input: { meeting: MEETING, projects: ["Deadlines", "Billing"] } })
    expect(() => askPrep(both.asks, MEETING, ["Billing", "Deadlines"], at("01", "10:01"))).toThrow("Backlog was already asked to prepare Billing, Deadlines for Sprint Grooming.")
    expect(askPrep(both.asks, MEETING, ["Billing", "Relay"], at("01", "10:01")).opening.input.projects).toEqual(["Relay"])
    const asked = askPrep([], MEETING, ["Deadlines"], at("01", "10:00"))
    const [row] = refinementRowsOf(inputs({ now: MEETING.start - 2 * HOUR, asks: asked.asks }))
    expect(row).toMatchObject({ word: "Asked Backlog", headline: "Preparing Deadlines" })
    expect(row!.menu[0]!.picks!.options).toEqual([{ value: "Billing", label: "Billing" }])
  })

  test("Backlog's answers are read in; a refusal is a Backlog row Brian can start again from, and the request is forgotten either way", () => {
    const one = askPrep([], MEETING, ["Deadlines"], at("01", "10:00"))
    const two = askPrep(one.asks, MEETING, ["Billing"], at("01", "10:00"))
    const heard = heardPreps(two.asks, new Map([[one.opening.id, { state: "settled" }], [two.opening.id, { state: "refused", refusal: "No checkout." }]]), at("01", "10:05"))
    expect(heard.heard.sort()).toEqual([one.opening.id, two.opening.id].sort())
    expect(heard.asks.map((ask) => [ask.projects, ask.state, ask.reason])).toEqual([[["Deadlines"], "prepared", ""], [["Billing"], "refused", "No checkout."]])
    const refused = refinementRowsOf(inputs({ asks: heard.asks })).find((row) => row.word === "Not prepared")!
    expect(refused).toMatchObject({ station: { title: "Backlog" }, title: "Billing for Sprint Grooming", headline: "No checkout." })
    expect(refused.menu[0]!.picks!.options).toEqual([{ value: "Billing", label: "Billing" }])
    expect(askPrep(heard.asks, MEETING, ["Billing"], at("01", "10:10")).asks.find((ask) => ask.projects.includes("Billing"))!.state).toBe("asked")
  })

  test("an ask the daemon no longer holds is opened again; asks for meetings a day past are let go", () => {
    const asked = askPrep([], MEETING, ["Deadlines"], at("01", "10:00"))
    expect(reopeningsOf(asked.asks, new Set())).toEqual([asked.opening])
    expect(reopeningsOf(asked.asks, new Set([asked.opening.id]))).toEqual([])
    expect(keptAsks(asked.asks, MEETING.end + 25 * HOUR)).toEqual([])
  })
})

describe("what the prep needs from Brian, in Backlog's group", () => {
  test("an open question is a row whose ↗ is the project's agent; a proposal waiting is a row whose ↗ is the ticket on Backlog's desk", () => {
    const rows = refinementRowsOf(inputs({ refinement: PREP }))
    const question = rows.find((row) => row.word === "Open question")!
    expect(question).toMatchObject({ station: { title: "Backlog" }, title: "THE-2 · Digest", headline: "Weekly or daily? · 1 more" })
    expect(question.hop.lead).toEqual({ label: "Talk to the Deadlines agent", to: { kind: "session", sessionId: "s-deadlines" }, compose: "About THE-2: " })
    expect(question.hop.others[0]).toEqual({ label: "Open in Backlog", to: { kind: "desk", station: "backlog", desk: "THE-2" }, compose: "" })
    const split = rows.find((row) => row.word === "Split proposed")!
    expect(split.hop.lead).toEqual({ label: "Open in Backlog", to: { kind: "desk", station: "backlog", desk: "THE-2" }, compose: "" })
    expect(split.hop.others[0]!.label).toBe("Talk to the Deadlines agent")
  })

  test("proposals stacked on one ticket are a row each, a reassignment among them, each with its own stable id", () => {
    const rows = refinementRowsOf(inputs({ refinement: PREP })).filter((row) => row.id.startsWith("refinement-proposal"))
    expect(rows.map((row) => [row.id, row.word])).toEqual([
      ["refinement-proposal:THE-2:split:0", "Split proposed"],
      ["refinement-proposal:THE-2:assign:0", "Reassign proposed"],
      ["refinement-proposal:THE-2:split:1", "Split proposed"],
    ])
  })

  test("an agent that is archived is still named on the hop, disabled saying so", () => {
    const gone = { ...PREP, projects: [{ ...PREP.projects[0]!, agent: { sessionId: "s-deadlines", isAlive: false } }] }
    expect(refinementRowsOf(inputs({ refinement: gone })).find((row) => row.word === "Open question")!.hop.lead.reason).toBe("The agent is archived.")
  })

  test("at the meeting — from half an hour before until two hours after — one summary per project opens Backlog by project, the presenter in ⋯", () => {
    expect(refinementRowsOf(inputs({ refinement: PREP, now: MEETING.start - HOUR })).filter((row) => row.id.startsWith("refinement-summary"))).toEqual([])
    const summary = refinementRowsOf(inputs({ refinement: PREP, now: MEETING.start - 10 * 60_000 })).find((row) => row.id.startsWith("refinement-summary"))!
    expect(summary).toMatchObject({ station: { title: "Backlog" }, title: "Refinement · Deadlines", word: "1 specced · 1 open · 1 split · 1 proposed", headline: "Sprint Grooming" })
    expect(summary.hop.lead.to).toEqual({ kind: "desk", station: "backlog", desk: "refinement" })
    expect(summary.hop.others[0]).toEqual({ label: "Talk to the presenter", to: { kind: "session", sessionId: "s-presenter" }, compose: "" })
    expect(refinementRowsOf(inputs({ refinement: PREP, now: MEETING.end + 3 * HOUR })).filter((row) => row.id.startsWith("refinement-summary"))).toEqual([])
  })
})

test("a block named for the meeting carries the prep's progress in Backlog's counts; other blocks, or no prep, are left as they are", () => {
  const block = { id: "b1", title: "Sprint Grooming prep", headline: "Planned" } as DrawnBlock
  const drawnWith = refinementDrawnOf(refinementPatternOf("sprint grooming"), PREP)
  expect(drawnWith(block).headline).toBe("Planned · Prep · 1 of 2 specced · 1 open")
  expect(drawnWith({ ...block, title: "Deep work" }).headline).toBe("Planned")
  expect(refinementDrawnOf(refinementPatternOf("sprint grooming"), NO_REFINEMENT)(block).headline).toBe("Planned")
})

test("the presenting agent's action points become Later proposals that say which meeting they came from", () => {
  expect(laterProposalsOf(MEETING, [{ title: "Ask Alan about cycle 43", reason: "Brian took it" }])).toEqual([{ title: "Ask Alan about cycle 43", reason: "From Sprint Grooming: Brian took it" }])
})
