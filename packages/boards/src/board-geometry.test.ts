import { boardBoxShape, boardLineShape } from "./board-geometry"
import { describe, expect, test } from "bun:test"

import { arrowHeadPoints } from "./board-line-ends"

import {
  BOARD_MAX_CARD_CHARS,
  BOARD_MAX_HTML_CHARS,
  BOARD_MAX_PATH_POINTS,
  BOARD_MAX_SHAPES,
  BOARD_MAX_TEXT_CHARS,
  BOARD_PATH_WIDTH_MAX,
  BOARD_ROUTE_CORNER_PX,
  BOARDS_MAX_PER_STATION,
  BOARDS_MAX_PER_SESSION,
  cloneBoards,
  cloneBoardShape,
  renderedArrowRoute,
  roundCorners,
  smoothBoardPoints,
  decodeBoard,
  decodeBoards,
  decodeBoardShape,
  mergeShapeFields,
  type BoardRecord,
  type BoardShape,
  routeMidpoint,
} from "./board-geometry"


const refuse = (detail: string): never => {
  throw new Error(detail)
}

const shapes: BoardShape[] = [
  { id: "a", kind: "rect", x: 0, y: 0, w: 120, h: 40, text: "parser" },
  { id: "b", kind: "ellipse", x: 200, y: 0, w: 80, h: 80 },
  { id: "c", kind: "text", x: 10, y: 100, text: "notes" },
  { id: "d", kind: "arrow", from: "a", to: { x: 300, y: 40 }, text: "then" },
  { id: "e", kind: "path", points: [{ x: 1, y: 2 }, { x: 3, y: 4 }] },
  { id: "f", kind: "rect", x: 0, y: 0, w: 1, h: 1, link: { session: "sess-w1" } },
  { id: "g", kind: "diamond", x: 10, y: 10, w: 60, h: 40, text: "choice" },
  { id: "h", kind: "line", from: "g", to: { x: 0, y: 0 } },
  { id: "i", kind: "rect", x: 0, y: 0, w: 1, h: 1, link: { to: { session: "sess-w2", board: "b-explainer" } } },
  { id: "j", kind: "ellipse", x: 0, y: 0, w: 1, h: 1, link: { to: { station: "prs", board: "b-queue", shape: "row-7" } } },
]

