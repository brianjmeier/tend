export type TableAlignment = "left" | "center" | "right" | null

export type MarkdownBlock =
  | { readonly kind: "code"; readonly language: string; readonly lines: readonly string[]; readonly open: boolean }
  | { readonly kind: "heading"; readonly level: number; readonly text: string }
  | { readonly kind: "list"; readonly ordered: boolean; readonly items: readonly string[] }
  | { readonly kind: "quote"; readonly lines: readonly string[] }
  | { readonly kind: "table"; readonly alignments: readonly TableAlignment[]; readonly rows: readonly (readonly string[])[] }
  | { readonly kind: "paragraph"; readonly lines: readonly string[] }

const LIST_ITEM = /^\s*([-*]|\d+[.)])\s+/

const ticksAt = (source: string, index: number): number => {
  let run = 0
  while (source[index + run] === "`") run += 1
  return run
}

const splitTableRow = (line: string): string[] | null => {
  const source = line.trim()
  const cells: string[] = []
  let cell = ""
  let codeFence = 0
  let sawDivider = false
  let index = 0
  while (index < source.length) {
    const character = source[index] ?? ""
    if (character === "\\" && source[index + 1] === "|") {
      cell += "|"
      index += 2
    } else if (character === "`") {
      const run = ticksAt(source, index)
      if (codeFence === 0) codeFence = run
      else if (codeFence === run) codeFence = 0
      cell += "`".repeat(run)
      index += run
    } else if (character === "|" && codeFence === 0) {
      cells.push(cell.trim())
      cell = ""
      sawDivider = true
      index += 1
    } else {
      cell += character
      index += 1
    }
  }
  cells.push(cell.trim())
  if (!sawDivider) return null
  if (cells[0] === "") cells.shift()
  if (cells[cells.length - 1] === "") cells.pop()
  return cells.length > 0 ? cells : null
}

const alignmentOf = (cell: string): TableAlignment => {
  const left = cell.startsWith(":")
  const right = cell.endsWith(":")
  if (left && right) return "center"
  if (right) return "right"
  if (left) return "left"
  return null
}

const tableAlignments = (line: string, width: number): TableAlignment[] | null => {
  const cells = splitTableRow(line)
  if (cells === null || cells.length !== width) return null
  if (!cells.every((cell) => /^:?-+:?$/.test(cell))) return null
  return cells.map(alignmentOf)
}

const normalizeTableRow = (cells: readonly string[], width: number): string[] => Array.from({ length: width }, (_, index) => cells[index] ?? "")

const tableStart = (lines: readonly string[], index: number): { readonly header: string[]; readonly alignments: TableAlignment[] } | null => {
  const header = splitTableRow(lines[index] ?? "")
  if (header === null) return null
  const alignments = tableAlignments(lines[index + 1] ?? "", header.length)
  return alignments === null ? null : { header, alignments }
}

type Read = { readonly block: MarkdownBlock | null; readonly next: number }

const readFence = (lines: readonly string[], index: number, language: string): Read => {
  const body: string[] = []
  let at = index + 1
  while (at < lines.length && !/^```\s*$/.test(lines[at] ?? "")) {
    body.push(lines[at] ?? "")
    at += 1
  }
  const closed = at < lines.length
  return { block: { kind: "code", language, lines: body, open: !closed }, next: closed ? at + 1 : at }
}

type ListPart = { readonly kind: "item" | "on"; readonly text: string }

const ITEM = /^\s*(?:[-*]|\d+[.)])\s+(.*)$/

const GOES_ON = /^\s+(\S.*)$/

const listPartOf = (line: string): ListPart | null => {
  const item = ITEM.exec(line)
  if (item !== null) return { kind: "item", text: item[1] ?? "" }
  const on = GOES_ON.exec(line)
  return on === null ? null : { kind: "on", text: on[1] ?? "" }
}

const readList = (lines: readonly string[], index: number): Read => {
  const ordered = /^\s*\d/.test(lines[index] ?? "")
  const items: string[] = []
  let at = index
  let part = listPartOf(lines[at] ?? "")
  while (part !== null) {
    if (part.kind === "item") items.push(part.text)
    else items[items.length - 1] = `${items.at(-1) ?? ""} ${part.text}`
    at += 1
    part = at < lines.length ? listPartOf(lines[at] ?? "") : null
  }
  return { block: { kind: "list", ordered, items }, next: at }
}

const readQuote = (lines: readonly string[], index: number): Read => {
  const body: string[] = []
  let at = index
  while (at < lines.length && (lines[at] ?? "").startsWith(">")) {
    body.push((lines[at] ?? "").replace(/^>\s?/, ""))
    at += 1
  }
  return { block: { kind: "quote", lines: body }, next: at }
}

const readTable = (lines: readonly string[], index: number, start: { readonly header: string[]; readonly alignments: TableAlignment[] }): Read => {
  const rows: string[][] = [start.header]
  let at = index + 2
  let row = at < lines.length ? splitTableRow(lines[at] ?? "") : null
  while (row !== null) {
    rows.push(normalizeTableRow(row, start.header.length))
    at += 1
    row = at < lines.length ? splitTableRow(lines[at] ?? "") : null
  }
  return { block: { kind: "table", alignments: start.alignments, rows }, next: at }
}

const endsParagraph = (lines: readonly string[], index: number): boolean => {
  const next = lines[index] ?? ""
  return next.trim() === "" || next.startsWith("```") || /^#{1,6}\s/.test(next) || LIST_ITEM.test(next) || next.startsWith(">") || tableStart(lines, index) !== null
}

const readParagraph = (lines: readonly string[], index: number): Read => {
  const body: string[] = [lines[index] ?? ""]
  let at = index + 1
  while (at < lines.length && !endsParagraph(lines, at)) {
    body.push(lines[at] ?? "")
    at += 1
  }
  return { block: { kind: "paragraph", lines: body }, next: at }
}

const readBlock = (lines: readonly string[], index: number): Read => {
  const line = lines[index] ?? ""
  const fence = /^```(\S*)\s*$/.exec(line)
  if (fence !== null) return readFence(lines, index, fence[1] ?? "")
  const heading = /^(#{1,6})\s+(.*)$/.exec(line)
  if (heading !== null) return { block: { kind: "heading", level: (heading[1] ?? "#").length, text: heading[2] ?? "" }, next: index + 1 }
  if (LIST_ITEM.test(line)) return readList(lines, index)
  if (line.startsWith(">")) return readQuote(lines, index)
  const table = tableStart(lines, index)
  if (table !== null) return readTable(lines, index, table)
  if (line.trim() === "") return { block: null, next: index + 1 }
  return readParagraph(lines, index)
}

export const parseMarkdownBlocks = (markdown: string): readonly MarkdownBlock[] => {
  const blocks: MarkdownBlock[] = []
  const lines = markdown.split("\n")
  let index = 0
  while (index < lines.length) {
    const read = readBlock(lines, index)
    if (read.block !== null) blocks.push(read.block)
    index = read.next
  }
  return blocks
}
