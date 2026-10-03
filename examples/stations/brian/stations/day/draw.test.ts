import { beforeEach as resetIds } from "bun:test";
import { stationIoFixture } from "../../testing/station-io";
import { describe, expect, test } from "bun:test"

import { back, turnAfkOn } from "./afk"
import { enqueueCalendarWrites } from "./calendar/outbox"
import { dayDrawOf } from "./draw"
import { createGoal } from "./goal"
import { approveGoalProposal, proposeGoal } from "./goal-proposal"
import { crumbOf, NOT_DOUBLED, type DrawnCatchUpRow } from "./presentation"
import { NO_ITEMS, type Items } from "./lib/published-items"
import type { LaterRow } from "./later"
import { lineOf, refersTo, refersToGoal, refersToNorth, refersToReport } from "./log"
import { EMPTY_STATE, type State } from "./memory"
import type { NorthProposal } from "./proposal"
import { repositoriesOf } from "./lib/managed-repositories"
import type { DayRepositories } from "./repository"
import type { DayWorkerFact, DayWorkerFeed, DayWorkerLifecycleFact } from "./lib/day-worker-feed"
import { planningClockOf } from "./time"
import { skipTonight, wrapUp } from "./wrap-up"

let testIds = stationIoFixture().io.newId;
resetIds(() => { testIds = stationIoFixture().io.newId; });

const utc = (iso: string): number => Date.parse(iso)

const clock = planningClockOf({ zone: "America/Argentina/Buenos_Aires" })
const HOURS = { from: "09:00", to: "17:00" }
const REPOS: DayRepositories = { catalog: repositoriesOf(["brianjmeier/tend", "example-org/monorepo"]), fallback: "" }
const NOW = utc("2026-09-21T13:12:00Z")
const unknownOf = (fact: DayWorkerFact): DayWorkerLifecycleFact => ({ ...fact, lifecycle: "unknown", children: fact.children.map(unknownOf) })
const workerFeed = (status: DayWorkerFeed["status"], workers: readonly DayWorkerLifecycleFact[]): DayWorkerFeed => ({ status, at: status === "missing" ? null : NOW, workers })
const legacyFeed = (workers: readonly DayWorkerFact[]): DayWorkerFeed => workerFeed("fresh", workers.map(unknownOf))

const state: State = {
  ...EMPTY_STATE,
  blocks: [
    { id: "b-day", name: { kind: "project", id: "p-day", name: "Bring the Day station to life", source: "Tracker · ONE", tickets: [{ id: "t-1", key: "ONE-1", title: "Agree on the smallest useful scope", isDone: true }, { id: "t-2", key: "ONE-2", title: "Prototype the focus-group view", isDone: false }, { id: "t-3", key: "ONE-3", title: "Walk through one complete day", isDone: false }] }, start: utc("2026-09-21T12:00:00Z"), end: utc("2026-09-21T14:30:00Z"), reason: "", repository: "" },
    { id: "b-loop", name: { kind: "text", line: "Close the loop", isResolving: false }, start: utc("2026-09-21T16:00:00Z"), end: utc("2026-09-21T18:00:00Z"), reason: "stop at useful", repository: "tend" },
    { id: "b-yesterday", name: { kind: "text", line: "Yesterday's block", isResolving: false }, start: utc("2026-09-20T13:00:00Z"), end: utc("2026-09-20T14:00:00Z"), reason: "", repository: "" },
  ],
}

