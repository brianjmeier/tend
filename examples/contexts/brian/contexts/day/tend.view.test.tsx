/**
 * The Day page: two lanes over one hour rail. The header's actions (the AFK
 * rail, ↻), the crumb, the lane headers with their counts apart, Brian's
 * blocks positioned on the clock, the workers' lane stacked in the
 * comparator's order with each row's own span, the foot group for work
 * never placed on the clock, the now-line across both lanes, the legend,
 * cutting a block by hand with + or a drag across empty time, carrying a
 * block or its edge by hand, blocks over the same time folded into one,
 * a short block on one line, and the first-run empty day.
 */

import "../../testing/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor, within } from "@testing-library/react"

import { TendViewProvider, type RegionStage, type TendViewRuntime } from "tend/kit"

import DayView, { present } from "./tend.view"
import { NO_CORNER, NOT_DOUBLED, presentDay, type DayDrawLike, type DrawnBlock, type DrawnLater, type DrawnWorker } from "./presentation"

afterEach(cleanup)

const utc = (iso: string): number => Date.parse(iso)

/** Monday 21 September 2026, 10:12 in Buenos Aires; the rail 09:00 – 17:00. */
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
  day: { label: "Mon 21 Sep", now: NOW, nowLabel: "10:12", rail: RAIL, hours: HOURS },
  zone: "America/Argentina/Buenos_Aires",
  norths: [
    { scope: { kind: "project", id: "p-tend", name: "Tend" }, line: "One working station flow, end to end.", agreedLabel: "agreed 09:05", revision: 2 },
    { scope: { kind: "repo", id: "ai-sharing", name: "ai-sharing" }, line: "Mirror Day once Brian says.", agreedLabel: "agreed Sun 20 Sep", revision: 1 },
  ],
  proposals: [],
  sources: ["Tracker · ONE"],
  names: [
    { kind: "project", id: "p-day", key: "", title: "Bring the Day station to life", lead: "Project · Tracker · ONE" },
    { kind: "ticket", id: "t-10", key: "ONE-10", title: "Wire the day cut", lead: "ONE-10" },
    { kind: "ticket", id: "t-11", key: "ONE-11", title: "Decode the board stream", lead: "ONE-11" },
    { kind: "project", id: "p-intake", key: "", title: "Backlog intake", lead: "Project · Tracker · ONE" },
  ],
  afk: "off",
  doubled: NOT_DOUBLED,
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
    press: { action: "wrapUp", label: "Wrap up", icon: "moon" },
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
  context: { id: "day", title: "Day", updatedRevision: 0, draw: drawn, view: null, pendingVersion: null, sessions: [], frame: null } as unknown as TendViewRuntime["context"],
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

const mount = (drawn: DayDrawLike | null, refusal = "", staged: RegionStage = stage) => {
  const dispatched: { action: string; input: object }[] = []
  const slot = slotOf()
  const answer = async (action: string, input: object) => {
    dispatched.push({ action, input })
    if (refusal !== "") throw new Error(refusal)
    return {}
  }
  const view = render(
    <TendViewProvider runtime={runtimeOf(drawn, slot)}>
      <DayView draw={drawn} sessions={[]} frame={null} dispatch={answer} stage={staged} />
    </TendViewProvider>,
  )
  return { view, dispatched, slot }
}

const q = (view: ReturnType<typeof render>, selector: string): HTMLElement => view.container.querySelector(selector) as HTMLElement
const qa = (view: ReturnType<typeof render>, selector: string): HTMLElement[] => [...view.container.querySelectorAll<HTMLElement>(selector)]
const laneOf = (view: ReturnType<typeof render>, lane: string): HTMLElement => q(view, `[data-lane="${lane}"]`)

