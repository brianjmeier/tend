import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

import { boardDrawingBounds } from "./board-fit"
import {
  BOARD_MAX_MERMAID_CHARS,
  BOARD_SHAPE_KINDS,
  boardArrowEnds,
  boardArrowRoute,
  cloneBoardShape,
  decodeBoard,
  decodeBoardShape,
  segmentEntersRect,
  type BoardShape,
} from "./board-geometry"
import { boardShapeBounds } from "./board-layout"
import { routeBoard } from "./board-route"
import {
  MERMAID_HEADER_KEYWORDS,
  cleanMermaidSvg,
  fitDiagram,
  mermaidDigest,
  mermaidHeader,
  mermaidLabel,
} from "./board-mermaid"

/**
 * A Mermaid diagram on a board, from the outside: the shape is bounded text
 * the board keeps exactly as given, the label names only the header keyword
 * and the title, and the SVG a screen draws from it is cleaned before any
 * of it reaches a page. Nothing here knows what a sequence diagram is.
 */

const refuse = (detail: string): never => {
  throw new Error(detail)
}

type TypeRow = {
  row: number
  keyword: string
  id: string
  fixture: string
  board: "native" | "diagram" | "refused"
  title: string | null
  from: string
}

const fixtures = join(import.meta.dir, "board-mermaid-fixtures")
const mermaidTypeRows: readonly TypeRow[] = JSON.parse(readFileSync(join(fixtures, "types.json"), "utf8"))
const sourceOf = (row: TypeRow): string => readFileSync(join(fixtures, row.fixture), "utf8")

const diagram = (source: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: "d",
  kind: "mermaid",
  x: 10,
  y: 20,
  w: 640,
  h: 400,
  source,
  ...extra,
})

describe("the type table", () => {
  test("holds the 37 ids Mermaid 12.0.0 registers, plus ZenUML, one fixture each", () => {
    const ids = mermaidTypeRows.map((row) => row.id)
    expect(new Set(ids).size).toBe(38)
    expect(ids.filter((id) => id !== "zenuml")).toHaveLength(37)
    expect(mermaidTypeRows.find((row) => row.id === "zenuml")?.board).toBe("refused")
    expect(new Set(mermaidTypeRows.map((row) => row.fixture)).size).toBe(38)
    for (const row of mermaidTypeRows) expect(MERMAID_HEADER_KEYWORDS).toContain(row.keyword)
  })

  for (const row of mermaidTypeRows) {
    test(`row ${row.row}, ${row.id}: labelled by its keyword and title, and kept whole by the board`, () => {
      const source = sourceOf(row)
      const label = mermaidLabel(source)
      expect(label.type).toBe(row.keyword)
      expect(label.title).toBe(row.title ?? undefined)
      expect(label.text).toBe(`Mermaid ${row.keyword}`)

      const decoded = decodeBoardShape(diagram(source), "shape", refuse)
      expect(decoded).toEqual(diagram(source) as BoardShape)
      if (decoded.kind !== "mermaid") throw new Error("expected a diagram")
      expect(decoded.source).toBe(source)
      const cloned = cloneBoardShape(decoded)
      expect(cloned).toEqual(decoded)
      expect(cloned).not.toBe(decoded)
      expect(boardShapeBounds(decoded)).toEqual({ x0: 10, y0: 20, x1: 650, y1: 420 })
    })
  }
})

