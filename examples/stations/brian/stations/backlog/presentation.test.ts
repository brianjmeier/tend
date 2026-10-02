/**
 * What the shell reads off the Backlog: the dot each row wears (amber only
 * where Brian is needed — never for a wait on another session), the
 * sidebar's rows, ⌘K's records and the `Filter…` row, the subtitle, the
 * menu, and the filter as chips. Spoken over a world (`testing/world.ts`):
 * what Linear says, what Tend remembers.
 */

import { describe, expect, test } from "bun:test"

import { backlogMenu, backlogRowsOf, backlogSearchCatalog, backlogSearchRecords, detailOf, filterChipsOf, presentBacklog, stateFactOf, subtitleOf, verbOf, type FilterState } from "./presentation"
import { drawOf, rowsOf, seen, seenTicket } from "./testing/board"
import { NOW, type World } from "./testing/world"

const world: World = {
  now: NOW,
  switches: { speccing: "on", starting: "off" },
  tickets: [
    { id: "THE-1", title: "Stream the board", status: "inProgress", priority: "high", project: "Tend", remembered: { specced: true, sessions: { start: { id: "builder-1" } } } },
    { id: "THE-2", title: "Rename the relay", status: "inProgress", priority: "medium", remembered: { specced: true, sessions: { start: { id: "builder-2" } }, ask: { question: "Keep the old name as an alias?", kind: "confirm" } } },
    { id: "THE-3", title: "Fold the sidebar", status: "prioritized", priority: "medium", remembered: { landing: { by: "start", land: false, why: "touches auth" }, specced: true, sessions: { start: { id: "builder-3", state: "resting" } } } },
    { id: "THE-4", title: "Split the queue", status: "inProgress", priority: "urgent", remembered: { draft: { body: "## Spec\nSplit it." } } },
    { id: "THE-5", title: "Retire Planner", status: "backlog", remembered: { gaveUp: true } },
    { id: "THE-6", title: "A ticket nobody read", status: "backlog", priority: "low", project: "Tend" },
    /* The builder opened its PR and is still remembered: the ticket is with its pull request now — In review, the PR its lead, the builder a crew chip. */
    { id: "THE-7", title: "Ship the desk", status: "inReview", priority: "high", remembered: { specced: true, sessions: { start: { id: "builder-7", state: "resting" } }, pr: { id: "#212", url: "https://github.com/acme/repo/pull/212" } } },
    { id: "THE-8", title: "Waits on its builder", status: "inProgress", priority: "low", remembered: { specced: true, sessions: { spec: { id: "spec-8", state: "resting" }, start: { id: "builder-8" } }, wait: "Waiting on builder" } },
    { id: "THE-9", title: "Not this quarter", status: "backlog", remembered: { muted: true } },
    { id: "THE-10", title: "A start the daemon refused", status: "inProgress", remembered: { specced: true, refusal: "no seat free on dev-example" } },
  ],
}

describe("the dot before a row", () => {
  test("amber only where Brian is needed: an ask to him, a proposal, a draft, a failure that gave up", () => {
    expect(seenTicket(world, "THE-2").dot).toBe("needs")
    expect(seenTicket(world, "THE-3").dot).toBe("needs")
    expect(seenTicket(world, "THE-4").dot).toBe("needs")
    expect(seenTicket(world, "THE-5").dot).toBe("needs")
  })

  test("green while a lane works, red for a refused start, hollow at rest", () => {
    expect(seenTicket(world, "THE-1").dot).toBe("working")
    expect(seenTicket(world, "THE-10").dot).toBe("broken")
    expect(seenTicket(world, "THE-6").dot).toBe("resting")
    expect(seenTicket(world, "THE-7").dot).toBe("resting")
    expect(seenTicket(world, "THE-9").dot).toBe("resting")
  })

  test("a wait on another session is never attention: the row keeps its lane's dot and stays out of Needs you", () => {
    const waiting = seenTicket(world, "THE-8")
    expect(waiting.dot).toBe("working")
    const record = backlogSearchRecords(rowsOf(world)).find((candidate) => candidate.id === "ticket:THE-8")!
    expect(record.state).toBe("working")
    expect(record.word).toBe("Building")
  })

  test("an In review ticket whose builder is still remembered is with its pull request: In review, resting, Open PR as its lead", () => {
    const inReview = seenTicket(world, "THE-7")
    expect(inReview.headline).toBe("In review")
    expect(inReview.dot).toBe("resting")
    expect(inReview.lead).toBe("Open PR")
  })
})

