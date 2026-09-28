import { expect, test } from "bun:test"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { boardArrowRoute, routeMidpoint, type BoardPoint, type BoardRecord, type BoardShape } from "./board-geometry"
import { BOARD_TEXT_GAP, boardArrowLabel, boardShapeBounds, createBoundsIndex, layoutBoardText, type BoardBounds } from "./board-layout"
import { boardLineDrawing } from "./board-line-ends"
import { textShapeLines } from "./board-text"

const note: BoardShape = { id: "selfreview", kind: "text", x: 40, y: 560, text: "Orchestrator self-review (Fable died on LiteLLM 24h budget): 4 findings FIXED in 3f6bc15 — prompt↔parser blocker, marker spoof/overwrite, --no-index escape; review posted on PR #3407", size: "s" }

test("the self-review paragraph fits the gap without rewriting words or moving its anchor", () => {
  const board: BoardRecord = { revision: 1, shapes: [
    { id: "worker", kind: "rect", x: 40, y: 435, w: 965, h: 105 },
    { id: "contract", kind: "rect", x: 230, y: 590, w: 540, h: 95 }, note,
  ] }
  expect(boardShapeBounds(note)!.y0).toBeLessThan(540)
  const fitted = layoutBoardText(board).shapes.at(-1)!
  expect(fitted).toMatchObject({ text: note.text, x: 40, y: 560 })
  expect(boardShapeBounds(fitted)!.y0).toBeGreaterThanOrEqual(546)
  expect(boardShapeBounds(fitted)!.y1).toBeLessThanOrEqual(584)
  expect(fitted.kind === "text" && textShapeLines(fitted).length).toBe(2)
  const result = layoutBoardText(board)
  expect(layoutBoardText(result)).toBe(result)
})

test("a wrapped title and subtitle leave room for each other", () => {
  const board: BoardRecord = { revision: 1, shapes: [
    { id: "title", kind: "text", x: 40, y: 30, text: "Review bot box runtime (THE-4943)", size: "l" },
    { id: "subtitle", kind: "text", x: 40, y: 64, text: "Pi headless reviewer on shared-minions — what the box runs per message" },
  ] }
  const next = layoutBoardText(board)
  const [title, subtitle] = next.shapes.map((shape) => boardShapeBounds(shape)!)
  expect(subtitle!.y0).toBeGreaterThanOrEqual(title!.y1 + 6)
})

test("an explicit wrap width is respected and the text moves into clear space", () => {
  const board: BoardRecord = { revision: 1, shapes: [
    { id: "box", kind: "rect", x: 0, y: 0, w: 200, h: 100 },
    { id: "label", kind: "text", x: 20, y: 50, wrapWidth: 80, text: "some words in a tight column" },
  ] }
  const next = layoutBoardText(board)
  expect(next.shapes[0]).toBe(board.shapes[0]!)
  expect(next.shapes[1]).toMatchObject({ wrapWidth: 80, text: "some words in a tight column" })
  const bounds = boardShapeBounds(next.shapes[1]!)!
  expect(bounds.x1 <= -6 || bounds.x0 >= 206 || bounds.y1 <= -6 || bounds.y0 >= 106).toBe(true)
})

test("a long arrow label clears the boxes at both ends of a narrow gap", () => {
  const shapes: BoardShape[] = [
    { id: "supervisor", kind: "rect", x: 690, y: 745, w: 165, h: 80 },
    { id: "runner", kind: "rect", x: 900, y: 745, w: 180, h: 86 },
  ]
  const label = boardArrowLabel({ id: "arrow", kind: "arrow", from: "supervisor", to: "runner", text: "spawns per message" }, { x: 877.5, y: 785 }, shapes)
  expect(label.y + label.height / 2).toBeLessThanOrEqual(739)
  /* It steps square off its shaft, through the gap, on a leader. */
  expect(Math.abs(label.x - 877.5)).toBeLessThan(1)
  expect(label.leader).toBeDefined()
})

