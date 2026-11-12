import { describe, expect, test } from "bun:test"

import { CORE_SOURCES, starterBoard } from "./garden-starter-boards"
import type { BoardEdit, Region } from "./garden-template"
import { discarded, locked, regionOf, shownRegions, withoutProposal, withProposal, type Changed, type GardenBoard, type Proposer } from "./garden-board"

const PERSON: Proposer = { kind: "person" }
const LEAD: Proposer = { kind: "tendy", sessionId: "lead" }
const WORKERS: Proposer = { kind: "role", role: "workers" }
const AT = "2026-11-11T10:00:00.000Z"

const widget: Region = { id: "widget", title: "Widget", area: { column: 1, row: 5, columns: 6, rows: 1 }, component: "tendies", source: { name: "garden.tendies", params: {} } }
const ADD: BoardEdit = { kind: "add", region: widget }
const moveTo = (column: number): BoardEdit => ({ kind: "move", region: "widget", area: { ...widget.area, column } })
const REMOVE_CONVERSATION: BoardEdit = { kind: "remove", region: "conversation" }

const boardOf = (outcome: Changed): GardenBoard => {
  if (outcome.kind === "refused") throw new Error(outcome.reasons.join(" "))
  return outcome.board
}

const refusalOf = (outcome: Changed): string => {
  if (outcome.kind === "board") throw new Error("the change was taken")
  return outcome.reasons.join(" ")
}

const proposedAll = (edits: readonly (readonly [string, BoardEdit, Proposer])[]): GardenBoard =>
  edits.reduce((board, [id, edit, by]) => boardOf(withProposal(board, edit, { id, by, at: AT }, CORE_SOURCES)), starterBoard("garden"))

describe("proposing", () => {
  test("a proposal waits beside the template, with who made it and when", () => {
    const board = proposedAll([["p1", ADD, LEAD]])
    expect(board).toEqual({ template: starterBoard("garden").template, proposals: [{ id: "p1", edit: ADD, by: LEAD, at: AT }] })
  })

  test("a proposal applies on top of the ones already waiting", () => {
    const board = proposedAll([["p1", ADD, PERSON], ["p2", moveTo(7), PERSON]])
    expect(board.proposals.map((each) => each.edit)).toEqual([ADD, moveTo(7)])
  })

  test.each([
    ["a region that is gone", REMOVE_CONVERSATION, [["p1", REMOVE_CONVERSATION, PERSON]], 'The proposal does not apply: There is no region "conversation". The regions are: tendy, asks, tendies.'],
    ["a region it would overlap", { kind: "add", region: { ...widget, area: { column: 1, row: 1, columns: 2, rows: 1 } } }, [], 'The proposal does not apply: Regions "tendy" and "widget" overlap.'],
  ] as const)("a proposal that would not apply is refused, naming %s", (_name, edit, before, refusal) => {
    const board = proposedAll(before)
    expect(refusalOf(withProposal(board, edit, { id: "next", by: PERSON, at: AT }, CORE_SOURCES))).toBe(refusal)
  })

  test("a board holds 24 waiting proposals and refuses the next", () => {
    const full = proposedAll([["p0", ADD, LEAD], ...Array.from({ length: 23 }, (_, index) => [`p${index + 1}`, moveTo(index % 2 === 0 ? 7 : 1), LEAD] as const)])
    expect(full.proposals).toHaveLength(24)
    expect(refusalOf(withProposal(full, moveTo(1), { id: "p24", by: LEAD, at: AT }, CORE_SOURCES)))
      .toBe("The board already holds 24 waiting proposals, the most it takes. Drop or lock some first.")
  })
})

