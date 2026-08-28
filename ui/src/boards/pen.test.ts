/**
 * The pen, driven with plain numbers: every tool's gesture ends as exactly
 * one op with the right shape, arrows snap to the shape under either end,
 * strokes are thinned and capped, and the select tool's press, shift-press,
 * move and resize each come out as the one patch they are worth.
 */

import { describe, expect, test } from "bun:test"

import { BOARD_MAX_PATH_POINTS, type BoardShape } from "../../../src/board-geometry"
import {
  DEFAULT_BOX,
  duplicateOps,
  hitShape,
  IDLE,
  moveOp,
  nudgeOps,
  penDown,
  penMove,
  penUp,
  previewOf,
  resizeBox,
  simplifyPath,
  snapAngle,
  squareBox,
  type PenWorld,
} from "./pen"

const shapes: BoardShape[] = [
  { id: "a", kind: "rect", x: 0, y: 0, w: 100, h: 40, text: "a" },
  { id: "b", kind: "ellipse", x: 200, y: 0, w: 80, h: 40 },
  { id: "t", kind: "text", x: 0, y: 100, text: "note" },
  { id: "ab", kind: "arrow", from: "a", to: "b" },
  { id: "free", kind: "arrow", from: { x: 0, y: 200 }, to: { x: 50, y: 200 } },
  { id: "p", kind: "path", points: [{ x: 0, y: 300 }, { x: 40, y: 300 }] },
]

const world = (selection: string[] = []): PenWorld => ({
  shapes,
  selection: new Set(selection),
  /* Arrows between boxes: their centers, close enough for a hit test. */
  ends: (arrow) => {
    const at = (anchor: typeof arrow.from) => {
      if (typeof anchor !== "string") return anchor
      const shape = shapes.find((candidate) => candidate.id === anchor)
      return shape !== undefined && (shape.kind === "rect" || shape.kind === "ellipse")
        ? { x: shape.x + shape.w / 2, y: shape.y + shape.h / 2 }
        : undefined
    }
    const from = at(arrow.from)
    const to = at(arrow.to)
    return from === undefined || to === undefined ? undefined : { from, to }
  },
})

const id = () => "s-new001"

/** Down, a few moves, up — the sequence every gesture is. */
const gesture = (tool: Parameters<typeof penDown>[0], w: PenWorld, points: { x: number; y: number }[], shift = false) => {
  const [first, ...rest] = points
  let held = penDown(tool, w, { at: first!, shift })
  for (const point of rest) held = penMove(held, w, point)
  return penUp(tool, held, w, points[points.length - 1]!, id)
}

