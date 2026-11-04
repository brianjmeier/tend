
import { describe, expect, test } from "bun:test"

import type { BoardPoint, BoardRecord, BoardShape } from "../../../boards/src/board-geometry"
import { BOARD_ROUTE_MARGIN_PX } from "../../../boards/src/board-route"
import { applyOpsLocally, boardPainter, type PendingPatch } from "./apply-ops"
import { penDown, penMove, penUp, type PenWorld } from "./pen"
import { duplicateOps } from "./pen"

const unminted = (): string => {
  throw new Error("This gesture mints no id.")
}

const box = (id: string, x: number, y: number, text?: string): BoardShape => ({
  id,
  kind: "rect",
  x,
  y,
  w: 100,
  h: 60,
  ...(text === undefined ? {} : { text }),
})

const shapeOf = (board: BoardRecord | undefined, id: string): BoardShape => {
  const shape = board?.shapes.find((candidate) => candidate.id === id)
  if (shape === undefined) throw new Error(`the board holds no shape "${id}"`)
  return shape
}

const arrowOf = (board: BoardRecord | undefined, id: string): Extract<BoardShape, { kind: "arrow" }> => {
  const shape = shapeOf(board, id)
  if (shape.kind !== "arrow") throw new Error(`"${id}" is a ${shape.kind}, not an arrow`)
  return shape
}

const insideMargin = (shape: BoardShape, point: BoardPoint): boolean => {
  if (shape.kind !== "rect" && shape.kind !== "ellipse" && shape.kind !== "diamond") return false
  const margin = BOARD_ROUTE_MARGIN_PX
  return (
    point.x > shape.x - margin &&
    point.x < shape.x + shape.w + margin &&
    point.y > shape.y - margin &&
    point.y < shape.y + shape.h + margin
  )
}