describe("the day as the daemon draws it", () => {
  test("DAY-09: an empty afternoon begins at now, reaches evening proposals, and places whole-hour marks from that exact start", () => {
    const proposed = (id: string, start: string, end: string) => ({ id, kind: "block" as const, title: id, start: utc(start), end: utc(end), later: "", goalId: "", reason: "", at: utc("2026-09-21T19:31:00Z"), cut: "" })
    const evening: State = { ...EMPTY_STATE, assistantProposals: [proposed("dp-1", "2026-09-21T21:30:00Z", "2026-09-21T22:00:00Z"), proposed("dp-2", "2026-09-21T22:00:00Z", "2026-09-21T23:00:00Z")] }
    const now = utc("2026-09-21T19:40:00Z")
    const day = dayDrawOf(evening, clock, HOURS, now, NO_ITEMS, REPOS).day
    expect(day.rail).toEqual({ start: now, end: utc("2026-09-21T23:00:00Z"), hours: 3 + 20 / 60 })
    expect(day.firstHourAt).toBe(utc("2026-09-21T20:00:00Z"))
    expect(day.hours).toEqual(["17:00", "18:00", "19:00"])
    const morning = dayDrawOf({ ...EMPTY_STATE, blocks: [{ ...state.blocks[0]!, start: utc("2026-09-21T12:00:00Z"), end: utc("2026-09-21T13:00:00Z") }] }, clock, HOURS, utc("2026-09-21T15:40:00Z"), NO_ITEMS, REPOS).day
    expect(morning.rail.start).toBe(utc("2026-09-21T12:00:00Z"))
    expect(morning.firstHourAt).toBe(morning.rail.start)
    expect(morning.hours[0]).toBe("09:00")
    expect(morning.hours.at(-1)).toBe("16:00")
  })

  test("an unresolved double question keeps the corner strip through the wait and instruction, then clears it", () => {
    const row: DrawnCatchUpRow = { id: "claim-one", workerId: "worker-one", workerTitle: "Review", timeLabel: "10:12", ageLabel: "1m",
      question: "Which decoder?", answer: "", reason: "Ask Brian.", undo: "", reach: "local", state: "held" }
    const cornerFor = (escalation: DrawnCatchUpRow["escalation"]) => dayDrawOf(state, clock, HOURS, NOW, NO_ITEMS, REPOS, undefined, "", workerFeed("missing", []), {
      waiting: [{ ...row, escalation }], answered: [], nothingNeeded: 0,
    }).corner
    for (const phase of ["pending", "observing", "sent"] as const) {
      expect(cornerFor(phase)).toMatchObject({ key: "double:claim-one", words: "Review asks: Which decoder?", press: { action: "showHandovers" } })
    }
    expect(cornerFor("suppressed").key).toBe("")
    expect(cornerFor("answered").key).toBe("")
  })

  test("a queued calendar write reads as unconfirmed in read-only mode, never waiting to sync", () => {
    const calendarOutbox = enqueueCalendarWrites(EMPTY_STATE.calendarOutbox, [{ kind: "blockMoved", block: state.blocks[1]! }], NOW)
    const waiting = dayDrawOf({ ...state, calendarOutbox }, clock, HOURS, NOW, NO_ITEMS, REPOS)
    expect(waiting.sources).not.toContain("Calendar 1 change waiting to sync")
    expect(waiting.retiredCalendarWrites).toBe(1)
    expect(dayDrawOf(state, clock, HOURS, NOW, NO_ITEMS, REPOS).sources).not.toContain("Calendar 1 change waiting to sync")
  })

  test("durable Goal proposals show their source, approval target, attachment decision, and ticket state", () => {
    const staffed = {
      ...state,
      starts: [{ state: "accepted" as const, requestId: "request-one", slot: "slot-one", block: "b-loop", at: NOW }],
    }
    const proposed = proposeGoal(staffed, "worker-one", [{ sessionId: "worker-one", slot: "slot-one", requestId: "request-one" }], {
      id: "goal-proposal-one", intent: { kind: "new", line: "Make Day useful" }, ticket: "Write the quick-start guide",
    }, NOW)
    const pending = dayDrawOf(proposed, clock, HOURS, NOW, NO_ITEMS, REPOS).goalProposals[0]!
    expect(pending).toMatchObject({
      id: "goal-proposal-one", status: "pending", line: "Make Day useful", sourceBlock: "Close the loop",
      target: { kind: "new" }, ticket: { title: "Write the quick-start guide", word: "suggested" },
    })

    const approved = approveGoalProposal(proposed, "goal-proposal-one", { target: { kind: "new", id: "g-one" }, attachToBlock: true }, NOW + 1)
    expect(dayDrawOf(approved, clock, HOURS, NOW, NO_ITEMS, REPOS).goalProposals[0]).toMatchObject({
      id: "goal-proposal-one", status: "approved", line: "Make Day useful", sourceBlock: "Close the loop",
      attachedToBlock: true, ticket: { title: "Write the quick-start guide", word: "suggested" },
    })
  })

  test("independent Goals are listed by id and a block can attach one without inheriting another by repository", () => {
    const goals = createGoal(createGoal([], { id: "g-one", line: "Make Day useful", repository: "tend", at: NOW - 60_000 }), { id: "g-two", line: "Reduce review time", repository: "tend", at: NOW })
    const free = dayDrawOf({ ...state, goals, blocks: [{ ...state.blocks[1]!, repository: "tend" }] }, clock, HOURS, NOW, NO_ITEMS, REPOS)
    expect(free.goals.map((goal) => [goal.id, goal.line, goal.revision])).toEqual([["g-one", "Make Day useful", 1], ["g-two", "Reduce review time", 1]])
    expect(free.blocks[0]!.chips).not.toContain("Goal · Make Day useful")
    expect(free.blocks[0]!.menu.find((item) => item.action === "attachGoal")).toEqual({ label: "Attach a Goal", action: "attachGoal", choice: { field: "goalId", options: [{ value: "g-one", label: "Make Day useful" }, { value: "g-two", label: "Reduce review time" }] } })
    const attached = dayDrawOf({ ...state, goals, blocks: [{ ...state.blocks[1]!, goalId: "g-one" }] }, clock, HOURS, NOW, NO_ITEMS, REPOS).blocks[0]!
    expect(attached.chips).toContain("Goal · Make Day useful")
    expect(attached.menu.find((item) => item.action === "attachGoal")?.choice?.options).toEqual([{ value: "", label: "No Goal" }, { value: "g-two", label: "Reduce review time" }])
  })

  test("a Goal's Log line opens that Goal by its independent id", () => {
    const goals = createGoal([], { id: "g-one", line: "Make Day useful", at: NOW })
    const drawn = dayDrawOf({ ...state, goals, log: [lineOf(NOW, "Goal agreed · Make Day useful", refersToGoal("g-one"))] }, clock, HOURS, NOW, NO_ITEMS, REPOS)
    expect(drawn.log.lines[0]!.menu[0]).toEqual({ label: "Open what it refers to", action: "openRefers", opens: { kind: "goal", id: "g-one" } })
  })
  test("a report Log line opens the saved draft by id", () => {
    const drawn = dayDrawOf({ ...state, log: [lineOf(NOW, "report · Day", refersToReport("report-one"))] }, clock, HOURS, NOW, NO_ITEMS, REPOS)
    expect(drawn.log.lines[0]?.menu[0]).toEqual({ label: "Open report", action: "showReport", opens: { kind: "report", id: "report-one" } })
  })
  test("an accepted Worker is placed inside its Day block with its desk and own need", () => {
    const linked: State = { ...state, starts: [{ state: "accepted", requestId: "start-1", slot: "w-1", block: "b-day", at: NOW }] }
    const fact: DayWorkerFact = { slot: "w-1", sessionId: "s-1", title: "Build Day", work: "needs", ownNeeds: true, word: "needs you", hand: "Choose a layout", at: "2026-09-21T13:10:00Z", children: [] }
    const drawn = dayDrawOf(linked, clock, HOURS, NOW, NO_ITEMS, REPOS, undefined, "", legacyFeed([fact]))
    expect(drawn.workers).toMatchObject([{ id: "w-1", blockId: "b-day", sessionId: "s-1", needsYou: true, state: "needs", headline: "Choose a layout", span: state.blocks[0] && { start: state.blocks[0].start, end: state.blocks[0].end } }])
  })

  test("a parent Worker summarizes a child's need and longest wait without an amber headline", () => {
    const linked: State = { ...state, starts: [{ state: "accepted", requestId: "start-1", slot: "w-parent", block: "b-day", at: NOW }] }
    const child: DayWorkerFact = { slot: "w-child", sessionId: "s-child", title: "Review layout", work: "needs", ownNeeds: true, word: "needs you", hand: "Choose the layout", at: new Date(NOW - 3 * 3_600_000).toISOString(), children: [] }
    const parent: DayWorkerFact = { slot: "w-parent", sessionId: "s-parent", title: "Build Day", work: "needs", ownNeeds: false, word: "working", hand: "Building", at: new Date(NOW).toISOString(), children: [child] }
    const [row] = dayDrawOf(linked, clock, HOURS, NOW, NO_ITEMS, REPOS, undefined, "", legacyFeed([parent])).workers
    expect(row).toMatchObject({ id: "w-parent", headline: "Building · 1 needs you · oldest 3h", headlineTone: "none", children: [{ id: "w-child", word: "needs you", state: "needs", age: "3h" }] })
  })
  test("a persisted started Worker stays in its block and becomes unknown when Workers' readout is unavailable", () => {
    const started: State = { ...state, starts: [{ state: "started", requestId: "start-1", slot: "w-1", sessionId: "s-1", via: "delegate", block: "b-day", at: NOW }] }
    const fact: DayWorkerLifecycleFact = { slot: "w-1", sessionId: "s-1", title: "Build Day", work: "working", ownNeeds: false, word: "working", hand: "Building", at: null, children: [], lifecycle: "running" }
    const fresh = dayDrawOf(started, clock, HOURS, NOW, NO_ITEMS, REPOS, undefined, "", workerFeed("fresh", [fact]))
    expect(fresh.workers).toMatchObject([{ id: "w-1", blockId: "b-day", sessionId: "s-1", word: "working" }])
    expect(fresh.blocks[0]!.headline).toContain("Building · 1 worker")
    for (const status of ["stale", "missing"] as const) {
      const draw = dayDrawOf(started, clock, HOURS, NOW, NO_ITEMS, REPOS, undefined, "", workerFeed(status, [fact]))
      expect(draw.workers).toMatchObject([{ id: "w-1", blockId: "b-day", sessionId: "s-1", word: "unknown" }])
      expect(draw.blocks[0]!.headline).toContain("Worker status unknown")
    }
    const burning: State = { ...started, focus: [{ block: "b-day", focusState: "back-burner", leftFocusAt: NOW }] }
    expect(dayDrawOf(burning, clock, HOURS, NOW, NO_ITEMS, REPOS, undefined, "", workerFeed("stale", [fact])).workers[0]).toMatchObject({ id: "b-day", state: "resting", word: "unknown" })
  })

  test("a failed launch offers Retry, while an explicit retirement ends the back-burner's live dot", () => {
    const failed: State = { ...state, starts: [{ state: "failed", requestId: "start-1", slot: "w-1", block: "b-day", why: "Clone failed", at: NOW }] }
    const drawn = dayDrawOf(failed, clock, HOURS, NOW, NO_ITEMS, REPOS)
    expect(drawn.blocks[0]).toMatchObject({ headline: expect.stringContaining("Start failed · Clone failed"), press: { action: "start", label: "Retry" } })
    expect(drawn.workers).toEqual([])
    const retired: State = { ...state, starts: [{ state: "retired", requestId: "start-1", slot: "w-1", sessionId: "s-1", block: "b-day", reason: "archived", at: NOW }] }
    expect(dayDrawOf(retired, clock, HOURS, NOW, NO_ITEMS, REPOS).blocks[0]!.headline).toContain("Worker retired · archived")
    const burning = { ...retired, focus: [{ block: "b-day", focusState: "back-burner" as const, leftFocusAt: NOW }] }
    expect(dayDrawOf(burning, clock, HOURS, NOW, NO_ITEMS, REPOS).workers[0]).toMatchObject({ id: "b-day", state: "gone", word: "retired", children: [] })
  })
  test("the rail runs the working hours of now's planning day, labelled in Day's zone, the now-line stamped", () => {
    const drawn = dayDrawOf(state, clock, HOURS, NOW, NO_ITEMS, REPOS)
    expect(drawn.day).toEqual({
      label: "Mon 21 Sep",
      now: NOW,
      nowLabel: "10:12",
      rail: { start: utc("2026-09-21T12:00:00Z"), end: utc("2026-09-21T20:00:00Z"), hours: 8 },
      firstHourAt: utc("2026-09-21T12:00:00Z"),
      hours: ["09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00"],
    })
    expect(drawn.zone).toBe("America/Argentina/Buenos_Aires")
  })

  test("today's blocks stand in the You lane with their span in words; another day's do not", () => {
    const drawn = dayDrawOf(state, clock, HOURS, NOW, NO_ITEMS, REPOS)
    expect(drawn.blocks.map((block) => [block.id, block.spanLabel])).toEqual([["b-day", "09:00 – 11:30"], ["b-loop", "13:00 – 15:00"]])
    expect(drawn.blocks[0]).toMatchObject({ title: "Bring the Day station to life", span: { start: utc("2026-09-21T12:00:00Z"), end: utc("2026-09-21T14:30:00Z") } })
  })

  test("the block in progress leads with Park; the one not begun with Start, live once its workspace resolves; one ended or done leads with nothing", () => {
    const [inProgress, notBegun] = dayDrawOf(state, clock, HOURS, NOW, NO_ITEMS, REPOS).blocks
    expect(inProgress!.press).toEqual({ action: "park", label: "Park", icon: "square" })
    expect(notBegun!.press).toEqual({ action: "start", label: "Start", icon: "bolt" })
    const [ended] = dayDrawOf(state, clock, HOURS, utc("2026-09-21T19:00:00Z"), NO_ITEMS, REPOS).blocks
    expect(ended).toMatchObject({ headline: "Ended · 1 of 3 tickets done", press: null })
    const done = { ...state.blocks[0]!, name: { ...state.blocks[0]!.name, tickets: [{ id: "t-1", key: "ONE-1", title: "Agree on the smallest useful scope", isDone: true }] } }
    expect(dayDrawOf({ ...state, blocks: [done] }, clock, HOURS, NOW, NO_ITEMS, REPOS).blocks[0]).toMatchObject({ headline: "Done · 1 of 1 tickets done", press: null })
  })

  test("every block's ⋯ keeps the actions in order, including a meaningful repository change and a ticket link where available", () => {
    const ticket = { id: "b-10", name: { kind: "ticket" as const, id: "t-10", key: "ONE-10", title: "Wire the day cut", isDone: false }, start: utc("2026-09-21T18:00:00Z"), end: utc("2026-09-21T19:00:00Z"), reason: "", repository: "" }
    const items: Items = { source: "Tracker · ONE", publishedAt: NOW, items: [{ kind: "ticket", id: "t-10", key: "ONE-10", title: "Wire the day cut", isDone: false, url: "https://tracker.example/ONE-10", repository: "tend" }] }
    const [text, linked] = dayDrawOf({ ...state, blocks: [state.blocks[1]!, ticket] }, clock, HOURS, NOW, items, REPOS).blocks
    expect(text!.menu).toEqual([
      { label: "Later", action: "later" },
      { label: "Re-plan", action: "replan", reason: "Re-planning by keyboard is not built: a drag on the block moves it, a drag on its edge resizes it." },
      { label: "Delegate to a worker", action: "delegate" },
      { label: "Change repository", action: "attach", choice: { field: "repository", options: [{ value: "monorepo", label: "monorepo" }] } },
      { label: "Open in Calendar", action: "openCalendar", reason: "The calendar is not built yet (slice 3)." },
      { label: "Drop", action: "drop", danger: true },
    ])
    expect(linked!.menu.map((item) => item.label)).toEqual(["Later", "Re-plan", "Delegate to a worker", "Change repository", "Open the ticket", "Open in Calendar", "Drop"])
    expect(linked!.menu[4]).toEqual({ label: "Open the ticket", action: "openTicket", href: "https://tracker.example/ONE-10" })
  })

  test("each block wears its name's words: a project its chip and its tickets counted, a line of text its reason after the dot", () => {
    const [project, text] = dayDrawOf(state, clock, HOURS, NOW, NO_ITEMS, REPOS).blocks
    expect(project).toMatchObject({ chips: ["Project · Tracker · ONE"], state: "working", headline: "In progress · 1 of 3 tickets done" })
    expect(project!.children.map((child) => [child.id, child.state])).toEqual([["ONE-1", "settled"], ["ONE-2", "resting"], ["ONE-3", "resting"]])
    expect(text).toMatchObject({ title: "Close the loop", chips: ["tend"], state: "resting", headline: "Not started · stop at useful", children: [] })
  })

  test("before the projection there are no workers, no sources, nothing to name a block by, and the rail is off", () => {
    expect(dayDrawOf(EMPTY_STATE, clock, HOURS, NOW, NO_ITEMS, REPOS)).toMatchObject({ workers: [], sources: [], names: [], afk: "off", blocks: [] })
  })


  test("each north stands in the order it was first agreed, wearing when it was agreed in Day's zone: the time today, the date before", () => {
    const tend = { kind: "project" as const, id: "p-tend", name: "Tend" }
    const repo = { kind: "repo" as const, id: "ai-sharing", name: "ai-sharing" }
    const norths = [
      { scope: repo, line: "Mirror Day once Brian says.", agreedAt: utc("2026-09-20T21:30:00Z"), revision: 1, history: [{ line: "Mirror Day once Brian says.", at: utc("2026-09-20T21:30:00Z") }] },
      { scope: tend, line: "One working station flow, end to end.", agreedAt: utc("2026-09-21T12:05:00Z"), revision: 2, history: [{ line: "The first flow.", at: utc("2026-09-18T12:00:00Z") }, { line: "One working station flow, end to end.", at: utc("2026-09-21T12:05:00Z") }] },
    ]
    expect(dayDrawOf({ ...state, norths }, clock, HOURS, NOW, NO_ITEMS, REPOS).norths).toEqual([
      { scope: tend, line: "One working station flow, end to end.", agreedLabel: "agreed 09:05", revision: 2 },
      { scope: repo, line: "Mirror Day once Brian says.", agreedLabel: "agreed Sun 20 Sep", revision: 1 },
    ])
  })

  describe("a north a worker proposed (A2a)", () => {
    const tend = { kind: "project" as const, id: "p-tend", name: "Tend" }
    const proposal: NorthProposal = { id: "p-1", scope: tend, line: "Tidy notes into the intake flow.", proposedBy: "s-notes", block: "b-loop", at: utc("2026-09-21T13:40:00Z"), ticket: { title: "", filing: "suggested", note: "" } }
    const AGREE = { action: "agreeProposal", label: "Agree", icon: "check" as const }
    const EDIT = { label: "Edit", action: "editProposal" }
    const DISMISS = { label: "Dismiss", action: "dismissProposal", danger: true }
    const FILE = { label: "File the ticket", action: "fileProposalTicket" }
    const drawnOf = (over: Partial<NorthProposal> = {}) => dayDrawOf({ ...state, proposals: [{ ...proposal, ...over }] }, clock, HOURS, NOW, NO_ITEMS, REPOS).proposals

    test("stands under the norths: its scope, its line, when it came and from which block, ✓ to agree, Edit and Dismiss behind ⋯", () => {
      expect(drawnOf()).toEqual([{ id: "p-1", scope: tend, line: "Tidy notes into the intake flow.", facts: "proposed 10:40 · Close the loop", ticket: { title: "", word: "", tone: "none" }, press: AGREE, menu: [EDIT, DISMISS] }])
    })

    test("a suggested ticket is shown and filing it is its own press in ⋯, waiting once it is asked or filed", () => {
      const ticket = (filing: "suggested" | "asked" | "filed" | "refused", note = "") => ({ title: "Fold the intake notes into the flow", filing, note })
      expect(drawnOf({ ticket: ticket("suggested") })[0]).toMatchObject({ ticket: { title: "Fold the intake notes into the flow", word: "suggested", tone: "none" }, menu: [EDIT, FILE, DISMISS] })
      expect(drawnOf({ ticket: ticket("asked") })[0]).toMatchObject({ ticket: { word: "filing…", tone: "none" }, menu: [EDIT, { ...FILE, reason: "The ticket is being filed." }, { ...DISMISS, reason: "The ticket is being filed; wait for Backlog's answer." }] })
      expect(drawnOf({ ticket: ticket("filed", "ONE-12") })[0]).toMatchObject({ ticket: { word: "filed ONE-12", tone: "ok" }, menu: [EDIT, { ...FILE, reason: "Filed as ONE-12." }, DISMISS] })
      expect(drawnOf({ ticket: ticket("refused", "The source is down.") })[0]).toMatchObject({ ticket: { word: "not filed · The source is down.", tone: "warn" }, menu: [EDIT, FILE, DISMISS] })
    })

    test("one from an earlier day wears its date, and one whose block is gone names none", () => {
      expect(drawnOf({ at: utc("2026-09-20T21:30:00Z"), block: "b-gone" })[0]!.facts).toBe("proposed Sun 20 Sep")
    })

    test("after goal approval, an unfiled ticket is a separate actionable Day suggestion", () => {
      const [suggestion] = drawnOf({ approvedAt: utc("2026-09-21T13:45:00Z"), ticket: { title: "Fold the notes", filing: "suggested", note: "" } })
      expect(suggestion).toMatchObject({ kind: "ticket", line: "Fold the notes", facts: "goal approved 10:45 · suggested", press: { action: "fileProposalTicket", label: "Create ticket" }, menu: [DISMISS] })
    })
  })

  test("a day with no north agreed draws none", () => {
    expect(dayDrawOf(EMPTY_STATE, clock, HOURS, NOW, NO_ITEMS, REPOS).norths).toEqual([])
  })

  test("working hours the clocks skip on a shift day are refused with the reason, never moved", () => {
    const madrid = planningClockOf({ zone: "Europe/Madrid" })
    expect(() => dayDrawOf(EMPTY_STATE, madrid, { from: "02:30", to: "05:30" }, utc("2026-03-29T08:00:00Z"), NO_ITEMS, REPOS)).toThrow("02:30 does not happen on 2026-03-29 in Europe/Madrid: the clocks go forward 60 minutes.")
  })

  describe("Start needs a repository (A7a)", () => {
    const text = { id: "b-free", name: { kind: "text" as const, line: "Tidy the notes", isResolving: false }, start: utc("2026-09-21T18:00:00Z"), end: utc("2026-09-21T19:00:00Z"), reason: "", repository: "" }
    const drawnOf = (blocks: State["blocks"], repositories = REPOS) => dayDrawOf({ ...state, blocks }, clock, HOURS, NOW, NO_ITEMS, repositories).blocks

    test("a block not begun that resolves no repository says so on its second line, amber, and its Start waits on the same words", () => {
      const [free] = drawnOf([text])
      expect(free).toMatchObject({ headline: "Not started · Start needs a repository", headlineTone: "warn" })
      expect(free!.press).toEqual({ action: "start", label: "Start", icon: "bolt", reason: "Start needs a repository." })
      expect(free!.menu.find((item) => item.action === "delegate")).toEqual({ label: "Delegate to a worker", action: "delegate", reason: "Start needs a repository." })
    })

    test("its ⋯ offers to attach one of the repositories Workers manages, in place, after Delegate", () => {
      const [free] = drawnOf([text])
      expect(free!.menu.map((item) => item.label)).toEqual(["Later", "Re-plan", "Delegate to a worker", "Attach a repository", "Open in Calendar", "Drop"])
      expect(free!.menu[3]).toEqual({ label: "Attach a repository", action: "attach", choice: { field: "repository", options: [{ value: "tend", label: "tend" }, { value: "monorepo", label: "monorepo" }] } })
    })

    test("a block that resolves one — attached, or through Day's setting for a named item — says nothing of it and offers no attaching", () => {
      const ticket = { ...text, id: "b-10", name: { kind: "ticket" as const, id: "t-10", key: "ONE-10", title: "Wire the day cut", isDone: false } }
      const [attached, named] = drawnOf([{ ...text, repository: "tend" }, ticket], { ...REPOS, fallback: "monorepo" })
      for (const block of [attached!, named!]) {
        expect(block).toMatchObject({ headline: "Not started", headlineTone: "none" })
        expect(block.press).toEqual({ action: "start", label: "Start", icon: "bolt" })
        expect(block.menu.map((item) => item.label)).not.toContain("Attach a repository")
      }
    })

    test("a block already begun keeps its line; its ⋯ still offers attaching, for Delegate; a done one does not", () => {
      const now = { ...text, start: utc("2026-09-21T13:00:00Z"), end: utc("2026-09-21T14:00:00Z") }
      const [inProgress] = drawnOf([now])
      expect(inProgress).toMatchObject({ headline: "In progress", headlineTone: "none" })
      expect(inProgress!.menu.map((item) => item.label)).toContain("Attach a repository")
      const done = { ...text, name: { kind: "ticket" as const, id: "t-9", key: "ONE-9", title: "Shipped", isDone: true } }
      expect(drawnOf([done])[0]!.menu.map((item) => item.label)).not.toContain("Attach a repository")
    })

    test("with no repository managed an Idea can start a conversation-only Worker", () => {
      const [free] = drawnOf([text], { catalog: {}, fallback: "" })
      expect(free!.press).toEqual({ action: "start", label: "Start", icon: "bolt" })
      expect(free!.headline).toBe("Not started")
      expect(free!.menu.map((item) => item.label)).not.toContain("Attach a repository")
    })

    test("with one managed repository an Idea can start without a chooser or redundant chip", () => {
      const [free] = drawnOf([text], { catalog: repositoriesOf(["brianjmeier/tend"]), fallback: "" })
      expect(free!.press).toEqual({ action: "start", label: "Start", icon: "bolt" })
      expect(free!.chips).toEqual([])
      expect(free!.menu.map((item) => item.label)).not.toContain("Change repository")
    })

    test("with several repositories the chosen one is visible and can be changed", () => {
      const [free] = drawnOf([{ ...text, repository: "tend" }])
      expect(free!.chips).toContain("tend")
      expect(free!.menu.find((item) => item.label === "Change repository")).toEqual({ label: "Change repository", action: "attach", choice: { field: "repository", options: [{ value: "monorepo", label: "monorepo" }] } })
    })
  })

  describe("a worker started from a block (A7)", () => {
    const drawnWith = (starts: State["starts"], at = NOW) => dayDrawOf({ ...state, starts }, clock, HOURS, at, NO_ITEMS, REPOS).blocks.find((block) => block.id === "b-loop")!
    const asked = { state: "asked" as const, requestId: "start-b-loop-a", block: "b-loop", at: NOW }
    const accepted = { state: "accepted" as const, requestId: "start-b-loop-a", slot: "slot-7", block: "b-loop", at: NOW }

    test("while Workers is asked, and once it accepted a slot, the block reads Starting… and Start is gone: a block asks for one worker", () => {
      for (const start of [asked, accepted]) {
        const drawn = drawnWith([start])
        expect(drawn).toMatchObject({ headline: "Starting… · stop at useful", headlineTone: "none", press: null })
        expect(drawn.menu.find((item) => item.action === "delegate")).toEqual({ label: "Delegate to a worker", action: "delegate", reason: "A worker is already starting for this block." })
      }
    })

    test("a block in progress keeps Park while its worker starts, disabled with Later, saying why: Later holds only work that is not running", () => {
      const inProgress = drawnWith([accepted], utc("2026-09-21T16:30:00Z"))
      const why = "It has a worker: Later holds only work that is not running."
      expect(inProgress).toMatchObject({ headline: "Starting… · stop at useful", press: { action: "park", reason: why } })
      expect(inProgress.menu.find((item) => item.action === "later")).toEqual({ label: "Later", action: "later", reason: why })
    })

    test("a refusal stands on the block's second line, amber, and Start is there again to ask anew", () => {
      const refused = { state: "refused" as const, requestId: "start-b-loop-a", refusal: "The repository is not managed here: nowhere.", block: "b-loop", at: NOW }
      expect(drawnWith([accepted, refused])).toMatchObject({ headline: "Not started · Workers refused: The repository is not managed here: nowhere. · stop at useful", headlineTone: "warn", press: { action: "start", label: "Start", icon: "bolt" } })
    })

    test("the latest start is the one that stands; another block's says nothing of this one", () => {
      expect(drawnWith([{ ...accepted, block: "b-day" }])).toMatchObject({ headline: "Not started · stop at useful", press: { action: "start" } })
    })
  })

  describe("a block on the back burner (A8)", () => {
    const accepted = { state: "accepted" as const, requestId: "start-b-loop-a", slot: "slot-7", block: "b-loop", at: utc("2026-09-21T12:30:00Z") }
    const burned = (leftFocusAt: number): State => ({ ...state, starts: [accepted], focus: [{ block: "b-loop", focusState: "back-burner", leftFocusAt }] })
    const drawnAt = (at: number, leftFocusAt = utc("2026-09-21T12:44:00Z"), items = NO_ITEMS) => dayDrawOf(burned(leftFocusAt), clock, HOURS, at, items, REPOS)

    test("it leaves Brian's lane — never positioned on the clock — and stands in the workers' lane as a row with no span", () => {
      const drawn = drawnAt(NOW)
      expect(drawn.blocks.map((block) => block.id)).toEqual(["b-day"])
      expect(drawn.workers).toHaveLength(1)
      expect(drawn.workers[0]).toMatchObject({ id: "b-loop", title: "Close the loop", span: null, spanLabel: "", standing: "back-burner", needsYou: false, edges: [], createdAt: accepted.at, children: [] })
    })

    test("it wears its live dot, the lowercase word and how long ago it left focus", () => {
      expect(drawnAt(NOW).workers[0]).toMatchObject({ state: "working", word: "back-burner", age: "28m" })
      expect(drawnAt(utc("2026-09-24T13:12:00Z"), utc("2026-09-21T12:44:00Z")).workers[0]!.age).toBe("3d")
    })

    test("its lead press is Bring back, a bare glyph; its ⋯ holds Open the session and Open the ticket, and never Back-burner", () => {
      const ticket = { id: "t-10", key: "ONE-10", title: "Close the loop", isDone: false }
      const items: Items = { source: "Tracker · ONE", publishedAt: NOW, items: [{ kind: "ticket", ...ticket, url: "https://tracker.example/ONE-10", repository: "tend" }] }
      const named: State = { ...burned(utc("2026-09-21T12:44:00Z")), blocks: [state.blocks[0]!, { ...state.blocks[1]!, name: { kind: "ticket", ...ticket } }] }
      const [row] = dayDrawOf(named, clock, HOURS, NOW, items, REPOS).workers
      expect(row!.press).toEqual({ action: "bringBack", label: "Bring back", icon: "arrow_ur" })
      expect(row!.menu).toEqual([
        { label: "Open the session", action: "openSession", reason: "The worker has no session yet." },
        { label: "Open the ticket", action: "openTicket", href: "https://tracker.example/ONE-10" },
      ])
      expect(row!.chips).toEqual(["ONE-10"])
    })

    test("once the worker's session is known, Open the session opens it beside Day; a retired worker's says why it cannot", () => {
      const started = { state: "started" as const, requestId: "start-b-loop-a", slot: "slot-7", sessionId: "session-7", via: "delegate" as const, block: "b-loop", at: accepted.at }
      const live: State = { ...burned(utc("2026-09-21T12:44:00Z")), starts: [started] }
      expect(dayDrawOf(live, clock, HOURS, NOW, NO_ITEMS, REPOS).workers[0]!.menu[0]).toEqual({ label: "Open the session", action: "openSession", opens: { kind: "worker", id: "session-7" } })
      const retired: State = { ...live, starts: [{ ...started, state: "retired", reason: "archived" }] }
      expect(dayDrawOf(retired, clock, HOURS, NOW, NO_ITEMS, REPOS).workers[0]!.menu[0]).toEqual({ label: "Open the session", action: "openSession", reason: "The worker retired; its session is no longer on the board." })
    })

    test("past the last free hour Bring back waits with a reason instead of moving work into the past", () => {
      const row = drawnAt(utc("2026-09-21T20:00:00Z")).workers[0]!
      expect(row.press).toEqual({ action: "bringBack", label: "Bring back", icon: "arrow_ur", reason: "No empty time remains today; the block stays beside the plan." })
    })

    test("the lane header counts it apart", () => {
      expect(crumbOf(drawnAt(NOW)).lanes.workers).toEqual(["1", "1 back-burner"])
    })

    test("a back-burner block from another day still stands in the workers' lane: it cannot quietly become forever", () => {
      const yesterday: State = { ...state, starts: [{ ...accepted, block: "b-yesterday" }], focus: [{ block: "b-yesterday", focusState: "back-burner", leftFocusAt: utc("2026-09-20T13:30:00Z") }] }
      expect(dayDrawOf(yesterday, clock, HOURS, NOW, NO_ITEMS, REPOS).workers.map((row) => [row.id, row.age])).toEqual([["b-yesterday", "23h"]])
    })

    test("brought back, it stands in Brian's lane again where it was, and the workers' lane is empty", () => {
      const drawn = dayDrawOf({ ...burned(NOW), focus: [] }, clock, HOURS, NOW, NO_ITEMS, REPOS)
      expect(drawn.blocks.map((block) => block.id)).toEqual(["b-day", "b-loop"])
      expect(drawn.workers).toEqual([])
    })
  })

  describe("with the items another station published", () => {
    const published = (minutesAgo: number): Items => ({
      source: "Tracker · ONE",
      publishedAt: NOW - minutesAgo * 60_000,
      items: [
        { kind: "project", id: "p-day", key: "", title: "Bring the Day station to life", isDone: false, url: "", repository: "", tickets: [{ id: "t-1", key: "ONE-1", title: "Agree on the smallest useful scope", isDone: true }, { id: "t-2", key: "ONE-2", title: "Prototype the focus-group view", isDone: true }] },
        { kind: "ticket", id: "t-10", key: "ONE-10", title: "Wire the day cut", isDone: false, url: "https://tracker.example/ONE-10", repository: "" },
      ],
    })

    test("the crumb names the source by the label it published; past half an hour the label says how old it is", () => {
      expect(dayDrawOf(EMPTY_STATE, clock, HOURS, NOW, published(2), REPOS).sources).toEqual(["Tracker · ONE"])
      expect(dayDrawOf(EMPTY_STATE, clock, HOURS, NOW, published(42), REPOS).sources).toEqual(["Tracker · ONE 42m old"])
      expect(dayDrawOf(EMPTY_STATE, clock, HOURS, NOW, published(3 * 60 + 5), REPOS).sources).toEqual(["Tracker · ONE 3h old"])
    })

    test("every published item stands ready for the name field: its kind and id, the key and title it matches on, and what leads it in the list — its key, or Project · the source", () => {
      expect(dayDrawOf(EMPTY_STATE, clock, HOURS, NOW, published(2), REPOS).names).toEqual([
        { kind: "project", id: "p-day", key: "", title: "Bring the Day station to life", lead: "Project · Tracker · ONE" },
        { kind: "ticket", id: "t-10", key: "ONE-10", title: "Wire the day cut", lead: "ONE-10" },
      ])
    })

    test("a block named by an item wears the item as it now stands; a stale projection is still the latest word", () => {
      const [project] = dayDrawOf(state, clock, HOURS, NOW, published(42), REPOS).blocks
      expect(project).toMatchObject({ state: "settled", headline: "Done · 2 of 2 tickets done", children: [{ id: "ONE-1" }, { id: "ONE-2" }] })
    })
  })
})

