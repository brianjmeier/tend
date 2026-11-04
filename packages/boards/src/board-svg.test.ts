import { describe, expect, test } from "bun:test"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

import { BOARD_COLORS, boardArrowRoute, routeMidpoint, type BoardRecord } from "./board-geometry"
import { boardArrowLabel } from "./board-layout"
import { BOARD_PALETTE, BOARD_SELECTION, BOARD_WASH_OPACITY } from "./board-palette"
import { BOARD_LABEL_CHAR_PX, BOARD_TEXT_LINE_OF } from "./board-text"
import { boardToSvg } from "./board-svg"
import { PAGE_FACE_STAMP, pageDrawnOf, type PageFaces } from "./board-page-face"

const noPages: PageFaces = (page) => { throw new Error(`The board drew page ${page.id} without its face.`) }
const svgOf = (drawn: BoardRecord) => boardToSvg(drawn, noPages)


const board = (shapes: BoardRecord["shapes"], selection?: string[]): BoardRecord => ({
  revision: 1,
  shapes,
  ...(selection === undefined ? {} : { selection }),
})

describe("boardToSvg", () => {
  test("every kind draws, and the sheet is the drawing plus a margin", () => {
    const image = svgOf(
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
    expect(image.svg).toContain("<line x1=\"100\" y1=\"20\" x2=\"200\" y2=\"20\"")
    expect(image.svg).toMatch(/<polyline data-arrowhead="ab"[^>]*fill="none"/)
    expect(image.svg).not.toContain("<marker")
    expect(image.svg).toMatch(/<line x1="300" y1="20" x2="450" y2="20"[^>]*\/>/)
    expect(image.svg).not.toMatch(/<line x1="300" y1="20"[^>]*marker-end/)
    expect(image.width).toBe(548)
    expect(image.height).toBeGreaterThanOrEqual(198)
    expect(image.svg).toContain(`viewBox="-24 -24 ${image.width} ${image.height}"`)
  })

  test("a card draws with the file's name, the lines when it has them, and where it came from — and an arrow lands on its edge", () => {
    const shapes = (extra: Record<string, unknown>, h = 120) => [
      { id: "a", kind: "rect" as const, x: 0, y: 0, w: 100, h: 40, text: "intake" },
      {
        id: "fc",
        kind: "file" as const,
        x: 200,
        y: 0,
        w: 300,
        h,
        source: { machine: "devbox", root: "tend", path: "src/<a>.ts" },
        ...extra,
      },
      { id: "a-fc", kind: "arrow" as const, from: "a", to: "fc" },
    ]
    const named = svgOf(board(shapes({})))
    expect(named.svg).toContain("<rect x=\"200\" y=\"0\" width=\"300\" height=\"120\"")
    expect(named.svg).toContain(">&lt;a&gt;.ts</text>")
    expect(named.svg).toContain(">devbox · tend/src</text>")
    expect(named.svg).toMatch(/<polyline data-arrowhead="a-fc"/)

    const ranged = svgOf(board(shapes({ range: { from: 12, to: 40 }, revision: "a".repeat(64) })))
    expect(ranged.svg).toContain(">&lt;a&gt;.ts  lines 12–40</text>")
    expect(ranged.svg).not.toContain("aaaa")

    const short = svgOf(board(shapes({ range: { from: 12, to: 40 } }, 20)))
    expect(short.svg).toContain(">&lt;a&gt;.ts  lines 12–40</text>")
    expect(short.svg).not.toContain(">devbox · tend/src</text>")
  })

  test("a selection is drawn in the selection's colour, a link is printed beneath its shape, text is escaped", () => {
    const image = svgOf(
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
    expect(image.svg).toMatch(/<rect x="200"[^>]*stroke="#0a87b8"/)
    expect(image.svg).toMatch(/<rect x="0"[^>]*stroke="#292430"/)
  })

  test("a board link prints the board it goes to beneath its box, and keeps the box's own centred words", () => {
    const image = svgOf(
      board([
        { id: "a", kind: "rect", x: 0, y: 0, w: 100, h: 40, text: "row 7", link: { to: { session: "sess-w", board: "b-explainer", shape: "intro" } } },
        { id: "b", kind: "ellipse", x: 200, y: 0, w: 100, h: 40, link: { to: { station: "prs", board: "b-queue" } } },
      ]),
    )
    expect(image.svg).toContain(">↗ b-explainer · intro</text>")
    expect(image.svg).toContain(">↗ b-queue</text>")
    expect(image.svg).not.toContain("⇢")
    expect(image.svg).toMatch(/text-anchor="middle"[^>]*>row 7</)
  })

  test("a curved arrow renders a smooth route with its head on the final segment", () => {
    const image = svgOf(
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

  test("the ends (BD-58): every head draws at either end from the one drawer, a hollow head wears the paper, a filled one the ink, the shaft stops at a closed head's base, and a dash dashes the shaft alone", () => {
    const heads = ["arrow", "triangle", "diamond", "filled-diamond"] as const
    const image = svgOf(
      board([
        ...heads.map((head, index) => ({ id: `to-${head}`, kind: "line" as const, from: { x: 0, y: index * 40 }, to: { x: 100, y: index * 40 }, toHead: head })),
        ...heads.map((head, index) => ({ id: `from-${head}`, kind: "arrow" as const, from: { x: 200, y: index * 40 }, to: { x: 300, y: index * 40 }, fromHead: head, toHead: "none" as const, color: "brick" as const })),
        { id: "dashed", kind: "line", from: { x: 0, y: 200 }, to: { x: 100, y: 200 }, dash: true },
        { id: "dashed-arrow", kind: "arrow", from: { x: 200, y: 200 }, to: { x: 300, y: 200 }, dash: true, toHead: "triangle" },
        { id: "both", kind: "arrow", from: { x: 0, y: 240 }, to: { x: 100, y: 240 }, fromHead: "diamond" },
      ]),
    )
    expect(image.svg).toMatch(/<line x1="0" y1="0" x2="100" y2="0"[^>]*\/><polyline data-arrowhead="to-arrow" data-head="arrow" points="91,4 100,0 91,-4"[^>]*fill="none"/)
    expect(image.svg).toMatch(/<line x1="0" y1="40" x2="88" y2="40"[^>]*\/><polygon data-arrowhead="to-triangle" data-head="triangle" points="100,40 88,35 88,45" stroke="#292430" stroke-width="1.25" fill="#fffefd"/)
    expect(image.svg).toMatch(/<line x1="0" y1="80" x2="84" y2="80"[^>]*\/><polygon data-arrowhead="to-diamond" data-head="diamond" points="100,80 92,75 84,80 92,85" stroke="#292430"[^>]*fill="#fffefd"/)
    expect(image.svg).toMatch(/<line x1="0" y1="120" x2="84" y2="120"[^>]*\/><polygon data-arrowhead="to-filled-diamond" data-head="filled-diamond" points="100,120 92,115 84,120 92,125" stroke="#292430"[^>]*fill="#292430"/)
    expect(image.svg).toMatch(/<line x1="200" y1="0" x2="300" y2="0"[^>]*\/><polyline data-arrowtail="from-arrow" data-head="arrow" points="209,-4 200,0 209,4"[^>]*stroke="#a64743"/)
    expect(image.svg).toMatch(/<line x1="212" y1="40" x2="300" y2="40"[^>]*\/><polygon data-arrowtail="from-triangle"[^>]*points="200,40 212,45 212,35" stroke="#a64743"[^>]*fill="#fffefd"/)
    expect(image.svg).toMatch(/<line x1="216" y1="80" x2="300" y2="80"[^>]*\/><polygon data-arrowtail="from-diamond"/)
    expect(image.svg).toMatch(/<polygon data-arrowtail="from-filled-diamond"[^>]*stroke="#a64743"[^>]*fill="#a64743"/)
    for (const head of heads) expect(image.svg).not.toContain(`data-arrowhead="from-${head}"`)
    expect(image.svg).toMatch(/<line x1="0" y1="200" x2="100" y2="200"[^>]*stroke-dasharray="7.5 5"\/>/)
    expect(image.svg).toMatch(/<line x1="200" y1="200" x2="288" y2="200"[^>]*stroke-dasharray="7.5 5"\/><polygon data-arrowhead="dashed-arrow"(?:(?!dasharray)[^>])*\/>/)
    expect(image.svg).toMatch(/<line x1="16" y1="240" x2="100" y2="240"[^>]*\/><polyline data-arrowhead="both" data-head="arrow"[^>]*\/><polygon data-arrowtail="both" data-head="diamond"/)
  })

  test("a named colour inks the stroke and the label; text size and bold reach the image", () => {
    const image = svgOf(
      board([
        { id: "a", kind: "rect", x: 0, y: 0, w: 40, h: 20, text: "go", color: "accent" },
        { id: "t", kind: "text", x: 0, y: 60, text: "Title", size: "l", bold: true, color: "brick" },
        { id: "n", kind: "text", x: 0, y: 90, text: "note" },
      ]),
    )
    expect(image.svg).toContain('stroke="#7a5c92"')
    expect(image.svg).toContain('fill="#7a5c92">go<')
    expect(image.svg).toMatch(/font-size="24" font-weight="600" fill="#a64743">Title</)
    expect(image.svg).toMatch(/font-size="12" fill="#292430">note</)
  })

  test("the image draws every colour, and the selection, in the board's light palette (BD-40)", () => {
    const image = svgOf(
      board(
        [
          ...BOARD_COLORS.map((color, index) => ({ id: color, kind: "rect" as const, x: index * 60, y: 0, w: 40, h: 20, color })),
          { id: "held", kind: "rect", x: 0, y: 60, w: 40, h: 20, color: "accent" },
        ],
        ["held"],
      ),
    )
    for (const [index, color] of BOARD_COLORS.entries()) {
      expect(image.svg).toMatch(new RegExp(`<rect x="${index * 60}" y="0"[^>]*stroke="${BOARD_PALETTE.light[color]}"`))
    }
    expect(image.svg).toMatch(new RegExp(`<rect x="0" y="60"[^>]*stroke="${BOARD_SELECTION}"`))
  })

  test("wraps a box's prose at word boundaries in the image form too", () => {
    const prose = "why this changed and what happens next"
    const image = svgOf(
      board([{ id: "why", kind: "rect", x: 0, y: 0, w: 100, h: 80, text: prose }]),
    )
    const lines = Array.from(image.svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g), ([, line]) => line)

    expect(lines.length).toBeGreaterThan(1)
    expect(lines.join("")).toBe(prose)
  })

  test("linked authored titles export at the same top-left title coordinates with whitespace", () => {
    const image = svgOf(board([{ id: "linked", kind: "rect", x: 20, y: 30, w: 180, h: 100, text: "  one  two\nthree", link: { session: "worker" } }]))
    expect(image.svg).toContain('<text x="30" y="46.8" text-anchor="start" xml:space="preserve"')
    expect(image.svg).toContain('font-size="12.5" font-weight="600" fill="#292430">  one  two</text>')
    expect(image.svg).toContain('>three</text>')
  })

  test("a dangling or self-anchored arrow draws nothing; an empty board is a blank sheet", () => {
    const image = svgOf(
      board([
        { id: "a", kind: "rect", x: 0, y: 0, w: 10, h: 10 },
        { id: "x", kind: "arrow", from: "a", to: "gone" },
        { id: "y", kind: "arrow", from: "y", to: "a" },
      ]),
    )
    expect(image.svg).not.toContain("<line")
    const blank = svgOf(board([]))
    expect(blank.width).toBe(160)
    expect(blank.height).toBe(90)
    expect(blank.svg).toContain("viewBox=\"0 0 160 90\"")
  })

  test("a long path is fitted from its head so the filename and range stay on the card, and differ between cards", () => {
    const prefix = "apps/daemon/src/conversations/resources/persistent/source-capture/".repeat(2)
    const card = (id: string, path: string, from: number, to: number, h = 120) => ({
      id,
      kind: "file" as const,
      x: 0,
      y: 0,
      w: 320,
      h,
      source: { machine: "devbox", root: "tend", path },
      range: { from, to },
    })
    const first = svgOf(board([card("e1", `${prefix}first-file.ts`, 12, 20)]))
    const second = svgOf(board([card("e2", `${prefix}second-file.ts`, 88, 99)]))
    expect(first.svg).toContain("first-file.ts  lines 12–20</text>")
    expect(second.svg).toContain("second-file.ts  lines 88–99</text>")
    expect(first.svg).not.toBe(second.svg)
    const texts = [...first.svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((match) => match[1]!)
    expect(texts).toHaveLength(2)
    for (const line of texts) expect(line.length * BOARD_LABEL_CHAR_PX).toBeLessThanOrEqual(320)
    expect(texts[1]!.startsWith("…")).toBe(true)
    expect(texts[1]!.endsWith("source-capture")).toBe(true)
    expect(first.width).toBe(320 + 48)
    const short = svgOf(board([card("e3", `${prefix}first-file.ts`, 12, 20, 24)]))
    expect([...short.svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((match) => match[1]!)).toEqual(["first-file.ts  lines 12–20"])
    const narrow = svgOf(board([{ ...card("e4", "a-very-long-file-name-indeed.ts", 1, 2), w: 90 }]))
    const [narrowHead] = [...narrow.svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((match) => match[1]!)
    expect(narrowHead!.startsWith("…")).toBe(true)
    expect(narrowHead!.endsWith("lines 1–2")).toBe(true)
  })
})

describe("a Mermaid diagram in the image", () => {
  const texts = (svg: string) => [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((match) => match[1]!)
  const sequence = "---\ntitle: The patch flow\n---\nsequenceDiagram\n  Agent->>Daemon: board.patch\n  Daemon-->>Agent: revision\n"
  const diagrams = [
    { id: "seq", kind: "mermaid" as const, x: 0, y: 0, w: 640, h: 400, source: sequence },
    { id: "pie", kind: "mermaid" as const, x: 700, y: 0, w: 320, h: 200, source: "pie title Pets & <friends>\n  \"Dogs\" : 386\n" },
    { id: "odd", kind: "mermaid" as const, x: 0, y: 460, w: 300, h: 120, source: "notADiagram\n  whatever\n" },
  ]

  test("three diagrams draw as their own boxes, each naming its type, its title and board.read", () => {
    const image = svgOf(board(diagrams))
    expect(image.svg).toMatch(/<rect x="0" y="0" width="640" height="400" rx="2" stroke="#292430"[^>]*stroke-dasharray="6 4"\/>/)
    expect(image.svg).toMatch(/<rect x="700" y="0" width="320" height="200"[^>]*stroke-dasharray/)
    expect(image.svg).toMatch(/<rect x="0" y="460" width="300" height="120"[^>]*stroke-dasharray/)
    expect(texts(image.svg)).toEqual([
      "Mermaid sequenceDiagram", "The patch flow", "read its source with board.read",
      "Mermaid pie", "Pets &amp; &lt;friends&gt;", "read its source with board.read",
      "Mermaid diagram", "read its source with board.read",
    ])
    expect(image.svg).not.toContain("board.patch</text>")
    expect(image.svg).not.toContain("Agent")
    expect(image.svg).not.toContain("386")
    expect(image.width).toBe(1020 + 48)
    expect(image.height).toBe(580 + 48)
  })

  test("the image is the same whether the source draws, is broken, or no screen has drawn it", () => {
    const broken = `${sequence}  this line is not Mermaid ->>>\n`
    const valid = svgOf(board([diagrams[0]!]))
    expect(svgOf(board([{ ...diagrams[0]!, source: broken }]))).toEqual(valid)
    expect(svgOf(board([{ ...diagrams[0]! }]))).toEqual(valid)
  })

  test("its lines are cut to the box, and a short box keeps the type first", () => {
    const long = { id: "long", kind: "mermaid" as const, x: 0, y: 0, w: 120, h: 30, source: "---\ntitle: A title far too long for this box\n---\nstateDiagram-v2\n  [*] --> A\n" }
    const lines = texts(svgOf(board([long])).svg)
    expect(lines).toHaveLength(2)
    expect(lines[0]!.endsWith("…")).toBe(true)
    expect(lines[0]!.startsWith("Mermaid st")).toBe(true)
    expect(lines[1]!.startsWith("A title")).toBe(true)
    for (const line of lines) expect([...line].length * BOARD_LABEL_CHAR_PX).toBeLessThanOrEqual(120)
    const tiny = texts(svgOf(board([{ ...long, h: 10 }])).svg)
    expect(tiny).toEqual([lines[0]!])
  })

  test("an arrow lands on its edge, a link prints beneath it, and a selection inks it in the selection's colour", () => {
    const image = svgOf(board([
      { id: "a", kind: "rect", x: 900, y: 180, w: 100, h: 40 },
      { ...diagrams[0]!, link: { session: "sess-w" } },
      { id: "a-seq", kind: "arrow", from: "a", to: "seq" },
    ], ["seq"]))
    expect(image.svg).toContain("<line x1=\"900\" y1=\"200\" x2=\"640\" y2=\"200\"")
    expect(image.svg).toContain("⇢ sess-w")
    expect(image.svg).toMatch(/<rect x="0" y="0" width="640" height="400" rx="2" stroke="#0a87b8"/)
  })
})

test("a square rect draws square corners in the image; any other rect keeps its round ones", () => {
  const image = svgOf(board([
    { id: "a", kind: "rect", x: 0, y: 0, w: 100, h: 40, corners: "square" },
    { id: "b", kind: "rect", x: 100, y: 0, w: 100, h: 40 },
  ]))
  expect(image.svg).toContain('<rect x="0" y="0" width="100" height="40" rx="0"')
  expect(image.svg).toContain('<rect x="100" y="0" width="100" height="40" rx="2"')
})

test("a washed rect wears its colour as a faint fill and in its words, its outline in ink; an unwashed one stays hollow in its colour", () => {
  const image = svgOf(board([
    { id: "a", kind: "rect", x: 0, y: 0, w: 100, h: 40, text: "open", color: "amber", fill: "wash" },
    { id: "b", kind: "rect", x: 100, y: 0, w: 100, h: 40, text: "fixed", color: "green" },
  ]))
  const { ink, amber, green } = BOARD_PALETTE.light
  expect(image.svg).toContain(`<rect x="0" y="0" width="100" height="40" rx="2" stroke="${ink}" stroke-width="1.25" fill="${amber}" fill-opacity="${BOARD_WASH_OPACITY}"/>`)
  expect(image.svg).toMatch(new RegExp(`fill="${amber}">open</text>`))
  expect(image.svg).toContain(`<rect x="100" y="0" width="100" height="40" rx="2" stroke="${green}" stroke-width="1.25" fill="none"/>`)
})

test("the canvas and the image place every edge label at the same rect, over the paper", () => {
  const dir = join(import.meta.dir, "drawing-scorecard-fixtures")
  const at = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1))
  let labels = 0
  for (const file of readdirSync(dir).filter((name) => name.endsWith(".json"))) {
    const drawn = JSON.parse(readFileSync(join(dir, file), "utf8")) as BoardRecord
    const byId = new Map(drawn.shapes.map((shape) => [shape.id, shape]))
    const canvas = drawn.shapes.flatMap((shape) => {
      if ((shape.kind !== "arrow" && shape.kind !== "line") || !shape.text) return []
      const route = boardArrowRoute(shape, byId)!
      const label = boardArrowLabel(shape, routeMidpoint(route), [...byId.values()])
      const top = label.y - ((label.lines.length - 1) * BOARD_TEXT_LINE_OF(12)) / 2
      return label.lines.map((line, index) => ({ x: at(label.x), y: at(top + index * BOARD_TEXT_LINE_OF(12)), line, width: label.width }))
    })
    const image = [...svgOf(drawn).svg.matchAll(/<text x="([^"]*)" y="([^"]*)"[^>]*stroke="#fffefd"[^>]*>([^<]*)<\/text>/g)]
      .map((match) => ({ x: match[1]!, y: match[2]!, line: match[3]! }))
    expect({ file, image }).toEqual({ file, image: canvas.map(({ x, y, line }) => ({ x, y, line })) })
    for (const { line, width } of canvas) expect(line.length * BOARD_LABEL_CHAR_PX).toBeLessThanOrEqual(width)
    labels += canvas.length
  }
  expect(labels).toBeGreaterThan(20)
})

test("an opt-in ER relationship label survives storage and the image keeps it beside the line", () => {
  const line = { id: "relation", kind: "line" as const, from: { x: 0, y: 100 }, to: { x: 240, y: 100 }, text: "1 places 0..*", labelBeside: true as const }
  const stored = JSON.parse(JSON.stringify(board([line]))) as BoardRecord
  const route = boardArrowRoute(line, new Map([[line.id, line]]))!
  const label = boardArrowLabel(line, routeMidpoint(route), stored.shapes)
  expect(Math.abs(label.y - 100)).toBeGreaterThan(label.height / 2)
  const svg = svgOf(stored).svg
  const printed = /<text x="([^"]+)" y="([^"]+)"[^>]*stroke="#fffefd"[^>]*>1 places 0\.\.\*<\/text>/.exec(svg)
  expect(printed).not.toBeNull()
  expect(Number(printed![1])).toBe(label.x)
  expect(Number(printed![2])).toBe(label.y)
})

describe("a page in the image", () => {
  const grooming = '<h1 id="t">Sprint grooming</h1><p>Fireflies caught three of five items.</p><table><tr><th>Item</th><th>Owner</th></tr><tr id="row-1"><td>Telemetry</td><td>Tiago</td></tr></table>'
  const page = { id: "doc", kind: "html" as const, x: 0, y: 0, w: 400, h: 300, html: grooming }
  const ring = { id: "ring", kind: "ellipse" as const, x: -4, y: -4, w: 360, h: 30, anchor: { page: "doc", element: "row-1" }, placement: { x: 24, y: 120, scale: 1 } }

  test("with no app holding the board, it is its own text laid out in its box — headings, paragraphs and a table's cells — under a stamp saying it is text only", () => {
    const image = boardToSvg(board([page]), () => ({ kind: "text", blocks: [
      { kind: "heading", level: 1, text: "Sprint grooming", id: "t" },
      { kind: "paragraph", text: "Fireflies caught three of five items.", id: null },
      { kind: "table", id: null, rows: [
        { id: null, cells: [{ text: "Item", head: true }, { text: "Owner", head: true }] },
        { id: "row-1", cells: [{ text: "Telemetry", head: false }, { text: "Tiago", head: false }] },
      ] },
    ] }))
    for (const words of ["Sprint grooming", "Fireflies caught three of five items.", "Item", "Owner", "Telemetry", "Tiago"]) expect(image.svg).toContain(`>${words}</text>`)
    expect(image.svg).toContain(`>doc · ${PAGE_FACE_STAMP.text}</text>`)
    expect(image.svg).not.toContain("view on board")
    const xs = [...image.svg.matchAll(/<text x="([^"]+)"[^>]*>(?:Item|Owner|Telemetry|Tiago)<\/text>/g)].map((match) => Number(match[1]))
    expect(xs.every((x) => x > 0 && x < 400)).toBe(true)
    expect(new Set(xs).size).toBe(2)
  })

  test("a page whose text face holds no blocks draws its outline — title and headings — under a stamp saying it could not be drawn as text", () => {
    const pictured = { ...page, html: '<!-- <h1>Hidden</h1> --><script>"<h1>Hidden</h1>"</script><title>Grooming</title><h1>Sprint grooming</h1><svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg><h2>Owners</h2>' }
    const image = boardToSvg(board([pictured]), () => ({ kind: "text", blocks: [] }))
    for (const words of ["Grooming", "Sprint grooming", "Owners"]) expect(image.svg).toContain(`>${words}</text>`)
    expect(image.svg).not.toContain("Hidden")
    expect(image.svg).toContain(`>doc · ${PAGE_FACE_STAMP.empty}</text>`)
    expect(pageDrawnOf({ kind: "text", blocks: [] })).toBe("empty")
  })

  test("a capture with no size draws the page's outline, not an empty image", () => {
    const image = boardToSvg(board([page]), () => ({ kind: "captured", png: "", width: 0, height: 0 }))
    expect(image.svg).toContain(">Sprint grooming</text>")
    expect(image.svg).not.toContain("<image")
    expect(image.svg).toContain(`>doc · ${PAGE_FACE_STAMP.empty}</text>`)
    expect(pageDrawnOf({ kind: "captured", png: "", width: 0, height: 0 })).toBe("empty")
  })

  test("a long paragraph wraps inside the page's width at the board's text measure", () => {
    const words = Array.from({ length: 60 }, (_, index) => `word${index}`).join(" ")
    const image = boardToSvg(board([page]), () => ({ kind: "text", blocks: [{ kind: "paragraph", text: words, id: null }] }))
    const lines = [...image.svg.matchAll(/<text [^>]*font-size="13"[^>]*>([^<]+)<\/text>/g)].map((match) => match[1]!)
    expect(lines.length).toBeGreaterThan(3)
    expect(lines.map((line) => line.trim()).join(" ")).toBe(words)
    for (const line of lines) expect(line.trimEnd().length * BOARD_LABEL_CHAR_PX * 13 / 12).toBeLessThanOrEqual(400 - 48)
  })

  test("drawings pinned to a text-only page stand where the app last measured their element, and its block waits for them", () => {
    const image = boardToSvg(board([page, ring]), () => ({ kind: "text", blocks: [{ kind: "paragraph", text: "Telemetry", id: "row-1" }] }))
    expect(image.svg).toContain('<ellipse cx="200" cy="131"')
    const row = /<text x="[^"]+" y="([^"]+)"[^>]*>Telemetry<\/text>/.exec(image.svg)
    expect(Number(row![1])).toBeGreaterThanOrEqual(120)
  })

  test("an app's capture is the page as that app shows it, under a stamp saying so, and the drawings pinned to it are in the capture, not drawn again", () => {
    const image = boardToSvg(board([page, ring]), () => ({ kind: "captured", png: "iVBORw0KGgo=", width: 800, height: 400 }))
    expect(image.svg).toContain('<image x="0" y="0" width="400" height="200" preserveAspectRatio="none" href="data:image/png;base64,iVBORw0KGgo="/>')
    expect(image.svg).toContain(`>doc · ${PAGE_FACE_STAMP.captured}</text>`)
    expect(image.svg).not.toContain("<ellipse")
  })

  test("a text stand-in draws at the page's stored size: a short body still fills its stored height, and a long one is cut at it with a closing ellipsis", () => {
    const tall = { ...page, h: 701 }
    const short = boardToSvg(board([tall]), () => ({ kind: "text", blocks: [{ kind: "paragraph", text: "Telemetry", id: null }] }))
    expect(short.svg).toContain('<rect x="0" y="0" width="400" height="701" fill="')
    expect(short.svg).toContain('<clipPath id="page-doc"><rect x="0" y="0" width="400" height="701"/>')
    expect(short.svg).not.toContain(">…</text>")

    const words = Array.from({ length: 600 }, (_, index) => `word${index}`).join(" ")
    const cut = boardToSvg(board([{ ...page, h: 386 }]), () => ({ kind: "text", blocks: [{ kind: "paragraph", text: words, id: null }] }))
    expect(cut.svg).toContain('<rect x="0" y="0" width="400" height="386" fill="')
    expect(cut.svg).toMatch(/<clipPath id="page-doc"><rect x="0" y="0" width="400" height="(\d+(?:\.\d+)?)"\/>/)
    const clipped = Number(/<clipPath id="page-doc"><rect x="0" y="0" width="400" height="([^"]+)"/.exec(cut.svg)![1])
    expect(clipped).toBeLessThan(386)
    const ellipsis = /<text x="[^"]+" y="([^"]+)"[^>]*>…<\/text>/.exec(cut.svg)
    expect(Number(ellipsis![1])).toBeGreaterThan(clipped)
    expect(Number(ellipsis![1])).toBeLessThan(386)
    expect(cut.height).toBeLessThan(386 + 200)
  })

  test("a drawing pinned into a text stand-in's figure stands at its stored placement, not on the page's title; without one it stands where the text layout reserves", () => {
    const figure = { kind: "text" as const, blocks: [
      { kind: "heading" as const, level: 1 as const, text: "Merge queue", id: null },
      { kind: "figure" as const, id: "mq-fig" },
    ] }
    const placed = { id: "box", kind: "rect" as const, x: 10, y: 10, w: 100, h: 40, anchor: { page: "doc", element: "mq-fig" }, placement: { x: 24, y: 180, scale: 1 } }
    const image = boardToSvg(board([page, placed]), () => figure)
    expect(image.svg).toContain('<rect x="34" y="190" width="100" height="40"')
    const title = /<text x="[^"]+" y="([^"]+)"[^>]*>Merge queue<\/text>/.exec(image.svg)
    expect(Number(title![1])).toBeLessThan(180)

    const { placement: _, ...unplaced } = placed
    const reserved = boardToSvg(board([page, unplaced]), () => figure)
    expect(reserved.svg).toContain('<rect x="10" y="10" width="100" height="40"')
  })

  test("a captured page draws at the capture's height, not its stored one", () => {
    const image = boardToSvg(board([{ ...page, h: 701 }]), () => ({ kind: "captured", png: "iVBORw0KGgo=", width: 800, height: 400 }))
    expect(image.svg).toContain('<rect x="0" y="0" width="400" height="200" fill="')
    expect(image.svg).toContain('<image x="0" y="0" width="400" height="200"')
  })

  test("a drawing pinned to a captured page that reaches past the page's box is drawn, since the capture holds only what is inside it", () => {
    const overhang = { ...ring, id: "overhang", placement: { x: 24, y: 190, scale: 1 } }
    const image = boardToSvg(board([page, ring, overhang]), () => ({ kind: "captured", png: "iVBORw0KGgo=", width: 800, height: 400 }))
    expect([...image.svg.matchAll(/<ellipse cx="200" cy="([^"]+)"/g)].map((match) => Number(match[1]))).toEqual([201])
  })
})
