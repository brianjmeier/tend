/** Pure block parsing for the deliberately small chat Markdown dialect. */

export type TableAlignment = "left" | "center" | "right" | null

export type MarkdownBlock =
  | { kind: "code"; language: string; lines: string[]; open: boolean }
  | { kind: "heading"; level: number; text: string }
  | { kind: "list"; ordered: boolean; items: string[] }
  | { kind: "quote"; lines: string[] }
  | { kind: "table"; alignments: TableAlignment[]; rows: string[][] }
  | { kind: "paragraph"; lines: string[] }

const splitTableRow = (line: string): string[] | null => {
  const source = line.trim()
  const cells: string[] = []
  let cell = ""
  let codeFence = 0
  let sawDivider = false

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index] ?? ""
    if (character === "\\" && source[index + 1] === "|") {
      cell += "|"
      index += 1
      continue
    }
    if (character === "`") {
      let run = 1
      while (source[index + run] === "`") run += 1
      if (codeFence === 0) codeFence = run
      else if (codeFence === run) codeFence = 0
      cell += "`".repeat(run)
      index += run - 1
      continue
    }
    if (character === "|" && codeFence === 0) {
      cells.push(cell.trim())
      cell = ""
      sawDivider = true
      continue
    }
    cell += character
  }
  cells.push(cell.trim())

  if (!sawDivider) return null
  if (cells[0] === "") cells.shift()
  if (cells.at(-1) === "") cells.pop()
  return cells.length > 0 ? cells : null
}

const tableAlignments = (
  line: string,
  width: number,
): TableAlignment[] | null => {
  const cells = splitTableRow(line)
  if (cells === null || cells.length !== width) return null
  if (!cells.every((cell) => /^:?-{3,}:?$/.test(cell))) return null
  return cells.map((cell) => {
    const left = cell.startsWith(":")
    const right = cell.endsWith(":")
    if (left && right) return "center"
    if (right) return "right"
    if (left) return "left"
    return null
  })
}

const normalizeTableRow = (cells: string[], width: number): string[] =>
  Array.from({ length: width }, (_, index) => cells[index] ?? "")

const tableStart = (
  lines: string[],
  index: number,
): { header: string[]; alignments: TableAlignment[] } | null => {
  const header = splitTableRow(lines[index] ?? "")
  if (header === null) return null
  const alignments = tableAlignments(lines[index + 1] ?? "", header.length)
  return alignments === null ? null : { header, alignments }
}

export const parseMarkdownBlocks = (markdown: string): MarkdownBlock[] => {
  const blocks: MarkdownBlock[] = []
  const lines = markdown.split("\n")
  let index = 0
  while (index < lines.length) {
    const line = lines[index] ?? ""
    const fence = /^```(\S*)\s*$/.exec(line)
    if (fence !== null) {
      const body: string[] = []
      index += 1
      let closed = false
      while (index < lines.length) {
        const next = lines[index] ?? ""
        if (/^```\s*$/.test(next)) {
          closed = true
          index += 1
          break
        }
        body.push(next)
        index += 1
      }
      blocks.push({
        kind: "code",
        language: fence[1] ?? "",
        lines: body,
        open: !closed,
      })
      continue
    }
    const heading = /^(#{1,4})\s+(.*)$/.exec(line)
    if (heading !== null) {
      blocks.push({
        kind: "heading",
        level: (heading[1] ?? "#").length,
        text: heading[2] ?? "",
      })
      index += 1
      continue
    }
    const listMatch = /^\s*([-*]|\d+[.)])\s+/.exec(line)
    if (listMatch !== null) {
      const ordered = /^\s*\d/.test(line)
      const items: string[] = []
      while (index < lines.length) {
        const item = /^\s*(?:[-*]|\d+[.)])\s+(.*)$/.exec(lines[index] ?? "")
        if (item === null) break
        items.push(item[1] ?? "")
        index += 1
      }
      blocks.push({ kind: "list", ordered, items })
      continue
    }
    if (line.startsWith(">")) {
      const body: string[] = []
      while (index < lines.length && (lines[index] ?? "").startsWith(">")) {
        body.push((lines[index] ?? "").replace(/^>\s?/, ""))
        index += 1
      }
      blocks.push({ kind: "quote", lines: body })
      continue
    }
    const table = tableStart(lines, index)
    if (table !== null) {
      const rows = [table.header]
      index += 2
      while (index < lines.length) {
        const row = splitTableRow(lines[index] ?? "")
        if (row === null) break
        rows.push(normalizeTableRow(row, table.header.length))
        index += 1
      }
      blocks.push({ kind: "table", alignments: table.alignments, rows })
      continue
    }
    if (line.trim() === "") {
      index += 1
      continue
    }
    const body: string[] = []
    /* Guarantee progress: the first line is consumed unconditionally, so a
       line no branch claims (e.g. "```js extra") can never stall the loop. */
    body.push(line)
    index += 1
    while (index < lines.length) {
      const next = lines[index] ?? ""
      if (
        next.trim() === "" ||
        next.startsWith("```") ||
        /^#{1,4}\s/.test(next) ||
        /^\s*([-*]|\d+[.)])\s+/.test(next) ||
        next.startsWith(">") ||
        tableStart(lines, index) !== null
      ) {
        break
      }
      body.push(next)
      index += 1
    }
    blocks.push({ kind: "paragraph", lines: body })
  }
  return blocks
}