test("a line may opt to keep its text beside the stroke while ordinary labels keep their placement", () => {
  const ordinary: BoardShape = { id: "ordinary", kind: "line", from: { x: 0, y: 100 }, to: { x: 200, y: 100 }, text: "belongs to" }
  const beside: BoardShape = { ...ordinary, id: "beside", labelBeside: true }
  if (ordinary.kind !== "line" || beside.kind !== "line") throw new Error("expected lines")
  const usual = boardArrowLabel(ordinary, { x: 100, y: 100 }, [ordinary])
  const placed = boardArrowLabel(beside, { x: 100, y: 100 }, [beside])
  expect(usual.y).toBe(100)
  expect(Math.abs(placed.y - 100)).toBeGreaterThan(placed.height / 2)
  expect(placed.leader).toBeUndefined()
})

test("a crowded hand-routed self-loop keeps its opt-in label off painted and raw legs", () => {
  const box: BoardShape = { id: "entity", kind: "rect", x: 0, y: 0, w: 100, h: 70, text: "ENTITY" }
  const loop: BoardShape = {
    id: "loop", kind: "arrow", from: "entity", to: "entity", route: "hand",
    points: [{ x: 150, y: -100 }, { x: 210, y: -100 }, { x: 210, y: 110 }],
    text: "1 refers 1", labelBeside: true,
  }
  if (loop.kind !== "arrow") throw new Error("expected arrow")
  const crowd: BoardShape = { id: "crowd", kind: "rect", x: -300, y: -300, w: 700, h: 700 }
  const shapes = [box, loop, crowd]
  const byId = new Map(shapes.map(shape => [shape.id, shape]))
  const route = boardArrowRoute(loop, byId)!
  const label = boardArrowLabel(loop, routeMidpoint(route), shapes)
  const bounds = { x0: label.x - label.width / 2, x1: label.x + label.width / 2, y0: label.y - label.height / 2, y1: label.y + label.height / 2 }
  expect(bounds.x0).toBeGreaterThanOrEqual(400)
  expect(bounds.y0).toBeGreaterThanOrEqual(400)
  expect(label.leader).toBeDefined()
  for (const path of [route, [route[0]!, ...loop.points!, route.at(-1)!]]) {
    for (let index = 1; index < path.length; index++) {
      const a = path[index - 1]!, b = path[index]!
      for (let step = 0; step <= 100; step++) {
        const x = a.x + (b.x - a.x) * step / 100, y = a.y + (b.y - a.y) * step / 100
        expect(x > bounds.x0 && x < bounds.x1 && y > bounds.y0 && y < bounds.y1).toBe(false)
      }
    }
  }
})

/* ————— BD-27: edge labels stay on their arrow and clear of each other ————— */

type Line = Extract<BoardShape, { kind: "arrow" | "line" }>
const HERE = import.meta.dir
const load = (path: string): BoardRecord => JSON.parse(readFileSync(join(HERE, path), "utf8")) as BoardRecord
/** The fixtures the audit drew (frozen at BD-23), and the corpus as it is drawn today. */
const AUDIT = Object.fromEntries(readdirSync(join(HERE, "board-layout-fixtures")).map((file) => [file.slice("audit-".length, -".json".length), load(`board-layout-fixtures/${file}`)]))
const CORPUS = Object.fromEntries(readdirSync(join(HERE, "drawing-scorecard-fixtures")).filter((file) => file.endsWith(".json"))
  .map((file) => [file.slice(0, -".json".length), load(`drawing-scorecard-fixtures/${file}`)]))

const toSegment = (p: BoardPoint, a: BoardPoint, b: BoardPoint) => {
  const dx = b.x - a.x, dy = b.y - a.y
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)))
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
}
const toRoute = (p: BoardPoint, route: readonly BoardPoint[]) =>
  Math.min(...route.slice(1).map((b, index) => toSegment(p, route[index]!, b)))

/** Every labelled arrow's label as the canvas asks for it: its painted
 *  route's midpoint, and a fresh array of the board's shapes. */