describe("Later, under the timeline", () => {
  const project: LaterRow = {
    id: "l-day", at: utc("2026-09-20T20:00:00Z"), isParked: false, isFiling: false, reason: "",
    name: { kind: "project", id: "p-day", name: "Bring the Day station to life", source: "Tracker · ONE", tickets: [{ id: "t-1", key: "ONE-1", title: "Agree on the smallest useful scope", isDone: true }, { id: "t-2", key: "ONE-2", title: "Prototype the focus-group view", isDone: false }, { id: "t-3", key: "ONE-3", title: "Walk through one complete day", isDone: false }] },
  }
  const ticket: LaterRow = { id: "l-10", at: utc("2026-09-20T20:00:00Z"), isParked: false, isFiling: false, reason: "", name: { kind: "ticket", id: "t-10", key: "ONE-10", title: "Wire the day cut", isDone: false } }
  const idea: LaterRow = { id: "l-idea", at: utc("2026-09-21T13:18:00Z"), isParked: true, isFiling: false, reason: "", name: { kind: "text", line: "A richer station layout", isResolving: false } }
  const items: Items = {
    source: "Tracker · ONE",
    publishedAt: NOW,
    items: [{ kind: "ticket", id: "t-10", key: "ONE-10", title: "Wire the day cut, end to end", isDone: false, url: "https://tracker.example/ONE-10", repository: "" }],
  }
  const later = (rows: LaterRow[], at = NOW + 10 * 60_000) => dayDrawOf({ ...EMPTY_STATE, later: rows }, clock, HOURS, at, items, REPOS).later

  test("every row in the order it came, whatever day: a project counts its tickets done, a ticket wears its key and its latest title, a parked idea the time it was parked", () => {
    expect(later([project, ticket, idea]).map((row) => [row.id, row.title, row.chips, row.word])).toEqual([
      ["l-day", "Bring the Day station to life", ["Project · Tracker · ONE"], "1 of 3"],
      ["l-10", "Wire the day cut, end to end", ["ONE-10"], ""],
      ["l-idea", "A richer station layout", [], "parked 10:18"],
    ])
  })

  test("a row parked another day says the day it was parked", () => {
    expect(later([idea], NOW + 86_400_000)[0]!.word).toBe("parked Mon 21 Sep")
  })

  const NO_WORKER_HERE = { label: "Plan with a worker", action: "planWithWorker", reason: "Start needs a repository." }

  test("each row leads with Plan, a bare glyph; its ⋯ holds Park, Plan with a worker, then what reads it, then Drop — Open the ticket only where the source gave a link", () => {
    const [drawnProject, drawnTicket] = later([project, ticket])
    expect(drawnTicket).toMatchObject({ press: { action: "plan", label: "Plan", icon: "clock" }, menu: [{ label: "Park", action: "park" }, NO_WORKER_HERE, { label: "Open the ticket", action: "openTicket", href: "https://tracker.example/ONE-10" }, { label: "Drop", action: "drop", danger: true }] })
    expect(drawnProject!.menu).toEqual([{ label: "Park", action: "park" }, NO_WORKER_HERE, { label: "Drop", action: "drop", danger: true }])
  })

  test("Plan with a worker is live where the row's item places its worker, and waits on a repository where it does not", () => {
    const placed: Items = { ...items, items: items.items.map((item) => ({ ...item, repository: "tend" })) }
    const [drawnTicket] = dayDrawOf({ ...EMPTY_STATE, later: [ticket] }, clock, HOURS, NOW, placed, REPOS).later
    expect(drawnTicket!.menu[1]).toEqual({ label: "Plan with a worker", action: "planWithWorker" })
    expect(later([idea])[0]!.menu[1]).toEqual(NO_WORKER_HERE)
  })

  test("Plan with a worker uses a repository attached before the block moved to Later", () => {
    expect(later([{ ...idea, repository: "tend" }])[0]!.menu[1]).toEqual({ label: "Plan with a worker", action: "planWithWorker" })
  })

  test("a planned AFK event in Later can return to the clock without worker or ticket actions", () => {
    const [coffee] = later([{ ...idea, purpose: "afk", name: { kind: "text", line: "Coffee break", isResolving: false } }])
    expect(coffee!.menu.map((item) => item.label)).toEqual(["Park", "Drop"])
  })

  test("an idea's ⋯ offers to file it as a ticket; while the publisher has not answered the row says filing, and a refusal stands on the row", () => {
    const [drawnIdea] = later([idea])
    expect(drawnIdea!.menu).toEqual([{ label: "Park", action: "park" }, NO_WORKER_HERE, { label: "File as a ticket", action: "file" }, { label: "Spec with Backlog", action: "specWithBacklog" }, { label: "Drop", action: "drop", danger: true }])
    const [filing] = later([{ ...idea, isFiling: true }])
    expect(filing).toMatchObject({ word: "parked 10:18 · filing" })
    expect(filing!.menu.map((item) => item.label)).toEqual(["Park", "Plan with a worker", "Drop"])
    expect(later([{ ...idea, reason: "The source is down." }])[0]).toMatchObject({ headline: "The source is down.", headlineTone: "warn" })
  })

  test("an idea specced with Backlog says speccing while Backlog files it, opens its conversation once it did, and wears Backlog's refusal", () => {
    const spec = { id: `spec-${idea.id}`, title: "x", later: idea.id, key: "", sessionId: "", reason: "", at: NOW }
    const drawn = (over: Partial<typeof spec> & { state: "asked" | "speccing" | "refused" }) => dayDrawOf({ ...EMPTY_STATE, later: [idea], specs: [{ ...spec, ...over }] }, clock, HOURS, NOW, NO_ITEMS, REPOS).later[0]!
    const asked = drawn({ state: "asked" })
    expect(asked.word).toBe("parked 10:18 · speccing")
    expect(asked.menu.find((item) => item.action === "specWithBacklog")).toMatchObject({ reason: "Backlog is filing it and opening the conversation." })
    expect(drawn({ state: "speccing", key: "ONE-9", sessionId: "s-spec" }).menu).toContainEqual({ label: "Open the spec conversation", action: "openSession", opens: { kind: "worker", id: "s-spec" } })
    expect(drawn({ state: "refused", reason: "The tracker is down." })).toMatchObject({ headline: "Backlog did not spec it: The tracker is down.", headlineTone: "warn" })
  })

  test("a row named by a ticket wears Backlog's spec state — Speccing, then Specced — and opens the spec where Backlog writes it (ruling 6)", () => {
    const row = { ...idea, name: { kind: "ticket" as const, id: "t-10", key: "ONE-10", title: "Wire the day cut", isDone: false } }
    const published = (over: Record<string, unknown>) => ({ ...items, items: [{ ...items.items[0]!, ...over }] }) as Items
    const drawn = (over: Record<string, unknown>) => dayDrawOf({ ...EMPTY_STATE, later: [row] }, clock, HOURS, NOW, published(over), REPOS).later[0]!
    const speccing = drawn({ spec: "speccing", specSessionId: "s-spec" })
    expect(speccing).toMatchObject({ headline: "Speccing", headlineTone: "none" })
    expect(speccing.menu).toContainEqual({ label: "Open the spec conversation", action: "openSession", opens: { kind: "worker", id: "s-spec" } })
    const specced = drawn({ spec: "specced", specSessionId: "s-spec" })
    expect(specced.headline).toBe("Specced")
    expect(specced.menu).toContainEqual({ label: "Open the spec", action: "openSession", opens: { kind: "worker", id: "s-spec" } })
    expect(drawn({ spec: "none" }).headline).toBe("")
    expect(drawn({}).menu.map((item) => item.label)).not.toContain("Open the spec")
  })

  test("a row whose item the publisher now says is done rests settled; any other rests", () => {
    expect(later([ticket])[0]!.state).toBe("resting")
    expect(dayDrawOf({ ...EMPTY_STATE, later: [ticket] }, clock, HOURS, NOW, { ...items, items: [{ ...items.items[0]!, isDone: true }] }, REPOS).later[0]!.state).toBe("settled")
  })
})

