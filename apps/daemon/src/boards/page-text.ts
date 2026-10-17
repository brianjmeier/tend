import { decodedAttribute } from "../../../../packages/boards/src/board-anchors"
import type { PageBlock, PageCell, PageFace, PageFaces, PageRow } from "../../../../packages/boards/src/board-page-face"
import { SILENT_PAGE_TAGS } from "./page-source"

const BLOCKS = new Set(["html", "body", "main", "header", "footer", "nav", "section", "article", "aside", "address", "div", "p", "blockquote", "pre", "li", "dt", "dd", "figcaption", "caption", "details", "summary"])
const HEADING = /^h([1-6])$/

type Writing = { readonly kind: "heading"; readonly level: 1 | 2 | 3 | 4 | 5 | 6; readonly id: string | null } | { readonly kind: "paragraph"; readonly id: string | null }

type Cell = { text: string; readonly head: boolean }

type Table = { readonly rows: PageRow[]; readonly id: string | null; row: { readonly cells: PageCell[]; readonly id: string | null } | null; cell: Cell | null; inner: number }

const LOOSE: Writing = { kind: "paragraph", id: null }

const squash = (raw: string): string => decodedAttribute(raw.replace(/&nbsp;/gi, " ")).replace(/\s+/g, " ").trim()

export const pageTextFace = (html: string): PageFace => {
  const blocks: PageBlock[] = []
  const writings: Writing[] = []
  let words = ""
  let bullet = false
  let silent = 0
  let table: Table | null = null
  const flush = () => {
    const text = squash(words)
    words = ""
    if (text === "") return
    const shown = bullet ? `• ${text}` : text
    bullet = false
    const writing = writings.at(-1) ?? LOOSE
    blocks.push(writing.kind === "heading"
      ? { kind: "heading", level: writing.level, text: shown, id: writing.id }
      : { kind: "paragraph", text: shown, id: writing.id })
  }
  const closeCell = (held: Table) => {
    if (held.cell !== null && held.row !== null) held.row.cells.push({ text: squash(held.cell.text), head: held.cell.head })
    held.cell = null
  }
  const closeRow = (held: Table) => {
    closeCell(held)
    if (held.row !== null) held.rows.push({ cells: held.row.cells, id: held.row.id })
    held.row = null
  }
  const write = (next: Writing, element: HTMLRewriterTypes.Element, listed: boolean) => {
    flush()
    if (element.selfClosing) return
    writings.push(next)
    if (listed) bullet = true
    element.onEndTag(() => {
      flush()
      writings.splice(writings.lastIndexOf(next))
      if (listed) bullet = false
    })
  }
  const inCell = (held: Table | null): held is Table & { cell: Cell } => held !== null && held.cell !== null
  new HTMLRewriter().on("*", {
    element(element) {
      const tag = element.tagName
      if (SILENT_PAGE_TAGS.has(tag)) {
        silent += 1
        if (!element.selfClosing) element.onEndTag(() => { silent -= 1 })
        return
      }
      if (silent > 0) return
      const named = element.getAttribute("id")
      const id = named === null ? null : decodedAttribute(named)
      if (tag === "br") {
        if (inCell(table)) table.cell.text += " "
        else words += " "
        return
      }
      if (table !== null && (table.inner > 0 || tag === "table")) {
        const held = table
        if (held.cell !== null) held.cell.text += " "
        if (tag === "table" && !element.selfClosing) {
          held.inner += 1
          element.onEndTag(() => { held.inner -= 1 })
        }
        return
      }
      if (tag === "table") {
        flush()
        const held: Table = { rows: [], id, row: null, cell: null, inner: 0 }
        table = held
        if (!element.selfClosing) element.onEndTag(() => {
          closeRow(held)
          flush()
          blocks.push({ kind: "table", rows: held.rows, id: held.id })
          table = null
        })
        return
      }
      if (table !== null && tag === "tr") {
        closeRow(table)
        table.row = { cells: [], id }
        return
      }
      if (table !== null && (tag === "td" || tag === "th")) {
        closeCell(table)
        table.cell = { text: "", head: tag === "th" }
        return
      }
      if (inCell(table)) return
      if (tag === "figure") {
        flush()
        blocks.push({ kind: "figure", id })
        return
      }
      const heading = HEADING.exec(tag)
      if (heading !== null) write({ kind: "heading", level: Number(heading[1]) as 1 | 2 | 3 | 4 | 5 | 6, id }, element, false)
      else if (BLOCKS.has(tag)) write({ kind: "paragraph", id }, element, tag === "li")
    },
  }).onDocument({
    text(chunk) {
      if (silent > 0) return
      if (inCell(table)) table.cell.text += chunk.text
      else words += chunk.text
    },
  }).transform(html)
  flush()
  return { kind: "text", blocks }
}

export const pageTextFaces: PageFaces = (page) => pageTextFace(page.html)
