import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { gunzipSync } from "node:zlib"
import { basename, join, resolve } from "node:path"
import { Resvg } from "@resvg/resvg-wasm"
import { boardToImage } from "../apps/daemon/src/boards/board-image"
import { boardImageAssets } from "../apps/daemon/src/boards/board-image-assets.macro" with { type: "macro" }
import type { BoardRecord } from "../packages/boards/src/board-geometry"
import { boardToSvg } from "../packages/boards/src/board-svg"
import { pageTextFaces } from "../apps/daemon/src/boards/page-text"
import { scoreDrawing, type DrawingScore } from "../packages/boards/src/drawing-scorecard"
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

export const scoreCorpus = (corpus: readonly Fixture[]): Record<string, DrawingScore> =>
  Object.fromEntries(corpus.map(({ name, board }) => [name, scoreDrawing(board)]))

export const baselineText = (scores: Record<string, DrawingScore>): string => `${JSON.stringify(scores, null, 2)}\n`

export const caption = (score: DrawingScore): string[] => [
  `cross ${score.crossings} · shared ${score.shared} · through ${score.through} · diag ${score.diagonalPct}% · misranks ${score.misranks} · climbs ${score.climbs} · clashes ${score.clashes}`,
  `leaders ${score.leaders} · strays ${score.strays} · overlaps ${score.labelOverlaps} · covers ${score.covers} · phone ${score.labelPx.phone}px · fill ${score.textFillPct}%`,
]

export const table = (scores: Record<string, DrawingScore>): string => {
  const header = ["case", "nodes", "edges", "cross", "shared", "through", "diag%", "leaders", "strays", "overlaps", "extent", "px desk", "px iPad", "px phone", "fill%", "misranks", "climbs", "clashes", "covers"]
  const rows = Object.entries(scores).map(([name, s]) => [
    name, s.nodes, s.edges, s.crossings, s.shared, s.through, s.diagonalPct, s.leaders, s.strays, s.labelOverlaps,
    `${Math.round(s.extent.w)}x${Math.round(s.extent.h)}`, s.labelPx.desk, s.labelPx.ipadPortrait, s.labelPx.phone, s.textFillPct, s.misranks, s.climbs, s.clashes, s.covers,
  ].map(String))
  const widths = header.map((title, column) => Math.max(title.length, ...rows.map((row) => row[column]!.length)))
  const line = (cells: string[]) => cells.map((cell, column) => cell.padEnd(widths[column]!)).join("  ").trimEnd()
  return [line(header), ...rows.map(line)].join("\n")
}

export type MontageImage = { data: string; width: number; height: number }
export type MontageCell = { caption: readonly string[]; image: MontageImage; scale: number }

const MONTAGE_WIDTH = 2080
const GAP = 16
const HEADER = 36
const LINE = 14
const CAPTION_LINES = 3
const MIN_CELL_WIDTH = 360
const IMAGE_CAP = 2048
const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

export const montageScale = (image: { width: number; height: number }, board: { width: number; height: number }): number =>
  Math.min(1, board.width / image.width)

export type ImageRecord = { board: { width: number; height: number }; caption: string[] }
export const IMAGE_RECORDS = "scorecard.json"

export const beforeCell = (name: string, image: MontageImage, record: ImageRecord | undefined): MontageCell => {
  if (record !== undefined) return { caption: [`${name} · before`, ...record.caption], image, scale: montageScale(image, record.board) }
  if (Math.max(image.width, image.height) >= IMAGE_CAP) {
    throw new Error(`${name}.png is at the ${IMAGE_CAP}px image cap and has no ${IMAGE_RECORDS} entry to give its board's size; render the before with this tool's :images`)
  }
  return { caption: [`${name} · before`], image, scale: 0.5 }
}

