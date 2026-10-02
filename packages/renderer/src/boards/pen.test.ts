/**
 * The pen, driven with plain numbers: every tool's gesture ends as exactly
 * one op with the right shape, arrows snap to the shape under either end,
 * strokes are thinned and capped, and the select tool's press, shift-press,
 * move and resize each come out as the one patch they are worth.
 */

import { describe, expect, test } from "bun:test"

import { boardArrowLabel, boardShapeBounds } from "../../../boards/src/board-layout"
import { BOARD_MAX_PATH_POINTS, renderedArrowRoute, routeMidpoint, type BoardShape } from "../../../boards/src/board-geometry"
import {
  bindAt,
  bindTargetOf,
  DEFAULT_BOX,
  doublePressOf,
  END_SLOP_PX,
  endpointLineOf,
  duplicateOps,
  extentOf,
  hitShape,
  IDLE,
  moveOp,
  nudgeOps,
  penCancel,
  penDown,
  penMove,
  penUp,
  previewOf,
  REACH_PX,
  reachFor,
  resizeBox,
  screenToBoard,
  scaleOps,
  simplifyPath,
  slopAt,
  snapAngle,
  squareBox,
  stillPressedShape,
  TOOL_KEYS,
  TOOLS,
  type Pointer,
  type PenWorld,
} from "./pen"
import { groupOps, ungroupOps } from "./groups"
import { snapTargets } from "./snap"

/** The id source for a gesture that mints nothing. */
const unminted = (): string => {
  throw new Error("This gesture mints no id.")
}

const shapes: BoardShape[] = [
  { id: "a", kind: "rect", x: 0, y: 0, w: 100, h: 40, text: "a" },
  { id: "b", kind: "ellipse", x: 200, y: 0, w: 80, h: 40 },
  { id: "t", kind: "text", x: 0, y: 100, text: "note" },
  { id: "ab", kind: "arrow", from: "a", to: "b" },
  { id: "free", kind: "arrow", from: { x: 0, y: 200 }, to: { x: 50, y: 200 } },
  { id: "p", kind: "path", points: [{ x: 0, y: 300 }, { x: 40, y: 300 }] },
]

