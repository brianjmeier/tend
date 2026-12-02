import { describe, expect, test } from "bun:test"

import { declaring, MAIN_REGIONS, SAMPLE_BOARDS, sourcesOnly } from "../test-support/garden-boards"
import { CORE_SOURCES } from "./garden-starter-boards"
import type { ComponentId } from "./ids"
import type { BoardEdit, Catalogue, KeptEdit, Region } from "./garden-template"
import { readsOf } from "./readings"
import { componentsShown, decodeEdit, decodeGardenBoard, discarded, keptOne, locked, lockedBoard, regionOf, shownRegions, troublesOf, withoutProposal, withProposal, type Changed, type GardenBoard, type Proposer } from "./garden-board"

const CORE = sourcesOnly(CORE_SOURCES)
const PERSON: Proposer = { kind: "person" }
const LEAD: Proposer = { kind: "tendy", tendy: "lead" }
const BUILDER: Proposer = { kind: "role", role: "builder" }
const AT = "2026-11-11T10:00:00.000Z"

const widget: Region = { id: "widget", title: "Widget", area: { column: 1, row: 5, columns: 6, rows: 1 }, component: "tendies", source: { name: "garden.tendies", params: {} } }
const ADD: BoardEdit = { kind: "add", region: widget }
const moveTo = (column: number): BoardEdit => ({ kind: "move", region: "widget", area: { ...widget.area, column } })
const keptMoveTo = (column: number): KeptEdit => ({ kind: "move", region: "widget", area: { ...widget.area, column }, displaced: [] })
const REMOVE_CONVERSATION: BoardEdit = { kind: "remove", region: "conversation" }

const GARDEN = lockedBoard(SAMPLE_BOARDS.garden)

const boardOf = (outcome: Changed): GardenBoard => {
  if (outcome.kind === "refused") throw new Error(outcome.reasons.join(" "))
  return outcome.board
}

const refusalOf = (outcome: Changed): string => {
  if (outcome.kind === "board") throw new Error("the change was taken")
  return outcome.reasons.join(" ")
}

const proposedAll = (edits: readonly (readonly [string, BoardEdit, Proposer])[]): GardenBoard =>
  edits.reduce((board, [id, edit, by]) => boardOf(withProposal(board, edit, { id, by, at: AT }, CORE)), GARDEN)

const TO_TOP: BoardEdit = { kind: "move", region: "conversation", area: { column: 1, row: 1, columns: 12, rows: 1 } }

const PUSHED: KeptEdit = {
  ...TO_TOP,
  displaced: [
    { region: "tendy", area: { column: 1, row: 2, columns: 12, rows: 1 } },
    { region: "asks", area: { column: 1, row: 3, columns: 4, rows: 1 } },
    { region: "tendies", area: { column: 5, row: 3, columns: 8, rows: 1 } },
  ],
}

describe("one move that pushes others down", () => {
  test("is one proposal holding every region it moves, shown as the whole new layout while it waits, and keeping it writes that layout", () => {
    const board = proposedAll([["p1", TO_TOP, LEAD]])
    const rows = (regions: readonly Region[]) => regions.map((region) => [region.id, region.area])
    const after = [["tendy", { column: 1, row: 2, columns: 12, rows: 1 }], ["asks", { column: 1, row: 3, columns: 4, rows: 1 }], ["tendies", { column: 5, row: 3, columns: 8, rows: 1 }], ["conversation", { column: 1, row: 1, columns: 12, rows: 1 }]]
    expect([board.proposals.map((one) => one.edit), rows(shownRegions(board)), rows(boardOf(keptOne(board, "p1", CORE)).template.regions)]).toEqual([[PUSHED], after, after])
  })

  test("keeping it is refused when the board has changed since so the move would push other regions than it showed, naming the region as the person reads it, and the board stays", () => {
    const board = proposedAll([["p1", TO_TOP, LEAD]])
    const changed = { ...board, template: { ...board.template, regions: board.template.regions.filter((region) => region.id !== "asks") } }
    expect([refusalOf(keptOne(changed, "p1", CORE)), refusalOf(locked(changed, CORE))]).toEqual([
      'The proposal that moves "Talk" no longer applies: The board changed since it was proposed: moving "Talk" there now moves other regions than it showed. Drop it.',
      'The proposal that moves "Talk" no longer applies: The board changed since it was proposed: moving "Talk" there now moves other regions than it showed. Drop it, then lock.',
    ])
  })

  test("reads back from what is kept with every region it moves, and a move kept before moves pushed reads as one that moves no other", () => {
    const board = proposedAll([["p1", TO_TOP, LEAD]])
    const refuse = (why: string): never => {
      throw new Error(why)
    }
    const older = { ...board, proposals: [{ ...board.proposals[0]!, edit: TO_TOP }] }
    expect([decodeGardenBoard(structuredClone(board), "board", refuse), decodeGardenBoard(structuredClone(older), "board", refuse).proposals[0]!.edit]).toEqual([board, { ...TO_TOP, displaced: [] }] as never)
  })
})

