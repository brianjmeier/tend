import { arrowHeadPoints } from "./board-geometry"
import { describe, expect, test } from "bun:test"

import {
  BOARD_MAX_EVIDENCE_CHARS,
  BOARD_MAX_PATH_POINTS,
  BOARD_MAX_SHAPES,
  BOARD_MAX_TEXT_CHARS,
  BOARD_PATH_WIDTH_MAX,
  BOARD_ROUTE_CORNER_PX,
  BOARDS_MAX_PER_SESSION,
  cloneBoards,
  cloneBoardShape,
  renderedArrowRoute,
  roundCorners,
  smoothBoardPoints,
  decodeBoard,
  decodeBoards,
  decodeBoardShape,
  type BoardRecord,
  type BoardShape,
  routeMidpoint,
} from "./board-geometry"

/**
 * The geometry decoder, from the outside: every kind round-trips exactly,
 * every stray key is named, and every bound refuses rather than truncates.
 * The refusal is the caller's — here it is a plain Error carrying the
 * detail, which is all three readers need to agree on.
 */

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
]

describe("decodeBoardShape", () => {
  test("every kind round-trips exactly, link included", () => {
    for (const shape of shapes) {
      expect(decodeBoardShape(JSON.parse(JSON.stringify(shape)), "s", refuse)).toEqual(shape)
    }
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
      decodeBoardShape({ id: "a", kind: "rect", x: 0, y: 0, w: 1, h: 1, fill: "red" }, "s", refuse),
    ).toThrow(/fill/)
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
    /* Size and bold are a text's alone: a box with a size is a stray key. */
    expect(() =>
      decodeBoardShape({ id: "a", kind: "rect", x: 0, y: 0, w: 1, h: 1, size: "m" }, "s", refuse),
    ).toThrow(/unknown key "size"/)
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

/* DK-04: a file named as a card — the agent's direction of pointing, where
   an evidence card is the human's. A kind of its own, so that what an
   evidence card requires cannot be half-supplied here. */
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
  const raw = () => JSON.parse(JSON.stringify(card)) as Record<string, unknown>

  test("a card decodes and re-encodes exactly, colour included; a copy owns its source", () => {
    expect(decodeBoardShape(raw(), "s", refuse)).toEqual(card)
    const coloured = { ...card, color: "accent" as const }
    expect(decodeBoardShape(JSON.parse(JSON.stringify(coloured)), "s", refuse)).toEqual(coloured)
    expect(JSON.parse(JSON.stringify(decodeBoardShape(raw(), "s", refuse)))).toEqual(raw())
    const cloned = cloneBoardShape(card)
    expect(cloned).toEqual(card)
    if (cloned.kind !== "file") throw new Error("unreachable")
    expect(cloned.source).not.toBe(card.source)
  })

  test("what an evidence card requires is REFUSED here, rather than accepted and ignored: a file card points at a file, not at a moment of one", () => {
    const withKey = (key: string, value: unknown) => ({ ...raw(), [key]: value })
    expect(() => decodeBoardShape(withKey("range", { from: 1, to: 2 }), "s", refuse)).toThrow(/range/)
    expect(() => decodeBoardShape(withKey("retained", "blob:sha256-9f86d081"), "s", refuse)).toThrow(/retained/)
    expect(() => decodeBoardShape(withKey("revision", 0), "s", refuse)).toThrow(/revision/)
    /* And its source carries no revision either. */
    expect(() =>
      decodeBoardShape({ ...raw(), source: { ...card.source, revision: "a1b2c3" } }, "s", refuse),
    ).toThrow(/revision/)
  })

  test("a missing or malformed source is refused by name", () => {
    const without = (key: string) => {
      const value = raw()
      delete value[key]
      return value
    }
    expect(() => decodeBoardShape(without("source"), "s", refuse)).toThrow(/s is missing "source"/)
    expect(() => decodeBoardShape(without("w"), "s", refuse)).toThrow(/w/)
    expect(() => decodeBoardShape({ ...raw(), source: { machine: "devbox", root: "tend" } }, "s", refuse)).toThrow(/path/)
    expect(() => decodeBoardShape({ ...raw(), source: "apps/x.ts" }, "s", refuse)).toThrow(/must be an object/)
  })

  test("a card is refused a link, as an evidence card is: it stands for a file, never a session", () => {
    expect(() => decodeBoardShape({ ...raw(), link: { session: "sess-a1" } }, "s", refuse)).toThrow(/link/)
  })
})

/* WB-04: a file range pinned onto the board as evidence. The card carries
   where its bytes came from and a reference to the bytes the daemon retains
   — never the bytes. Core stores the provenance and reads none of it. */
describe("evidence cards", () => {
  const card: BoardShape = {
    id: "ev",
    kind: "evidence",
    x: 40,
    y: 60,
    w: 320,
    h: 120,
    source: { machine: "devbox", root: "tend", path: "apps/daemon/src/state/state-writer.ts", revision: "a1b2c3" },
    range: { from: 12, to: 40 },
    retained: "blob:sha256-9f86d081",
    revision: 0,
  }
  const raw = () => JSON.parse(JSON.stringify(card)) as Record<string, unknown>

  test("a card decodes and re-encodes exactly, colour included; a copy owns its provenance", () => {
    expect(decodeBoardShape(raw(), "s", refuse)).toEqual(card)
    const coloured = { ...card, color: "amber" as const, revision: 3 }
    expect(decodeBoardShape(JSON.parse(JSON.stringify(coloured)), "s", refuse)).toEqual(coloured)
    expect(JSON.parse(JSON.stringify(decodeBoardShape(raw(), "s", refuse)))).toEqual(raw())
    const cloned = cloneBoardShape(card)
    expect(cloned).toEqual(card)
    if (cloned.kind !== "evidence") throw new Error("unreachable")
    expect(cloned.source).not.toBe(card.source)
    expect(cloned.range).not.toBe(card.range)
  })

  test("malformed provenance is refused by name", () => {
    const without = (key: string) => {
      const value = raw()
      delete value[key]
      return value
    }
    const withSource = (source: unknown) => ({ ...raw(), source })
    const withRange = (range: unknown) => ({ ...raw(), range })
    expect(() => decodeBoardShape(without("source"), "s", refuse)).toThrow(/s is missing "source"/)
    expect(() => decodeBoardShape(without("range"), "s", refuse)).toThrow(/s is missing "range"/)
    expect(() => decodeBoardShape(without("retained"), "s", refuse)).toThrow(/s is missing "retained"/)
    expect(() => decodeBoardShape(without("revision"), "s", refuse)).toThrow(/s is missing "revision"/)
    expect(() => decodeBoardShape(without("w"), "s", refuse)).toThrow(/s is missing "w"/)
    expect(() => decodeBoardShape(withSource("devbox:tend"), "s", refuse)).toThrow(/s\.source must be an object/)
    expect(() => decodeBoardShape(withSource({ machine: "devbox", root: "tend", path: "a.ts" }), "s", refuse)).toThrow(
      /s\.source is missing "revision"/,
    )
    expect(() =>
      decodeBoardShape(withSource({ ...card.source, path: "" }), "s", refuse),
    ).toThrow(/s\.source\.path must be a non-empty string/)
    expect(() =>
      decodeBoardShape(withSource({ ...card.source, revision: 7 }), "s", refuse),
    ).toThrow(/s\.source\.revision must be a non-empty string/)
    expect(() =>
      decodeBoardShape(withSource({ ...card.source, branch: "main" }), "s", refuse),
    ).toThrow(/s\.source carries an unknown key "branch"/)
    expect(() =>
      decodeBoardShape(withSource({ ...card.source, machine: "m".repeat(BOARD_MAX_EVIDENCE_CHARS + 1) }), "s", refuse),
    ).toThrow(new RegExp(`s\\.source\\.machine must be at most ${BOARD_MAX_EVIDENCE_CHARS} characters`))
    expect(() => decodeBoardShape(withRange([12, 40]), "s", refuse)).toThrow(/s\.range must be an object/)
    expect(() => decodeBoardShape(withRange({ from: 0, to: 4 }), "s", refuse)).toThrow(
      /s\.range\.from must be a positive integer/,
    )
    expect(() => decodeBoardShape(withRange({ from: 1.5, to: 4 }), "s", refuse)).toThrow(
      /s\.range\.from must be a positive integer/,
    )
    expect(() => decodeBoardShape(withRange({ from: 9, to: 4 }), "s", refuse)).toThrow(
      /s\.range\.to must be at least s\.range\.from/,
    )
    expect(() => decodeBoardShape(withRange({ from: 1, to: 4, column: 2 }), "s", refuse)).toThrow(
      /s\.range carries an unknown key "column"/,
    )
    expect(() => decodeBoardShape({ ...raw(), retained: "" }, "s", refuse)).toThrow(
      /s\.retained must be a non-empty string/,
    )
    expect(() =>
      decodeBoardShape({ ...raw(), retained: "x".repeat(BOARD_MAX_EVIDENCE_CHARS + 1) }, "s", refuse),
    ).toThrow(new RegExp(`s\\.retained must be at most ${BOARD_MAX_EVIDENCE_CHARS} characters`))
    expect(() => decodeBoardShape({ ...raw(), revision: -1 }, "s", refuse)).toThrow(
      /s\.revision must be a non-negative integer/,
    )
    expect(() => decodeBoardShape({ ...raw(), revision: "2" }, "s", refuse)).toThrow(
      /s\.revision must be a non-negative integer/,
    )
  })

  test("the bytes never ride on the card: text, an excerpt and a link are stray keys", () => {
    for (const key of ["text", "bytes", "excerpt", "content"]) {
      expect(() => decodeBoardShape({ ...raw(), [key]: "const x = 1" }, "s", refuse)).toThrow(
        new RegExp(`s carries an unknown key "${key}"`),
      )
    }
    expect(() => decodeBoardShape({ ...raw(), link: { session: "sess-w1" } }, "s", refuse)).toThrow(
      /s carries an unknown key "link"/,
    )
  })

  test("a board holding a card round-trips, and every earlier fixture decodes unchanged beside it", () => {
    const board: BoardRecord = {
      revision: 4,
      shapes: [...shapes, card, { id: "ev-a", kind: "arrow", from: "ev", to: "a", route: "auto" }],
      selection: ["ev"],
      selectedBy: "user",
    }
    const decoded = decodeBoard(JSON.parse(JSON.stringify(board)), "b", refuse)
    expect(decoded).toEqual(board)
    expect(cloneBoards({ b: decoded }).b).toEqual(board)
    expect(decoded.shapes.slice(0, shapes.length)).toEqual(shapes)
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
    const byContext: BoardRecord = {
      revision: 1,
      shapes: [shapes[0]!],
      selection: ["a"],
      selectedBy: { context: "prs" },
    }
    for (const record of [byUser, bySession, byContext]) {
      const decoded = decodeBoard(JSON.parse(JSON.stringify(record)), "b", refuse)
      expect(decoded).toEqual(record)
      expect(cloneBoards({ b: decoded }).b).toEqual(record)
    }
    /* A copy is never the document's own hand object. */
    const cloned = cloneBoards({ b: decodeBoard(JSON.parse(JSON.stringify(bySession)), "b", refuse) }).b
    expect(cloned?.selectedBy).toEqual({ session: "sess-w1" })
    expect(cloned?.selectedBy).not.toBe(bySession.selectedBy)
    expect(() =>
      decodeBoard({ revision: 1, shapes: [shapes[0]], selectedBy: "user" }, "b", refuse),
    ).toThrow(/b\.selectedBy names a hand while nothing is selected/)
    expect(() =>
      decodeBoard({ revision: 1, shapes: [shapes[0]], selection: ["a"], selectedBy: "agent" }, "b", refuse),
    ).toThrow(/b\.selectedBy must be "user", \{session\} or \{context\}/)
    expect(() =>
      decodeBoard(
        { revision: 1, shapes: [shapes[0]], selection: ["a"], selectedBy: { session: "s", by: "x" } },
        "b",
        refuse,
      ),
    ).toThrow(/b\.selectedBy carries an unknown key "by"/)
  })

  test("no boards has one spelling: absence, never an empty map", () => {
    expect(() => decodeBoards({}, "boards", refuse)).toThrow(/at least one board/)
    expect(decodeBoards({ plan: board }, "boards", refuse)).toEqual({ plan: board })
    const tooMany = Object.fromEntries(
      Array.from({ length: BOARDS_MAX_PER_SESSION + 1 }, (_, index) => [
        `b${index}`,
        { revision: 0, shapes: [] },
      ]),
    )
    expect(() => decodeBoards(tooMany, "boards", refuse)).toThrow(
      new RegExp(`at most ${BOARDS_MAX_PER_SESSION} boards`),
    )
    expect(() => decodeBoards({ plan: { revision: 0 } }, "boards", refuse)).toThrow(
      /boards\.plan is missing "shapes"/,
    )
  })
})

/* Who routes an arrow, and the polyline that comes out of the answer. */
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
    /* Absent is what every board drawn before routing existed means: the
       points, if any, are the author's own. */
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
    /* Two short legs: the arc is clamped to half of the shorter one, so a
       route rounded this way stays inside the corridor it was found in. */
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
    /* A line, and an arrow that named no route points, run straight. */
    expect(renderedArrowRoute({ id: "l", kind: "line", from: "a", to: "b" }, from, to)).toEqual([from, to])
    expect(renderedArrowRoute({ id: "a", kind: "arrow", from: "a", to: "b" }, from, to)).toEqual([from, to])
    /* The daemon's route is rounded at the corners; the author's own is the
       smooth curve boards have always drawn. */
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
    /* An L: 100 right then 100 down — the middle is the corner. */
    expect(routeMidpoint([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }])).toEqual({ x: 100, y: 0 })
    /* Uneven legs: 20 across, 200 down — the label lands on the long leg. */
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
      // Both wings lie behind the tip along the direction of travel.
      expect((tip.x - wing.x) * tip.x + (tip.y - wing.y) * tip.y).toBeGreaterThan(0)
    }
  }
  expect(arrowHeadPoints([{ x: 0, y: 0 }, { x: 0, y: 0 }])).toEqual([])
})
