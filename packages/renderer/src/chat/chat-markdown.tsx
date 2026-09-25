/**
 * A minimal markdown renderer that tolerates a stream cut mid-thought:
 * an unterminated code fence renders as an open code block, unterminated
 * emphasis renders literally rather than eating the rest of the line.
 *
 * Deliberately small (the plan's "vendor, don't adopt" decision): paragraphs,
 * headings, unordered/ordered lists, blockquotes, fenced code, inline
 * code/bold/italic/links, and pipe tables. An address written as plain prose
 * is a link too, under the same policy an authored link answers to. No HTML
 * passthrough — model output is untrusted. Block parsing and the inline link policy live beside this
 * thin renderer; the component stays the transcript's only entry point.
 */

import { createContext, useContext, type ReactNode } from "react"

import { cx } from "../../../kit/src/cx"
import { parseMarkdownBlocks, type TableAlignment } from "./chat-markdown-blocks"
import { renderMarkdownInline, renderProseAutolinks } from "./chat-markdown-inline"
import type { MachineFileLinkNotice } from "../platform/machine-file-links"
import type { ChatLinkMachine } from "./chat-markdown-links"

export type { ChatLinkMachine } from "./chat-markdown-links"

/** The machine whose files a transcript's links name: the session surface
 *  provides it once over its rows, so every Markdown below resolves file
 *  links against the same machine. Absent (a bare render), links stay web. */
const ChatLinkMachineContext = createContext<ChatLinkMachine | undefined>(undefined)
export const ChatLinkMachineProvider = ChatLinkMachineContext.Provider

/** Where a link's refusal prints: the surface's toast (h8). The session
 *  surface provides it beside the machine; a bare render has none and the
 *  press stays silent, as it always did. */
const ChatLinkNoticeContext = createContext<MachineFileLinkNotice | undefined>(undefined)
export const ChatLinkNoticeProvider = ChatLinkNoticeContext.Provider

/** A person's own words are not Markdown — they print exactly as typed — but
 *  an address in them is still an address. This finds only addresses, and
 *  answers to the same machine and notice the transcript's Markdown does. */
export const ProseLinks = ({ text }: { text: string }): ReactNode => {
  const machine = useContext(ChatLinkMachineContext)
  const notice = useContext(ChatLinkNoticeContext)
  return <>{renderProseAutolinks(text, "prose", machine, notice)}</>
}

/* The cells' alignment as utilities (an aligned column is the writer's). */
const tableCellClass = (alignment: TableAlignment): string | undefined =>
  alignment === "center" ? "text-center" : alignment === "right" ? "text-right" : undefined

/* Auto-sized columns need a floor: otherwise a long narrative cell can
   squeeze a short heading to one character per line. The table may grow,
   but only inside its own horizontal scroller. */
const CELL = "min-w-[8rem] max-w-[40rem] border-b border-r border-line px-[10px] py-[7px] text-left align-top last:border-r-0"

/* The print voice on the S2 tokens (gen_s2.py para / h4): prose 13.5px at
   1.55, headings 13px/600 with the drawing's 12px above and 4px below, the
   blocks spaced by margins so they collapse the way the drawing's do. */
export const Markdown = ({
  text,
  machine: own,
  notice: ownNotice,
}: {
  text: string
  machine?: ChatLinkMachine
  notice?: MachineFileLinkNotice
}): ReactNode => {
  const inherited = useContext(ChatLinkMachineContext)
  const inheritedNotice = useContext(ChatLinkNoticeContext)
  const machine = own ?? inherited
  const notice = ownNotice ?? inheritedNotice
  const blocks = parseMarkdownBlocks(text)
  return (
    <div className="min-w-0 max-w-full text-prose leading-[1.55] text-ink [overflow-wrap:anywhere]">
      {blocks.map((block, index) => {
        const key = `b${index}`
        switch (block.kind) {
          case "code":
            return (
              <pre
                key={key}
                className="relative my-2 overflow-x-auto rounded-card border border-line bg-paper-deep px-3 py-[10px] font-mono text-meta leading-[1.5] text-ink"
              >
                {block.language !== "" ? (
                  <span className="absolute right-2 top-1 font-mono text-fact text-muted">{block.language}</span>
                ) : null}
                <code className="whitespace-pre">{block.lines.join("\n")}</code>
                {/* the fence hasn't closed yet — the stream is still writing */}
                {block.open ? <span className="text-accent">▌</span> : null}
              </pre>
            )
          case "heading":
            return (
              <h4 key={key} className="mb-1 mt-3 text-row-title font-semibold leading-[1.4] text-ink">
                {renderMarkdownInline(block.text, key, machine, notice)}
              </h4>
            )
          case "list": {
            const Tag = block.ordered ? "ol" : "ul"
            return (
              <Tag key={key} className={cx("my-2 pl-[22px]", block.ordered ? "list-decimal" : "list-disc")}>
                {block.items.map((item, i) => (
                  <li key={`${key}-${i}`} className="mt-[3px] first:mt-0">
                    {renderMarkdownInline(item, `${key}-${i}`, machine, notice)}
                  </li>
                ))}
              </Tag>
            )
          }
          case "quote":
            return (
              <blockquote key={key} className="my-2 border-l-2 border-line pl-[10px] text-muted">
                {renderMarkdownInline(block.lines.join(" "), key, machine, notice)}
              </blockquote>
            )
          case "table":
            return (
              <div className="my-2 w-full min-w-0 max-w-full overflow-x-auto rounded-card border border-line" key={key}>
                <table className="w-max min-w-full border-collapse text-meta leading-[1.45]">
                  <thead>
                    <tr>
                      {(block.rows[0] ?? []).map((cell, cellIndex) => (
                        <th
                          className={cx(CELL, "bg-paper-deep font-semibold", tableCellClass(block.alignments[cellIndex] ?? null))}
                          key={`${key}-head-${cellIndex}`}
                          scope="col"
                        >
                          {renderMarkdownInline(cell, `${key}-head-${cellIndex}`, machine, notice)}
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
                            {renderMarkdownInline(cell, `${key}-row-${rowIndex}-${cellIndex}`, machine, notice)}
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
                {renderMarkdownInline(block.lines.join(" "), key, machine, notice)}
              </p>
            )
          default:
            return null
        }
      })}
    </div>
  )
}
