import { expect, test } from "bun:test"
import type { BoardRecord, BoardShape } from "./board-geometry"
import { BOARD_TEXT_GAP, boardArrowLabel, boardShapeBounds, createBoundsIndex, layoutBoardText, type BoardBounds } from "./board-layout"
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
  expect(label.x).toBe(877.5)
})

/* An arrow's label is placed against every other shape on the board, so it
   is placed once per board revision (BD-05): the same arrow at the same
   midpoint among the same shapes answers the identical placement, and a
   new revision — a new shapes array — or a moved midpoint places it afresh. */
test("an arrow's label is placed once per board revision", () => {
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
  expect(boardArrowLabel(arrow, { x: 200, y: 40 }, shapes)).not.toBe(first)
  expect(boardArrowLabel(arrow, { x: 200, y: 20 }, [...shapes])).not.toBe(first)
  expect(boardArrowLabel(arrow, { x: 200, y: 20 }, [...shapes])).toEqual(first)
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