describe("the pen", () => {
  test("a drag in the rect and ellipse tools is one add of the normalized box; a click is the default box", () => {
    expect(gesture("rect", world(), [{ x: 120, y: 80 }, { x: 60, y: 30 }, { x: 20, y: 10 }])).toEqual({
      kind: "patch",
      ops: [{ op: "add", shape: { id: "s-new001", kind: "rect", x: 20, y: 10, w: 100, h: 70 } }],
      select: ["s-new001"],
    })
    expect(gesture("ellipse", world(), [{ x: 500, y: 500 }, { x: 501, y: 501 }])).toEqual({
      kind: "patch",
      ops: [{ op: "add", shape: { id: "s-new001", kind: "ellipse", x: 500, y: 500, ...DEFAULT_BOX } }],
      select: ["s-new001"],
    })
    expect(gesture("diamond", world(), [{ x: 500, y: 500 }, { x: 560, y: 540 }])).toEqual({
      kind: "patch",
      ops: [{ op: "add", shape: { id: "s-new001", kind: "diamond", x: 500, y: 500, w: 60, h: 40 } }],
      select: ["s-new001"],
    })
    /* Shift: a square grown to the longer side, in the drag's direction. */
    expect(gesture("rect", world(), [{ x: 500, y: 500 }, { x: 560, y: 520 }], true)).toEqual({
      kind: "patch",
      ops: [{ op: "add", shape: { id: "s-new001", kind: "rect", x: 500, y: 500, w: 60, h: 60 } }],
      select: ["s-new001"],
    })
    expect(squareBox({ x: 100, y: 100 }, { x: 40, y: 90 })).toEqual({ x: 40, y: 40, w: 60, h: 60 })
  })

  test("the text tool places with a click and adds nothing until the editor commits", () => {
    expect(gesture("text", world(), [{ x: 30, y: 40 }])).toEqual({ kind: "edit", at: { x: 30, y: 40 } })
  })

  test("an arrow snaps to the shape under either end, keeps free points otherwise, and needs a drag", () => {
    /* From inside rect a to inside ellipse b. */
    expect(gesture("arrow", world(), [{ x: 10, y: 10 }, { x: 100, y: 30 }, { x: 240, y: 32 }])).toEqual({
      kind: "patch",
      ops: [{ op: "add", shape: { id: "s-new001", kind: "arrow", from: "a", to: "b" } }],
      select: ["s-new001"],
    })
    /* From empty space to rect a; a line is the same gesture without a head. */
    expect(gesture("arrow", world(), [{ x: 400, y: 400 }, { x: 30, y: 30 }])).toEqual({
      kind: "patch",
      ops: [{ op: "add", shape: { id: "s-new001", kind: "arrow", from: { x: 400, y: 400 }, to: "a" } }],
      select: ["s-new001"],
    })
    expect(gesture("line", world(), [{ x: 400, y: 400 }, { x: 30, y: 30 }])).toEqual({
      kind: "patch",
      ops: [{ op: "add", shape: { id: "s-new001", kind: "line", from: { x: 400, y: 400 }, to: "a" } }],
      select: ["s-new001"],
    })
    /* Both ends free. */
    expect(gesture("arrow", world(), [{ x: 400, y: 400 }, { x: 450, y: 420 }])).toEqual({
      kind: "patch",
      ops: [{ op: "add", shape: { id: "s-new001", kind: "arrow", from: { x: 400, y: 400 }, to: { x: 450, y: 420 } } }],
      select: ["s-new001"],
    })
    /* Shift snaps a free line to 45°. */
    const snapped = gesture("line", world(), [{ x: 400, y: 400 }, { x: 500, y: 410 }], true)
    if (snapped.kind !== "patch" || snapped.ops[0]?.op !== "add" || snapped.ops[0].shape.kind !== "line") throw new Error("unreachable")
    expect(snapped.ops[0].shape.to).toEqual(snapAngle({ x: 400, y: 400 }, { x: 500, y: 410 }))
    expect(snapAngle({ x: 0, y: 0 }, { x: 100, y: 10 })).toEqual({ x: 100.4987562112089, y: 0 })
    expect(snapAngle({ x: 0, y: 0 }, { x: 60, y: 50 }).x).toBeCloseTo(snapAngle({ x: 0, y: 0 }, { x: 60, y: 50 }).y, 8)
    /* A click, and an arrow from a shape to itself, are nothing. */
    expect(gesture("arrow", world(), [{ x: 400, y: 400 }, { x: 401, y: 400 }])).toEqual({ kind: "none" })
    expect(gesture("arrow", world(), [{ x: 10, y: 10 }, { x: 90, y: 30 }])).toEqual({ kind: "none" })
    /* The preview shows the snapped ends as the drag stands. */
    const mid = penMove(penDown("arrow", world(), { at: { x: 10, y: 10 }, shift: false }), world(), { x: 240, y: 32 })
    expect(previewOf(mid, world())).toEqual([{ id: "preview", kind: "arrow", from: "a", to: "b" }])
  })

  test("a stroke is one add of its thinned points, capped under the store's bound", () => {
    const wobble = Array.from({ length: 30 }, (_, index) => ({ x: 400 + index * 0.5, y: 400 }))
    const effect = gesture("path", world(), wobble)
    expect(effect.kind).toBe("patch")
    if (effect.kind !== "patch") throw new Error("unreachable")
    const shape = effect.ops[0]!.op === "add" ? effect.ops[0]!.shape : undefined
    expect(shape?.kind).toBe("path")
    if (shape?.kind !== "path") throw new Error("unreachable")
    /* 14.5 units of travel at 0.5 per point: every 2 units kept, no pair closer. */
    expect(shape.points.length).toBeLessThan(wobble.length)
    for (let at = 1; at < shape.points.length; at += 1) {
      expect(Math.hypot(shape.points[at]!.x - shape.points[at - 1]!.x, 0)).toBeGreaterThanOrEqual(2)
    }
    const long = Array.from({ length: BOARD_MAX_PATH_POINTS * 2 }, (_, index) => ({ x: index * 3, y: 0 }))
    expect(simplifyPath(long)).toHaveLength(BOARD_MAX_PATH_POINTS)
    expect(simplifyPath(long)[0]).toEqual({ x: 0, y: 0 })
    expect(simplifyPath(long)[BOARD_MAX_PATH_POINTS - 1]).toEqual(long[long.length - 1])
    /* A click is no stroke. */
    expect(gesture("path", world(), [{ x: 400, y: 400 }])).toEqual({ kind: "none" })
  })

  test("the select tool: a press picks, shift toggles, empty space starts the rubber band", () => {
    expect(gesture("select", world(), [{ x: 10, y: 10 }])).toEqual({ kind: "select", ids: ["a"] })
    expect(gesture("select", world(["a"]), [{ x: 10, y: 10 }])).toEqual({ kind: "none" })
    expect(gesture("select", world(["a"]), [{ x: 240, y: 32 }], true)).toEqual({ kind: "select", ids: ["a", "b"] })
    expect(gesture("select", world(["a", "b"]), [{ x: 240, y: 32 }], true)).toEqual({ kind: "select", ids: ["a"] })
    /* The arrow paints over the shapes it joins; on its line, it is the hit. */
    expect(hitShape(shapes, { x: 240, y: 20 }, world().ends)?.id).toBe("ab")
    expect(penDown("select", world(), { at: { x: 500, y: 500 }, shift: false })).toEqual({ kind: "marquee", from: { x: 500, y: 500 }, to: { x: 500, y: 500 } })
    /* A still press on empty space clears; a band takes what it touches. */
    expect(gesture("select", world(["a"]), [{ x: 500, y: 500 }])).toEqual({ kind: "select", ids: [] })
    expect(gesture("select", world(), [{ x: 500, y: 500 }])).toEqual({ kind: "none" })
    expect(gesture("select", world(), [{ x: -5, y: -5 }, { x: 30, y: 30 }])).toEqual({ kind: "select", ids: ["a"] })
    /* Hits: a text by its line, an arrow by its drawn line, a path by its segments. */
    expect(hitShape(shapes, { x: 20, y: 103 }, world().ends)?.id).toBe("t")
    expect(hitShape(shapes, { x: 150, y: 20 }, world().ends)?.id).toBe("ab")
    expect(hitShape(shapes, { x: 20, y: 302 }, world().ends)?.id).toBe("p")
    expect(hitShape(shapes, { x: 20, y: 320 }, world().ends)).toBeUndefined()
  })

  test("dragging a shape moves it — and the whole selection when it is selected — as one patch", () => {
    expect(gesture("select", world(), [{ x: 10, y: 10 }, { x: 30, y: 15 }, { x: 40, y: 25 }])).toEqual({
      kind: "patch",
      ops: [{ op: "set", id: "a", fields: { x: 30, y: 15 } }],
    })
    const many = gesture("select", world(["a", "t", "free", "ab", "p"]), [{ x: 10, y: 10 }, { x: 20, y: 20 }])
    expect(many).toEqual({
      kind: "patch",
      ops: [
        { op: "set", id: "a", fields: { x: 10, y: 10 } },
        { op: "set", id: "t", fields: { x: 10, y: 110 } },
        { op: "set", id: "free", fields: { from: { x: 10, y: 210 }, to: { x: 60, y: 210 } } },
        /* ab is held by shapes at both ends: nothing of its own to move. */
        { op: "set", id: "p", fields: { points: [{ x: 10, y: 310 }, { x: 50, y: 310 }] } },
      ],
    })
    expect(moveOp(shapes[3]!, 5, 5)).toBeUndefined()
    expect(moveOp(shapes[0]!, 0, 0)).toBeUndefined()
    /* The preview moves with the hand. */
    const mid = penMove(penDown("select", world(), { at: { x: 10, y: 10 }, shift: false }), world(), { x: 30, y: 10 })
    expect(previewOf(mid, world())).toEqual([{ ...shapes[0]!, id: "preview-a", x: 20, y: 0 } as BoardShape])
  })

  test("the hand pans in any state; the eraser takes what it crossed, in one patch", () => {
    expect(penDown("hand", world(["a"]), { at: { x: 10, y: 10 }, shift: false })).toEqual({ kind: "pan", from: { x: 10, y: 10 } })
    expect(gesture("hand", world(), [{ x: 10, y: 10 }, { x: 50, y: 50 }])).toEqual({ kind: "none" })
    expect(gesture("eraser", world(), [{ x: 10, y: 10 }, { x: 20, y: 103 }, { x: 240, y: 32 }])).toEqual({
      kind: "patch",
      ops: [
        { op: "remove", id: "a" },
        { op: "remove", id: "t" },
        { op: "remove", id: "b" },
      ],
    })
    expect(gesture("eraser", world(), [{ x: 500, y: 500 }, { x: 520, y: 520 }])).toEqual({ kind: "none" })
  })

  test("nudge is one set per movable shape; duplicate is one patch of fresh copies, offset, links dropped", () => {
    expect(nudgeOps(shapes, new Set(["a", "ab", "free"]), 10, 0)).toEqual([
      { op: "set", id: "a", fields: { x: 10, y: 0 } },
      { op: "set", id: "free", fields: { from: { x: 10, y: 200 }, to: { x: 60, y: 200 } } },
    ])
    let n = 0
    const made = duplicateOps(
      [...shapes, { id: "w", kind: "rect", x: 0, y: 500, w: 10, h: 10, link: { session: "sess-w1" } }],
      new Set(["a", "b", "ab", "w"]),
      () => `c${(n += 1)}`,
    )
    expect(made.ids).toEqual(["c1", "c2", "c3", "c4"])
    expect(made.ops).toEqual([
      { op: "add", shape: { id: "c1", kind: "rect", x: 10, y: 10, w: 100, h: 40, text: "a" } },
      { op: "add", shape: { id: "c2", kind: "ellipse", x: 210, y: 10, w: 80, h: 40 } },
      /* The copied arrow joins the copies, not the originals. */
      { op: "add", shape: { id: "c3", kind: "arrow", from: "c1", to: "c2" } },
      { op: "add", shape: { id: "c4", kind: "rect", x: 10, y: 510, w: 10, h: 10 } },
    ])
  })

  test("a corner handle resizes to one set of the normalized box", () => {
    const w = world(["a"])
    let held = penDown("select", w, { at: { x: 100, y: 40 }, shift: false, handle: { id: "a", corner: "se" as const } })
    held = penMove(held, w, { x: 160, y: 90 })
    expect(penUp("select", held, w, { x: 160, y: 90 })).toEqual({
      kind: "patch",
      ops: [{ op: "set", id: "a", fields: { x: 0, y: 0, w: 160, h: 90 } }],
    })
    /* Dragging a corner past its opposite flips the box, never a negative size. */
    expect(resizeBox({ x: 0, y: 0, w: 100, h: 40 }, "nw", { x: 150, y: 60 })).toEqual({ x: 100, y: 40, w: 50, h: 20 })
    expect(penUp("select", IDLE, w, { x: 0, y: 0 })).toEqual({ kind: "none" })
  })
})