describe("the corner after an act", () => {
  const LOOP = state.blocks[1]!
  const last = (over: Partial<State["undo"]["last"]>): State => ({ ...state, undo: { ...EMPTY_STATE.undo, last: { kind: "act", isRefused: false, what: "moved Close the loop to 13:00", reason: "", ids: [LOOP.id], at: NOW, ...over } } })

  test("names the act just done with undo; a step with the press that walks back from it", () => {
    expect(dayDrawOf(last({}), clock, HOURS, NOW, NO_ITEMS, REPOS).corner).toEqual({ key: `act:${NOW}`, words: "moved Close the loop to 13:00", reason: "", press: { action: "undo", label: "Undo", icon: "chevron_l" } })
    expect(dayDrawOf(last({ kind: "undo" }), clock, HOURS, NOW, NO_ITEMS, REPOS).corner).toMatchObject({ words: "undone · moved Close the loop to 13:00", press: { action: "redo", label: "Redo", icon: "chevron_r" } })
    expect(dayDrawOf(last({ kind: "redo" }), clock, HOURS, NOW, NO_ITEMS, REPOS).corner).toMatchObject({ words: "redone · moved Close the loop to 13:00", press: { action: "undo", label: "Undo" } })
  })

  test("stands for half a minute after the act, then the draw carries none", () => {
    expect(dayDrawOf(last({}), clock, HOURS, NOW + 29_000, NO_ITEMS, REPOS).corner.key).toBe(`act:${NOW}`)
    expect(dayDrawOf(last({}), clock, HOURS, NOW + 30_000, NO_ITEMS, REPOS).corner.key).toBe("")
    expect(dayDrawOf(EMPTY_STATE, clock, HOURS, NOW, NO_ITEMS, REPOS).corner.key).toBe("")
  })

  test("a refused step offers the same press again, and its reason stands on the rows it touched until the next act", () => {
    const refused = last({ kind: "undo", isRefused: true, reason: "Google refused the write." })
    const drawn = dayDrawOf(refused, clock, HOURS, NOW, NO_ITEMS, REPOS)
    expect(drawn.corner).toMatchObject({ key: `undo:${NOW}`, words: "moved Close the loop to 13:00 · not undone", reason: "Google refused the write.", press: { action: "undo", label: "Undo" } })
    expect(drawn.blocks.map((block) => [block.id, block.headline, block.headlineTone])).toEqual([["b-day", "In progress · 1 of 3 tickets done", "none"], ["b-loop", "Not started · stop at useful · Google refused the write.", "warn"]])
    expect(dayDrawOf(refused, clock, HOURS, NOW + 3_600_000, NO_ITEMS, REPOS).blocks[1]!.headline).toContain("Google refused the write.")
    expect(dayDrawOf(last({ kind: "redo", isRefused: true, reason: "No." }), clock, HOURS, NOW, NO_ITEMS, REPOS).corner).toMatchObject({ words: "moved Close the loop to 13:00 · not redone", press: { action: "redo" } })
  })
})

