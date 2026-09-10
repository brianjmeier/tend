import { describe, expect, test } from "bun:test"

import type { BoardRecord } from "./board-geometry"
import { BOARD_LABEL_CHAR_PX } from "./board-text"
import { boardToSvg } from "./board-svg"

/**
 * The image form of a board: every kind draws, arrows stop at the shapes
 * they anchor on, the sheet fits the drawing, and an empty board is a
 * blank sheet rather than a refusal.
 */

const board = (shapes: BoardRecord["shapes"], selection?: string[]): BoardRecord => ({
  revision: 1,
  shapes,
  ...(selection === undefined ? {} : { selection }),
})

describe("boardToSvg", () => {
  test("every kind draws, and the sheet is the drawing plus a margin", () => {
    const image = boardToSvg(
      board([
        { id: "a", kind: "rect", x: 0, y: 0, w: 100, h: 40, text: "intake" },
        { id: "b", kind: "ellipse", x: 200, y: 0, w: 100, h: 40 },
        { id: "c", kind: "diamond", x: 400, y: 0, w: 100, h: 40, text: "green?" },
        { id: "t", kind: "text", x: 0, y: 100, text: "model: luna" },
        { id: "ab", kind: "arrow", from: "a", to: "b", text: "then" },
        { id: "bc", kind: "line", from: "b", to: { x: 450, y: 20 } },
        { id: "p", kind: "path", points: [{ x: 0, y: 150 }, { x: 20, y: 130 }, { x: 40, y: 150 }] },
      ]),
    )
    expect(image.svg.startsWith("<svg xmlns=\"http://www.w3.org/2000/svg\"")).toBe(true)
    expect(image.svg).toContain("<rect x=\"0\" y=\"0\" width=\"100\" height=\"40\"")
    expect(image.svg).toContain("<ellipse cx=\"250\" cy=\"20\"")
    expect(image.svg).toContain("<polygon points=\"450,0 500,20 450,40 400,20\"")
    expect(image.svg).toContain(">intake</text>")
    expect(image.svg).toContain(">green?</text>")
    expect(image.svg).toContain(">model: luna</text>")
    expect(image.svg).toContain(">then</text>")
    expect(image.svg).toContain("<polyline points=\"0,150 20,130 40,150\"")
    /* The arrow leaves a's right edge and lands on b's left edge — not
       centre to centre; the line carries no head. */
    expect(image.svg).toContain("<line x1=\"100\" y1=\"20\" x2=\"200\" y2=\"20\"")
    expect(image.svg).toMatch(/<polyline data-arrowhead="ab"[^>]*fill="none"/)
    expect(image.svg).not.toContain("<marker")
    expect(image.svg).toMatch(/<line x1="300" y1="20" x2="450" y2="20"[^>]*\/>/)
    expect(image.svg).not.toMatch(/<line x1="300" y1="20"[^>]*marker-end/)
    /* Fitted: 24 on each side of the 500-wide, 150-tall drawing (text
       extents and the diamond's tip included). */
    expect(image.width).toBe(548)
    expect(image.height).toBeGreaterThanOrEqual(198)
    expect(image.svg).toContain(`viewBox="-24 -24 ${image.width} ${image.height}"`)
  })

  /* DK-04: a file card draws as a box carrying the file's name, and its
     path beneath when there is room — no range, no revision, and no blank
     excerpt: there is nothing it stands for but the file. */
  test("a file card draws with the file's name, its path when the card is tall enough, and an arrow lands on its edge", () => {
    const shapes = (h: number) => [
      { id: "a", kind: "rect" as const, x: 0, y: 0, w: 100, h: 40, text: "intake" },
      {
        id: "fc",
        kind: "file" as const,
        x: 200,
        y: 0,
        w: 300,
        h,
        source: { machine: "devbox", root: "tend", path: "src/<a>.ts" },
      },
      { id: "a-fc", kind: "arrow" as const, from: "a", to: "fc" },
    ]
    const image = boardToSvg(board(shapes(120)))
    expect(image.svg).toContain("<rect x=\"200\" y=\"0\" width=\"300\" height=\"120\"")
    expect(image.svg).toContain(">&lt;a&gt;.ts</text>")
    expect(image.svg).toContain(">src/&lt;a&gt;.ts</text>")
    /* Nothing an evidence card carries: no range, no retained reference. */
    expect(image.svg).not.toContain("–")
    expect(image.svg).not.toContain("blob:sha256")
    expect(image.svg).toMatch(/<polyline data-arrowhead="a-fc"/)

    /* Too short for two lines: the name alone. */
    const short = boardToSvg(board(shapes(20)))
    expect(short.svg).toContain(">&lt;a&gt;.ts</text>")
    expect(short.svg).not.toContain(">src/&lt;a&gt;.ts</text>")
  })

  /* WB-04: an evidence card draws as a box wearing where it came from —
     never the bytes, which the image has no way to reach. */
  test("an evidence card draws as a box with its path and range, and an arrow lands on its edge", () => {
    const image = boardToSvg(
      board([
        { id: "a", kind: "rect", x: 0, y: 0, w: 100, h: 40, text: "intake" },
        {
          id: "ev",
          kind: "evidence",
          x: 200,
          y: 0,
          w: 300,
          h: 120,
          source: { machine: "devbox", root: "tend", path: "src/<a>.ts", revision: "a1b2c3" },
          range: { from: 12, to: 40 },
          retained: "blob:sha256-9f86d081",
          revision: 2,
        },
        { id: "a-ev", kind: "arrow", from: "a", to: "ev" },
      ]),
    )
    expect(image.svg).toContain("<rect x=\"200\" y=\"0\" width=\"300\" height=\"120\"")
    expect(image.svg).toContain(">&lt;a&gt;.ts:12–40</text>")
    expect(image.svg).toContain(">devbox · tend/src</text>")
    expect(image.svg).not.toContain("blob:sha256")
    expect(image.svg).toMatch(/<line x1="100" y1="26.7" x2="200" y2="40"/)
    expect(image.svg).toMatch(/<polyline data-arrowhead="a-ev"/)
    expect(image.width).toBe(548)
  })

  test("a selection is drawn in the accent, a link is printed beneath its shape, text is escaped", () => {
    const image = boardToSvg(
      board(
        [
          { id: "a", kind: "rect", x: 0, y: 0, w: 100, h: 40, text: "<b> & \"q\"", link: { session: "sess-w" } },
          { id: "b", kind: "rect", x: 200, y: 0, w: 100, h: 40 },
        ],
        ["b"],
      ),
    )
    expect(image.svg).toContain("&lt;b&gt; &amp; &quot;q&quot;")
    expect(image.svg).toContain("⇢ sess-w")
    expect(image.svg).toMatch(/<rect x="200"[^>]*stroke="#3b82f6"/)
    expect(image.svg).toMatch(/<rect x="0"[^>]*stroke="#000"/)
  })

  test("a curved arrow renders a smooth route with its head on the final segment", () => {
    const image = boardToSvg(
      board([
        {
          id: "curve",
          kind: "arrow",
          from: { x: 0, y: 0 },
          to: { x: 240, y: 0 },
          points: [{ x: 60, y: -80 }, { x: 150, y: 70 }],
        },
      ]),
    )
    const route = /<polyline points="([^"]+)"/.exec(image.svg)?.[1]?.split(" ")
    expect(route?.[0]).toBe("0,0")
    expect(route?.at(-1)).toBe("240,0")
    expect(route?.length).toBeGreaterThan(4)
    expect(image.svg).not.toContain("<line")
  })

  test("a named colour inks the stroke and the label; text size and bold reach the image", () => {
    const image = boardToSvg(
      board([
        { id: "a", kind: "rect", x: 0, y: 0, w: 40, h: 20, text: "go", color: "accent" },
        { id: "t", kind: "text", x: 0, y: 60, text: "Title", size: "l", bold: true, color: "brick" },
        { id: "n", kind: "text", x: 0, y: 90, text: "note" },
      ]),
    )
    expect(image.svg).toContain('stroke="#2653c5"')
    expect(image.svg).toContain('fill="#2653c5">go<')
    expect(image.svg).toMatch(/font-size="24" font-weight="600" fill="#a2543f">Title</)
    expect(image.svg).toMatch(/font-size="12" fill="#000">note</)
  })

  test("wraps a box's prose at word boundaries in the image form too", () => {
    const prose = "why this changed and what happens next"
    const image = boardToSvg(
      board([{ id: "why", kind: "rect", x: 0, y: 0, w: 100, h: 80, text: prose }]),
    )
    const lines = Array.from(image.svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g), ([, line]) => line)

    expect(lines.length).toBeGreaterThan(1)
    expect(lines.join(" ")).toBe(prose)
  })

  test("a dangling or self-anchored arrow draws nothing; an empty board is a blank sheet", () => {
    const image = boardToSvg(
      board([
        { id: "a", kind: "rect", x: 0, y: 0, w: 10, h: 10 },
        { id: "x", kind: "arrow", from: "a", to: "gone" },
        { id: "y", kind: "arrow", from: "y", to: "a" },
      ]),
    )
    expect(image.svg).not.toContain("<line")
    const blank = boardToSvg(board([]))
    expect(blank.width).toBe(160)
    expect(blank.height).toBe(90)
    expect(blank.svg).toContain("viewBox=\"0 0 160 90\"")
  })

  /* Review (#85): the path used to print as one unwrapped line, so a long
     directory pushed the filename and the range past the card — and two
     cards naming different files drew the same image. Each line is fitted
     from its head to the card's width: the filename and range always show,
     and nothing extends past the card. */
  test("a long path is fitted from its head so the filename and range stay on the card, and differ between cards", () => {
    const prefix = "apps/daemon/src/conversations/resources/persistent/source-capture/".repeat(2)
    const card = (id: string, path: string, from: number, to: number, h = 120) => ({
      id,
      kind: "evidence" as const,
      x: 0,
      y: 0,
      w: 320,
      h,
      source: { machine: "devbox", root: "tend", path, revision: "a1b2c3" },
      range: { from, to },
      retained: "blob:sha256-9f86d081",
      revision: 1,
    })
    const first = boardToSvg(board([card("e1", `${prefix}first-file.ts`, 12, 20)]))
    const second = boardToSvg(board([card("e2", `${prefix}second-file.ts`, 88, 99)]))
    expect(first.svg).toContain("first-file.ts:12–20</text>")
    expect(second.svg).toContain("second-file.ts:88–99</text>")
    expect(first.svg).not.toBe(second.svg)
    /* Every printed line fits the card's width; the directory line is cut from its head. */
    const texts = [...first.svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((match) => match[1]!)
    expect(texts).toHaveLength(2)
    for (const line of texts) expect(line.length * BOARD_LABEL_CHAR_PX).toBeLessThanOrEqual(320)
    expect(texts[1]!.startsWith("…")).toBe(true)
    expect(texts[1]!.endsWith("source-capture")).toBe(true)
    expect(first.width).toBe(320 + 48)
    /* A card too short for two lines keeps the file and the range; one too
       narrow for the file keeps its tail and the range. */
    const short = boardToSvg(board([card("e3", `${prefix}first-file.ts`, 12, 20, 24)]))
    expect([...short.svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((match) => match[1]!)).toEqual(["first-file.ts:12–20"])
    const narrow = boardToSvg(board([{ ...card("e4", "a-very-long-file-name-indeed.ts", 1, 2), w: 90 }]))
    const [narrowHead] = [...narrow.svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((match) => match[1]!)
    expect(narrowHead!.startsWith("…")).toBe(true)
    expect(narrowHead!.endsWith(".ts:1–2")).toBe(true)
  })
})
