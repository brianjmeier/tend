
import { createContext, useContext, type ReactNode } from "react"

import { cx } from "../../../kit/src/cx"
import { parseMarkdownBlocks, type TableAlignment } from "./chat-markdown-blocks"
import { renderMarkdownInline, renderProseAutolinks } from "./chat-markdown-inline"
import type { MachineFileLinkNotice } from "../platform/machine-file-links"
import type { ChatLinkMachine } from "./chat-markdown-links"
import { useChatSessionRefs } from "./chat-session-refs"

export type { ChatLinkMachine } from "./chat-markdown-links"

const ChatLinkMachineContext = createContext<ChatLinkMachine | undefined>(undefined)
export const ChatLinkMachineProvider = ChatLinkMachineContext.Provider

const ChatLinkNoticeContext = createContext<MachineFileLinkNotice | undefined>(undefined)
export const ChatLinkNoticeProvider = ChatLinkNoticeContext.Provider

export const ProseLinks = ({ text }: { text: string }): ReactNode => {
  const machine = useContext(ChatLinkMachineContext)
  const notice = useContext(ChatLinkNoticeContext)
  const sessions = useChatSessionRefs()
  return <>{renderProseAutolinks(text, "prose", machine, notice, sessions)}</>
}

const tableCellClass = (alignment: TableAlignment): string | undefined =>
  alignment === "center" ? "text-center" : alignment === "right" ? "text-right" : undefined

const CELL = "min-w-[8rem] max-w-[40rem] border-b border-r border-line px-[10px] py-[7px] text-left align-top last:border-r-0"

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
  const sessions = useChatSessionRefs()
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
                { }
                {block.open ? <span className="text-accent">▌</span> : null}
              </pre>
            )
          case "heading":
            return (
              <h4 key={key} className="mb-1 mt-3 text-row-title font-semibold leading-[1.4] text-ink">
                {renderMarkdownInline(block.text, key, machine, notice, sessions)}
              </h4>
            )
          case "list": {
            const Tag = block.ordered ? "ol" : "ul"
            return (
              <Tag key={key} className={cx("my-2 pl-[22px]", block.ordered ? "list-decimal" : "list-disc")}>
                {block.items.map((item, i) => (
                  <li key={`${key}-${i}`} className="mt-[3px] first:mt-0">
                    {renderMarkdownInline(item, `${key}-${i}`, machine, notice, sessions)}
                  </li>
                ))}
              </Tag>
            )
          }
          case "quote":
            return (
              <blockquote key={key} className="my-2 border-l-2 border-line pl-[10px] text-muted">
                {renderMarkdownInline(block.lines.join(" "), key, machine, notice, sessions)}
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
                          {renderMarkdownInline(cell, `${key}-head-${cellIndex}`, machine, notice, sessions)}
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
                            {renderMarkdownInline(cell, `${key}-row-${rowIndex}-${cellIndex}`, machine, notice, sessions)}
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
                {renderMarkdownInline(block.lines.join(" "), key, machine, notice, sessions)}
              </p>
            )
          default:
            return null
        }
      })}
    </div>
  )
}