describe("the rules every press and every ⋯ keep", () => {
  const items: Items = { source: "Tracker · ONE", publishedAt: NOW, items: [{ kind: "ticket", id: "t-10", key: "ONE-10", title: "Wire the day cut", isDone: false, url: "https://tracker.example/ONE-10", repository: "" }] }
  const ticket = { id: "t-10", key: "ONE-10", title: "Wire the day cut", isDone: false }
  const rows = [
    ...dayDrawOf({ ...state, blocks: [...state.blocks, { id: "b-10", name: { kind: "ticket" as const, ...ticket }, start: utc("2026-09-21T18:00:00Z"), end: utc("2026-09-21T19:00:00Z"), reason: "", repository: "" }] }, clock, HOURS, NOW, items, REPOS).blocks,
    ...dayDrawOf(state, clock, HOURS, utc("2026-09-21T19:00:00Z"), NO_ITEMS, REPOS).blocks,
    ...dayDrawOf({ ...EMPTY_STATE, later: [
      { id: "l-10", at: NOW, isParked: false, isFiling: false, reason: "", name: { kind: "ticket" as const, ...ticket } },
      { id: "l-idea", at: NOW, isParked: true, isFiling: false, reason: "", name: { kind: "text" as const, line: "An idea", isResolving: false } },
      { id: "l-filing", at: NOW, isParked: true, isFiling: true, reason: "", name: { kind: "text" as const, line: "Another", isResolving: false } },
    ] }, clock, HOURS, NOW, items, REPOS).later,
  ]

  test("no ⋯ holds one item alone, none holds Remove, and what leads a row never stands in its ⋯ too", () => {
    expect(rows.length).toBeGreaterThan(5)
    for (const row of rows) {
      expect(row.menu.length).not.toBe(1)
      expect(row.menu.map((item) => item.label)).not.toContain("Remove")
      if (row.press !== null) expect(row.menu.map((item) => item.label)).not.toContain(row.press.label)
    }
  })

  test("the destructive item stands last and wears its word; nothing disabled is nameless", () => {
    for (const row of rows) {
      const dangerous = row.menu.filter((item) => item.danger === true)
      expect(dangerous.map((item) => item.label)).toEqual(["Drop"])
      expect(row.menu.at(-1)!.danger).toBe(true)
      for (const item of row.menu.filter((item) => item.reason !== undefined)) expect(item.reason!.length).toBeGreaterThan(10)
    }
  })
})

