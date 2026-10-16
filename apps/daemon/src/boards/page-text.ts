import { decodedAttribute } from "../../../../packages/boards/src/board-anchors"
import type { PageBlock, PageCell, PageFace, PageFaces, PageRow } from "../../../../packages/boards/src/board-page-face"

const SILENT = new Set(["script", "style", "template", "noscript", "title", "head"])
const BLOCKS = new Set(["html", "body", "main", "header", "footer", "nav", "section", "article", "aside", "address", "div", "p", "blockquote", "pre", "li", "dt", "dd", "figcaption", "caption", "details", "summary"])
const HEADING = /^h([1-6])$/

type Writing = { readonly kind: "heading"; readonly level: 1 | 2 | 3 | 4 | 5 | 6; readonly id: string | null } | { readonly kind: "paragraph"; readonly id: string | null; readonly bullet: boolean }

type Table = { readonly rows: PageRow[]; readonly id: string | null }

const LOOSE: Writing = { kind: "paragraph", id: null, bullet: false }

const squash = (raw: string): string => decodedAttribute(raw.replace(/&nbsp;/gi, " ")).replace(/\s+/g, " ").trim()

export const pageTextFace = (html: string): PageFace => {
  const blocks: PageBlock[] = []
  let writing: Writing = LOOSE
  let words = ""
  let silent = 0
  let table: Table | null = null
  let row: { readonly cells: PageCell[]; readonly id: string | null } | null = null
  let cell: { text: string; readonly head: boolean } | null = null
  const flush = () => {
    const text = squash(words)
    words = ""
    if (text === "") return
    blocks.push(writing.kind === "heading"
      ? { kind: "heading", level: writing.level, text, id: writing.id }
      : { kind: "paragraph", text: writing.bullet ? `• ${text}` : text, id: writing.id })
  }
  const closeCell = () => {
    if (cell !== null && row !== null) row.cells.push({ text: squash(cell.text), head: cell.head })
    cell = null
  }
  const closeRow = () => {
    closeCell()
    if (row !== null && table !== null) table.rows.push({ cells: row.cells, id: row.id })
    row = null
  }
  const write = (next: Writing, element: HTMLRewriterTypes.Element) => {
    flush()
    writing = next
    if (!element.selfClosing) element.onEndTag(() => { flush(); writing = LOOSE })
  }
  new HTMLRewriter().on("*", {
    element(element) {
      const tag = element.tagName
      if (SILENT.has(tag)) {
        silent += 1
        if (!element.selfClosing) element.onEndTag(() => { silent -= 1 })
        return
      }
      if (silent > 0) return
      const named = element.getAttribute("id")
      const id = named === null ? null : decodedAttribute(named)
      if (tag === "br") {
        if (cell !== null) cell.text += " "
        else words += " "
        return
      }
      if (tag === "table") {
        flush()
        const held: Table = { rows: [], id }
        table = held
        if (!element.selfClosing) element.onEndTag(() => {
          closeRow()
          blocks.push({ kind: "table", rows: held.rows, id: held.id })
          table = null
        })
        return
      }
      if (table !== null) {
        if (tag === "tr") {
          closeRow()
          row = { cells: [], id }
        } else if (tag === "td" || tag === "th") {
          closeCell()
          cell = { text: "", head: tag === "th" }
        }
        return
      }
      if (tag === "figure") {
        flush()
        blocks.push({ kind: "figure", id })
        return
      }
      const heading = HEADING.exec(tag)
      if (heading !== null) write({ kind: "heading", level: Number(heading[1]) as 1 | 2 | 3 | 4 | 5 | 6, id }, element)
      else if (BLOCKS.has(tag)) write({ kind: "paragraph", id, bullet: tag === "li" }, element)
    },
  }).onDocument({
    text(chunk) {
      if (silent > 0) return
      if (cell !== null) cell.text += chunk.text
      else if (table === null) words += chunk.text
    },
  }).transform(html)
  flush()
  return { kind: "text", blocks }
}

export const pageTextFaces: PageFaces = (page) => pageTextFace(page.html)