describe("decodeBoardShape", () => {
  test("every kind round-trips exactly, link included", () => {
    for (const shape of shapes) {
      expect(decodeBoardShape(JSON.parse(JSON.stringify(shape)), "s", refuse)).toEqual(shape)
    }
  })

  test("a board link names exactly one holder and a board, and never also a session", () => {
    const box = { id: "a", kind: "rect", x: 0, y: 0, w: 1, h: 1 }
    expect(() => decodeBoardShape({ ...box, link: { session: "sess-w", to: { session: "sess-w", board: "b" } } }, "s", refuse)).toThrow(
      's.link names a session or a board — "session" or "to", not both',
    )
    expect(() => decodeBoardShape({ ...box, link: { to: { session: "sess-w", station: "prs", board: "b" } } }, "s", refuse)).toThrow(
      's.link.to names the board\'s holder: one of "session" or "station"',
    )
    expect(() => decodeBoardShape({ ...box, link: { to: { board: "b" } } }, "s", refuse)).toThrow(/link\.to names the board's holder/)
    expect(() => decodeBoardShape({ ...box, link: { to: { station: "prs" } } }, "s", refuse)).toThrow(/missing "board"/)
    expect(() => decodeBoardShape({ ...box, link: { to: { station: "prs", board: "b", shape: "" } } }, "s", refuse)).toThrow(
      /link\.to\.shape must be a non-empty string/,
    )
    expect(() => decodeBoardShape({ ...box, link: { to: { station: "prs", board: "b", page: "p" } } }, "s", refuse)).toThrow(/page/)
  })

  test("a board copy owns its board link", () => {
    const original: BoardRecord = { revision: 1, shapes: [shapes.find((shape) => shape.id === "j")!] }
    const copy = cloneBoards({ plan: original }).plan!
    expect(copy).toEqual(original)
    expect(copy.shapes[0]?.link?.to).not.toBe(original.shapes[0]?.link?.to)
  })

  test("a curved arrow keeps its intermediate route points", () => {
    const points = [{ x: 80, y: -40 }, { x: 160, y: 60 }]
    expect(
      decodeBoardShape(
        { id: "curve", kind: "arrow", from: "a", to: { x: 240, y: 0 }, points },
        "s",
        refuse,
      ),
    ).toEqual({ id: "curve", kind: "arrow", from: "a", to: { x: 240, y: 0 }, points })
  })

  test("a line may request beside-stroke text, and false is not a stored spelling", () => {
    const side: BoardShape = { id: "relation", kind: "line", from: "a", to: "b", text: "places", labelBeside: true }
    expect(decodeBoardShape(side, "s", refuse)).toEqual(side)
    expect(() => decodeBoardShape({ ...side, labelBeside: false }, "s", refuse)).toThrow("labelBeside must be true")
  })

  test("a board copy owns its curved arrow route", () => {
    const original: BoardRecord = {
      revision: 1,
      shapes: [{ id: "curve", kind: "arrow", from: { x: 0, y: 0 }, to: { x: 200, y: 0 }, points: [{ x: 100, y: 80 }] }],
    }
    const copy = cloneBoards({ plan: original }).plan!
    expect(copy).toEqual(original)
    const source = original.shapes[0]
    const cloned = copy.shapes[0]
    if (source?.kind !== "arrow" || cloned?.kind !== "arrow") throw new Error("unreachable")
    expect(cloned.points).not.toBe(source.points)
    expect(cloned.points?.[0]).not.toBe(source.points?.[0])
  })

  test("a stray key, a wrong kind, and a non-finite number are refused by name", () => {
    expect(() =>
      decodeBoardShape({ id: "a", kind: "rect", x: 0, y: 0, w: 1, h: 1, stroke: "red" }, "s", refuse),
    ).toThrow(/stroke/)
    expect(() => decodeBoardShape({ id: "a", kind: "blob", x: 0, y: 0 }, "s", refuse)).toThrow(
      /kind must be one of rect, ellipse, diamond, text, arrow, line, path/,
    )
    expect(() => decodeBoardShape({ id: "l", kind: "line", from: "g" }, "s", refuse)).toThrow(/missing "to"/)
    expect(() => decodeBoardShape({ id: "d", kind: "diamond", x: 0, y: 0, w: 1 }, "s", refuse)).toThrow(/missing "h"/)
    expect(() =>
      decodeBoardShape({ id: "a", kind: "rect", x: Number.NaN, y: 0, w: 1, h: 1 }, "s", refuse),
    ).toThrow(/s\.x must be a finite number/)
    expect(() => decodeBoardShape({ id: "t", kind: "text", x: 0, y: 0 }, "s", refuse)).toThrow(
      /missing "text"/,
    )
    expect(() =>
      decodeBoardShape({ id: "a", kind: "arrow", from: 3, to: "b" }, "s", refuse),
    ).toThrow(/from must be a point/)
    expect(() =>
      decodeBoardShape({ id: "a", kind: "rect", x: 0, y: 0, w: 1, h: 1, link: { session: "" } }, "s", refuse),
    ).toThrow(/link\.session must be a non-empty string/)
    expect(() =>
      decodeBoardShape({ id: "a", kind: "arrow", from: "x", to: "y", points: "curve" }, "s", refuse),
    ).toThrow(/points must be an array/)
    expect(() =>
      decodeBoardShape({ id: "l", kind: "line", from: "x", to: "y", points: [] }, "s", refuse),
    ).toThrow(/unknown key "points"/)
  })

  test("colour on any kind, size and bold on text, round-trip; a wrong value is refused by name", () => {
    const coloured: BoardShape[] = [
      { id: "a", kind: "rect", x: 0, y: 0, w: 1, h: 1, color: "accent" },
      { id: "b", kind: "arrow", from: "a", to: { x: 9, y: 9 }, color: "green" },
      { id: "c", kind: "path", points: [{ x: 1, y: 1 }], color: "muted" },
      { id: "d", kind: "text", x: 0, y: 0, text: "title", size: "l", bold: true, color: "brick" },
      { id: "e", kind: "text", x: 0, y: 0, text: "note", size: "s", bold: false },
    ]
    for (const shape of coloured) {
      expect(decodeBoardShape(JSON.parse(JSON.stringify(shape)), "s", refuse)).toEqual(shape)
    }
    expect(() =>
      decodeBoardShape({ id: "a", kind: "rect", x: 0, y: 0, w: 1, h: 1, color: "#ff0000" }, "s", refuse),
    ).toThrow(/s\.color must be one of ink, accent, green, amber, brick, muted/)
    expect(() =>
      decodeBoardShape({ id: "t", kind: "text", x: 0, y: 0, text: "x", size: "xl" }, "s", refuse),
    ).toThrow(/s\.size must be one of s, m, l/)
    expect(() =>
      decodeBoardShape({ id: "t", kind: "text", x: 0, y: 0, text: "x", bold: "yes" }, "s", refuse),
    ).toThrow(/s\.bold must be true or false/)
    expect(() =>
      decodeBoardShape({ id: "a", kind: "rect", x: 0, y: 0, w: 1, h: 1, size: "m" }, "s", refuse),
    ).toThrow(/unknown key "size"/)
  })

  test("the ends: every head at either end and a dash decode and clone on arrows and lines; a wrong value, dash false, and the fields on any other kind are refused (BD-58)", () => {
    const heads = ["none", "arrow", "triangle", "diamond", "filled-diamond"] as const
    for (const kind of ["arrow", "line"] as const) {
      for (const head of heads) {
        for (const shape of [
          boardLineShape({ id: "e", kind, from: "a", to: { x: 9, y: 9 }, fromHead: head }),
          boardLineShape({ id: "e", kind, from: "a", to: { x: 9, y: 9 }, toHead: head }),
          boardLineShape({ id: "e", kind, from: "a", to: { x: 9, y: 9 }, fromHead: head, toHead: head, dash: true as const }),
        ] satisfies BoardShape[]) {
          expect(decodeBoardShape(JSON.parse(JSON.stringify(shape)), "s", refuse)).toEqual(shape)
          expect(cloneBoardShape(shape)).toEqual(shape)
        }
      }
      expect(() => decodeBoardShape({ id: "e", kind, from: "a", to: "b", toHead: "circle" }, "s", refuse)).toThrow(
        /s\.toHead must be one of none, arrow, triangle, diamond, filled-diamond/,
      )
      expect(() => decodeBoardShape({ id: "e", kind, from: "a", to: "b", fromHead: "open" }, "s", refuse)).toThrow(/s\.fromHead must be one of/)
      expect(() => decodeBoardShape({ id: "e", kind, from: "a", to: "b", dash: false }, "s", refuse)).toThrow(/s\.dash must be true, or absent for a solid stroke/)
      expect(() => decodeBoardShape({ id: "e", kind, from: "a", to: "b", dash: "6 4" }, "s", refuse)).toThrow(/s\.dash must be true/)
    }
    expect(() => decodeBoardShape({ id: "a", kind: "rect", x: 0, y: 0, w: 1, h: 1, toHead: "arrow" }, "s", refuse)).toThrow(/unknown key "toHead"/)
    expect(() => decodeBoardShape({ id: "p", kind: "path", points: [], dash: true }, "s", refuse)).toThrow(/unknown key "dash"/)
  })

  test("a set of an end back to its default removes the field; every other field merges as before (BD-58)", () => {
    const arrow: BoardShape = { id: "e", kind: "arrow", from: "a", to: "b", fromHead: "diamond", toHead: "triangle", dash: true, text: "then" }
    expect(mergeShapeFields(arrow, { toHead: "arrow", fromHead: "none", dash: false })).toEqual({ id: "e", kind: "arrow", from: "a", to: "b", text: "then" })
    expect(mergeShapeFields(arrow, { toHead: "none" })).toEqual({ ...arrow, toHead: "none" })
    const line: BoardShape = { id: "l", kind: "line", from: "a", to: "b", toHead: "arrow" }
    expect(mergeShapeFields(line, { toHead: "none", dash: true })).toEqual({ id: "l", kind: "line", from: "a", to: "b", dash: true })
    expect(mergeShapeFields(line, { toHead: "arrow", text: "x" })).toEqual({ ...line, text: "x" })
    const box: BoardShape = { id: "a", kind: "rect", x: 0, y: 0, w: 1, h: 1 }
    expect(mergeShapeFields(box, { x: 5, dash: false })).toEqual({ ...box, x: 5, dash: false })
  })

  test("a group is a flat id on any kind: it round-trips and clones; a non-string, an empty or an over-long one is refused; a set to null ungroups (BD-22)", () => {
    const grouped: BoardShape[] = [
      { id: "a", kind: "rect", x: 0, y: 0, w: 120, h: 40, group: "g1" },
      { id: "c", kind: "text", x: 10, y: 100, text: "notes", group: "g1" },
      { id: "d", kind: "arrow", from: "a", to: "c", group: "g1" },
      { id: "h", kind: "line", from: "a", to: { x: 0, y: 0 }, group: "g1" },
      { id: "e", kind: "path", points: [{ x: 1, y: 2 }], group: "g1" },
      { id: "w", kind: "html", x: 0, y: 0, w: 10, h: 10, html: "<p>x</p>", group: "g1" },
      { id: "m", kind: "mermaid", x: 0, y: 0, w: 10, h: 10, source: "graph TD; A-->B", group: "g1" },
      { id: "f", kind: "file", x: 0, y: 0, w: 10, h: 10, source: { machine: "mac", root: "repo", path: "a.ts" }, group: "g1" },
    ]
    for (const shape of grouped) {
      expect(decodeBoardShape(JSON.parse(JSON.stringify(shape)), "s", refuse)).toEqual(shape)
      expect(cloneBoardShape(shape)).toEqual(shape)
    }
    const box = { id: "a", kind: "rect", x: 0, y: 0, w: 1, h: 1 }
    expect(() => decodeBoardShape({ ...box, group: 7 }, "s", refuse)).toThrow(/s\.group must be a non-empty string/)
    expect(() => decodeBoardShape({ ...box, group: "" }, "s", refuse)).toThrow(/s\.group must be a non-empty string/)
    expect(() => decodeBoardShape({ ...box, group: null }, "s", refuse)).toThrow(/s\.group must be a non-empty string/)
    expect(() => decodeBoardShape({ ...box, group: "g".repeat(65) }, "s", refuse)).toThrow(/s\.group must be at most 64 characters/)
    const held: BoardShape = { id: "a", kind: "rect", x: 0, y: 0, w: 1, h: 1, group: "g1" }
    expect(mergeShapeFields(held, { group: null })).toEqual({ id: "a", kind: "rect", x: 0, y: 0, w: 1, h: 1 })
    expect(mergeShapeFields(held, { group: "g2" })).toEqual({ ...held, group: "g2" })
  })

  test("drawnBy records who drew a shape on any kind: it round-trips, clones and rides a set; a non-string, an empty or an over-long one is refused", () => {
    const drawn: BoardShape[] = [
      { id: "a", kind: "rect", x: 0, y: 0, w: 120, h: 40, drawnBy: "workers" },
      { id: "c", kind: "text", x: 10, y: 100, text: "notes", drawnBy: "workers" },
      { id: "d", kind: "arrow", from: "a", to: "c", points: [{ x: 5, y: 5 }], route: "hand", drawnBy: "workers" },
      { id: "h", kind: "line", from: "a", to: { x: 0, y: 0 }, drawnBy: "workers" },
      { id: "e", kind: "path", points: [{ x: 1, y: 2 }], drawnBy: "workers" },
      { id: "w", kind: "html", x: 0, y: 0, w: 10, h: 10, html: "<p>x</p>", drawnBy: "workers" },
      { id: "m", kind: "mermaid", x: 0, y: 0, w: 10, h: 10, source: "graph TD; A-->B", drawnBy: "workers" },
      { id: "f", kind: "file", x: 0, y: 0, w: 10, h: 10, source: { machine: "mac", root: "repo", path: "a.ts" }, drawnBy: "workers" },
    ]
    for (const shape of drawn) {
      expect(decodeBoardShape(JSON.parse(JSON.stringify(shape)), "s", refuse)).toEqual(shape)
      expect(cloneBoardShape(shape)).toEqual(shape)
    }
    const box = { id: "a", kind: "rect", x: 0, y: 0, w: 1, h: 1 }
    expect(() => decodeBoardShape({ ...box, drawnBy: 7 }, "s", refuse)).toThrow(/s\.drawnBy must be a non-empty string/)
    expect(() => decodeBoardShape({ ...box, drawnBy: "" }, "s", refuse)).toThrow(/s\.drawnBy must be a non-empty string/)
    expect(() => decodeBoardShape({ ...box, drawnBy: "w".repeat(65) }, "s", refuse)).toThrow(/s\.drawnBy must be at most 64 characters/)
    expect(mergeShapeFields(drawn[0]!, { x: 40 })).toEqual({ ...drawn[0]!, x: 40 })
  })

  test("a rect's corners: square round-trips and clones, round is accepted, absent is rounded; another value or another kind is refused; a set back to round or to another kind drops it", () => {
    const squared: BoardShape = { id: "a", kind: "rect", x: 0, y: 0, w: 120, h: 40, text: "cell", corners: "square" }
    expect(decodeBoardShape(JSON.parse(JSON.stringify(squared)), "s", refuse)).toEqual(squared)
    expect(cloneBoardShape(squared)).toEqual(squared)
    expect(decodeBoardShape({ id: "a", kind: "rect", x: 0, y: 0, w: 1, h: 1 }, "s", refuse)).not.toHaveProperty("corners")
    expect(() => decodeBoardShape({ ...squared, corners: "bevel" }, "s", refuse)).toThrow(/s\.corners must be one of round, square/)
    expect(() => decodeBoardShape({ id: "b", kind: "ellipse", x: 0, y: 0, w: 1, h: 1, corners: "square" }, "s", refuse)).toThrow(/unknown key "corners"/)
    expect(mergeShapeFields(squared, { corners: "round" })).toEqual({ id: "a", kind: "rect", x: 0, y: 0, w: 120, h: 40, text: "cell" })
    expect(mergeShapeFields(squared, { kind: "diamond" })).toEqual({ id: "a", kind: "diamond", x: 0, y: 0, w: 120, h: 40, text: "cell" })
    expect(mergeShapeFields({ id: "a", kind: "rect", x: 0, y: 0, w: 1, h: 1 }, { corners: "square" })).toEqual({ id: "a", kind: "rect", x: 0, y: 0, w: 1, h: 1, corners: "square" })
  })

  test("a rect's fill: wash round-trips and clones, none is accepted, absent is no fill; another value or another kind is refused; a set back to none or to another kind drops it", () => {
    const washed: BoardShape = { id: "a", kind: "rect", x: 0, y: 0, w: 120, h: 40, text: "open", color: "amber", fill: "wash" }
    expect(decodeBoardShape(JSON.parse(JSON.stringify(washed)), "s", refuse)).toEqual(washed)
    expect(cloneBoardShape(washed)).toEqual(washed)
    expect(decodeBoardShape({ id: "a", kind: "rect", x: 0, y: 0, w: 1, h: 1 }, "s", refuse)).not.toHaveProperty("fill")
    expect(() => decodeBoardShape({ ...washed, fill: "solid" }, "s", refuse)).toThrow(/s\.fill must be one of none, wash/)
    expect(() => decodeBoardShape({ id: "b", kind: "diamond", x: 0, y: 0, w: 1, h: 1, fill: "wash" }, "s", refuse)).toThrow(/unknown key "fill"/)
    expect(mergeShapeFields(washed, { fill: "none" })).toEqual({ id: "a", kind: "rect", x: 0, y: 0, w: 120, h: 40, text: "open", color: "amber" })
    expect(mergeShapeFields(washed, { kind: "ellipse" })).toEqual({ id: "a", kind: "ellipse", x: 0, y: 0, w: 120, h: 40, text: "open", color: "amber" })
    expect(mergeShapeFields({ id: "a", kind: "rect", x: 0, y: 0, w: 1, h: 1 }, { fill: "wash" })).toEqual({ id: "a", kind: "rect", x: 0, y: 0, w: 1, h: 1, fill: "wash" })
  })

  test("text, path and curved-arrow lengths are bounded, not trimmed", () => {
    expect(() =>
      decodeBoardShape(
        { id: "t", kind: "text", x: 0, y: 0, text: "x".repeat(BOARD_MAX_TEXT_CHARS + 1) },
        "s",
        refuse,
      ),
    ).toThrow(new RegExp(`at most ${BOARD_MAX_TEXT_CHARS} characters`))
    expect(() =>
      decodeBoardShape(
        {
          id: "p",
          kind: "path",
          points: Array.from({ length: BOARD_MAX_PATH_POINTS + 1 }, () => ({ x: 0, y: 0 })),
        },
        "s",
        refuse,
      ),
    ).toThrow(new RegExp(`at most ${BOARD_MAX_PATH_POINTS} points`))
    expect(() =>
      decodeBoardShape(
        {
          id: "curve",
          kind: "arrow",
          from: { x: 0, y: 0 },
          to: { x: 10, y: 0 },
          points: Array.from({ length: BOARD_MAX_PATH_POINTS + 1 }, () => ({ x: 0, y: 0 })),
        },
        "s",
        refuse,
      ),
    ).toThrow(new RegExp(`at most ${BOARD_MAX_PATH_POINTS} points`))
  })

  test("a path's width is a pen's weight: optional, positive, bounded, kept exactly", () => {
    const points = [{ x: 0, y: 0 }, { x: 10, y: 4 }]
    expect(decodeBoardShape({ id: "p", kind: "path", points }, "s", refuse)).toEqual({
      id: "p",
      kind: "path",
      points,
    })
    expect(decodeBoardShape({ id: "p", kind: "path", points, width: 2.5 }, "s", refuse)).toEqual({
      id: "p",
      kind: "path",
      points,
      width: 2.5,
    })
    expect(() => decodeBoardShape({ id: "p", kind: "path", points, width: 0 }, "s", refuse)).toThrow(
      new RegExp(`s.width must be between 0 and ${BOARD_PATH_WIDTH_MAX}`),
    )
    expect(() =>
      decodeBoardShape({ id: "p", kind: "path", points, width: BOARD_PATH_WIDTH_MAX + 1 }, "s", refuse),
    ).toThrow(/s.width must be between/)
    expect(() => decodeBoardShape({ id: "p", kind: "path", points, width: "2" }, "s", refuse)).toThrow(
      /s.width must be a finite number/,
    )
    expect(() => decodeBoardShape({ id: "r", kind: "rect", x: 0, y: 0, w: 1, h: 1, width: 2 }, "s", refuse)).toThrow(
      /width/,
    )
  })
})

describe("file cards", () => {
  const card: BoardShape = {
    id: "fc",
    kind: "file",
    x: 40,
    y: 60,
    w: 200,
    h: 44,
    source: { machine: "devbox", root: "tend", path: "apps/daemon/src/state/state-writer.ts" },
  }
  const ranged: BoardShape = {
    ...card,
    id: "rc",
    range: { from: 12, to: 40 },
    revision: "9f86d081884c7d65b9f86d0812a3e5c7d4b6a8f90e1c2d3a4b5c6d7e8f9012345",
  }
  const raw = (shape: BoardShape) => JSON.parse(JSON.stringify(shape)) as Record<string, unknown>

  test("a card decodes and re-encodes exactly, with a range and without; a copy owns its source and range", () => {
    for (const shape of [card, ranged]) {
      expect(decodeBoardShape(raw(shape), "s", refuse)).toEqual(shape)
      expect(JSON.parse(JSON.stringify(decodeBoardShape(raw(shape), "s", refuse)))).toEqual(raw(shape))
    }
    const coloured = { ...card, color: "accent" as const }
    expect(decodeBoardShape(JSON.parse(JSON.stringify(coloured)), "s", refuse)).toEqual(coloured)

    const cloned = cloneBoardShape(ranged)
    expect(cloned).toEqual(ranged)
    if (cloned.kind !== "file") throw new Error("unreachable")
    expect(cloned.source).not.toBe(ranged.source)
    expect(cloned.range).not.toBe((ranged as { range: unknown }).range)
  })

  test("a revision needs a range: it says whether THOSE LINES still read as they did, so it means nothing on a card naming a whole file", () => {
    expect(() => decodeBoardShape({ ...raw(card), revision: "a".repeat(64) }, "s", refuse)).toThrow(/revision needs a range/)
    expect(decodeBoardShape(raw(ranged), "s", refuse)).toEqual(ranged)
  })

  test("a missing or malformed source is refused by name, and so is a backwards range", () => {
    const without = (key: string) => {
      const value = raw(card)
      delete value[key]
      return value
    }
    expect(() => decodeBoardShape(without("source"), "s", refuse)).toThrow(/s is missing "source"/)
    expect(() => decodeBoardShape(without("w"), "s", refuse)).toThrow(/w/)
    expect(() => decodeBoardShape({ ...raw(card), source: { machine: "devbox", root: "tend" } }, "s", refuse)).toThrow(/path/)
    expect(() => decodeBoardShape({ ...raw(card), source: "apps/x.ts" }, "s", refuse)).toThrow(/must be an object/)
    expect(() => decodeBoardShape({ ...raw(card), range: { from: 40, to: 12 } }, "s", refuse)).toThrow(/range/)
  })

  test("what the card never carries is refused, not ignored: no bytes, no text, no link", () => {
    expect(() => decodeBoardShape({ ...raw(card), retained: "blob:sha256-9f86d081" }, "s", refuse)).toThrow(/retained/)
    expect(() => decodeBoardShape({ ...raw(card), text: "a note" }, "s", refuse)).toThrow(/text/)
    expect(() => decodeBoardShape({ ...raw(card), link: { session: "sess-a1" } }, "s", refuse)).toThrow(/link/)
  })
})

describe("decodeBoard and decodeBoards", () => {
  const board: BoardRecord = { name: "plan", revision: 3, shapes, selection: ["a", "d"] }

  test("a board round-trips, and a copy is never the original", () => {
    expect(decodeBoard(JSON.parse(JSON.stringify(board)), "b", refuse)).toEqual(board)
    const boards = { plan: board }
    const copy = cloneBoards(boards)
    expect(copy).toEqual(boards)
    expect(copy.plan).not.toBe(board)
    expect(copy.plan!.shapes[4]).not.toBe(board.shapes[4])
    expect(copy.plan!.selection).not.toBe(board.selection)
  })

  test("repeated ids, a selection of a shape the board lacks, and a stray key refuse", () => {
    expect(() =>
      decodeBoard({ revision: 0, shapes: [shapes[0], shapes[0]] }, "b", refuse),
    ).toThrow(/repeats the id "a"/)
    expect(() =>
      decodeBoard({ revision: 0, shapes: [shapes[0]], selection: ["zzz"] }, "b", refuse),
    ).toThrow(/selection names a shape "zzz"/)
    expect(() => decodeBoard({ revision: 0, shapes: [], zoom: 2 }, "b", refuse)).toThrow(/zoom/)
    expect(() => decodeBoard({ revision: -1, shapes: [] }, "b", refuse)).toThrow(/revision/)
    expect(() =>
      decodeBoard(
        {
          revision: 0,
          shapes: Array.from({ length: BOARD_MAX_SHAPES + 1 }, (_, index) => ({
            id: `s${index}`,
            kind: "text",
            x: 0,
            y: 0,
            text: "",
          })),
        },
        "b",
        refuse,
      ),
    ).toThrow(new RegExp(`at most ${BOARD_MAX_SHAPES} shapes`))
  })

  test("selectedBy names the hand behind a selection — the user or a session — and never stands alone", () => {
    const byUser: BoardRecord = { revision: 1, shapes: [shapes[0]!], selection: ["a"], selectedBy: "user" }
    const bySession: BoardRecord = {
      revision: 1,
      shapes: [shapes[0]!],
      selection: ["a"],
      selectedBy: { session: "sess-w1" },
    }
    const byStation: BoardRecord = {
      revision: 1,
      shapes: [shapes[0]!],
      selection: ["a"],
      selectedBy: { station: "workspace" },
    }
    for (const record of [byUser, bySession, byStation]) {
      const decoded = decodeBoard(JSON.parse(JSON.stringify(record)), "b", refuse)
      expect(decoded).toEqual(record)
      expect(cloneBoards({ b: decoded }).b).toEqual(record)
    }
    const cloned = cloneBoards({ b: decodeBoard(JSON.parse(JSON.stringify(bySession)), "b", refuse) }).b
    expect(cloned?.selectedBy).toEqual({ session: "sess-w1" })
    expect(cloned?.selectedBy).not.toBe(bySession.selectedBy)
    expect(() =>
      decodeBoard({ revision: 1, shapes: [shapes[0]], selectedBy: "user" }, "b", refuse),
    ).toThrow(/b\.selectedBy names a hand while nothing is selected/)
    expect(() =>
      decodeBoard({ revision: 1, shapes: [shapes[0]], selection: ["a"], selectedBy: "agent" }, "b", refuse),
    ).toThrow(/b\.selectedBy must be "user", \{session\} or \{station\}/)
    expect(() =>
      decodeBoard(
        { revision: 1, shapes: [shapes[0]], selection: ["a"], selectedBy: { session: "s", by: "x" } },
        "b",
        refuse,
      ),
    ).toThrow(/b\.selectedBy carries an unknown key "by"/)
  })

  test("an owner holds as many boards as its writer allows, and no more", () => {
    const shelf = (count: number) =>
      Object.fromEntries(Array.from({ length: count }, (_, index) => [`b${index}`, { revision: 0, shapes: [] }]))
    expect(() => decodeBoards(shelf(BOARDS_MAX_PER_SESSION + 1), "boards", refuse, BOARDS_MAX_PER_SESSION)).toThrow(
      new RegExp(`at most ${BOARDS_MAX_PER_SESSION} boards`),
    )
    expect(Object.keys(decodeBoards(shelf(BOARDS_MAX_PER_STATION), "boards", refuse, BOARDS_MAX_PER_STATION))).toHaveLength(
      BOARDS_MAX_PER_STATION,
    )
    expect(() => decodeBoards(shelf(BOARDS_MAX_PER_STATION + 1), "boards", refuse, BOARDS_MAX_PER_STATION)).toThrow(
      new RegExp(`at most ${BOARDS_MAX_PER_STATION} boards`),
    )
  })

  test("a page names its size, the cap and how to split it; every other text keeps the generic wording", () => {
    const page = { id: "explainer", kind: "html", x: 0, y: 0, w: 400, h: 300 }
    expect(decodeBoardShape({ ...page, html: "x".repeat(BOARD_MAX_HTML_CHARS) }, "shape", refuse)).toMatchObject({ id: "explainer" })
    expect(() => decodeBoardShape({ ...page, html: "x".repeat(BOARD_MAX_HTML_CHARS + 1) }, "shape", refuse)).toThrow(
      "Page explainer is 131073 characters; a page holds 131072. Split it at a section into two pages and link them, or embed lighter images",
    )
    expect(() => decodeBoardShape({ ...page, html: 7 }, "shape", refuse)).toThrow("shape.html must be a string")
    expect(() =>
      decodeBoardShape({ id: "note", kind: "text", x: 0, y: 0, text: "x".repeat(BOARD_MAX_TEXT_CHARS + 1) }, "shape", refuse),
    ).toThrow(`shape.text must be at most ${BOARD_MAX_TEXT_CHARS} characters`)
  })

  test("no boards has one spelling: absence, never an empty map", () => {
    expect(() => decodeBoards({}, "boards", refuse, BOARDS_MAX_PER_SESSION)).toThrow(/at least one board/)
    expect(decodeBoards({ plan: board }, "boards", refuse, BOARDS_MAX_PER_SESSION)).toEqual({ plan: board })
    expect(() => decodeBoards({ plan: { revision: 0 } }, "boards", refuse, BOARDS_MAX_PER_SESSION)).toThrow(
      /boards\.plan is missing "shapes"/,
    )
  })
})

describe("arrow routes", () => {
  const refuse = (detail: string): never => {
    throw new Error(detail)
  }
  const arrow = (over: Record<string, unknown> = {}) => ({
    id: "ab",
    kind: "arrow",
    from: "a",
    to: "b",
    ...over,
  })

  test("route decodes, clones, and is refused when it names nobody", () => {
    for (const route of ["auto", "hand"] as const) {
      const decoded = decodeBoardShape(arrow({ route }), "s", refuse)
      expect(decoded).toEqual({ id: "ab", kind: "arrow", from: "a", to: "b", route })
      expect(cloneBoardShape(decoded)).toEqual(decoded)
    }
    expect(decodeBoardShape(arrow(), "s", refuse)).toEqual({ id: "ab", kind: "arrow", from: "a", to: "b" })
    expect(() => decodeBoardShape(arrow({ route: "wobbly" }), "s", refuse)).toThrow(
      /s\.route must be one of auto, hand/,
    )
  })

  test("roundCorners keeps its endpoints and never leaves the corridor", () => {
    const square = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
    ]
    const rounded = roundCorners(square)
    expect(rounded[0]).toEqual({ x: 0, y: 0 })
    expect(rounded.at(-1)).toEqual({ x: 100, y: 100 })
    expect(rounded.length).toBeGreaterThan(square.length)
    for (const point of rounded) {
      expect(point.x).toBeGreaterThanOrEqual(-1e-9)
      expect(point.x).toBeLessThanOrEqual(100 + 1e-9)
      expect(point.y).toBeGreaterThanOrEqual(-1e-9)
      expect(point.y).toBeLessThanOrEqual(100 + 1e-9)
    }
    const tight = roundCorners([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
    ])
    expect(tight[1]).toEqual({ x: 5, y: 0 })
    for (const point of tight) {
      expect(point.x).toBeLessThanOrEqual(10 + 1e-9)
      expect(point.y).toBeLessThanOrEqual(10 + 1e-9)
    }
    expect(BOARD_ROUTE_CORNER_PX).toBe(12)
    expect(roundCorners([{ x: 0, y: 0 }, { x: 4, y: 4 }])).toEqual([
      { x: 0, y: 0 },
      { x: 4, y: 4 },
    ])
  })

  test("renderedArrowRoute is the one polyline: straight, rounded, or curved", () => {
    const from = { x: 0, y: 0 }
    const to = { x: 200, y: 0 }
    const points = [{ x: 60, y: 80 }, { x: 140, y: 80 }]
    expect(renderedArrowRoute({ id: "l", kind: "line", from: "a", to: "b" }, from, to)).toEqual([from, to])
    expect(renderedArrowRoute({ id: "a", kind: "arrow", from: "a", to: "b" }, from, to)).toEqual([from, to])
    const auto = renderedArrowRoute(
      { id: "a", kind: "arrow", from: "a", to: "b", points, route: "auto" },
      from,
      to,
    )
    expect(auto).toEqual(roundCorners([from, ...points, to]))
    for (const route of [undefined, "hand"] as const) {
      const hand = renderedArrowRoute(
        { id: "a", kind: "arrow", from: "a", to: "b", points, ...(route === undefined ? {} : { route }) },
        from,
        to,
      )
      expect(hand).toEqual(smoothBoardPoints([from, ...points, to]))
    }
    expect(auto).not.toEqual(smoothBoardPoints([from, ...points, to]))
    expect(auto.length).toBeLessThanOrEqual(BOARD_MAX_PATH_POINTS)
  })
})

