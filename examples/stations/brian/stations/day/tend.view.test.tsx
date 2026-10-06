
import "../../testing/test-dom"
import { setScreenWidth } from "../../../../../packages/renderer/test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, renderOnIO, waitFor, within } from "../../../../../packages/renderer/test-support/render"

import { TendViewProvider, type CommandCenterMode, type RegionStage, type TendViewRuntime } from "tend/kit"

import DayView, { present } from "./tend.view"
import { reviewItemCount } from "./day-home"
import type { ReportDraft } from "./report"
import { EMPTY_CATCH_UP, NO_CORNER, NOT_DOUBLED, presentDay, type DayDrawLike, type DrawnBlock, type DrawnLater, type DrawnLog, type DrawnNeed, type DrawnWorker } from "./presentation"
import { NO_CALENDAR_SCREEN } from "./calendar/screen"
import type { DrawnReach } from "./assistant-reach"

afterEach(cleanup)

const utc = (iso: string): number => Date.parse(iso)

const NOW = utc("2026-09-21T13:12:00Z")
const RAIL = { start: utc("2026-09-21T12:00:00Z"), end: utc("2026-09-21T20:00:00Z"), hours: 8 }
const HOURS = ["09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00"]

const block = (id: string, title: string, from: string, to: string, label: string, over: Partial<DrawnBlock> = {}): DrawnBlock => ({
  id, title, span: { start: utc(from), end: utc(to) }, spanLabel: label, state: "resting", word: "", headline: "", headlineTone: "none", chips: [], age: "", press: null, menu: [], children: [],
  ...over,
})
const worker = (id: string, title: string, over: Partial<DrawnWorker> = {}): DrawnWorker => ({
  id, title, standing: "working", needsYou: false, edges: [], children: [],
  span: null, spanLabel: "", state: "working", word: "", headline: "", headlineTone: "none", chips: [], age: "", press: null, menu: [],
  ...over,
})
const laterRow = (id: string, title: string, over: Partial<DrawnLater> = {}): DrawnLater => ({
  id, title, span: null, spanLabel: "", state: "resting", word: "", headline: "", headlineTone: "none", chips: [], age: "", press: { action: "plan", label: "Plan", icon: "clock" }, menu: [{ label: "Park", action: "park" }, { label: "Drop", action: "drop", danger: true }],
  ...over,
})
const spanned = (id: string, title: string, from: string, to: string, label: string, over: Partial<DrawnWorker> = {}): DrawnWorker =>
  worker(id, title, { span: { start: utc(from), end: utc(to) }, edges: [utc(from), utc(to)], createdAt: utc(from), spanLabel: label, ...over })

const draw: DayDrawLike = {
  day: { label: "Mon 21 Sep", now: NOW, nowLabel: "10:12", rail: RAIL, firstHourAt: RAIL.start, hours: HOURS },
  zone: "America/Argentina/Buenos_Aires",
  calendar: NO_CALENDAR_SCREEN,
  calendarMode: "read-only",
  retiredCalendarWrites: 0,
  repositories: ["tend", "monorepo"],
  goals: [],
  norths: [
    { scope: { kind: "project", id: "p-tend", name: "Tend" }, line: "One working station flow, end to end.", agreedLabel: "agreed 09:05", revision: 2 },
    { scope: { kind: "repo", id: "ai-sharing", name: "ai-sharing" }, line: "Mirror Day once Brian says.", agreedLabel: "agreed Sun 20 Sep", revision: 1 },
  ],
  proposals: [],
  goalProposals: [],
  sources: ["Tracker · ONE"],
  names: [
    { kind: "project", id: "p-day", key: "", title: "Bring the Day station to life", lead: "Project · Tracker · ONE" },
    { kind: "ticket", id: "t-10", key: "ONE-10", title: "Wire the day cut", lead: "ONE-10" },
    { kind: "ticket", id: "t-11", key: "ONE-11", title: "Decode the board stream", lead: "ONE-11" },
    { kind: "project", id: "p-intake", key: "", title: "Backlog intake", lead: "Project · Tracker · ONE" },
  ],
  afk: "off",
  doubled: NOT_DOUBLED,
  catchUp: EMPTY_CATCH_UP,
  blocks: [
    block("b-day", "Bring the Day station to life", "2026-09-21T12:00:00Z", "2026-09-21T14:30:00Z", "09:00 – 11:30", {
      state: "working", headline: "In progress · 1 of 3 tickets done", chips: ["Project · Tracker · ONE"],
      press: { action: "park", label: "Park", icon: "square" }, menu: [{ label: "Later", action: "later" }, { label: "Drop", action: "drop", danger: true }],
      children: [{ id: "THE-4401", title: "Agree on the smallest useful scope", state: "settled", word: "", age: "" }, { id: "THE-4402", title: "Prototype the focus-group view", state: "working", word: "", age: "" }],
    }),
    block("b-loop", "Close the loop", "2026-09-21T16:00:00Z", "2026-09-21T18:00:00Z", "13:00 – 15:00", { word: "flexible", headline: "Answer what came back · stop at useful" }),
  ],
  workers: [
    spanned("intake", "Backlog intake", "2026-09-21T14:00:00Z", "2026-09-21T16:00:00Z", "11:00 – 13:00", { headline: "Building · 1 worker · nothing asked", chips: ["monorepo"], children: [worker("THE-4398", "Untangle the intake flow", { age: "12m" })] }),
    worker("decoder", "Speed up the board decoder", { standing: "back-burner", word: "back-burner", age: "3d", createdAt: utc("2026-09-18T12:00:00Z") }),
    spanned("read-path", "Day station read path", "2026-09-21T12:00:00Z", "2026-09-21T15:00:00Z", "09:00 – 12:00", {
      headline: "Building · 2 workers · 1 needs you", chips: ["monorepo"],
      children: [worker("THE-4402", "Prototype the focus-group view", { needsYou: true, state: "needs", word: "needs you", age: "3h" }), worker("THE-4405", "Decode the board stream", { age: "41m" })],
    }),
    worker("review-3268", "Review #3268", { standing: "outside", word: "outside", age: "22m", createdAt: utc("2026-09-21T12:50:00Z") }),
  ],
  later: [
    laterRow("l-storage", "Storage cleanup follow-ups", { chips: ["Project · Tracker · ONE"], word: "2 of 6" }),
    laterRow("l-4266", "Retire Planner", { chips: ["ONE-4266"], menu: [{ label: "Park", action: "park" }, { label: "Open the ticket", action: "openTicket", href: "https://tracker.example/ONE-4266" }, { label: "Drop", action: "drop", danger: true }] }),
    laterRow("l-layout", "A richer station layout", { word: "parked 09:48", headline: "The source is down.", headlineTone: "warn", menu: [{ label: "Park", action: "park" }, { label: "File as a ticket", action: "file" }, { label: "Drop", action: "drop", danger: true }] }),
  ],
  wrapUp: {
    span: { start: utc("2026-09-21T19:00:00Z"), end: utc("2026-09-21T20:00:00Z") },
    isOnRail: true,
    timeLabel: "16:00",
    state: "resting",
    headline: "1 to close · 1 on the back burner, 3 days · writes the log",
    press: { action: "wrapUp", label: "Wrap up", icon: "sunset" },
    menu: [
      { label: "Skip tonight", action: "skipTonight" },
      { label: "Change the time", action: "settings" },
      { label: "Open last night's report", action: "openReport", reason: "Reports are not built yet (B9)." },
    ],
  },
  corner: NO_CORNER,
  log: {
    count: 4,
    day: "2026-09-21",
    dayLabel: "Mon 21 Sep",
    filters: [
      { value: "all", label: "all 4", empty: "Nothing is logged on Mon 21 Sep." },
      { value: "answered", label: "answered 0", empty: "Nothing answered on Mon 21 Sep." },
      { value: "held", label: "held 0", empty: "Nothing held on Mon 21 Sep." },
      { value: "declined", label: "declined 0", empty: "Nothing declined on Mon 21 Sep." },
      { value: "nothing needed", label: "nothing needed 0", empty: "Nothing settled as nothing needed on Mon 21 Sep." },
    ],
    lines: [
      { key: "1", timeLabel: "09:05", what: "north agreed · Tend · One working station flow, end to end.", settlement: "", menu: [{ label: "Open what it refers to", action: "openRefers", opens: { kind: "north", id: "project:p-tend" } }] },
      { key: "2", timeLabel: "09:48", what: "parked · Retire Planner", settlement: "", menu: [{ label: "Open what it refers to", action: "openRefers", opens: { kind: "later", id: "l-4266" } }] },
      { key: "3", timeLabel: "10:00", what: "block moved · Close the loop · 13:00 – 15:00", settlement: "", menu: [{ label: "Open what it refers to", action: "openRefers", opens: { kind: "block", id: "b-loop" } }] },
      { key: "4", timeLabel: "10:05", what: "block dropped · Gone for good", settlement: "", menu: [{ label: "Open what it refers to", action: "openRefers", reason: "It is no longer in the day or in Later." }] },
    ],
    earlier: { day: "2026-09-20", label: "Earlier day · Sun 20 Sep" },
    later: { day: "", label: "Later day", reason: "This is today." },
  },
}

const opened: string[] = []
afterEach(() => { opened.length = 0 })

const runtimeOf = (drawn: DayDrawLike | null, slot: HTMLElement): TendViewRuntime => ({
  openExternal: (href) => {
    opened.push(href)
    return true
  },
  station: { id: "day", title: "Day", updatedRevision: 0, draw: drawn, view: null, pendingVersion: null, sessions: [], frame: null } as unknown as TendViewRuntime["station"],
  titleId: "day-title",
  titleActions: slot,
  now: NOW,
})

const stage: RegionStage = { key: null, open: () => {}, close: () => {}, openSession: () => {}, openDesk: () => {}, openCommandCenter: () => () => {} }

const slotOf = () => {
  const slot = document.createElement("span")
  slot.setAttribute("data-title-slot", "")
  document.body.appendChild(slot)
  return slot
}
afterEach(() => { for (const slot of document.querySelectorAll("[data-title-slot]")) slot.remove() })

const mount = (drawn: DayDrawLike | null, refusal = "", staged: RegionStage = stage, logAnswer?: DrawnLog, reportAnswer?: ReportDraft, compact = false) => {
  const dispatched: { action: string; input: object }[] = []
  const slot = slotOf()
  const answer = async (action: string, input: object) => {
    dispatched.push({ action, input })
    if (refusal !== "") throw new Error(refusal)
    if (action === "showLogDay") return { log: logAnswer ?? drawn?.log }
    if (action === "showReport") return { draft: reportAnswer }
    if (action === "listCalendars") return { calendars: [{ id: "work", label: "Team" }, { id: "personal", label: "Personal" }] }
    if (action === "beginCalendarAuthorization") return { url: "https://accounts.google.com/o/oauth2/v2/auth?state=transient" }
    if (action === "completeCalendarAuthorization") return { connected: true }
    if (action === "openAssistant") return { id: "s-day", compose: "Re-cut the rest of today" }
    if (action === "talkToDayAbout") return { id: "s-day", ...input }
    if (action === "editReportDraft" && reportAnswer !== undefined) return { draft: { ...reportAnswer, ...input, revision: reportAnswer.revision + 1 } }
    return {}
  }
  const tree = (on: RegionStage) => (
    <TendViewProvider runtime={runtimeOf(drawn, slot)}>
      <DayView draw={drawn} sessions={[{ id: "s-day", displayName: "Day assistant", alive: true, machine: "local", terminal: "zellij", mail: { revision: 0, count: 0 }, card: { station: null, agent: null } }]} frame={null} dispatch={answer} stage={on} />
    </TendViewProvider>
  )
  const { view, advance } = renderOnIO(tree(staged))
  if (!compact && drawn !== null) fireEvent.click(view.getByRole("button", { name: "Full timeline" }))
  const consumed: number[] = []
  let asked = 0
  const openThroughMenu = (key: string, on: RegionStage = staged) => {
    asked += 1
    view.rerender(tree({ ...on, openRequest: { id: asked, key }, consumeOpenRequest: (id) => { consumed.push(id) } }))
  }
  return { view, dispatched, slot, openThroughMenu, consumed, advance }
}

const q = (view: ReturnType<typeof render>, selector: string): HTMLElement => view.container.querySelector(selector) as HTMLElement
const qa = (view: ReturnType<typeof render>, selector: string): HTMLElement[] => [...view.container.querySelectorAll<HTMLElement>(selector)]
const laneOf = (view: ReturnType<typeof render>, lane: string): HTMLElement => q(view, `[data-lane="${lane}"]`)

const DAY_STATION = { id: "day", title: "Day", icon: "sun" as const }
const WORKERS_STATION = { id: "workers", title: "Workers", icon: "users" as const }
const need = (id: string, over: Partial<DrawnNeed> = {}): DrawnNeed => ({
  id, station: DAY_STATION, title: id, word: "", headline: "", age: "1h", at: NOW, isNew: false, isBlocked: false, target: "", lead: null, menu: [],
  hop: { lead: { label: "Ask Day about this", to: { kind: "day" }, compose: "" }, others: [] }, canDismiss: false, canSnooze: false, severity: "needs", ...over,
})
const withNeeds: DayDrawLike = { ...draw, needsYou: { total: 3, newCount: 1, groups: [
  { station: WORKERS_STATION, newCount: 1, rows: [need("worker:ask", { station: WORKERS_STATION, title: "Prototype the focus-group view", word: "Asks", isNew: true, isBlocked: true,
    hop: { lead: { label: "Talk to the worker", to: { kind: "session", sessionId: "sess-4402" }, compose: "" }, others: [{ label: "Ask Day about this", to: { kind: "day" }, compose: "About it" }] } })] },
  { station: DAY_STATION, newCount: 0, rows: [
    need("proposal:dp-1", { title: "Review the intake", word: "block proposed", target: "dp-1", lead: { action: "takeDayProposal", label: "Take", icon: "check" }, menu: [{ label: "Drop", action: "dropDayProposal", danger: true }], canSnooze: true }),
    need("start:b-loop:1", { title: "Close the loop", word: "Start failed", headline: "no repository", target: "b-loop", lead: { action: "start", label: "Retry", icon: "bolt" }, canDismiss: true, canSnooze: true,
      hop: { lead: { label: "Show the block", to: { kind: "page", target: { kind: "block", id: "b-loop" } }, compose: "" }, others: [{ label: "Talk to the worker", to: { kind: "session", sessionId: "" }, compose: "", reason: "It has no session yet." }, { label: "Ask Day about this", to: { kind: "day" }, compose: "Start of \"Close the loop\" failed: no repository. " }] } }),
  ] },
] } }

test("Catch up lists what was answered, per AFK window: Stands and Change are glyphs, the reading and the agents in ⋯; a question still waiting stands in Needs you, not here", async () => {
  const opened: { id: string; placement: string; compose?: string }[] = []
  const staged = { ...stage, openSession: (id: string, placement: string, options?: { compose: string }) => { opened.push({ id, placement, ...(options === undefined ? {} : { compose: options.compose }) }) } } as RegionStage
  const change = { label: "Change", to: { kind: "session" as const, sessionId: "worker-answered" }, compose: 'On "Keep it?" the answer was "Keep it.". To undo it: Revert reply.. Instead: ' }
  const catchUp = {
    waiting: [{ id: "claim-held", workerId: "worker-held", workerTitle: "Choose API name", timeLabel: "12:02", ageLabel: "3m", question: "Which name?", answer: "", reason: "Two readings remain.", undo: "", reach: "product" as const, state: "held" as const }],
    answered: [{ id: "claim-answered", workerId: "worker-answered", workerTitle: "Check decoder", timeLabel: "12:03", ageLabel: "2m", question: "Keep it?", answer: "Keep it.", reason: "Goal says preserve behavior.", undo: "Revert reply.", reach: "local" as const, state: "answered" as const, window: "afk-1",
      reading: "Recent transcript page: the Worker named both public APIs.", change,
      hop: { lead: change, others: [{ label: "Talk to the double", to: { kind: "session" as const, sessionId: "s-double" }, compose: "You answered" }, { label: "Talk to Day", to: { kind: "day" as const }, compose: "About it" }] } }],
    nothingNeeded: 3,
    windows: [{ id: "afk-1", spanLabel: "12:00–12:30", from: NOW }],
  }
  const { view, dispatched } = mount({ ...draw, catchUp }, "", staged)
  expect(view.queryByText("Waiting for you · 1")).toBeNull()
  expect(view.getByText("Answered for you · 1")).toBeTruthy()
  expect(q(view, '[data-catch-up-window="afk-1"]').textContent).toContain("12:00–12:30")
  fireEvent.click(view.getByRole("button", { name: "Open Check decoder" }))
  expect(opened).toEqual([{ id: "worker-answered", placement: "beside" }])
  const row = q(view, '[data-catch-up-row="claim-answered"]')
  fireEvent.click(within(row).getByRole("button", { name: "More" }))
  fireEvent.click(view.getByRole("menuitem", { name: "Show the reading" }))
  expect(q(view, '[data-double-reading="claim-answered"]').textContent).toContain("the Worker named both public APIs")
  fireEvent.click(within(row).getByRole("button", { name: "Stands" }))
  await waitFor(() => expect(dispatched).toContainEqual({ action: "standDoubleAnswer", input: { claimId: "claim-answered" } }))
  fireEvent.click(within(row).getByRole("button", { name: "Change" }))
  await waitFor(() => expect(dispatched).toContainEqual({ action: "changeDoubleAnswer", input: { claimId: "claim-answered" } }))
  await waitFor(() => expect(opened.at(-1)).toEqual({ id: "worker-answered", placement: "beside", compose: change.compose }))
})

test("Catch up names a journal-verified default as accepted by Workers", () => {
  const catchUp = { waiting: [], answered: [{ id: "claim-default", workerId: "worker-one", workerTitle: "Review", timeLabel: "12:03", ageLabel: "1m",
    question: "Which decoder?", answer: "Keep the old decoder.", reason: "Initially held · Workers accepted the default.", undo: "", reach: "local" as const,
    state: "answered" as const, initialOutcome: "held" as const, escalation: "answered" as const }], nothingNeeded: 0 }
  const { view } = mount({ ...draw, catchUp })
  expect(view.getByText(/Held · default answered · local/)).toBeTruthy()
  expect(view.getByText(/Default accepted by Workers: Keep the old decoder\./)).toBeTruthy()
  expect(view.queryByText(/Double reported: Keep the old decoder\./)).toBeNull()
})

test("a double's Log line opens its Worker beside Day", () => {
  const opened: string[] = []
  const staged = { ...stage, openSession: (id: string) => { opened.push(id) } } as RegionStage
  const line = { key: "grant:handover-one", timeLabel: "12:04", what: "Review decoder · Which API name? · double reported held · product",
    settlement: "held" as const, reading: "Recent page: two public names remained open.", menu: [{ label: "Open the Worker", action: "openWorker", opens: { kind: "worker" as const, id: "worker-one" } }] }
  const log = { ...draw.log, count: 1, lines: [line], filters: [{ value: "all" as const, label: "all 1", empty: "" }, { value: "held" as const, label: "held 1", empty: "" }] }
  const { view } = mount({ ...draw, log }, "", staged)
  fireEvent.click(view.getByRole("button", { name: "Log 1" }))
  fireEvent.click(view.getByRole("button", { name: "Show reading" }))
  expect(q(view, '[data-log-reading="grant:handover-one"]').textContent).toContain("two public names")
  expect(opened).toEqual([])
  fireEvent.click(view.getByRole("button", { name: `Open ${line.what}` }))
  expect(opened).toEqual(["worker-one"])
})

test("Log attributes the checker reason separately from the double's reading", () => {
  const line = { key: "grant:answer-one", timeLabel: "12:04", what: "Review decoder · answered · checker waits",
    settlement: "answered" as const, reading: "Worker asked about the decoder.", checkerReason: "The Goal did not decide this.",
    menu: [{ label: "Open the Worker", action: "openWorker", opens: { kind: "worker" as const, id: "worker-one" } }] }
  const log = { ...draw.log, count: 1, lines: [line], filters: [{ value: "all" as const, label: "all 1", empty: "" }, { value: "answered" as const, label: "answered 1", empty: "" }] }
  const { view } = mount({ ...draw, log })
  fireEvent.click(view.getByRole("button", { name: "Log 1" }))
  fireEvent.click(view.getByRole("button", { name: "Show details" }))
  const detail = q(view, '[data-log-reading="grant:answer-one"]')
  expect(detail.textContent).toContain("Double's readingWorker asked about the decoder.")
  expect(detail.textContent).toContain("Checker's reasonThe Goal did not decide this.")
})

const settingsStage = (schema: NonNullable<RegionStage["settings"]>["schema"] = {}): RegionStage => ({ ...stage, settings: { schema, values: {}, file: "/day/settings.json", machines: [], configure: async () => {}, fix: async () => {} } })

