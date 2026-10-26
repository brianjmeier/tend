
import { createContext, useContext, type ReactNode } from "react"

import { cx } from "../../../kit/src/cx"
import { Press } from "../../../kit/src/primitives"
import { useClipboard } from "../platform/clipboard"
import { parseMarkdownBlocks, type MarkdownBlock, type TableAlignment } from "./chat-markdown-blocks"
import { renderMarkdownInline, renderProseAutolinks } from "./chat-markdown-inline"
import type { MachineFileLinkNotice } from "../platform/machine-file-links"
import type { ChatLinkMachine } from "./chat-markdown-links"
import { useChatSessionRefs } from "./chat-session-refs"

export type { ChatLinkMachine } from "./chat-markdown-links"

const ChatLinkMachineContext = createContext<ChatLinkMachine | undefined>(undefined)
export const ChatLinkMachineProvider = ChatLinkMachineContext.Provider

const ChatLinkNoticeContext = createContext<MachineFileLinkNotice | undefined>(undefined)
export const ChatLinkNoticeProvider = ChatLinkNoticeContext.Provider

export type ChatToast = (words: string, tone: "info" | "error") => void

const ChatToastContext = createContext<ChatToast | undefined>(undefined)
export const ChatToastProvider = ChatToastContext.Provider

export type ChatWholeText = () => Promise<readonly string[] | null>

const ChatWholeTextContext = createContext<ChatWholeText | null>(null)
export const ChatWholeTextProvider = ChatWholeTextContext.Provider

class CopyRefusal extends Error {}

const wholeBlockOf = (texts: readonly string[], shown: string): string => {
  const finishing = texts
    .flatMap(text => parseMarkdownBlocks(text))
    .flatMap(block => (block.kind === "code" ? [block.lines.join("\n")] : []))
    .filter(text => text.startsWith(shown))
  if (finishing.length !== 1) throw new CopyRefusal("The rest of this block could not be read")
  return finishing[0]!
}

const readWholeBlock = async (whole: ChatWholeText, shown: string): Promise<string> => {
  const texts = await whole().catch(() => { throw new CopyRefusal("The rest of this block could not be read") })
  if (texts === null) throw new CopyRefusal("This block is too large to copy here; open the full content")
  return wholeBlockOf(texts, shown)
}

function CodeBlock({ block }: { readonly block: Extract<MarkdownBlock, { kind: "code" }> }) {
  const clipboard = useClipboard()
  const toast = useContext(ChatToastContext)
  const whole = useContext(ChatWholeTextContext)
  const text = block.lines.join("\n")
  const copy = () => {
    let refused: CopyRefusal | null = null
    const full = whole === null || !block.open ? text : readWholeBlock(whole, text).catch((error: CopyRefusal) => { refused = error; throw error })
    void clipboard.write(full).then(
      () => toast?.(block.language === "" ? "Copied" : `Copied ${block.language}`, "info"),
      () => toast?.(refused?.message ?? "The clipboard refused", "error"),
    )
  }
  return (
    <div className="group relative my-2">
      <pre className="overflow-x-auto rounded-card border border-line bg-paper-deep px-3 py-[10px] font-mono text-meta leading-[1.5] text-ink">
        <code className="whitespace-pre">{text}</code>
        {block.open ? <span className="text-accent">▌</span> : null}
      </pre>
      <div className="absolute right-1 top-1 flex items-center gap-1">
        {block.language !== "" ? <span className="font-mono text-fact text-muted">{block.language}</span> : null}
        <Press
          size="sm"
          className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
          onClick={copy}
        >
          Copy
        </Press>
      </div>
    </div>
  )
}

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
            return <CodeBlock key={key} block={block} />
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