describe("proposing", () => {
  test("a proposal waits beside the template, with who made it and when", () => {
    const board = proposedAll([["p1", ADD, LEAD]])
    expect(board).toEqual({ template: GARDEN.template, proposals: [{ id: "p1", edit: ADD, by: LEAD, at: AT }] })
  })

  test("a proposal applies on top of the ones already waiting", () => {
    const board = proposedAll([["p1", ADD, PERSON], ["p2", moveTo(7), PERSON]])
    expect(board.proposals.map((each) => each.edit)).toEqual([ADD, keptMoveTo(7)])
  })

  test.each([
    ["a region that is gone", REMOVE_CONVERSATION, [["p1", REMOVE_CONVERSATION, PERSON]], 'The proposal does not apply: There is no region "conversation". The regions are: "tendy" (column 1, row 1, columns 12, rows 1), "asks" (column 1, row 2, columns 4, rows 1), "tendies" (column 5, row 2, columns 8, rows 1).'],
    ["a region it would overlap", { kind: "add", region: { ...widget, area: { column: 1, row: 1, columns: 2, rows: 1 } } }, [], 'The proposal does not apply: Regions "tendy" and "widget" overlap. The regions are: "tendy" (column 1, row 1, columns 12, rows 1), "asks" (column 1, row 2, columns 4, rows 1), "tendies" (column 5, row 2, columns 8, rows 1), "conversation" (column 1, row 3, columns 12, rows 1).'],
  ] as const)("a proposal that would not apply is refused, naming %s", (_name, edit, before, refusal) => {
    const board = proposedAll(before)
    expect(refusalOf(withProposal(board, edit, { id: "next", by: PERSON, at: AT }, CORE))).toBe(refusal)
  })

  test("a proposal that would leave the board as it already is, with what is waiting, is refused naming the region", () => {
    const board = proposedAll([["p1", ADD, PERSON], ["p2", moveTo(7), PERSON]])
    expect(refusalOf(withProposal(board, moveTo(7), { id: "p3", by: LEAD, at: AT }, CORE))).toBe('The proposal changes nothing: the board already shows "widget" that way.')
    expect(boardOf(withProposal(board, moveTo(1), { id: "p3", by: LEAD, at: AT }, CORE)).proposals).toHaveLength(3)
    expect(boardOf(withProposal(board, { kind: "remove", region: "widget" }, { id: "p3", by: LEAD, at: AT }, CORE)).proposals).toHaveLength(3)
  })

  test("a board holds 24 waiting proposals and refuses the next", () => {
    const full = proposedAll([["p0", ADD, LEAD], ...Array.from({ length: 23 }, (_, index) => [`p${index + 1}`, moveTo(index % 2 === 0 ? 7 : 1), LEAD] as const)])
    expect(full.proposals).toHaveLength(24)
    expect(refusalOf(withProposal(full, moveTo(1), { id: "p24", by: LEAD, at: AT }, CORE)))
      .toBe("The board already holds 24 waiting proposals, the most it takes. Drop or lock some first.")
  })
})

