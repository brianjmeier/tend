/**
 * Undo and redo, driven with plain ops: every stroke's inverse is exact
 * against the board it was made on, an undo goes to the redo stack with
 * its halves swapped, a stroke empties redo, an entry another hand made
 * moot is dropped rather than retried, and the depth is bounded.
 */

import { describe, expect, test } from "bun:test"

import type { BoardRecord, BoardShape } from "../../../boards/src/board-geometry"
import { applyOpsLocally } from "./apply-ops"
import { groupOps, ungroupOps } from "./groups"
import { penDown, penMove, penUp, type PenWorld } from "./pen"
import { applies, dropRefused, EMPTY_HISTORY, HISTORY_DEPTH, inverseOf, record, takeRedo, takeUndo } from "./history"

/** The id source for a gesture that mints nothing. */
const unminted = (): string => {
  throw new Error("This gesture mints no id.")
}

const a: BoardShape = { id: "a", kind: "rect", x: 0, y: 0, w: 100, h: 40, text: "a" }
const b: BoardShape = { id: "b", kind: "ellipse", x: 200, y: 0, w: 80, h: 40, link: { session: "sess-w" } }
const c: BoardShape = { id: "c", kind: "text", x: 0, y: 100, text: "c" }
const board: BoardRecord = { revision: 3, shapes: [a, b, c], selection: ["a"] }

