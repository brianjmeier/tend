import { expect, test } from "bun:test"
import type { BoardReadBoard } from "../../../tend/src/handle"
import { boardArrowRoute, boardDrawingBounds } from "../../../boards/src/board-fit"
import { mermaidFlowchart } from "./mermaid-flowchart"
import { placeBeside, relativePlacement } from "./relative-placement"

const board = (): BoardReadBoard => ({ revision: 7, shapes: [
  { id: "plan", kind: "rect", x: 100, y: 50, w: 200, h: 100, text: "Plan" },
  { id: "note", kind: "text", x: -100, y: 0, text: "Keep me" },
] })

test("places implementation below the plan and verification to its right without changing the board", () => {
  const source = board()
  const before = structuredClone(source)
  expect(relativePlacement(source, { anchor: "plan", relation: "below", gap: 30,
    alignment: "center", size: { w: 120, h: 80 } })).toEqual({
    x: 140, y: 180, w: 120, h: 80, basedOnRevision: 7,
  })
  expect(relativePlacement(source, { anchor: "plan", relation: "rightOf", gap: 40,
    alignment: "end", size: { w: 120, h: 60 } })).toEqual({
    x: 340, y: 90, w: 120, h: 60, basedOnRevision: 7,
  })
  expect(source).toEqual(before)
})

test("the answer spreads into an add shape as the docs show: geometry and the revision, nothing else", () => {
  const { basedOnRevision, ...geometry } = relativePlacement(board(), { anchor: "plan", relation: "below", gap: 30,
    alignment: "center", size: { w: 120, h: 80 } })
  expect(basedOnRevision).toBe(7)
  expect(Object.keys(geometry).sort()).toEqual(["h", "w", "x", "y"])
  /* The side it landed on is placeBeside's to say, beside the same geometry. */
  expect(placeBeside(board(), { anchor: "plan", relation: "below", gap: 30, alignment: "center", size: { w: 120, h: 80 } }))
    .toEqual({ ...geometry, side: "below", basedOnRevision })
})

test("aligns each side using the supplied current geometry", () => {
  const source = board()
  if (!("shapes" in source)) throw new Error("full board required")
  source.shapes[0] = { id: "plan", kind: "diamond", x: -20, y: -30, w: 60, h: 40 }
  for (const [alignment, x, y] of [["start", -20, -30], ["center", 0, -20], ["end", 20, -10]] as const) {
    expect(relativePlacement(source, { anchor: "plan", relation: "below", gap: 0,
      alignment, size: { w: 20, h: 20 } }).x).toBe(x)
    expect(relativePlacement(source, { anchor: "plan", relation: "rightOf", gap: 0,
      alignment, size: { w: 20, h: 20 } }).y).toBe(y)
  }
})

test("a Mermaid diagram anchors like a box: its own bounds, each side and alignment (BD-53)", () => {
  const source = board()
  if (!("shapes" in source)) throw new Error("full board required")
  source.shapes[0] = { id: "plan", kind: "mermaid", x: 100, y: 50, w: 200, h: 100, source: "pie\n" }
  expect(placeBeside(source, { anchor: "plan", relation: "below", gap: 30, alignment: "center", size: { w: 120, h: 80 } }))
    .toEqual({ x: 140, y: 180, w: 120, h: 80, side: "below", basedOnRevision: 7 })
  expect(relativePlacement(source, { anchor: "plan", relation: "rightOf", gap: 40, alignment: "end", size: { w: 120, h: 60 } }))
    .toEqual({ x: 340, y: 90, w: 120, h: 60, basedOnRevision: 7 })
})

test("refuses unavailable, ambiguous or non-box anchors before producing geometry", () => {
  const input = { anchor: "missing", relation: "below", gap: 10, alignment: "start", size: { w: 10, h: 10 } } as const
  expect(() => relativePlacement(board(), input)).toThrow("anchor")
  expect(() => relativePlacement(board(), { ...input, anchor: "note" })).toThrow("rect, ellipse or diamond")
  expect(() => relativePlacement({ revision: 7, unchanged: true }, input)).toThrow("full board")
  const source = board()
  if (!("shapes" in source)) throw new Error("full board required")
  source.shapes.push({ ...source.shapes[0]! })
  expect(() => relativePlacement(source, { ...input, anchor: "plan" })).toThrow("anchor")
})

