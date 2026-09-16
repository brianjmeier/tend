/**
 * The Backlog's own ⌘K: the ruled sections in order — Needs you only while
 * something needs Brian · Filters · This ticket over the highlighted row ·
 * Page · Jump to — typing narrowing all of them, a filter word opening its
 * values inline, and every filter choice a `filters` dispatch the daemon
 * saves so the next read is narrower.
 */

import { describe, expect, test } from "bun:test"

import { backlogCommandCenter, chosen, type CommandCenterOptions } from "./command-center"
import { NOT_DONE } from "./presentation"
import { drawOf } from "./testing/board"
import { NOW, type World } from "./testing/world"

const world: World = {
  now: NOW,
  tickets: [
    { id: "THE-1", title: "Stream the board", status: "inProgress", priority: "medium", project: "Tend", remembered: { specced: true } },
    { id: "THE-2", title: "Fold the sidebar", status: "prioritized", remembered: { draft: { body: "## Spec", why: "it splits the ticket" } } },
    { id: "THE-3", title: "A ticket nobody read", status: "backlog", project: "Relay" },
  ],
}

type Happened = { kind: "dispatched"; action: string; input: object } | { kind: "opened"; id: string; how?: "beside" } | { kind: "folded"; plate: string } | { kind: "copied"; text: string } | { kind: "outside"; url: string }

const standing = (over: Partial<World> = {}, highlighted: string | null = null) => {
  const draw = drawOf({ ...world, ...over })
  const happened: Happened[] = []
  const options: CommandCenterOptions = {
    draw,
    highlighted: highlighted === null ? null : draw.rows.find((row) => row.id === highlighted) ?? null,
    folds: { later: true, notNow: true },
    dispatch: (action, input) => { happened.push({ kind: "dispatched", action, input }) },
    open: (id, how) => { happened.push({ kind: "opened", id, ...(how === undefined ? {} : { how }) }) },
    openPr: () => {},
    openOutside: (url) => { happened.push({ kind: "outside", url }) },
    copy: (text) => { happened.push({ kind: "copied", text }) },
    fold: (plate) => { happened.push({ kind: "folded", plate }) },
  }
  const mode = backlogCommandCenter(options)
  return { mode, happened, sections: (text = "") => mode.search(text) }
}

describe("the sections", () => {
  test("stand in the ruled order, Needs you first while something needs Brian", () => {
    expect(standing().sections().map((section) => section.label)).toEqual(["Needs you", "Filters", "Page", "Jump to"])
    expect(standing({}, "THE-1").sections().map((section) => section.label)).toEqual(["Needs you", "Filters", "This ticket", "Page", "Jump to"])
  })

  test("Needs you is absent while nothing needs him", () => {
    const quiet = standing({ tickets: world.tickets.filter((ticket) => ticket.id !== "THE-2") })
    expect(quiet.sections().map((section) => section.label)).toEqual(["Filters", "Page", "Jump to"])
  })

  test("Needs you opens the ticket's desk", () => {
    const tend = standing()
    tend.sections()[0]!.rows[0]!.onSelect()
    expect(tend.happened).toEqual([{ kind: "opened", id: "THE-2" }])
  })

  test("typing narrows every section", () => {
    const sections = standing({}, "THE-1").sections("fold")
    expect(sections.find((section) => section.label === "Jump to")?.rows.map((row) => row.title)).toEqual(["THE-2 Fold the sidebar"])
    expect(sections.find((section) => section.label === "Page")?.rows.map((row) => row.title)).toEqual(["Unfold Later", "Unfold Not now"])
    expect(sections.find((section) => section.label === "Needs you")?.rows).toHaveLength(1)
  })
})

