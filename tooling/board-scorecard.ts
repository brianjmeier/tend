/**
 * The drawing scorecard's tool (BD-23): the table, the baseline and the
 * images. The scorer itself is `packages/boards/src/drawing-scorecard.ts`,
 * and its gate is that package's plain `bun test`; this is the one place that
 * renders the corpus through the daemon's `boardToImage`, so a layout PR can
 * show what its numbers look like.
 *
 *   bun run board-scorecard                     # the table
 *   bun run board-scorecard:baseline            # re-record the committed baseline
 *   bun run board-scorecard:images              # .cache/board-scorecard/<fixture>.png and montage.png
 *   bun run board-scorecard:images --before <dir>
 *                                               # montage.png pairs <dir>/<fixture>.png (before) with this tree's (after)
 *   bun run board-scorecard:regenerate          # rewrite the fixtures `board-scorecard-corpus.ts` draws through tend/kit
 *
 * For a before/after montage, run `:images` on the base, copy its directory
 * aside, and run `:images --before <copy>` on the branch. BD-23 itself moves
 * no drawing, so its proof is the corpus montage and table committed under
 * `backlog/board/evidence/2026-09-23-scorecard/`; each layout ticket after it files its
 * before/after pair beside its own evidence.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { gunzipSync } from "node:zlib"
import { join, resolve } from "node:path"
import { Resvg } from "@resvg/resvg-wasm"
import { boardToImage } from "../apps/daemon/src/boards/board-image"
import { boardImageAssets } from "../apps/daemon/src/boards/board-image-assets.macro" with { type: "macro" }
import type { BoardRecord } from "../packages/boards/src/board-geometry"
import { boardToSvg } from "../packages/boards/src/board-svg"
import { scoreDrawing, scorecardLayout, type DrawingScore } from "../packages/boards/src/drawing-scorecard"
import { regenerate } from "./board-scorecard-corpus"

const ROOT = resolve(import.meta.dir, "..")
export const FIXTURE_DIR = join(ROOT, "packages/boards/src/drawing-scorecard-fixtures")
export const BASELINE_FILE = join(ROOT, "packages/boards/src/drawing-scorecard-baseline.json")
export const IMAGE_DIR = join(ROOT, ".cache/board-scorecard")

export type Fixture = { name: string; board: BoardRecord }

export const loadCorpus = (dir = FIXTURE_DIR): Fixture[] =>
  readdirSync(dir).filter((file) => file.endsWith(".json")).sort().map((file) => ({
    name: file.slice(0, -".json".length),
    board: JSON.parse(readFileSync(join(dir, file), "utf8")) as BoardRecord,
  }))

/** Each fixture, laid out as `applyBoardPatch` would, and scored. */
export const scoreCorpus = (corpus: readonly Fixture[]): Record<string, DrawingScore> =>
  Object.fromEntries(corpus.map(({ name, board }) => [name, scoreDrawing(scorecardLayout(board))]))

/** The baseline file's text: stable key order, one fixture per block. */
export const baselineText = (scores: Record<string, DrawingScore>): string => `${JSON.stringify(scores, null, 2)}\n`

/** Two lines of the scores that matter to a reader of the montage. */
export const caption = (score: DrawingScore): string[] => [
  `cross ${score.crossings} · shared ${score.shared} · through ${score.through} · diag ${score.diagonalPct}% · misranks ${score.misranks}`,
  `leaders ${score.leaders} · overlaps ${score.labelOverlaps} · covers ${score.covers} · phone ${score.labelPx.phone}px · fill ${score.textFillPct}%`,
]

export const table = (scores: Record<string, DrawingScore>): string => {
  const header = ["case", "nodes", "edges", "cross", "shared", "through", "diag%", "leaders", "overlaps", "extent", "px desk", "px iPad", "px phone", "fill%", "misranks", "covers"]
  const rows = Object.entries(scores).map(([name, s]) => [
    name, s.nodes, s.edges, s.crossings, s.shared, s.through, s.diagonalPct, s.leaders, s.labelOverlaps,
    `${Math.round(s.extent.w)}x${Math.round(s.extent.h)}`, s.labelPx.desk, s.labelPx.ipadPortrait, s.labelPx.phone, s.textFillPct, s.misranks, s.covers,
  ].map(String))
  const widths = header.map((title, column) => Math.max(title.length, ...rows.map((row) => row[column]!.length)))
  const line = (cells: string[]) => cells.map((cell, column) => cell.padEnd(widths[column]!)).join("  ").trimEnd()
  return [line(header), ...rows.map(line)].join("\n")
}

export type MontageImage = { data: string; width: number; height: number }
/** One captioned image, drawn at `scale` montage pixels per image pixel. */
export type MontageCell = { caption: readonly string[]; image: MontageImage; scale: number }

/** The montage's width: the image cap and its margins, so the widest
 *  fixture (04 at 2048 px) sits on a row of its own at full size. */
const MONTAGE_WIDTH = 2080
const GAP = 16
const HEADER = 36
const LINE = 14
const CAPTION_LINES = 3
/** Room for a caption's longest line under a narrow image. */
const MIN_CELL_WIDTH = 360
/** `boardToImage` renders a small board at 2x and caps the long side here. */
const IMAGE_CAP = 2048
const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

/** Montage pixels per image pixel: the board at 1:1, so a label reads at
 *  the size it does on the canvas, never enlarged past the PNG. Without the
 *  board (an earlier run's PNG) the render is taken as 2x unless it hit
 *  the cap. */