describe("the history", () => {
  test("every stroke has its exact inverse; select and rename have none", () => {
    expect(inverseOf(board, [{ op: "add", shape: { id: "d", kind: "rect", x: 0, y: 0, w: 1, h: 1 } }, { op: "select", ids: ["d"] }])).toEqual([
      { op: "remove", id: "d" },
    ])
    expect(inverseOf(board, [{ op: "set", id: "a", fields: { x: 50, text: "moved" } }])).toEqual([{ op: "replace", shape: a }])
    expect(inverseOf(board, [{ op: "replace", shape: { ...a, kind: "diamond" } }])).toEqual([{ op: "replace", shape: a }])
    expect(inverseOf(board, [{ op: "remove", id: "b" }])).toEqual([{ op: "add", shape: b, at: 1 }])
    expect(inverseOf(board, [{ op: "link", id: "a", session: "sess-x" }])).toEqual([{ op: "unlink", id: "a" }])
    expect(inverseOf(board, [{ op: "link", id: "b", session: "sess-x" }])).toEqual([{ op: "link", id: "b", session: "sess-w" }])
    expect(inverseOf(board, [{ op: "unlink", id: "b" }])).toEqual([{ op: "link", id: "b", session: "sess-w" }])
    expect(inverseOf(board, [{ op: "unlink", id: "a" }])).toEqual([])
    expect(inverseOf(board, [{ op: "clear" }])).toEqual([
      { op: "add", shape: c, at: 2 },
      { op: "add", shape: b, at: 1 },
      { op: "add", shape: a, at: 0 },
    ])
    expect(inverseOf(board, [{ op: "select", ids: [] }, { op: "rename", name: "x" }])).toEqual([])
    /* A patch of several strokes inverts in reverse, each against the board
       as the ones before it left it. */
    const inverse = inverseOf(board, [
      { op: "remove", id: "a" },
      { op: "set", id: "b", fields: { x: 300 } },
      { op: "add", shape: { id: "d", kind: "rect", x: 0, y: 0, w: 1, h: 1 } },
    ])
    expect(inverse).toEqual([
      { op: "remove", id: "d" },
      { op: "replace", shape: b },
      { op: "add", shape: a, at: 0 },
    ])
    /* Applying the stroke then its inverse returns the shapes exactly. */
    const after = applyOpsLocally(board, [{ op: "remove", id: "a" }, { op: "set", id: "b", fields: { x: 300 } }])!
    expect(applyOpsLocally(after, inverseOf(board, [{ op: "remove", id: "a" }, { op: "set", id: "b", fields: { x: 300 } }]))?.shapes).toEqual(board.shapes)
  })

  test("undo sends the inverse and moves the entry to redo; redo sends it back; a stroke empties redo", () => {
    const stroke = [{ op: "remove" as const, id: "a" }]
    let history = record(EMPTY_HISTORY, board, stroke)
    expect(history.undo).toHaveLength(1)
    const removed = applyOpsLocally(board, stroke)!
    const undone = takeUndo(history, removed)
    expect(undone.ops).toEqual([{ op: "add", shape: a, at: 0 }])
    expect(undone.history.undo).toEqual([])
    expect(undone.history.redo).toHaveLength(1)
    history = undone.history
    const restored = applyOpsLocally(removed, undone.ops!)!
    const redone = takeRedo(history, restored)
    expect(redone.ops).toEqual(stroke)
    expect(redone.history.redo).toEqual([])
    expect(redone.history.undo).toHaveLength(1)
    /* A fresh stroke forgets what could have been redone. */
    const branched = record(undone.history, restored, [{ op: "add", shape: { id: "z", kind: "text", x: 0, y: 0, text: "z" } }])
    expect(branched.redo).toEqual([])
    /* Nothing to undo: nothing to send. */
    expect(takeUndo(EMPTY_HISTORY, board)).toEqual({ history: EMPTY_HISTORY })
    /* A select is not a stroke. */
    expect(record(EMPTY_HISTORY, board, [{ op: "select", ids: ["b"] }])).toBe(EMPTY_HISTORY)
  })

  test("an entry another hand made moot is dropped, not retried; a refused one leaves the stacks", () => {
    const history = record(EMPTY_HISTORY, board, [{ op: "remove", id: "a" }])
    /* Someone put `a` back already: the inverse add would collide. */
    const dropped = takeUndo(history, board)
    expect(dropped.ops).toBeUndefined()
    expect(dropped.dropped).toBeDefined()
    expect(dropped.history.undo).toEqual([])
    /* A replace whose shape lost its link since does not apply either. */
    expect(applies(board, [{ op: "replace", shape: { ...b, link: undefined } as BoardShape }])).toBe(false)
    expect(applies(board, [{ op: "replace", shape: { ...b, x: 1 } }])).toBe(true)
    expect(applies(board, [{ op: "add", shape: a }])).toBe(false)
    expect(applies(board, [{ op: "set", id: "zz", fields: {} }])).toBe(false)
    const twice = record(record(EMPTY_HISTORY, board, [{ op: "remove", id: "a" }]), board, [{ op: "remove", id: "b" }])
    const refused = takeUndo(twice, applyOpsLocally(board, [{ op: "remove", id: "a" }, { op: "remove", id: "b" }])!)
    const after = dropRefused(refused.history, refused.entry!)
    expect(after.redo).toEqual([])
    expect(after.undo).toHaveLength(1)
  })

  test("the depth is bounded", () => {
    let history = EMPTY_HISTORY
    let held = board
    for (let index = 0; index < HISTORY_DEPTH + 5; index += 1) {
      const ops = [{ op: "add" as const, shape: { id: `n${index}`, kind: "text" as const, x: 0, y: 0, text: "" } }]
      history = record(history, held, ops)
      held = applyOpsLocally(held, ops)!
    }
    expect(history.undo).toHaveLength(HISTORY_DEPTH)
    expect(history.undo[0]?.forward[0]).toMatchObject({ shape: { id: "n5" } })
  })

  test("one undo takes back a re-pointed arrow end whole, and one redo puts it back (BD-08)", () => {
    const arrow: BoardShape = { id: "ab", kind: "arrow", from: "a", to: "b", points: [{ x: 150, y: -40 }], route: "hand" }
    const drawn: BoardRecord = { revision: 3, shapes: [a, b, c, arrow], selection: ["ab"] }
    /* The pen re-points ab's `to` from b onto the text c. */
    const w: PenWorld = {
      shapes: drawn.shapes,
      selection: new Set(["ab"]),
      ends: () => ({ from: { x: 100, y: 20 }, to: { x: 200, y: 20 } }),
    }
    const held = penMove(penDown("select", w, { at: { x: 200, y: 20 }, shift: false, endpoint: { id: "ab", end: "to" } }), w, { x: 10, y: 105 })
    const effect = penUp("select", held, w, { x: 10, y: 105 }, unminted)
    expect(effect).toEqual({ kind: "patch", ops: [{ op: "set", id: "ab", fields: { to: "c" } }] })
    const forward = effect.kind === "patch" ? effect.ops : []
    const history = record(EMPTY_HISTORY, drawn, forward)
    const repointed = applyOpsLocally(drawn, forward)!
    expect(repointed.shapes.find((shape) => shape.id === "ab")).toMatchObject({ to: "c", points: [{ x: 150, y: -40 }] })
    const undone = takeUndo(history, repointed)
    expect(undone.ops).toHaveLength(1)
    const back = applyOpsLocally(repointed, undone.ops!)!
    expect(back.shapes).toEqual(drawn.shapes)
    const redone = takeRedo(undone.history, back)
    expect(applyOpsLocally(back, redone.ops!)!.shapes).toEqual(repointed.shapes)
  })
})