describe("dropping", () => {
  const board = () => proposedAll([["mine", ADD, LEAD], ["theirs", REMOVE_CONVERSATION, BUILDER]])

  test("dropping the proposal that adds a region drops with it the later ones that move or remove that region, since nothing shows them any more", () => {
    const from = proposedAll([["p1", ADD, PERSON], ["p2", moveTo(7), LEAD], ["p3", REMOVE_CONVERSATION, PERSON], ["p4", { kind: "remove", region: "widget" }, BUILDER]])
    const left = boardOf(withoutProposal(from, "p1", PERSON))
    expect(left.proposals.map((each) => each.id)).toEqual(["p3"])
    expect(shownRegions(left).map((region) => region.id)).not.toContain("widget")
    expect(boardOf(locked(left, CORE)).proposals).toEqual([])
  })

  test("a proposal on a region the board still shows stays when another on it is dropped", () => {
    const again: BoardEdit = { kind: "add", region: { ...widget, id: "conversation", area: { column: 1, row: 3, columns: 12, rows: 1 } } }
    const from = proposedAll([["p1", REMOVE_CONVERSATION, PERSON], ["p2", again, PERSON], ["p3", { kind: "move", region: "conversation", area: { column: 1, row: 3, columns: 6, rows: 1 } }, PERSON]])
    expect(boardOf(withoutProposal(from, "p2", PERSON)).proposals.map((each) => each.id)).toEqual(["p1", "p3"])
  })

  test.each([
    ["the Tendy that made it", "mine", LEAD, ["theirs"]],
    ["the role that made it", "theirs", BUILDER, ["mine"]],
    ["the person, whoever made it", "theirs", PERSON, ["mine"]],
  ] as const)("a proposal is dropped by %s", (_name, id, by, left) => {
    expect(boardOf(withoutProposal(board(), id, by)).proposals.map((each) => each.id)).toEqual([...left])
  })

  test.each([
    ["a Tendy", "theirs", LEAD],
    ["a role", "mine", BUILDER],
    ["another Tendy", "mine", { kind: "tendy", tendy: "other" }],
  ] as const)("%s never drops a proposal someone else made", (_name, id, by) => {
    expect(refusalOf(withoutProposal(board(), id, by))).toBe("A proposal is dropped by the person or whoever made it.")
  })

  test.each([
    ["the board holds none", GARDEN],
    ["the board holds some", proposedAll([["mine", ADD, LEAD], ["theirs", REMOVE_CONVERSATION, BUILDER]])],
  ] as const)("a proposal that is not waiting is refused when %s, before who may drop it", (_name, from) => {
    expect(refusalOf(withoutProposal(from, "gone", LEAD))).toBe("That proposal is no longer waiting on this board.")
  })
})

describe("what is waiting", () => {
  test("the waiting proposals fold into the template they would make", () => {
    const folded = boardOf(locked(proposedAll([["p1", ADD, PERSON], ["p2", moveTo(7), PERSON]]), CORE))
    expect(folded.template.regions.find((region) => region.id === "widget")?.area.column).toBe(7)
  })

  test("a proposal left stale by a dropped one is named by what it does, and the rest still fold", () => {
    const inConversationsPlace: BoardEdit = { kind: "add", region: { ...widget, area: { column: 1, row: 3, columns: 12, rows: 1 } } }
    const board = boardOf(withoutProposal(proposedAll([["p1", REMOVE_CONVERSATION, PERSON], ["p2", inConversationsPlace, PERSON], ["p3", { kind: "remove", region: "asks" }, PERSON]]), "p1", PERSON))
    expect(board.proposals.map((each) => each.id)).toEqual(["p2", "p3"])
    expect(refusalOf(locked(board, CORE)))
      .toBe('The proposal that adds "Widget" no longer applies: Regions "conversation" and "widget" overlap. The regions are: "tendy" (column 1, row 1, columns 12, rows 1), "asks" (column 1, row 2, columns 4, rows 1), "tendies" (column 5, row 2, columns 8, rows 1), "conversation" (column 1, row 3, columns 12, rows 1). Drop it, then lock.')
    const beside: BoardEdit = { kind: "add", region: { ...widget, id: "beside", area: { column: 1, row: 2, columns: 4, rows: 1 } } }
    expect(boardOf(withProposal(board, beside, { id: "p4", by: PERSON, at: AT }, CORE)).proposals.map((each) => each.id)).toEqual(["p2", "p3", "p4"])
  })
})