describe("the lead", () => {
  test("is the situation's verb, and Open PR on an In review row whose builder opened one", () => {
    expect(seenTicket(world, "THE-2").lead).toBe("Answer")
    expect(seenTicket(world, "THE-3").lead).toBe("Open")
    expect(seenTicket(world, "THE-4").lead).toBe("Post")
    expect(seenTicket(world, "THE-6").lead).toBe("Spec")
    expect(seenTicket(world, "THE-7").lead).toBe("Open PR")
    expect(seenTicket(world, "THE-9").lead).toBe("Unmute")
    expect(seenTicket(world, "THE-1").lead).toBeNull()
  })

  test("⌘K's verb is the press with the ticket's id; Answer and Open PR are no verbs", () => {
    const rows = rowsOf(world)
    expect(verbOf(rows.find((row) => row.id === "THE-3")!)).toEqual({ id: "open", label: "Open", action: "open", input: { id: "THE-3" } })
    expect(verbOf(rows.find((row) => row.id === "THE-2")!)).toBeNull()
    expect(verbOf(rows.find((row) => row.id === "THE-7")!)).toBeNull()
  })
})

describe("what the shell reads", () => {
  const draw = drawOf(world)

  test("the sidebar lists Now and Next in the page's order and what needs Brian elsewhere — the shell ranks them — `needs` only where the ruling puts it", () => {
    const rows = backlogRowsOf(draw.rows)
    expect(rows.map((row) => row.id)).toEqual(["THE-7", "THE-4", "THE-1", "THE-2", "THE-8", "THE-10", "THE-3", "THE-5"])
    expect(rows.filter((row) => row.state === "needs").map((row) => row.id)).toEqual(["THE-4", "THE-2", "THE-3", "THE-5"])
    expect(rows.every((row) => "desk" in row.target && row.target.desk === row.id)).toBe(true)
    expect(rows.find((row) => row.id === "THE-8")?.state).toBe("working")
  })

  test("a headline splits into its state word and its detail — the worker's reason after `held:`, nothing where the state stands alone", () => {
    const held = rowsOf(world).find((row) => row.id === "THE-3")!
    expect(stateFactOf(held)).toBe("Build ready")
    expect(detailOf(held)).toBe("held: touches auth")
    const building = rowsOf(world).find((row) => row.id === "THE-1")!
    expect(stateFactOf(building)).toBe("Building")
    expect(detailOf(building)).toBe("")
  })

  test("⌘K's records carry the state word, the dot, the age, the verb and the fact card; the catalog adds the Filter… row and the backlog by project", () => {
    const records = backlogSearchRecords(draw.rows)
    const asked = records.find((record) => record.id === "ticket:THE-2")!
    expect(asked.title).toBe("THE-2 Rename the relay")
    expect(asked.word).toBe("Asks you")
    expect(asked.state).toBe("needs")
    expect(asked.age).toBe("1h")
    expect(asked.target).toEqual({ desk: "THE-2" })
    expect(records.find((record) => record.id === "ticket:THE-3")?.verbs).toEqual([{ id: "open", label: "Open", action: "open", input: { id: "THE-3" } }])
    expect(records.find((record) => record.id === "ticket:THE-7")?.keywords).toContain("#212")
    const catalog = backlogSearchCatalog(records)
    expect(catalog.map((section) => section.label)).toEqual(["Tickets", "Backlog filters"])
    expect(catalog[1]?.rows).toEqual([
      expect.objectContaining({ id: "filters", title: "Filter tickets…", target: { desk: "filters" } }),
      expect.objectContaining({ id: "refinement", title: "Backlog by project", target: { desk: "refinement" } }),
    ])
  })

  test("the subtitle: the source, the count, the unspecced, the lanes' modes, the read", () => {
    expect(subtitleOf(draw, Date.parse(NOW))).toBe("Linear · THE · 10 listed · 3 no spec · spec on · start off · read 12m ago")
  })

  test("the menu: Spec lane · Start lane as controls, Refresh", () => {
    const menu = backlogMenu(draw)
    expect(menu.map((entry) => entry.label)).toEqual(["Spec lane", "Start lane", "Refresh"])
    expect(menu[0]?.control?.value).toBe("on")
    expect(menu[0]?.control?.input("on")).toEqual({ name: "speccing", mode: "on" })
    expect(menu[0]?.action).toBe("setSwitch")
  })

  test("a draw that is not the Backlog's presents nothing", () => {
    expect(presentBacklog({ draw: { rows: "no" }, sessions: [], now: 0 })).toEqual({})
    expect(presentBacklog({ draw, sessions: [], now: 0 }).navigation?.label).toBe("Backlog")
  })
})