export const montageSvg = (groups: readonly (readonly MontageCell[])[], title: string): { svg: string; width: number; height: number } => {
  const captionHeight = CAPTION_LINES * LINE + 4
  const sized = groups.map((group) => group.map((cell) => {
    const w = cell.image.width * cell.scale, h = cell.image.height * cell.scale
    return { cell, w, h, width: Math.max(MIN_CELL_WIDTH, w) }
  }))
  type Sized = (typeof sized)[number]
  const span = (cells: Sized) => cells.reduce((sum, { width }) => sum + width + GAP, 0)
  const rows: Sized[] = []
  let isOpen = false
  for (const group of sized) {
    const current = rows.at(-1)
    if (group.length > 1 && GAP + span(group) > MONTAGE_WIDTH) {
      for (const cell of group) rows.push([cell])
      isOpen = false
    } else if (isOpen && current !== undefined && GAP + span(current) + span(group) <= MONTAGE_WIDTH) current.push(...group)
    else {
      rows.push([...group])
      isOpen = true
    }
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

export const writeImages = async (out: string, before?: string, fixtures = FIXTURE_DIR): Promise<string[]> => {
  mkdirSync(out, { recursive: true })
  const corpus = loadCorpus(fixtures)
  const scores = scoreCorpus(corpus)
  const written: string[] = []
  const groups: MontageCell[][] = []
  const records: Record<string, ImageRecord> = {}
  const earlierRecords = before === undefined || !existsSync(join(before, IMAGE_RECORDS)) ? {}
    : JSON.parse(readFileSync(join(before, IMAGE_RECORDS), "utf8")) as Record<string, ImageRecord>
  for (const { name, board } of corpus) {
    const image = await boardToImage(board, pageTextFaces)
    const file = join(out, `${name}.png`)
    writeFileSync(file, Buffer.from(image.data, "base64"))
    written.push(file)
    const { width, height } = boardToSvg(board, pageTextFaces)
    records[name] = { board: { width, height }, caption: caption(scores[name]!) }
    const after = { caption: [before === undefined ? name : `${name} · after`, ...records[name].caption], image, scale: montageScale(image, { width, height }) }
    const earlier = before === undefined ? undefined : join(before, `${name}.png`)
    if (earlier !== undefined && existsSync(earlier)) {
      const png = readFileSync(earlier)
      groups.push([beforeCell(name, { data: png.toString("base64"), ...pngSize(png) }, earlierRecords[name]), after])
    } else groups.push([after])
  }
  const recordFile = join(out, IMAGE_RECORDS)
  writeFileSync(recordFile, `${JSON.stringify(records, null, 2)}\n`)
  written.push(recordFile)
  const montage = montageSvg(groups, before === undefined ? "Drawing scorecard corpus" : `Drawing scorecard: before (${basename(before)}) / after (this tree)`)
  const file = join(out, "montage.png")
  writeFileSync(file, rasterise(montage.svg))
  written.push(file)
  return written
}

if (import.meta.main) {
  const [mode = "table", ...rest] = process.argv.slice(2)
  const option = (name: string, needs: string): string | undefined => {
    const flag = rest.indexOf(name)
    if (flag === -1) return undefined
    const value = rest[flag + 1]
    if (value === undefined) throw new Error(`${name} needs ${needs}`)
    return resolve(value)
  }
  if (mode === "table") console.log(table(scoreCorpus(loadCorpus(option("--fixtures", "a directory of <fixture>.json")))))
  else if (mode === "baseline") {
    writeFileSync(BASELINE_FILE, baselineText(scoreCorpus(loadCorpus())))
    console.log(`wrote ${BASELINE_FILE}`)
  } else if (mode === "images") {
    const before = option("--before", "a directory of <fixture>.png")
    const fixtures = option("--fixtures", "a directory of <fixture>.json") ?? FIXTURE_DIR
    const out = option("--out", "a directory to write to") ?? IMAGE_DIR
    for (const file of await writeImages(out, before, fixtures)) console.log(file)
  } else if (mode === "regenerate") {
    const out = option("--out", "a directory to write to") ?? FIXTURE_DIR
    for (const file of await regenerate(out)) console.log(`wrote ${file}`)
  } else throw new Error(`unknown mode ${mode}: table, baseline, images or regenerate`)
}