describe("keeping one proposal at once", () => {
  const REMOVE_ASKS: BoardEdit = { kind: "remove", region: "asks" }

  test("keep makes that one proposal part of the board and leaves the others waiting", () => {
    const kept = boardOf(keptOne(proposedAll([["p1", ADD, LEAD], ["p2", REMOVE_ASKS, BUILDER]]), "p1", CORE))
    expect([kept.template.regions.some((region) => region.id === "widget"), kept.template.regions.some((region) => region.id === "asks"), kept.proposals.map((each) => each.id)]).toEqual([true, true, ["p2"]])
  })

  test("a proposal that is not waiting is refused", () => {
    expect(refusalOf(keptOne(proposedAll([["p1", ADD, LEAD]]), "gone", CORE))).toBe("That proposal is no longer waiting on this board.")
  })

  test("a proposal kept once is no longer waiting, and one the board already shows is kept and gone with the board as it is", () => {
    const shown = boardOf(keptOne(proposedAll([["p1", ADD, LEAD]]), "p1", CORE))
    expect(refusalOf(keptOne(shown, "p1", CORE))).toBe("That proposal is no longer waiting on this board.")
    expect(boardOf(keptOne({ ...shown, proposals: [{ id: "p2", edit: keptMoveTo(1), by: LEAD, at: AT }] }, "p2", CORE))).toEqual(shown)
  })

  test("a proposal that applies only after one waiting before it says to keep that one first, or Lock layout", () => {
    const inConversationsPlace: BoardEdit = { kind: "add", region: { ...widget, area: { column: 1, row: 3, columns: 12, rows: 1 } } }
    const board = proposedAll([["p1", REMOVE_CONVERSATION, PERSON], ["p2", inConversationsPlace, PERSON]])
    expect(refusalOf(keptOne(board, "p2", CORE))).toBe('The proposal that adds "Widget" applies only after the proposals waiting before it: keep those first, or press "Lock layout".')
  })

  test("a proposal that no longer applies is refused naming what it does and why, and the board stays", () => {
    const inConversationsPlace: BoardEdit = { kind: "add", region: { ...widget, area: { column: 1, row: 3, columns: 12, rows: 1 } } }
    const board = boardOf(withoutProposal(proposedAll([["p1", REMOVE_CONVERSATION, PERSON], ["p2", inConversationsPlace, PERSON]]), "p1", PERSON))
    expect(refusalOf(keptOne(board, "p2", CORE))).toBe('The proposal that adds "Widget" no longer applies: Regions "conversation" and "widget" overlap. The regions are: "tendy" (column 1, row 1, columns 12, rows 1), "asks" (column 1, row 2, columns 4, rows 1), "tendies" (column 5, row 2, columns 8, rows 1), "conversation" (column 1, row 3, columns 12, rows 1). Drop it.')
  })
})

describe("showing a board with its waiting proposals", () => {
  test("a board with nothing waiting shows its template's regions", () => {
    expect(shownRegions(GARDEN)).toEqual(GARDEN.template.regions)
  })

  test("a waiting add is drawn in, a waiting move draws the region where it would go, and a waiting removal leaves the region in place", () => {
    const shown = shownRegions(proposedAll([["p1", ADD, PERSON], ["p2", moveTo(7), PERSON], ["p3", REMOVE_CONVERSATION, PERSON]]))
    expect(shown.map((region) => region.id)).toEqual(["tendy", "asks", "tendies", "conversation", "widget"])
    expect(shown.find((region) => region.id === "widget")).toEqual({ ...widget, area: { ...widget.area, column: 7 } })
  })

  test.each([
    ["an add", ADD, "widget"],
    ["a move", moveTo(7), "widget"],
    ["a removal", REMOVE_CONVERSATION, "conversation"],
  ] as const)("%s names the region it touches", (_name, edit, region) => {
    expect(regionOf(edit)).toBe(region)
  })
})