/** A card pointing at some lines (DK-04): a box to the finger and the hand. */
const evidence: BoardShape = {
  id: "ev",
  kind: "file",
  x: 200,
  y: 0,
  w: 300,
  h: 120,
  source: { machine: "devbox", root: "tend", path: "src/focus.ts" },
  range: { from: 127, to: 130 },
  revision: "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90",
}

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
  test("move, resize and creation commit the snapped live geometry, with bypass staying raw", () => {
    const moving = { ...world(["a"]), snap: { targets: snapTargets(shapes), scale: 1 } }
    const down = penDown("select", moving, { at: { x: 10, y: 10 }, shift: false })
    const moved = penMove(down, moving, { x: 107, y: 13 })
    expect(previewOf(moved, moving)[0]).toMatchObject({ id: "a", x: 100, y: 0 })
    expect(moved.snap?.guides.map((guide) => [guide.axis, guide.at])).toEqual([["x", 200], ["y", 0]])
    expect(penUp("select", moved, moving, { x: 107, y: 13 }, unminted)).toMatchObject({ ops: [{ op: "set", id: "a", fields: { x: 100, y: 0 } }] })
    const bypassed = penMove(down, moving, { x: 107, y: 13 }, false, true)
    expect(previewOf(bypassed, moving)[0]).toMatchObject({ x: 97, y: 3 })
    expect(bypassed.snap?.guides).toEqual([])
    expect(penUp("select", bypassed, moving, { x: 107, y: 13 }, unminted)).toMatchObject({ ops: [{ fields: { x: 97, y: 3 } }] })

    const resize = penDown("select", moving, { at: { x: 100, y: 40 }, shift: false, handle: { id: "a", corner: "se" } })
    const grown = penMove(resize, moving, { x: 197, y: 80 })
    expect(previewOf(grown, moving)[0]).toMatchObject({ w: 200, h: 80 })
    expect(penUp("select", grown, moving, { x: 197, y: 80 }, unminted)).toMatchObject({ ops: [{ fields: { x: 0, y: 0, w: 200, h: 80 } }] })
    const ratio = penMove(resize, moving, { x: 197, y: 100 }, true)
    expect(previewOf(ratio, moving)[0]).toMatchObject({ w: 250, h: 100 })
    expect(ratio.snap?.guides.map((guide) => [guide.axis, guide.at])).toEqual([["y", 100]])

    const createWorld = { ...world(), snap: { targets: snapTargets([{ id: "target", kind: "rect", x: 200, y: 100, w: 80, h: 40 }]), scale: 1 } }
    const create = penMove(penDown("rect", createWorld, { at: { x: 120, y: 80 }, shift: false }), createWorld, { x: 196, y: 96 })
    expect(previewOf(create, createWorld)[0]).toMatchObject({ x: 120, y: 80, w: 80, h: 20 })
    expect(penUp("rect", create, createWorld, { x: 196, y: 96 }, id)).toMatchObject({ ops: [{ op: "add", shape: { x: 120, y: 80, w: 80, h: 20 } }] })
    const square = penMove(penDown("rect", createWorld, { at: { x: 120, y: 80 }, shift: true }), createWorld, { x: 196, y: 96 }, true)
    expect(previewOf(square, createWorld)[0]).toMatchObject({ x: 120, y: 80, w: 80, h: 80 })
    expect(square.snap?.guides.map((guide) => [guide.axis, guide.at])).toEqual([["x", 200]])
    const nearStart = penMove(penDown("rect", createWorld, { at: { x: 196, y: 96 }, shift: false }), createWorld, { x: 350, y: 250 })
    expect(previewOf(nearStart, createWorld)[0]).toMatchObject({ x: 200, y: 100, w: 150, h: 150 })
    expect(penUp("rect", nearStart, createWorld, { x: 350, y: 250 }, id)).toMatchObject({ ops: [{ shape: { x: 200, y: 100, w: 150, h: 150 } }] })
  })

  test("HTML is selectable, movable, duplicable and resizable through ordinary gestures", () => {
    const html: BoardShape = { id: "html", kind: "html", x: 0, y: 0, w: 640, h: 480, html: "<h1>Hello</h1>" }
    const w: PenWorld = { shapes: [html], selection: new Set([html.id]), ends: () => undefined }
    expect(hitShape(w.shapes, { x: 20, y: 20 }, w.ends)).toEqual(html)
    expect(moveOp(html, 10, 20)).toEqual({ op: "set", id: "html", fields: { x: 10, y: 20 } })
    expect(duplicateOps(w.shapes, w.selection, () => "copy").ops[0]).toEqual({ op: "add", shape: { ...html, id: "copy", x: 10, y: 10 } })
    const down = penDown("select", w, { at: { x: 640, y: 480 }, shift: false, handle: { id: "html", corner: "se" } })
    expect(down.kind).toBe("resize")
    const up = penUp("select", penMove(down, w, { x: 800, y: 600 }), w, { x: 800, y: 600 }, id)
    expect(up).toMatchObject({ kind: "patch", ops: [{ op: "set", id: "html", fields: { x: 0, y: 0, w: 800, h: 600 } }] })
  })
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

  test("a still press on a shape picks it in every drawing tool, with a mouse or a finger; the pen in an ink tool leaves a dot (BD-04)", () => {
    /* "a" spans 0..100 × 0..40, clear of the arrow "ab" that leaves its
       centre; a still press is one that never travels past the click slop. */
    const on = { x: 20, y: 10 }
    const lifted = { x: 21, y: 11 }
    const still = (tool: Parameters<typeof penDown>[0], pointerType?: "mouse" | "touch" | "pen", w = world()) => {
      let held = penDown(tool, w, { at: on, shift: false, ...(pointerType === undefined ? {} : { pointerType }) })
      held = penMove(held, w, { x: 21, y: 10 })
      held = penMove(held, w, lifted)
      return penUp(tool, held, w, lifted, id)
    }
    for (const tool of ["smart", "path", "rect", "ellipse", "diamond", "arrow", "line", "text"] as const) {
      expect(still(tool)).toEqual({ kind: "select", ids: ["a"] })
      expect(still(tool, "mouse")).toEqual({ kind: "select", ids: ["a"] })
      expect(still(tool, "touch")).toEqual({ kind: "select", ids: ["a"] })
      /* A drawing tool holds no selection of its own, so its pick is always
         said — even of the shape already selected — and the canvas lands in
         Select, where the pick's handles work. Under Select that press has
         nothing to say. */
      expect(still(tool, "mouse", world(["a"]))).toEqual({ kind: "select", ids: ["a"] })
    }
    expect(still("select", "mouse", world(["a"]))).toEqual({ kind: "none" })
    /* The still press the canvas reads for a file card's open (DK-04) is
       the same reading: a finger's tap with its wobble is still; a pen's
       in an ink tool is not a press on anything; a drag is not still. */
    const wobble = penMove(penDown("smart", world(), { at: on, shift: false, pointerType: "touch" }), world(), { x: 21, y: 10 })
    expect(stillPressedShape(wobble, world(), lifted)?.id).toBe("a")
    expect(stillPressedShape(penDown("path", world(), { at: on, shift: false, pointerType: "pen" }), world(), on)).toBeUndefined()
    expect(stillPressedShape(penMove(wobble, world(), { x: 60, y: 10 }), world(), { x: 60, y: 10 })).toBeUndefined()
    expect(stillPressedShape(penDown("select", world(), { at: on, shift: false }), world(), lifted)?.id).toBe("a")
    expect(stillPressedShape(penDown("select", world(), { at: on, shift: true }), world(), on)).toBeUndefined()
    expect(stillPressedShape(penDown("rect", world(), { at: on, shift: false }), world(), on)).toBeUndefined()
    /* The pen in an ink tool always inks: a still press on a shape is a dot, picked nothing. */
    for (const tool of ["smart", "path"] as const) {
      expect(still(tool, "pen")).toEqual({ kind: "patch", ops: [{ op: "add", shape: { id: "s-new001", kind: "path", points: [on, lifted] } }] })
    }
    /* Outside an ink tool the pen picks like any pointer. */
    expect(still("rect", "pen")).toEqual({ kind: "select", ids: ["a"] })
    /* On empty sheet a still stroke adds nothing, whoever pressed; the pen's dot lands. */
    const empty = { x: 500, y: 500 }
    expect(gesture("path", world(), [empty, empty])).toEqual({ kind: "none" })
    expect(gesture("smart", world(), [empty, { x: 501, y: 500 }])).toEqual({ kind: "none" })
    expect(penUp("path", penDown("path", world(), { at: empty, shift: false, pointerType: "pen" }), world(), empty, id)).toEqual({
      kind: "patch",
      ops: [{ op: "add", shape: { id: "s-new001", kind: "path", points: [empty, empty] } }],
    })
    /* A still line press on empty sheet stays nothing; a box press there is still the default box. */
    expect(gesture("arrow", world(), [empty, empty])).toEqual({ kind: "none" })
    expect(gesture("rect", world(), [empty, empty]).kind).toBe("patch")
  })

  test("the comment tool draws nothing: on the sheet it pans, so the canvas can pick the shape under the press itself", () => {
    expect(TOOL_KEYS.comment).toEqual(["n"])
    expect(TOOLS).toContain("comment")
    const w = world()
    expect(penDown("comment", w, { at: { x: 30, y: 40 }, shift: false })).toEqual({ kind: "pan", from: { x: 30, y: 40 } })
    expect(gesture("comment", w, [{ x: 30, y: 40 }, { x: 90, y: 40 }])).toEqual({ kind: "none" })
  })

  test("the text tool places with a click on the bare sheet and adds nothing until the editor commits; on a shape it picks", () => {
    expect(gesture("text", world(), [{ x: 500, y: 500 }])).toEqual({ kind: "edit", at: { x: 500, y: 500 } })
    /* A drag from a shape onto the sheet places where it ends. */
    expect(gesture("text", world(), [{ x: 30, y: 20 }, { x: 500, y: 500 }])).toEqual({ kind: "edit", at: { x: 500, y: 500 } })
    expect(gesture("text", world(), [{ x: 30, y: 20 }])).toEqual({ kind: "select", ids: ["a"] })
    expect(gesture("text", world(), [{ x: 10, y: 100 }])).toEqual({ kind: "select", ids: ["t"] })
    expect(previewOf(penDown("text", world(), { at: { x: 30, y: 20 }, shift: false }), world())).toEqual([])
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

  test("the smart pencil turns a straight stroke into one line", () => {
    expect(
      gesture("smart", world(), [
        { x: 400, y: 400 },
        { x: 425, y: 401 },
        { x: 450, y: 399 },
        { x: 475, y: 400 },
        { x: 500, y: 401 },
      ]),
    ).toEqual({
      kind: "patch",
      ops: [
        {
          op: "add",
          shape: {
            id: "s-new001",
            kind: "line",
            from: { x: 400, y: 400 },
            to: { x: 500, y: 401 },
          },
        },
      ],
    })
  })

  test("the smart pencil turns a shaft with two head wings into one arrow", () => {
    expect(
      gesture("smart", world(), [
        { x: 400, y: 400 },
        { x: 430, y: 401 },
        { x: 460, y: 399 },
        { x: 500, y: 400 },
        { x: 480, y: 386 },
        { x: 500, y: 400 },
        { x: 480, y: 414 },
      ]),
    ).toEqual({
      kind: "patch",
      ops: [
        {
          op: "add",
          shape: {
            id: "s-new001",
            kind: "arrow",
            from: { x: 400, y: 400 },
            to: { x: 500, y: 400 },
          },
        },
      ],
    })
  })

  test("the smart pencil keeps a curved shaft as a curved arrow", () => {
    expect(
      gesture("smart", world(), [
        { x: 400, y: 400 },
        { x: 430, y: 360 },
        { x: 470, y: 340 },
        { x: 510, y: 360 },
        { x: 550, y: 400 },
        { x: 590, y: 400 },
        { x: 570, y: 385 },
        { x: 590, y: 400 },
        { x: 570, y: 415 },
      ]),
    ).toEqual({
      kind: "patch",
      ops: [
        {
          op: "add",
          shape: {
            id: "s-new001",
            kind: "arrow",
            from: { x: 400, y: 400 },
            to: { x: 590, y: 400 },
            points: [
              { x: 430, y: 360 },
              { x: 470, y: 340 },
              { x: 510, y: 360 },
              { x: 550, y: 400 },
            ],
          },
        },
      ],
    })
  })

  test("the smart pencil turns a closed round stroke into one ellipse", () => {
    expect(
      gesture("smart", world(), [
        { x: 500, y: 400 },
        { x: 486, y: 366 },
        { x: 451, y: 349 },
        { x: 414, y: 364 },
        { x: 399, y: 401 },
        { x: 416, y: 436 },
        { x: 449, y: 451 },
        { x: 484, y: 437 },
        { x: 502, y: 402 },
      ]),
    ).toEqual({
      kind: "patch",
      ops: [{ op: "add", shape: { id: "s-new001", kind: "ellipse", x: 399, y: 349, w: 103, h: 102 } }],
    })
  })

  test("the smart pencil turns a closed four-sided stroke into one rectangle", () => {
    expect(
      gesture("smart", world(), [
        { x: 400, y: 401 },
        { x: 449, y: 398 },
        { x: 501, y: 402 },
        { x: 498, y: 425 },
        { x: 502, y: 451 },
        { x: 451, y: 448 },
        { x: 398, y: 452 },
        { x: 401, y: 425 },
        { x: 399, y: 403 },
      ]),
    ).toEqual({
      kind: "patch",
      ops: [{ op: "add", shape: { id: "s-new001", kind: "rect", x: 398, y: 398, w: 104, h: 54 } }],
    })
  })

  test("the smart pencil turns a closed tilted four-sided stroke into one diamond", () => {
    expect(
      gesture("smart", world(), [
        { x: 450, y: 349 },
        { x: 476, y: 376 },
        { x: 501, y: 401 },
        { x: 474, y: 426 },
        { x: 449, y: 451 },
        { x: 424, y: 424 },
        { x: 399, y: 399 },
        { x: 426, y: 374 },
        { x: 451, y: 350 },
      ]),
    ).toEqual({
      kind: "patch",
      ops: [{ op: "add", shape: { id: "s-new001", kind: "diamond", x: 399, y: 349, w: 102, h: 102 } }],
    })
  })

  test("the smart pencil keeps an uncertain stroke as freehand ink", () => {
    const points = [
      { x: 400, y: 400 },
      { x: 430, y: 420 },
      { x: 410, y: 450 },
      { x: 450, y: 470 },
    ]
    expect(gesture("smart", world(), points)).toEqual({
      kind: "patch",
      ops: [{ op: "add", shape: { id: "s-new001", kind: "path", points } }],
    })
  })

  test("the smart pencil rounds an open curve without losing its many turns", () => {
    const points = [
      { x: 400, y: 400 },
      { x: 430, y: 370 },
      { x: 460, y: 430 },
      { x: 490, y: 360 },
      { x: 520, y: 420 },
      { x: 550, y: 380 },
      { x: 580, y: 410 },
    ]
    const effect = gesture("smart", world(), points)
    expect(effect.kind).toBe("patch")
    if (effect.kind !== "patch" || effect.ops[0]?.op !== "add" || effect.ops[0].shape.kind !== "path") {
      throw new Error("unreachable")
    }
    const curve = effect.ops[0].shape.points
    expect(curve[0]).toEqual(points[0])
    expect(curve[curve.length - 1]).toEqual(points[points.length - 1])
    expect(curve.length).toBeGreaterThan(points.length)
    expect(curve).not.toContainEqual(points[1])
    const verticalTurns = curve.slice(2).reduce(
      (turns, point, index) => {
        const before = curve[index]!.y - curve[index + 1]!.y
        const after = curve[index + 1]!.y - point.y
        return turns + (Math.sign(before) !== Math.sign(after) ? 1 : 0)
      },
      0,
    )
    expect(verticalTurns).toBeGreaterThanOrEqual(4)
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
    /* A card is hit anywhere inside its box, and its extent is its box. */
    expect(hitShape([evidence], { x: 350, y: 60 }, world().ends)?.id).toBe("ev")
    expect(hitShape([evidence], { x: 350, y: 121 }, world().ends)).toBeUndefined()
    expect(extentOf({ ...world(), shapes: [evidence] }, new Set(["ev"]))).toEqual({ x: 200, y: 0, w: 300, h: 120 })
  })

  describe("groups (BD-22)", () => {
    /* Two boxes and the arrow between them, grouped; the text stands alone. */
    const grouped = shapes.map((shape) => (["a", "b", "ab"].includes(shape.id) ? { ...shape, group: "g1" } : shape))
    const inGroup = (selection: string[] = []): PenWorld => ({ ...world(selection), shapes: grouped })
    const press = (w: PenWorld, points: { x: number; y: number }[], shift = false) => {
      const [first, ...rest] = points
      let held = penDown("select", w, { at: first!, shift })
      for (const point of rest) held = penMove(held, w, point)
      return penUp("select", held, w, points[points.length - 1]!, id)
    }

    test("clicking a member selects every member; clicking the group again says nothing; shift toggles the whole group", () => {
      expect(press(inGroup(), [{ x: 10, y: 10 }])).toEqual({ kind: "select", ids: ["a", "b", "ab"] })
      expect(press(inGroup(), [{ x: 240, y: 32 }])).toEqual({ kind: "select", ids: ["a", "b", "ab"] })
      expect(press(inGroup(["a", "b", "ab"]), [{ x: 10, y: 10 }])).toEqual({ kind: "none" })
      expect(press(inGroup(["t"]), [{ x: 10, y: 10 }], true)).toEqual({ kind: "select", ids: ["t", "a", "b", "ab"] })
      expect(press(inGroup(["t", "a", "b", "ab"]), [{ x: 240, y: 32 }], true)).toEqual({ kind: "select", ids: ["t"] })
      /* A band touching one member takes the group. */
      expect(press(inGroup(), [{ x: -5, y: -5 }, { x: 30, y: 30 }])).toEqual({ kind: "select", ids: ["a", "b", "ab"] })
    })

    test("a double press picks only the member; once it is the selection, the next double press edits", () => {
      const a = grouped[0]!
      expect(doublePressOf(inGroup(["a", "b", "ab"]), a)).toBe("select")
      expect(doublePressOf(inGroup(), a)).toBe("select")
      expect(doublePressOf(inGroup(["a"]), a)).toBe("edit")
      expect(doublePressOf(inGroup(), grouped[2]!)).toBe("edit")
      /* The member picked alone is pressed without leaving the group's inside. */
      expect(press(inGroup(["a"]), [{ x: 10, y: 10 }])).toEqual({ kind: "none" })
    })

    test("dragging any member moves the group as one patch; dragging the member picked alone moves only it", () => {
      expect(press(inGroup(), [{ x: 210, y: 10 }, { x: 220, y: 20 }])).toEqual({
        kind: "patch",
        ops: [
          { op: "set", id: "a", fields: { x: 10, y: 10 } },
          { op: "set", id: "b", fields: { x: 210, y: 10 } },
        ],
      })
      expect(press(inGroup(["b"]), [{ x: 210, y: 10 }, { x: 220, y: 20 }])).toEqual({
        kind: "patch",
        ops: [{ op: "set", id: "b", fields: { x: 210, y: 10 } }],
      })
    })

    test("erasing any member erases the whole group; a shape in no group goes alone", () => {
      const erase = (points: { x: number; y: number }[]) => {
        const [first, ...rest] = points
        let held = penDown("eraser", inGroup(), { at: first!, shift: false })
        for (const point of rest) held = penMove(held, inGroup(), point)
        return penUp("eraser", held, inGroup(), points[points.length - 1]!, id)
      }
      const removes = (ids: string[]) => ({ kind: "patch" as const, ops: ids.map((removed) => ({ op: "remove" as const, id: removed })) })
      expect(erase([{ x: 10, y: 10 }])).toEqual(removes(["a", "b", "ab"]))
      expect(erase([{ x: 5, y: 105 }])).toEqual(removes(["t"]))
      expect(erase([{ x: 5, y: 105 }, { x: 210, y: 10 }])).toEqual(removes(["t", "a", "b", "ab"]))
    })

    test("grouping sets one fresh id on each selected shape; ungrouping clears every member the selection touches", () => {
      expect(groupOps(shapes, new Set(["a", "t"]), () => "g9")).toEqual([
        { op: "set", id: "a", fields: { group: "g9" } },
        { op: "set", id: "t", fields: { group: "g9" } },
      ])
      expect(groupOps(shapes, new Set(["a"]), () => "g9")).toEqual([])
      expect(groupOps(grouped, new Set(["a", "b", "ab"]), () => "g9")).toEqual([])
      expect(groupOps(grouped, new Set(["a", "b", "ab", "t"]), () => "g9")).toHaveLength(4)
      expect(ungroupOps(grouped, new Set(["a"]))).toEqual([
        { op: "set", id: "a", fields: { group: null } },
        { op: "set", id: "b", fields: { group: null } },
        { op: "set", id: "ab", fields: { group: null } },
      ])
      expect(ungroupOps(shapes, new Set(["a"]))).toEqual([])
    })

    test("a duplicated group is a fresh group of its copies; a lone copy of a member is in none", () => {
      let n = 0
      const whole = duplicateOps(grouped, new Set(["a", "b", "ab"]), () => `c${(n += 1)}`)
      expect(whole.ops.map((op) => (op.op === "add" ? op.shape.group : "?"))).toEqual(["c4", "c4", "c4"])
      const lone = duplicateOps(grouped, new Set(["a"]), () => "c9")
      expect(lone.ops).toEqual([{ op: "add", shape: { id: "c9", kind: "rect", x: 10, y: 10, w: 100, h: 40, text: "a" } }])
    })
  })

  test("a curved arrow is hit on its painted bend, not its straight chord", () => {
    const curved: BoardShape = {
      id: "curve",
      kind: "arrow",
      from: { x: 400, y: 300 },
      to: { x: 600, y: 300 },
      points: [{ x: 500, y: 200 }],
    }
    const ends: PenWorld["ends"] = (shape) => ({
      from: typeof shape.from === "string" ? { x: 0, y: 0 } : shape.from,
      to: typeof shape.to === "string" ? { x: 0, y: 0 } : shape.to,
    })
    expect(hitShape([curved], { x: 500, y: 225 }, ends)?.id).toBe("curve")
    expect(hitShape([curved], { x: 500, y: 300 }, ends)).toBeUndefined()
  })

  test("an auto-routed arrow is hit along its orthogonal route, where the hand's own curve never runs", () => {
    const routed: BoardShape = {
      id: "routed",
      kind: "arrow",
      from: { x: 0, y: 0 },
      to: { x: 200, y: 200 },
      points: [{ x: 200, y: 0 }],
      route: "auto",
    }
    const ends: PenWorld["ends"] = (shape) => ({
      from: typeof shape.from === "string" ? { x: 0, y: 0 } : shape.from,
      to: typeof shape.to === "string" ? { x: 0, y: 0 } : shape.to,
    })
    /* The corner leg is where the route actually runs. */
    expect(hitShape([routed], { x: 180, y: 0 }, ends)?.id).toBe("routed")
    expect(hitShape([routed], { x: 100, y: 100 }, ends)).toBeUndefined()
    /* The same points as the hand's own arrow are a curve that cuts the
       corner: the leg is no longer under the pointer. */
    const { route: _auto, ...byHand } = routed
    expect(hitShape([byHand as BoardShape], { x: 180, y: 0 }, ends)).toBeUndefined()
  })

  test("a waypoint of a routed arrow is dragged by hand: one set of the points, and the route becomes the person's", () => {
    const routed: BoardShape = {
      id: "routed",
      kind: "arrow",
      from: { x: 0, y: 0 },
      to: { x: 200, y: 200 },
      points: [{ x: 200, y: 0 }, { x: 200, y: 100 }],
      route: "auto",
    }
    const routedWorld: PenWorld = {
      shapes: [routed],
      selection: new Set(["routed"]),
      ends: () => ({ from: { x: 0, y: 0 }, to: { x: 200, y: 200 } }),
    }
    const press = { at: { x: 200, y: 0 }, shift: false, waypoint: { id: "routed", index: 0 } }
    const down = penDown("select", routedWorld, press)
    expect(down).toMatchObject({ kind: "waypoint", id: "routed", index: 0 })
    const moved = penMove(down, routedWorld, { x: 260, y: -40 })
    expect(previewOf(moved, routedWorld)).toEqual([
      { ...routed, route: "hand", points: [{ x: 260, y: -40 }, { x: 200, y: 100 }] } as BoardShape,
    ])
    expect(penUp("select", moved, routedWorld, { x: 260, y: -40 }, id)).toEqual({
      kind: "patch",
      ops: [
        {
          op: "set",
          id: "routed",
          fields: { points: [{ x: 260, y: -40 }, { x: 200, y: 100 }], route: "hand" },
        },
      ],
    })
    /* No handle under the pointer: the press is the ordinary pick. */
    expect(penDown("select", routedWorld, { at: { x: 200, y: 0 }, shift: false }).kind).not.toBe("waypoint")
  })

  test("free text can be picked and moved across its full wrapped footprint at every size", () => {
    for (const size of ["s", "m", "l"] as const) {
      const text: BoardShape = { id: "note", kind: "text", x: 40, y: 200, size, wrapWidth: 240, text: "A long note that wraps into several lines\nAnd an explicit final line" }
      const bounds = boardShapeBounds(text)!
      const held: PenWorld = { shapes: [text], selection: new Set([text.id]), ends: () => undefined }
      const at = { x: Math.floor(bounds.x1 - 1), y: Math.floor(bounds.y1 - 1) }
      expect(hitShape(held.shapes, at, held.ends)?.id).toBe(text.id)
      expect(hitShape(held.shapes, { x: bounds.x0 - 2, y: bounds.y0 }, held.ends)?.id).toBe(text.id)
      expect(hitShape(held.shapes, { x: bounds.x1 + 20, y: bounds.y1 }, held.ends)).toBeUndefined()
      expect(extentOf(held, held.selection)).toEqual({ x: bounds.x0, y: bounds.y0, w: bounds.x1 - bounds.x0, h: bounds.y1 - bounds.y0 })
      expect(gesture("select", held, [at, { x: at.x + 20, y: at.y + 10 }])).toEqual({ kind: "patch", ops: [{ op: "set", id: text.id, fields: { x: 60, y: 210 } }] })
      expect(gesture("select", { ...held, selection: new Set() }, [
        { x: bounds.x1 + 10, y: bounds.y1 + 10 }, { x: bounds.x1 - 2, y: bounds.y1 - 2 },
      ])).toEqual({ kind: "select", ids: [text.id] })
    }
    const short: BoardShape = { id: "short", kind: "text", x: 0, y: 0, text: "a" }
    expect(hitShape([short], { x: 100, y: 0 }, () => undefined)).toBeUndefined()
  })

  test("connector labels remain selectable away from the shaft and move with their connector", () => {
    for (const kind of ["arrow", "line"] as const) {
      const connector: Extract<BoardShape, { kind: "arrow" | "line" }> = { id: "labelled", kind, from: { x: 0, y: 100 }, to: { x: 200, y: 100 }, text: "Review\nthis change" }
      const obstacle: BoardShape = { id: "obstacle", kind: "rect", x: 60, y: 50, w: 80, h: 100 }
      const held: PenWorld = { shapes: [obstacle, connector], selection: new Set([connector.id]), ends: () => ({ from: { x: 0, y: 100 }, to: { x: 200, y: 100 } }) }
      const ends = held.ends(connector)!
      const label = boardArrowLabel(connector, routeMidpoint(renderedArrowRoute(connector, ends.from, ends.to)), held.shapes)
      expect(label.leader).toBeDefined()
      expect(hitShape(held.shapes, { x: label.x, y: label.y }, held.ends)?.id).toBe(connector.id)
      expect(hitShape(held.shapes, { x: 20, y: 100 }, held.ends)?.id).toBe(connector.id)
      const extent = extentOf(held, held.selection)!
      expect(extent.y).toBeLessThanOrEqual(label.y - label.height / 2)
      expect(extent.y + extent.h).toBeGreaterThanOrEqual(label.y + label.height / 2)
      expect(extent.x).toBeLessThanOrEqual(label.x - label.width / 2)
      expect(extent.x + extent.w).toBeGreaterThanOrEqual(label.x + label.width / 2)
      expect(gesture("select", held, [{ x: label.x, y: label.y }, { x: label.x + 20, y: label.y + 10 }])).toEqual({ kind: "patch", ops: [{ op: "set", id: connector.id, fields: { from: { x: 20, y: 110 }, to: { x: 220, y: 110 } } }] })
    }
  })

  test("a curved arrow's selection extent includes its bend", () => {
    const curved: BoardShape = {
      id: "curve",
      kind: "arrow",
      from: { x: 400, y: 300 },
      to: { x: 600, y: 300 },
      points: [{ x: 500, y: 200 }],
    }
    const curvedWorld: PenWorld = {
      shapes: [curved],
      selection: new Set(["curve"]),
      ends: () => ({ from: { x: 400, y: 300 }, to: { x: 600, y: 300 } }),
    }
    expect(extentOf(curvedWorld, curvedWorld.selection)).toEqual({ x: 400, y: 225, w: 200, h: 75 })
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
    /* An evidence card moves by its origin like a box (WB-04-1b): the
       card's provenance rides untouched. */
    expect(moveOp(evidence, 5, 7)).toEqual({ op: "set", id: "ev", fields: { x: 205, y: 7 } })
    /* The preview moves with the hand. */
    const mid = penMove(penDown("select", world(), { at: { x: 10, y: 10 }, shift: false }), world(), { x: 30, y: 10 })
    expect(previewOf(mid, world())).toEqual([{ ...shapes[0]!, x: 20, y: 0 } as BoardShape])
  })

  test("moving a curved arrow carries its route with its free endpoints", () => {
    const curved: BoardShape = {
      id: "curve",
      kind: "arrow",
      from: { x: 0, y: 0 },
      to: { x: 200, y: 0 },
      points: [{ x: 100, y: 80 }],
    }
    expect(moveOp(curved, 10, 20)).toEqual({
      op: "set",
      id: "curve",
      fields: {
        from: { x: 10, y: 20 },
        to: { x: 210, y: 20 },
        points: [{ x: 110, y: 100 }],
      },
    })
  })

  test("an auto-routed arrow has nothing of its own to move: the daemon re-routes it around what moved", () => {
    const auto: BoardShape = {
      id: "auto",
      kind: "arrow",
      from: "a",
      to: "b",
      points: [{ x: 150, y: -40 }],
      route: "auto",
    }
    expect(moveOp(auto, 10, 20)).toBeUndefined()
    expect(nudgeOps([...shapes, auto], new Set(["a", "auto"]), 10, 0)).toEqual([
      { op: "set", id: "a", fields: { x: 10, y: 0 } },
    ])
    expect(
      scaleOps(
        { shapes: [auto], selection: new Set(["auto"]), ends: () => ({ from: { x: 0, y: 0 }, to: { x: 200, y: 0 } }) },
        new Set(["auto"]),
        { x: 0, y: 0, w: 100, h: 100 },
        { x: 0, y: 0, w: 200, h: 200 },
      ),
    ).toEqual([])
  })

  test("moving a box carries only its hand-routed self-loop points in the same patch and preview", () => {
    const box: BoardShape = { id: "entity", kind: "rect", x: 0, y: 0, w: 100, h: 70 }
    const loop: BoardShape = { id: "loop", kind: "arrow", from: "entity", to: "entity", route: "hand", points: [{ x: 130, y: -40 }, { x: 170, y: -40 }], text: "refers" }
    const other: BoardShape = { id: "other", kind: "rect", x: 300, y: 0, w: 100, h: 70 }
    const edge: BoardShape = { id: "edge", kind: "line", from: "entity", to: "other", text: "owns" }
    const auto: BoardShape = { id: "auto", kind: "arrow", from: "entity", to: "other", route: "auto", points: [{ x: 200, y: -70 }] }
    const all = [box, loop, other, edge, auto]
    const ops = nudgeOps(all, new Set(["entity"]), 20, 30)
    expect(ops).toEqual([
      { op: "set", id: "entity", fields: { x: 20, y: 30 } },
      { op: "set", id: "loop", fields: { from: "entity", to: "entity", points: [{ x: 150, y: -10 }, { x: 190, y: -10 }] } },
    ])
    expect(nudgeOps(all, new Set(["entity", "loop"]), 20, 30)).toEqual(ops)
    const w = { ...world(["entity"]), shapes: all }
    const held = penMove(penDown("select", w, { at: { x: 20, y: 30 }, shift: false }), w, { x: 40, y: 60 })
    expect(previewOf(held, w).map(shape => shape.id)).toEqual(["entity", "loop"])
    expect(previewOf(held, w)[1]).toMatchObject({ points: [{ x: 150, y: -10 }, { x: 190, y: -10 }] })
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

  test("duplicating a curved arrow offsets its route and reconnects copied anchors", () => {
    let n = 0
    const made = duplicateOps(
      [
        shapes[0]!,
        shapes[1]!,
        { id: "curve", kind: "arrow", from: "a", to: "b", points: [{ x: 150, y: -60 }] },
      ],
      new Set(["a", "b", "curve"]),
      () => `d${(n += 1)}`,
    )
    expect(made.ops[2]).toEqual({
      op: "add",
      shape: { id: "d3", kind: "arrow", from: "d1", to: "d2", points: [{ x: 160, y: -50 }] },
    })
  })

  test("group scaling maps a curved arrow's endpoints and route together", () => {
    const curved: BoardShape = {
      id: "curve",
      kind: "arrow",
      from: { x: 0, y: 0 },
      to: { x: 200, y: 0 },
      points: [{ x: 100, y: 80 }],
    }
    const curvedWorld: PenWorld = {
      shapes: [curved],
      selection: new Set(["curve"]),
      ends: () => ({ from: { x: 0, y: 0 }, to: { x: 200, y: 0 } }),
    }
    expect(scaleOps(curvedWorld, curvedWorld.selection, { x: 0, y: 0, w: 200, h: 100 }, { x: 10, y: 20, w: 400, h: 200 })).toEqual([
      {
        op: "set",
        id: "curve",
        fields: {
          from: { x: 10, y: 20 },
          to: { x: 410, y: 20 },
          points: [{ x: 210, y: 180 }],
        },
      },
    ])
  })

  /* A saved diagram can still be resized, but copying would create a new
     opaque Mermaid block, which the board writer now refuses. */
  test("an older Mermaid diagram cannot duplicate and still scales as a box", () => {
    const diagram: BoardShape = { id: "m", kind: "mermaid", x: 0, y: 0, w: 200, h: 100, source: "pie\n  \"A\" : 1\n", link: { session: "sess-w1" } }
    let n = 0
    expect(() => duplicateOps([diagram], new Set(["m"]), () => `m${(n += 1)}`)).toThrow("cannot be duplicated")
    expect(n).toBe(0)
    const at: PenWorld = { shapes: [diagram], selection: new Set(["m"]), ends: () => undefined }
    expect(scaleOps(at, at.selection, { x: 0, y: 0, w: 200, h: 100 }, { x: 10, y: 20, w: 400, h: 50 })).toEqual([
      { op: "set", id: "m", fields: { x: 10, y: 20, w: 400, h: 50 } },
    ])
    expect(scaleOps(at, at.selection, { x: 0, y: 0, w: 200, h: 100 }, { x: 10, y: 20, w: 0, h: -50 })).toEqual([
      { op: "set", id: "m", fields: { x: 10, y: -30, w: 1, h: 50 } },
    ])
  })

  test("a corner handle resizes to one set of the normalized box", () => {
    const w = world(["a"])
    let held = penDown("select", w, { at: { x: 100, y: 40 }, shift: false, handle: { id: "a", corner: "se" as const } })
    held = penMove(held, w, { x: 160, y: 90 })
    expect(penUp("select", held, w, { x: 160, y: 90 }, unminted)).toEqual({
      kind: "patch",
      ops: [{ op: "set", id: "a", fields: { x: 0, y: 0, w: 160, h: 90 } }],
    })
    /* Dragging a corner past its opposite flips the box, never a negative size. */
    expect(resizeBox({ x: 0, y: 0, w: 100, h: 40 }, "nw", { x: 150, y: 60 })).toEqual({ x: 100, y: 40, w: 50, h: 20 })
    expect(penUp("select", IDLE, w, { x: 0, y: 0 }, unminted)).toEqual({ kind: "none" })
  })

  test("shift while resizing keeps the box's own ratio, anchored at the opposite corner; the axis that changed more drives (BD-07)", () => {
    /* The audit's box: 228×103. Its NE handle dragged +40,−10 with shift
       made a 268×268 square that swallowed its neighbour. */
    const wide: BoardShape = { id: "wide", kind: "rect", x: 100, y: 200, w: 228, h: 103 }
    const w: PenWorld = { shapes: [wide], selection: new Set(["wide"]), ends: () => undefined }
    const ne = { x: 328, y: 200 }
    let held = penDown("select", w, { at: ne, shift: true, handle: { id: "wide", corner: "ne" } })
    held = penMove(held, w, { x: 368, y: 190 }, true)
    const up = penUp("select", held, w, { x: 368, y: 190 }, unminted)
    const set = up.kind === "patch" ? up.ops[0] : undefined
    expect(set?.op).toBe("set")
    const box = (set?.op === "set" ? set.fields : {}) as { x: number; y: number; w: number; h: number }
    expect(box.w / box.h).toBeCloseTo(228 / 103, 2)
    expect(Math.abs(box.w / box.h - 2.21)).toBeLessThanOrEqual(0.01)
    /* The x drive: 40/228 is the larger change, so the width is the drag's 268 and the height follows. */
    expect(box.w).toBeCloseTo(268, 6)
    expect(box.h).toBeCloseTo(268 * (103 / 228), 6)
    /* The SW corner has not moved. */
    expect(box.x).toBe(100)
    expect(box.y + box.h).toBeCloseTo(303, 6)
    /* The preview shows the same box while the drag stands. */
    expect(previewOf(held, w)[0]).toMatchObject({ id: "wide", x: 100, w: box.w, h: box.h })
    /* The y drive from the SE corner: −10 on 228 wide is less than +30 on 103 tall, so the height leads. */
    let tall = penDown("select", w, { at: { x: 328, y: 303 }, shift: true, handle: { id: "wide", corner: "se" } })
    tall = penMove(tall, w, { x: 318, y: 333 }, true)
    expect(penUp("select", tall, w, { x: 318, y: 333 }, unminted)).toEqual({
      kind: "patch",
      ops: [{ op: "set", id: "wide", fields: { x: 100, y: 200, w: 133 * (228 / 103), h: 133 } }],
    })
    /* Shift pressed mid-drag applies from there; released, the corner goes free again. */
    let late = penDown("select", w, { at: ne, shift: false, handle: { id: "wide", corner: "ne" } })
    late = penMove(late, w, { x: 368, y: 190 }, true)
    expect(previewOf(late, w)[0]).toMatchObject({ w: 268, h: 268 * (103 / 228) })
    late = penMove(late, w, { x: 368, y: 190 }, false)
    expect(previewOf(late, w)[0]).toMatchObject({ w: 268, h: 113 })
  })

  test("shift while shrinking keeps the ratio too: the axis that changed more drives, whether it grew or shrank (BD-07)", () => {
    const wide: BoardShape = { id: "wide", kind: "rect", x: 100, y: 200, w: 228, h: 103 }
    const w: PenWorld = { shapes: [wide], selection: new Set(["wide"]), ends: () => undefined }
    const shiftDrag = (corner: "nw" | "ne" | "sw" | "se", from: { x: number; y: number }, to: { x: number; y: number }) => {
      const held = penMove(penDown("select", w, { at: from, shift: true, handle: { id: "wide", corner } }), w, to, true)
      const up = penUp("select", held, w, to, unminted)
      return (up.kind === "patch" && up.ops[0]?.op === "set" ? up.ops[0].fields : {}) as { x: number; y: number; w: number; h: number }
    }
    /* The SE handle dragged straight left to x = 214: the width halves and
       the height follows, anchored at the NW corner. */
    expect(shiftDrag("se", { x: 328, y: 303 }, { x: 214, y: 303 })).toEqual({ x: 100, y: 200, w: 114, h: 51.5 })
    /* The NE handle dragged straight down to y = 250: the height is 53 (the
       SW corner, at y = 303, is the anchor) and the width follows. */
    const shorter = shiftDrag("ne", { x: 328, y: 200 }, { x: 328, y: 250 })
    expect(shorter.h).toBe(53)
    expect(shorter.w).toBeCloseTo(53 * (228 / 103), 6)
    expect(shorter.x).toBe(100)
    expect(shorter.y + shorter.h).toBe(303)
    /* A diagonal drag inward to 60 % × 90 %: the width's change is the larger, so the box is 60 %. */
    const inward = shiftDrag("se", { x: 328, y: 303 }, { x: 100 + 228 * 0.6, y: 200 + 103 * 0.9 })
    expect(inward.w).toBeCloseTo(228 * 0.6, 6)
    expect(inward.h).toBeCloseTo(103 * 0.6, 6)
    expect(inward.w / inward.h).toBeCloseTo(228 / 103, 6)
    /* Shrunk on one side and grown more on the other: the growth drives. */
    const mixed = shiftDrag("se", { x: 328, y: 303 }, { x: 100 + 228 * 0.9, y: 200 + 103 * 1.5 })
    expect(mixed.h).toBeCloseTo(103 * 1.5, 6)
    expect(mixed.w).toBeCloseTo(228 * 1.5, 6)
  })

  test("shift on a group's corner keeps the selection bounds' ratio (BD-07)", () => {
    /* a (0..100 × 0..40) and b (200..280 × 0..40): bounds 280×40. */
    const w = world(["a", "b"])
    let held = penDown("select", w, { at: { x: 280, y: 40 }, shift: true, group: "se" })
    expect(held.kind).toBe("selection-box")
    /* +140 on 280 wide outweighs +10 on 40 tall: both scale by 1.5. */
    held = penMove(held, w, { x: 420, y: 50 }, true)
    expect(penUp("select", held, w, { x: 420, y: 50 }, unminted)).toEqual({
      kind: "patch",
      ops: [
        { op: "set", id: "a", fields: { x: 0, y: 0, w: 150, h: 60 } },
        { op: "set", id: "b", fields: { x: 300, y: 0, w: 120, h: 60 } },
      ],
    })
    expect(previewOf(held, w).map((shape) => shape.id)).toEqual(["a", "b"])
  })

  describe("reach is measured on screen (BD-10)", () => {
    /* "free" runs from (0, 200) to (50, 200); a point `px` screen pixels
       below its middle, at a zoom of `scale`. */
    const below = (px: number, scale: number) => ({ x: 25, y: 200 + screenToBoard(px, scale) })

    test("one helper turns screen pixels into board units at the camera's scale", () => {
      expect(screenToBoard(6, 0.5)).toBe(12)
      expect(screenToBoard(6, 1)).toBe(6)
      expect(screenToBoard(12, 2)).toBe(6)
    })

    test("a mouse reaches 6 screen px and a finger or a pen 12, at every zoom", () => {
      expect(REACH_PX).toEqual({ mouse: 6, touch: 12, pen: 12 })
      expect(reachFor("mouse", 0.5)).toBe(12)
      expect(reachFor("touch", 0.5)).toBe(24)
      expect(reachFor("pen", 2)).toBe(6)
    })

    test("zoomed out to 44 %, a mouse hits an arrow 5 screen px off its line; zoomed in to 200 %, it misses at 7", () => {
      const ends = world().ends
      expect(hitShape(shapes, below(5, 0.44), ends, reachFor("mouse", 0.44))?.id).toBe("free")
      expect(hitShape(shapes, below(7, 0.44), ends, reachFor("mouse", 0.44))).toBeUndefined()
      expect(hitShape(shapes, below(5, 2), ends, reachFor("mouse", 2))?.id).toBe("free")
      expect(hitShape(shapes, below(7, 2), ends, reachFor("mouse", 2))).toBeUndefined()
      /* A finger's 12 px reaches the arrow at 11 px, and not at 13. */
      expect(hitShape(shapes, below(11, 2), ends, reachFor("touch", 2))?.id).toBe("free")
      expect(hitShape(shapes, below(13, 2), ends, reachFor("touch", 2))).toBeUndefined()
    })

    test("a stroke is reached the same way", () => {
      /* "p" runs from (0, 300) to (40, 300). */
      const off = (px: number, scale: number) => ({ x: 20, y: 300 + screenToBoard(px, scale) })
      expect(hitShape(shapes, off(5, 0.44), world().ends, reachFor("mouse", 0.44))?.id).toBe("p")
      expect(hitShape(shapes, off(7, 2), world().ends, reachFor("mouse", 2))).toBeUndefined()
    })

    test("text is reached half as far as a line, on screen", () => {
      const held: PenWorld = { shapes: [shapes[2]!], selection: new Set(), ends: () => undefined }
      const bounds = boardShapeBounds(shapes[2]!)!
      const left = (px: number, scale: number) => ({ x: bounds.x0 - screenToBoard(px, scale), y: (bounds.y0 + bounds.y1) / 2 })
      expect(hitShape(held.shapes, left(2.5, 0.44), held.ends, reachFor("mouse", 0.44))?.id).toBe("t")
      expect(hitShape(held.shapes, left(3.5, 0.44), held.ends, reachFor("mouse", 0.44))).toBeUndefined()
      expect(hitShape(held.shapes, left(5.5, 0.44), held.ends, reachFor("touch", 0.44))?.id).toBe("t")
    })

    test("the pen's gestures reach as far as the world says", () => {
      /* The canvas hands the pen a world whose reach is the pointer's at the
         camera's scale: a mouse press 5 screen px off "free" at 44 % picks
         it, and at 200 % a press 7 px off starts the rubber band. */
      const zoomedOut: PenWorld = { ...world(), reach: reachFor("mouse", 0.44) }
      expect(gesture("select", zoomedOut, [below(5, 0.44)])).toEqual({ kind: "select", ids: ["free"] })
      const zoomedIn: PenWorld = { ...world(), reach: reachFor("mouse", 2) }
      expect(penDown("select", zoomedIn, { at: below(7, 2), shift: false }).kind).toBe("marquee")
      /* The eraser and an arrow's ends read the same reach. */
      expect(gesture("eraser", zoomedOut, [below(5, 0.44)])).toEqual({ kind: "patch", ops: [{ op: "remove", id: "free" }] })
    })
  })

  test("a handle grabbed through its wider zone moves by the pointer's travel, never jumping to the pointer (BD-10)", () => {
    /* "a" is 0..100 × 0..40; its SE handle is grabbed 16 units out on both
       axes, then dragged +40, +20. */
    const w = world(["a"])
    let held = penDown("select", w, { at: { x: 116, y: 56 }, shift: false, handle: { id: "a", corner: "se" } })
    expect(previewOf(held, w)[0]).toMatchObject({ x: 0, y: 0, w: 100, h: 40 })
    held = penMove(held, w, { x: 156, y: 76 })
    expect(previewOf(held, w)[0]).toMatchObject({ x: 0, y: 0, w: 140, h: 60 })
    expect(penUp("select", held, w, { x: 156, y: 76 }, unminted)).toEqual({ kind: "patch", ops: [{ op: "set", id: "a", fields: { x: 0, y: 0, w: 140, h: 60 } }] })
    /* A group's corner: bounds 0..280 × 0..40, grabbed 10 out; the grab
       itself leaves both boxes where they are, and dragged +28, +4 it
       scales by 1.1. */
    const g = world(["a", "b"])
    const group = penDown("select", g, { at: { x: 290, y: 50 }, shift: false, group: "se" })
    expect(previewOf(group, g)).toMatchObject([
      { x: 0, y: 0, w: 100, h: 40 },
      { x: 200, y: 0, w: 80, h: 40 },
    ])
    const scaled = penUp("select", penMove(group, g, { x: 318, y: 54 }), g, { x: 318, y: 54 }, unminted)
    expect(scaled.kind === "patch" ? scaled.ops.map((op) => (op.op === "set" ? Math.round((op.fields.w as number) * 10) / 10 : 0)) : []).toEqual([110, 88])
    /* A waypoint grabbed 5 out keeps that offset. */
    const routed: BoardShape = { id: "r", kind: "arrow", from: { x: 0, y: 0 }, to: { x: 100, y: 0 }, points: [{ x: 50, y: 50 }] }
    const rw: PenWorld = { shapes: [routed], selection: new Set(["r"]), ends: () => ({ from: { x: 0, y: 0 }, to: { x: 100, y: 0 } }) }
    const point = penDown("select", rw, { at: { x: 55, y: 55 }, shift: false, waypoint: { id: "r", index: 0 } })
    expect(penUp("select", penMove(point, rw, { x: 65, y: 55 }), rw, { x: 65, y: 55 }, unminted)).toEqual({
      kind: "patch",
      ops: [{ op: "set", id: "r", fields: { points: [{ x: 60, y: 50 }], route: "hand" } }],
    })
  })

  test("a handle tapped without travel sends nothing, so no step lands on the undo stack (BD-10)", () => {
    /* Each tap lands in its handle's zone, off the handle itself, and lifts
       within the click slop: a corner, a group's corner, a waypoint. */
    const w = world(["a"])
    const corner = penDown("select", w, { at: { x: 116, y: 56 }, shift: false, handle: { id: "a", corner: "se" } })
    expect(penUp("select", penMove(corner, w, { x: 117, y: 57 }), w, { x: 117, y: 57 }, unminted)).toEqual({ kind: "none" })
    const g = world(["a", "b"])
    const group = penDown("select", g, { at: { x: 290, y: 50 }, shift: false, group: "se" })
    expect(penUp("select", group, g, { x: 290, y: 50 }, unminted)).toEqual({ kind: "none" })
    const routed: BoardShape = { id: "r", kind: "arrow", from: { x: 0, y: 0 }, to: { x: 100, y: 0 }, points: [{ x: 50, y: 50 }] }
    const rw: PenWorld = { shapes: [routed], selection: new Set(["r"]), ends: () => ({ from: { x: 0, y: 0 }, to: { x: 100, y: 0 } }) }
    const point = penDown("select", rw, { at: { x: 55, y: 55 }, shift: false, waypoint: { id: "r", index: 0 } })
    expect(penUp("select", point, rw, { x: 55, y: 55 }, unminted)).toEqual({ kind: "none" })
  })

  test("a handle's slop is read on screen: a small drag at a high zoom commits what its preview showed, and a tap still sends nothing (BD-10)", () => {
    /* "a" is 0..100 × 0..40. At 400 % a 10 px drag is 2.5 board units,
       under the 3-unit slop at 100 %, yet plainly a drag on screen. */
    for (const scale of [4, 10]) {
      const w: PenWorld = { ...world(["a"]), slop: slopAt(scale) }
      const step = screenToBoard(10, scale)
      const to = { x: 100 + step, y: 40 }
      const held = penMove(penDown("select", w, { at: { x: 100, y: 40 }, shift: false, handle: { id: "a", corner: "se" } }), w, to)
      expect(previewOf(held, w)[0]).toMatchObject({ w: 100 + step, h: 40 })
      expect(penUp("select", held, w, to, unminted)).toEqual({ kind: "patch", ops: [{ op: "set", id: "a", fields: { x: 0, y: 0, w: 100 + step, h: 40 } }] })
      /* 2 px on screen is a tap: the preview holds the shape still, and
         the release sends nothing. */
      const jitter = { x: 100 + screenToBoard(2, scale), y: 40 }
      const tap = penMove(penDown("select", w, { at: { x: 100, y: 40 }, shift: false, handle: { id: "a", corner: "se" } }), w, jitter)
      expect(previewOf(tap, w)[0]).toMatchObject({ w: 100, h: 40 })
      expect(penUp("select", tap, w, jitter, unminted)).toEqual({ kind: "none" })
      /* A group's corner and a waypoint read the same slop. */
      const g: PenWorld = { ...world(["a", "b"]), slop: slopAt(scale) }
      const corner = { x: 280 + step, y: 40 }
      const group = penMove(penDown("select", g, { at: { x: 280, y: 40 }, shift: false, group: "se" }), g, corner)
      expect(previewOf(group, g)[1]).toMatchObject({ x: 200 * ((280 + step) / 280) })
      expect(penUp("select", group, g, corner, unminted).kind).toBe("patch")
      const routed: BoardShape = { id: "r", kind: "arrow", from: { x: 0, y: 0 }, to: { x: 100, y: 0 }, points: [{ x: 50, y: 50 }] }
      const rw: PenWorld = { shapes: [routed], selection: new Set(["r"]), ends: () => ({ from: { x: 0, y: 0 }, to: { x: 100, y: 0 } }), slop: slopAt(scale) }
      const nudged = { x: 50 + step, y: 50 }
      const point = penMove(penDown("select", rw, { at: { x: 50, y: 50 }, shift: false, waypoint: { id: "r", index: 0 } }), rw, nudged)
      expect(previewOf(point, rw)[0]).toMatchObject({ points: [nudged] })
      expect(penUp("select", point, rw, nudged, unminted)).toEqual({
        kind: "patch",
        ops: [{ op: "set", id: "r", fields: { points: [nudged], route: "hand" } }],
      })
    }
  })
  describe("an arrow's ends are re-pointed by their handles (BD-08)", () => {
    /* A (0..100 × 0..40) → B (200..280 × 0..40) along y = 20, drawn from
       A's right side to B's left; C stands below, clear of the line. */
    const A: BoardShape = { id: "A", kind: "rect", x: 0, y: 0, w: 100, h: 40 }
    const B: BoardShape = { id: "B", kind: "rect", x: 200, y: 0, w: 80, h: 40 }
    const C: BoardShape = { id: "C", kind: "rect", x: 200, y: 200, w: 80, h: 40 }
    const ab: BoardShape = { id: "ab", kind: "arrow", from: "A", to: "B", text: "then" }
    const drawnEnds = new Map([["ab", { from: { x: 100, y: 20 }, to: { x: 200, y: 20 } }]])
    const endsWorld = (line: BoardShape, extra: BoardShape[] = [], scale = 1): PenWorld => ({
      shapes: [A, B, C, ...extra, line],
      selection: new Set([line.id]),
      ends: (drawn) => drawnEnds.get(drawn.id) ?? { from: { x: 100, y: 20 }, to: { x: 200, y: 20 } },
      reach: reachFor("mouse", scale),
      slop: slopAt(scale),
    })
    /** Press an end's handle, move through `path`, release at the last point. */
    const drag = (w: PenWorld, end: "from" | "to", path: { x: number; y: number }[], pointerType: Pointer = "mouse") => {
      const line = endpointLineOf(w.shapes, w.selection)!
      const at = w.ends(line as Extract<BoardShape, { kind: "arrow" | "line" }>)![end]
      let held = penDown("select", w, { at, shift: false, pointerType, endpoint: { id: line.id, end } })
      for (const point of path) held = penMove(held, w, point)
      return { held, up: penUp("select", held, w, path.at(-1) ?? at, unminted) }
    }

    test("the one selected arrow or line wears the end handles; a group or a box does not", () => {
      expect(endpointLineOf([A, B, ab], new Set(["ab"]))?.id).toBe("ab")
      const line: BoardShape = { id: "l", kind: "line", from: "A", to: { x: 0, y: 300 } }
      expect(endpointLineOf([A, line], new Set(["l"]))?.id).toBe("l")
      expect(endpointLineOf([A, B, ab], new Set(["ab", "A"]))).toBeUndefined()
      expect(endpointLineOf([A, B, ab], new Set(["A"]))).toBeUndefined()
    })

    test("the to handle dropped on a box binds it there; on empty sheet it is a free point; the from handle likewise; Esc sends nothing", () => {
      const w = endsWorld(ab)
      const onC = drag(w, "to", [{ x: 210, y: 60 }, { x: 240, y: 220 }])
      expect(onC.up).toEqual({ kind: "patch", ops: [{ op: "set", id: "ab", fields: { to: "C" } }] })
      /* While it stands over C, C is the shape outlined. */
      expect(bindTargetOf(onC.held)).toBe("C")
      const onSheet = drag(w, "to", [{ x: 210, y: 60 }, { x: 330, y: 120 }])
      expect(onSheet.up).toEqual({ kind: "patch", ops: [{ op: "set", id: "ab", fields: { to: { x: 330, y: 120 } } }] })
      expect(bindTargetOf(onSheet.held)).toBeUndefined()
      const fromOnC = drag(w, "from", [{ x: 150, y: 90 }, { x: 230, y: 210 }])
      expect(fromOnC.up).toEqual({ kind: "patch", ops: [{ op: "set", id: "ab", fields: { from: "C" } }] })
      const fromOnSheet = drag(w, "from", [{ x: 60, y: 90 }, { x: 40, y: 150 }])
      expect(fromOnSheet.up).toEqual({ kind: "patch", ops: [{ op: "set", id: "ab", fields: { from: { x: 40, y: 150 } } }] })
      /* Esc mid-drag, over C with a bind standing: the pointer is still
         down, so the moves and the release that follow reach the pen with
         the cancelled gesture. They draw nothing, outline nothing and send
         nothing, though the same release without the Esc binds C. The key
         wiring itself (Escape in the canvas cancels the held gesture) is
         BoardCanvas.test.tsx's "Esc mid-drag drops the re-point". */
      const standing = drag(w, "to", [{ x: 210, y: 60 }, { x: 240, y: 220 }]).held
      expect(penUp("select", standing, w, { x: 245, y: 222 }, unminted)).toEqual({ kind: "patch", ops: [{ op: "set", id: "ab", fields: { to: "C" } }] })
      let afterEsc = penCancel(standing)
      for (const point of [{ x: 242, y: 221 }, { x: 245, y: 222 }]) {
        afterEsc = penMove(afterEsc, w, point)
        expect(bindTargetOf(afterEsc)).toBeUndefined()
        expect(previewOf(afterEsc, w)).toEqual([])
      }
      expect(penUp("select", afterEsc, w, { x: 245, y: 222 }, unminted)).toEqual({ kind: "none" })
    })

    test("mid-drag the arrow is drawn with its end where it would land: at the target, or at the pointer", () => {
      const w = endsWorld(ab)
      /* Between two shapes with no route of its own, the release hands it
         to the router (the daemon's law): it is drawn routed already. */
      expect(previewOf(drag(w, "to", [{ x: 240, y: 220 }]).held, w)).toEqual([{ ...ab, to: "C", route: "auto" }])
      expect(previewOf(drag(w, "to", [{ x: 330, y: 120 }]).held, w)).toEqual([{ ...ab, to: { x: 330, y: 120 } }])
      const line: BoardShape = { id: "ab", kind: "line", from: "A", to: "B" }
      const lw = endsWorld(line)
      expect(previewOf(drag(lw, "to", [{ x: 240, y: 220 }]).held, lw)).toEqual([{ ...line, to: "C" }])
    })

    test("the end holds until the pointer travels past the slop on screen: 3 px for a mouse, 10 for a finger or a pen, at any zoom", () => {
      /* Leftwards from B's left side, along the arrow's own line, is empty
         sheet: a detached end lands as a free point there. */
      const cases: { pointer: Pointer; still: number; moved: number }[] = [
        { pointer: "mouse", still: 2, moved: 4 },
        { pointer: "touch", still: 8, moved: 12 },
        { pointer: "pen", still: 8, moved: 12 },
      ]
      expect(END_SLOP_PX).toEqual({ mouse: 3, touch: 10, pen: 10 })
      for (const scale of [0.5, 1, 2]) {
        const w = endsWorld(ab, [], scale)
        for (const { pointer, still, moved } of cases) {
          const short = { x: 200 - screenToBoard(still, scale), y: 20 }
          const held = drag(w, "to", [short], pointer)
          expect(held.up).toEqual({ kind: "none" })
          expect(previewOf(held.held, w)).toEqual([ab])
          expect(bindTargetOf(held.held)).toBeUndefined()
          const far = { x: 200 - screenToBoard(moved, scale), y: 20 }
          const detached = drag(w, "to", [far], pointer)
          expect(detached.up).toEqual({ kind: "patch", ops: [{ op: "set", id: "ab", fields: { to: far } }] })
          /* Once let go, it stays let go: back within the slop, the end
             follows the pointer. */
          const back = drag(w, "to", [far, short], pointer)
          expect(back.up).toEqual({ kind: "patch", ops: [{ op: "set", id: "ab", fields: { to: short } }] })
        }
      }
    })

    test("a still press on an end handle only picks: nothing is sent", () => {
      const w = endsWorld(ab)
      expect(drag(w, "to", []).up).toEqual({ kind: "none" })
      /* Dropped back onto the shape it was bound to: nothing changed. */
      expect(drag(w, "to", [{ x: 240, y: 90 }, { x: 240, y: 20 }]).up).toEqual({ kind: "none" })
    })

    test("dropped on the shape its other end holds, it is refused: no outline there, and the arrow unchanged", () => {
      const w = endsWorld(ab)
      const onA = drag(w, "to", [{ x: 150, y: 80 }, { x: 50, y: 20 }])
      expect(bindTargetOf(onA.held)).toBeUndefined()
      expect(onA.up).toEqual({ kind: "none" })
      const fromOnB = drag(w, "from", [{ x: 150, y: 80 }, { x: 240, y: 20 }])
      expect(bindTargetOf(fromOnB.held)).toBeUndefined()
      expect(fromOnB.up).toEqual({ kind: "none" })
      expect(bindAt(w, { x: 50, y: 20 }, "ab", "A")).toEqual({ kind: "refused" })
    })

    test("while refused, the arrow is drawn as the release will leave it: unchanged, not ended at the pointer", () => {
      const bends = [{ x: 150, y: -40 }, { x: 180, y: -40 }]
      /* A free end sheds an auto route (routed again for where it goes);
         a hand route keeps its points; a plain arrow just moves its end. */
      const endpointPreview = (line: BoardShape, to: { x: number; y: number }): BoardShape => {
        if (line.kind === "arrow" && line.route === "auto") {
          const { points: _route, ...rest } = line
          return { ...rest, to }
        }
        return { ...line, to } as BoardShape
      }
      for (const line of [ab, { ...ab, points: bends, route: "auto" as const }, { ...ab, points: bends, route: "hand" as const }]) {
        const w = endsWorld(line)
        const onA = drag(w, "to", [{ x: 150, y: 80 }, { x: 50, y: 20 }])
        expect(previewOf(onA.held, w)).toEqual([line])
        expect(onA.up).toEqual({ kind: "none" })
        const fromOnB = drag(w, "from", [{ x: 150, y: 80 }, { x: 240, y: 20 }])
        expect(previewOf(fromOnB.held, w)).toEqual([line])
        expect(fromOnB.up).toEqual({ kind: "none" })
        /* Carried on past the refused shape, the end follows the pointer
           again, and the release lands where it is drawn. */
        const past = drag(w, "to", [{ x: 150, y: 80 }, { x: 50, y: 20 }, { x: 50, y: 120 }])
        expect(previewOf(past.held, w)).toEqual([endpointPreview(line, { x: 50, y: 120 })])
        expect(past.up).toEqual({ kind: "patch", ops: [{ op: "set", id: "ab", fields: { to: { x: 50, y: 120 } } }] })
      }
    })

    test("a hand route keeps its points and only the moved end changes; an auto route is drawn without its old route", () => {
      const bends = [{ x: 150, y: -40 }, { x: 180, y: -40 }]
      for (const hand of [{ ...ab, points: bends, route: "hand" as const }, { ...ab, points: bends }]) {
        const w = endsWorld(hand)
        const { held, up } = drag(w, "to", [{ x: 240, y: 220 }])
        expect(up).toEqual({ kind: "patch", ops: [{ op: "set", id: "ab", fields: { to: "C" } }] })
        expect(previewOf(held, w)).toEqual([{ ...hand, to: "C" }])
      }
      const auto = { ...ab, points: bends, route: "auto" as const }
      const w = endsWorld(auto)
      const { held, up } = drag(w, "to", [{ x: 240, y: 220 }])
      expect(up).toEqual({ kind: "patch", ops: [{ op: "set", id: "ab", fields: { to: "C" } }] })
      expect(previewOf(held, w)).toEqual([{ ...ab, route: "auto", to: "C" }])
    })

    test("a line re-points the same way, and never onto a line bound to it", () => {
      const line: BoardShape = { id: "ab", kind: "line", from: "A", to: "B" }
      /* "hang" is a line from the middle of ab down to C: binding ab's end
         to hang would make a loop, so hang is passed over. */
      const hang: BoardShape = { id: "hang", kind: "line", from: "ab", to: { x: 150, y: 300 } }
      const w: PenWorld = { ...endsWorld(line, [hang]), ends: (drawn) => (drawn.id === "hang" ? { from: { x: 150, y: 20 }, to: { x: 150, y: 300 } } : { from: { x: 100, y: 20 }, to: { x: 200, y: 20 } }) }
      expect(drag(w, "to", [{ x: 240, y: 220 }]).up).toEqual({ kind: "patch", ops: [{ op: "set", id: "ab", fields: { to: "C" } }] })
      const overHang = drag(w, "to", [{ x: 180, y: 150 }, { x: 150, y: 150 }])
      expect(bindTargetOf(overHang.held)).toBeUndefined()
      expect(overHang.up).toEqual({ kind: "patch", ops: [{ op: "set", id: "ab", fields: { to: { x: 150, y: 150 } } }] })
    })

    test("while a new arrow is drawn, the shape under its end is the one outlined — never the shape it starts from", () => {
      const w = endsWorld(ab)
      let held = penDown("arrow", w, { at: { x: 240, y: 220 }, shift: false })
      held = penMove(held, w, { x: 250, y: 230 })
      expect(bindTargetOf(held)).toBeUndefined()
      held = penMove(held, w, { x: 50, y: 20 })
      expect(bindTargetOf(held)).toBe("A")
      held = penMove(held, w, { x: 150, y: 120 })
      expect(bindTargetOf(held)).toBeUndefined()
      expect(penUp("arrow", penMove(held, w, { x: 50, y: 20 }), w, { x: 50, y: 20 }, id)).toEqual({
        kind: "patch",
        ops: [{ op: "add", shape: { id: "s-new001", kind: "arrow", from: "C", to: "A" } }],
        select: ["s-new001"],
      })
    })
  })
})