describe("the diagram shape", () => {
  test("is a kind of its own", () => {
    expect(BOARD_SHAPE_KINDS).toContain("mermaid")
    expect(BOARD_MAX_MERMAID_CHARS).toBe(50_000)
  })

  test("keeps its source byte for byte: CRLF, tabs, trailing spaces, a BOM, nothing trimmed", () => {
    const source = "\uFEFF---\r\ntitle: CRLF \r\n---\r\n%% a comment\r\nsequenceDiagram\r\n\tA->>B: hi   \r\n\r\n"
    const decoded = decodeBoardShape(diagram(source), "shape", refuse)
    expect(decoded.kind === "mermaid" ? decoded.source : undefined).toBe(source)
  })

  test("takes exactly 50,000 characters and refuses one more, an empty source and a non-string", () => {
    const most = "x".repeat(BOARD_MAX_MERMAID_CHARS)
    expect(decodeBoardShape(diagram(most), "shape", refuse)).toMatchObject({ source: most })
    expect(() => decodeBoardShape(diagram(`${most}x`), "shape", refuse)).toThrow(
      "shape.source must be at most 50000 characters",
    )
    expect(() => decodeBoardShape(diagram(""), "shape", refuse)).toThrow("shape.source must not be empty")
    expect(() => decodeBoardShape(diagram(12 as unknown as string), "shape", refuse)).toThrow(
      "shape.source must be a string",
    )
  })

  test("refuses a colour, since Mermaid draws its own, and any key it does not know", () => {
    expect(() => decodeBoardShape(diagram("pie", { color: "accent" }), "shape", refuse)).toThrow('"color"')
    expect(() => decodeBoardShape(diagram("pie", { text: "a label" }), "shape", refuse)).toThrow('"text"')
    expect(() => decodeBoardShape(diagram("pie", { rendition: "<svg/>" }), "shape", refuse)).toThrow('"rendition"')
  })

  test("refuses a size that is not above zero, or not finite; other boxes still take zero", () => {
    for (const [field, value] of [["w", 0], ["h", -1], ["w", -0.5], ["h", 0], ["w", Number.NaN], ["h", Number.POSITIVE_INFINITY]] as const) {
      expect(() => decodeBoardShape(diagram("pie", { [field]: value }), "shape", refuse)).toThrow(`shape.${field}`)
    }
    expect(decodeBoardShape({ id: "r", kind: "rect", x: 0, y: 0, w: 0, h: 0 }, "shape", refuse)).toMatchObject({ w: 0 })
    expect(() => decodeBoardShape(diagram("pie", { x: Number.NaN }), "shape", refuse)).toThrow("shape.x")
  })

  test("may stand for a session, as the spec's wire has it", () => {
    const linked = decodeBoardShape(diagram("pie", { link: { session: "s-1" } }), "shape", refuse)
    expect(linked).toMatchObject({ link: { session: "s-1" } })
    const cloned = cloneBoardShape(linked)
    expect(cloned.link).toEqual({ session: "s-1" })
    expect(cloned.link).not.toBe(linked.link)
  })

  test("is a box to the drawing's extent and to the arrows that bind to it", () => {
    const shapes = [
      decodeBoardShape(diagram("pie"), "shape", refuse),
      { id: "r", kind: "rect", x: 900, y: 200, w: 100, h: 40 },
      { id: "a", kind: "arrow", from: "r", to: "d" },
    ] as BoardShape[]
    expect(boardDrawingBounds(shapes.slice(0, 1))).toEqual({ x: 10, y: 20, w: 640, h: 400 })
    const byId = new Map(shapes.map((shape) => [shape.id, shape]))
    /* The arrow meets the diagram's right side, as it would a rect's. */
    expect(boardArrowEnds(shapes[2] as Extract<BoardShape, { kind: "arrow" }>, byId)?.to.x).toBe(650)
    const board = decodeBoard({ revision: 1, shapes }, "board", refuse)
    expect(board.shapes[0]).toEqual(shapes[0]!)
  })
})

test("an automatic arrow routes around a diagram in its way, as around a box", () => {
  const shapes = [
    { id: "a", kind: "rect", x: 0, y: 200, w: 100, h: 40 },
    { id: "b", kind: "rect", x: 1000, y: 200, w: 100, h: 40 },
    { id: "d", kind: "mermaid", x: 300, y: 100, w: 400, h: 240, source: "pie\n" },
    { id: "ab", kind: "arrow", from: "a", to: "b", route: "auto" },
  ] as BoardShape[]
  const routed = routeBoard({ revision: 1, shapes })
  const arrow = routed.shapes[3] as Extract<BoardShape, { kind: "arrow" }>
  expect(arrow.points?.length ?? 0).toBeGreaterThan(0)
  const route = boardArrowRoute(arrow, new Map(routed.shapes.map((shape) => [shape.id, shape])))!
  for (let index = 1; index < route.length; index += 1) {
    expect(segmentEntersRect(route[index - 1]!, route[index]!, { x0: 300, y0: 100, x1: 700, y1: 340 })).toBe(false)
  }
})