test("refuses invalid spacing, bounds, revisions and overflowing coordinates without mutation", () => {
  const source = board()
  const before = structuredClone(source)
  const input = { anchor: "plan", relation: "below", gap: 10, alignment: "start", size: { w: 10, h: 10 } } as const
  for (const gap of [-1, NaN, Infinity]) expect(() => relativePlacement(source, { ...input, gap })).toThrow()
  expect(() => relativePlacement(source, { ...input, size: { w: 0, h: 10 } })).toThrow()
  expect(() => relativePlacement({ ...source, revision: -1 }, input)).toThrow("revision")
  expect(source).toEqual(before)
  const huge: BoardReadBoard = { revision: 1, shapes: [{ id: "plan", kind: "ellipse", x: 0, y: 1e308, w: 10, h: 1e308 }] }
  expect(() => relativePlacement(huge, input)).toThrow("finite")
})

/* ————— BD-31: beside avoids every shape on the board, ink included ————— */

type FullBoard = Extract<BoardReadBoard, { shapes: unknown }>
type Shape = FullBoard["shapes"][number]
const destination = { session: "agent", board: "b" } as const

/** The audit's fixture 11: the user's box, ellipse, the arrow between them
 *  and a freehand zig-zag just right of the box. */
const sketch = (): FullBoard => ({ revision: 3, shapes: [
  { id: "u1", kind: "rect", x: 0, y: 0, w: 180, h: 70, text: "my idea" },
  { id: "u2", kind: "ellipse", x: 0, y: 160, w: 180, h: 70, text: "ship friday" },
  { id: "ua", kind: "arrow", from: "u1", to: "u2" },
  { id: "scribble", kind: "path", points: [{ x: 210, y: 60 }, { x: 230, y: 40 }, { x: 260, y: 80 }, { x: 290, y: 30 }, { x: 320, y: 70 }] },
] })

/** `boardFlowchart` with an anchor, as `board-actions.ts` resolves it: lay
 *  the diagram out alone to learn its extent, place that, then insert. */
const flowBeside = (board: FullBoard, source: string, namespace: string, anchor: string, relation: "below" | "rightOf") => {
  const measured = mermaidFlowchart(source, { destination, board: { revision: board.revision, shapes: [] }, namespace, origin: { x: 0, y: 0 } }).extent
  const placed = placeBeside(board, { anchor, relation, gap: 60, alignment: "start", size: { w: measured.w, h: measured.h } })
  const plan = mermaidFlowchart(source, { destination, board, namespace, origin: { x: placed.x - measured.x, y: placed.y - measured.y } })
  const shapes = [...board.shapes, ...plan.patch.ops.flatMap(op => op.op === "add" ? [op.shape] : [])]
  return { plan, placed, board: { revision: board.revision + 1, shapes } }
}

const overlaps = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

/** Every existing shape's bounds, arrows by their painted route. */
const footprints = (board: FullBoard) => board.shapes.map(shape => ({
  id: shape.id,
  bounds: boardDrawingBounds(shape.kind === "arrow" || shape.kind === "line" ? board.shapes : [shape])!,
})).map(entry => {
  if (!["arrow", "line"].includes(board.shapes.find(shape => shape.id === entry.id)!.kind)) return entry
  const byId = new Map(board.shapes.map(shape => [shape.id, shape]))
  const route = boardArrowRoute(byId.get(entry.id) as Extract<Shape, { kind: "arrow" | "line" }>, byId)!
  const xs = route.map(point => point.x), ys = route.map(point => point.y)
  return { id: entry.id, bounds: { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) } }
})

