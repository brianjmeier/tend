import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { BASELINE_FILE, FIXTURE_DIR, baselineText, beforeCell, caption, loadCorpus, montageScale, montageSvg, scoreCorpus, table } from "./board-scorecard"
import { CORPUS_BUILDS, fixtureText } from "./board-scorecard-corpus"
import { scoreDrawing } from "../packages/boards/src/drawing-scorecard"
import {
  BOARD_BOX_TEXT_INSET_PX, BOARD_LABEL_CHAR_PX, BOARD_TEXT_LINE_OF, BOARD_TEXT_SIZE_PX, boardTextColumns, boxTextLines, fitBoxToText,
} from "../packages/boards/src/board-text"

test("the baseline it writes is the one committed beside the scorecard", () => {
  expect(baselineText(scoreCorpus(loadCorpus()))).toBe(readFileSync(BASELINE_FILE, "utf8"))
})

test("the native six-class fixture has no connector through a box", () => {
  const score = scoreCorpus(loadCorpus())["15-class-inheritance"]!
  expect({ nodes: score.nodes, edges: score.edges, through: score.through }).toEqual({ nodes: 6, edges: 7, through: 0 })
})

test("the table has one row per fixture under its header", () => {
  const scores = scoreCorpus(loadCorpus())
  const lines = table(scores).split("\n")
  expect(lines[0]).toMatch(/^case\s+nodes\s+edges\s+cross\s+shared/)
  expect(lines.slice(1).map((line) => line.split(/\s+/)[0])).toEqual(Object.keys(scores))
})

const drawn = (svg: string) => [...svg.matchAll(/<image x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/g)]
  .map(([, x, y, width, height]) => ({ x: Number(x), y: Number(y), width: Number(width), height: Number(height) }))

test("a montage draws each image at its own scale and aspect, however tall or wide", () => {
  /* The corpus's extremes: 13 is 484×2048 and 04 is 2048×265 at the image
     cap (drawn 1:1); a 2x render of a small board is drawn at half. */
  const tall = { caption: ["13"], image: { data: "AAAA", width: 484, height: 2048 }, scale: 1 }
  const wide = { caption: ["04"], image: { data: "AAAA", width: 2048, height: 265 }, scale: 1 }
  const small = { caption: ["02 & <x>"], image: { data: "AAAA", width: 936, height: 856 }, scale: 0.5 }
  const { svg } = montageSvg([[tall], [wide], [small]], "Title & more")
  expect(drawn(svg).map(({ width, height }) => [width, height])).toEqual([[484, 2048], [2048, 265], [468, 428]])
  expect(svg).toContain("Title &amp; more")
  expect(svg).toContain("02 &amp; &lt;x&gt;")
})

test("a montage packs groups into rows no wider than its width, never splitting a group", () => {
  const cell = (width: number) => ({ caption: ["c"], image: { data: "AAAA", width, height: 100 }, scale: 1 })
  /* 900 + 900 fit one 2080 row with their gaps; the before/after pair
     does not fit beside them and starts the next row, whole. */
  const { svg, width } = montageSvg([[cell(900)], [cell(900)], [cell(600), cell(600)]], "t")
  const [a, b, before, after] = drawn(svg)
  expect(a!.y).toBe(b!.y)
  expect(before!.y).toBe(after!.y)
  expect(before!.y).toBeGreaterThan(a!.y + 100)
  expect(before!.x).toBe(a!.x)
  expect(width).toBe(16 + 900 + 16 + 900 + 16)
})

test("a pair too wide for a row is stacked, before above after, and the montage keeps its width", () => {
  const wide = { caption: ["04"], image: { data: "AAAA", width: 2048, height: 265 }, scale: 1 }
  const small = { caption: ["02"], image: { data: "AAAA", width: 400, height: 300 }, scale: 1 }
  const { svg, width } = montageSvg([[wide, wide], [small]], "t")
  expect(width).toBe(16 + 2048 + 16)
  const [before, after, next] = drawn(svg)
  expect(after!.x).toBe(before!.x)
  expect(after!.y).toBeGreaterThan(before!.y + 265)
  /* The next group starts a row of its own below the pair, not beside its after. */
  expect(next!.x).toBe(before!.x)
  expect(next!.y).toBeGreaterThan(after!.y + 265)
})

test("a single image wider than the montage takes its own row and widens it", () => {
  const cell = { caption: ["x"], image: { data: "AAAA", width: 3000, height: 100 }, scale: 1 }
  expect(montageSvg([[cell]], "t").width).toBe(16 + 3000 + 16)
})