describe("the Wrap up band (A9)", () => {
  const FIVE = utc("2026-09-21T20:00:00Z")
  const accepted = { state: "accepted" as const, requestId: "start-b-loop-a", slot: "slot-7", block: "b-loop", at: utc("2026-09-18T12:30:00Z") }
  const burned: State = { ...state, starts: [accepted], focus: [{ block: "b-loop", focusState: "back-burner", leftFocusAt: utc("2026-09-18T12:44:00Z") }], closure: [{ block: "b-loop", leftFocusAt: utc("2026-09-18T12:44:00Z"), listedAt: utc("2026-09-19T13:00:00Z") }] }
  const bandOf = (drawn: State, at = NOW, evening = { time: "16:00", isReportWired: false }) => dayDrawOf(drawn, clock, HOURS, at, NO_ITEMS, REPOS, evening).wrapUp

  test("it stands across the rail at the Wrap up time, an hour tall, the time in Day's zone", () => {
    expect(bandOf(state)).toMatchObject({ span: { start: utc("2026-09-21T19:00:00Z"), end: utc("2026-09-21T20:00:00Z") }, isOnRail: true, timeLabel: "16:00", state: "resting" })
  })

  test("by default it is the end of the working hours: its hour does not fit on the rail, so the band stands under it and covers no block", () => {
    expect(dayDrawOf(state, clock, HOURS, NOW, NO_ITEMS, REPOS).wrapUp).toMatchObject({ span: { start: FIVE, end: utc("2026-09-21T21:00:00Z") }, isOnRail: false, timeLabel: "17:00" })
    expect(bandOf(state, NOW, { time: "16:30", isReportWired: false }).isOnRail).toBe(false)
    expect(bandOf(state, NOW, { time: "08:00", isReportWired: false })).toMatchObject({ isOnRail: false, timeLabel: "08:00" })
  })

  test("its headline names the closure list — how many to close, each back-burner block with its age — then what the press writes", () => {
    expect(bandOf(burned).headline).toBe("1 to close · 1 on the back burner, 3 days · writes the log")
    expect(bandOf(state).headline).toBe("writes the log")
  })

  test("its closure count includes old Later rows and names the two sources separately", () => {
    const oldLater = { id: "l-old", name: { kind: "text" as const, line: "Old idea", isResolving: false }, at: utc("2026-09-18T12:00:00Z"), isParked: false, isFiling: false, reason: "" }
    const yesterday = { ...oldLater, id: "l-yesterday", at: utc("2026-09-20T12:00:00Z") }
    expect(bandOf({ ...burned, later: [oldLater, yesterday] }).headline).toBe("2 to close · 1 on the back burner, 3 days · 1 old in Later · writes the log")
  })

  test("tonight's report is named only once a report is wired to run (B9)", () => {
    expect(bandOf(burned, NOW, { time: "16:00", isReportWired: true }).headline).toBe("1 to close · 1 on the back burner, 3 days · writes the log · writes tonight's report")
  })

  test("its lead press is Wrap up, a worded pill with the sunset; its ⋯ holds Skip tonight, Change the time and the report B9 owns", () => {
    const band = bandOf(state)
    expect(band.press).toEqual({ action: "wrapUp", label: "Wrap up", icon: "sunset" })
    expect(band.menu).toEqual([
      { label: "Skip tonight", action: "skipTonight" },
      { label: "Change the time", action: "settings" },
      { label: "Open last night's report", action: "openReport", reason: "Open reports from Log; a direct last-night shortcut is not built yet." },
    ])
  })

  test("skipped tonight, it says so first and Skip tonight waits; the press still wraps up", () => {
    const skipped = skipTonight(state, clock, NOW)
    const band = bandOf(skipped)
    expect(band.headline).toBe("Skipped tonight · writes the log")
    expect(band.press).toEqual({ action: "wrapUp", label: "Wrap up", icon: "sunset" })
    expect(band.menu[0]).toEqual({ label: "Skip tonight", action: "skipTonight", reason: "Tonight's Wrap up is already skipped." })
  })

  test("once the day is wrapped up it says what it did and when; the timer is done but manual Wrap up remains available", () => {
    const wrapped = wrapUp({ ...state, blocks: state.blocks.slice(0, 2) }, clock, NO_ITEMS, FIVE).state
    const band = bandOf(wrapped, FIVE + 60_000)
    expect(band).toMatchObject({ state: "settled", headline: "Wrapped up 17:00 · 2 to Later · 0 to the log" })
    expect(band.press).toEqual({ action: "wrapUp", label: "Wrap up", icon: "sunset" })
    expect(band.menu[0]).toEqual({ label: "Skip tonight", action: "skipTonight", reason: "The day is already wrapped up: it ran at 17:00." })
  })

  test("yesterday's Wrap up says nothing of today's", () => {
    const wrapped = wrapUp({ ...state, blocks: state.blocks.slice(0, 2) }, clock, NO_ITEMS, FIVE).state
    expect(bandOf(wrapped, utc("2026-09-22T13:12:00Z"))).toMatchObject({ state: "resting", headline: "writes the log", press: { action: "wrapUp", label: "Wrap up", icon: "sunset" } })
  })

  test("a Wrap up time the clocks skip stands where the timer fires: shifted forward", () => {
    const madrid = planningClockOf({ zone: "Europe/Madrid" })
    const band = dayDrawOf(EMPTY_STATE, madrid, { from: "01:00", to: "09:00" }, utc("2026-03-29T00:30:00Z"), NO_ITEMS, REPOS, { time: "02:30", isReportWired: false }).wrapUp
    expect(band).toMatchObject({ timeLabel: "03:30", isOnRail: true })
    expect(band.span.start).toBe(utc("2026-03-29T01:30:00Z"))
  })
})

