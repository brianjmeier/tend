import { decodedAttribute } from "./board-anchors"
import type { BoardShape } from "./board-geometry"
import { wrapBoardText } from "./board-text"

export type BoardPage = Extract<BoardShape, { kind: "html" }>

export type PageCell = { readonly text: string; readonly head: boolean }

export type PageRow = { readonly cells: readonly PageCell[]; readonly id: string | null }

export type PageBlock =
  | { readonly kind: "heading"; readonly level: 1 | 2 | 3 | 4 | 5 | 6; readonly text: string; readonly id: string | null }
  | { readonly kind: "paragraph"; readonly text: string; readonly id: string | null }
  | { readonly kind: "table"; readonly rows: readonly PageRow[]; readonly id: string | null }
  | { readonly kind: "figure"; readonly id: string | null }

export type PageFace =
  | { readonly kind: "text"; readonly blocks: readonly PageBlock[] }
  | { readonly kind: "captured"; readonly png: string; readonly width: number; readonly height: number }

export type PageFaces = (page: BoardPage) => PageFace

export type PageDrawn = PageFace["kind"] | "empty"

export const pageDrawnOf = (face: PageFace): PageDrawn => {
  if (face.kind === "text") return face.blocks.length === 0 ? "empty" : "text"
  return face.width > 0 && face.height > 0 ? "captured" : "empty"
}

export const PAGE_FACE_STAMP: Readonly<Record<PageDrawn, string>> = {
  captured: "as the app shows it",
  text: "its text only: no Tend app shows this page whole",
  empty: "could not be drawn as text",
}

export const BOARD_IMAGE_STAND_INS = "pages drawn as text stand-ins at their stored size: their content isn't the app's rendering; their boxes and the shapes around them are"

const wordsOf = (markup: string): string => decodedAttribute(markup.replace(/<[^<>]*>/g, " ").replace(/&nbsp;/gi, " ")).replace(/\s+/g, " ").trim()

const UNSEEN = new Set(["script", "style", "template", "noscript"])
const OUTLINED = new Set(["title", "h1", "h2"])

const outlineWordsOf = (html: string): { readonly named: string; readonly heads: readonly string[] } => {
  const lower = html.toLowerCase()
  const tags = /<!--|<(\/?)([a-z][a-z0-9]*)[^<>]*>/gi
  const heads: string[] = []
  let named = ""
  let open: { readonly name: string; readonly from: number } | null = null
  for (let tag = tags.exec(html); tag !== null; tag = tags.exec(html)) {
    const name = (tag[2] ?? "").toLowerCase()
    const skipTo = tag[0] === "<!--" ? lower.indexOf("-->", tags.lastIndex) : tag[1] === "" && UNSEEN.has(name) ? lower.indexOf(`</${name}`, tags.lastIndex) : tags.lastIndex
    if (skipTo === -1) break
    tags.lastIndex = skipTo
    if (open === null && tag[1] === "" && OUTLINED.has(name)) open = { name, from: tags.lastIndex }
    else if (open !== null && tag[1] === "/" && name === open.name) {
      const words = wordsOf(html.slice(open.from, tag.index))
      if (open.name === "title" && named === "") named = words
      else if (open.name !== "title" && words !== "") heads.push(words)
      open = null
    }
  }
  return { named, heads }
}

export const pageOutlineOf = (page: BoardPage): readonly PageBlock[] => {
  const { named, heads } = outlineWordsOf(page.html)
  const title = named !== "" ? named : heads[0] ?? page.id
  return [
    { kind: "heading", level: 1, text: title, id: null },
    ...heads.filter((words) => words !== title).map((text): PageBlock => ({ kind: "heading", level: 3, text, id: null })),
  ]
}

export type PageReserve = { readonly top: number; readonly bottom: number }

export type PageText = { readonly x: number; readonly y: number; readonly text: string; readonly px: number; readonly bold: boolean }

export type PageRule = { readonly x1: number; readonly y1: number; readonly x2: number; readonly y2: number }

export type PageTextLayout = { readonly texts: readonly PageText[]; readonly rules: readonly PageRule[]; readonly height: number }

const PAD = 24
const GAP = 12
const CELL_PAD = 6
const LABEL_PX = 12
const HEADING_PX: Readonly<Record<1 | 2 | 3 | 4 | 5 | 6, number>> = { 1: 24, 2: 18, 3: 15, 4: 13, 5: 13, 6: 13 }
const BODY_PX = 13

const lineOf = (px: number): number => Math.round(px * 1.4)

const wrapAt = (text: string, width: number, px: number): string[] => wrapBoardText(text, (width * LABEL_PX) / px)

export const layoutPageText = (width: number, blocks: readonly PageBlock[], reserves: ReadonlyMap<string, PageReserve>): PageTextLayout => {
  const texts: PageText[] = []
  const rules: PageRule[] = []
  const inner = Math.max(1, width - 2 * PAD)
  let y = PAD
  const reserveOf = (id: string | null) => (id === null ? undefined : reserves.get(id))
  const lines = (lines: readonly string[], x: number, px: number, bold: boolean) => {
    const step = lineOf(px)
    lines.forEach((text, index) => texts.push({ x, y: y + index * step + step / 2, text, px, bold }))
    return lines.length * step
  }
  for (const block of blocks) {
    const reserve = reserveOf(block.id)
    if (reserve !== undefined) y = Math.max(y, reserve.top)
    switch (block.kind) {
      case "heading": {
        const px = HEADING_PX[block.level]
        y += lines(wrapAt(block.text, inner, px), PAD, px, true)
        break
      }
      case "paragraph":
        y += lines(wrapAt(block.text, inner, BODY_PX), PAD, BODY_PX, false)
        break
      case "figure":
        break
      case "table": {
        const columns = Math.max(1, ...block.rows.map((row) => row.cells.length))
        const cell = inner / columns
        const top = y
        rules.push({ x1: PAD, y1: y, x2: PAD + inner, y2: y })
        for (const row of block.rows) {
          const held = reserveOf(row.id)
          if (held !== undefined) y = Math.max(y, held.top)
          const wrapped = row.cells.map((entry) => wrapAt(entry.text, cell - 2 * CELL_PAD, BODY_PX))
          const tall = Math.max(1, ...wrapped.map((entry) => entry.length)) * lineOf(BODY_PX) + 2 * CELL_PAD
          const start = y
          wrapped.forEach((entry, index) => {
            y = start + CELL_PAD
            lines(entry, PAD + index * cell + CELL_PAD, BODY_PX, row.cells[index]!.head)
          })
          y = start + tall
          rules.push({ x1: PAD, y1: y, x2: PAD + inner, y2: y })
        }
        for (let index = 0; index <= columns; index++) rules.push({ x1: PAD + index * cell, y1: top, x2: PAD + index * cell, y2: y })
        break
      }
    }
    if (reserve !== undefined) y = Math.max(y, reserve.bottom)
    y += GAP
  }
  return { texts, rules, height: y - GAP + PAD }
}