test("fixture 11: a diagram placed right of the user's box clears the scribble, and the next one below clears both", () => {
  const start = sketch()
  const risk = flowBeside(start, `flowchart LR
  i[idea] --> r{risky?}
  r -->|no| s[ship friday]
  r -->|yes| f[flag it]
  f --> s`, "risk", "u1", "rightOf")
  for (const { id, bounds } of footprints(start)) expect({ id, overlaps: overlaps(risk.plan.extent, bounds) }).toEqual({ id, overlaps: false })
  /* It stays right of the box and top-aligned with it, as asked, past the
     zig-zag's right end (320, and half its stroke) by the gap, on a whole
     unit. Sliding down past the zig-zag's foot is as near, but would sit
     level with the ellipse instead and read as beside that. */
  expect(risk.placed).toMatchObject({ side: "rightOf", x: Math.ceil(320 + 0.625 + 60), y: 0 })
  const ink = boardDrawingBounds([start.shapes[3]!])!
  expect(risk.plan.extent.x).toBeGreaterThanOrEqual(ink.x + ink.w + 60)
  const who = flowBeside(risk.board, `flowchart TD
  q{who reviews?} -->|agent| a[critic worker]
  q -->|human| h[Brian]`, "who", "u2", "below")
  for (const { id, bounds } of footprints(risk.board)) expect({ id, overlaps: overlaps(who.plan.extent, bounds) }).toEqual({ id, overlaps: false })
  /* Straight below the ellipse, exactly the gap asked for. */
  expect(who.placed).toMatchObject({ side: "below", x: 0, y: 160 + 70 + 60 })
})

test("free text and file cards are in the way like boxes are, and the answer is the same every time", () => {
  const board: FullBoard = { revision: 4, shapes: [
    { id: "plan", kind: "rect", x: 100, y: 50, w: 200, h: 100, text: "Plan" },
    { id: "note", kind: "text", x: 320, y: 100, text: "a note the user wrote" },
    { id: "card", kind: "file", x: 100, y: 170, w: 260, h: 64, source: { machine: "m", root: "r", path: "src/a.ts" } },
  ] }
  const before = structuredClone(board)
  const right = placeBeside(board, { anchor: "plan", relation: "rightOf", gap: 20, alignment: "start", size: { w: 120, h: 80 } })
  /* The note sits right of the plan: the box moves up past it, the nearest clear place. */
  const note = boardDrawingBounds([board.shapes[1]!])!
  expect(right).toMatchObject({ side: "rightOf", x: 300 + 20, y: note.y - 20 - 80 })
  const below = placeBeside(board, { anchor: "plan", relation: "below", gap: 20, alignment: "start", size: { w: 120, h: 80 } })
  expect(below).toMatchObject({ side: "below", x: 100, y: 170 + 64 + 20 })
  expect(placeBeside(board, { anchor: "plan", relation: "rightOf", gap: 20, alignment: "start", size: { w: 120, h: 80 } })).toEqual(right)
  expect(board).toEqual(before)
})

test("an arrow's painted route is in the way like a shape is", () => {
  const board: FullBoard = { revision: 1, shapes: [
    { id: "plan", kind: "rect", x: 0, y: 0, w: 100, h: 100 },
    { id: "far", kind: "rect", x: 600, y: 0, w: 100, h: 100 },
    { id: "wire", kind: "arrow", from: "plan", to: "far" },
  ] }
  /* The arrow runs along y = 50 right of the plan: a box beside it would sit on it. */
  const right = placeBeside(board, { anchor: "plan", relation: "rightOf", gap: 20, alignment: "start", size: { w: 80, h: 60 } })
  expect(right).toMatchObject({ side: "rightOf", x: 120, y: 50 - 20 - 60 })
  expect(overlaps(right, { x: 100, y: 49, w: 500, h: 2 })).toBe(false)
  /* Below the plan the arrow is nowhere near. */
  expect(placeBeside(board, { anchor: "plan", relation: "below", gap: 20, alignment: "start", size: { w: 80, h: 60 } }))
    .toMatchObject({ side: "below", x: 0, y: 120 })
})