const labelsOf = (board: BoardRecord) => {
  const byId = new Map(board.shapes.map((shape) => [shape.id, shape]))
  return board.shapes.flatMap((shape) => {
    if ((shape.kind !== "arrow" && shape.kind !== "line") || !shape.text) return []
    const route = boardArrowRoute(shape, byId)!
    return [{ shape, route, label: boardArrowLabel(shape, routeMidpoint(route), [...byId.values()]) }]
  })
}
const labelOf = (board: BoardRecord, text: string, from?: string) =>
  labelsOf(board).find(({ shape }) => shape.text === text && (from === undefined || shape.from === from))!

const rectOf = (label: { x: number; y: number; width: number; height: number }) =>
  ({ x0: label.x - label.width / 2, y0: label.y - label.height / 2, x1: label.x + label.width / 2, y1: label.y + label.height / 2 })

test("fixture 14's \"no\" and fixture 03's \"yes\" sit within 12 px of their own routes, as the audit drew them and as drawn today", () => {
  /* The audit measured 14's "no" 138 px from its shaft (placed at y −13
     for a midpoint at 125) and 03's "yes" 138 px below it, under Publish:
     every other arrow's route counted as its bounding boxes. */
  for (const board of [AUDIT["14-two-diagrams"]!, CORPUS["14-two-diagrams"]!]) {
    const { label, route } = labelOf(board, "no")
    expect(toRoute(label, route)).toBeLessThanOrEqual(12)
  }
  for (const board of [AUDIT["03-flowchart-decision-loop"]!, CORPUS["03-flowchart-decision-loop"]!]) {
    const { label, route } = labelOf(board, "yes")
    expect(toRoute(label, route)).toBeLessThanOrEqual(12)
  }
})

test("no two labels overlap in fixture 06, and no leader passes through a box in any fixture", () => {
  for (const board of [AUDIT["06-comparison-options"]!, CORPUS["06-comparison-options"]!]) {
    const rects = labelsOf(board).map(({ label }) => rectOf(label))
    rects.forEach((a, index) => {
      for (const b of rects.slice(index + 1)) expect(a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1).toBe(false)
    })
  }
  for (const [name, board] of [...Object.entries(AUDIT).map(([name, board]) => [`audit ${name}`, board] as const), ...Object.entries(CORPUS)]) {
    const boxes = board.shapes.filter((shape) => shape.kind === "rect" || shape.kind === "ellipse" || shape.kind === "diamond" || shape.kind === "file")
    for (const { shape, label } of labelsOf(board)) {
      if (label.leader === undefined) continue
      const { from, to } = label.leader
      for (const box of boxes) {
        const b = boardShapeBounds(box)!
        for (let step = 1; step < 20; step += 1) {
          const p = { x: from.x + ((to.x - from.x) * step) / 20, y: from.y + ((to.y - from.y) * step) / 20 }
          expect({ name, arrow: shape.id, box: box.id, inside: p.x > b.x0 && p.x < b.x1 && p.y > b.y0 && p.y < b.y1 })
            .toEqual({ name, arrow: shape.id, box: box.id, inside: false })
        }
      }
    }
  }
})

test("a branch's label sits at its own diamond, nearer it than any other decision, in every fixture", () => {
  /* 13's two "no" loops: approved?'s label used to land 240 px up beside
     green?, where green?'s own "no" leaves, and green?'s 300 px up at
     "run agent", between the two loops. */
  const gap = (p: BoardPoint, b: { x0: number; y0: number; x1: number; y1: number }) =>
    Math.hypot(Math.max(0, b.x0 - p.x, p.x - b.x1), Math.max(0, b.y0 - p.y, p.y - b.y1))
  for (const [name, board] of Object.entries(CORPUS)) {
    const byId = new Map(board.shapes.map((shape) => [shape.id, shape]))
    const diamonds = board.shapes.filter((shape) => shape.kind === "diamond")
    for (const { shape, label } of labelsOf(board)) {
      const source = typeof shape.from === "string" ? byId.get(shape.from) : undefined
      if (source?.kind !== "diamond") continue
      const own = gap(label, boardShapeBounds(source)!)
      expect({ name, arrow: shape.id, near: own <= 40 }).toEqual({ name, arrow: shape.id, near: true })
      for (const other of diamonds) {
        if (other.id === source.id) continue
        expect({ name, arrow: shape.id, other: other.id, nearer: own < gap(label, boardShapeBounds(other)!) })
          .toEqual({ name, arrow: shape.id, other: other.id, nearer: true })
      }
    }
  }
})