describe("Log, the record (A10)", () => {
  const north = { scope: { kind: "project" as const, id: "p-tend", name: "Tend" }, line: "One working station flow, end to end.", agreedAt: utc("2026-09-21T12:05:00Z"), revision: 1, history: [{ line: "One working station flow, end to end.", at: utc("2026-09-21T12:05:00Z") }] }
  const idea = { id: "l-idea", at: NOW, isParked: true, isFiling: false, reason: "", name: { kind: "text" as const, line: "A richer station layout", isResolving: false } }
  const logged: State = {
    ...state,
    norths: [north],
    later: [idea],
    focus: [],
    log: [
      lineOf(utc("2026-09-20T15:00:00Z"), "block cut · Yesterday's block · 10:00 – 11:00", refersTo("b-yesterday")),
      lineOf(utc("2026-09-21T13:00:00Z"), "block cut · Close the loop · 13:00 – 15:00", refersTo("b-loop")),
      lineOf(utc("2026-09-21T12:05:00Z"), "north agreed · Tend · One working station flow, end to end.", refersToNorth(north.scope)),
      lineOf(utc("2026-09-21T13:05:00Z"), "parked · A richer station layout", refersTo("l-idea")),
      lineOf(utc("2026-09-21T13:06:00Z"), "block dropped · Gone for good", refersTo("b-gone")),
      lineOf(utc("2026-09-21T13:07:00Z"), "Wrap up skipped tonight"),
    ],
  }
  const logOf = (logDay = "", at = NOW) => dayDrawOf(logged, clock, HOURS, at, NO_ITEMS, REPOS, undefined, logDay).log

  test("the plate counts today's lines; the list reads `time · what` in Day's zone, oldest first", () => {
    const log = logOf()
    expect(log.count).toBe(5)
    expect(log.lines.map((line) => [line.timeLabel, line.what])).toEqual([
      ["09:05", "north agreed · Tend · One working station flow, end to end."],
      ["10:00", "block cut · Close the loop · 13:00 – 15:00"],
      ["10:05", "parked · A richer station layout"],
      ["10:06", "block dropped · Gone for good"],
      ["10:07", "Wrap up skipped tonight"],
    ])
  })

  test("the filters stand across the top: all counts the day, the four a double settles stand at none until the doubles fill them", () => {
    expect(logOf().filters).toEqual([
      { value: "all", label: "all 5", empty: "Nothing is logged on Mon 21 Sep." },
      { value: "answered", label: "answered 0", empty: "Nothing answered on Mon 21 Sep." },
      { value: "held", label: "held 0", empty: "Nothing held on Mon 21 Sep." },
      { value: "declined", label: "declined 0", empty: "Nothing declined on Mon 21 Sep." },
      { value: "nothing needed", label: "nothing needed 0", empty: "Nothing settled as nothing needed on Mon 21 Sep." },
    ])
    expect(logOf().lines.every((line) => line.settlement === "")).toBe(true)
  })

  test("a line has no lead press; its ⋯ opens what it refers to where it stands on the page, and waits with the reason where it does not", () => {
    const opens = logOf().lines.map((line) => line.menu)
    expect(opens).toEqual([
      [{ label: "Open what it refers to", action: "openRefers", opens: { kind: "north", id: "project:p-tend" } }],
      [{ label: "Open what it refers to", action: "openRefers", opens: { kind: "block", id: "b-loop" } }],
      [{ label: "Open what it refers to", action: "openRefers", opens: { kind: "later", id: "l-idea" } }],
      [{ label: "Open what it refers to", action: "openRefers", reason: "It is no longer in the day or in Later." }],
      [{ label: "Open what it refers to", action: "openRefers", reason: "This line names nothing to open." }],
    ])
  })

  test("a block standing on another day is not on today's page to open", () => {
    expect(logOf("2026-09-20").lines[0]!.menu).toEqual([{ label: "Open what it refers to", action: "openRefers", reason: "It stands on Sun 20 Sep: the page draws today." }])
  })

  test("the days behind today are one press away: the day shown, the nearest earlier day holding lines, and back towards today", () => {
    expect(logOf()).toMatchObject({ day: "2026-09-21", dayLabel: "Mon 21 Sep", earlier: { day: "2026-09-20", label: "Earlier day · Sun 20 Sep" }, later: { day: "", label: "Later day", reason: "This is today." } })
    const sunday = logOf("2026-09-20")
    expect(sunday).toMatchObject({ day: "2026-09-20", dayLabel: "Sun 20 Sep", count: 5, earlier: { day: "", label: "Earlier day", reason: "Nothing is logged before Sun 20 Sep." }, later: { day: "2026-09-21", label: "Later day · Mon 21 Sep" } })
    expect(sunday.lines.map((line) => line.what)).toEqual(["block cut · Yesterday's block · 10:00 – 11:00"])
  })
})