test("with the side asked for walled off, the nearest clear side wins, and says which it is", () => {
  const board: FullBoard = { revision: 1, shapes: [
    { id: "plan", kind: "rect", x: 0, y: 0, w: 100, h: 100 },
    { id: "wall", kind: "rect", x: 110, y: -1000, w: 2000, h: 2000 },
  ] }
  /* Past the wall is 2,120 px from where it was asked for; above the plan is
     144, below it 170 and left of it 220. */
  const placed = placeBeside(board, { anchor: "plan", relation: "rightOf", gap: 20, alignment: "start", size: { w: 80, h: 60 } })
  expect(placed).toEqual({ x: 0, y: -80, w: 80, h: 60, side: "above", basedOnRevision: 1 })
  /* With the top taken too, the next nearest is below. */
  const roofed: FullBoard = { ...board, shapes: [...board.shapes, { id: "roof", kind: "rect", x: -1000, y: -500, w: 1110, h: 480 }] }
  expect(placeBeside(roofed, { anchor: "plan", relation: "rightOf", gap: 20, alignment: "start", size: { w: 80, h: 60 } }))
    .toEqual({ x: 0, y: 120, w: 80, h: 60, side: "below", basedOnRevision: 1 })
})

test("sliding along the anchor's side stops while it still shares the anchor's span", () => {
  const board: FullBoard = { revision: 1, shapes: [
    { id: "plan", kind: "rect", x: 0, y: 0, w: 100, h: 60 },
    /* A long shelf right of the plan, ending just below its foot. Sliding
       down past it is only 90 px, but the box would then sit wholly below
       the plan's height and read as beside nothing; past its right end is
       300 px. Straight below the plan, 144 px away, is nearer than that. */
    { id: "shelf", kind: "rect", x: 130, y: -200, w: 270, h: 270 },
  ] }
  const placed = placeBeside(board, { anchor: "plan", relation: "rightOf", gap: 20, alignment: "start", size: { w: 80, h: 60 } })
  expect(placed).toEqual({ x: 0, y: 80, w: 80, h: 60, side: "below", basedOnRevision: 1 })
  /* With a shorter shelf, sliding down 50 px still shares the plan's height. */
  const shorter: FullBoard = { ...board, shapes: [board.shapes[0]!, { id: "shelf", kind: "rect", x: 130, y: -200, w: 270, h: 230 }] }
  expect(placeBeside(shorter, { anchor: "plan", relation: "rightOf", gap: 20, alignment: "start", size: { w: 80, h: 60 } }))
    .toEqual({ x: 120, y: 50, w: 80, h: 60, side: "rightOf", basedOnRevision: 1 })
})

test("the nearest clear place may require moving both out and along the anchor", () => {
  const source: FullBoard = { revision: 1, shapes: [
    { id: "plan", kind: "rect", x: 0, y: 0, w: 100, h: 100 },
    { id: "shelf", kind: "rect", x: 110, y: 0, w: 100, h: 20 },
    { id: "column", kind: "rect", x: 110, y: 0, w: 20, h: 200 },
  ] }
  /* Walking only right jumps past the shelf to x=220. Moving right and
     down together clears both obstacles while still facing the plan. */
  expect(placeBeside(source, { anchor: "plan", relation: "rightOf", gap: 10, alignment: "start", size: { w: 80, h: 80 } }))
    .toEqual({ x: 140, y: 30, w: 80, h: 80, side: "rightOf", basedOnRevision: 1 })
})

test("a walk past ink lands on whole units, so the half-stroke does not carry into the next placement", () => {
  const board: FullBoard = { revision: 1, shapes: [
    { id: "plan", kind: "rect", x: 0, y: 0, w: 100, h: 100 },
    { id: "ink", kind: "path", points: [{ x: 110, y: 10 }, { x: 130, y: 90 }] },
  ] }
  const placed = placeBeside(board, { anchor: "plan", relation: "rightOf", gap: 20, alignment: "start", size: { w: 80, h: 60 } })
  expect(placed.side).toBe("rightOf")
  for (const value of [placed.x, placed.y]) expect(Number.isInteger(value)).toBe(true)
  const next = placeBeside({ revision: 2, shapes: [...board.shapes, { id: "a", kind: "rect", ...placed }] },
    { anchor: "a", relation: "below", gap: 20, alignment: "start", size: { w: 80, h: 60 } })
  expect(next).toMatchObject({ x: placed.x, y: placed.y + 60 + 20, side: "below" })
})