test("a labelled return beside another loop reads as its own branch in the lifecycle", () => {
  const board = CORPUS["13-worker-lifecycle"]!
  const green = labelOf(board, "no", "life:0:node:green")
  const approved = labelOf(board, "no", "life:0:node:ok")
  expect(toRoute(green.label, approved.route)).toBeGreaterThan(toRoute(green.label, green.route) + 20)
  expect(toRoute(approved.label, green.route)).toBeGreaterThan(toRoute(approved.label, approved.route) + 20)
})

test("no two labels in any fixture sit closer than an em, so none reads as one phrase with its neighbour", () => {
  /* 12's "yes", "unsure" and "no" sat in one row 9 and 6 px apart and read
     as "yes unsure no". */
  for (const [name, board] of Object.entries(CORPUS)) {
    const placed = labelsOf(board).map(({ shape, label }) => ({ id: shape.id, rect: rectOf(label) }))
    placed.forEach(({ id, rect: a }, index) => {
      for (const { id: other, rect: b } of placed.slice(index + 1)) {
        const apart = Math.max(b.x0 - a.x1, a.x0 - b.x1, b.y0 - a.y1, a.y0 - b.y1)
        expect({ name, id, other, em: apart >= 12 }).toEqual({ name, id, other, em: true })
      }
    })
  }
})

test("a label on its shaft never hangs over its arrow's end; one longer than its arrow sits over the whole of it", () => {
  /* A box covers the middle of the shaft. The two-line label is wider than
     either clear stretch, and used to sit centred on the free tail, half
     of it past the arrow's end. */
  for (const kind of ["arrow", "line"] as const) {
    const connector: Line = { id: "c", kind, from: { x: 0, y: 100 }, to: { x: 200, y: 100 }, text: "Review\nthis change" }
    const shapes: BoardShape[] = [{ id: "box", kind: "rect", x: 60, y: 50, w: 80, h: 100 }, connector]
    const label = boardArrowLabel(connector, { x: 100, y: 100 }, shapes)
    const rect = rectOf(label)
    for (const end of [connector.from, connector.to] as BoardPoint[]) {
      expect({ kind, end, covered: end.x > rect.x0 && end.x < rect.x1 && end.y > rect.y0 && end.y < rect.y1 }).toEqual({ kind, end, covered: false })
    }
  }
  const short: Line = { id: "s", kind: "arrow", from: { x: 0, y: 0 }, to: { x: 40, y: 0 }, text: "a label much wider than its arrow" }
  expect(boardArrowLabel(short, { x: 20, y: 0 }, [short])).toMatchObject({ x: 20, y: 0, leader: undefined })
})