describe("routeMidpoint", () => {
  test("sits half-way along the polyline by length, never on an endpoint", () => {
    expect(routeMidpoint([{ x: 0, y: 0 }, { x: 100, y: 0 }])).toEqual({ x: 50, y: 0 })
    expect(routeMidpoint([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }])).toEqual({ x: 100, y: 0 })
    expect(routeMidpoint([{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 200 }])).toEqual({ x: 20, y: 90 })
    expect(routeMidpoint([{ x: 3, y: 4 }])).toEqual({ x: 3, y: 4 })
    expect(routeMidpoint([])).toEqual({ x: 0, y: 0 })
  })
})

test("open arrow tips follow the final segment in every direction, ignoring duplicate endpoints", () => {
  for (const tip of [{ x: 30, y: 0 }, { x: -30, y: 0 }, { x: 0, y: 30 }, { x: 0, y: -30 }]) {
    const head = arrowHeadPoints([{ x: 0, y: 0 }, tip, tip])
    expect(head).toHaveLength(3)
    expect(head[1]).toEqual(tip)
    for (const wing of [head[0]!, head[2]!]) {
      expect((tip.x - wing.x) * tip.x + (tip.y - wing.y) * tip.y).toBeGreaterThan(0)
    }
  }
  expect(arrowHeadPoints([{ x: 0, y: 0 }, { x: 0, y: 0 }])).toEqual([])
})

