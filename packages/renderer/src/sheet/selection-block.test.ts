import { describe, expect, test } from "bun:test"

import { selectionBlockOf, sheetSelectionOf } from "./selection-block"

describe("the selection block", () => {
  const boards = {
    scratch: { name: "scratch", revision: 1, shapes: [{ id: "x", kind: "text" as const, x: 0, y: 0, text: "hi" }] },
    proof: {
      name: "diagram-proof",
      revision: 4,
      selection: ["s2", "s3"],
      shapes: [
        { id: "s1", kind: "rect" as const, x: 0, y: 0, w: 1, h: 1, text: "supervisor" },
        { id: "s2", kind: "diamond" as const, x: 0, y: 0, w: 1, h: 1, text: "who handles\nthe signal?" },
        { id: "s3", kind: "rect" as const, x: 0, y: 0, w: 1, h: 1, text: "rank by project", link: { session: "c-rank" } },
      ],
    },
  }
  test("the one board with a selection, its shapes in board order", () => {
    const selection = sheetSelectionOf(boards)
    expect(selection?.board).toBe("diagram-proof")
    expect(selection?.shapes.map((shape) => shape.id)).toEqual(["s2", "s3"])
    expect(sheetSelectionOf({ scratch: boards.scratch })).toBeUndefined()
    expect(sheetSelectionOf(undefined)).toBeUndefined()
  })

  test("the block names the board and each shape — id, kind, words, link", () => {
    expect(selectionBlockOf(sheetSelectionOf(boards))).toBe(
      ['[tend selection]', 'board: diagram-proof', '- s2 diamond "who handles the signal?"', '- s3 rect "rank by project" → c-rank'].join("\n"),
    )
    expect(selectionBlockOf(undefined)).toBeNull()
  })

  test("a box going to a board names the board, never a session", () => {
    const shapes = [
      { id: "r7", kind: "rect" as const, x: 0, y: 0, w: 1, h: 1, text: "row 7", link: { to: { session: "c-w", board: "b-x", shape: "intro" } } },
      { id: "r8", kind: "rect" as const, x: 0, y: 0, w: 1, h: 1, link: { to: { station: "prs", board: "b-q" } } },
    ]
    expect(selectionBlockOf({ boardId: "index", board: "Index", shapes })).toBe(
      ["[tend selection]", "board: Index", '- r7 rect "row 7" → board b-x shape intro', "- r8 rect → board b-q"].join("\n"),
    )
  })
})