describe("the board's ops, applied locally", () => {
  test("a box the patch added grows to fit its prose", () => {
    const prose = "why this changed and what happens next, at length"
    const next = applyOpsLocally({ revision: 1, shapes: [] }, [
      { op: "add", shape: box("why", 0, 0, prose) },
    ])

    const grown = shapeOf(next, "why")
    if (grown.kind !== "rect") throw new Error("the box came back a different kind")
    expect(grown.h).toBeGreaterThan(60)
    expect(grown.w).toBeGreaterThanOrEqual(100)
    expect(next?.revision).toBe(2)
  })

  test("a box without text, and one the patch never touched, are left exactly as they are", () => {
    const tall = { ...box("kept", 0, 0, "hi"), h: 400 }
    const standing: BoardRecord = { revision: 1, shapes: [tall, box("bare", 300, 0)] }
    const next = applyOpsLocally(standing, [{ op: "select", ids: ["bare"] }])

    expect(shapeOf(next, "kept")).toEqual(tall)
    expect(shapeOf(next, "bare")).toEqual(box("bare", 300, 0))
  })

  test("an arrow between two shapes is stamped auto and routed around what stands between them", () => {
    const between = box("between", 200, 0)
    const standing: BoardRecord = { revision: 1, shapes: [box("a", 0, 0), between, box("b", 400, 0)] }
    const next = applyOpsLocally(standing, [
      { op: "add", shape: { id: "a1", kind: "arrow", from: "a", to: "b" } },
    ])

    const arrow = arrowOf(next, "a1")
    expect(arrow.route).toBe("auto")
    expect(arrow.points?.length ?? 0).toBeGreaterThan(0)
    for (const point of arrow.points ?? []) expect(insideMargin(between, point)).toBe(false)
  })

  test("the box in the way moved re-routes the auto arrow in the same patch", () => {
    const standing: BoardRecord = { revision: 1, shapes: [box("a", 0, 0), box("between", 200, 0), box("b", 400, 0)] }
    const routed = applyOpsLocally(standing, [{ op: "add", shape: { id: "a1", kind: "arrow", from: "a", to: "b" } }])
    const before = arrowOf(routed, "a1").points ?? []

    const moved = applyOpsLocally(routed, [{ op: "set", id: "between", fields: { y: 600 } }])
    const after = arrowOf(moved, "a1")

    expect(after.route).toBe("auto")
    expect(after.points ?? []).not.toEqual(before)
    for (const point of after.points ?? []) expect(insideMargin(shapeOf(moved, "between"), point)).toBe(false)
  })

  test("the ends ride a set and a replace, and a set back to the default removes the field, as the daemon does (BD-58)", () => {
    const held: BoardRecord = {
      revision: 1,
      shapes: [{ id: "l", kind: "line", from: { x: 0, y: 0 }, to: { x: 100, y: 0 } }, { id: "a", kind: "arrow", from: { x: 0, y: 50 }, to: { x: 100, y: 50 } }],
    }
    const dressed = applyOpsLocally(held, [
      { op: "set", id: "l", fields: { fromHead: "diamond", toHead: "triangle", dash: true } },
      { op: "set", id: "a", fields: { toHead: "filled-diamond" } },
    ])
    expect(shapeOf(dressed, "l")).toEqual({ id: "l", kind: "line", from: { x: 0, y: 0 }, to: { x: 100, y: 0 }, fromHead: "diamond", toHead: "triangle", dash: true })
    expect(shapeOf(dressed, "a")).toEqual({ id: "a", kind: "arrow", from: { x: 0, y: 50 }, to: { x: 100, y: 50 }, toHead: "filled-diamond" })
    const plain = applyOpsLocally(dressed, [
      { op: "set", id: "l", fields: { fromHead: "none", toHead: "none", dash: false } },
      { op: "set", id: "a", fields: { toHead: "arrow" } },
    ])
    expect(plain?.shapes).toEqual(held.shapes)
    const copies = duplicateOps(dressed!.shapes, new Set(["l"]), () => "l2").ops
    expect(copies).toHaveLength(1)
    expect(copies[0]).toMatchObject({ op: "add", shape: { id: "l2", kind: "line", fromHead: "diamond", toHead: "triangle", dash: true } })
  })

  test("an arrow the author gave points, or handed back to itself, is the author's own", () => {
    const mine: BoardPoint[] = [{ x: 200, y: 200 }]
    const standing: BoardRecord = { revision: 1, shapes: [box("a", 0, 0), box("between", 200, 0), box("b", 400, 0)] }
    const next = applyOpsLocally(standing, [
      { op: "add", shape: { id: "own", kind: "arrow", from: "a", to: "b", points: mine } },
      { op: "add", shape: { id: "held", kind: "arrow", from: "a", to: "b", route: "hand" } },
      { op: "add", shape: { id: "loose", kind: "arrow", from: "a", to: { x: 400, y: 400 } } },
    ])

    expect(arrowOf(next, "own").points).toEqual(mine)
    expect(arrowOf(next, "own").route).toBeUndefined()
    expect(arrowOf(next, "held").route).toBe("hand")
    expect(arrowOf(next, "held").points).toBeUndefined()
    expect(arrowOf(next, "loose").route).toBeUndefined()
  })
})

describe("a re-pointed arrow end", () => {
  const centre = (board: BoardRecord, anchor: string | BoardPoint): BoardPoint => {
    if (typeof anchor !== "string") return anchor
    const shape = shapeOf(board, anchor)
    return shape.kind === "rect" ? { x: shape.x + shape.w / 2, y: shape.y + shape.h / 2 } : { x: 0, y: 0 }
  }
  const repoint = (board: BoardRecord, id: string, at: BoardPoint) => {
    const w: PenWorld = {
      shapes: board.shapes,
      selection: new Set([id]),
      ends: (line) => ({ from: centre(board, line.from), to: centre(board, line.to) }),
    }
    const line = arrowOf(board, id)
    const held = penMove(penDown("select", w, { at: centre(board, line.to), shift: false, endpoint: { id, end: "to" } }), w, at)
    const effect = penUp("select", held, w, at, unminted)
    return effect.kind === "patch" ? effect.ops : []
  }

  test("an auto-routed arrow re-routes after a re-point, around what stands between it and its new end", () => {
    const standing: BoardRecord = {
      revision: 1,
      shapes: [box("a", 0, 0), box("between", 200, 0), box("b", 400, 0), box("wall", 200, 200), box("c", 400, 200)],
    }
    const routed = applyOpsLocally(standing, [{ op: "add", shape: { id: "a1", kind: "arrow", from: "a", to: "b" } }])!
    const before = arrowOf(routed, "a1").points ?? []
    const ops = repoint(routed, "a1", { x: 450, y: 230 })
    expect(ops).toEqual([{ op: "set", id: "a1", fields: { to: "c" } }])
    const after = arrowOf(applyOpsLocally(routed, ops), "a1")
    expect(after.to).toBe("c")
    expect(after.route).toBe("auto")
    expect(after.points ?? []).not.toEqual(before)
    const moved = applyOpsLocally(routed, ops)!
    for (const point of after.points ?? []) {
      expect(insideMargin(shapeOf(moved, "wall"), point)).toBe(false)
      expect(insideMargin(shapeOf(moved, "between"), point)).toBe(false)
    }
  })

  test("a hand-routed arrow keeps its points after a re-point", () => {
    const mine: BoardPoint[] = [{ x: 250, y: -80 }]
    const standing: BoardRecord = {
      revision: 1,
      shapes: [box("a", 0, 0), box("b", 400, 0), box("c", 400, 200), { id: "a1", kind: "arrow", from: "a", to: "b", points: mine, route: "hand" }],
    }
    const ops = repoint(standing, "a1", { x: 450, y: 230 })
    const after = arrowOf(applyOpsLocally(standing, ops), "a1")
    expect(after).toEqual({ id: "a1", kind: "arrow", from: "a", to: "c", points: mine, route: "hand" })
  })
})

