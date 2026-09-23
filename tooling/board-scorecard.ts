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
 *
 * For a before/after montage, run `:images` on the base, copy its directory
 * aside, and run `:images --before <copy>` on the branch.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { gunzipSync } from "node:zlib"
import { join, resolve } from "node:path"
import { Resvg } from "@resvg/resvg-wasm"
import { boardToImage } from "../apps/daemon/src/boards/board-image"
import { boardImageAssets } from "../apps/daemon/src/boards/board-image-assets.macro" with { type: "macro" }
import type { BoardRecord } from "../packages/boards/src/board-geometry"
import { scoreDrawing, scorecardLayout, type DrawingScore } from "../packages/boards/src/drawing-scorecard"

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
  `leaders ${score.leaders} · overlaps ${score.labelOverlaps} · phone ${score.labelPx.phone}px · fill ${score.textFillPct}%`,
]

export const table = (scores: Record<string, DrawingScore>): string => {
  const header = ["case", "nodes", "edges", "cross", "shared", "through", "diag%", "leaders", "overlaps", "extent", "px desk", "px iPad", "px phone", "fill%", "misranks"]
  const rows = Object.entries(scores).map(([name, s]) => [
    name, s.nodes, s.edges, s.crossings, s.shared, s.through, s.diagonalPct, s.leaders, s.labelOverlaps,
    `${Math.round(s.extent.w)}x${Math.round(s.extent.h)}`, s.labelPx.desk, s.labelPx.ipadPortrait, s.labelPx.phone, s.textFillPct, s.misranks,
  ].map(String))
  const widths = header.map((title, column) => Math.max(title.length, ...rows.map((row) => row[column]!.length)))
  const line = (cells: string[]) => cells.map((cell, column) => cell.padEnd(widths[column]!)).join("  ").trimEnd()
  return [line(header), ...rows.map(line)].join("\n")
}

export type MontageImage = { data: string; width: number; height: number }
export type MontageCell = { caption: readonly string[]; image: MontageImage }

const CELL = { width: 560, height: 400, line: 14, gap: 16 }
const CAPTION_LINES = 3
const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

/** A grid of PNGs with a caption over each, as one SVG. Each image is
 *  scaled to fit its cell, never enlarged. */
export const montageSvg = (rows: readonly (readonly MontageCell[])[], title: string): { svg: string; width: number; height: number } => {
  const columns = Math.max(1, ...rows.map((row) => row.length))
  const header = 36
  const width = CELL.gap + columns * (CELL.width + CELL.gap)
  const captionHeight = CAPTION_LINES * CELL.line + 4
  const height = header + rows.length * (captionHeight + CELL.height + CELL.gap)
  const body: string[] = [`<rect width="${width}" height="${height}" fill="#fff"/>`, `<text x="${CELL.gap}" y="24" font-size="16" font-weight="bold" fill="#000">${escape(title)}</text>`]
  rows.forEach((row, rowIndex) => row.forEach((cell, column) => {
    const x = CELL.gap + column * (CELL.width + CELL.gap)
    const y = header + rowIndex * (captionHeight + CELL.height + CELL.gap)
    const scale = Math.min(1, CELL.width / cell.image.width, CELL.height / cell.image.height)
    const w = cell.image.width * scale, h = cell.image.height * scale
    body.push(
      ...cell.caption.slice(0, CAPTION_LINES).map((line, index) =>
        `<text x="${x}" y="${y + (index + 1) * CELL.line}" font-size="11" fill="${index === 0 ? "#000" : "#444"}">${escape(line)}</text>`),
      `<rect x="${x}" y="${y + captionHeight}" width="${CELL.width}" height="${CELL.height}" fill="none" stroke="#ddd"/>`,
      `<image x="${x + (CELL.width - w) / 2}" y="${y + captionHeight + (CELL.height - h) / 2}" width="${w}" height="${h}" href="data:image/png;base64,${cell.image.data}"/>`,
    )
  }))
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body.join("")}</svg>`, width, height }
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
  const rows: MontageCell[][] = []
  for (const { name, board } of corpus) {
    const image = await boardToImage(scorecardLayout(board))
    const file = join(out, `${name}.png`)
    writeFileSync(file, Buffer.from(image.data, "base64"))
    written.push(file)
    const after = { caption: [before === undefined ? name : `${name} · after`, ...caption(scores[name]!)], image }
    const earlier = before === undefined ? undefined : join(before, `${name}.png`)
    if (earlier !== undefined && existsSync(earlier)) {
      const png = readFileSync(earlier)
      rows.push([{ caption: [`${name} · before`], image: { data: png.toString("base64"), ...pngSize(png) } }, after])
    } else rows.push([after])
  }
  const grid = before === undefined ? chunk(rows.flat(), 3) : rows
  const montage = montageSvg(grid, before === undefined ? "Drawing scorecard corpus" : `Drawing scorecard: before (${before}) / after (this tree)`)
  const file = join(out, "montage.png")
  writeFileSync(file, rasterise(montage.svg))
  written.push(file)
  return written
}

const chunk = <T,>(items: readonly T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, index) => items.slice(index * size, index * size + size))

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
  } else throw new Error(`unknown mode ${mode}: table, baseline or images`)
}