describe("locking and discarding", () => {
  test("locking writes the folded template and clears the proposals", () => {
    const board = boardOf(locked(proposedAll([["p1", ADD, PERSON], ["p2", moveTo(7), LEAD], ["p3", REMOVE_CONVERSATION, PERSON]]), CORE))
    expect(board.proposals).toEqual([])
    expect(board.template.regions.map((region) => [region.id, region.area.column])).toEqual([["tendy", 1], ["asks", 1], ["tendies", 5], ["widget", 7]])
  })

  test("locking is refused while a proposal is stale, naming it by what it does", () => {
    const again: BoardEdit = { kind: "add", region: { ...widget, id: "conversation", area: { column: 1, row: 3, columns: 12, rows: 1 } } }
    const moved: BoardEdit = { kind: "move", region: "conversation", area: { column: 1, row: 3, columns: 6, rows: 1 } }
    const board = boardOf(withoutProposal(proposedAll([["p1", REMOVE_CONVERSATION, PERSON], ["p2", again, PERSON], ["p3", moved, PERSON]]), "p2", PERSON))
    expect(refusalOf(locked(board, CORE)))
      .toBe('The proposal that moves "conversation" no longer applies: There is no region "conversation". The regions are: "tendy" (column 1, row 1, columns 12, rows 1), "asks" (column 1, row 2, columns 4, rows 1), "tendies" (column 5, row 2, columns 8, rows 1). Drop it, then lock.')
  })

  test("discarding drops every proposal and keeps the template", () => {
    expect(discarded(proposedAll([["p1", ADD, PERSON], ["p2", REMOVE_CONVERSATION, LEAD]]))).toEqual(GARDEN)
  })
})