export const montageScale = (image: { width: number; height: number }, board?: { width: number; height: number }): number =>
  board !== undefined ? Math.min(1, board.width / image.width)
    : Math.max(image.width, image.height) >= IMAGE_CAP ? 1 : 0.5

/** Captioned PNGs as one SVG. Each group (a fixture, or its before/after
 *  pair) stays on one row; groups fill rows up to the montage's width, and
 *  a group wider than that takes a row of its own. Every image keeps its
 *  own scale and aspect, so a tall or wide fixture is as legible as a
 *  compact one. */
export const montageSvg = (groups: readonly (readonly MontageCell[])[], title: string): { svg: string; width: number; height: number } => {
  const captionHeight = CAPTION_LINES * LINE + 4
  const sized = groups.map((group) => group.map((cell) => {
    const w = cell.image.width * cell.scale, h = cell.image.height * cell.scale
    return { cell, w, h, width: Math.max(MIN_CELL_WIDTH, w) }
  }))
  type Sized = (typeof sized)[number]
  const span = (cells: Sized) => cells.reduce((sum, { width }) => sum + width + GAP, 0)
  const rows: Sized[] = []
  for (const group of sized) {
    const current = rows.at(-1)
    if (current !== undefined && GAP + span(current) + span(group) <= MONTAGE_WIDTH) current.push(...group)
    else rows.push([...group])
  }
  const width = Math.max(MIN_CELL_WIDTH + 2 * GAP, ...rows.map((cells) => GAP + span(cells)))
  const body: string[] = [`<text x="${GAP}" y="24" font-size="16" font-weight="bold" fill="#000">${escape(title)}</text>`]
  let y = HEADER
  for (const cells of rows) {
    let x = GAP
    for (const { cell, w, h, width: cellWidth } of cells) {
      body.push(
        ...cell.caption.slice(0, CAPTION_LINES).map((line, index) =>
          `<text x="${x}" y="${y + (index + 1) * LINE}" font-size="11" fill="${index === 0 ? "#000" : "#444"}">${escape(line)}</text>`),
        `<image x="${x}" y="${y + captionHeight}" width="${w}" height="${h}" href="data:image/png;base64,${cell.image.data}"/>`,
        `<rect x="${x}" y="${y + captionHeight}" width="${w}" height="${h}" fill="none" stroke="#ddd"/>`,
      )
      x += cellWidth + GAP
    }
    y += captionHeight + Math.max(...cells.map(({ h }) => h)) + GAP
  }
  const height = y
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="#fff"/>${body.join("")}</svg>`, width, height }
}

/** Rasterises the montage. `boardToImage` has already initialised resvg. */
const rasterise = (svg: string): Uint8Array => {
  const assets = boardImageAssets()
  const fonts = [assets.font, assets.symbols, assets.math].map((data) => gunzipSync(Buffer.from(data, "base64")))
  const renderer = new Resvg(svg, { background: "white", font: { fontBuffers: fonts, defaultFontFamily: "Arimo", sansSerifFamily: "Arimo" } })
  try {
    const rendered = renderer.render()
    try { return rendered.asPng() } finally { rendered.free() }
  } finally { renderer.free() }
}

const pngSize = (png: Uint8Array): { width: number; height: number } => {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
  return { width: view.getUint32(16), height: view.getUint32(20) }
}

export const writeImages = async (out: string, before?: string): Promise<string[]> => {
  mkdirSync(out, { recursive: true })
  const corpus = loadCorpus()
  const scores = scoreCorpus(corpus)
  const written: string[] = []
  const groups: MontageCell[][] = []
  for (const { name, board } of corpus) {
    const laid = scorecardLayout(board)
    const image = await boardToImage(laid)
    const file = join(out, `${name}.png`)
    writeFileSync(file, Buffer.from(image.data, "base64"))
    written.push(file)
    const after = { caption: [before === undefined ? name : `${name} · after`, ...caption(scores[name]!)], image, scale: montageScale(image, boardToSvg(laid)) }
    const earlier = before === undefined ? undefined : join(before, `${name}.png`)
    if (earlier !== undefined && existsSync(earlier)) {
      const png = readFileSync(earlier)
      const size = pngSize(png)
      groups.push([{ caption: [`${name} · before`], image: { data: png.toString("base64"), ...size }, scale: montageScale(size) }, after])
    } else groups.push([after])
  }
  const montage = montageSvg(groups, before === undefined ? "Drawing scorecard corpus" : `Drawing scorecard: before (${before}) / after (this tree)`)
  const file = join(out, "montage.png")
  writeFileSync(file, rasterise(montage.svg))
  written.push(file)
  return written
}

if (import.meta.main) {
  const [mode = "table", ...rest] = process.argv.slice(2)
  if (mode === "table") console.log(table(scoreCorpus(loadCorpus())))
  else if (mode === "baseline") {
    writeFileSync(BASELINE_FILE, baselineText(scoreCorpus(loadCorpus())))
    console.log(`wrote ${BASELINE_FILE}`)
  } else if (mode === "images") {
    const flag = rest.indexOf("--before")
    const before = flag === -1 ? undefined : rest[flag + 1]
    if (flag !== -1 && before === undefined) throw new Error("--before needs a directory of <fixture>.png")
    for (const file of await writeImages(IMAGE_DIR, before === undefined ? undefined : resolve(before))) console.log(file)
  } else if (mode === "regenerate") {
    for (const file of await regenerate(FIXTURE_DIR)) console.log(`wrote ${file}`)
  } else throw new Error(`unknown mode ${mode}: table, baseline, images or regenerate`)
}