describe("the header", () => {
  test("the AFK rail stands off · on beside ↻, in the title's slot", () => {
    const { slot } = mount(draw)
    const rail = slot.querySelector("[data-afk-rail]") as HTMLElement
    expect(rail.textContent).toBe("AFKoffon")
    expect(rail.querySelector('[role="radio"][aria-checked="true"]')?.textContent).toBe("off")
    expect(slot.querySelector('button[aria-label="Refresh"]')).not.toBeNull()
  })

  test("↻ asks the daemon to draw the day again", () => {
    const { slot, dispatched } = mount(draw)
    fireEvent.click(slot.querySelector('button[aria-label="Refresh"]') as HTMLElement)
    expect(dispatched).toEqual([{ action: "refresh", input: {} }])
  })

  test("the shell reads the crumb as the subtitle and nothing of Day's in its own ⋯", () => {
    expect(present).toBe(presentDay)
    expect(present({ draw, sessions: [] })).toEqual({ subtitle: "Mon 21 Sep · 10:12 · Tracker · ONE · 5 workers · 1 needs you" })
  })

  test("Day's ⋯ stands in the slot after ↻ and holds Settings, the two that wait on their stories, each disabled naming what is missing, and Wrap up now — live, asking the daemon to wrap up", () => {
    const { view, slot, dispatched } = mount(draw)
    fireEvent.click(slot.querySelector('button[aria-label="More on Day"]') as HTMLElement)
    const items = view.getAllByRole("menuitem")
    expect(items.map((item) => item.textContent)).toEqual(["Settings", "Re-cut the day", "Wrap up now", "Open last night's report"])
    expect(items.map((item) => [item.getAttribute("aria-disabled"), item.getAttribute("title")])).toEqual([
      ["true", "This Tend lists no settings for Day."],
      ["true", "Re-cutting the day is not built yet (B8)."],
      [null, null],
      ["true", "Reports are not built yet (B9)."],
    ])
    fireEvent.click(view.getByRole("menuitem", { name: "Wrap up now" }))
    expect(dispatched).toEqual([{ action: "wrapUp", input: {} }])
  })

  test("once the day is wrapped up, Wrap up now waits, saying why, and dispatches nothing", () => {
    const reason = "The day is already wrapped up: it ran at 17:00."
    const { view, slot, dispatched } = mount({ ...draw, wrapUp: { ...draw.wrapUp, press: { ...draw.wrapUp.press, reason } } })
    fireEvent.click(slot.querySelector('button[aria-label="More on Day"]') as HTMLElement)
    const item = view.getByRole("menuitem", { name: "Wrap up now" })
    expect([item.getAttribute("aria-disabled"), item.getAttribute("title")]).toEqual(["true", reason])
    fireEvent.click(item)
    expect(dispatched).toEqual([])
  })

  test("without the station's settings on the stage, Settings is disabled and says so", () => {
    const { view, slot } = mount(draw)
    fireEvent.click(slot.querySelector('button[aria-label="More on Day"]') as HTMLElement)
    expect(view.getByRole("menuitem", { name: "Settings" }).getAttribute("title")).toBe("This Tend lists no settings for Day.")
    expect(view.container.querySelector("[data-day-settings]")).toBeNull()
  })

  test("Settings opens Day's own settings sheet in place — the one every station draws — and Save hands the values to the stage; Cancel puts it away", async () => {
    const configured: Record<string, unknown>[] = []
    const settings: NonNullable<RegionStage["settings"]> = {
      schema: { zone: { kind: "text", title: "Time zone" }, hours: { kind: "text", title: "Working hours", default: "09:00–17:00" } },
      values: { zone: "America/Argentina/Buenos_Aires", hours: "09:00–17:00" },
      file: "/Users/sample/.config/tend/contexts/day/settings.json",
      machines: [],
      configure: async (values) => { configured.push(values) },
      fix: async () => {},
    }
    const { view, slot, dispatched } = mount(draw, "", { ...stage, settings })
    fireEvent.click(slot.querySelector('button[aria-label="More on Day"]') as HTMLElement)
    fireEvent.click(view.getByRole("menuitem", { name: "Settings" }))
    const sheet = view.container.querySelector("[data-day-settings]") as HTMLElement
    expect(sheet.querySelector("[data-intake-screen]")).toBeNull()
    expect(within(sheet).getByText("/Users/sample/.config/tend/contexts/day/settings.json")).toBeDefined()
    fireEvent.input(within(sheet).getByLabelText("Working hours"), { target: { value: "08:00–16:00" } })
    fireEvent.click(within(sheet).getByRole("button", { name: "Save" }))
    await Promise.resolve()
    expect(configured).toEqual([{ zone: "America/Argentina/Buenos_Aires", hours: "08:00–16:00" }])
    expect(dispatched).toEqual([])
    await waitFor(() => expect(view.container.querySelector("[data-day-settings]")).toBeNull())
    fireEvent.click(slot.querySelector('button[aria-label="More on Day"]') as HTMLElement)
    fireEvent.click(view.getByRole("menuitem", { name: "Settings" }))
    fireEvent.click(within(view.container.querySelector("[data-day-settings]") as HTMLElement).getByRole("button", { name: "Cancel" }))
    expect(view.container.querySelector("[data-day-settings]")).toBeNull()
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
    expect(norths[1]!.compareDocumentPosition(q(view, '[data-lane-head="you"]')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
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

describe("a north a worker proposed (A2a)", () => {
  const PROPOSAL = {
    id: "p-1", scope: { kind: "project" as const, id: "p-tend", name: "Tend" }, line: "Tidy notes into the intake flow.", facts: "proposed 10:40 · Tidy the notes",
    ticket: { title: "Fold the intake notes into the flow", word: "suggested", tone: "none" as const },
    press: { action: "agreeProposal", label: "Agree", icon: "check" as const },
    menu: [{ label: "Edit", action: "editProposal" }, { label: "File the ticket", action: "fileProposalTicket" }, { label: "Dismiss", action: "dismissProposal", danger: true }],
  }
  const proposed: DayDrawLike = { ...draw, proposals: [PROPOSAL] }
  const moreOf = (row: HTMLElement) => row.querySelector('button[aria-label="More"]') as HTMLElement

  test("stands under the norths, above +: its scope in the eyebrow, the line, when and from where, the ticket it suggests, ✓ as a bare glyph and ⋯", () => {
    const { view } = mount(proposed)
    const row = q(view, '[data-proposal="p-1"]')
    expect(row.closest("[data-norths]")).not.toBeNull()
    expect(qa(view, "[data-north]").at(-1)!.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(row.compareDocumentPosition(q(view, 'button[aria-label="Add a north"]')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(row.querySelector("[data-eyebrow]")?.textContent).toBe("Proposed · Tend")
    expect(row.querySelector("[data-proposal-line]")?.textContent).toBe("Tidy notes into the intake flow.")
    expect(row.querySelector("[data-proposal-facts]")?.textContent).toBe("proposed 10:40 · Tidy the notes")
    expect(row.querySelector("[data-proposal-ticket]")?.textContent).toBe("Ticket · Fold the intake notes into the flow · suggested")
    const agree = row.querySelector('button[aria-label="Agree"]') as HTMLElement
    expect(agree.textContent).toBe("")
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
    fireEvent.click(row.querySelector('button[aria-label="Agree"]') as HTMLElement)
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

describe("+ adds the first north for a scope", () => {
  const addOf = (view: ReturnType<typeof render>): HTMLElement => view.container.querySelector('button[aria-label="Add a north"]') as HTMLElement
  const fieldOf = (view: ReturnType<typeof render>, label: string): HTMLInputElement => q(view, `[data-north-draft] input[aria-label="${label}"]`) as HTMLInputElement
  const open = (drawn: DayDrawLike) => {
    const mounted = mount(drawn)
    fireEvent.click(addOf(mounted.view))
    return mounted
  }
  const fill = (view: ReturnType<typeof render>, values: { name: string; id: string; line: string }) => {
    fireEvent.input(fieldOf(view, "The scope's name"), { target: { value: values.name } })
    fireEvent.input(fieldOf(view, "The scope's id"), { target: { value: values.id } })
    fireEvent.input(fieldOf(view, "The north"), { target: { value: values.line } })
  }

  test("+ stands beside the norths as a bare glyph, and on a day with none", () => {
    for (const drawn of [draw, { ...draw, norths: [] }]) {
      const { view } = mount(drawn)
      const add = addOf(view)
      expect(add).not.toBeNull()
      expect(add.textContent).toBe("")
      expect(add.closest("[data-norths]")).not.toBeNull()
      expect(add.compareDocumentPosition(q(view, '[data-lane-head="you"]')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      cleanup()
    }
  })

  test("+ opens an empty north line in place: the scope's kind, its name and id, and the line — no dialog, no menu", () => {
    const { view } = open(draw)
    const draft = q(view, "[data-north-draft]")
    expect(draft.closest("[data-norths]")).not.toBeNull()
    expect(draft.querySelector("[data-eyebrow]")?.textContent).toBe("North")
    expect([...draft.querySelectorAll('[role="radio"]')].map((radio) => radio.textContent)).toEqual(["project", "repo", "station"])
    expect(draft.querySelector('[role="radio"][aria-checked="true"]')?.textContent).toBe("project")
    expect(fieldOf(view, "The scope's name").value).toBe("")
    expect(fieldOf(view, "The scope's id").value).toBe("")
    expect(fieldOf(view, "The north").value).toBe("")
    expect(view.queryAllByRole("dialog")).toHaveLength(0)
    expect(view.queryAllByRole("menu")).toHaveLength(0)
    expect(addOf(view)).toBeNull()
  })

  test("↵ agrees the line for the scope picked, with no one steered, and closes the line", () => {
    const { view, dispatched } = open({ ...draw, norths: [] })
    fireEvent.click([...q(view, "[data-north-draft]").querySelectorAll('[role="radio"]')].find((radio) => radio.textContent === "station") as HTMLElement)
    fill(view, { name: " Day ", id: " day ", line: "  A morning that holds. " })
    fireEvent.keyDown(fieldOf(view, "The north"), { key: "Enter" })
    expect(dispatched).toEqual([{ action: "agreeNorth", input: { scope: { kind: "station", id: "day", name: "Day" }, line: "A morning that holds.", steer: [] } }])
    expect(view.container.querySelector("[data-north-draft]")).toBeNull()
  })

  test("↵ with the name, the id or the line empty agrees nothing and keeps the line open", () => {
    const { view, dispatched } = open(draw)
    for (const values of [{ name: "", id: "tend-web", line: "Ship it." }, { name: "Tend web", id: " ", line: "Ship it." }, { name: "Tend web", id: "tend-web", line: "" }]) {
      fill(view, values)
      fireEvent.keyDown(fieldOf(view, "The north"), { key: "Enter" })
    }
    expect(dispatched).toEqual([])
    expect(view.container.querySelector("[data-north-draft]")).not.toBeNull()
  })

  test("a project's name lists the published projects that match under it; ↓ ↵ takes the project's name and id, and ↵ again agrees", () => {
    const { view, dispatched } = open({ ...draw, norths: [] })
    fireEvent.input(fieldOf(view, "The scope's name"), { target: { value: "in" } })
    const listed = () => qa(view, "[data-north-draft] [data-match]").map((row) => row.querySelector("[data-match-title]")?.textContent)
    expect(listed()).toEqual(["Backlog intake", "Bring the Day station to life"])
    fireEvent.keyDown(fieldOf(view, "The scope's name"), { key: "ArrowDown" })
    fireEvent.keyDown(fieldOf(view, "The scope's name"), { key: "Enter" })
    expect([fieldOf(view, "The scope's name").value, fieldOf(view, "The scope's id").value]).toEqual(["Backlog intake", "p-intake"])
    expect(view.container.querySelector("[data-north-draft] [data-matches]")).toBeNull()
    expect(dispatched).toEqual([])
    fireEvent.input(fieldOf(view, "The north"), { target: { value: "Intake that holds." } })
    fireEvent.keyDown(fieldOf(view, "The north"), { key: "Enter" })
    expect(dispatched).toEqual([{ action: "agreeNorth", input: { scope: { kind: "project", id: "p-intake", name: "Backlog intake" }, line: "Intake that holds.", steer: [] } }])
  })

  test("a repo or a station lists nothing under its name: only projects are published", () => {
    const { view } = open(draw)
    fireEvent.click([...q(view, "[data-north-draft]").querySelectorAll('[role="radio"]')].find((radio) => radio.textContent === "repo") as HTMLElement)
    fireEvent.input(fieldOf(view, "The scope's name"), { target: { value: "in" } })
    expect(view.container.querySelector("[data-north-draft] [data-matches]")).toBeNull()
  })

  test("esc abandons it", () => {
    const { view, dispatched } = open(draw)
    fill(view, { name: "Tend web", id: "tend-web", line: "Ship it." })
    fireEvent.keyDown(fieldOf(view, "The north"), { key: "Escape" })
    expect(view.container.querySelector("[data-north-draft]")).toBeNull()
    expect(addOf(view)).not.toBeNull()
    expect(dispatched).toEqual([])
  })

  test("moving between its fields keeps it; leaving it abandons it", () => {
    const { view, dispatched } = open(draw)
    fill(view, { name: "Tend web", id: "tend-web", line: "Ship it." })
    fireEvent.blur(fieldOf(view, "The scope's name"), { relatedTarget: fieldOf(view, "The north") })
    expect(view.container.querySelector("[data-north-draft]")).not.toBeNull()
    fireEvent.blur(fieldOf(view, "The north"), { relatedTarget: document.body })
    expect(view.container.querySelector("[data-north-draft]")).toBeNull()
    expect(dispatched).toEqual([])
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

  test("lane headers in the eyebrow voice, the counts apart", () => {
    const { view } = mount(draw)
    const heads = qa(view, "[data-lane-head]")
    expect(heads.map((head) => head.getAttribute("data-lane-head"))).toEqual(["you", "workers"])
    expect(heads[0]!.querySelector("[data-eyebrow]")?.textContent).toBe("You")
    expect(heads[0]!.querySelector("[data-count]")?.textContent).toBe("2")
    expect(heads[1]!.querySelector("[data-eyebrow]")?.textContent).toBe("Workers")
    expect(heads[1]!.querySelector("[data-count]")?.textContent).toBe("5")
    expect(heads[1]!.querySelector("[data-facts]")?.textContent).toBe("1 needs you · 2 working · 1 back-burner · 1 outside")
  })

  test("my lane positions each block on the clock by its span, its tickets inside it", () => {
    const { view } = mount(draw)
    const bands = [...laneOf(view, "you").querySelectorAll<HTMLElement>("[data-time-band]")]
    expect(bands.map((band) => band.getAttribute("data-block"))).toEqual(["b-day", "b-loop"])
    expect(bands.map((band) => [band.style.top, band.style.height])).toEqual([["0px", "160px"], ["256px", "128px"]])
    expect(bands[0]!.textContent).toContain("Bring the Day station to life")
    expect(bands[0]!.textContent).toContain("09:00 – 11:30")
    expect(bands[0]!.textContent).toContain("In progress · 1 of 3 tickets done")
    expect(bands[0]!.querySelectorAll('[data-depth="1"]')).toHaveLength(2)
    expect(bands[1]!.textContent).toContain("flexible")
  })

  test("a block shorter than its two lines is never clipped: the band grows to fit its rows", () => {
    const { view } = mount(draw)
    const band = q(view, '[data-block="b-day"]')
    expect(band.className.split(" ")).toContain("min-h-fit")
  })

  test("the workers' lane stacks in the comparator's order, nothing positioned, each row wearing its own span", () => {
    const { view } = mount(draw)
    const rows = [...laneOf(view, "workers").querySelectorAll<HTMLElement>("[data-worker]")]
    expect(rows.map((row) => row.getAttribute("data-worker"))).toEqual(["read-path", "intake"])
    expect(rows.every((row) => row.style.top === "" && row.getAttribute("data-time-band") === null)).toBe(true)
    expect(rows[0]!.textContent).toContain("09:00 – 12:00")
    expect(rows[1]!.textContent).toContain("11:00 – 13:00")
    expect(rows[0]!.querySelector('[data-state="needs"]')).not.toBeNull()
    expect(rows[0]!.textContent).toContain("needs you")
  })

  test("work never placed on the clock gathers at the lane's foot, in the comparator's order, wearing its word", () => {
    const { view } = mount(draw)
    const foot = laneOf(view, "workers").querySelector("[data-foot-group]") as HTMLElement
    expect(foot.textContent).toContain("Beside the plan")
    expect(foot.textContent).toContain("2 running")
    const inside = [...foot.querySelectorAll<HTMLElement>('[data-depth="1"]')]
    expect(inside.map((row) => row.textContent)).toEqual([expect.stringContaining("back-burner"), expect.stringContaining("outside")])
    expect(laneOf(view, "workers").lastElementChild).toBe(foot)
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
    expect(view.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Later", "Drop"])
    fireEvent.click(view.getByRole("menuitem", { name: "Drop" }))
    expect(dispatched).toEqual([{ action: "drop", input: { id: "b-day" } }])
    fireEvent.click(q(view, '[data-block="b-loop"]').querySelector('button[aria-label="More"]') as HTMLElement)
    expect(view.queryAllByRole("menuitem")).toHaveLength(0)
  })

  test("the keyboard legend stands at the foot", () => {
    const { view } = mount(draw)
    expect(q(view, "[data-legend]").textContent).toBe("↑↓ move · ↵ open ⌥↵ open beside · ⌘Z undo ⌘⇧Z redo · P park · L later · T take over · ⌘⇧W wrap up")
  })
})

describe("Later, under the timeline", () => {
  const plate = (view: ReturnType<typeof render>): HTMLElement => q(view, "[data-later]")
  const rowIn = (view: ReturnType<typeof render>, id: string): HTMLElement => q(view, `[data-later-row="${id}"]`)

  test("a plate under the rail, Later and its count, each row with its title, its chips and its word — no dialog", () => {
    const { view } = mount(draw)
    const lane = laneOf(view, "you")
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
    expect(plate(view).contains(refusal)).toBe(true)
  })
})

describe("Log, the record (A10)", () => {
  const plate = (view: ReturnType<typeof render>): HTMLElement => q(view, "[data-log]")
  const open = (view: ReturnType<typeof render>) => fireEvent.click(plate(view).querySelector("button[aria-expanded]") as HTMLElement)
  const lineIn = (view: ReturnType<typeof render>, key: string): HTMLElement => q(view, `[data-log-line="${key}"]`)

  test("a plate beside Later, Log and today's count, folded: its lead is the Open glyph and the list stands only once it is pressed", () => {
    const { view } = mount(draw)
    expect(plate(view).textContent).toContain("Log4")
    expect(q(view, "[data-later]").compareDocumentPosition(plate(view)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const lead = plate(view).querySelector("button[aria-expanded]") as HTMLElement
    expect(lead.getAttribute("aria-expanded")).toBe("false")
    expect(qa(view, "[data-log-line]")).toHaveLength(0)
    open(view)
    expect(lead.getAttribute("aria-expanded")).toBe("true")
    expect(view.queryAllByRole("dialog")).toHaveLength(0)
  })

  test("opened in place, it reads one list `time · what`, oldest first, and no line has a lead press", () => {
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
      expect([...line.querySelectorAll("button")].map((button) => button.getAttribute("aria-label"))).toEqual(["More"])
    }
  })

  test("the filters stand across the top with their counts; all is chosen, and another reads what it holds on that day", () => {
    const { view } = mount(draw)
    open(view)
    const filters = within(plate(view)).getByRole("radiogroup", { name: "Filter the log" })
    expect(within(filters).getAllByRole("radio").map((radio) => radio.textContent)).toEqual(["all 4", "answered 0", "held 0", "declined 0", "nothing needed 0"])
    fireEvent.click(within(filters).getByRole("radio", { name: "held 0" }))
    expect(qa(view, "[data-log-line]")).toHaveLength(0)
    expect(plate(view).textContent).toContain("Nothing held on Mon 21 Sep.")
  })

  test("the days behind today are one press away: the day it shows between the two presses, the earlier one asking the daemon for that day", () => {
    const { view, dispatched } = mount(draw)
    open(view)
    expect(q(view, "[data-log-day]").textContent).toBe("Mon 21 Sep")
    const later = plate(view).querySelector('button[aria-label="Later day"]') as HTMLButtonElement
    expect(later.disabled).toBe(true)
    fireEvent.click(plate(view).querySelector('button[aria-label="Earlier day · Sun 20 Sep"]') as HTMLElement)
    expect(dispatched).toEqual([{ action: "showLogDay", input: { day: "2026-09-20" } }])
  })

  test("a click on a line only selects it", () => {
    const { view, dispatched } = mount(draw)
    open(view)
    fireEvent.click(lineIn(view, "3").querySelector("[data-what]") as HTMLElement)
    expect(lineIn(view, "3").hasAttribute("data-selected")).toBe(true)
    expect(dispatched).toEqual([])
  })

  test("⋯ opens what the line refers to: the block selected where it stands, a row of Later likewise, the daemon asked nothing; one that is gone waits with the reason", () => {
    const { view, dispatched } = mount(draw)
    open(view)
    fireEvent.click(lineIn(view, "3").querySelector('button[aria-label="More"]') as HTMLElement)
    expect(view.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Open what it refers to"])
    fireEvent.click(view.getByRole("menuitem", { name: "Open what it refers to" }))
    expect(q(view, '[data-block="b-loop"] [data-selected]')).not.toBeNull()
    fireEvent.click(q(view, "[data-later]").querySelector("button[aria-expanded]") as HTMLElement)
    fireEvent.click(lineIn(view, "2").querySelector('button[aria-label="More"]') as HTMLElement)
    fireEvent.click(view.getByRole("menuitem", { name: "Open what it refers to" }))
    expect(q(view, '[data-later-row="l-4266"] [data-selected]')).not.toBeNull()
    fireEvent.click(lineIn(view, "4").querySelector('button[aria-label="More"]') as HTMLElement)
    expect((view.getByRole("menuitem", { name: "Open what it refers to" }) as HTMLElement).getAttribute("aria-disabled")).toBe("true")
    expect(dispatched).toEqual([])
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
    fireEvent.click(view.container.querySelector('button[aria-label="Cut a block"]') as HTMLElement)
    fireEvent.keyDown(view.getByLabelText("Name the block"), { key: "p" })
    expect(dispatched).toEqual([])
  })
})

describe("cutting a block by hand", () => {
  const plusOf = (view: ReturnType<typeof render>): HTMLButtonElement => q(view, '[data-lane-head="you"] button[aria-label="Cut a block"]') as HTMLButtonElement
  const fieldOf = (view: ReturnType<typeof render>): HTMLInputElement => q(view, '[data-draft] input[aria-label="Name the block"]') as HTMLInputElement
  const hour = 64
  const HALF_PAST_ELEVEN = utc("2026-09-21T14:30:00Z")

  test("+ on my lane drafts an hour at the first empty time from now, in place, asking for nothing but a name", () => {
    const { view } = mount(draw)
    fireEvent.click(plusOf(view))
    const draft = laneOf(view, "you").querySelector("[data-draft]") as HTMLElement
    expect([draft.style.top, draft.style.height]).toEqual([`${2.5 * hour}px`, `${hour}px`])
    expect(draft.textContent).toContain("11:30 – 12:30")
    const field = fieldOf(view)
    expect(document.activeElement).toBe(field)
    expect(field.placeholder).toBe("A ticket, a project or a line of text")
    expect(draft.querySelectorAll("input")).toHaveLength(1)
    expect(view.queryAllByRole("dialog")).toHaveLength(0)
  })

  const matchesOf = (view: ReturnType<typeof render>): string[][] => qa(view, "[data-draft] [data-match]").map((row) => [row.querySelector("[data-match-lead]")?.textContent ?? "", row.querySelector("[data-match-title]")?.textContent ?? "", row.getAttribute("aria-selected") ?? ""])

  test("↵ with nothing selected cuts the block with his own words, where it was drafted", () => {
    const { view, dispatched } = mount(draw)
    fireEvent.click(plusOf(view))
    fireEvent.input(fieldOf(view), { target: { value: "ONE-10" } })
    fireEvent.keyDown(fieldOf(view), { key: "Enter" })
    expect(dispatched).toEqual([{ action: "cut", input: { start: HALF_PAST_ELEVEN, end: HALF_PAST_ELEVEN + 3_600_000, name: "ONE-10" } }])
    expect(view.container.querySelector("[data-draft]")).toBeNull()
  })

  test("as he types, the published items that match list under the name: the key and the title, a project led by what it was published as; nothing typed lists nothing", () => {
    const { view } = mount(draw)
    fireEvent.click(plusOf(view))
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
    fireEvent.click(plusOf(view))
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
    fireEvent.click(plusOf(view))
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
    fireEvent.click(plusOf(view))
    fireEvent.input(fieldOf(view), { target: { value: "   " } })
    fireEvent.keyDown(fieldOf(view), { key: "Enter" })
    expect(view.container.querySelector("[data-draft]")).not.toBeNull()
    fireEvent.keyDown(fieldOf(view), { key: "Escape" })
    expect(view.container.querySelector("[data-draft]")).toBeNull()
    fireEvent.click(plusOf(view))
    fireEvent.blur(fieldOf(view))
    expect(view.container.querySelector("[data-draft]")).toBeNull()
    expect(dispatched).toEqual([])
  })

  test("a drag across empty time drafts the block from where it started to where it was dropped, to the quarter hour", () => {
    const { view, dispatched } = mount(draw)
    fireEvent.pointerDown(laneOf(view, "you"), { button: 0, clientY: 3 * hour + 2, pointerId: 1 })
    fireEvent.pointerMove(window, { clientY: 3.75 * hour - 3 })
    const draft = laneOf(view, "you").querySelector("[data-draft]") as HTMLElement
    expect(draft.textContent).toContain("12:00 – 12:45")
    fireEvent.pointerUp(window, {})
    expect([draft.style.top, draft.style.height]).toEqual([`${3 * hour}px`, `${0.75 * hour}px`])
    fireEvent.input(fieldOf(view), { target: { value: "Close the loop" } })
    fireEvent.keyDown(fieldOf(view), { key: "Enter" })
    expect(dispatched).toEqual([{ action: "cut", input: { start: utc("2026-09-21T15:00:00Z"), end: utc("2026-09-21T15:45:00Z"), name: "Close the loop" } }])
  })

  test("a drag stops at the block after the empty time it started in", () => {
    const { view } = mount(draw)
    fireEvent.pointerDown(laneOf(view, "you"), { button: 0, clientY: 3 * hour, pointerId: 1 })
    fireEvent.pointerMove(window, { clientY: 6 * hour })
    fireEvent.pointerUp(window, {})
    expect(q(view, "[data-draft]").textContent).toContain("12:00 – 13:00")
  })

  test("a click on empty time only selects: nothing is drafted and nothing dispatched", () => {
    const { view, dispatched } = mount(draw)
    fireEvent.pointerDown(laneOf(view, "you"), { button: 0, clientY: 3 * hour, pointerId: 1 })
    fireEvent.pointerUp(window, {})
    fireEvent.click(laneOf(view, "you"))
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
    fireEvent.pointerDown(q(view, "[data-empty-span]"), { button: 0, clientY: 2 * hour, pointerId: 1 })
    fireEvent.pointerMove(window, { clientY: 4 * hour })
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
    expect(view.container.querySelector('[data-block="b-loop"]')).toBeNull()
    expect(q(view, '[data-block="b-day"]')).not.toBeNull()
  })

  test("a block's tickets stand under it inside the group, one level deeper", () => {
    const early = block("b-early", "Early start", "2026-09-21T13:00:00Z", "2026-09-21T14:00:00Z", "10:00 – 11:00", { headline: "In progress" })
    const { view } = mount({ ...draw, blocks: [...draw.blocks, early] })
    const group = q(view, '[data-group="group:b-day"]')
    expect([...group.querySelectorAll("[data-depth]")].map((row) => row.getAttribute("data-depth"))).toEqual(["0", "1", "2", "2", "1"])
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
    expect(apart.container.querySelector("[data-group]")).toBeNull()
    expect(q(apart, '[data-block="b-wire"]')).not.toBeNull()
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
    const { view } = mount({ ...draw, blocks: [short] })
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
  test("bare lanes with a + on mine, the now-line, and a dashed Pull from Backlog span from now to the day's end", () => {
    const { view } = mount({ ...draw, blocks: [], workers: [] })
    expect(qa(view, "[data-now-line]")).toHaveLength(1)
    expect(q(view, '[data-lane-head="you"]').querySelector('button[aria-label="Cut a block"]')).not.toBeNull()
    const empty = laneOf(view, "you").querySelector("[data-empty-span]") as HTMLElement
    expect(empty.getAttribute("data-time-band")).toBe("")
    expect(empty.className).toContain("border-dashed")
    expect(empty.style.top).toBe("76.8px")
    expect(empty.style.height).toBe("435.2px")
    expect(empty.textContent).toBe("Pull from Backlog")
    expect(q(view, '[data-lane-head="workers"] [data-count]').textContent).toBe("0")
    expect(laneOf(view, "workers").querySelector("[data-foot-group]")).toBeNull()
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

  test("in a field, ⌘Z is the field's own: the name being typed, a north being written", () => {
    const { view, dispatched } = mount(draw)
    fireEvent.click(q(view, '[data-lane-head="you"] button[aria-label="Cut a block"]'))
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

  test("a corner let go stays gone when the same act is drawn again; the next act raises its own", () => {
    const { view } = mount({ ...draw, corner: moved })
    fireEvent.click(view.getByRole("button", { name: "Dismiss" }))
    const redraw = (drawn: DayDrawLike) => view.rerender(<TendViewProvider runtime={runtimeOf(drawn, slotOf())}><DayView draw={drawn} sessions={[]} frame={null} dispatch={async () => ({})} stage={stage} /></TendViewProvider>)
    return new Promise<void>((done) => setTimeout(() => {
      redraw({ ...draw, corner: moved })
      expect(view.container.querySelector("[data-suggestion]")).toBeNull()
      redraw({ ...draw, corner: { ...moved, key: "undo:1", words: "undone · moved Close the loop to 14:00", press: { action: "redo", label: "Redo", icon: "chevron_r" } } })
      expect(q(view, "[data-suggestion]").textContent).toContain("undone · moved Close the loop to 14:00")
      done()
    }, 200))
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
    fireEvent.click(q(view, '[data-worker="intake"]').querySelector('button[aria-label="More"]') as HTMLElement)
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
    expect(qa(view, "[data-lane-head]")[1]!.querySelector("[data-facts]")?.textContent).toBe("2 need you · 2 working · 1 outside")
  })
})

describe("the Wrap up band (A9)", () => {
  const bandOf = (view: ReturnType<typeof render>): HTMLElement => q(view, "[data-wrap-up]")

  test("it stands across both lanes on the rail at its time, an hour tall: the time, Wrap up, and the headline naming the closure list", () => {
    const { view } = mount(draw)
    const band = bandOf(view)
    expect(band.getAttribute("data-time-band")).toBe("")
    expect(band.parentElement).toBe(q(view, "[data-rail-lanes]"))
    expect(band.style.top).toBe(`${7 * 64}px`)
    expect(band.style.height).toBe("64px")
    expect(band.querySelector("[data-span]")?.textContent).toBe("16:00")
    expect(band.querySelector('span[title="Wrap up"]')?.textContent).toBe("Wrap up")
    expect(band.querySelector("[data-hand]")?.textContent).toBe("1 to close · 1 on the back burner, 3 days · writes the log")
    expect(band.className).not.toMatch(/\bborder-l-/)
  })

  test("a band whose hour does not fit on the rail stands under it, across both lanes, covering no block", () => {
    const { view } = mount({ ...draw, wrapUp: { ...draw.wrapUp, isOnRail: false, timeLabel: "17:00" } })
    const band = bandOf(view)
    expect(band.getAttribute("data-time-band")).toBeNull()
    expect(q(view, "[data-hour-rail]").contains(band)).toBe(false)
    expect(band.querySelector("[data-span]")?.textContent).toBe("17:00")
    expect(within(band).getByRole("button", { name: "Wrap up" })).toBeDefined()
  })

  test("its lead is a worded pill with the moon — the one-off a band carries — and asks the daemon to wrap up", () => {
    const { view, dispatched } = mount(draw)
    const pill = within(bandOf(view)).getByRole("button", { name: "Wrap up" })
    expect(pill.textContent).toBe("Wrap up")
    expect(pill.querySelector("svg")).not.toBeNull()
    fireEvent.click(pill)
    expect(dispatched).toEqual([{ action: "wrapUp", input: {} }])
  })

  test("once the day is wrapped up the pill waits, saying why, and a press on it dispatches nothing", () => {
    const reason = "The day is already wrapped up: it ran at 17:00."
    const { view, dispatched } = mount({ ...draw, wrapUp: { ...draw.wrapUp, state: "settled", headline: "Wrapped up 17:00 · 2 to Later · 1 to the log", press: { ...draw.wrapUp.press, reason } } })
    const pill = within(bandOf(view)).getByRole("button", { name: "Wrap up" }) as HTMLButtonElement
    expect(pill.disabled).toBe(true)
    fireEvent.click(pill)
    expect(dispatched).toEqual([])
    expect(bandOf(view).querySelector("[data-hand]")?.textContent).toBe("Wrapped up 17:00 · 2 to Later · 1 to the log")
  })

  test("its ⋯ holds Skip tonight, Change the time and last night's report; Skip tonight asks the daemon, and the report waits on its story", () => {
    const { view, dispatched } = mount(draw)
    fireEvent.click(bandOf(view).querySelector('button[aria-label="More"]') as HTMLElement)
    expect(view.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Skip tonight", "Change the time", "Open last night's report"])
    expect(view.getByRole("menuitem", { name: "Open last night's report" }).getAttribute("aria-disabled")).toBe("true")
    fireEvent.click(view.getByRole("menuitem", { name: "Skip tonight" }))
    expect(dispatched).toEqual([{ action: "skipTonight", input: {} }])
  })

  test("Change the time opens Day's settings sheet in place, where the Wrap up time is; without the settings on the stage it waits and says so", () => {
    const settings: NonNullable<RegionStage["settings"]> = {
      schema: { zone: { kind: "text", title: "Time zone" }, wrapUp: { kind: "text", title: "Wrap up", default: "" } },
      values: { zone: "America/Argentina/Buenos_Aires", wrapUp: "" },
      file: "/Users/sample/.config/tend/contexts/day/settings.json",
      machines: [],
      configure: async () => {},
      fix: async () => {},
    }
    const staged = mount(draw, "", { ...stage, settings })
    fireEvent.click(bandOf(staged.view).querySelector('button[aria-label="More"]') as HTMLElement)
    fireEvent.click(staged.view.getByRole("menuitem", { name: "Change the time" }))
    expect(staged.view.container.querySelector("[data-day-settings]")).not.toBeNull()
    expect(staged.dispatched).toEqual([])
    cleanup()
    const bare = mount(draw)
    fireEvent.click(bandOf(bare.view).querySelector('button[aria-label="More"]') as HTMLElement)
    expect(bare.view.getByRole("menuitem", { name: "Change the time" }).getAttribute("title")).toBe("This Tend lists no settings for Day.")
  })

  test("⌘⇧W asks the daemon to wrap up; not in a field, and not once the day is wrapped up", () => {
    const live = mount(draw)
    fireEvent.keyDown(document.body, { key: "w", metaKey: true, shiftKey: true })
    expect(live.dispatched).toEqual([{ action: "wrapUp", input: {} }])
    cleanup()
    const wrapped = mount({ ...draw, wrapUp: { ...draw.wrapUp, press: { ...draw.wrapUp.press, reason: "The day is already wrapped up: it ran at 17:00." } } })
    fireEvent.keyDown(document.body, { key: "W", metaKey: true, shiftKey: true })
    expect(wrapped.dispatched).toEqual([])
  })

  test("what the daemon refused of Wrap up is said in place", async () => {
    const { view, dispatched } = mount(draw, "The day is already wrapped up: it ran at 17:00.")
    fireEvent.click(within(bandOf(view)).getByRole("button", { name: "Wrap up" }))
    expect(dispatched).toEqual([{ action: "wrapUp", input: {} }])
    await waitFor(() => expect(view.getByRole("alert").textContent).toBe("The day is already wrapped up: it ran at 17:00."))
  })
})

describe("the AFK rail and its band (A13)", () => {
  const railOf = (slot: HTMLElement): HTMLElement => slot.querySelector("[data-afk-rail]") as HTMLElement
  const doubled = {
    fromLabel: "12:00",
    headline: "Doubled from 12:00 · questions go to each worker's double · only Back ends it",
    press: { action: "back", label: "Back", icon: "home" as const },
    menu: [
      { label: "Show every handover", action: "showHandovers", reason: "Handovers are not built yet (slice 4)." },
      { label: "Show the record", action: "showRecord", reason: "The record of what doubles did is not built yet (slice 4)." },
      { label: "Open the meeting", action: "openMeeting", reason: "No meeting started this: the rail did." },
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
    expect(band.querySelector("[data-hand]")?.textContent).toBe("Doubled from 12:00 · questions go to each worker's double · only Back ends it")
    expect(band.querySelector("[data-span]")?.textContent).toBe("12:00")
    expect(q(view, "[data-hour-rail]").contains(band)).toBe(false)
    expect(band.compareDocumentPosition(q(view, '[data-lane="you"]')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(band.className).not.toMatch(/\bborder-l-/)
  })

  test("its lead is Back as a worded pill with its glyph, and it asks the daemon to come back", async () => {
    const { view, dispatched } = mount(on)
    const pill = within(q(view, "[data-doubled]")).getByRole("button", { name: "Back" })
    expect(pill.textContent).toBe("Back")
    expect(pill.querySelector("svg")).not.toBeNull()
    fireEvent.click(pill)
    await waitFor(() => expect(dispatched).toEqual([{ action: "back", input: {} }]))
  })

  test("its ⋯ holds the handovers, the record and the meeting, each waiting with its reason", () => {
    const { view, dispatched } = mount(on)
    fireEvent.click(q(view, "[data-doubled]").querySelector('button[aria-label="More"]') as HTMLElement)
    const items = view.getAllByRole("menuitem")
    expect(items.map((item) => item.textContent)).toEqual(["Show every handover", "Show the record", "Open the meeting"])
    expect(items.map((item) => item.getAttribute("aria-disabled"))).toEqual(["true", "true", "true"])
    fireEvent.click(items[0]!)
    expect(dispatched).toEqual([])
  })

  test("what the daemon refused of the rail is said in place", async () => {
    const { slot, view } = mount(draw, "AFK is already on: doubled from 12:00. Only Back ends it.")
    fireEvent.click(within(railOf(slot)).getByRole("radio", { name: "on" }))
    await waitFor(() => expect(view.getByRole("alert").textContent).toBe("AFK is already on: doubled from 12:00. Only Back ends it."))
  })
})