describe("a board that shows components a toolkit declared", () => {
  const listed: Region = { id: "pulls", title: "Pulls", area: { column: 1, row: 1, columns: 12, rows: 1 }, component: "bound-list", source: { name: "pr.pulls", params: {} } }
  const named = (component: string): ComponentId => component as ComponentId
  const showing = (id: string, component: string, row: number): Region => ({ id, title: null, area: { column: 1, row, columns: 12, rows: 1 }, component: named(component) })
  const LOADED: Catalogue = { sources: { ...CORE_SOURCES, "pr.pulls": { shape: "list", params: [] } }, components: declaring({ "pr.small": [listed], "pr.desk": [showing("inside", "pr.small", 1)] }) }
  const board = lockedBoard({ id: "garden", regions: [showing("desk", "pr.desk", 1), showing("small", "pr.small", 2)] })
  const refuse = (why: string): never => {
    throw new Error(why)
  }

  test("lists each component it shows once, the ones inside others too, as their toolkits declare them now", () => {
    expect(componentsShown(board, LOADED)).toEqual([
      { id: named("pr.desk"), params: [], regions: [showing("inside", "pr.small", 1)], troubles: [] },
      { id: named("pr.small"), params: [], regions: [listed], troubles: [] },
    ])
  })

  test("a component no loaded toolkit declares is that one region in trouble, in words", () => {
    const gone: Catalogue = { ...LOADED, components: { "pr.desk": LOADED.components["pr.desk"]! } }
    expect(troublesOf(board, gone)).toEqual([
      { region: "desk", why: 'pr.desk\'s region "inside": pr.small is declared by no toolkit loaded now: its toolkit is gone, or the folder that holds it was refused.' },
      { region: "small", why: "pr.small is declared by no toolkit loaded now: its toolkit is gone, or the folder that holds it was refused." },
    ])
    expect(componentsShown(board, gone)).toEqual([
      { id: named("pr.desk"), params: [], regions: [showing("inside", "pr.small", 1)], troubles: [{ region: "inside", why: "pr.small is declared by no toolkit loaded now: its toolkit is gone, or the folder that holds it was refused." }] },
    ])
  })

  test("a region inside it whose source is gone puts the region that shows it in trouble, naming the inner one", () => {
    expect(troublesOf(board, { ...LOADED, sources: CORE_SOURCES })).toEqual([
      { region: "desk", why: 'pr.desk\'s region "inside": pr.small\'s region "pulls": pr.pulls is published by no toolkit loaded now: its toolkit is gone, or the folder that holds it was refused.' },
      { region: "small", why: 'pr.small\'s region "pulls": pr.pulls is published by no toolkit loaded now: its toolkit is gone, or the folder that holds it was refused.' },
    ])
  })

  test("a region inside whose source is gone is listed with its component, so the component is drawn and only that region says so", () => {
    expect(componentsShown(board, { ...LOADED, sources: CORE_SOURCES })).toEqual([
      { id: named("pr.desk"), params: [], regions: [showing("inside", "pr.small", 1)], troubles: [] },
      { id: named("pr.small"), params: [], regions: [listed], troubles: [{ region: "pulls", why: "pr.pulls is published by no toolkit loaded now: its toolkit is gone, or the folder that holds it was refused." }] },
    ])
  })

  test("a component that has come to nest four deep since the board was kept is that region in trouble, naming the chain", () => {
    const deep: Catalogue = { sources: CORE_SOURCES, components: declaring({ "a.one": [showing("r", "a.two", 1)], "a.two": [showing("r", "a.three", 1)], "a.three": [showing("r", "a.four", 1)], "a.four": [] }) }
    expect(troublesOf(lockedBoard({ id: "g", regions: [showing("deep", "a.one", 1)] }), deep)).toEqual([
      { region: "deep", why: "the component a.one nests 4 components deep: a.one shows a.two shows a.three shows a.four, and a component shows others at most 3 deep, counting itself." },
    ])
  })

  test("a board draws at most 96 regions: a proposal past it is refused, and a kept board past it has the region that passes it in trouble", () => {
    const big: Catalogue = { sources: CORE_SOURCES, components: declaring({ "a.big": Array.from({ length: 47 }, (_, index) => ({ ...widget, id: `w${index}`, area: { column: 1, row: index + 1, columns: 1, rows: 1 } })) }) }
    const two = lockedBoard({ id: "g", regions: [showing("one", "a.big", 1), showing("two", "a.big", 2)] })
    expect(withProposal(two, { kind: "add", region: showing("three", "a.big", 3) }, { id: "p1", by: PERSON, at: AT }, big)).toEqual({
      kind: "refused",
      reasons: ["The proposal does not apply: A board draws at most 96 regions, counting those inside the components it shows, not 144. Remove one first."],
    })
    expect(troublesOf(lockedBoard({ id: "g", regions: [...two.template.regions, showing("three", "a.big", 3)] }), big)).toEqual([
      { region: "three", why: "the board draws 144 regions by this one, counting those inside the components it shows, and a board draws at most 96." },
    ])
  })

  test("a board with no trouble says none", () => {
    expect(troublesOf(board, LOADED)).toEqual([])
  })

  test("is kept and read back as the names it shows, and an add of one is a proposal like any other", () => {
    expect(decodeGardenBoard(JSON.parse(JSON.stringify(board)), "board", refuse)).toEqual(board)
    const added = boardOf(withProposal(GARDEN, { kind: "add", region: showing("more", "pr.small", 4) }, { id: "p1", by: PERSON, at: AT }, LOADED))
    expect(decodeGardenBoard(JSON.parse(JSON.stringify(added)), "board", refuse)).toEqual(added)
    expect(shownRegions(added).at(-1)).toEqual(showing("more", "pr.small", 4))
  })

  test("a kept region that names no declared component, or one Tend draws given no source, does not read", () => {
    expect(() => decodeGardenBoard({ template: { id: "g", regions: [{ ...showing("x", "pr.small", 1), component: "small" }] }, proposals: [] }, "board", refuse)).toThrow("board.template.regions[0].component")
    expect(() => decodeEdit({ kind: "add", region: { ...listed, source: undefined, component: "bound-list" } }, "edit", refuse)).toThrow()
    expect(decodeEdit({ kind: "add", region: showing("x", "pr.small", 1) }, "edit", refuse)).toEqual({ kind: "add", region: showing("x", "pr.small", 1) })
  })

  test("a board kept in the shape main writes today reads unchanged, in no trouble", () => {
    const mains = { template: { id: "board.garden", regions: MAIN_REGIONS.garden }, proposals: [] }
    const read = decodeGardenBoard(JSON.parse(JSON.stringify(mains)), "board", refuse)
    expect([read, troublesOf(read, sourcesOnly(CORE_SOURCES)), componentsShown(read, LOADED)]).toEqual([mains as never, [], []])
  })
})

