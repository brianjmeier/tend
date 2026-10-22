
import { describe, expect, test } from "bun:test"

import { backlogMenu, backlogNavigationOf, backlogSearchCatalog, backlogSearchRecords, detailOf, filterChipsOf, presentBacklog, stateFactOf, subtitleOf, verbOf, type FilterState } from "./presentation"
import { nodesOf, pageOf } from "./page"
import { PRESS_LABEL } from "./view-presentation"
import { drawOf, projectsKnown, rowsOf, seen, seenTicket } from "./testing/board"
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

  test("Retry names no ticket: it retries every spec worker that could not leave", () => {
    expect(verbOf({ id: "THE-1", press: "retry" })).toEqual({ id: "retry", label: PRESS_LABEL.retry, action: "retry", input: {} })
  })
})

describe("what the shell reads", () => {
  const draw = drawOf(world)

  test("the sidebar lists what needs Brian, then what runs, plates in order; a resting ticket waits on the page and in ⌘K", () => {
    const rows = backlogNavigationOf(draw)
    expect(rows.map((row) => row.id)).toEqual(["THE-4", "THE-2", "THE-10", "THE-3", "THE-5", "THE-1", "THE-8"])
    expect(rows.map((row) => row.state)).toEqual(["needs", "needs", "broken", "needs", "needs", "working", "working"])
    expect(rows.every((row) => "desk" in row.target && row.target.desk === row.id)).toBe(true)
    expect(backlogSearchRecords(draw.rows).map((record) => record.id)).toContain("ticket:THE-7")
    expect(presentBacklog({ draw, sessions: [], now: 0 }).navigation?.rows).toEqual(rows)
  })

  test("two shown tickets of one project stand under it, in its most urgent child's state, opening that project's desk; an idle sibling makes no parent", () => {
    const shared: World = { now: NOW, tickets: [
      { id: "THE-1", title: "Stream the board", status: "inProgress", project: "Tend", remembered: { specced: true, sessions: { start: { id: "builder-1" } } } },
      { id: "THE-2", title: "Split the queue", status: "prioritized", project: "Tend", remembered: { draft: { body: "## Spec" } } },
      { id: "THE-3", title: "Rename the relay", status: "inProgress", project: "Relay", remembered: { specced: true, sessions: { start: { id: "builder-3" } } } },
      { id: "THE-4", title: "A ticket nobody read", status: "backlog", project: "Relay" },
    ] }
    const rows = backlogNavigationOf(drawOf(shared))
    expect(rows.map((row) => [row.id, row.parent ?? null])).toEqual([["project:project-Tend", null], ["THE-2", "project:project-Tend"], ["THE-1", "project:project-Tend"], ["THE-3", null]])
    expect(rows[0]).toEqual({ id: "project:project-Tend", title: "Tend", state: "needs", target: { desk: "project:project-Tend" } })
  })

  test("a sub-ticket that needs Brian follows its parent and nests under it; the parent shows the tree's state", () => {
    const nested: World = { now: NOW, tickets: [
      { id: "THE-1", title: "The board", status: "inProgress", remembered: { specced: true } },
      { id: "THE-2", title: "A child that asks", status: "inProgress", parent: "THE-1", remembered: { specced: true, sessions: { start: { id: "builder-2" } }, ask: { question: "Which relay?" } } },
      { id: "THE-3", title: "A resting child", status: "inProgress", parent: "THE-1" },
    ] }
    expect(backlogNavigationOf(drawOf(nested))).toEqual([
      { id: "THE-1", title: "THE-1 The board", state: "needs", target: { desk: "THE-1" } },
      { id: "THE-2", title: "THE-2 A child that asks", state: "needs", target: { desk: "THE-2" }, parent: "THE-1" },
    ])
  })

  test("a headline splits into its state word and its detail — the worker's reason after `held:`, nothing where the state stands alone", () => {
    const held = rowsOf(world).find((row) => row.id === "THE-3")!
    expect(stateFactOf(held)).toBe("Build ready")
    expect(detailOf(held)).toBe("held: touches auth")
    const building = rowsOf(world).find((row) => row.id === "THE-1")!
    expect(stateFactOf(building)).toBe("Building")
    expect(detailOf(building)).toBe("")
  })

  test("⌘K's records carry the state word, the dot, the age, the verb and the fact card; the catalog adds the Filter… row", () => {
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
    const project = filter({ current: [{ project: "8f2c-tend" }], choices: { projects: [{ id: "8f2c-tend", name: "Tend" }] } })
    expect(filterChipsOf(project).groups).toEqual([[{ facet: "project", text: "Project · Tend" }]])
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
  test("lists every plate's rows once, Not now last; inside a plate what needs Brian, then what runs, then the rest", () => {
    expect(seen(world).map((row) => row.id)).toEqual(["THE-4", "THE-2", "THE-10", "THE-1", "THE-8", "THE-7", "THE-3", "THE-5", "THE-6", "THE-9"])
  })

  test("an Asks you row tops its plate whatever its priority; at rest a ticket ready to start leads, then the plate's own order", () => {
    const plate: World = { now: NOW, tickets: [
      { id: "THE-1", title: "Urgent, unspecced", status: "inProgress", priority: "urgent" },
      { id: "THE-2", title: "Low, asks", status: "inProgress", priority: "low", remembered: { specced: true, sessions: { start: { id: "builder-2" } }, ask: { question: "Which relay?" } } },
      { id: "THE-3", title: "Medium, specced", status: "inProgress", priority: "medium", remembered: { specced: true } },
      { id: "THE-4", title: "High, in review", status: "inReview", priority: "high" },
    ] }
    expect(seen(plate).map((row) => row.id)).toEqual(["THE-2", "THE-3", "THE-4", "THE-1"])
  })

  test("inside a plate and its attention, two tickets of a project share one headed cell in the projects' order; one alone and the project-less are unheaded", () => {
    const filed: World = { now: NOW, projects: ["Relay", "Tend"], tickets: [
      { id: "THE-1", title: "One", status: "inProgress", priority: "high", project: "Tend" },
      { id: "THE-2", title: "Two", status: "inProgress", priority: "high" },
      { id: "THE-3", title: "Three", status: "inProgress", priority: "low", project: "Tend" },
      { id: "THE-4", title: "Four", status: "inProgress", priority: "low", project: "Relay" },
    ] }
    const page = pageOf(rowsOf(filed), projectsKnown(filed))
    const cells = page.now.tiers.flatMap((tier) => tier.cells).map((cell) => ({ project: cell.project?.name ?? null, headed: cell.headed, rows: cell.rows.map((row) => row.item.row.id) }))
    expect(cells).toEqual([{ project: "Relay", headed: false, rows: ["THE-4"] }, { project: "Tend", headed: true, rows: ["THE-1", "THE-3"] }, { project: null, headed: false, rows: ["THE-2"] }])
    expect(nodesOf(page.now)).toHaveLength(4)
  })

  test("a ticket names the project it comes with: before the team's projects are read, two share a headed cell and ⌘K finds them by it", () => {
    const unread: World = { now: NOW, projects: [], tickets: [{ id: "THE-1", status: "inProgress", project: "Tend" }, { id: "THE-2", status: "inProgress", project: "Tend" }] }
    expect(rowsOf(unread).map((row) => row.project?.name)).toEqual(["Tend", "Tend"])
    expect(pageOf(rowsOf(unread), []).now.tiers.flatMap((tier) => tier.cells).map((cell) => ({ project: cell.project?.name, headed: cell.headed }))).toEqual([{ project: "Tend", headed: true }])
    expect(backlogSearchRecords(rowsOf(unread)).find((record) => record.id === "ticket:THE-1")).toMatchObject({ subtitle: "Tend", keywords: expect.arrayContaining(["Tend"]) })
  })

  test("a ticket in a completed project still names it, filed after the open projects", () => {
    const closed: World = { now: NOW, projects: ["Relay"], tickets: [
      { id: "THE-1", status: "inProgress", priority: "high", project: "Shipped" },
      { id: "THE-2", status: "inProgress", priority: "low", project: "Shipped" },
      { id: "THE-3", status: "inProgress", priority: "low", project: "Relay" },
    ] }
    expect(rowsOf(closed).map((row) => [row.id, row.project?.name])).toEqual([["THE-1", "Shipped"], ["THE-2", "Shipped"], ["THE-3", "Relay"]])
    const cells = pageOf(rowsOf(closed), projectsKnown(closed)).now.tiers.flatMap((tier) => tier.cells).map((cell) => ({ project: cell.project?.name, headed: cell.headed }))
    expect(cells).toEqual([{ project: "Relay", headed: false }, { project: "Shipped", headed: true }])
  })
})

describe("station trouble on a row", () => {
  const troubled = (ticket: World["tickets"][number]) => rowsOf({ now: NOW, tickets: [ticket] })[0]!
  const HEADLINE = "station trouble · the station could not take its report · with the Backlog lead"

  test("a ticket whose spec worker runs keeps Stop while the trouble stands", () => {
    expect(troubled({ id: "THE-1", status: "backlog", remembered: { sessions: { spec: { id: "spec-1" } }, trouble: "the station could not take its report" } })).toMatchObject({ press: "stop", state: "working", headline: HEADLINE })
  })

  test("an in-review ticket is offered no Start while the trouble stands", () => {
    expect(troubled({ id: "THE-1", status: "inReview", remembered: { specced: true, pr: { id: "#212" }, trouble: "the station could not take its report" } })).toMatchObject({ press: null, headline: HEADLINE })
  })

  test("a stalled spec keeps Retry spec, still needs Brian and keeps saying why while the trouble stands", () => {
    expect(troubled({ id: "THE-1", status: "backlog", remembered: { specStalled: "no seat free", trouble: "the station could not take its report" } })).toMatchObject({ press: "retrySpec", state: "needs", headline: "Spec did not start · no seat free" })
  })
})
