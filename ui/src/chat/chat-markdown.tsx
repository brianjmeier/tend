/**
 * A minimal markdown renderer that tolerates a stream cut mid-thought:
 * an unterminated code fence renders as an open code block, unterminated
 * emphasis renders literally rather than eating the rest of the line.
 *
 * Deliberately small (the plan's "vendor, don't adopt" decision): paragraphs,
 * headings, unordered/ordered lists, blockquotes, fenced code, inline
 * code/bold/italic/links, and pipe tables. No HTML passthrough — model output
 * is untrusted.
 */

import type { ReactNode } from "react"

/* ————— inline ————— */

const INLINE_PATTERN =
  /(`[^`\n]*`)|(\*\*[^*\n]+\*\*)|(\*[^*\n]+\*)|(\[[^\]\n]+\]\([^)\s]+\))/

const SAFE_HREF = /^(https?:|mailto:|#|\/|\.\/)/i
const safeHref = (href: string): string => (SAFE_HREF.test(href) ? href : "#")

const renderInline = (text: string, keyPrefix: string): ReactNode[] => {
  const nodes: ReactNode[] = []
  let last = 0
  let match: RegExpExecArray | null
  let count = 0
  /* A local instance: renderInline recurses for bold/italic, and a shared
     global regex's lastIndex would be clobbered mid-loop — the outer exec
     restarts at 0 and re-matches the same token forever. */
  const pattern = new RegExp(INLINE_PATTERN.source, "g")
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) nodes.push(text.slice(last, match.index))
    const token = match[0]
    const key = `${keyPrefix}-i${(count += 1)}`
    if (token.startsWith("`")) {
      nodes.push(<code key={key}>{token.slice(1, -1)}</code>)
    } else if (token.startsWith("**")) {
      nodes.push(<strong key={key}>{renderInline(token.slice(2, -2), key)}</strong>)
    } else if (token.startsWith("*")) {
      nodes.push(<em key={key}>{renderInline(token.slice(1, -1), key)}</em>)
    } else {
      const split = token.indexOf("](")
      const label = token.slice(1, split)
      /* href is model-authored: only http(s), mailto, and same-page paths
         may become live links — javascript:/data:/vbscript: fall to "#". */
      const href = safeHref(token.slice(split + 2, -1))
      nodes.push(
        <a key={key} href={href} target="_blank" rel="noreferrer noopener">
          {label}
        </a>,
      )
    }
    last = match.index + token.length
  }
  if (last < text.length) nodes.push(text.slice(last))
  return nodes
}

/* ————— blocks ————— */

type Block =
  | { kind: "code"; language: string; lines: string[]; open: boolean }
  | { kind: "heading"; level: number; text: string }
  | { kind: "list"; ordered: boolean; items: string[] }
  | { kind: "quote"; lines: string[] }
  | { kind: "table"; alignments: TableAlignment[]; rows: string[][] }
  | { kind: "paragraph"; lines: string[] }

type TableAlignment = "left" | "center" | "right" | null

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

const tableAlignments = (line: string, width: number): TableAlignment[] | null => {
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

const tableCellClass = (alignment: TableAlignment): string | undefined =>
  alignment === null ? undefined : `chat-markdown__cell--${alignment}`

const parseBlocks = (markdown: string): Block[] => {
  const blocks: Block[] = []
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
      blocks.push({ kind: "code", language: fence[1] ?? "", lines: body, open: !closed })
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

export const Markdown = ({ text }: { text: string }): ReactNode => {
  const blocks = parseBlocks(text)
  return (
    <div className="chat-markdown">
      {blocks.map((block, index) => {
        const key = `b${index}`
        switch (block.kind) {
          case "code":
            return (
              <pre key={key} data-open={block.open ? "" : undefined}>
                {block.language !== "" ? (
                  <span className="chat-markdown__lang">{block.language}</span>
                ) : null}
                <code>{block.lines.join("\n")}</code>
              </pre>
            )
          case "heading":
            return block.level === 1 ? (
              <h3 key={key}>{renderInline(block.text, key)}</h3>
            ) : (
              <h4 key={key}>{renderInline(block.text, key)}</h4>
            )
          case "list":
            return block.ordered ? (
              <ol key={key}>
                {block.items.map((item, i) => (
                  <li key={`${key}-${i}`}>{renderInline(item, `${key}-${i}`)}</li>
                ))}
              </ol>
            ) : (
              <ul key={key}>
                {block.items.map((item, i) => (
                  <li key={`${key}-${i}`}>{renderInline(item, `${key}-${i}`)}</li>
                ))}
              </ul>
            )
          case "quote":
            return <blockquote key={key}>{renderInline(block.lines.join(" "), key)}</blockquote>
          case "table":
            return (
              <div className="chat-markdown__table-scroll" key={key}>
                <table>
                  <thead>
                    <tr>
                      {(block.rows[0] ?? []).map((cell, cellIndex) => (
                        <th
                          className={tableCellClass(block.alignments[cellIndex] ?? null)}
                          key={`${key}-head-${cellIndex}`}
                          scope="col"
                        >
                          {renderInline(cell, `${key}-head-${cellIndex}`)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.slice(1).map((row, rowIndex) => (
                      <tr key={`${key}-row-${rowIndex}`}>
                        {row.map((cell, cellIndex) => (
                          <td
                            className={tableCellClass(block.alignments[cellIndex] ?? null)}
                            key={`${key}-row-${rowIndex}-${cellIndex}`}
                          >
                            {renderInline(cell, `${key}-row-${rowIndex}-${cellIndex}`)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          case "paragraph":
            return <p key={key}>{renderInline(block.lines.join(" "), key)}</p>
          default:
            return null
        }
      })}
    </div>
  )
}
