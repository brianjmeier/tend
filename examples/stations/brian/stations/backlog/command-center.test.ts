
import { describe, expect, test } from "bun:test"

import { backlogCommandCenter, ticketRows, type CommandCenterOptions } from "./command-center"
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
  test("Builds once specced lists exactly the tickets that build once specced, and opens each one's desk", () => {
    const tend = standing({ tickets: [...world.tickets, { id: "THE-4", title: "Flaky: e2e", status: "inProgress", remembered: { buildsOnceSpecced: true } }, { id: "THE-5", title: "Retry the flake", status: "backlog", remembered: { buildsOnceSpecced: true } }] })
    const section = tend.sections().find((candidate) => candidate.label === "Builds once specced")!
    expect(section.rows.map((row) => row.title)).toEqual(["THE-4 Flaky: e2e", "THE-5 Retry the flake"])
    section.rows[0]!.onSelect()
    expect(tend.happened).toEqual([{ kind: "opened", id: "THE-4" }])
    expect(standing().sections().map((candidate) => candidate.label)).not.toContain("Builds once specced")
  })

  test("stand in the ruled order, Needs you first while something needs Brian", () => {
    expect(standing().sections().map((section) => section.label)).toEqual(["Needs you", "Page", "Jump to"])
    expect(standing({}, "THE-1").sections().map((section) => section.label)).toEqual(["Needs you", "This ticket", "Page", "Jump to"])
  })

  test("Needs you is absent while nothing needs him", () => {
    const quiet = standing({ tickets: world.tickets.filter((ticket) => ticket.id !== "THE-2") })
    expect(quiet.sections().map((section) => section.label)).toEqual(["Page", "Jump to"])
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


describe("a ticket whose spec worker could not leave", () => {
  test("its Retry presses the station's retry with no ticket, as the row's press does", () => {
    const dispatched: { action: string; input: object }[] = []
    const row = { ...drawOf(world).rows.find((each) => each.id === "THE-1")!, press: "retry" as const }
    const hands = { dispatch: (action: string, input: object) => { dispatched.push({ action, input }) }, open: () => {}, openPr: () => {}, openOutside: () => {}, copy: () => {} }
    ticketRows(row, [], hands).find((each) => each.id === "verb:retry")!.onSelect()
    expect(dispatched).toEqual([{ action: "retry", input: {} }])
  })
})