describe("Filters", () => {
  test("at rest lists the four facets with what stands; a facet row opens its values", () => {
    const filters = standing().sections().find((section) => section.label === "Filters")!
    expect(filters.rows.map((row) => `${row.title} · ${row.subtitle}`)).toEqual(["Assignee · Me", "Cycle · Current", "Status · Not done", "Project · Any"])
    const values = filters.rows[1]!.onSelect()
    expect(values?.title).toBe("Filter by cycle")
  })

  test("typing `cycle` opens the cycle's values inline — relative first with their numbers, a literal number after with its dates", () => {
    const filters = standing().sections("cycle").find((section) => section.label === "Filters")!
    expect(filters.rows.map((row) => row.title)).toEqual(["Current", "Next", "Previous", "Any", "41", "42", "43"])
    expect(filters.rows[0]?.subtitle).toBe("Cycle 42")
    expect(filters.rows[0]?.checked).toBe(true)
    expect(filters.rows[5]?.subtitle).toBe("2026-09-08 → 2026-09-21")
  })

  test("typing `assignee` lists Me, the members, Anyone and Unassigned; `status` the statuses; `project` the projects", () => {
    expect(standing().sections("assignee").find((section) => section.label === "Filters")?.rows.map((row) => row.title)).toEqual(["Me", "Alan", "Mariana", "Anyone", "Unassigned"])
    expect(standing().sections("status").find((section) => section.label === "Filters")?.rows.map((row) => row.title)).toEqual(["Triage", "Backlog", "Prioritized", "In progress", "In review", "Done"])
    expect(standing().sections("project").find((section) => section.label === "Filters")?.rows.map((row) => row.title)).toEqual(["Tend", "Relay", "Any"])
  })

  test("choosing a value dispatches `filters` with the next selection and keeps the center open", () => {
    const tend = standing()
    const next = tend.sections("cycle next").find((section) => section.label === "Filters")!.rows[0]!.onSelect()
    expect(tend.happened).toEqual([{ kind: "dispatched", action: "filters", input: { clauses: [{ assignee: "me", status: NOT_DONE, cycle: "next" }, { cycle: "next", status: NOT_DONE }] } }])
    expect(next?.title).toBe("Backlog")
  })

  test("a status toggles inside the not-done set; Anyone and Any clear their facet; an empty filter grows its first clause", () => {
    expect(chosen([{ assignee: "me", status: NOT_DONE }], "status", "inReview")).toEqual([{ assignee: "me", status: NOT_DONE.filter((status) => status !== "inReview") }])
    expect(chosen([{ assignee: "me" }], "status", "done")).toEqual([{ assignee: "me", status: [...NOT_DONE, "done"] }])
    expect(chosen([{ assignee: "me", cycle: "current" }], "assignee", "anyone")).toEqual([{ cycle: "current" }])
    expect(chosen([{ cycle: "current" }], "cycle", "any")).toEqual([{}])
    expect(chosen([], "project", "Tend")).toEqual([{ project: "Tend" }])
  })

  test("Save as default and Reset live under Page and dispatch `filters`", () => {
    const tend = standing({ filter: { clauses: [{ assignee: "anyone" }] } })
    const page = tend.sections().find((section) => section.label === "Page")!
    page.rows.find((row) => row.title === "Save as default")!.onSelect()
    page.rows.find((row) => row.title === "Reset filters")!.onSelect()
    expect(tend.happened).toEqual([{ kind: "dispatched", action: "filters", input: { saveAsDefault: true } }, { kind: "dispatched", action: "filters", input: { reset: true } }])
    expect(standing().sections().find((section) => section.label === "Page")?.rows.find((row) => row.title === "Save as default")?.disabled).toBe(true)
  })
})

describe("This ticket", () => {
  test("lists the highlighted row's verbs: its press, the moves, the priority steps, Not now, Open beside, Open in Linear, Copy id", () => {
    const tend = standing({}, "THE-1")
    const rows = tend.sections().find((section) => section.label === "This ticket")!.rows
    expect(rows.map((row) => row.title)).toEqual([
      "Start", "Spec again", "Move to Next", "Move to Later", "Priority up · High", "Priority down · Low",
      "Priority · Urgent", "Priority · High", "Priority · Low", "Priority · None",
      "Not now", "Open beside", "Open in Linear", "Copy id",
    ])
    rows.find((row) => row.title === "Move to Next")!.onSelect()
    rows.find((row) => row.title === "Priority up · High")!.onSelect()
    rows.find((row) => row.title === "Not now")!.onSelect()
    rows.find((row) => row.title === "Open beside")!.onSelect()
    rows.find((row) => row.title === "Copy id")!.onSelect()
    expect(tend.happened).toEqual([
      { kind: "dispatched", action: "update", input: { id: "THE-1", patch: { status: "prioritized" } } },
      { kind: "dispatched", action: "update", input: { id: "THE-1", patch: { priority: "high" } } },
      { kind: "dispatched", action: "notNow", input: { id: "THE-1" } },
      { kind: "opened", id: "THE-1", how: "beside" },
      { kind: "copied", text: "THE-1" },
    ])
  })

  test("a held spec's row leads with Post", () => {
    const rows = standing({}, "THE-2").sections().find((section) => section.label === "This ticket")!.rows
    expect(rows[0]?.title).toBe("Post")
  })
})

describe("Page", () => {
  test("the lanes' modes, Refresh and the folds dispatch and fold", () => {
    const tend = standing()
    const page = tend.sections().find((section) => section.label === "Page")!
    expect(page.rows.filter((row) => row.checked).map((row) => row.title)).toEqual(["Spec lane · off", "Start lane · off"])
    page.rows.find((row) => row.title === "Spec lane · on")!.onSelect()
    page.rows.find((row) => row.title === "Refresh")!.onSelect()
    page.rows.find((row) => row.title === "Unfold Later")!.onSelect()
    expect(tend.happened).toEqual([
      { kind: "dispatched", action: "setSwitch", input: { name: "speccing", mode: "on" } },
      { kind: "dispatched", action: "refresh", input: {} },
      { kind: "folded", plate: "later" },
    ])
  })
})