describe("meetings on the same Day clock", () => {
  test("DAY-09: the page carries no caption about the calendar's read-only mode, and planning stays open", () => {
    const { view } = mount({ ...draw, retiredCalendarWrites: 2 })
    expect(view.container.querySelector("[data-calendar-read-only]")).toBeNull()
    expect(view.container.textContent).not.toContain("do not sync to calendars")
    expect(view.getByRole("button", { name: "Plan a block" }).hasAttribute("disabled")).toBe(false)
    expect(view.getByRole("button", { name: "Sync Day now" }).hasAttribute("disabled")).toBe(false)
  })

  test("all-day events use one collapsed row and never a timed meeting band", () => {
    const allDay = [{ key: "one", title: "Conference" }, { key: "two", title: "Holiday" },
      ...Array.from({ length: 10 }, (_, index) => ({ key: `more-${index}`, title: `Event ${index}` }))]
    const shown: DayDrawLike = { ...draw, calendar: { ...NO_CALENDAR_SCREEN, allDay } }
    const { view } = mount(shown)
    const shelf = q(view, "[data-all-day]")
    expect(within(shelf).getByRole("button", { name: "All day · 12" }).getAttribute("aria-expanded")).toBe("false")
    expect(view.queryByText("Conference")).toBeNull()
    fireEvent.click(within(shelf).getByRole("button", { name: "All day · 12" }))
    expect(within(shelf).getByText("Conference")).toBeTruthy()
    expect(within(shelf).getByText("Holiday")).toBeTruthy()
    expect(within(shelf).getByText("Event 9")).toBeTruthy()
    expect(view.queryByRole("button", { name: "Take over" })).toBeNull()
    expect(qa(view, "[data-meeting]")).toEqual([])
  })
  const meeting = {
    kind: "meeting" as const, key: '["meeting-one",1790002800000]', title: "Product sync", calendarId: "work",
    span: { start: utc("2026-09-21T16:30:00Z"), end: utc("2026-09-21T17:30:00Z") },
    spanLabel: "13:30 – 14:30", when: "happening" as const, skipped: false, calendarStale: false, calendarAgeMinutes: 5,
  }

  test("a meeting that overlaps a block remains a distinct row in their shared band", () => {
    const shown: DayDrawLike = { ...draw, day: { ...draw.day, now: utc("2026-09-21T16:40:00Z") }, calendar: { ...NO_CALENDAR_SCREEN, meetings: [meeting] } }
    const { view, dispatched } = mount(shown)
    const group = qa(view, "[data-group]").find((row) => row.querySelector("[data-meeting]"))!
    expect(group).toBeDefined()
    expect(group.querySelector("[data-block=\"b-loop\"]")).not.toBeNull()
    fireEvent.click(within(group).getByRole("button", { name: "Take over" }))
    expect(dispatched).toEqual([{ action: "takeOverMeeting", input: { key: meeting.key } }])
    expect(within(group).queryByRole("button", { name: "Skip meeting" })).toBeNull()
  })

  test("an upcoming meeting can be skipped without changing other meetings", () => {
    const shown: DayDrawLike = { ...draw, calendar: { ...NO_CALENDAR_SCREEN, meetings: [{ ...meeting, when: "upcoming", calendarStale: true, calendarAgeMinutes: 42 }] } }
    const { view, dispatched } = mount(shown)
    expect(view.container.textContent).toContain("Calendar 42m old")
    fireEvent.click(view.getByRole("button", { name: "Skip meeting" }))
    expect(dispatched).toEqual([{ action: "skipMeeting", input: { key: meeting.key } }])
  })

  test("a late meeting prompt asks for a manual AFK choice", () => {
    const shown: DayDrawLike = { ...draw, calendar: { ...NO_CALENDAR_SCREEN, meetings: [meeting], prompt: { key: meeting.key, title: meeting.title, mode: "manual", calendarStale: true } } }
    const { view, dispatched } = mount(shown)
    const prompt = q(view, "[data-meeting-prompt]")
    expect(prompt.textContent).toContain("Day was away when this meeting began")
    expect(prompt.textContent).toContain("Calendar is over 30 minutes old")
    fireEvent.click(within(prompt).getByRole("button", { name: "Not now" }))
    expect(dispatched).toEqual([{ action: "notNowMeeting", input: {} }])
  })

  test("a meeting prompt counting down to AFK says so and shows the wait as a shrinking bar, never a number of seconds", () => {
    const shown: DayDrawLike = { ...draw, calendar: { ...NO_CALENDAR_SCREEN, meetings: [meeting], prompt: { key: meeting.key, title: meeting.title, mode: "countdown", ms: 18_000, leftMs: 13_000, calendarStale: false } } }
    const { view, dispatched } = mount(shown)
    const prompt = q(view, "[data-meeting-prompt]")
    expect(prompt.textContent).toContain("Starting AFK")
    expect(prompt.textContent).not.toMatch(/\d+\s*s\b/)
    const bar = within(prompt).getByRole("progressbar", { name: "Starting AFK" })
    expect(bar.style.animationDuration).toBe("18000ms")
    expect(bar.getAttribute("aria-valuetext")).toBe("13 seconds left")
    fireEvent.click(within(prompt).getByRole("button", { name: "Take over now" }))
    expect(dispatched).toEqual([{ action: "takeOverMeeting", input: {} }])
  })
})

describe("the header", () => {
  test("the AFK rail stands off · on beside ↻, in the title's slot", () => {
    const { slot } = mount(draw)
    const rail = slot.querySelector("[data-afk-rail]") as HTMLElement
    expect(rail.textContent).toBe("AFKoffon")
    expect(rail.querySelector('[role="radio"][aria-checked="true"]')?.textContent).toBe("off")
    expect(slot.querySelector('button[aria-label="Sync Day now"]')).not.toBeNull()
  })

  test("↻ asks Day to sync now", () => {
    const { slot, dispatched } = mount(draw)
    fireEvent.click(slot.querySelector('button[aria-label="Sync Day now"]') as HTMLElement)
    expect(dispatched).toEqual([{ action: "refresh", input: {} }])
  })

  test("the shell reads the crumb, the sun and Day's entries in its one ⋯; Day draws no ⋯ of its own (q41)", () => {
    expect(present).toBe(presentDay)
    const presented = present({ draw, sessions: [], now: 0 })
    expect(presented.subtitle).toBe("Mon 21 Sep · 10:12 · Tracker · ONE · 5 workers")
    expect(presented.icon).toBe("sun")
    expect(presented.menu?.map((entry) => entry.label)).toEqual(["Wrap up now", "Settings"])
    const { slot } = mount(draw)
    expect(slot.querySelector('button[aria-label="More on Day"]')).toBeNull()
  })

  test("DAY-09: the calendars live in Day's settings — opened onto them, the request consumed, a box taking effect as it is ticked", async () => {
    const shown = { ...draw, calendar: { ...NO_CALENDAR_SCREEN, selectedCalendarIds: ["work"] } }
    const staged = settingsStage()
    const { view, dispatched, openThroughMenu, consumed } = mount(shown, "", staged)
    openThroughMenu("calendars", staged)
    await waitFor(() => expect(view.getByRole("checkbox", { name: "Team" })).toBeTruthy())
    expect(consumed).toEqual([1])
    expect(q(view, "[data-day-settings]").contains(q(view, "[data-calendar-picker]"))).toBe(true)
    expect((view.getByRole("checkbox", { name: "Team" }) as HTMLInputElement).checked).toBe(true)
    fireEvent.click(view.getByRole("radio", { name: "Calendars" }))
    await view.findByRole("checkbox", { name: "Personal" })
    fireEvent.click(view.getByRole("checkbox", { name: "Personal" }))
    expect((view.getByRole("checkbox", { name: "Personal" }) as HTMLInputElement).checked).toBe(true)
    await waitFor(() => expect(dispatched).toContainEqual({ action: "selectCalendars", input: { calendarIds: ["work", "personal"] } }))
    expect(view.queryByRole("button", { name: "Save calendars" })).toBeNull()
  })

  test("DAY-09: an empty rail with no calendar chosen offers Connect a calendar, which opens Day's settings onto them", async () => {
    const staged = settingsStage()
    const { view } = mount({ ...draw, blocks: [], workers: [] }, "", staged)
    fireEvent.click(within(q(view, "[data-empty-span]")).getByRole("button", { name: "Connect a calendar" }))
    await waitFor(() => expect(view.getByRole("checkbox", { name: "Team" })).toBeTruthy())
    cleanup()
    const chosen = mount({ ...draw, blocks: [], workers: [], calendar: { ...NO_CALENDAR_SCREEN, selectedCalendarIds: ["work"] } }, "", staged)
    expect(chosen.view.queryByRole("button", { name: "Connect a calendar" })).toBeNull()
  })

  test("calendar connection dispatches only the ephemeral consent URL and pasted redirect", async () => {
    const shown = { ...draw, calendarConnection: "Google Calendar" }
    const staged = settingsStage()
    const { view, dispatched, openThroughMenu } = mount(shown, "", staged)
    openThroughMenu("calendars", staged)
    fireEvent.click(view.getByRole("button", { name: "Open consent" }))
    await waitFor(() => expect(opened).toEqual(["https://accounts.google.com/o/oauth2/v2/auth?state=transient"]))
    expect(dispatched).toContainEqual({ action: "beginCalendarAuthorization", input: {} })
    fireEvent.change(view.getByRole("textbox", { name: "Complete browser redirect URL" }), { target: { value: "http://localhost:1/?state=s&code=private-code" } })
    fireEvent.click(view.getByRole("button", { name: "Finish connection" }))
    await waitFor(() => expect(dispatched).toContainEqual({ action: "completeCalendarAuthorization", input: { redirect: "http://localhost:1/?state=s&code=private-code" } }))
    await waitFor(() => expect(within(q(view, "[data-calendar-picker]")).getByRole("status").textContent).toContain("connected"))
    expect(dispatched.filter(({ action }) => action === "listCalendars")).toHaveLength(2)
    expect(view.container.textContent).not.toContain("private-code")
  })

  test("without the station's settings on the stage, Settings asked from the ⋯ opens nothing and says why", () => {
    const { view, openThroughMenu, consumed } = mount(draw)
    openThroughMenu("settings")
    expect(view.container.querySelector("[data-day-settings]")).toBeNull()
    expect(view.getByText("This Tend lists no settings for Day.")).toBeTruthy()
    expect(consumed).toEqual([1])
  })

  test("a key Day does not own is consumed and opens nothing", () => {
    const { view, openThroughMenu, consumed, dispatched } = mount(draw)
    openThroughMenu("someone-else's")
    expect(consumed).toEqual([1])
    expect(view.container.querySelector("[data-day-settings], [data-calendar-picker]")).toBeNull()
    expect(dispatched).toEqual([])
  })

  test("General Cancel discards its staged edit without issuing an undo for an immediate calendar change", async () => {
    const configured: object[] = []
    const staged = { ...settingsStage({ hours: { kind: "text" as const, title: "Working hours", default: "09:00–17:00" } }), settings: {
      ...settingsStage({ hours: { kind: "text" as const, title: "Working hours", default: "09:00–17:00" } }).settings!,
      configure: async (values: object) => { configured.push(values) },
    } }
    const { view, dispatched, openThroughMenu } = mount(draw, "", staged)
    openThroughMenu("settings", staged)
    fireEvent.input(view.getByLabelText("Working hours"), { target: { value: "08:00–16:00" } })
    fireEvent.click(view.getByRole("radio", { name: "Calendars" }))
    await view.findByRole("checkbox", { name: "Personal" })
    fireEvent.click(view.getByRole("checkbox", { name: "Personal" }))
    await waitFor(() => expect(dispatched).toContainEqual({ action: "selectCalendars", input: { calendarIds: ["personal"] } }))
    fireEvent.click(view.getByRole("radio", { name: "General" }))
    expect((view.getByLabelText("Working hours") as HTMLInputElement).value).toBe("08:00–16:00")
    expect(view.getByRole("heading", { name: "Configure General" })).toBeTruthy()
    fireEvent.click(view.getByRole("button", { name: "Cancel" }))
    expect(configured).toEqual([])
    expect(dispatched.filter(({ action }) => action === "selectCalendars")).toEqual([{ action: "selectCalendars", input: { calendarIds: ["personal"] } }])
    expect(view.container.querySelector("[data-day-settings]")).toBeNull()
  })

  test("Settings opens Day's own settings sheet in place (q42) — the one every station draws — and Save hands the values to the stage; Cancel puts it away", async () => {
    const configured: Record<string, unknown>[] = []
    const settings: NonNullable<RegionStage["settings"]> = {
      schema: { zone: { kind: "text", title: "Time zone" }, hours: { kind: "text", title: "Working hours", default: "09:00–17:00" } },
      values: { zone: "America/Argentina/Buenos_Aires", hours: "09:00–17:00" },
      file: "/Users/sample/.config/tend/stations/day/settings.json",
      machines: [],
      configure: async (values) => { configured.push(values) },
      fix: async () => {},
    }
    const staged = { ...stage, settings }
    const { view, dispatched, openThroughMenu } = mount(draw, "", staged)
    openThroughMenu("settings", staged)
    const sheet = view.container.querySelector("[data-day-settings]") as HTMLElement
    expect(sheet.querySelector("[data-intake-screen]")).toBeNull()
    expect(within(sheet).getByText("/Users/sample/.config/tend/stations/day/settings.json")).toBeDefined()
    fireEvent.input(within(sheet).getByLabelText("Working hours"), { target: { value: "08:00–16:00" } })
    fireEvent.click(within(sheet).getByRole("button", { name: "Save" }))
    await Promise.resolve()
    expect(configured).toEqual([{ zone: "America/Argentina/Buenos_Aires", hours: "08:00–16:00" }])
    expect(dispatched.filter(({ action }) => action !== "listCalendars")).toEqual([])
    await waitFor(() => expect(view.container.querySelector("[data-day-settings]")).toBeNull())
    openThroughMenu("settings", staged)
    fireEvent.click(within(view.container.querySelector("[data-day-settings]") as HTMLElement).getByRole("button", { name: "Cancel" }))
    expect(view.container.querySelector("[data-day-settings]")).toBeNull()
  })
})

describe("a double-click on a block opens its workers (Q11)", () => {
  const openedBy = () => {
    const opened: { id: string; how: string }[] = []
    const staged = { ...stage, openSession: (id: string, how: string) => { opened.push({ id, how }) } } as RegionStage
    return { opened, staged }
  }
  const withWorkers = (...linked: DrawnWorker[]): DayDrawLike => ({ ...draw, workers: [...draw.workers, ...linked] })
  const linkedTo = (block: string, id: string, sessionId?: string): DrawnWorker => worker(id, `Worker ${id}`, { blockId: block, ...(sessionId === undefined ? {} : { sessionId }) })

  test("one worker with a session opens beside the page; the click before it still selects the block", () => {
    const { opened, staged } = openedBy()
    const { view } = mount(withWorkers(linkedTo("b-loop", "w-one", "s-one")), "", staged)
    const band = q(view, '[data-block="b-loop"]')
    expect(band.getAttribute("title")).toBe("Open its workers")
    fireEvent.click(band)
    fireEvent.doubleClick(band)
    expect(q(view, '[data-block="b-loop"] [data-selected]')).not.toBeNull()
    expect(opened).toEqual([{ id: "s-one", how: "beside" }])
  })

  test("several open as desk tabs, a worker still without a session left out", () => {
    const { opened, staged } = openedBy()
    const { view } = mount(withWorkers(linkedTo("b-loop", "w-one", "s-one"), linkedTo("b-loop", "w-two", "s-two"), linkedTo("b-loop", "w-three")), "", staged)
    fireEvent.doubleClick(q(view, '[data-block="b-loop"]'))
    expect(opened).toEqual([{ id: "s-one", how: "tab" }, { id: "s-two", how: "tab" }])
  })

  test("a block with no worker opens nothing and says nothing", () => {
    const { opened, staged } = openedBy()
    const { view } = mount(draw, "", staged)
    const band = q(view, '[data-block="b-loop"]')
    expect(band.getAttribute("title")).toBeNull()
    fireEvent.doubleClick(band)
    expect(opened).toEqual([])
    expect(q(view, "[data-refusals]").textContent).toBe("")
  })

  test("a double-click on a press inside the block is the press's, not the block's", () => {
    const { opened, staged } = openedBy()
    const menu = [{ label: "Later", action: "later" }]
    const { view } = mount({ ...withWorkers(linkedTo("b-loop", "w-one", "s-one")), blocks: [draw.blocks[0]!, { ...draw.blocks[1]!, menu }] }, "", staged)
    fireEvent.doubleClick(q(view, '[data-block="b-loop"]').querySelector('button[aria-label="More"]') as HTMLElement)
    expect(opened).toEqual([])
  })

  test("↵ on the selected block opens its workers the same way", () => {
    const { opened, staged } = openedBy()
    const { view } = mount(withWorkers(linkedTo("b-loop", "w-one", "s-one")), "", staged)
    fireEvent.click(q(view, '[data-block="b-loop"]'))
    fireEvent.keyDown(document.body, { key: "Enter" })
    expect(opened).toEqual([{ id: "s-one", how: "beside" }])
  })
})

describe("the rules every press and every ⋯ keep on the page", () => {
  test("a lead press that waits on its story is drawn in its place, disabled: a press on it dispatches nothing", () => {
    const start = { action: "start", label: "Start", icon: "bolt" as const, reason: "Start needs a repository." }
    const { view, dispatched } = mount({ ...draw, blocks: [draw.blocks[0]!, { ...draw.blocks[1]!, press: start }] })
    const lead = q(view, '[data-block="b-loop"]').querySelector('[data-lead] button[aria-label="Start"]') as HTMLButtonElement
    expect(lead.disabled).toBe(true)
    fireEvent.click(lead)
    expect(dispatched).toEqual([])
  })

  test("a live Start asks the daemon for the block's worker with the block's id, and Delegate to a worker in ⋯ the same way", async () => {
    const start = { action: "start", label: "Start", icon: "bolt" as const }
    const menu = [{ label: "Later", action: "later" }, { label: "Delegate to a worker", action: "delegate" }, { label: "Drop", action: "drop", danger: true }]
    const { view, dispatched } = mount({ ...draw, blocks: [draw.blocks[0]!, { ...draw.blocks[1]!, press: start, menu }] })
    fireEvent.click(q(view, '[data-block="b-loop"]').querySelector('[data-lead] button[aria-label="Start"]') as HTMLElement)
    await waitFor(() => expect(dispatched).toEqual([{ action: "start", input: { id: "b-loop" } }]))
    fireEvent.click(q(view, '[data-block="b-loop"]').querySelector('button[aria-label="More"]') as HTMLElement)
    fireEvent.click(view.getByRole("menuitem", { name: "Delegate to a worker" }))
    await waitFor(() => expect(dispatched).toEqual([{ action: "start", input: { id: "b-loop" } }, { action: "delegate", input: { id: "b-loop" } }]))
  })

  test("a ⋯ item that waits on its story is disabled with its reason, and a press on it dispatches nothing", () => {
    const menu = [{ label: "Later", action: "later" }, { label: "Delegate to a worker", action: "delegate", reason: "A worker is already starting for this block." }, { label: "Drop", action: "drop", danger: true }]
    const { view, dispatched } = mount({ ...draw, blocks: [{ ...draw.blocks[0]!, menu }] })
    fireEvent.click(q(view, '[data-block="b-day"]').querySelector('button[aria-label="More"]') as HTMLElement)
    const delegate = view.getByRole("menuitem", { name: "Delegate to a worker" })
    expect([delegate.getAttribute("aria-disabled"), delegate.getAttribute("title")]).toEqual(["true", "A worker is already starting for this block."])
    fireEvent.click(delegate)
    expect(dispatched).toEqual([])
  })

  test("a ⋯ item that is a choice is made in place: the menu gives way to its options where it stood, and the one chosen goes to the daemon with the row under the field it names", async () => {
    const menu = [{ label: "Later", action: "later" }, { label: "Attach a repository", action: "attach", choice: { field: "repository", options: [{ value: "tend", label: "tend" }, { value: "monorepo", label: "monorepo" }] } }, { label: "Drop", action: "drop", danger: true }]
    const { view, dispatched } = mount({ ...draw, blocks: [{ ...draw.blocks[0]!, menu }] })
    fireEvent.click(q(view, '[data-block="b-day"]').querySelector('button[aria-label="More"]') as HTMLElement)
    fireEvent.click(view.getByRole("menuitem", { name: "Attach a repository" }))
    const options = await waitFor(() => view.getByRole("menu", { name: "Attach a repository" }))
    expect(within(options).getAllByRole("menuitem").map((option) => option.textContent)).toEqual(["tend", "monorepo"])
    expect(view.queryByRole("menu", { name: "More on b-day" })).toBeNull()
    expect(dispatched).toEqual([])
    fireEvent.click(within(options).getByRole("menuitem", { name: "tend" }))
    await waitFor(() => expect(dispatched).toEqual([{ action: "attach", input: { id: "b-day", repository: "tend" } }]))
    await waitFor(() => expect(view.queryByRole("menu", { name: "Attach a repository" })).toBeNull())
  })

  test("every row on the page carries one lead press or none, and never a word on it", () => {
    const { view } = mount(draw)
    const rows = qa(view, "[data-block], [data-later-row], [data-worker]")
    expect(rows.length).toBeGreaterThan(3)
    for (const row of rows) {
      const leads = [...row.querySelectorAll("[data-lead]")]
      expect(leads.length).toBeLessThanOrEqual(1)
      for (const lead of leads) expect(lead.textContent).toBe("")
    }
  })
})