test("a change to an arrow's ends undoes to the prior ends exactly, and a swap of several is one step (BD-58)", () => {
  const plain: BoardShape = { id: "ab", kind: "arrow", from: { x: 0, y: 0 }, to: { x: 100, y: 0 } }
  const dressed: BoardShape = { id: "cd", kind: "line", from: { x: 0, y: 40 }, to: { x: 100, y: 40 }, fromHead: "diamond", toHead: "triangle", dash: true }
  const held: BoardRecord = { revision: 1, shapes: [plain, dressed] }
  /* One patch for the whole selection: a set per shape. */
  const swap = [
    { op: "set" as const, id: "ab", fields: { fromHead: "arrow", toHead: "none" } },
    { op: "set" as const, id: "cd", fields: { fromHead: "triangle", toHead: "diamond" } },
  ]
  const recorded = record(EMPTY_HISTORY, held, swap)
  expect(recorded.undo).toHaveLength(1)
  const after = applyOpsLocally(held, swap)!
  expect(after.shapes[0]).toEqual({ ...plain, fromHead: "arrow", toHead: "none" })
  expect(after.shapes[1]).toEqual({ ...dressed, fromHead: "triangle", toHead: "diamond" })
  const undone = takeUndo(recorded, after)
  expect(undone.ops).toEqual([{ op: "replace", shape: dressed }, { op: "replace", shape: plain }])
  expect(applyOpsLocally(after, undone.ops!)!.shapes).toEqual([plain, dressed])
  /* A dash toggled off is a removal, and its undo puts `dash: true` back whole. */
  const solid = [{ op: "set" as const, id: "cd", fields: { dash: false } }]
  const undash = record(EMPTY_HISTORY, held, solid)
  const solidBoard = applyOpsLocally(held, solid)!
  expect(solidBoard.shapes[1]).toEqual({ id: "cd", kind: "line", from: { x: 0, y: 40 }, to: { x: 100, y: 40 }, fromHead: "diamond", toHead: "triangle" })
  expect(applyOpsLocally(solidBoard, takeUndo(undash, solidBoard).ops!)!.shapes[1]).toEqual(dressed)
})

/* BD-53: a diagram's source set is one stroke whose inverse is the prior
   shape, source and all — an undo of an edit puts the exact bytes back. */
test("a set of a Mermaid diagram's source inverts to the prior shape whole", () => {
  const diagram: BoardShape = { id: "m", kind: "mermaid", x: 0, y: 0, w: 400, h: 300, source: "pie\n  \"A\" : 1\r\n\t\n" }
  const held: BoardRecord = { revision: 1, shapes: [diagram] }
  const edit = [{ op: "set" as const, id: "m", fields: { source: "sequenceDiagram\n  A->>B: hi\n" } }]
  expect(inverseOf(held, edit)).toEqual([{ op: "replace", shape: diagram }])
  const recorded = record(EMPTY_HISTORY, held, edit)
  const after = applyOpsLocally(held, edit)!
  expect((after.shapes[0] as { source: string }).source).toBe("sequenceDiagram\n  A->>B: hi\n")
  const undone = takeUndo(recorded, after)
  expect(undone.ops).toEqual([{ op: "replace", shape: diagram }])
  expect(applyOpsLocally(after, undone.ops!)!.shapes).toEqual([diagram])
})