describe("a kept board whose toolkit changed the parameters under it", () => {
  const named = (component: string): ComponentId => component as ComponentId

  test("a board kept by a build before parameters, binding a toolkit's source with none and showing a component with none, reads unchanged, in no trouble, and reads that source with none", () => {
    const row = (line: number) => ({ column: 1, row: line, columns: 12, rows: 1 })
    const before = {
      template: {
        id: "g",
        regions: [
          { id: "leases", title: null, area: row(1), component: "bound-list", source: { name: "databases.leases", params: {} } },
          { id: "note", title: null, area: row(2), component: "greeting.note" },
        ],
      },
      proposals: [],
    }
    const catalogue: Catalogue = { sources: { ...CORE_SOURCES, "databases.leases": { shape: "list", params: [] } }, components: { "greeting.note": { params: [], regions: [{ id: "asks", title: null, area: row(1), component: "needs-you", source: { name: "garden.asks", params: {} } }] } } }
    const read = decodeGardenBoard(JSON.parse(JSON.stringify(before)), "board", (why: string): never => {
      throw new Error(why)
    })
    expect([read, troublesOf(read, catalogue), readsOf(read, catalogue)]).toEqual([before as never, [], [{ name: "databases.leases", params: {} }]])
  })
  const listed: Region = { id: "list", title: null, area: { column: 1, row: 1, columns: 12, rows: 1 }, component: "bound-list", source: { name: "notes.kept", params: { kind: "{kind}" } } }
  const taking = (params: readonly string[]): Catalogue => ({ sources: { ...CORE_SOURCES, "notes.kept": { shape: "list", params } }, components: { "notes.kind": { params: ["kind"], regions: [listed] } } })
  const bound: Region = { id: "todo", title: null, area: { column: 1, row: 1, columns: 6, rows: 1 }, component: "bound-list", source: { name: "notes.kept", params: { kind: "todo" } } }
  const shown = { id: "done", title: null, area: { column: 7, row: 1, columns: 6, rows: 1 }, component: named("notes.kind"), params: { kind: "done" } } as Region

  test("draws in no trouble while the parameters it gives are the ones taken, and lists each component with the parameters it takes", () => {
    const board = lockedBoard({ id: "g", regions: [bound, shown] })
    expect([troublesOf(board, taking(["kind"])), componentsShown(board, taking(["kind"]))]).toEqual([[], [{ id: named("notes.kind"), params: ["kind"], regions: [listed], troubles: [] }]])
  })

  test("a source that now takes another parameter puts only the regions that bind it in trouble, in the words a proposal is refused with", () => {
    const board = lockedBoard({ id: "g", regions: [bound, shown] })
    expect(troublesOf(board, taking(["kind", "shelf"]))).toEqual([
      { region: "todo", why: "notes.kept needs kind, shelf. Missing: shelf." },
      { region: "done", why: 'notes.kind\'s region "list": notes.kept needs kind, shelf. Missing: shelf.' },
    ])
  })

  test("a component that now takes a parameter the region does not give, or no longer takes one it gives, puts that region in trouble", () => {
    const more: Catalogue = { ...taking(["kind"]), components: { "notes.kind": { params: ["kind", "shelf"], regions: [listed] } } }
    const none: Catalogue = { ...taking(["kind"]), components: { "notes.kind": { params: [], regions: [{ ...listed, source: { name: "notes.kept", params: { kind: "todo" } } }] } } }
    expect([troublesOf(lockedBoard({ id: "g", regions: [shown] }), more), troublesOf(lockedBoard({ id: "g", regions: [shown] }), none)]).toEqual([
      [{ region: "done", why: "notes.kind needs kind, shelf. Missing: shelf." }],
      [{ region: "done", why: "notes.kind takes no parameters. Not taken: kind." }],
    ])
  })
})