describe("dropping", () => {
  const board = () => proposedAll([["mine", ADD, LEAD], ["theirs", REMOVE_CONVERSATION, WORKERS]])

  test.each([
    ["the Tendy that made it", "mine", LEAD, ["theirs"]],
    ["the role that made it", "theirs", WORKERS, ["mine"]],
    ["the person, whoever made it", "theirs", PERSON, ["mine"]],
  ] as const)("a proposal is dropped by %s", (_name, id, by, left) => {
    expect(boardOf(withoutProposal(board(), id, by)).proposals.map((each) => each.id)).toEqual([...left])
  })

  test.each([
    ["a Tendy", "theirs", LEAD],
    ["a role", "mine", WORKERS],
    ["another Tendy", "mine", { kind: "tendy", sessionId: "other" }],
  ] as const)("%s never drops a proposal someone else made", (_name, id, by) => {
    expect(refusalOf(withoutProposal(board(), id, by))).toBe("A proposal is dropped by the person or whoever made it.")
  })

  test.each([
    ["the board holds none", starterBoard("garden"), 'There is no proposal "gone". The board holds no proposals.'],
    ["the board holds some", proposedAll([["mine", ADD, LEAD], ["theirs", REMOVE_CONVERSATION, WORKERS]]), 'There is no proposal "gone". The proposals are: mine, theirs.'],
  ] as const)("an unknown proposal is refused when %s, before who may drop it", (_name, from, refusal) => {
    expect(refusalOf(withoutProposal(from, "gone", LEAD))).toBe(refusal)
  })
})

describe("what is waiting", () => {
  test("the waiting proposals fold into the template they would make", () => {
    const folded = boardOf(locked(proposedAll([["p1", ADD, PERSON], ["p2", moveTo(7), PERSON]]), CORE_SOURCES))
    expect(folded.template.regions.find((region) => region.id === "widget")?.area.column).toBe(7)
  })

  test("a proposal left stale by a dropped one is named, and the rest still fold", () => {
    const board = boardOf(withoutProposal(proposedAll([["p1", ADD, PERSON], ["p2", moveTo(7), PERSON], ["p3", REMOVE_CONVERSATION, PERSON]]), "p1", PERSON))
    const inConversationsPlace: BoardEdit = { kind: "add", region: { ...widget, area: { column: 1, row: 3, columns: 12, rows: 1 } } }
    expect(refusalOf(locked(board, CORE_SOURCES)))
      .toBe('The proposal "p2" no longer applies: There is no region "widget". The regions are: tendy, asks, tendies, conversation. Drop it, then lock.')
    expect(refusalOf(withProposal(starterBoard("garden"), inConversationsPlace, { id: "p4", by: PERSON, at: AT }, CORE_SOURCES)))
      .toBe('The proposal does not apply: Regions "conversation" and "widget" overlap.')
    expect(boardOf(withProposal(board, inConversationsPlace, { id: "p4", by: PERSON, at: AT }, CORE_SOURCES)).proposals.map((each) => each.id)).toEqual(["p2", "p3", "p4"])
  })
})

describe("showing a board with its waiting proposals", () => {
  test("a board with nothing waiting shows its template's regions", () => {
    expect(shownRegions(starterBoard("garden"))).toEqual(starterBoard("garden").template.regions)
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
    const board = boardOf(locked(proposedAll([["p1", ADD, PERSON], ["p2", moveTo(7), LEAD], ["p3", REMOVE_CONVERSATION, PERSON]]), CORE_SOURCES))
    expect(board.proposals).toEqual([])
    expect(board.template.regions.map((region) => [region.id, region.area.column])).toEqual([["tendy", 1], ["asks", 1], ["tendies", 5], ["widget", 7]])
  })

  test("locking is refused while a proposal is stale, naming it", () => {
    const board = boardOf(withoutProposal(proposedAll([["p1", ADD, PERSON], ["p2", moveTo(7), PERSON]]), "p1", PERSON))
    expect(refusalOf(locked(board, CORE_SOURCES)))
      .toBe('The proposal "p2" no longer applies: There is no region "widget". The regions are: tendy, asks, tendies, conversation. Drop it, then lock.')
  })

  test("discarding drops every proposal and keeps the template", () => {
    expect(discarded(proposedAll([["p1", ADD, PERSON], ["p2", REMOVE_CONVERSATION, LEAD]]))).toEqual(starterBoard("garden"))
  })
})