describe("mermaidHeader and mermaidLabel", () => {
  test("read past a BOM, front matter, directives, comments and blank lines to the header", () => {
    const source = [
      "\uFEFF---",
      "config:",
      "  theme: forest",
      "title: \"Orders\"",
      "---",
      "",
      "%%{init: {",
      "  \"theme\": \"dark\"",
      "}}%%",
      "%% a comment",
      "   ",
      "  erDiagram",
      "    CUSTOMER ||--o{ ORDER : places",
    ].join("\n")
    expect(mermaidHeader(source)).toEqual({ keyword: "erDiagram", title: "Orders" })
    expect(mermaidLabel(source)).toEqual({ type: "erDiagram", title: "Orders", text: "Mermaid erDiagram" })
  })

  test("reads CRLF and CR line ends, and a directive on one line", () => {
    expect(mermaidHeader("%%{init: {'theme':'base'}}%%\r\ngantt\r\n  title Plan\r\n")).toEqual({ keyword: "gantt", title: "Plan" })
    expect(mermaidHeader("%% note\rjourney\r  title Day\r")).toEqual({ keyword: "journey", title: "Day" })
  })

  test("takes the title from front matter first, then the header line, then a title statement", () => {
    expect(mermaidHeader("---\ntitle: 'From front'\n---\npie title From header\n")).toMatchObject({ title: "From front" })
    expect(mermaidHeader("pie title From header\n  title From body\n")).toMatchObject({ title: "From header" })
    expect(mermaidHeader("pie showData\n  %% title not this one\n  title \"From body\"\n")).toMatchObject({ keyword: "pie", title: "From body" })
    expect(mermaidHeader("sequenceDiagram\n  A->>B: hi\n")).toEqual({ keyword: "sequenceDiagram" })
    /* An indented title under front matter is some other key's. */
    expect(mermaidHeader("---\nconfig:\n  title: nested\n---\nmindmap\n  root\n")).toEqual({ keyword: "mindmap" })
  })

  test("names a header it does not know as a diagram, and interprets nothing else", () => {
    expect(mermaidLabel("notADiagram\n  title Kept\n")).toEqual({ title: "Kept", text: "Mermaid diagram" })
    expect(mermaidLabel("")).toEqual({ text: "Mermaid diagram" })
    expect(mermaidLabel("%% only a comment\n\n")).toEqual({ text: "Mermaid diagram" })
    /* Front matter that never closes is not front matter. */
    expect(mermaidLabel("---\ntitle: open\nsequenceDiagram\n")).toEqual({ text: "Mermaid diagram" })
    /* The keyword is Mermaid's exact spelling. */
    expect(mermaidLabel("SequenceDiagram\n").type).toBeUndefined()
    expect(mermaidLabel("graph TD;A-->B").type).toBe("graph")
    expect(mermaidLabel("zenuml\n  title Demo\n")).toEqual({ type: "zenuml", title: "Demo", text: "Mermaid zenuml" })
  })
})