test("a narrow image's cell stays wide enough for its caption", () => {
  const narrow = { caption: ["x"], image: { data: "AAAA", width: 100, height: 100 }, scale: 1 }
  const [first, second] = drawn(montageSvg([[narrow], [narrow]], "t").svg)
  expect(second!.x - first!.x).toBeGreaterThanOrEqual(360)
})

test("an image's montage scale is its board's 1:1, never enlarged", () => {
  expect(montageScale({ width: 936, height: 856 }, { width: 468, height: 428 })).toBe(0.5)
  expect(montageScale({ width: 2048, height: 265 }, { width: 2458, height: 318 })).toBe(1)
})

test("a before image is drawn at its own board's scale, with its scores, so a pair compares like for like", () => {
  /* 09 at the image cap: a 1200-wide board rendered 2048 wide. Before and
     after both come out 1200 montage pixels wide, not 2048 beside 1200. */
  const image = { data: "AAAA", width: 2048, height: 752 }
  const record = { board: { width: 1200, height: 440 }, caption: ["cross 0 · …", "covers 1 · …"] }
  const before = beforeCell("09", image, record)
  expect(before.image.width * before.scale).toBe(1200)
  expect(before.image.width * before.scale).toBe(image.width * montageScale(image, record.board))
  expect(before.caption).toEqual(["09 · before", "cross 0 · …", "covers 1 · …"])
  /* Without a record, a small board's 2x render is still known; a capped one is not. */
  expect(beforeCell("02", { data: "AAAA", width: 936, height: 856 }, undefined).scale).toBe(0.5)
  expect(() => beforeCell("13", { data: "AAAA", width: 484, height: 2048 }, undefined)).toThrow("image cap")
})

test("a caption carries every counted defect and the phone read", () => {
  const score = {
    nodes: 7, edges: 10, crossings: 1, shared: 6, through: 2, diagonalPct: 7, leaders: 3, strays: 9, labelOverlaps: 4, extent: { w: 10, h: 10 },
    labelPx: { desk: 12, ipadPortrait: 9.4, phone: 3.1 }, textFillPct: 6.4, misranks: 5, climbs: 10, clashes: 11, covers: 8,
  }
  expect(caption(score).join(" ")).toBe("cross 1 · shared 6 · through 2 · diag 7% · misranks 5 · climbs 10 · clashes 11 leaders 3 · strays 9 · overlaps 4 · covers 8 · phone 3.1px · fill 6.4%")
})

test("the generator draws every committed fixture, and nothing else", () => {
  expect(Object.keys(CORPUS_BUILDS).sort()).toEqual(loadCorpus().map(({ name }) => name))
})

test("every committed fixture is what tend/kit draws today (re-draw with `bun run board-scorecard:regenerate`)", async () => {
  for (const [name, build] of Object.entries(CORPUS_BUILDS)) {
    expect({ name, text: fixtureText(await build()) }).toEqual({ name, text: readFileSync(join(FIXTURE_DIR, `${name}.json`), "utf8") })
  }
})

test("no helper-drawn box's label overflows it, in any fixture (BD-25)", () => {
  const overflowing: string[] = []
  for (const { name, board } of loadCorpus()) {
    for (const shape of board.shapes) {
      if (!shape.id.includes(":node:") || (shape.kind !== "rect" && shape.kind !== "ellipse" && shape.kind !== "diamond")) continue
      const lines = boxTextLines(shape)
      const widest = Math.max(0, ...lines.map((line) => boardTextColumns(line.trimEnd()) * BOARD_LABEL_CHAR_PX))
      const fits = widest <= shape.w - 2 * BOARD_BOX_TEXT_INSET_PX && lines.length * BOARD_TEXT_LINE_OF(BOARD_TEXT_SIZE_PX.s) <= shape.h - 2 * BOARD_BOX_TEXT_INSET_PX
      if (!fits || fitBoxToText(shape) !== shape) overflowing.push(`${name} ${shape.id}`)
    }
  }
  expect(overflowing).toEqual([])
})

test("the long-label fixture occupies less area than the current helper's prior 160×570 drawing", async () => {
  const built = await CORPUS_BUILDS["10-one-long-label"]!()
  const { w, h } = scoreDrawing(built).extent
  expect(w * h).toBeLessThan(160 * 570)
})