describe("the AFK rail and its band (A13)", () => {
  const on = turnAfkOn(state, clock, utc("2026-09-21T15:00:00Z"), testIds)
  const coffee = { id: "b-coffee", purpose: "afk" as const, name: { kind: "text" as const, line: "Coffee break", isResolving: false }, start: utc("2026-09-21T17:00:00Z"), end: utc("2026-09-21T17:20:00Z"), reason: "", repository: "" }

  test("the rail reads off until it is flipped, and on while a window is open", () => {
    expect(dayDrawOf(state, clock, HOURS, NOW, NO_ITEMS, REPOS).afk).toBe("off")
    expect(dayDrawOf(on, clock, HOURS, utc("2026-09-21T15:30:00Z"), NO_ITEMS, REPOS).afk).toBe("on")
    expect(dayDrawOf(back(on, utc("2026-09-21T16:34:00Z")), clock, HOURS, utc("2026-09-21T16:40:00Z"), NO_ITEMS, REPOS).afk).toBe("off")
  })

  test("while on, the band reads when it started and explains that no handover has landed yet", () => {
    expect(dayDrawOf(on, clock, HOURS, utc("2026-09-21T15:30:00Z"), NO_ITEMS, REPOS).doubled).toEqual({
      title: "AFK on",
      fromLabel: "12:00",
      span: { start: utc("2026-09-21T15:00:00Z"), end: utc("2026-09-21T15:30:00Z") },
      headline: "AFK on since 12:00 · Back ends it",
      press: { action: "back", label: "Back", icon: "home" },
      menu: [
        { label: "Show every handover", action: "showHandovers", reason: "No double handover has landed yet." },
        { label: "Show the record", action: "showRecord", reason: "No double call has been recorded yet." },
      ],
    })
  })

  test("off, there is no band", () => {
    expect(dayDrawOf(state, clock, HOURS, NOW, NO_ITEMS, REPOS).doubled).toEqual(NOT_DOUBLED)
  })

  test("the live AFK span grows to now instead of borrowing a planned end", () => {
    const early = dayDrawOf(on, clock, HOURS, utc("2026-09-21T15:10:00Z"), NO_ITEMS, REPOS).doubled.span
    const late = dayDrawOf(on, clock, HOURS, utc("2026-09-21T16:40:00Z"), NO_ITEMS, REPOS).doubled.span
    expect(early).toEqual({ start: utc("2026-09-21T15:00:00Z"), end: utc("2026-09-21T15:10:00Z") })
    expect(late).toEqual({ start: early!.start, end: utc("2026-09-21T16:40:00Z") })
  })

  test("a named ad hoc AFK period shows its name and still grows to now", () => {
    const named = turnAfkOn(state, clock, utc("2026-09-21T15:00:00Z"), testIds, "Huddle with Jake")
    const drawn = dayDrawOf(named, clock, HOURS, utc("2026-09-21T15:45:00Z"), NO_ITEMS, REPOS).doubled
    expect(drawn.title).toBe("Huddle with Jake")
    expect(drawn.span).toEqual({ start: utc("2026-09-21T15:00:00Z"), end: utc("2026-09-21T15:45:00Z") })
  })

  test("a planned AFK block keeps its fixed hours while its linked live span can overrun", () => {
    const planned = { ...state, blocks: [coffee] }
    const before = dayDrawOf(planned, clock, HOURS, utc("2026-09-21T16:30:00Z"), NO_ITEMS, REPOS)
    expect(before.blocks[0]).toMatchObject({ title: "Coffee break", span: { start: coffee.start, end: coffee.end }, press: { action: "afk", label: "Start AFK" }, chips: ["AFK"] })
    expect(before.blocks[0]!.menu.map((item) => item.label)).not.toContain("Delegate to a worker")
    const live = turnAfkOn(planned, clock, coffee.start, testIds, "Coffee break", coffee.id)
    const after = dayDrawOf(live, clock, HOURS, utc("2026-09-21T17:35:00Z"), NO_ITEMS, REPOS)
    expect(after.blocks[0]!.span).toEqual({ start: coffee.start, end: coffee.end })
    expect(after.blocks[0]!.headline).toContain("planned end passed")
    expect(after.doubled.span).toEqual({ start: coffee.start, end: utc("2026-09-21T17:35:00Z") })
    expect(after.blocks[0]!.press).toEqual({ action: "back", label: "Back", icon: "home" })
  })
})
