import { createContext, useContext, type ReactNode } from "react"

import { cx, Icon } from "../kit/icons"
import { pressClass } from "../kit/primitives"
import type { Notice } from "../kit/refusal"
import { parseMarkdownBlocks, type MarkdownBlock, type TableAlignment } from "./markdown-blocks"
import { renderMarkdownInline, renderProseAutolinks, type Links, type OpenLink } from "./markdown-inline"
import type { TendyRefs } from "./tendy-refs"

export type Outside = {
  readonly open: OpenLink
  readonly copy: (text: string) => Promise<void>
}

export type Words = Outside & { readonly notice: (notice: Notice) => void; readonly tendies: TendyRefs }

export const WordsContext = createContext<Words | null>(null)

const useWords = (): Words => {
  const words = useContext(WordsContext)
  if (words === null) throw new Error("Links and the clipboard are handed in at the app's root.")
  return words
}

const useLinks = (): Links => {
  const { open, tendies } = useWords()
  return { web: open, tendies }
}

function CodeBlock({ block }: { readonly block: Extract<MarkdownBlock, { kind: "code" }> }) {
  const { copy, notice } = useWords()
  const text = block.lines.join("\n")
  const copied = () => {
    void copy(text).then(
      () => notice({ words: block.language === "" ? "Copied" : `Copied ${block.language}`, tone: "info" }),
      () => notice({ words: "The clipboard refused", tone: "error" }),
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
        <button
          type="button"
          className={cx(pressClass("quiet"), "opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100")}
          onClick={copied}
        >
          <Icon name="copy" size={14} />
          Copy
        </button>
      </div>
    </div>
  )
}

export function ProseLinks({ text }: { readonly text: string }) {
  return <>{renderProseAutolinks(text, "prose", useLinks())}</>
}

const tableCellClass = (alignment: TableAlignment): string | null => {
  if (alignment === "center") return "text-center"
  if (alignment === "right") return "text-right"
  return null
}

const CELL = "min-w-[8rem] max-w-[40rem] border-b border-r border-line px-[10px] py-[7px] text-left align-top last:border-r-0"

export type DrawnIn = "row" | "page"

const PAGE_HEADING: readonly string[] = ["mb-2 mt-5 text-wordmark leading-[1.25]", "mb-1.5 mt-5 text-page-heading leading-[1.3]", "mb-1 mt-4 text-touch leading-[1.4]"]

const headingLook = (level: number, drawnIn: DrawnIn): string => {
  if (drawnIn === "row") return "mb-1 mt-3 text-row-title leading-[1.4]"
  return PAGE_HEADING[Math.min(level, PAGE_HEADING.length) - 1]!
}

const blockOf = (block: MarkdownBlock, key: string, links: Links, drawnIn: DrawnIn): ReactNode => {
  switch (block.kind) {
    case "code":
      return <CodeBlock key={key} block={block} />
    case "heading":
      return (
        <h4 key={key} className={cx(headingLook(block.level, drawnIn), "font-semibold text-ink")}>
          {renderMarkdownInline(block.text, key, links)}
        </h4>
      )
    case "list": {
      const Tag = block.ordered ? "ol" : "ul"
      return (
        <Tag key={key} className={cx("my-2 pl-[22px]", block.ordered ? "list-decimal" : "list-disc")}>
          {block.items.map((item, index) => (
            <li key={`${key}-${index}`} className="mt-[3px] first:mt-0">
              {renderMarkdownInline(item, `${key}-${index}`, links)}
            </li>
          ))}
        </Tag>
      )
    }
    case "quote":
      return (
        <blockquote key={key} className="my-2 border-l-2 border-line pl-[10px] text-muted">
          {renderMarkdownInline(block.lines.join(" "), key, links)}
        </blockquote>
      )
    case "table":
      return (
        <div className="my-2 w-full min-w-0 max-w-full overflow-x-auto rounded-card border border-line" key={key}>
          <table className="w-max min-w-full border-collapse text-meta leading-[1.45]">
            <thead>
              <tr>
                {(block.rows[0] ?? []).map((cell, cellIndex) => (
                  <th className={cx(CELL, "bg-paper-deep font-semibold", tableCellClass(block.alignments[cellIndex] ?? null))} key={`${key}-head-${cellIndex}`} scope="col">
                    {renderMarkdownInline(cell, `${key}-head-${cellIndex}`, links)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="[&>tr:last-child>td]:border-b-0">
              {block.rows.slice(1).map((row, rowIndex) => (
                <tr key={`${key}-row-${rowIndex}`}>
                  {row.map((cell, cellIndex) => (
                    <td className={cx(CELL, tableCellClass(block.alignments[cellIndex] ?? null))} key={`${key}-row-${rowIndex}-${cellIndex}`}>
                      {renderMarkdownInline(cell, `${key}-row-${rowIndex}-${cellIndex}`, links)}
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
          {renderMarkdownInline(block.lines.join(" "), key, links)}
        </p>
      )
  }
}

export const MARKDOWN_LOOK = "min-w-0 max-w-full text-prose leading-[1.55] text-ink [overflow-wrap:anywhere]"

export function MarkdownBlockShown({ block, index, drawnIn }: { readonly block: MarkdownBlock; readonly index: number; readonly drawnIn: DrawnIn }) {
  return blockOf(block, `b${index}`, useLinks(), drawnIn)
}

export function Markdown({ text, drawnIn }: { readonly text: string; readonly drawnIn: DrawnIn }) {
  const links = useLinks()
  return <div className={MARKDOWN_LOOK}>{parseMarkdownBlocks(text).map((block, index) => blockOf(block, `b${index}`, links, drawnIn))}</div>
}