test("a label leaves room for its arrow's closed heads: no part of a triangle or a diamond lies under it (BD-58)", () => {
  /* Short free stretches either side of a box: a label that only kept off
     the tips could sit on the 16 px of a diamond behind one. */
  const heads = ["triangle", "diamond", "filled-diamond"] as const
  let tried = 0
  for (const head of heads) for (const span of [120, 160, 200, 260]) for (const text of ["uses", "Review\nthis change", "owns"]) {
    const connector: Line = { id: "c", kind: "arrow", from: { x: 0, y: 100 }, to: { x: span, y: 100 }, text, fromHead: head, toHead: head }
    const shapes: BoardShape[] = [{ id: "box", kind: "rect", x: span / 2 - 30, y: 50, w: 60, h: 100 }, connector]
    const rect = rectOf(boardArrowLabel(connector, { x: span / 2, y: 100 }, shapes))
    const route = [connector.from, connector.to] as BoardPoint[]
    const drawing = boardLineDrawing(connector, route)
    for (const outline of [drawing.from!, drawing.to!]) {
      const xs = outline.points.map((p) => p.x), ys = outline.points.map((p) => p.y)
      const meets = Math.min(...xs) < rect.x1 && rect.x0 < Math.max(...xs) && Math.min(...ys) < rect.y1 && rect.y0 < Math.max(...ys)
      expect({ head, span, text, meets }).toEqual({ head, span, text, meets: false })
      tried += 1
    }
  }
  expect(tried).toBe(72)
})

test("a label is kept clear of another arrow's shaft, not of the box around the shaft", () => {
  /* A long diagonal's bounding box covers the whole short arrow; its shaft
     passes far from the short arrow's middle. */
  const shapes: BoardShape[] = [
    { id: "long", kind: "arrow", from: { x: 0, y: 0 }, to: { x: 400, y: 400 } },
    { id: "short", kind: "arrow", from: { x: 250, y: 100 }, to: { x: 350, y: 100 }, text: "yes" },
  ]
  const label = boardArrowLabel(shapes[1] as Line, { x: 300, y: 100 }, shapes)
  expect({ x: label.x, y: label.y, leader: label.leader }).toEqual({ x: 300, y: 100, leader: undefined })
})

test("each placed label is an obstacle for the next, so two labels at one midpoint part along their shafts", () => {
  /* Two arrows crossing at their midpoints: the second label moves along
     its own shaft, never over the first, and neither steps off. */
  const shapes: BoardShape[] = [
    { id: "down", kind: "arrow", from: { x: 0, y: 0 }, to: { x: 300, y: 300 }, text: "portable" },
    { id: "up", kind: "arrow", from: { x: 0, y: 300 }, to: { x: 300, y: 0 }, text: "native" },
  ]
  const [first, second] = shapes.map((shape) => boardArrowLabel(shape as Line, { x: 150, y: 150 }, shapes))
  const [a, b] = [rectOf(first!), rectOf(second!)]
  expect(a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1).toBe(false)
  expect(first!.leader).toBeUndefined()
  expect(second!.leader).toBeUndefined()
  expect(toRoute(second!, [{ x: 0, y: 300 }, { x: 300, y: 0 }])).toBeLessThan(1)
})

test("when nothing is clear, a label stays half-way along its shaft rather than lead through a box", () => {
  /* The shaft runs inside a box it does not bind: every place along it is
     inside the box, and a leader out would cross it. */
  const shapes: BoardShape[] = [
    { id: "room", kind: "rect", x: -50, y: -50, w: 300, h: 100 },
    { id: "e", kind: "arrow", from: { x: 0, y: 0 }, to: { x: 200, y: 0 }, text: "inside" },
  ]
  const label = boardArrowLabel(shapes[1] as Line, { x: 100, y: 0 }, shapes)
  expect({ x: label.x, y: label.y, leader: label.leader }).toEqual({ x: 100, y: 0, leader: undefined })
})

/* A fresh canvas array of the same immutable shapes is the same board for
   placement. A changed shape is a new drawing and must place afresh. */
test("an arrow's label is placed once per board content", () => {
  const shapes: readonly BoardShape[] = [
    { id: "a", kind: "rect", x: 0, y: 0, w: 100, h: 40 },
    { id: "b", kind: "rect", x: 300, y: 0, w: 100, h: 40 },
    { id: "a1", kind: "arrow", from: "a", to: "b", text: "then" },
    { id: "a2", kind: "arrow", from: { x: 0, y: 100 }, to: { x: 400, y: 100 }, text: "also" },
  ]
  const arrow = shapes[2] as Extract<BoardShape, { kind: "arrow" }>
  const first = boardArrowLabel(arrow, { x: 200, y: 20 }, shapes)
  for (let paint = 0; paint < 50; paint += 1) expect(boardArrowLabel(arrow, { x: 200, y: 20 }, shapes)).toBe(first)
  expect(first.lines).toEqual(["then"])
  expect(boardArrowLabel(arrow, { x: 200, y: 40 }, shapes)).toBe(first)
  expect(boardArrowLabel(arrow, { x: 200, y: 20 }, [...shapes])).toBe(first)
  const moved = [...shapes]
  moved[1] = { ...shapes[1]!, x: 301 } as BoardShape
  expect(boardArrowLabel(arrow, { x: 200, y: 20 }, moved)).not.toBe(first)
})