describe("the filter as chips", () => {
  const filter = (over: Partial<FilterState>): FilterState => ({ ...drawOf(world).filter, ...over })

  test("the default: Me and Not done, or Cycle · Current with its number faint, marked ✓ default", () => {
    const readout = filterChipsOf(filter({}))
    expect(readout.groups.map((group) => group.map((chip) => chip.text))).toEqual([["Me", "Status · Not done"], ["Cycle · Current", "Status · Not done"]])
    expect(readout.groups[1]?.[0]).toEqual({ facet: "cycle", text: "Cycle · Current", faint: "42" })
    expect(readout.groups[0]?.[0]?.facet).toBe("assignee")
    expect(readout.hidden).toBe(0)
    expect(readout.standing).toBe("✓ default")
    expect(readout.listed).toBe("10 listed")
  })

  test("values are capitalized words — Anyone, Unassigned, a name — and a literal cycle number is faint", () => {
    const readout = filterChipsOf(filter({ current: [{ assignee: "anyone", cycle: "41" }, { assignee: "unassigned", project: "Tend" }], isDefault: false }))
    expect(readout.groups.map((group) => group.map((chip) => chip.text))).toEqual([["Anyone", "Cycle ·"], ["Unassigned", "Project · Tend"]])
    const named = filter({ current: [{ assignee: "75288669-fad6" }], choices: { assignees: [{ id: "75288669-fad6", name: "Dani" }] } })
    expect(filterChipsOf(named).groups).toEqual([[{ facet: "assignee", text: "Dani" }]])
    expect(filterChipsOf(filter({ current: [{ status: ["inProgress", "inReview"] }] })).groups).toEqual([[{ facet: "status", text: "Status · In progress, In review" }]])
    expect(readout.groups[0]?.[1]).toEqual({ facet: "cycle", text: "Cycle ·", faint: "41" })
    expect(readout.standing).toBe("edited")
  })

  test("past four chips the rest fold to +N, and widening prints the cost", () => {
    const readout = filterChipsOf(filter({ current: [{ assignee: "me", cycle: "current", status: ["inProgress"], project: "Tend" }, { assignee: "alan", cycle: "next" }], listed: 947, cost: "slow", isDefault: false }))
    expect(readout.groups.flat()).toHaveLength(4)
    expect(readout.hidden).toBe(2)
    expect(readout.listed).toBe("947 listed · slow")
  })
})

describe("the page, seen", () => {
  test("lists every plate's rows once, in the page's order, Not now last", () => {
    expect(seen(world).map((row) => row.id)).toEqual(["THE-7", "THE-4", "THE-1", "THE-2", "THE-8", "THE-10", "THE-3", "THE-6", "THE-5", "THE-9"])
  })
})