describe("the norths under the title", () => {
  test("each scope's north stands on its own line above the lanes: the scope in the eyebrow, the line, when it was agreed, and ✎", () => {
    const { view } = mount(draw)
    const norths = qa(view, "[data-north]")
    expect(norths.map((north) => north.getAttribute("data-north"))).toEqual(["project:p-tend", "repo:ai-sharing"])
    expect(norths[0]!.querySelector("[data-eyebrow]")?.textContent).toBe("North · Tend")
    expect(norths[0]!.querySelector("[data-north-line]")?.textContent).toBe("One working station flow, end to end.")
    expect(norths[0]!.querySelector("[data-agreed]")?.textContent).toBe("agreed 09:05")
    expect(norths[1]!.querySelector("[data-agreed]")?.textContent).toBe("agreed Sun 20 Sep")
    const pencil = norths[0]!.querySelector('button[aria-label="Edit the north"]') as HTMLElement
    expect(pencil.textContent).toBe("")
    expect(norths[0]!.querySelectorAll("button")).toHaveLength(1)
    expect(norths[1]!.compareDocumentPosition(q(view, '[data-lane-head="planned"]')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  test("a click on the line dispatches nothing", () => {
    const { view, dispatched } = mount(draw)
    fireEvent.click(q(view, "[data-north-line]"))
    expect(dispatched).toEqual([])
    expect(view.container.querySelector("[data-north] input")).toBeNull()
  })

  test("✎ turns the line into its own field in place; ↵ agrees the new line for that scope with no one steered", () => {
    const { view, dispatched } = mount(draw)
    const north = q(view, '[data-north="project:p-tend"]')
    fireEvent.click(north.querySelector('button[aria-label="Edit the north"]') as HTMLElement)
    const field = north.querySelector('input[aria-label="The north for Tend"]') as HTMLInputElement
    expect(field.value).toBe("One working station flow, end to end.")
    expect(view.queryAllByRole("menu")).toHaveLength(0)
    expect(view.queryAllByRole("dialog")).toHaveLength(0)
    fireEvent.input(field, { target: { value: "  The morning, end to end. " } })
    fireEvent.keyDown(field, { key: "Enter" })
    expect(dispatched).toEqual([{ action: "agreeNorth", input: { scope: { kind: "project", id: "p-tend", name: "Tend" }, line: "The morning, end to end.", steer: [] } }])
    expect(north.querySelector("input")).toBeNull()
  })

  test("esc puts the line back and agrees nothing; ↵ on the line unchanged agrees nothing", () => {
    const { view, dispatched } = mount(draw)
    const north = q(view, '[data-north="project:p-tend"]')
    fireEvent.click(north.querySelector('button[aria-label="Edit the north"]') as HTMLElement)
    fireEvent.input(north.querySelector("input") as HTMLInputElement, { target: { value: "Something else" } })
    fireEvent.keyDown(north.querySelector("input") as HTMLInputElement, { key: "Escape" })
    expect(north.querySelector("[data-north-line]")?.textContent).toBe("One working station flow, end to end.")
    fireEvent.click(north.querySelector('button[aria-label="Edit the north"]') as HTMLElement)
    fireEvent.keyDown(north.querySelector("input") as HTMLInputElement, { key: "Enter" })
    expect(dispatched).toEqual([])
  })

  test("a day with no north agreed draws no north line", () => {
    const { view } = mount({ ...draw, norths: [] })
    expect(qa(view, "[data-north]")).toHaveLength(0)
  })

  test("a north row leads with its eyebrow: no glyph before it", () => {
    const { view } = mount(draw)
    const row = q(view, '[data-north="project:p-tend"]').firstElementChild as HTMLElement
    expect(row.firstElementChild?.hasAttribute("data-eyebrow")).toBe(true)
    expect(row.querySelectorAll("svg")).toHaveLength(1)
  })
})

describe("independent Goals on Day", () => {
  test("a fresh Day offers Goal creation and leaves legacy North creation hidden", async () => {
    const freshDay = { ...draw, goals: [], norths: [], proposals: [] }
    const { view, dispatched } = mount(freshDay)
    const add = view.getByRole("button", { name: "Add Goal" })
    expect(add.closest("[data-goals]")).not.toBeNull()
    expect(view.queryByRole("button", { name: "Add a north" })).toBeNull()

    fireEvent.click(add)
    const field = view.getByRole("textbox", { name: "New Goal" })
    fireEvent.submit(field.closest("form")!)
    expect(dispatched).toEqual([])
    expect(view.getByRole("textbox", { name: "New Goal" })).toBe(field)

    fireEvent.input(field, { target: { value: "  Make Day useful  " } })
    fireEvent.submit(field.closest("form")!)
    await waitFor(() => expect(dispatched).toContainEqual({ action: "createGoal", input: { line: "Make Day useful" } }))
    await waitFor(() => expect(view.queryByRole("textbox", { name: "New Goal" })).toBeNull())
  })

  test("folding Goals preserves the independent modal draft", () => {
    const { view, dispatched } = mount(draw)
    fireEvent.click(view.getByRole("button", { name: "Add Goal" }))
    const field = view.getByRole("textbox", { name: "New Goal" }) as HTMLInputElement
    fireEvent.input(field, { target: { value: "Keep this folded draft" } })
    fireEvent.change(view.getByRole("combobox", { name: "Goal repository" }), { target: { value: "tend" } })
    const toggle = view.getByRole("button", { name: "Goals" })
    fireEvent.click(toggle)
    expect(field.closest("dialog")).not.toBeNull()
    fireEvent.click(toggle)
    expect(view.getByRole("textbox", { name: "New Goal" })).toBe(field)
    expect(field.value).toBe("Keep this folded draft")
    expect((view.getByRole("combobox", { name: "Goal repository" }) as HTMLSelectElement).value).toBe("tend")
    expect(dispatched).toEqual([])
  })

  test("Goal drafts survive outside focus and refusal; visible Cancel discards only the draft", async () => {
    const { view, dispatched } = mount(draw, "The Goal could not be saved.")
    fireEvent.click(view.getByRole("button", { name: "Add Goal" }))
    const field = view.getByRole("textbox", { name: "New Goal" }) as HTMLInputElement
    fireEvent.input(field, { target: { value: "  Keep my substantive draft  " } })
    fireEvent.change(view.getByRole("combobox", { name: "Goal repository" }), { target: { value: "tend" } })
    fireEvent.blur(field, { relatedTarget: document.body })
    expect(view.getByRole("textbox", { name: "New Goal" })).toBe(field)
    fireEvent.click(view.getByRole("button", { name: "Add" }))
    await view.findByText("The Goal could not be saved.")
    expect(field.value).toBe("  Keep my substantive draft  ")
    expect((view.getByRole("combobox", { name: "Goal repository" }) as HTMLSelectElement).value).toBe("tend")
    expect(dispatched).toEqual([{ action: "createGoal", input: { line: "Keep my substantive draft", repository: "tend" } }])
    fireEvent.click(view.getByRole("button", { name: "Cancel" }))
    expect(view.queryByRole("textbox", { name: "New Goal" })).toBeNull()
  })

  test("editing a Goal preserves refused words and offers Save and Cancel", async () => {
    const { view } = mount({ ...draw, goals: [{ id: "g-one", line: "Original Goal", agreedLabel: "agreed 09:00", revision: 1 }] }, "Revision refused.")
    fireEvent.click(view.getByRole("button", { name: "Edit Goal" }))
    const field = view.getByRole("textbox", { name: "Goal" }) as HTMLInputElement
    fireEvent.input(field, { target: { value: "New substantive Goal" } })
    fireEvent.blur(field, { relatedTarget: document.body })
    expect(view.getByRole("textbox", { name: "Goal" })).toBe(field)
    fireEvent.click(view.getByRole("button", { name: "Save" }))
    await view.findByText("Revision refused.")
    expect(field.value).toBe("New substantive Goal")
    fireEvent(field.closest("dialog")!, new window.Event("cancel", { bubbles: true, cancelable: true }))
    expect(view.queryByRole("textbox", { name: "Goal" })).toBeNull()
    expect(view.getByText("Original Goal")).toBeTruthy()
  })

  test("a successful Goal answer does not discard edits made while it was pending or on a newer snapshot", async () => {
    let answer!: (value: object) => void
    const dispatched: object[] = []
    const dispatch = (_action: string, input: object) => { dispatched.push(input); return new Promise<object>((resolve) => { answer = resolve }) }
    const slot = slotOf()
    const tree = (drawn: DayDrawLike) => <TendViewProvider runtime={runtimeOf(drawn, slot)}><DayView draw={drawn} sessions={[]} frame={null} dispatch={dispatch} stage={stage} /></TendViewProvider>
    const { view } = renderOnIO(tree(draw))
    fireEvent.click(view.getByRole("button", { name: "Add Goal" }))
    const field = view.getByRole("textbox", { name: "New Goal" }) as HTMLInputElement
    fireEvent.input(field, { target: { value: "First version" } })
    fireEvent.click(view.getByRole("button", { name: "Add" }))
    expect(field.value).toBe("First version")
    fireEvent.input(field, { target: { value: "Keep this newer version" } })
    view.rerender(tree({ ...draw, day: { ...draw.day, now: NOW + 60_000 } }))
    answer({})
    await waitFor(() => expect(view.getByRole("button", { name: "Add" }).getAttribute("aria-busy")).not.toBe("true"))
    expect(field.value).toBe("Keep this newer version")
    expect(dispatched).toEqual([{ line: "First version" }])
    fireEvent.click(view.getByRole("button", { name: "Add" }))
    answer({})
    await waitFor(() => expect(view.queryByRole("textbox", { name: "New Goal" })).toBeNull())
  })

  test("a new Goal can optionally name a managed repository without using it as identity", async () => {
    const { view, dispatched } = mount(draw)
    fireEvent.click(view.getByRole("button", { name: "Add Goal" }))
    fireEvent.change(view.getByRole("combobox", { name: "Goal repository" }), { target: { value: "tend" } })
    const field = view.getByRole("textbox", { name: "New Goal" })
    fireEvent.input(field, { target: { value: "Make Day useful" } })
    fireEvent.submit(field.closest("form")!)
    await waitFor(() => expect(dispatched).toContainEqual({ action: "createGoal", input: { line: "Make Day useful", repository: "tend" } }))
  })
  test("a Goal is editable by its own id, and a new Goal can be named without picking a project", async () => {
    const withGoal: DayDrawLike = { ...draw, goals: [{ id: "g-one", line: "Make Day useful", repository: "tend", agreedLabel: "agreed 09:00", revision: 1 }] }
    const { view, dispatched } = mount(withGoal)
    const goal = q(view, '[data-goal="g-one"]')
    expect(goal.textContent).toContain("Make Day useful")
    expect(goal.textContent).toContain("tend")
    fireEvent.click(within(goal).getByRole("button", { name: "Edit Goal" }))
    const edited = view.getByRole("textbox", { name: "Goal" }) as HTMLInputElement
    fireEvent.input(edited, { target: { value: "Make Day useful every morning" } })
    fireEvent.submit(edited.closest("form")!)
    await waitFor(() => expect(dispatched).toContainEqual({ action: "reviseGoal", input: { id: "g-one", line: "Make Day useful every morning" } }))
    fireEvent.click(view.getByRole("button", { name: "Add Goal" }))
    const fresh = view.getByRole("textbox", { name: "New Goal" }) as HTMLInputElement
    fireEvent.input(fresh, { target: { value: "Reduce review time" } })
    fireEvent.submit(fresh.closest("form")!)
    await waitFor(() => expect(dispatched).toContainEqual({ action: "createGoal", input: { line: "Reduce review time" } }))
  })

  test("a pending Worker suggestion requires a Goal target and an explicit source-block decision", async () => {
    const suggestion: DayDrawLike = {
      ...draw,
      goals: [{ id: "g-existing", line: "Keep the setup clear", repository: "tend", agreedLabel: "agreed 09:00", revision: 2 }],
      goalProposals: [{ id: "gp-one", status: "pending", line: "Make Day useful", sourceBlock: "Close the loop", target: { kind: "new" }, ticket: { title: "Write the quick-start guide", word: "suggested", tone: "none" } }],
    }
    const { view, dispatched } = mount(suggestion)
    const row = q(view, '[data-goal-proposal="gp-one"]')
    expect(row.textContent).toContain("Worker Goal suggestion")
    expect(row.textContent).toContain("From Close the loop")
    expect(row.querySelector("[data-goal-proposal-ticket]")?.textContent).toContain("Write the quick-start guide")
		const approve = within(row).getByRole("button", { name: "Approve Goal" }) as HTMLButtonElement
		expect(approve.disabled).toBe(true)

    fireEvent.input(within(row).getByRole("textbox", { name: "Proposed Goal gp-one" }), { target: { value: "Clarify the Day setup" } })
    fireEvent.change(within(row).getByRole("combobox", { name: "Goal target for gp-one" }), { target: { value: "goal:g-existing" } })
    fireEvent.change(within(row).getByRole("combobox", { name: "Attach source block for gp-one" }), { target: { value: "yes" } })
    fireEvent.click(approve)
    await waitFor(() => expect(dispatched).toContainEqual({ action: "approveGoalProposal", input: {
      id: "gp-one", targetKind: "existing", goalId: "g-existing", expectedRevision: 2,
      attachToBlock: true, line: "Clarify the Day setup",
    } }))
  })

  test("choosing an existing Goal defaults to its current line until Brian edits it", async () => {
    const shown: DayDrawLike = { ...draw,
      goals: [{ id: "g-existing", line: "Keep the setup clear", agreedLabel: "agreed 09:00", revision: 2 }],
      goalProposals: [{ id: "gp-new", status: "pending", line: "Worker's new wording", sourceBlock: "Close the loop", target: { kind: "new" }, ticket: null }],
    }
    const { view, dispatched } = mount(shown)
    const row = q(view, '[data-goal-proposal="gp-new"]')
    fireEvent.change(within(row).getByRole("combobox", { name: "Goal target for gp-new" }), { target: { value: "goal:g-existing" } })
    expect((within(row).getByRole("textbox", { name: "Proposed Goal gp-new" }) as HTMLInputElement).value).toBe("Keep the setup clear")
    fireEvent.change(within(row).getByRole("combobox", { name: "Attach source block for gp-new" }), { target: { value: "yes" } })
    fireEvent.click(within(row).getByRole("button", { name: "Approve Goal" }))
    await waitFor(() => expect(dispatched).toContainEqual({ action: "approveGoalProposal", input: {
      id: "gp-new", targetKind: "existing", goalId: "g-existing", expectedRevision: 2,
      attachToBlock: true, line: "Keep the setup clear",
    } }))
  })

  test("an approved Goal proposal keeps Create ticket and Dismiss actions on Day", async () => {
    const suggestion: DayDrawLike = { ...draw, goalProposals: [{
      id: "gp-ticket", status: "approved", line: "Make Day useful", sourceBlock: "Close the loop", attachedToBlock: false,
      ticket: { title: "Write the quick-start guide", word: "suggested", tone: "none" },
    }] }
    const { view, dispatched } = mount(suggestion)
    const row = q(view, '[data-goal-proposal="gp-ticket"]')
    expect(row.textContent).toContain("Source block unchanged")
    fireEvent.click(within(row).getByRole("button", { name: "Create ticket" }))
    await waitFor(() => expect(dispatched).toContainEqual({ action: "fileGoalTicket", input: { id: "gp-ticket" } }))
    fireEvent.click(within(row).getByRole("button", { name: "Dismiss" }))
    await waitFor(() => expect(dispatched).toContainEqual({ action: "dismissGoalProposal", input: { id: "gp-ticket" } }))
  })

  test("a block picks a Goal by id from its own menu", async () => {
    const choice = { label: "Attach a Goal", action: "attachGoal", choice: { field: "goalId", options: [{ value: "g-one", label: "Make Day useful" }, { value: "g-two", label: "Reduce review time" }] } }
    const { view, dispatched } = mount({ ...draw, blocks: [{ ...draw.blocks[1]!, menu: [choice] }] })
    fireEvent.click(q(view, '[data-block="b-loop"]').querySelector('button[aria-label="More"]') as HTMLElement)
    fireEvent.click(view.getByRole("menuitem", { name: "Attach a Goal" }))
    fireEvent.click(view.getByRole("menuitem", { name: "Reduce review time" }))
    await waitFor(() => expect(dispatched).toContainEqual({ action: "attachGoal", input: { id: "b-loop", goalId: "g-two" } }))
  })
})

describe("a north a worker proposed (A2a)", () => {
  const PROPOSAL = {
    id: "p-1", scope: { kind: "project" as const, id: "p-tend", name: "Tend" }, line: "Tidy notes into the intake flow.", facts: "proposed 10:40 · Tidy the notes",
    ticket: { title: "Fold the intake notes into the flow", word: "suggested", tone: "none" as const },
    press: { action: "agreeProposal", label: "Agree", icon: "check" as const },
    menu: [{ label: "Edit", action: "editProposal" }, { label: "File the ticket", action: "fileProposalTicket" }, { label: "Dismiss", action: "dismissProposal", danger: true }],
  }
  const proposed: DayDrawLike = { ...draw, proposals: [PROPOSAL] }
  const moreOf = (row: HTMLElement) => row.querySelector('button[aria-label="More"]') as HTMLElement

  test("stands under the norths, above +: its scope in the eyebrow, the line, when and from where, the ticket it suggests, Agree as a glyph and its word (DAY-09) and ⋯", () => {
    const { view } = mount(proposed)
    const row = q(view, '[data-proposal="p-1"]')
    expect(row.closest("[data-norths]")).not.toBeNull()
    expect(qa(view, "[data-north]").at(-1)!.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(row.compareDocumentPosition(q(view, 'button[aria-label="Add a north"]')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(row.querySelector("[data-eyebrow]")?.textContent).toBe("Proposed · Tend")
    expect(row.querySelector("[data-eyebrow]")?.className).not.toContain("uppercase")
    expect(row.querySelector("[data-proposal-line]")?.textContent).toBe("Tidy notes into the intake flow.")
    expect(row.querySelector("[data-proposal-facts]")?.textContent).toBe("proposed 10:40 · Tidy the notes")
    expect(row.querySelector("[data-proposal-ticket]")?.textContent).toBe("Ticket · Fold the intake notes into the flow · suggested")
    const agree = within(row).getByRole("button", { name: "Agree" })
    expect(agree.textContent).toBe("Agree")
    expect(agree.querySelector("svg")).not.toBeNull()
    expect(moreOf(row)).not.toBeNull()
  })

  test("a proposal that suggests no ticket draws no ticket line", () => {
    const { view } = mount({ ...draw, proposals: [{ ...PROPOSAL, ticket: { title: "", word: "", tone: "none" } }] })
    expect(q(view, '[data-proposal="p-1"]').querySelector("[data-proposal-ticket]")).toBeNull()
  })

  test("✓ agrees it; a click on the line dispatches nothing", () => {
    const { view, dispatched } = mount(proposed)
    const row = q(view, '[data-proposal="p-1"]')
    fireEvent.click(row.querySelector("[data-proposal-line]") as HTMLElement)
    expect(dispatched).toEqual([])
    fireEvent.click(within(row).getByRole("button", { name: "Agree" }))
    expect(dispatched).toEqual([{ action: "agreeProposal", input: { id: "p-1" } }])
  })

  test("⋯ holds Edit, File the ticket and Dismiss, in that order; Dismiss and File each ask the daemon for this proposal", () => {
    const { view, dispatched } = mount(proposed)
    fireEvent.click(moreOf(q(view, '[data-proposal="p-1"]')))
    expect(view.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Edit", "File the ticket", "Dismiss"])
    fireEvent.click(view.getByRole("menuitem", { name: "File the ticket" }))
    fireEvent.click(moreOf(q(view, '[data-proposal="p-1"]')))
    fireEvent.click(view.getByRole("menuitem", { name: "Dismiss" }))
    expect(dispatched).toEqual([{ action: "fileProposalTicket", input: { id: "p-1" } }, { action: "dismissProposal", input: { id: "p-1" } }])
  })

  test("Edit opens the line in place, prefilled; ↵ agrees Brian's words, esc puts the proposal back", () => {
    const { view, dispatched } = mount(proposed)
    const row = q(view, '[data-proposal="p-1"]')
    fireEvent.click(moreOf(row))
    fireEvent.click(view.getByRole("menuitem", { name: "Edit" }))
    const field = row.querySelector('input[aria-label="The proposed north for Tend"]') as HTMLInputElement
    expect(field.value).toBe("Tidy notes into the intake flow.")
    expect(view.queryAllByRole("dialog")).toHaveLength(0)
    fireEvent.keyDown(field, { key: "Escape" })
    expect(row.querySelector("input")).toBeNull()
    expect(dispatched).toEqual([])
    fireEvent.click(moreOf(row))
    fireEvent.click(view.getByRole("menuitem", { name: "Edit" }))
    const again = row.querySelector("input") as HTMLInputElement
    fireEvent.input(again, { target: { value: "  Notes into the intake flow, then stop. " } })
    fireEvent.keyDown(again, { key: "Enter" })
    expect(dispatched).toEqual([{ action: "agreeProposal", input: { id: "p-1", line: "Notes into the intake flow, then stop." } }])
  })

  test("a ⋯ entry waiting on the daemon is disabled with its reason", () => {
    const { view } = mount({ ...draw, proposals: [{ ...PROPOSAL, ticket: { ...PROPOSAL.ticket, word: "filing…" }, menu: [PROPOSAL.menu[0]!, { ...PROPOSAL.menu[1]!, reason: "The ticket is being filed." }, PROPOSAL.menu[2]!] }] })
    fireEvent.click(moreOf(q(view, '[data-proposal="p-1"]')))
    const file = view.getByRole("menuitem", { name: "File the ticket" })
    expect(file.getAttribute("title")).toBe("The ticket is being filed.")
    expect(file.getAttribute("aria-disabled")).toBe("true")
  })
})

describe("the rail and the lanes", () => {
  test("hours run down the rail from the draw's labels and the now-line crosses both lanes with its stamp", () => {
    const { view } = mount(draw)
    expect(qa(view, "[data-hour]").map((hour) => hour.textContent)).toEqual(HOURS)
    const nowLines = qa(view, "[data-now-line]")
    expect(nowLines).toHaveLength(1)
    expect(nowLines[0]!.textContent).toBe("10:12")
    expect(nowLines[0]!.style.top).toBe("76.8px")
    expect(nowLines[0]!.parentElement).toBe(q(view, "[data-hour-rail]"))
  })

  test("one Today plate over the rail, counting nothing the rail already shows; what needs Brian is counted once, on its own plate (DAY-09)", () => {
    const { view } = mount(draw)
    const heads = qa(view, "[data-lane-head]")
    expect(heads.map((head) => head.getAttribute("data-lane-head"))).toEqual(["planned"])
    expect(within(heads[0]!).getByRole("button", { name: "Full timeline" })).toBeTruthy()
    expect(heads[0]!.textContent).not.toMatch(/block|worker|need/)
  })

  test("personal and Worker blocks share the clock, with tickets and Worker children inside", () => {
    const { view } = mount(draw)
    const bands = [...laneOf(view, "planned").querySelectorAll<HTMLElement>("[data-time-band]")]
    expect(bands.map((band) => band.getAttribute("data-group") ?? band.getAttribute("data-block"))).toEqual(["group:b-day", "b-loop"])
    expect(bands.map((band) => [band.style.top, band.style.height])).toEqual([["0px", "256px"], ["256px", "128px"]])
    expect(bands[0]!.textContent).toContain("Bring the Day station to life")
    expect(bands[0]!.textContent).toContain("09:00 – 11:30")
    expect(bands[0]!.textContent).toContain("In progress · 1 of 3 tickets done")
    expect(bands[0]!.querySelector('[data-member="b-day"] [data-depth="2"]')).not.toBeNull()
    expect(bands[0]!.querySelector('[data-planned-worker="read-path"] [data-depth="2"]')).not.toBeNull()
    expect(bands[1]!.textContent).toContain("flexible")
  })

  test("a block shorter than its two lines is never clipped: the band grows to fit its rows", () => {
    const { view } = mount(draw)
    const band = q(view, '[data-group="group:b-day"]')
    expect(band.className.split(" ")).toContain("min-h-fit")
  })

  test("planned Worker rows keep their own spans inside the shared clock group", () => {
    const { view } = mount(draw)
    const rows = [...laneOf(view, "planned").querySelectorAll<HTMLElement>("[data-planned-worker]")]
    expect(rows.map((row) => row.getAttribute("data-planned-worker"))).toEqual(["read-path", "intake"])
    expect(rows[0]!.textContent).toContain("09:00 – 12:00")
    expect(rows[1]!.textContent).toContain("11:00 – 13:00")
    expect(rows[0]!.querySelector('[data-state="needs"]')).not.toBeNull()
    expect(rows[0]!.textContent).toContain("needs you")
  })

  test("work never placed on the clock gathers below it in the comparator's order", () => {
    const { view } = mount(draw)
    const foot = q(view, "[data-foot-group]")
    expect(foot.textContent).toContain("Beside the plan")
    expect(foot.textContent).toContain("2 running")
    const inside = [...foot.querySelectorAll<HTMLElement>('[data-depth="1"]')]
    expect(inside.map((row) => row.textContent)).toEqual([expect.stringContaining("back-burner"), expect.stringContaining("outside")])
    expect(q(view, "[data-hour-rail]").compareDocumentPosition(foot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  test("a row's lead press is a bare glyph that dispatches the verb with the row's id; a click on the row dispatches nothing", () => {
    const { view, dispatched } = mount(draw)
    const band = q(view, '[data-block="b-day"]')
    fireEvent.click(band.querySelector("[data-hand]") as HTMLElement)
    expect(dispatched).toEqual([])
    const lead = band.querySelector('[data-lead] button[aria-label="Park"]') as HTMLElement
    expect(lead.textContent).toBe("")
    fireEvent.click(lead)
    expect(dispatched).toEqual([{ action: "park", input: { id: "b-day" } }])
  })

  test("a row's ⋯ opens what the daemon put behind it, and dispatches the entry with the row's id; a row with nothing behind it opens nothing", () => {
    const { view, dispatched } = mount(draw)
    fireEvent.click(q(view, '[data-block="b-day"]').querySelector('button[aria-label="More"]') as HTMLElement)
    expect(view.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Later", "Drop", "Change the time"])
    fireEvent.click(view.getByRole("menuitem", { name: "Drop" }))
    expect(dispatched).toEqual([{ action: "drop", input: { id: "b-day" } }])
    fireEvent.click(q(view, '[data-block="b-loop"]').querySelector('button[aria-label="More"]') as HTMLElement)
    expect(view.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Change the time"])
  })

  test("DAY-09: no legend at the foot — the page explains nothing it should show", () => {
    const { view } = mount(draw)
    expect(view.container.querySelector("[data-legend]")).toBeNull()
  })
})

describe("one planned Day surface", () => {
  test("a block wholly after working hours and its Worker remain visible below the clock", () => {
    const lateBlock = block("b-night", "Evening review", "2026-09-21T21:00:00Z", "2026-09-21T22:00:00Z", "18:00 – 19:00")
    const lateWorker = spanned("w-night", "Evening reviewer", "2026-09-21T21:00:00Z", "2026-09-21T22:00:00Z", "18:00 – 19:00", { blockId: "b-night", sessionId: "s-night" })
    const { view } = mount({ ...draw, blocks: [lateBlock], workers: [lateWorker] })
    const outside = q(view, "[data-outside-hours]")
    expect(outside.textContent).toContain("Evening review")
    expect(outside.textContent).toContain("Evening reviewer")
    expect(outside.textContent).toContain("18:00 – 19:00")
    expect(q(view, "[data-hour-rail]").contains(outside)).toBe(false)
    expect(view.container.querySelector('[data-time-band][data-block="b-night"]')).toBeNull()
  })
  test("personal and Worker blocks share the hour rail; work without a planned block stays below it", () => {
    const { view } = mount(draw)
    const planned = q(view, '[data-lane="planned"]')
    expect(view.queryByText("You", { exact: true })).toBeNull()
    expect(view.queryByText("Workers", { exact: true })).toBeNull()
    expect(planned.querySelector('[data-member="b-day"]')).not.toBeNull()
    expect(planned.querySelector('[data-planned-worker="read-path"]')).not.toBeNull()
    expect(planned.querySelector('[data-planned-worker="intake"]')).not.toBeNull()
    expect(planned.textContent).toContain("Mine")
    expect(planned.textContent).toContain("Workers")
    expect(q(view, '[data-foot-group]').compareDocumentPosition(q(view, '[data-hour-rail]')) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy()
  })

  test("Needs you: a group per station, its name and icon; ↗ opens the worker beside with nothing pre-filled, and marks the row seen", async () => {
    const calls: { id: string; how: string; compose?: string }[] = []
    const { view, dispatched } = mount(withNeeds, "", { ...stage, openSession: (id, how, options) => calls.push({ id, how, ...(options === undefined ? {} : { compose: options.compose }) }) })
    const list = q(view, "[data-needs-you]")
    expect(within(list).getByRole("button", { name: /Needs you/ }).textContent).toContain("3")
    expect(qa(view, "[data-need-group]").map((group) => group.getAttribute("data-need-group"))).toEqual(["workers", "day"])
    const asks = q(view, '[data-need="worker:ask"]')
    expect(asks.textContent).toContain("Prototype the focus-group view")
    expect(asks.hasAttribute("data-blocked")).toBe(true)
    fireEvent.click(within(asks).getByRole("button", { name: "Talk to the worker" }))
    expect(calls).toEqual([{ id: "sess-4402", how: "beside" }])
    await waitFor(() => expect(dispatched).toContainEqual({ action: "seeNeeds", input: { ids: ["worker:ask"] } }))
  })

  test("a row whose ↗ is another station's page opens it through stage.openStation (2026-10-01)", () => {
    const opened: string[] = []
    const station = need("tidy:t", { station: WORKERS_STATION, title: "Workers holds 1 tidy row", word: "archive",
      hop: { lead: { label: "Open Workers", to: { kind: "station", stationId: "workers" }, compose: "" }, others: [{ label: "Ask Day about this", to: { kind: "day" }, compose: "About it" }] } })
    const { view } = mount({ ...draw, needsYou: { total: 1, newCount: 0, groups: [{ station: WORKERS_STATION, newCount: 0, rows: [station] }] } }, "", { ...stage, openStation: (id: string) => { opened.push(id) } } as RegionStage)
    fireEvent.click(within(q(view, '[data-need="tidy:t"]')).getByRole("button", { name: "Open Workers" }))
    expect(opened).toEqual(["workers"])
  })

  test("a row's own lead dispatches its act; its ⋯ holds its own entries, every agent — a gone one disabled saying why —, Talk to Day, then Snooze and Dismiss", async () => {
    const calls: { id: string; how: string; compose?: string }[] = []
    const { view, dispatched } = mount(withNeeds, "", { ...stage, openSession: (id, how, options) => calls.push({ id, how, ...(options === undefined ? {} : { compose: options.compose }) }) })
    const row = q(view, '[data-need="proposal:dp-1"]')
    fireEvent.click(within(row).getByRole("button", { name: "Take" }))
    await waitFor(() => expect(dispatched).toContainEqual({ action: "takeDayProposal", input: { id: "dp-1" } }))
    const start = q(view, '[data-need="start:b-loop:1"]')
    fireEvent.click(within(start).getByRole("button", { name: "More" }))
    expect(view.getByRole("menuitem", { name: "Talk to the worker" }).getAttribute("aria-disabled")).toBe("true")
    expect(view.getByRole("menuitem", { name: "Talk to the worker" }).getAttribute("title")).toBe("It has no session yet.")
    expect(view.getByRole("menuitem", { name: "Snooze · 1h" })).toBeTruthy()
    fireEvent.click(view.getByRole("menuitem", { name: "Ask Day about this" }))
    await waitFor(() => expect(dispatched).toContainEqual({ action: "talkToDayAbout", input: { text: "Start of \"Close the loop\" failed: no repository. " } }))
    await waitFor(() => expect(calls).toContainEqual({ id: "s-day", how: "tab", compose: "Start of \"Close the loop\" failed: no repository. " }))
    fireEvent.click(within(start).getByRole("button", { name: "More" }))
    fireEvent.click(view.getByRole("menuitem", { name: "Snooze · tomorrow 08:00" }))
    await waitFor(() => expect(dispatched).toContainEqual({ action: "snoozeNeed", input: { id: "start:b-loop:1", until: "morning" } }))
    fireEvent.click(within(q(view, '[data-need="worker:ask"]')).getByRole("button", { name: "More" }))
    expect(view.queryByRole("menuitem", { name: "Dismiss" })).toBeNull()
    expect(view.queryByRole("menuitem", { name: "Snooze · 1h" })).toBeNull()
  })

  test("the refusal audit: a blocked Tonight row's ⋯ runs it anyway, and a repository is attached in place through its choice", async () => {
    const tonight = need("tonight:later:l-bare:x", { title: "Tidy the notes", word: "Needs a repository", headline: "decide", target: "later:l-bare", isBlocked: true,
      menu: [{ label: "Attach a repository", action: "attach", subject: "l-bare", choice: { field: "repository", options: [{ value: "tend", label: "tend" }, { value: "michiadas", label: "michiadas" }] } }, { label: "Remove from Tonight", action: "untonight" }] })
    const blocked = need("tonight:ticket:t-13:y", { title: "Split the log", word: "Blocked by ONE-11", headline: "decide", target: "ticket:t-13", isBlocked: true,
      menu: [{ label: "Run tonight anyway", action: "tonightAnyway" }, { label: "Remove from Tonight", action: "untonight" }] })
    const { view, dispatched } = mount({ ...draw, needsYou: { total: 2, newCount: 0, groups: [{ station: DAY_STATION, rows: [tonight, blocked], newCount: 0 }] } })
    fireEvent.click(within(q(view, '[data-need="tonight:ticket:t-13:y"]')).getByRole("button", { name: "More" }))
    fireEvent.click(view.getByRole("menuitem", { name: "Run tonight anyway" }))
    await waitFor(() => expect(dispatched).toContainEqual({ action: "tonightAnyway", input: { id: "ticket:t-13" } }))
    fireEvent.click(within(q(view, '[data-need="tonight:later:l-bare:x"]')).getByRole("button", { name: "More" }))
    fireEvent.click(await view.findByRole("menuitemradio", { name: /michiadas/, hidden: true }))
    await waitFor(() => expect(dispatched).toContainEqual({ action: "attach", input: { id: "l-bare", repository: "michiadas" } }))
  })

  test("Take all stands in a group's ⋯ only, and presses every row's own lead in turn", async () => {
    const { view, dispatched } = mount(withNeeds)
    expect(within(q(view, "[data-needs-you]")).queryByRole("button", { name: /Take all/ })).toBeNull()
    expect(within(q(view, '[data-need-group="day"]')).queryByRole("button", { name: "More on Day" })).toBeNull()
    fireEvent.click(within(q(view, '[data-need-group="day"]')).getByRole("button", { name: "More on the Day group" }))
    fireEvent.click(view.getByRole("menuitem", { name: "Take all · 2" }))
    await waitFor(() => expect(dispatched.filter((each) => each.action !== "seeNeeds")).toEqual([
      { action: "takeDayProposal", input: { id: "dp-1" } },
      { action: "start", input: { id: "b-loop" } },
    ]))
  })

  test("DAY-05: Take of another station's action asks its confirmation, presses that station's own action as Brian, then tells Day; No presses nothing", async () => {
    const pressed: { station: string; action: string; input: object }[] = []
    const close = need("proposal:dp-9", { title: "Close pull request", word: "Action proposed", target: "dp-9", input: { pr: 7 },
      lead: { action: "close", label: "Take", icon: "check", elsewhere: { station: "prs", after: "tookAction", confirm: { field: "confirmed", question: "Pull Requests: Close pull request?" } } } })
    const { view, dispatched } = mount({ ...draw, needsYou: { total: 1, newCount: 0, groups: [{ station: DAY_STATION, rows: [close], newCount: 0 }] } }, "",
      { ...stage, dispatchStation: async (station: string, action: string, input: object) => { pressed.push({ station, action, input }); return {} } } as RegionStage)
    fireEvent.click(within(q(view, '[data-need="proposal:dp-9"]')).getByRole("button", { name: "Take" }))
    fireEvent.click(within(await view.findByRole("alertdialog")).getByRole("button", { name: "Cancel" }))
    await waitFor(() => expect(view.queryByRole("alertdialog")).toBeNull())
    expect(pressed).toEqual([])
    fireEvent.click(within(q(view, '[data-need="proposal:dp-9"]')).getByRole("button", { name: "Take" }))
    expect(within(await view.findByRole("alertdialog")).getByText("Pull Requests: Close pull request?")).toBeTruthy()
    fireEvent.click(within(view.getByRole("alertdialog")).getByRole("button", { name: "Confirm" }))
    await waitFor(() => expect(pressed).toEqual([{ station: "prs", action: "close", input: { id: "dp-9", pr: 7, confirmed: true } }]))
    await waitFor(() => expect(dispatched).toContainEqual({ action: "tookAction", input: { id: "dp-9" } }))
  })

  test("DAY-08: What the assistant may do opens with what it can do in plain words, then groups switched as one, each action behind its group's fold saying once how many of its list are on; a partly-on group's switch reads mixed; a held one says who holds it", async () => {
    const reach: DrawnReach = { canDo: ["Read your day, your Goals, Backlog and every worker's conversation"], groups: [
      { id: "stations", title: "Act in other stations", headline: "Press other stations' actions inside Tend without asking", held: "", on: 1, operations: ["actions.prs.mute", "actions.prs.refresh"], actions: [
        { operation: "actions.prs.mute", title: "Mute a pull request", station: "Pull Requests", isAllowed: false, held: "" },
        { operation: "actions.prs.refresh", title: "Refresh pull requests", station: "Pull Requests", isAllowed: true, held: "" },
        { operation: "actions.workers.replyToWorker", title: "Reply to a Worker", station: "Workers", isAllowed: false, held: "Granted by Workers" },
      ] },
      { id: "code", title: "Change a station's code", headline: "It lands only when you allow it", held: "Always", on: 1, operations: [], actions: [{ operation: "actions.workers.replaceStation", title: "Stage a station change", station: "Workers", isAllowed: true, held: "Always" }] },
    ] }
    const staged = settingsStage()
    const { view, dispatched, openThroughMenu } = mount({ ...draw, assistant: { isWired: true, proposals: [], reach } }, "", staged)
    openThroughMenu("settings", staged)
    fireEvent.click(view.getByRole("radio", { name: "Assistant" }))
    const picker = q(view, "[data-assistant-reach]")
    expect(picker.querySelector("[data-can-do]")?.textContent).toBe("Read your day, your Goals, Backlog and every worker's conversation")
    const stations = q(view, '[data-reach-group="stations"]')
    expect(within(stations).getByRole("button", { name: "1 of 3 on" })).toBeTruthy()
    expect(stations.textContent?.match(/\d+ of \d+|\d+ actions?/g)).toEqual(["1 of 3"])
    expect(within(stations).getByRole("switch", { name: "Act in other stations" }).getAttribute("aria-checked")).toBe("mixed")
    expect(picker.textContent).not.toMatch(/workerId|sessionId|Granted per/)
    expect(picker.querySelectorAll("[data-reach-action]")).toHaveLength(0)
    expect(within(q(view, '[data-reach-group="code"]')).queryByRole("switch")).toBeNull()
    expect(q(view, '[data-reach-group="code"] [data-held]').textContent).toBe("Always")
    fireEvent.click(within(picker).getByRole("switch", { name: "Act in other stations" }))
    await waitFor(() => expect(dispatched).toContainEqual({ action: "allowAssistant", input: { operations: ["actions.prs.mute", "actions.prs.refresh"], isAllowed: true } }))
    fireEvent.click(within(stations).getByRole("button", { name: "1 of 3 on" }))
    expect(stations.querySelectorAll("[data-reach-action]")).toHaveLength(3)
    expect(stations.querySelectorAll('[data-reach-action] [role="switch"][aria-checked="true"]')).toHaveLength(1)
    expect(q(view, '[data-reach-action="actions.workers.replyToWorker"] [data-held]').textContent).toBe("Granted by Workers")
    fireEvent.click(within(picker).getByRole("switch", { name: "Pull Requests · Mute a pull request" }))
    await waitFor(() => expect(dispatched).toContainEqual({ action: "allowAssistant", input: { operations: ["actions.prs.mute"], isAllowed: true } }))
  })

  test("DAY-09: Needs you says its count once — no new count, no counts per group, no New badge — and a row's decision is a glyph and its word; a row with none offers its hop the same way", () => {
    const { view } = mount(withNeeds)
    const plate = q(view, "[data-needs-you]")
    expect(within(plate).getByRole("button", { name: "Needs you 3" })).toBeTruthy()
    expect(plate.querySelector("[data-plate-facts]")).toBeNull()
    expect(qa(view, "[data-need-group-head] [data-count], [data-need-group-head] [data-facts]")).toHaveLength(0)
    expect(plate.textContent).not.toContain("New")
    const take = within(q(view, '[data-need="proposal:dp-1"]')).getByRole("button", { name: "Take" })
    expect([take.textContent, take.querySelector("svg") !== null]).toEqual(["Take", true])
    const talk = within(q(view, '[data-need="worker:ask"]')).getByRole("button", { name: "Talk to the worker" })
    expect([talk.textContent, talk.querySelector("svg") !== null]).toEqual(["Talk to the worker", true])
  })

  test("a group folds at six: + N more opens the rest in place", () => {
    const rows = Array.from({ length: 8 }, (_, index) => need(`r-${index}`, { title: `Row ${index}` }))
    const { view } = mount({ ...draw, needsYou: { total: 8, newCount: 0, groups: [{ station: DAY_STATION, rows, newCount: 0 }] } })
    expect(qa(view, "[data-need]")).toHaveLength(6)
    fireEvent.click(view.getByRole("button", { name: "+ 2 more" }))
    expect(qa(view, "[data-need]")).toHaveLength(8)
  })

  test("a scheduled AFK block starts its linked live period from the clock", async () => {
    const coffee = block("b-coffee", "Coffee break", "2026-09-21T17:00:00Z", "2026-09-21T17:20:00Z", "14:00 – 14:20", {
      purpose: "afk", chips: ["AFK"], word: "AFK", headline: "Planned 14:00 – 14:20", press: { action: "afk", label: "Start AFK", icon: "bolt" },
    })
    const { view, dispatched } = mount({ ...draw, blocks: [coffee], workers: [] })
    fireEvent.click(within(q(view, '[data-block="b-coffee"]')).getByRole("button", { name: "Start AFK" }))
    await waitFor(() => expect(dispatched).toContainEqual({ action: "afk", input: { id: "b-coffee" } }))
  })

  test("Day's command center finds pending Workers and cuts a timed block with the existing action", async () => {
    let mode: CommandCenterMode | undefined
    const opened: Array<[string, string]> = []
    const waiting: DayDrawLike = {
      ...draw,
      workers: draw.workers.map((row) => row.id === "read-path"
        ? { ...row, children: row.children.map((child) => child.id === "THE-4402" ? { ...child, sessionId: "sess-4402" } : child) }
        : row),
    }
    const { view, dispatched } = mount(waiting, "", { ...stage,
      openSession: (id, how) => opened.push([id, how]),
      openCommandCenter: (next) => { mode = next; return () => {} },
    })
    fireEvent.click(view.getByRole("button", { name: "Day commands" }))
    expect(mode?.title).toBe("Day")
    expect(mode!.search("").flatMap((section) => section.rows).map((row) => row.title)).toContain("Prototype the focus-group view")
    expect(mode!.search("Close the loop").flatMap((section) => section.rows).map((row) => row.title)).toContain("Close the loop")
    const needs = mode!.search("needs you").flatMap((section) => section.rows).find((row) => row.title === "Review what needs you")
    const next = needs?.onSelect()
    expect(next?.search("").flatMap((section) => section.rows).map((row) => row.title)).toContain("Prototype the focus-group view")
    next!.search("").flatMap((section) => section.rows).find((row) => row.title === "Prototype the focus-group view")!.onSelect()
    expect(opened).toEqual([["sess-4402", "beside"]])
    mode!.search("Review roadmap at 14:00").flatMap((section) => section.rows).find((row) => row.title.includes("Review roadmap"))!.onSelect()
    await waitFor(() => expect(dispatched).toContainEqual({ action: "cut", input: { name: "Review roadmap", start: utc("2026-09-21T17:00:00Z"), end: utc("2026-09-21T18:00:00Z") } }))
    const afk = mode!.search("AFK").flatMap((section) => section.rows).find((row) => row.title === "Start AFK")!.onSelect() as CommandCenterMode
    afk.search("Huddle with Jake").flatMap((section) => section.rows)[0]!.onSelect()
    await waitFor(() => expect(dispatched).toContainEqual({ action: "afk", input: { name: "Huddle with Jake" } }))
    const schedule = mode!.search("Schedule AFK").flatMap((section) => section.rows).find((row) => row.title === "Schedule AFK event")!.onSelect() as CommandCenterMode
    schedule.search("Coffee break at 14:00 for 20m").flatMap((section) => section.rows).find((row) => row.title === "Plan Coffee break")!.onSelect()
    await waitFor(() => expect(dispatched).toContainEqual({ action: "cut", input: { name: "Coffee break", start: utc("2026-09-21T17:00:00Z"), end: utc("2026-09-21T17:20:00Z"), purpose: "afk" } }))
  })

  test("⌘K reads Needs you: the one number, the rows grouped by station, and each row's ↗ landing where the row's own does", () => {
    let mode: CommandCenterMode | undefined
    const opened: { id: string; how: string }[] = []
    const { view } = mount(withNeeds, "", { ...stage, openSession: (id, how) => opened.push({ id, how }), openCommandCenter: (next) => { mode = next; return () => {} } })
    fireEvent.click(view.getByRole("button", { name: "Day commands" }))
    const review = mode!.search("").flatMap((section) => section.rows).find((row) => row.title === "Review what needs you")!
    expect(review.subtitle).toBe("3 waiting on you")
    const needs = review.onSelect() as CommandCenterMode
    expect(needs.search("").map((section) => section.label)).toEqual(["Workers", "Day"])
    needs.search("focus-group").flatMap((section) => section.rows)[0]!.onSelect()
    expect(opened).toEqual([{ id: "sess-4402", how: "beside" }])
  })

  test("Day commands include durable Goal and ticket suggestions in Needs you", () => {
    let mode: CommandCenterMode | undefined
    const shown: DayDrawLike = { ...draw, goalProposals: [
      { id: "gp-one", status: "pending", line: "Make Day useful", sourceBlock: "Review Day", target: { kind: "new" }, ticket: null },
      { id: "gp-two", status: "approved", line: "Better Day", sourceBlock: "Plan Day", attachedToBlock: true, ticket: { title: "Create a ticket", word: "suggested", tone: "none" } },
    ] }
    const { view } = mount(shown, "", { ...stage, openCommandCenter: (next) => { mode = next; return () => {} } })
    fireEvent.click(view.getByRole("button", { name: "Day commands" }))
    expect(mode!.search("").flatMap((section) => section.rows).map((row) => row.title)).toContain("Make Day useful")
    const needs = mode!.search("needs you").flatMap((section) => section.rows).find((row) => row.title === "Review what needs you")!.onSelect() as CommandCenterMode
    expect(needs.search("").flatMap((section) => section.rows).map((row) => row.title)).toEqual(expect.arrayContaining(["Make Day useful", "Create a ticket"]))
  })
})

describe("Later, under the timeline", () => {
  const plate = (view: ReturnType<typeof render>): HTMLElement => q(view, "[data-later]")
  const rowIn = (view: ReturnType<typeof render>, id: string): HTMLElement => q(view, `[data-later-row="${id}"]`)

  test("a plate under the rail, Later and its count, each row with its title, its chips and its word — no dialog", () => {
    const { view } = mount(draw)
    const lane = laneOf(view, "planned")
    expect(plate(view).textContent).toContain("Later3")
    expect(qa(view, "[data-later-row]").map((row) => row.getAttribute("data-later-row"))).toEqual(["l-storage", "l-4266", "l-layout"])
    expect(rowIn(view, "l-storage").textContent).toContain("Storage cleanup follow-ups")
    expect(rowIn(view, "l-storage").textContent).toContain("2 of 6")
    expect(rowIn(view, "l-4266").textContent).toContain("ONE-4266")
    expect(rowIn(view, "l-layout").textContent).toContain("parked 09:48")
    expect(rowIn(view, "l-layout").textContent).toContain("The source is down.")
    expect(lane.compareDocumentPosition(plate(view)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(view.queryAllByRole("dialog")).toHaveLength(0)
  })

  test("the plate's chevron folds the rows away and opens them again", () => {
    const { view } = mount(draw)
    fireEvent.click(plate(view).querySelector("button[aria-expanded]") as HTMLElement)
    expect(qa(view, "[data-later-row]")).toHaveLength(0)
    fireEvent.click(plate(view).querySelector("button[aria-expanded]") as HTMLElement)
    expect(qa(view, "[data-later-row]")).toHaveLength(3)
  })

  test("nothing in Later draws no plate", () => {
    const { view } = mount({ ...draw, later: [] })
    expect(view.container.querySelector("[data-later]")).toBeNull()
  })

  test("a row leads with Plan, a bare glyph that asks the daemon to plan it into today", () => {
    const { view, dispatched } = mount(draw)
    const lead = rowIn(view, "l-4266").querySelector('[data-lead] button[aria-label="Plan"]') as HTMLElement
    expect(lead.textContent).toBe("")
    fireEvent.click(lead)
    expect(dispatched).toEqual([{ action: "plan", input: { id: "l-4266" } }])
  })

  test("a row's ⋯ holds Park, Open the ticket and Drop; Open opens the ticket where its source keeps it and asks the daemon nothing", () => {
    const { view, dispatched } = mount(draw)
    fireEvent.click(rowIn(view, "l-4266").querySelector('button[aria-label="More"]') as HTMLElement)
    expect(view.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Park", "Open the ticket", "Drop"])
    fireEvent.click(view.getByRole("menuitem", { name: "Open the ticket" }))
    expect(opened).toEqual(["https://tracker.example/ONE-4266"])
    expect(dispatched).toEqual([])
    fireEvent.click(rowIn(view, "l-layout").querySelector('button[aria-label="More"]') as HTMLElement)
    fireEvent.click(view.getByRole("menuitem", { name: "File as a ticket" }))
    expect(dispatched).toEqual([{ action: "file", input: { id: "l-layout" } }])
  })

  test("what the daemon refused of a row is said in place, under the plate", async () => {
    const { view } = mount(draw, "There is no empty time left today to plan Retire Planner into.")
    fireEvent.click(rowIn(view, "l-4266").querySelector('[data-lead] button[aria-label="Plan"]') as HTMLElement)
    const refusal = await view.findByText("There is no empty time left today to plan Retire Planner into.")
    expect(rowIn(view, "l-4266").contains(refusal)).toBe(true)
  })
})

describe("Log, the record (A10)", () => {
  const plate = (view: ReturnType<typeof render>): HTMLElement => q(view, "[data-log]")
  const open = (view: ReturnType<typeof render>) => fireEvent.click(plate(view).querySelector("button[aria-expanded]") as HTMLElement)
  const lineIn = (view: ReturnType<typeof render>, key: string): HTMLElement => q(view, `[data-log-line="${key}"]`)

  test("a report line opens its durable draft in place and saves edits separately from Apply", async () => {
    const report: ReportDraft = {
      id: "report-one", day: "2026-09-21", revision: 1, createdAt: NOW, updatedAt: NOW,
      latestRunKey: "wrap-up:2026-09-21", sweepSessionId: "sweep-one", recap: "Day moved forward.", changes: [],
      sources: { workerFeed: { status: "fresh", at: NOW }, backlog: { source: "Tracker · ONE", publishedAt: NOW } },
    }
    const line = { key: "report-line", timeLabel: "16:00", what: "report · Day", settlement: "" as const, menu: [{ label: "Open report", action: "showReport", opens: { kind: "report" as const, id: report.id } }] }
    const shown: DayDrawLike = { ...draw, log: { ...draw.log, count: 1, lines: [line] } }
		const { view, dispatched } = mount(shown, "", stage, undefined, report)
    open(view)
    fireEvent.click(lineIn(view, "report-line"))
    await waitFor(() => expect(q(view, `[data-report-draft="${report.id}"]`)).not.toBeNull())
    expect(dispatched[0]).toEqual({ action: "showReport", input: { id: report.id } })
		expect((view.getByRole("button", { name: "Apply" }) as HTMLButtonElement).disabled).toBe(true)
		fireEvent.input(view.getByLabelText("Report recap"), { target: { value: "Edited recap." } })
		expect((view.getByRole("button", { name: "Apply" }) as HTMLButtonElement).disabled).toBe(true)
    expect(view.getByRole("button", { name: "Discard changes" })).toBeTruthy()
    fireEvent.click(view.getByRole("button", { name: "Save draft" }))
    await waitFor(() => expect(dispatched).toContainEqual({ action: "editReportDraft", input: { id: report.id, expectedRevision: report.revision, recap: "Edited recap.", changes: [] } }))
    expect(view.getByRole("button", { name: "Close report" })).toBeTruthy()
  })

  test("a plate beside Later, Log and today's count, folded: its lead is the Open glyph and the list stands only once it is pressed", () => {
    const { view } = mount(draw)
    expect(plate(view).textContent).toContain("Log4")
    expect(plate(view).compareDocumentPosition(q(view, "[data-later]")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const lead = plate(view).querySelector("button[aria-expanded]") as HTMLElement
    expect(lead.getAttribute("aria-expanded")).toBe("false")
    expect(qa(view, "[data-log-line]")).toHaveLength(0)
    open(view)
    expect(lead.getAttribute("aria-expanded")).toBe("true")
    expect(view.queryAllByRole("dialog")).toHaveLength(0)
  })

  test("opened in place, it reads one list `time · what`, oldest first, with direct open instead of a menu of one", () => {
    const { view } = mount(draw)
    open(view)
    expect(qa(view, "[data-log-line]").map((line) => [line.querySelector("[data-time]")!.textContent, line.querySelector("[data-what]")!.textContent])).toEqual([
      ["09:05", "north agreed · Tend · One working station flow, end to end."],
      ["09:48", "parked · Retire Planner"],
      ["10:00", "block moved · Close the loop · 13:00 – 15:00"],
      ["10:05", "block dropped · Gone for good"],
    ])
    for (const line of qa(view, "[data-log-line]")) {
      expect(line.querySelector("[data-lead]")).toBeNull()
      expect([...line.querySelectorAll("button")].map((button) => button.getAttribute("aria-label"))).toEqual([])
    }
  })

  test("filters without any possible entries stay hidden until doubled work populates them", () => {
    const { view } = mount(draw)
    open(view)
    expect(within(plate(view)).queryByRole("radiogroup", { name: "Filter the log" })).toBeNull()
    expect(qa(view, "[data-log-line]")).toHaveLength(4)
  })

  test("Log hides when no date has lines, but stays available to browse earlier history", () => {
    const empty = { ...draw.log, count: 0, lines: [], earlier: { day: "", label: "Earlier day", reason: "No earlier entries." } }
    expect(mount({ ...draw, log: empty }).view.container.querySelector("[data-log]")).toBeNull()
    cleanup()
    expect(mount({ ...draw, log: { ...empty, earlier: { day: "2026-09-20", label: "Earlier day · Sun 20 Sep" } } }).view.container.querySelector("[data-log]")).not.toBeNull()
  })

  test("the days behind today are one press away: the day it shows between the two presses, the earlier one asking the daemon for that day", () => {
    const sunday: DrawnLog = { ...draw.log, day: "2026-09-20", dayLabel: "Sun 20 Sep", lines: [], earlier: { day: "", label: "Earlier day", reason: "None earlier" }, later: { day: "2026-09-21", label: "Later day · Mon 21 Sep" } }
    const { view, dispatched } = mount(draw, "", stage, sunday)
    open(view)
    expect(q(view, "[data-log-day]").textContent).toBe("Mon 21 Sep")
    const later = plate(view).querySelector('button[aria-label="Later day"]') as HTMLButtonElement
    expect(later.disabled).toBe(true)
    fireEvent.click(plate(view).querySelector('button[aria-label="Earlier day · Sun 20 Sep"]') as HTMLElement)
    expect(dispatched).toEqual([{ action: "showLogDay", input: { day: "2026-09-20" } }])
    return waitFor(() => expect(q(view, "[data-log-day]").textContent).toBe("Sun 20 Sep"))
  })

  test("a click or Enter on a Log line opens its reference directly", () => {
    const { view, dispatched } = mount(draw)
    open(view)
    fireEvent.click(lineIn(view, "3").querySelector("[data-what]") as HTMLElement)
    expect(q(view, '[data-block="b-loop"] [data-selected]')).not.toBeNull()
    fireEvent.keyDown(lineIn(view, "2"), { key: "Enter" })
    expect(q(view, '[data-later-row="l-4266"] [data-selected]')).not.toBeNull()
    expect(dispatched).toEqual([])
  })

  test("a Log line whose reference is gone has no open action and shows the reason", () => {
    const { view } = mount(draw)
    open(view)
    expect(lineIn(view, "4").getAttribute("aria-disabled")).toBe("true")
    expect(lineIn(view, "4").getAttribute("title")).toBe("It is no longer in the day or in Later.")
  })
})

describe("a click selects; P parks and L moves to Later", () => {
  const rowIn = (view: ReturnType<typeof render>, id: string): HTMLElement => q(view, `[data-later-row="${id}"]`)
  const key = (letter: string, over: object = {}) => fireEvent.keyDown(document.body, { key: letter, ...over })

  test("a click on a block selects it and dispatches nothing; P then parks it, L moves it to Later", () => {
    const { view, dispatched } = mount(draw)
    fireEvent.click(q(view, '[data-block="b-day"] [data-hand]'))
    expect(q(view, '[data-block="b-day"] [data-selected]')).not.toBeNull()
    expect(dispatched).toEqual([])
    key("p")
    key("L")
    expect(dispatched).toEqual([{ action: "park", input: { id: "b-day" } }, { action: "later", input: { id: "b-day" } }])
  })

  test("a click on a row of Later selects it; P parks it again, and L asks nothing — it is already there", () => {
    const { view, dispatched } = mount(draw)
    fireEvent.click(rowIn(view, "l-4266").firstElementChild as HTMLElement)
    expect(q(view, '[data-later-row="l-4266"] [data-selected]')).not.toBeNull()
    key("l")
    key("p")
    expect(dispatched).toEqual([{ action: "park", input: { id: "l-4266" } }])
  })

  test("with nothing selected, or in a field, or with ⌘ held, P and L do nothing", () => {
    const { view, dispatched } = mount(draw)
    key("p")
    fireEvent.click(q(view, '[data-block="b-day"] [data-hand]'))
    key("p", { metaKey: true })
    draftByDrag(view)
    fireEvent.keyDown(view.getByLabelText("Name the block"), { key: "p" })
    expect(dispatched).toEqual([])
  })
})

const draftByDrag = (view: ReturnType<typeof render>) => {
  fireEvent.pointerDown(laneOf(view, "planned"), { button: 0, clientY: 2.5 * 64, pointerId: 1 })
  fireEvent.pointerMove(window, { clientY: 3.5 * 64 })
  fireEvent.pointerUp(window, {})
}

describe("cutting a block by hand", () => {
  const plusOf = (view: ReturnType<typeof render>): HTMLButtonElement => q(view, '[data-lane-head="planned"] button[aria-label="Plan a block"]') as HTMLButtonElement
  const fieldOf = (view: ReturnType<typeof render>): HTMLInputElement => q(view, '[data-draft] input[aria-label="Name the block"]') as HTMLInputElement
  const hour = 64
  const HALF_PAST_ELEVEN = utc("2026-09-21T14:30:00Z")

  test("Plan a block opens an editable time dialog at the first empty hour", () => {
    const { view } = mount(draw)
    fireEvent.click(plusOf(view))
    expect(view.getByRole("dialog", { name: "Plan time" })).toBeTruthy()
    expect(view.getByLabelText("Starts")).toBeTruthy()
    expect(view.getByLabelText("Ends")).toBeTruthy()
  })

  const matchesOf = (view: ReturnType<typeof render>): string[][] => qa(view, "[data-draft] [data-match]").map((row) => [row.querySelector("[data-match-lead]")?.textContent ?? "", row.querySelector("[data-match-title]")?.textContent ?? "", row.getAttribute("aria-selected") ?? ""])

  test("↵ with nothing selected cuts the block with his own words, where it was drafted", () => {
    const { view, dispatched } = mount(draw)
    draftByDrag(view)
    fireEvent.input(fieldOf(view), { target: { value: "ONE-10" } })
    fireEvent.keyDown(fieldOf(view), { key: "Enter" })
    expect(dispatched).toEqual([{ action: "cut", input: { start: HALF_PAST_ELEVEN, end: HALF_PAST_ELEVEN + 3_600_000, name: "ONE-10" } }])
    expect(view.container.querySelector("[data-draft]")).toBeNull()
  })

  test("as he types, the published items that match list under the name: the key and the title, a project led by what it was published as; nothing typed lists nothing", () => {
    const { view } = mount(draw)
    draftByDrag(view)
    expect(view.container.querySelector("[data-draft] [data-matches]")).toBeNull()
    fireEvent.input(fieldOf(view), { target: { value: "d" } })
    expect(q(view, "[data-draft] [data-matches]").getAttribute("role")).toBe("listbox")
    expect(matchesOf(view)).toEqual([
      ["ONE-11", "Decode the board stream", "false"],
      ["Project · Tracker · ONE", "Bring the Day station to life", "false"],
      ["ONE-10", "Wire the day cut", "false"],
    ])
    fireEvent.input(fieldOf(view), { target: { value: "nothing like it" } })
    expect(view.container.querySelector("[data-draft] [data-matches]")).toBeNull()
  })

  test("↓ and ↑ move through the matches and back to his own words; ↵ cuts the block named by the one selected", () => {
    const { view, dispatched } = mount(draw)
    draftByDrag(view)
    fireEvent.input(fieldOf(view), { target: { value: "day" } })
    fireEvent.keyDown(fieldOf(view), { key: "ArrowDown" })
    fireEvent.keyDown(fieldOf(view), { key: "ArrowDown" })
    expect(matchesOf(view).map(([, , selected]) => selected)).toEqual(["false", "true"])
    fireEvent.keyDown(fieldOf(view), { key: "ArrowDown" })
    fireEvent.keyDown(fieldOf(view), { key: "ArrowUp" })
    fireEvent.keyDown(fieldOf(view), { key: "ArrowUp" })
    fireEvent.keyDown(fieldOf(view), { key: "ArrowUp" })
    expect(matchesOf(view).map(([, , selected]) => selected)).toEqual(["false", "false"])
    fireEvent.keyDown(fieldOf(view), { key: "ArrowDown" })
    fireEvent.keyDown(fieldOf(view), { key: "Enter" })
    expect(dispatched).toEqual([{ action: "cut", input: { start: HALF_PAST_ELEVEN, end: HALF_PAST_ELEVEN + 3_600_000, name: "day", item: { kind: "project", id: "p-day" } } }])
    expect(view.container.querySelector("[data-draft]")).toBeNull()
  })

  test("a click on a match only selects it, and the name keeps its focus; typing again lets it go", () => {
    const { view, dispatched } = mount(draw)
    draftByDrag(view)
    fireEvent.input(fieldOf(view), { target: { value: "wire" } })
    const row = q(view, "[data-draft] [data-match]")
    expect(fireEvent.mouseDown(row)).toBe(false)
    fireEvent.click(row)
    expect(matchesOf(view)).toEqual([["ONE-10", "Wire the day cut", "true"]])
    expect(dispatched).toEqual([])
    fireEvent.input(fieldOf(view), { target: { value: "wire the" } })
    expect(matchesOf(view)).toEqual([["ONE-10", "Wire the day cut", "false"]])
  })

  test("↵ with no name cuts nothing; esc, or leaving the field, takes the draft away", () => {
    const { view, dispatched } = mount(draw)
    draftByDrag(view)
    fireEvent.input(fieldOf(view), { target: { value: "   " } })
    fireEvent.keyDown(fieldOf(view), { key: "Enter" })
    expect(view.container.querySelector("[data-draft]")).not.toBeNull()
    fireEvent.keyDown(fieldOf(view), { key: "Escape" })
    expect(view.container.querySelector("[data-draft]")).toBeNull()
    draftByDrag(view)
    fireEvent.blur(fieldOf(view))
    expect(view.container.querySelector("[data-draft]")).toBeNull()
    expect(dispatched).toEqual([])
  })

  test("a drag across empty time drafts the block from where it started to where it was dropped, to the quarter hour", () => {
    const { view, dispatched } = mount(draw)
    fireEvent.pointerDown(laneOf(view, "planned"), { button: 0, clientY: 3 * hour + 2, pointerId: 1 })
    fireEvent.pointerMove(window, { clientY: 3.75 * hour - 3 })
    const draft = laneOf(view, "planned").querySelector("[data-draft]") as HTMLElement
    expect(draft.textContent).toContain("12:00 – 12:45")
    fireEvent.pointerUp(window, {})
    expect([draft.style.top, draft.style.height]).toEqual([`${3 * hour}px`, `${0.75 * hour}px`])
    fireEvent.input(fieldOf(view), { target: { value: "Close the loop" } })
    fireEvent.keyDown(fieldOf(view), { key: "Enter" })
    expect(dispatched).toEqual([{ action: "cut", input: { start: utc("2026-09-21T15:00:00Z"), end: utc("2026-09-21T15:45:00Z"), name: "Close the loop" } }])
  })

  test("a drag stops at the block after the empty time it started in", () => {
    const { view } = mount(draw)
    fireEvent.pointerDown(laneOf(view, "planned"), { button: 0, clientY: 3 * hour, pointerId: 1 })
    fireEvent.pointerMove(window, { clientY: 6 * hour })
    fireEvent.pointerUp(window, {})
    expect(q(view, "[data-draft]").textContent).toContain("12:00 – 13:00")
  })

  test("a click on empty time only selects: nothing is drafted and nothing dispatched", () => {
    const { view, dispatched } = mount(draw)
    fireEvent.pointerDown(laneOf(view, "planned"), { button: 0, clientY: 3 * hour, pointerId: 1 })
    fireEvent.pointerUp(window, {})
    fireEvent.click(laneOf(view, "planned"))
    expect(view.container.querySelector("[data-draft]")).toBeNull()
    expect(dispatched).toEqual([])
  })

  test("a drag that starts on a block cuts nothing", () => {
    const { view } = mount(draw)
    fireEvent.pointerDown(q(view, '[data-block="b-loop"] [data-hand]'), { button: 0, clientY: 4.5 * hour, pointerId: 1 })
    fireEvent.pointerMove(window, { clientY: 7 * hour })
    fireEvent.pointerUp(window, {})
    expect(view.container.querySelector("[data-draft]")).toBeNull()
  })

  test("with no empty time left in the day, + is disabled and says why", () => {
    const { view } = mount({ ...draw, day: { ...draw.day, now: utc("2026-09-21T19:50:00Z"), nowLabel: "16:50" } })
    expect(plusOf(view).disabled).toBe(true)
  })

  test("on a bare day the dashed span is empty time too: a drag across it drafts a block and the span steps aside", () => {
    const { view } = mount({ ...draw, blocks: [], workers: [] })
    const bare = 48
    fireEvent.pointerDown(q(view, "[data-empty-span]"), { button: 0, clientY: 2 * bare, pointerId: 1 })
    fireEvent.pointerMove(window, { clientY: 4 * bare })
    fireEvent.pointerUp(window, {})
    expect(q(view, "[data-draft]").textContent).toContain("11:00 – 13:00")
    expect(view.container.querySelector("[data-empty-span]")).toBeNull()
  })
})

describe("carrying a block by hand", () => {
  const hour = 64
  const at = (time: string): number => utc(`2026-09-21T${time}:00-03:00`)
  const carry = (view: ReturnType<typeof render>, from: HTMLElement, fromY: number, toY: number) => {
    fireEvent.pointerDown(from, { button: 0, clientY: fromY, pointerId: 1 })
    fireEvent.pointerMove(window, { clientY: toY })
  }

  test("a drag on a block carries it whole: while carried it stands where it would land, on the quarter hour; dropped, it asks the daemon to move it there", () => {
    const { view, dispatched } = mount(draw)
    carry(view, q(view, '[data-block="b-loop"] [data-hand]'), 4.5 * hour, 5.5 * hour + 5)
    const carried = q(view, '[data-carry="b-loop"]')
    expect([carried.style.top, carried.style.height]).toEqual([`${5 * hour}px`, `${2 * hour}px`])
    expect(carried.textContent).toContain("14:00 – 16:00")
    expect(dispatched).toEqual([])
    fireEvent.pointerUp(window, {})
    expect(dispatched).toEqual([{ action: "arrange", input: { id: "b-loop", start: at("14:00"), end: at("16:00") } }])
    expect(view.container.querySelector("[data-carry]")).toBeNull()
    expect(view.container.querySelector("[data-draft]")).toBeNull()
  })

  test("a block carried is held to the rail, its length kept", () => {
    const { view, dispatched } = mount(draw)
    carry(view, q(view, '[data-block="b-loop"] [data-hand]'), 4.5 * hour, 9 * hour)
    fireEvent.pointerUp(window, {})
    expect(dispatched).toEqual([{ action: "arrange", input: { id: "b-loop", start: at("15:00"), end: at("17:00") } }])
  })

  test("a block's edge carries that edge alone, to the quarter hour", () => {
    const { view, dispatched } = mount(draw)
    carry(view, q(view, '[data-block="b-loop"] [data-edge="end"]'), 6 * hour, 7 * hour - 10)
    expect(q(view, '[data-carry="b-loop"]').textContent).toContain("13:00 – 15:45")
    fireEvent.pointerUp(window, {})
    carry(view, q(view, '[data-block="b-loop"] [data-edge="start"]'), 4 * hour, 3.25 * hour)
    fireEvent.pointerUp(window, {})
    expect(dispatched).toEqual([
      { action: "arrange", input: { id: "b-loop", start: at("13:00"), end: at("15:45") } },
      { action: "arrange", input: { id: "b-loop", start: at("12:15"), end: at("15:00") } },
    ])
  })

  test("a press on a block that does not move is a click: it only selects, and nothing is dispatched", () => {
    const { view, dispatched } = mount(draw)
    fireEvent.pointerDown(q(view, '[data-block="b-loop"] [data-hand]'), { button: 0, clientY: 4.5 * hour, pointerId: 1 })
    fireEvent.pointerMove(window, { clientY: 4.5 * hour + 2 })
    fireEvent.pointerUp(window, {})
    fireEvent.click(q(view, '[data-block="b-loop"] [data-hand]'))
    expect(view.container.querySelector("[data-carry]")).toBeNull()
    expect(dispatched).toEqual([])
  })

  test("a block dropped where it stood asks for nothing", () => {
    const { view, dispatched } = mount(draw)
    carry(view, q(view, '[data-block="b-loop"] [data-hand]'), 4.5 * hour, 4.5 * hour + 5)
    fireEvent.pointerUp(window, {})
    expect(dispatched).toEqual([])
  })

  test("a press on a block's own glyph presses it and carries nothing", () => {
    const { view, dispatched } = mount(draw)
    const lead = q(view, '[data-block="b-day"] [data-lead] button[aria-label="Park"]')
    fireEvent.pointerDown(lead, { button: 0, clientY: 10, pointerId: 1 })
    fireEvent.pointerMove(window, { clientY: 2 * hour })
    fireEvent.pointerUp(window, {})
    expect(view.container.querySelector("[data-carry]")).toBeNull()
    expect(dispatched).toEqual([])
  })

  test("what the daemon refused is said in place, and the block stays where it stood", () => {
    const { view } = mount(draw, "Close the loop would end at 18:00, off the rail: a drag moves an edge only where the rail shows it (09:00 – 17:00).")
    carry(view, q(view, '[data-block="b-loop"] [data-hand]'), 4.5 * hour, 5.5 * hour)
    fireEvent.pointerUp(window, {})
    return new Promise<void>((done) => setTimeout(() => {
      expect(view.getByRole("alert").textContent).toBe("Close the loop would end at 18:00, off the rail: a drag moves an edge only where the rail shows it (09:00 – 17:00).")
      expect(q(view, '[data-block="b-loop"]').style.top).toBe(`${4 * hour}px`)
      done()
    }))
  })

  test("an edge the rail does not show has nothing to carry it by", () => {
    const late = block("b-late", "Past the rail", "2026-09-21T19:00:00Z", "2026-09-21T21:00:00Z", "16:00 – 18:00", { headline: "Not started" })
    const { view } = mount({ ...draw, blocks: [late] })
    expect(q(view, '[data-block="b-late"] [data-edge="start"]')).not.toBeNull()
    expect(q(view, '[data-block="b-late"] [data-edge="end"]')).toBeNull()
  })
})

describe("blocks over the same time", () => {
  const hour = 64
  const at = (time: string): number => utc(`2026-09-21T${time}:00-03:00`)
  const wire = block("b-wire", "Wire the cut into the day", "2026-09-21T17:30:00Z", "2026-09-21T18:30:00Z", "14:30 – 15:30", { chips: ["ONE-10"], headline: "Not started" })
  const folded: DayDrawLike = { ...draw, blocks: [...draw.blocks, wire] }

  test("fold into one band over the time of them all, a head that counts them, each block a row inside it with its own span", () => {
    const { view } = mount(folded)
    const group = q(view, '[data-group="group:b-loop"]')
    expect([group.style.top, group.style.height]).toEqual([`${4 * hour}px`, `${2.5 * hour}px`])
    expect(group.getAttribute("data-time-band")).toBe("")
    const rows = [...group.querySelectorAll<HTMLElement>("[data-depth]")]
    expect(rows.map((row) => row.getAttribute("data-depth"))).toEqual(["0", "1", "1"])
    expect(rows[0]!.textContent).toContain("2 blocks")
    expect(rows[0]!.textContent).toContain("13:00 – 15:30")
    expect(rows[1]!.textContent).toContain("Close the loop")
    expect(rows[1]!.textContent).toContain("13:00 – 15:00")
    expect(rows[2]!.textContent).toContain("Wire the cut into the day")
    expect(rows[2]!.textContent).toContain("14:30 – 15:30")
    expect(view.container.querySelector('[data-time-band][data-block="b-loop"]')).toBeNull()
    expect(q(view, '[data-member="b-loop"]')).not.toBeNull()
    expect(q(view, '[data-block="b-day"]')).not.toBeNull()
  })

  test("a block's tickets stand under it inside the group, one level deeper", () => {
    const early = block("b-early", "Early start", "2026-09-21T13:00:00Z", "2026-09-21T14:00:00Z", "10:00 – 11:00", { headline: "In progress" })
    const { view } = mount({ ...draw, blocks: [...draw.blocks, early] })
    const group = q(view, '[data-group="group:b-day"]')
    expect([...q(view, '[data-member="b-day"]').querySelectorAll("[data-depth]")].map((row) => row.getAttribute("data-depth"))).toEqual(["1", "2", "2"])
    expect(group.querySelector('[data-member="b-early"]')).not.toBeNull()
  })

  test("a block dragged out of the group asks the daemon to move it; the group is drawn from where the blocks stand", () => {
    const { view, dispatched } = mount(folded)
    carry(view, q(view, '[data-member="b-wire"] [data-hand]'), 5.75 * hour, 7.75 * hour)
    expect(q(view, '[data-carry="b-wire"]').textContent).toContain("16:00 – 17:00")
    fireEvent.pointerUp(window, {})
    expect(dispatched).toEqual([{ action: "arrange", input: { id: "b-wire", start: at("16:00"), end: at("17:00") } }])
  })

  test("each block in the group carries its own two edges; the band over them has none of its own", () => {
    const { view } = mount(folded)
    const group = q(view, '[data-group="group:b-loop"]')
    expect([...group.querySelectorAll("[data-edge]")].map((edge) => `${edge.closest("[data-member]")?.getAttribute("data-member")}:${edge.getAttribute("data-edge")}`)).toEqual(["b-loop:start", "b-loop:end", "b-wire:start", "b-wire:end"])
  })

  test("a block's edge in the group moves by the pointer's travel, to the quarter hour; dropped, it asks the daemon for its two instants", () => {
    const { view, dispatched } = mount(folded)
    carry(view, q(view, '[data-member="b-wire"] [data-edge="end"]'), hour, 1.75 * hour + 5)
    const carried = q(view, '[data-carry="b-wire"]')
    expect(carried.textContent).toContain("14:30 – 16:15")
    expect([carried.style.top, carried.style.height]).toEqual([`${5.5 * hour}px`, `${1.75 * hour}px`])
    fireEvent.pointerUp(window, {})
    expect(dispatched).toEqual([{ action: "arrange", input: { id: "b-wire", start: at("14:30"), end: at("16:15") } }])
  })

  test("a block's edge in the group keeps it a quarter hour and on the rail", () => {
    const { view, dispatched } = mount(folded)
    carry(view, q(view, '[data-member="b-wire"] [data-edge="start"]'), hour, 3 * hour)
    fireEvent.pointerUp(window, {})
    carry(view, q(view, '[data-member="b-loop"] [data-edge="end"]'), hour, 5 * hour)
    fireEvent.pointerUp(window, {})
    expect(dispatched).toEqual([
      { action: "arrange", input: { id: "b-wire", start: at("15:15"), end: at("15:30") } },
      { action: "arrange", input: { id: "b-loop", start: at("13:00"), end: at("17:00") } },
    ])
  })

  test("a resize that leaves the other block's time leaves the group when the daemon draws it apart", () => {
    const { view, dispatched } = mount(folded)
    carry(view, q(view, '[data-member="b-wire"] [data-edge="start"]'), hour, 1.5 * hour)
    fireEvent.pointerUp(window, {})
    expect(dispatched).toEqual([{ action: "arrange", input: { id: "b-wire", start: at("15:00"), end: at("15:30") } }])
    view.unmount()
    const apart = mount({ ...draw, blocks: [...draw.blocks, { ...wire, span: { start: at("15:00"), end: at("15:30") } }] }).view
    expect(apart.container.querySelector('[data-group="group:b-loop"]')).toBeNull()
    expect(q(apart, '[data-time-band][data-block="b-wire"]')).not.toBeNull()
  })

  test("an edge of a grouped block the rail does not show has nothing to carry it by", () => {
    const late = block("b-late", "Past the rail", "2026-09-21T19:00:00Z", "2026-09-21T21:00:00Z", "16:00 – 18:00", { headline: "Not started" })
    const { view } = mount({ ...folded, blocks: [...draw.blocks, { ...wire, span: { start: at("16:00"), end: at("17:00") } }, late] })
    expect([...q(view, '[data-member="b-late"]').querySelectorAll("[data-edge]")].map((edge) => edge.getAttribute("data-edge"))).toEqual(["start"])
  })

  const carry = (view: ReturnType<typeof render>, from: HTMLElement, fromY: number, toY: number) => {
    fireEvent.pointerDown(from, { button: 0, clientY: fromY, pointerId: 1 })
    fireEvent.pointerMove(window, { clientY: toY })
  }
})

describe("a short block", () => {
  test("a block too short for two lines stands on one — its title, then its state — at its true height", () => {
    const short = block("b-wire", "Wire the cut into the day", "2026-09-21T14:30:00Z", "2026-09-21T15:00:00Z", "11:30 – 12:00", { chips: ["ONE-10"], headline: "Not started", word: "flexible" })
    const { view } = mount({ ...draw, blocks: [short], workers: [] })
    const band = q(view, '[data-block="b-wire"]')
    expect(band.style.height).toBe("32px")
    expect(band.className.split(" ")).not.toContain("min-h-fit")
    expect(band.querySelector("[data-hand]")).toBeNull()
    expect(band.textContent).toContain("Wire the cut into the day")
    expect(band.textContent).toContain("flexible · Not started")
    expect(band.textContent).toContain("11:30 – 12:00")
  })

  test("a block of three quarters holds its two lines", () => {
    const three = block("b-wire", "Wire the cut into the day", "2026-09-21T14:30:00Z", "2026-09-21T15:15:00Z", "11:30 – 12:15", { headline: "Not started" })
    const { view } = mount({ ...draw, blocks: [three] })
    expect(q(view, '[data-block="b-wire"] [data-hand]').textContent).toBe("Not started")
  })
})

describe("the first-run empty day", () => {
  test("bare lanes with a + on mine, the now-line, and a dashed span from now to the day's end, its hours closer while nothing stands on it, offering Connect a calendar while none is chosen (DAY-09)", () => {
    const { view } = mount({ ...draw, blocks: [], workers: [] })
    expect(qa(view, "[data-now-line]")).toHaveLength(1)
    expect(q(view, '[data-lane-head="planned"]').querySelector('button[aria-label="Plan a block"]')).not.toBeNull()
    const empty = laneOf(view, "planned").querySelector("[data-empty-span]") as HTMLElement
    expect(empty.getAttribute("data-time-band")).toBe("")
    expect(empty.className).toContain("border-dashed")
    expect(empty.style.top).toBe("57.6px")
    expect(empty.style.height).toBe("326.4px")
    expect(empty.textContent).toBe("Connect a calendar")
    expect(view.container.querySelector("[data-foot-group]")).toBeNull()
  })

  test("before the first draw the page waits, drawing no lane", () => {
    const { view } = mount(null)
    expect(view.container.querySelector("[aria-busy='true']")).not.toBeNull()
    expect(view.container.querySelector("[data-hour-rail]")).toBeNull()
  })
})

describe("⌘Z and ⌘⇧Z", () => {
  const moved = { key: `act:${NOW}`, words: "moved Close the loop to 14:00", reason: "", press: { action: "undo", label: "Undo", icon: "chevron_l" as const } }

  test("⌘Z asks the daemon to undo and ⌘⇧Z to redo; ctrl stands in for ⌘ off a Mac", () => {
    const { dispatched } = mount(draw)
    fireEvent.keyDown(document.body, { key: "z", metaKey: true })
    fireEvent.keyDown(document.body, { key: "z", metaKey: true, shiftKey: true })
    fireEvent.keyDown(document.body, { key: "Z", ctrlKey: true, shiftKey: true })
    expect(dispatched).toEqual([{ action: "undo", input: {} }, { action: "redo", input: {} }, { action: "redo", input: {} }])
  })

  test("an undo that asks first — a retrospective's Take — undoes only once Brian confirms, saying so to the daemon; Cancel asks nothing", async () => {
    const { view, dispatched } = mount({ ...draw, corner: { ...moved, words: "Take · retrospective on Workers" }, undoAsks: "Undo the retrospective on Workers? The Retrospective stops its worker and archives the run." })
    fireEvent.keyDown(document.body, { key: "z", metaKey: true })
    fireEvent.click(within(await view.findByRole("alertdialog")).getByRole("button", { name: "Cancel" }))
    await waitFor(() => expect(view.queryByRole("alertdialog")).toBeNull())
    expect(dispatched).toEqual([])
    fireEvent.click(view.getByRole("button", { name: "Undo" }))
    expect(within(await view.findByRole("alertdialog")).getByText("Undo the retrospective on Workers? The Retrospective stops its worker and archives the run.")).toBeTruthy()
    fireEvent.click(within(view.getByRole("alertdialog")).getByRole("button", { name: "Undo" }))
    await waitFor(() => expect(dispatched).toEqual([{ action: "undo", input: { confirmed: true } }]))
  })

  test("in a field, ⌘Z is the field's own: the name being typed, a north being written", () => {
    const { view, dispatched } = mount(draw)
    draftByDrag(view)
    fireEvent.keyDown(q(view, '[data-draft] input'), { key: "z", metaKey: true })
    expect(dispatched).toEqual([])
  })

  test("z alone is not ⌘Z", () => {
    const { dispatched } = mount(draw)
    fireEvent.keyDown(document.body, { key: "z" })
    expect(dispatched).toEqual([])
  })

  test("after an act the corner names it with undo — no dialog — and the press asks the daemon to undo", () => {
    const { view, dispatched } = mount({ ...draw, corner: moved })
    const corner = q(view, "[data-suggestion]")
    expect(corner.textContent).toContain("moved Close the loop to 14:00")
    expect(view.queryByRole("dialog")).toBeNull()
    fireEvent.click(view.getByRole("button", { name: "Undo" }))
    expect(dispatched).toEqual([{ action: "undo", input: {} }])
  })

  test("nothing just done draws no corner", () => {
    const { view } = mount(draw)
    expect(view.container.querySelector("[data-suggestion]")).toBeNull()
  })

  test("a corner let go stays gone when the same act is drawn again; the next act raises its own", async () => {
    const { view, advance } = mount({ ...draw, corner: moved })
    fireEvent.click(view.getByRole("button", { name: "Dismiss" }))
    const redraw = (drawn: DayDrawLike) => view.rerender(<TendViewProvider runtime={runtimeOf(drawn, slotOf())}><DayView draw={drawn} sessions={[]} frame={null} dispatch={async () => ({})} stage={stage} /></TendViewProvider>)
    await advance(200)
    redraw({ ...draw, corner: moved })
    expect(view.container.querySelector("[data-suggestion]")).toBeNull()
    redraw({ ...draw, corner: { ...moved, key: "undo:1", words: "undone · moved Close the loop to 14:00", press: { action: "redo", label: "Redo", icon: "chevron_r" } } })
    expect(q(view, "[data-suggestion]").textContent).toContain("undone · moved Close the loop to 14:00")
  })

  test("a refused step's corner carries its reason for the pointer, and its press tries the step again", () => {
    const { view, dispatched } = mount({ ...draw, corner: { ...moved, key: `undo:${NOW}`, words: "moved Close the loop to 14:00 · not undone", reason: "Google refused the write." } })
    expect(q(view, "[data-suggestion] [data-corner]").getAttribute("title")).toBe("Google refused the write.")
    fireEvent.click(view.getByRole("button", { name: "Undo" }))
    expect(dispatched).toEqual([{ action: "undo", input: {} }])
  })
})

describe("Back-burner and Bring back (A8)", () => {
  const BRING_BACK = { action: "bringBack", label: "Bring back", icon: "arrow_ur" } as const
  const READS = [{ label: "Open the session", action: "openSession" }, { label: "Open the ticket", action: "openTicket" }]
  const burned: DayDrawLike = {
    ...draw,
    workers: draw.workers.map((row) => {
      if (row.id === "decoder") return { ...row, press: BRING_BACK, menu: READS }
      if (row.id === "intake") return { ...row, menu: [{ label: "Back-burner", action: "backBurner" }, ...READS] }
      return row
    }),
  }
  const footRows = (view: ReturnType<typeof render>) => qa(view, '[data-foot-group] [data-depth="1"]')

  test("Back-burner in a workers' block's ⋯ asks the daemon with the block's id", () => {
    const { view, dispatched } = mount(burned)
    fireEvent.click(q(view, '[data-planned-worker="intake"]').querySelector('button[aria-label="More"]') as HTMLElement)
    expect(view.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Back-burner", "Open the session", "Open the ticket"])
    fireEvent.click(view.getByRole("menuitem", { name: "Back-burner" }))
    expect(dispatched).toEqual([{ action: "backBurner", input: { id: "intake" } }])
  })

  test("a back-burner row at the foot leads with Bring back, a bare glyph, and wears its word and its age", () => {
    const { view, dispatched } = mount(burned)
    const decoder = footRows(view).find((row) => row.textContent?.includes("Speed up the board decoder"))!
    expect(decoder.textContent).toContain("back-burner")
    expect(decoder.textContent).toContain("3d")
    const lead = decoder.querySelector('button[aria-label="Bring back"]') as HTMLElement
    expect(lead.textContent).toBe("")
    fireEvent.click(lead)
    expect(dispatched).toEqual([{ action: "bringBack", input: { id: "decoder" } }])
  })

  test("a back-burner row that needs Brian is lifted to the head of the foot and counted as needing him, never hidden", () => {
    const asks: DayDrawLike = { ...burned, workers: burned.workers.map((row) => (row.id === "decoder" ? { ...row, needsYou: true, state: "needs", word: "needs you" } : row)) }
    const { view } = mount(asks)
    const rows = footRows(view)
    expect(rows.map((row) => row.textContent)).toEqual([expect.stringContaining("Speed up the board decoder"), expect.stringContaining("Review #3268")])
    expect(rows[0]!.querySelector('[data-state="needs"]')).not.toBeNull()
    expect(presentDay({ draw: asks, sessions: [], now: 0 }).count).toBe(2)
  })
})

describe("the Wrap up band (A9)", () => {
  const bandOf = (view: ReturnType<typeof render>): HTMLElement => q(view, "[data-wrap-up]")

  test("it stands across both lanes on the rail at its time, an hour tall: the time, the headline naming the closure list as its name, and Wrap up said once, by its pill (DAY-09)", () => {
    const { view } = mount(draw)
    const band = bandOf(view)
    expect(band.getAttribute("data-time-band")).toBe("")
    expect(band.parentElement).toBe(q(view, "[data-rail-lanes]"))
    expect(band.style.top).toBe(`${7 * 64}px`)
    expect(band.style.height).toBe("64px")
    expect(band.querySelector("[data-span]")?.textContent).toBe("16:00")
    expect(band.textContent).toContain("1 to close · 1 on the back burner, 3 days · writes the log")
    expect(band.textContent?.match(/Review with Day/g)).toHaveLength(1)
    expect(band.className).not.toMatch(/\bborder-l-/)
  })

  test("a band whose hour does not fit on the rail stands under it, across both lanes, covering no block", () => {
    const { view } = mount({ ...draw, wrapUp: { ...draw.wrapUp, isOnRail: false, timeLabel: "17:00" } })
    const band = bandOf(view)
    expect(band.getAttribute("data-time-band")).toBeNull()
    expect(q(view, "[data-hour-rail]").contains(band)).toBe(false)
    expect(band.querySelector("[data-span]")?.textContent).toBe("17:00")
    expect(within(band).getByRole("button", { name: "Review with Day" })).toBeDefined()
  })

  test("a planned block crossing Wrap up's hour keeps the band below the rail instead of covering work", () => {
    const crossing = block("b-cross", "Finish the review", "2026-09-21T18:30:00Z", "2026-09-21T20:00:00Z", "15:30 – 17:00")
    const { view } = mount({ ...draw, blocks: [...draw.blocks, crossing] })
    expect(q(view, "[data-hour-rail]").contains(bandOf(view))).toBe(false)
    expect(bandOf(view).textContent).toContain("16:00")
  })

  test("its lead is a worded pill with the sunset — the one-off a band carries — and asks the daemon to wrap up", () => {
    const { view, dispatched } = mount(draw)
    const pill = within(bandOf(view)).getByRole("button", { name: "Review with Day" })
    expect(pill.textContent).toBe("Review with Day")
    expect(pill.querySelector("svg")).not.toBeNull()
    fireEvent.click(pill)
    expect(dispatched).toEqual([{ action: "openReview", input: { kind: "wrapup" } }])
  })

  test("after the day is wrapped up the pill remains available for manual repeat", () => {
    const { view, dispatched } = mount({ ...draw, wrapUp: { ...draw.wrapUp, state: "settled", headline: "Wrapped up 17:00 · 2 to Later · 1 to the log" } })
    const pill = within(bandOf(view)).getByRole("button", { name: "Review with Day" }) as HTMLButtonElement
    expect(pill.disabled).toBe(false)
    expect(q(view, "[data-hour-rail]").contains(bandOf(view))).toBe(false)
    fireEvent.click(pill)
    expect(dispatched).toEqual([{ action: "openReview", input: { kind: "wrapup" } }])
    expect(bandOf(view).textContent).toContain("Wrapped up 17:00 · 2 to Later · 1 to the log")
  })

  test("its ⋯ holds Skip tonight, Change the time and last night's report; Skip tonight asks the daemon, and the report waits on its story", () => {
    const { view, dispatched } = mount(draw)
    fireEvent.click(bandOf(view).querySelector('button[aria-label="More"]') as HTMLElement)
    expect(view.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Skip tonight", "Change the time", "Open last night's report", "Run wrap-up · move unfinished work to Later"])
    expect(view.getByRole("menuitem", { name: "Open last night's report" }).getAttribute("aria-disabled")).toBe("true")
    fireEvent.click(view.getByRole("menuitem", { name: "Skip tonight" }))
    expect(dispatched).toEqual([{ action: "skipTonight", input: {} }])
  })

  test("Change the time opens Day's settings sheet in place, where the Wrap up time is; without the settings on the stage it waits and says so", () => {
    const settings: NonNullable<RegionStage["settings"]> = {
      schema: { zone: { kind: "text", title: "Time zone" }, wrapUp: { kind: "text", title: "Wrap up", default: "" } },
      values: { zone: "America/Argentina/Buenos_Aires", wrapUp: "" },
      file: "/Users/sample/.config/tend/stations/day/settings.json",
      machines: [],
      configure: async () => {},
      fix: async () => {},
    }
    const staged = mount(draw, "", { ...stage, settings })
    fireEvent.click(bandOf(staged.view).querySelector('button[aria-label="More"]') as HTMLElement)
    fireEvent.click(staged.view.getByRole("menuitem", { name: "Change the time" }))
    expect(staged.view.container.querySelector("[data-day-settings]")).not.toBeNull()
    expect(staged.dispatched.filter(({ action }) => action !== "listCalendars")).toEqual([])
    cleanup()
    const bare = mount(draw)
    fireEvent.click(bandOf(bare.view).querySelector('button[aria-label="More"]') as HTMLElement)
    expect(bare.view.getByRole("menuitem", { name: "Change the time" }).getAttribute("title")).toBe("This Tend lists no settings for Day.")
  })

  test("⌘⇧W asks the daemon to wrap up, including a manual repeat after the scheduled run", () => {
    const live = mount(draw)
    fireEvent.keyDown(document.body, { key: "w", metaKey: true, shiftKey: true })
    expect(live.dispatched).toEqual([{ action: "wrapUp", input: {} }])
    cleanup()
    const wrapped = mount({ ...draw, wrapUp: { ...draw.wrapUp, state: "settled" } })
    fireEvent.keyDown(document.body, { key: "W", metaKey: true, shiftKey: true })
    expect(wrapped.dispatched).toEqual([{ action: "wrapUp", input: {} }])
  })

  test("what the daemon refused of Wrap up is said in place", async () => {
    const { view, dispatched } = mount(draw, "The day is already wrapped up: it ran at 17:00.")
    fireEvent.click(within(bandOf(view)).getByRole("button", { name: "More" }))
    fireEvent.click(view.getByRole("menuitem", { name: "Run wrap-up · move unfinished work to Later" }))
    fireEvent.click(view.getByRole("button", { name: "Run wrap-up" }))
    expect(dispatched).toEqual([{ action: "wrapUp", input: {} }])
    await waitFor(() => expect(view.getByRole("alert").textContent).toBe("The day is already wrapped up: it ran at 17:00."))
  })
})

describe("the AFK rail and its band (A13)", () => {
  const railOf = (slot: HTMLElement): HTMLElement => slot.querySelector("[data-afk-rail]") as HTMLElement
  const doubled = {
    title: "AFK on",
    fromLabel: "12:00",
    span: { start: draw.day.rail.start + 3 * 3_600_000, end: draw.day.rail.start + 3.5 * 3_600_000 },
    headline: "AFK on since 12:00 · Back ends it",
    press: { action: "back", label: "Back", icon: "home" as const },
    menu: [
      { label: "Show every handover", action: "showHandovers", reason: "Handovers are not built yet (slice 4)." },
      { label: "Show the record", action: "showRecord", reason: "The record of what doubles did is not built yet (slice 4)." },
    ],
  }
  const on: DayDrawLike = { ...draw, afk: "on", doubled }

  test("the rail is live: flipping it on asks the daemon to turn AFK on", async () => {
    const { slot, dispatched } = mount(draw)
    expect(railOf(slot).getAttribute("aria-disabled")).toBeNull()
    fireEvent.click(within(railOf(slot)).getByRole("radio", { name: "on" }))
    await waitFor(() => expect(dispatched).toEqual([{ action: "afk", input: {} }]))
  })

  test("while on, the rail's off stop is Back", async () => {
    const { slot, dispatched } = mount(on)
    expect(railOf(slot).querySelector('[role="radio"][aria-checked="true"]')?.textContent).toBe("on")
    fireEvent.click(within(railOf(slot)).getByRole("radio", { name: "off" }))
    await waitFor(() => expect(dispatched).toEqual([{ action: "back", input: {} }]))
  })

  test("off, there is no band", () => {
    const { view } = mount(draw)
    expect(q(view, "[data-doubled]")).toBeNull()
  })

  test("while on, a band above the lanes reads since when and what it means, with no left-border accent", () => {
    const { view } = mount(on)
    const band = q(view, "[data-doubled]")
    expect(band.querySelector("[data-hand]")?.textContent).toBe("AFK on since 12:00 · Back ends it")
    expect(band.querySelector("[data-span]")?.textContent).toBe("12:00")
    expect(q(view, "[data-hour-rail]").contains(band)).toBe(false)
    expect(band.compareDocumentPosition(q(view, '[data-lane="planned"]')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(band.className).not.toMatch(/\bborder-l-/)
  })

  test("the actual AFK span grows on the same clock behind planned work", () => {
    const { view } = mount(on)
    const span = q(view, "[data-afk-span]")
    expect(q(view, "[data-hour-rail]").contains(span)).toBe(true)
    expect(span.style.top).toBe("192px")
    expect(span.style.height).toBe("32px")
    expect(span.className).toContain("pointer-events-none")
  })

  test("its lead is Back as a worded pill with its glyph, and it asks the daemon to come back", async () => {
    const { view, dispatched } = mount(on)
    const pill = within(q(view, "[data-doubled]")).getByRole("button", { name: "Back" })
    expect(pill.textContent).toBe("Back")
    expect(pill.querySelector("svg")).not.toBeNull()
    fireEvent.click(pill)
    await waitFor(() => expect(dispatched).toEqual([{ action: "back", input: {} }]))
  })

  test("its ⋯ holds the handovers and record; a hand-started AFK has no meeting to open", () => {
    const { view, dispatched } = mount(on)
    fireEvent.click(q(view, "[data-doubled]").querySelector('button[aria-label="More"]') as HTMLElement)
    const items = view.getAllByRole("menuitem")
    expect(items.map((item) => item.textContent)).toEqual(["Show every handover", "Show the record"])
    expect(items.map((item) => item.getAttribute("aria-disabled"))).toEqual(["true", "true"])
    fireEvent.click(items[0]!)
    expect(dispatched).toEqual([])
  })

  test("what the daemon refused of the rail is said in place", async () => {
    const { slot, view } = mount(draw, "AFK is already on since 12:00. Only Back ends it.")
    fireEvent.click(within(railOf(slot)).getByRole("radio", { name: "on" }))
    await waitFor(() => expect(view.getByRole("alert").textContent).toBe("AFK is already on since 12:00. Only Back ends it."))
  })
})

describe("Day's assistant (Q1, Q4)", () => {
  const assistant = {
    isWired: true,
    proposals: [
      { id: "dp-1", title: "Review the intake", word: "block", headline: "Two workers wait on it.", span: { start: utc("2026-09-21T13:00:00Z"), end: utc("2026-09-21T14:00:00Z") }, spanLabel: "10:00 – 11:00", press: { action: "takeDayProposal", label: "Take", icon: "check" as const }, menu: [{ label: "Drop", action: "dropDayProposal", danger: true }] },
      { id: "dp-2", title: "Plan from Later", word: "block", headline: "from Later · It fits after lunch.", span: { start: utc("2026-09-21T16:00:00Z"), end: utc("2026-09-21T17:00:00Z") }, spanLabel: "13:00 – 14:00", press: { action: "takeDayProposal", label: "Take", icon: "check" as const, reason: "Its Later row is gone." }, menu: [{ label: "Drop", action: "dropDayProposal", danger: true }] },
    ],
  }
  const opening = () => {
    const opened: { id: string; how: string }[] = []
    return { opened, staged: { ...stage, openSession: (id: string, how: string) => { opened.push({ id, how }) } } as RegionStage }
  }

  test("DAY-09: Talk to Day is the station's ⋯ entry alone — no second press in the header, no Plan with Day; it opens the assistant beside, its composer holding the planning words Day offers", async () => {
    expect(present({ draw: { ...draw, assistant }, sessions: [], now: 0 }).menu?.map((entry) => entry.label)).toEqual(["Talk to Day", "Wrap up together", "Settings"])
    const calls: { id: string; how: string; compose?: string }[] = []
    const staged = { ...stage, openSession: (id: string, how: string, options?: { compose: string }) => { calls.push({ id, how, ...(options === undefined ? {} : { compose: options.compose }) }) } } as RegionStage
    const { slot, dispatched, openThroughMenu } = mount({ ...draw, assistant }, "", staged)
    expect(slot.querySelector('button[aria-label="Talk to Day"]')).toBeNull()
    openThroughMenu("assistant", staged)
    await waitFor(() => expect(calls).toEqual([{ id: "s-day", how: "tab", compose: "Re-cut the rest of today" }]))
    expect(dispatched).toEqual([{ action: "openAssistant", input: {} }])
  })

  test("DAY-09: a proposed block stands on the rail where it would go, Take its labelled press, Ask Day about this in its ⋯ — and leaves Needs you, so it is decided in one place", async () => {
    const calls: { id: string; compose?: string }[] = []
    const staged = { ...stage, openSession: (id: string, _how: string, options?: { compose: string }) => { calls.push({ id, ...(options === undefined ? {} : { compose: options.compose }) }) } } as RegionStage
    const row = need("proposal:dp-1", { title: "Review the intake", target: "dp-1", lead: { action: "takeDayProposal", label: "Take", icon: "check" } })
    const { view, dispatched } = mount({ ...draw, assistant, needsYou: { total: 1, newCount: 1, groups: [{ station: DAY_STATION, newCount: 1, rows: [row] }] } }, "", staged)
    const band = q(view, '[data-proposed="dp-1"]')
    expect(q(view, "[data-rail-lanes]").contains(band)).toBe(true)
    expect(band.className).toContain("border-dashed")
    expect(view.container.querySelector('[data-need="proposal:dp-1"]')).toBeNull()
    expect(view.container.querySelector("[data-needs-you]")).toBeNull()
    const take = within(band).getByRole("button", { name: "Take" })
    expect(take.textContent).toBe("Take")
    expect(take.querySelector("svg")).not.toBeNull()
    fireEvent.click(take)
    await waitFor(() => expect(dispatched).toContainEqual({ action: "takeDayProposal", input: { id: "dp-1" } }))
    expect(within(q(view, '[data-proposed="dp-2"]')).getByRole("button", { name: "Take" }).hasAttribute("disabled")).toBe(true)
    fireEvent.click(within(band).getByRole("button", { name: "More" }))
    fireEvent.click(view.getByRole("menuitem", { name: "Ask Day about this" }))
    await waitFor(() => expect(calls).toContainEqual({ id: "s-day", compose: 'About your proposal "Review the intake" (10:00 – 11:00): ' }))
  })

  test("a Day without an assistant offers no Talk to Day", () => {
    expect(present({ draw, sessions: [], now: 0 }).menu?.map((entry) => entry.label)).not.toContain("Talk to Day")
  })

  test("a refused opening says why on the page", async () => {
    const { view, openThroughMenu } = mount({ ...draw, assistant }, "This Day has no assistant configured.")
    openThroughMenu("assistant")
    await waitFor(() => expect(view.getByText("This Day has no assistant configured.")).toBeTruthy())
  })

})

describe("a Land block (slice 7)", () => {
  const landing = block("b-land", "Land #12 · Wire the land", "2026-09-21T16:00:00Z", "2026-09-21T18:00:00Z", "13:00 – 15:00", {
    headline: "Not started", press: { action: "land", label: "Land", icon: "merge" }, menu: [{ label: "Drop", action: "drop", danger: true }],
    children: [
      { id: "#12", title: "Wire the land", state: "resting", word: "Merge · auto merge on", age: "", menu: [{ label: "Open in PRs", action: "openPr", href: "https://github.com/brian/tend/pull/12" }] },
      { id: "#13", title: "Draw the stack", state: "resting", word: "reviewing", age: "", menu: [{ label: "Open in PRs", action: "openPr", href: "https://github.com/brian/tend/pull/13" }] },
    ],
  })

  test("Land leads as a bare glyph asking the daemon to land the block; each pull request under it opens in PRs from its ⋯, asking the daemon nothing", () => {
    const { view, dispatched } = mount({ ...draw, blocks: [landing] })
    const band = q(view, '[data-block="b-land"]')
    fireEvent.click(band.querySelector('[data-lead] button[aria-label="Land"]') as HTMLElement)
    expect(dispatched).toEqual([{ action: "land", input: { id: "b-land" } }])
    const mores = band.querySelectorAll('button[aria-label="More"]')
    expect(mores).toHaveLength(3)
    fireEvent.click(mores[2] as HTMLElement)
    expect(view.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Open in PRs"])
    fireEvent.click(view.getByRole("menuitem", { name: "Open in PRs" }))
    expect(opened).toEqual(["https://github.com/brian/tend/pull/13"])
    expect(dispatched).toHaveLength(1)
  })
})

describe("Night (slice 8)", () => {
  const nightRailOf = (slot: HTMLElement): HTMLElement => slot.querySelector("[data-night-rail]") as HTMLElement
  const tonight = {
    mode: "day" as const, untilLabel: "", subtitle: "",
    rows: [
      { id: "block:b-wire", title: "Wire the day cut", state: "resting" as const, headline: "Waiting", headlineTone: "none" as const, menu: [{ label: "Remove from Tonight", action: "untonight" }] },
      { id: "later:l-idea", title: "Tidy the notes", state: "resting" as const, headline: "Waiting · Night needs a repository: attach one from its ⋯.", headlineTone: "warn" as const, menu: [{ label: "Remove from Tonight", action: "untonight" }] },
    ],
    goodNight: { action: "night", label: "Good night", icon: "moon" as const },
  }
  const on = { ...tonight, mode: "night" as const, untilLabel: "07:00", subtitle: "Night until 07:00 · 1 running", goodNight: { ...tonight.goodNight, reason: "Night is on until 07:00; Day or Back ends it." } }

  test("the rail reads Day · Night: Night asks the daemon for Good night, and while on, Day ends it", async () => {
    const off = mount({ ...draw, night: tonight })
    fireEvent.click(within(nightRailOf(off.slot)).getByRole("radio", { name: "Night" }))
    await waitFor(() => expect(off.dispatched).toEqual([{ action: "night", input: {} }]))
    cleanup()
    const night = mount({ ...draw, night: on })
    expect(nightRailOf(night.slot).querySelector('[role="radio"][aria-checked="true"]')?.textContent).toBe("Night")
    fireEvent.click(within(nightRailOf(night.slot)).getByRole("radio", { name: "Day" }))
    await waitFor(() => expect(night.dispatched).toEqual([{ action: "day", input: {} }]))
  })

  test("while AFK is on, Good night waits: the band's pill is shut and the rail's Night is shut, both saying why (ruling 19)", () => {
    const afk = { ...tonight, goodNight: { ...tonight.goodNight, reason: "AFK is on." } }
    const { slot, view, dispatched } = mount({ ...draw, afk: "on", night: afk })
    const pill = within(q(view, "[data-wrap-up]")).getByRole("button", { name: "Good night" }) as HTMLButtonElement
    expect(pill.disabled).toBe(true)
    const railNight = within(nightRailOf(slot)).getByRole("radio", { name: "Night" })
    expect(railNight.getAttribute("aria-disabled")).toBe("true")
    expect(railNight.getAttribute("title")).toBe("AFK is on.")
    expect(within(nightRailOf(slot)).getByRole("radio", { name: "Day" }).getAttribute("aria-disabled")).not.toBe("true")
    fireEvent.click(railNight)
    expect(dispatched.filter((each) => each.action === "night")).toEqual([])
  })

  test("Wrap up's band carries Good night, with the moon; waiting with the reason while Night is on", () => {
    const off = mount({ ...draw, night: tonight })
    fireEvent.click(within(q(off.view, "[data-wrap-up]")).getByRole("button", { name: "Good night" }))
    expect(off.dispatched).toEqual([{ action: "night", input: {} }])
    cleanup()
    const night = mount({ ...draw, night: on })
    expect((within(q(night.view, "[data-wrap-up]")).getByRole("button", { name: "Good night" }) as HTMLButtonElement).disabled).toBe(true)
  })

  test("the Tonight plate lists each item with its state word leading, and Remove from Tonight waits in its ⋯", async () => {
    const { view, dispatched } = mount({ ...draw, night: tonight })
    expect(q(view, "[data-tonight]").textContent).toContain("Tonight")
    expect(q(view, '[data-tonight-row="later:l-idea"]').textContent).toContain("Waiting · Night needs a repository")
    fireEvent.click(q(view, '[data-tonight-row="block:b-wire"]').querySelector('button[aria-label="More"]') as HTMLElement)
    fireEvent.click(view.getByRole("menuitem", { name: "Remove from Tonight" }))
    await waitFor(() => expect(dispatched).toEqual([{ action: "untonight", input: { id: "block:b-wire" } }]))
  })

  test("a Tonight row's headline speaks in its tone: a warned row reads amber, a plain one stays muted", () => {
    const { view } = mount({ ...draw, night: tonight })
    expect(q(view, '[data-tonight-row="later:l-idea"]').className).toContain("text-amber")
    expect(q(view, '[data-tonight-row="block:b-wire"]').className).not.toContain("text-amber")
  })

  test("an empty list draws no plate, and the shell wears the moon and Night's subtitle only while it is on", () => {
    const { view } = mount({ ...draw, night: { ...tonight, rows: [] } })
    expect(view.container.querySelector("[data-tonight]")).toBeNull()
    expect(present({ draw: { ...draw, night: tonight }, sessions: [], now: 0 })).toMatchObject({ icon: "sun" })
    expect(present({ draw: { ...draw, night: on }, sessions: [], now: 0 })).toMatchObject({ icon: "moon", subtitle: "Night until 07:00 · 1 running" })
    expect(present({ draw, sessions: [], now: 0 })).toMatchObject({ icon: "sun" })
  })
})

describe("Goal submission generations", () => {
  const pendingGoals = (drawn = draw) => {
    const requests: Array<{ action: string; input: object; resolve: (value: object) => void; reject: (reason: Error) => void }> = []
    const dispatch = (action: string, input: object) => new Promise<object>((resolve, reject) => { requests.push({ action, input, resolve, reject }) })
    const slot = slotOf()
    const { view } = renderOnIO(<TendViewProvider runtime={runtimeOf(drawn, slot)}><DayView draw={drawn} sessions={[]} frame={null} dispatch={dispatch} stage={stage} /></TendViewProvider>)
    return { view, requests }
  }

  for (const activation of ["click", "Enter"] as const) {
    test(`unchanged pending Add coalesces two ${activation} activations and remains eligible`, () => {
      const { view, requests } = pendingGoals()
      fireEvent.click(view.getByRole("button", { name: "Add Goal" }))
      const field = view.getByRole("textbox", { name: "New Goal" })
      fireEvent.input(field, { target: { value: "One Goal" } })
      const add = view.getByRole("button", { name: "Add" }) as HTMLButtonElement
      act(() => {
        for (let at = 0; at < 2; at++) {
          if (activation === "click") fireEvent.click(add)
          else fireEvent.submit(field.closest("form")!)
        }
      })
      expect(requests.map(({ action, input }) => ({ action, input }))).toEqual([{ action: "createGoal", input: { line: "One Goal" } }])
      expect(add.disabled).toBe(false)
    })
  }

  test("a newer refused generation can retry while the older one is pending; an older refusal never admits a duplicate newer submission", async () => {
    const { view, requests } = pendingGoals()
    fireEvent.click(view.getByRole("button", { name: "Add Goal" }))
    const field = view.getByRole("textbox", { name: "New Goal" }) as HTMLInputElement
    const add = () => fireEvent.click(view.getByRole("button", { name: "Add" }))
    fireEvent.input(field, { target: { value: "Older" } })
    add()
    fireEvent.input(field, { target: { value: "  Newer  " } })
    fireEvent.change(view.getByRole("combobox", { name: "Goal repository" }), { target: { value: "tend" } })
    add()
    expect(requests).toHaveLength(2)
    await act(async () => { requests[1]!.reject(new Error("Newer refused")) })
    await view.findByText("Newer refused")
    expect(field.value).toBe("  Newer  ")
    expect((view.getByRole("combobox", { name: "Goal repository" }) as HTMLSelectElement).value).toBe("tend")
    add()
    expect(requests).toHaveLength(3)
    expect(requests[2]!.input).toEqual({ line: "Newer", repository: "tend" })
    await act(async () => { requests[0]!.reject(new Error("Older refused")) })
    add()
    expect(requests).toHaveLength(3)
    expect(view.queryByText("Older refused")).toBeNull()
    await act(async () => { requests[2]!.resolve({}) })
    await waitFor(() => expect(view.queryByRole("textbox", { name: "New Goal" })).toBeNull())
  })

  test("old success cannot clear a cancelled and restarted draft, and an old refusal is identified after editing", async () => {
    const { view, requests } = pendingGoals()
    fireEvent.click(view.getByRole("button", { name: "Add Goal" }))
    let field = view.getByRole("textbox", { name: "New Goal" }) as HTMLInputElement
    fireEvent.input(field, { target: { value: "First" } })
    fireEvent.click(view.getByRole("button", { name: "Add" }))
    fireEvent.click(view.getByRole("button", { name: "Cancel" }))
    fireEvent.click(view.getByRole("button", { name: "Add Goal" }))
    field = view.getByRole("textbox", { name: "New Goal" }) as HTMLInputElement
    fireEvent.input(field, { target: { value: "Second" } })
    fireEvent.change(view.getByRole("combobox", { name: "Goal repository" }), { target: { value: "tend" } })
    await act(async () => { requests[0]!.resolve({}) })
    expect(field.value).toBe("Second")
    expect((view.getByRole("combobox", { name: "Goal repository" }) as HTMLSelectElement).value).toBe("tend")
    fireEvent.click(view.getByRole("button", { name: "Add" }))
    fireEvent.input(field, { target: { value: "Third unsent" } })
    await act(async () => { requests[1]!.reject(new Error("No room")) })
    await view.findByText("Previous submission failed: No room")
    expect(field.value).toBe("Third unsent")
  })

  test("unchanged pending Goal Save coalesces keyboard and pointer activation and retries a refusal", async () => {
    const { view, requests } = pendingGoals({ ...draw, goals: [{ id: "g-one", line: "Original", agreedLabel: "agreed 09:00", revision: 1 }] })
    fireEvent.click(view.getByRole("button", { name: "Edit Goal" }))
    const field = view.getByRole("textbox", { name: "Goal" }) as HTMLInputElement
    fireEvent.input(field, { target: { value: "Revised" } })
    act(() => {
      fireEvent.submit(field.closest("form")!)
      fireEvent.click(view.getByRole("button", { name: "Save" }))
    })
    expect(requests).toHaveLength(1)
    expect(requests[0]!.input).toEqual({ id: "g-one", line: "Revised" })
    await act(async () => { requests[0]!.reject(new Error("Revision refused")) })
    await view.findByText("Revision refused")
    fireEvent.click(view.getByRole("button", { name: "Save" }))
    expect(requests).toHaveLength(2)
    await act(async () => { requests[1]!.resolve({}) })
    await waitFor(() => expect(view.queryByRole("textbox", { name: "Goal" })).toBeNull())
  })
})

describe("Day native review admission", () => {
  const session = (id: string) => ({ id, displayName: id, alive: true, machine: "local", terminal: "zellij", mail: { revision: 0, count: 0 }, card: { station: null, agent: null } })
  const setup = () => {
    const slot = slotOf()
    const calls: { action: string; input: object; resolve: (answer: object) => void }[] = []
    const opened: { id: string; placement: string }[] = []
    const dispatch = (action: string, input: object) => new Promise<object>((resolve) => calls.push({ action, input, resolve }))
    const tree = (request: number, key: string, admitted: string[] = []) => <TendViewProvider runtime={runtimeOf(draw, slot)}><DayView draw={draw} sessions={admitted.map(session)} frame={null} dispatch={dispatch} stage={{ ...stage, openRequest: { id: request, key }, consumeOpenRequest: () => {}, openSession: (id, placement) => { opened.push({ id, placement }) } }} /></TendViewProvider>
    return { calls, opened, tree }
  }

  test("an RPC answer waits for native snapshot admission and duplicate intent coalesces", async () => {
    const { calls, opened, tree } = setup()
    const { view } = renderOnIO(tree(1, "review-planning"))
    view.rerender(tree(2, "review-planning"))
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({ action: "openReview", input: { kind: "planning" } })
    await act(async () => calls[0]!.resolve({ id: "review-1" }))
    expect(opened).toEqual([])
    view.rerender(tree(2, "review-planning", ["review-1"]))
    expect(opened).toEqual([{ id: "review-1", placement: "tab" }])
    view.rerender(tree(2, "review-planning", ["review-1"]))
    expect(opened).toHaveLength(1)
  })

  for (const delay of ["action answer", "session admission"] as const) test(`a mounted hidden Day never steals focus after delayed ${delay}`, async () => {
    const { calls, opened, tree } = setup()
    const wrapped = (request: number, admitted: string[], hidden: boolean) => <div className={hidden ? "hidden" : ""}><style>{".hidden { display: none; }"}</style>{tree(request, "review-planning", admitted)}</div>
    const { view } = renderOnIO(wrapped(1, [], false))
    const page = q(view, "[data-day-page]")
    if (delay === "session admission") await act(async () => calls[0]!.resolve({ id: "review-1" }))
    view.rerender(wrapped(1, delay === "action answer" ? ["review-1"] : [], true))
    expect(q(view, "[data-day-page]")).toBe(page)
    expect(page.isConnected).toBe(true)
    if (delay === "action answer") await act(async () => calls[0]!.resolve({ id: "review-1" }))
    else view.rerender(wrapped(1, ["review-1"], true))
    expect(opened).toEqual([])
    view.rerender(wrapped(1, ["review-1"], false))
    expect(opened).toEqual([])
    view.rerender(wrapped(2, ["review-1"], false))
    expect(calls).toHaveLength(2)
    await act(async () => calls[1]!.resolve({ id: "review-1" }))
    expect(opened).toEqual([{ id: "review-1", placement: "tab" }])
  })

  test("newer navigation wins over late RPC answers and unmounted views never navigate", async () => {
    const { calls, opened, tree } = setup()
    const { view } = renderOnIO(tree(1, "review-planning"))
    view.rerender(tree(2, "review-wrapup"))
    await act(async () => calls[1]!.resolve({ id: "wrapup-1" }))
    view.rerender(tree(2, "review-wrapup", ["wrapup-1", "planning-1"]))
    await act(async () => calls[0]!.resolve({ id: "planning-1" }))
    expect(opened).toEqual([{ id: "wrapup-1", placement: "tab" }])
    view.rerender(tree(3, "review-catchup", ["wrapup-1", "planning-1"]))
    view.unmount()
    await act(async () => calls[2]!.resolve({ id: "catchup-1" }))
    expect(opened).toHaveLength(1)
  })
})

test("Day opens a compact plan by default and expands one actionable timeline", () => {
  const { view } = mount(draw, "", stage, undefined, undefined, true)
  expect(view.container.querySelector("[data-compact-agenda]")).not.toBeNull()
  expect(view.container.querySelector("[data-hour-rail]")).toBeNull()
  fireEvent.click(view.getByRole("button", { name: "Full timeline" }))
  expect(view.container.querySelector("[data-compact-agenda]")).toBeNull()
  expect(view.container.querySelector("[data-hour-rail]")).not.toBeNull()
})

test("Reviews counts unfiltered needs and only completed classified meetings", () => {
  const meeting = { key: "done", title: "Review", calendarId: "work", kind: "meeting" as const, span: RAIL, spanLabel: "09:00", when: "past" as const, skipped: false, calendarStale: false, calendarAgeMinutes: 0 }
  const shown: DayDrawLike = { ...draw, needsYou: { total: 4, newCount: 0, groups: [] }, calendar: { ...draw.calendar, meetings: [meeting, { ...meeting, key: "unknown", kind: undefined }, { ...meeting, key: "skip", skipped: true }, { ...meeting, key: "next", when: "upcoming" }] } }
  expect(reviewItemCount(shown)).toBe(5)
  let mode: CommandCenterMode | undefined
  const { view } = mount(shown, "", { ...stage, openCommandCenter: (next) => { mode = next; return () => {} } })
  expect(view.getByRole("radio", { name: "Reviews · 5" })).toBeTruthy()
  fireEvent.click(view.getByRole("button", { name: "Day commands" }))
  const organize = mode!.search("").flatMap((section) => section.rows).find((row) => row.title === "Organize today's blocks")!.onSelect() as CommandCenterMode
  act(() => organize.search("").flatMap((section) => section.rows).find((row) => row.title === "Show only Workers who need you")!.onSelect())
  expect(view.getByRole("radio", { name: "Reviews · 5" })).toBeTruthy()
  expect(view.getAllByRole("button", { name: "Review meeting" })).toHaveLength(1)
})

test("pending report saves keep editing and Cancel available, and stale saves never erase newer words", async () => {
  const report: ReportDraft = { id: "report-pending", day: "2026-09-21", revision: 1, createdAt: NOW, updatedAt: NOW, latestRunKey: "wrap-up:2026-09-21", sweepSessionId: "sweep-one", recap: "Original", changes: [], sources: { workerFeed: { status: "fresh", at: NOW }, backlog: { source: "Tracker", publishedAt: NOW } } }
  const line = { key: "pending-report-line", timeLabel: "16:00", what: "report · Day", settlement: "" as const, menu: [{ label: "Open report", action: "showReport", opens: { kind: "report" as const, id: report.id } }] }
  const shown: DayDrawLike = { ...draw, log: { ...draw.log, count: 1, lines: [line] } }
  const calls: { resolve: (answer: object) => void }[] = []
  const dispatch = (action: string) => action === "showReport" ? Promise.resolve({ draft: report }) : new Promise<object>((resolve) => calls.push({ resolve }))
  const slot = slotOf()
  const { view } = renderOnIO(<TendViewProvider runtime={runtimeOf(shown, slot)}><DayView draw={shown} sessions={[]} frame={null} dispatch={dispatch} stage={stage} /></TendViewProvider>)
  fireEvent.click(view.getByRole("button", { name: "Log 1" }))
  fireEvent.click(q(view, '[data-log-line="pending-report-line"]'))
  const field = await view.findByLabelText("Report recap") as HTMLTextAreaElement
  fireEvent.input(field, { target: { value: "Sent" } })
  fireEvent.click(view.getByRole("button", { name: "Save draft" }))
  fireEvent.click(view.getByRole("button", { name: "Save draft" }))
  expect(calls).toHaveLength(1)
  expect(field.disabled).toBe(false)
  expect((view.getByRole("button", { name: "Discard changes" }) as HTMLButtonElement).disabled).toBe(false)
  fireEvent.input(field, { target: { value: "Keep this newer edit" } })
  await act(async () => calls[0]!.resolve({ draft: { ...report, recap: "Sent", revision: 2 } }))
  expect(field.value).toBe("Keep this newer edit")
  fireEvent.click(view.getByRole("button", { name: "Save draft" }))
  fireEvent.click(view.getByRole("button", { name: "Discard changes" }))
  fireEvent.click(view.getByRole("button", { name: "Discard" }))
  await act(async () => calls[1]!.resolve({ draft: { ...report, recap: "Keep this newer edit", revision: 2 } }))
  expect(view.queryByLabelText("Report recap")).toBeNull()
})


test("compact phone wrap-up keeps Review, Good night, and More in wrapping touch actions", () => {
  setScreenWidth(390)
  try {
    const { view, dispatched } = mount(draw, "", stage, undefined, undefined, true)
    const band = q(view, "[data-wrap-up]")
    const more = within(band).getByRole("button", { name: "More on Wrap up" })
    const review = within(band).getByRole("button", { name: "Review with Day" })
    const night = within(band).getByRole("button", { name: "Good night" })
    expect(review.parentElement).toBe(night.parentElement)
    expect(night.parentElement).toBe(more.parentElement)
    expect(more.parentElement!.className).toContain("flex-wrap")
    expect(night.className).toContain("min-h-11")
    expect(review.className).toContain("min-h-11")
    expect(band.textContent).toContain("1 to close")
    fireEvent.click(more)
    expect(view.getByRole("menuitem", { name: "Run wrap-up · move unfinished work to Later" })).toBeTruthy()
    fireEvent.keyDown(view.getByRole("menu"), { key: "Escape" })
    fireEvent.click(night)
    expect(dispatched).toEqual([{ action: "night", input: {} }])
  } finally { cleanup(); setScreenWidth(1440) }
})