test("the placement index answers every clearance exactly as a scan of all placed bounds", () => {
  /* A fixed-seed walk over boxes near and across cell edges, touching at
     exactly the gap, huge and far away — each query is checked against the
     plain definition. */
  let seed = 0x5eed
  const random = () => ((seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31) / 2 ** 31)
  const pick = <T,>(values: readonly T[]): T => values[Math.floor(random() * values.length)]!
  const coordinate = () => pick([
    () => Math.round(random() * 2_000 - 1_000),
    () => pick([0, 256, 512, -256]) + pick([-BOARD_TEXT_GAP, 0, BOARD_TEXT_GAP, 0.5, -0.5]),
    () => pick([1e7, -1e7, 1e12]),
  ])()
  const box = (): BoardBounds => {
    const x0 = coordinate(), y0 = coordinate()
    const w = pick([0, 1, 40, 300, 5_000, 1e9]), h = pick([0, 1, 20, 300, 5_000])
    return { x0, y0, x1: x0 + w, y1: y0 + h }
  }
  const overlapsScan = (a: BoardBounds, b: BoardBounds) =>
    a.x0 < b.x1 + BOARD_TEXT_GAP && a.x1 > b.x0 - BOARD_TEXT_GAP && a.y0 < b.y1 + BOARD_TEXT_GAP && a.y1 > b.y0 - BOARD_TEXT_GAP
  const disagreements: BoardBounds[] = []
  let blocked = 0
  for (let round = 0; round < 40; round++) {
    const index = createBoundsIndex(), placed: BoardBounds[] = []
    for (let step = 0; step < 60; step++) {
      const placing = box()
      index.add(placing); placed.push(placing)
      for (let query = 0; query < 20; query++) {
        const candidate = random() < 0.5 ? box() : { ...placing, x0: placing.x1 + BOARD_TEXT_GAP, x1: placing.x1 + BOARD_TEXT_GAP + 10 }
        const scanned = !placed.some((other) => overlapsScan(candidate, other))
        if (!scanned) blocked += 1
        if (index.clear(candidate) !== scanned) disagreements.push(candidate)
      }
    }
    expect(index.all).toEqual(placed)
  }
  expect(disagreements).toEqual([])
  /* Both answers were asked for many times over. */
  expect(blocked).toBeGreaterThan(10_000)
  expect(blocked).toBeLessThan(48_000)
})

test("five hundred notes dropped on one spot each find their own place, in one pass", () => {
  const shapes: BoardShape[] = Array.from({ length: 500 }, (_, index) => ({ id: `s${index}`, kind: "text", x: index, y: 0, text: "." }))
  const placed = layoutBoardText({ revision: 1, shapes }).shapes.map((shape) => boardShapeBounds(shape)!)
  const crowded: string[] = []
  for (let later = 1; later < placed.length; later++) {
    for (let earlier = 0; earlier < later; earlier++) {
      const a = placed[later]!, b = placed[earlier]!
      if (a.x0 < b.x1 + BOARD_TEXT_GAP && a.x1 > b.x0 - BOARD_TEXT_GAP && a.y0 < b.y1 + BOARD_TEXT_GAP && a.y1 > b.y0 - BOARD_TEXT_GAP) crowded.push(`s${later} on s${earlier}`)
    }
  }
  expect(crowded).toEqual([])
})
