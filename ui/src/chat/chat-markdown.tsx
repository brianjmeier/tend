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

import { cx } from "../kit/cx"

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
      nodes.push(
        <code key={key} className="rounded-chip bg-hover px-1 py-px font-mono text-[0.9em]">
          {token.slice(1, -1)}
        </code>,
      )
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
        <a key={key} href={href} target="_blank" rel="noreferrer noopener" className="text-accent-text hover:underline">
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

/* The cells' alignment as utilities (an aligned column is the writer's). */
const tableCellClass = (alignment: TableAlignment): string | undefined =>
  alignment === "center" ? "text-center" : alignment === "right" ? "text-right" : undefined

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

/* The print voice on the S2 tokens (gen_s2.py para / h4): prose 13.5px at
   1.55, headings 13px/600 with the drawing's 12px above and 4px below, the
   blocks spaced by margins so they collapse the way the drawing's do. */
const CELL = "border-b border-r border-line px-[10px] py-[7px] text-left align-top last:border-r-0"

export const Markdown = ({ text }: { text: string }): ReactNode => {
  const blocks = parseBlocks(text)
  return (
    <div className="text-prose leading-[1.55] text-ink [overflow-wrap:anywhere]">
      {blocks.map((block, index) => {
        const key = `b${index}`
        switch (block.kind) {
          case "code":
            return (
              <pre
                key={key}
                className="relative my-2 overflow-x-auto rounded-card border border-line bg-paper-deep px-3 py-[10px] font-mono text-note leading-[1.5] text-ink"
              >
                {block.language !== "" ? (
                  <span className="absolute right-2 top-1 font-mono text-stamp text-muted">{block.language}</span>
                ) : null}
                <code className="whitespace-pre">{block.lines.join("\n")}</code>
                {/* the fence hasn't closed yet — the stream is still writing */}
                {block.open ? <span className="text-accent">▌</span> : null}
              </pre>
            )
          case "heading":
            return (
              <h4 key={key} className="mb-1 mt-3 text-row-title font-semibold leading-[1.4] text-ink">
                {renderInline(block.text, key)}
              </h4>
            )
          case "list": {
            const Tag = block.ordered ? "ol" : "ul"
            return (
              <Tag key={key} className={cx("my-2 pl-[22px]", block.ordered ? "list-decimal" : "list-disc")}>
                {block.items.map((item, i) => (
                  <li key={`${key}-${i}`} className="mt-[3px] first:mt-0">
                    {renderInline(item, `${key}-${i}`)}
                  </li>
                ))}
              </Tag>
            )
          }
          case "quote":
            return (
              <blockquote key={key} className="my-2 border-l-2 border-line pl-[10px] text-muted">
                {renderInline(block.lines.join(" "), key)}
              </blockquote>
            )
          case "table":
            return (
              <div className="my-2 max-w-full overflow-x-auto rounded-card border border-line" key={key}>
                <table className="w-full min-w-[36rem] border-collapse text-note leading-[1.45]">
                  <thead>
                    <tr>
                      {(block.rows[0] ?? []).map((cell, cellIndex) => (
                        <th
                          className={cx(CELL, "bg-paper-deep font-semibold", tableCellClass(block.alignments[cellIndex] ?? null))}
                          key={`${key}-head-${cellIndex}`}
                          scope="col"
                        >
                          {renderInline(cell, `${key}-head-${cellIndex}`)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="[&>tr:last-child>td]:border-b-0">
                    {block.rows.slice(1).map((row, rowIndex) => (
                      <tr key={`${key}-row-${rowIndex}`}>
                        {row.map((cell, cellIndex) => (
                          <td
                            className={cx(CELL, tableCellClass(block.alignments[cellIndex] ?? null))}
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
            return (
              <p key={key} className="my-2">
                {renderInline(block.lines.join(" "), key)}
              </p>
            )
          default:
            return null
        }
      })}
    </div>
  )
}