describe("doc element anchors", () => {
  test("shapes and each arrow end retain their element and independent offsets across wire decoding and cloning", () => {
    const anchor = { page: "doc", element: "row-3806" }
    const made: BoardShape[] = [
      { id: "mark", kind: "rect", x: 24, y: 8, w: 120, h: 40, anchor },
      { id: "ink", kind: "path", points: [{ x: 1, y: 2 }, { x: 3, y: 4 }], anchor },
      { id: "arrow", kind: "arrow", from: { x: 4, y: 5, anchor }, to: { x: 6, y: 7, anchor: { page: "doc", element: "title" } } },
    ]
    for (const shape of made) {
      const read = decodeBoardShape(shape, "shape", refuse)
      expect(read).toEqual(shape)
      const clone = cloneBoardShape(read)
      expect(clone).toEqual(shape)
      if ("anchor" in read) expect("anchor" in clone && clone.anchor).not.toBe(read.anchor)
      if (read.kind === "arrow" && typeof read.from !== "string") expect(clone.kind === "arrow" && clone.from).not.toBe(read.from)
    }
  })

  test("rejects incomplete anchors, arbitrary extra keys and a remembered origin on a free shape", () => {
    const shape = { id: "a", kind: "text", x: 0, y: 0, text: "Finding" }
    for (const anchor of [{ page: "doc" }, { page: "", element: "title" }, { page: "doc", element: "" }, { page: "doc", element: "title", extra: 1 }]) {
      expect(() => decodeBoardShape({ ...shape, anchor }, "shape", refuse)).toThrow()
    }
    expect(() => decodeBoardShape({ ...shape, placement: { x: 30, y: 40 } }, "shape", refuse)).toThrow()
  })

  test("accepts a 2000-shape board and refuses the 2001st, anchored shapes included", () => {
    expect(BOARD_MAX_SHAPES).toBe(2000)
    const shapes = Array.from({ length: 2000 }, (_, index) => ({ id: `a${index}`, kind: "text", x: 0, y: index, text: "a", anchor: { page: "doc", element: "flow" } }))
    expect(decodeBoard({ revision: 0, shapes }, "board", refuse).shapes).toHaveLength(2000)
    expect(() => decodeBoard({ revision: 0, shapes: [...shapes, { ...shapes[0], id: "extra" }] }, "board", refuse)).toThrow("at most 2000 shapes")
  })
})