describe("cleanMermaidSvg", () => {
  const id = "tend-mmd-d-0123abcd"
  const clean = (svg: string) => cleanMermaidSvg(svg, id)

  test("keeps an ordinary drawing as it was, entities and all", () => {
    const svg = `<svg id="${id}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><g class="node"><rect x="1" y="1" width="8" height="8"></rect><text x="2" y="5">A &amp; B &lt;ok&gt;</text></g><path d="M0 0L1 1"/></svg>`
    expect(clean(svg)).toBe(svg)
  })

  test("removes scripts, frames, embeds, objects and animations, with everything inside them", () => {
    const out = clean(
      `<svg id="${id}"><script>alert(1)</script><SCRIPT type="x">alert(2)</SCRIPT><iframe src="https://x"><p>in</p></iframe>` +
        `<embed src="x.swf"/><object data="x"><param name="a"/></object>` +
        `<rect><set attributeName="href" to="javascript:alert(3)"/><animate attributeName="x" values="0;1"></animate><animateTransform type="rotate"/><animateMotion path="M0 0"/></rect></svg>`,
    )
    expect(out).toBe(`<svg id="${id}"><rect></rect></svg>`)
  })

  test("drops every event handler, in any case", () => {
    const out = clean(`<svg id="${id}" onload="alert(1)"><g OnClick="x()" onmouseover='y()' class="n"><rect onfocusin="z"/></g></svg>`)
    expect(out).toBe(`<svg id="${id}"><g class="n"><rect/></g></svg>`)
  })

  test("unwraps a link, keeping what it held, and keeps only fragment and raster data references", () => {
    const out = clean(
      `<svg id="${id}"><a href="javascript:alert(1)"><text>click</text></a><a xlink:href="https://evil.example"><rect/></a>` +
        `<use href="#marker"/><use xlink:href="https://x/sprite.svg#a"/>` +
        `<image href="data:image/png;base64,AAAA"/><image href="data:image/svg+xml;base64,PHN2Zy8+"/><image src=" javascript:alert(2)"/><image href="//evil.example/x.png"/></svg>`,
    )
    expect(out).toBe(
      `<svg id="${id}"><text>click</text><rect/><use href="#marker"/><use/><image href="data:image/png;base64,AAAA"/><image/><image/><image/></svg>`,
    )
  })

  test("turns a foreignObject into SVG text of its words, so no HTML reaches the page", () => {
    const out = clean(
      `<svg id="${id}"><foreignObject x="4" y="6" width="20" height="10"><div xmlns="http://www.w3.org/1999/xhtml"><span>Hello <b>there</b></span><br><img src=x onerror="alert(1)"><foreignObject>inner</foreignObject></div></foreignObject><rect/></svg>`,
    )
    expect(out).toBe(`<svg id="${id}"><text x="4" y="11" dominant-baseline="middle">Hello there inner</text><rect/></svg>`)
  })

  test("keeps only the style rules scoped to this render, with no import, font or outside url", () => {
    const style =
      `@import url("https://evil.example/x.css");` +
      `#${id}{font-family:sans;fill:#333;}` +
      `#${id} .node rect,#${id} .node circle{fill:url(#grad);stroke:url(https://evil.example/p.png);stroke-width:1px}` +
      `.node{fill:red}` +
      `body{display:none}` +
      `#${id}, body{color:red}` +
      `#${id}x .n{fill:blue}` +
      `@font-face{font-family:x;src:url(https://evil.example/f.woff)}` +
      `@keyframes dash{to{stroke-dashoffset:0}}` +
      `@media (min-width: 1px){#${id} .a{fill:green}.b{fill:red}}` +
      `/* #${id} .c{} */` +
      `#${id} .label{background-image:image-set("https://evil.example/i.png" 1x);color:#000}`
    const out = clean(`<svg id="${id}"><style>${style}</style><g/></svg>`)
    expect(out).toBe(
      `<svg id="${id}"><style>` +
        `#${id}{font-family:sans;fill:#333}` +
        `#${id} .node rect,#${id} .node circle{fill:url(#grad);stroke-width:1px}` +
        `@media (min-width: 1px){#${id} .a{fill:green}}` +
        `#${id} .label{color:#000}` +
        `</style><g/></svg>`,
    )
  })

  test("keeps no outside url in a style attribute or a paint", () => {
    const out = clean(`<svg id="${id}"><rect style="fill:url(https://x/y);stroke:#000" fill="url(https://x/z)" stroke="url(#ok)"/></svg>`)
    expect(out).toBe(`<svg id="${id}"><rect style="stroke:#000" stroke="url(#ok)"/></svg>`)
  })

  test("reads a CSS escape as the browser does: u\\72l( is url(, in a rule, a style and a paint", () => {
    const out = clean(
      `<svg id="${id}"><style>#${id} rect{cursor:u\\72l(https://evil.example/a.png),auto}#${id} g{fill:u\\000072 l(#ok)}#${id} .l{background:image\\28 "https://evil.example/i.png")}</style>` +
        `<rect style="cursor:u\\72l(https://evil.example/b.png),auto;fill:#000" fill="u\\72l(https://evil.example/f.svg#p)"/><rect fill="u\\72l(#p)"/></svg>`,
    )
    expect(out).toBe(`<svg id="${id}"><style>#${id} g{fill:u\\000072 l(#ok)}</style><rect style="fill:#000"/><rect fill="u\\72l(#p)"/></svg>`)
  })

  test("drops comments, doctypes and processing instructions, and re-escapes what it keeps", () => {
    const out = clean(
      `<?xml version="1.0"?><!DOCTYPE svg><svg id="${id}"><!-- <script>alert(1)</script> --><text title='say "hi"'>1 &lt; 2 &#x26; &#62; &nbsp;<![CDATA[<b>raw</b>]]></text></svg>`,
    )
    expect(out).toBe(`<svg id="${id}"><text title="say &quot;hi&quot;">1 &lt; 2 &amp; &gt; \u00a0&lt;b&gt;raw&lt;/b&gt;</text></svg>`)
  })

  test("a hostile label never leaves an executable element or attribute behind", () => {
    const hostile = [
      `<svg id="${id}"><g><text><tspan>&lt;script&gt;alert(1)&lt;/script&gt;</tspan></text><img src=x onerror=alert(1)></g></svg>`,
      `<svg id="${id}"><a href="javascript:alert(1)" target="_top"><rect/></a><svg onload=alert(1)><rect/></svg></svg>`,
      `<svg id="${id}"><style>@import 'x.css';</style><script href="data:text/javascript,alert(1)"/></svg>`,
      `<svg id="${id}"><rect/><iframe srcdoc="<script>alert(1)</script>"></iframe></svg>`,
      `<svg id="${id}"><g><p>breakout</p><math><mi xlink:href="javascript:alert(1)">x</mi></math></g></svg>`,
      `<svg id="${id}"></g><rect></svg><script>alert(1)`,
    ]
    for (const svg of hostile) {
      const out = clean(svg)
      expect(out).not.toMatch(/<\s*(script|iframe|embed|object|img|a|math|p)\b/i)
      expect(out).not.toMatch(/\son[a-z]+\s*=/i)
      expect(out).not.toMatch(/javascript:|@import|srcdoc/i)
    }
  })
})