describe("the painted board", () => {
  const stored: BoardRecord = { revision: 1, shapes: [box("a", 0, 0), box("between", 200, 0), box("b", 400, 0)] }
  const moved: PendingPatch = { board: "plan", revision: 2, ops: [{ op: "set", id: "between", fields: { y: 600 } }] }

  test("asked again with the same stored board and pending patches, it is the identical object and nothing is applied", () => {
    let applied = 0
    const paint = boardPainter((board, ops) => {
      applied += 1
      return applyOpsLocally(board, ops)
    })
    const first = paint(stored, [moved], "plan")
    expect(shapeOf(first, "between")).toMatchObject({ y: 600 })
    expect(applied).toBe(1)
    const pending = [moved]
    const again = paint(stored, pending, "plan")
    for (let render = 0; render < 50; render += 1) expect(paint(stored, pending, "plan")).toBe(again)
    expect(applied).toBe(2)
  })

  test("a patch the snapshot answered falls away: the stored board is painted as it is", () => {
    let applied = 0
    const paint = boardPainter((board, ops) => {
      applied += 1
      return applyOpsLocally(board, ops)
    })
    const pending = [moved]
    const answered = { ...paint(stored, pending, "plan")!, revision: 2 }
    expect(paint(answered, pending, "plan")).toBe(answered)
    expect(applied).toBe(1)
  })

  test("another board's patches, and a board that is not there, paint nothing of this one", () => {
    const paint = boardPainter()
    expect(paint(stored, [{ ...moved, board: "scratch" }], "plan")).toBe(stored)
    expect(paint(undefined, [moved], "plan")).toBeUndefined()
  })
})

describe("shapes placed beside another", () => {
  const placed = (): BoardRecord => ({ revision: 4, shapes: [
    { id: "decide", kind: "html", x: 0, y: 0, w: 600, h: 386, html: "<p>decide</p>" },
    { id: "legend", kind: "rect", x: 20, y: 426, w: 120, h: 60, place: { below: "decide", gap: 40 } },
    { id: "key", kind: "rect", x: 150, y: 0, w: 120, h: 60, place: { right: "legend", gap: 10 } },
  ] })
  const at = (board: BoardRecord | undefined, id: string) => board?.shapes.find(shape => shape.id === id)

  test("a measured height moves them where the daemon stores them", () => {
    const grown = applyOpsLocally(placed(), [{ op: "measure", id: "decide", part: "height", h: 701 }])
    expect(at(grown, "legend")).toMatchObject({ x: 20, y: 741 })
    expect(at(grown, "key")).toMatchObject({ x: 150, y: 0 })
  })

  test("the person's drag of the reference moves them, and their drag of a placed shape drops its place", () => {
    const moved = applyOpsLocally(placed(), [{ op: "set", id: "decide", fields: { y: 100 } }])
    expect(at(moved, "legend")).toMatchObject({ y: 526 })
    const dragged = applyOpsLocally(placed(), [{ op: "set", id: "legend", fields: { x: 700, y: 700 } }])
    expect(at(dragged, "legend")).toMatchObject({ x: 700, y: 700 })
    expect(at(dragged, "legend")).not.toHaveProperty("place")
    expect(at(dragged, "key")).toMatchObject({ x: 830 })
  })
})