test("removing an older Mermaid block has no impossible add inverse or Undo entry", () => {
  const diagram: BoardShape = { id: "m", kind: "mermaid", x: 0, y: 0, w: 400, h: 300, source: "pie\n  \"A\" : 1\n" }
  const held: BoardRecord = { revision: 1, shapes: [diagram, { id: "box", kind: "rect", x: 500, y: 0, w: 100, h: 60 }] }
  for (const ops of [
    [{ op: "remove" as const, id: "m" }],
    [{ op: "remove" as const, id: "box" }, { op: "remove" as const, id: "m" }],
    [{ op: "clear" as const }],
  ]) {
    expect(inverseOf(held, ops)).toEqual([])
    expect(record(EMPTY_HISTORY, held, ops)).toEqual(EMPTY_HISTORY)
  }
  const prior = record(EMPTY_HISTORY, held, [{ op: "set", id: "box", fields: { x: 520 } }])
  expect(prior.undo).toHaveLength(1)
  expect(record(prior, held, [{ op: "remove", id: "m" }])).toEqual(EMPTY_HISTORY)
})

/* BD-61: conversion has the same undo boundary as deletion. Its native adds
   are ordinary and reversible, but restoring the removed source would be a
   forbidden new Mermaid shape, so the whole atomic conversion has no hand
   history entry under BD-60's writer contract. */
test("converting a legacy Mermaid block cannot make a partial or impossible Undo entry", () => {
  const diagram: BoardShape = { id: "m", kind: "mermaid", x: 0, y: 0, w: 400, h: 300, source: "flowchart TD\nA[Start]" }
  const held: BoardRecord = { revision: 1, shapes: [diagram] }
  const conversion = [
    { op: "remove" as const, id: "m" },
    { op: "add" as const, shape: { id: "legacy0:a", kind: "rect" as const, x: 0, y: 0, w: 120, h: 48, text: "Start" } },
  ]

  expect(inverseOf(held, conversion)).toEqual([])
  expect(record(EMPTY_HISTORY, held, conversion)).toEqual(EMPTY_HISTORY)
  const earlier = record(EMPTY_HISTORY, held, [{ op: "set", id: "m", fields: { x: 20 } }])
  expect(record(earlier, held, conversion)).toEqual(EMPTY_HISTORY)
})

test("⌘G and ⌘⇧G are one patch and one undo each, and each undo puts the grouping back exactly (BD-22)", () => {
  const held: BoardRecord = { revision: 1, shapes: [a, b, c] }
  const grouping = groupOps(held.shapes, new Set(["a", "b", "c"]), () => "g1")
  const grouped = record(EMPTY_HISTORY, held, grouping)
  expect(grouped.undo).toHaveLength(1)
  const after = applyOpsLocally(held, grouping)!
  expect(after.shapes.map((shape) => shape.group)).toEqual(["g1", "g1", "g1"])
  const ungrouping = ungroupOps(after.shapes, new Set(["b"]))
  const both = record(grouped, after, ungrouping)
  expect(both.undo).toHaveLength(2)
  const loose = applyOpsLocally(after, ungrouping)!
  expect(loose.shapes).toEqual([a, b, c])
  const undoUngroup = takeUndo(both, loose)
  const regrouped = applyOpsLocally(loose, undoUngroup.ops!)!
  expect(regrouped.shapes).toEqual(after.shapes)
  const undoGroup = takeUndo(undoUngroup.history, regrouped)
  expect(applyOpsLocally(regrouped, undoGroup.ops!)!.shapes).toEqual([a, b, c])
  expect(undoGroup.history.undo).toEqual([])
  expect(undoGroup.history.redo).toHaveLength(2)
})