describe("mermaidDigest", () => {
  test("is FNV-1a over the UTF-8 bytes, 64 bits as 16 hex digits", () => {
    expect(mermaidDigest("")).toBe("cbf29ce484222325")
    expect(mermaidDigest("a")).toBe("af63dc4c8601ec8c")
    expect(mermaidDigest("foobar")).toBe("85944171f73967e8")
    expect(mermaidDigest("sequenceDiagram\r\n")).not.toBe(mermaidDigest("sequenceDiagram\n"))
    expect(mermaidDigest("é")).toMatch(/^[0-9a-f]{16}$/)
    expect(mermaidDigest("x".repeat(BOARD_MAX_MERMAID_CHARS))).toMatch(/^[0-9a-f]{16}$/)
  })
})

describe("fitDiagram", () => {
  test("contains the drawing with a 12 px inset, keeps its aspect and centres it", () => {
    const box = { x: 100, y: 50, w: 640, h: 400 }
    const wide = fitDiagram(box, { x: 0, y: 0, w: 1232, h: 188 })
    expect(wide.scale).toBe(0.5)
    expect(wide.dx).toBe(112)
    expect(wide.dy).toBe(50 + (400 - 94) / 2)
    const tall = fitDiagram(box, { x: 0, y: 0, w: 100, h: 752 })
    expect(tall.scale).toBe(0.5)
    expect(tall.dy).toBe(62)
    expect(tall.dx).toBe(100 + (640 - 50) / 2)
  })

  test("grows a small drawing to the box and never crops a large one", () => {
    const box = { x: 0, y: 0, w: 224, h: 124 }
    expect(fitDiagram(box, { x: 0, y: 0, w: 50, h: 25 })).toEqual({ scale: 4, dx: 12, dy: 12 })
    const big = { x: 0, y: 0, w: 10_000, h: 10_000 }
    const fit = fitDiagram(box, big)
    expect(fit.scale * big.w).toBeLessThanOrEqual(box.w - 24)
    expect(fit.scale * big.h).toBeLessThanOrEqual(box.h - 24)
  })

  test("takes the drawing's own origin into account, and an inset of the caller's", () => {
    expect(fitDiagram({ x: 0, y: 0, w: 120, h: 120 }, { x: -50, y: 10, w: 100, h: 100 }, 10)).toEqual({ scale: 1, dx: 60, dy: 0 })
  })

  test("answers a zero scale at the box's centre for an empty drawing or a box smaller than its inset", () => {
    expect(fitDiagram({ x: 0, y: 0, w: 100, h: 60 }, { x: 0, y: 0, w: 0, h: 10 })).toEqual({ scale: 0, dx: 50, dy: 30 })
    expect(fitDiagram({ x: 0, y: 0, w: 20, h: 60 }, { x: 0, y: 0, w: 10, h: 10 })).toEqual({ scale: 0, dx: 10, dy: 30 })
  })
})
