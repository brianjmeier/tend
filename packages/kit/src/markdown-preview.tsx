/**
 * A Markdown file read as prose: the buffer parsed by the same lezer
 * grammar the editor highlights it with (CommonMark with GitHub's tables,
 * task lists and strikethrough) and drawn as ordinary elements in the
 * kit's type. Nothing is fetched and nothing is executed — raw HTML in the
 * file is printed as the text it is, never mounted — and a link opens the
 * way every link in the kit does. The preview is a READING surface: what
 * the buffer says right now, unsaved typing included.
 */

import { Fragment, memo, useMemo, type ReactNode } from "react"

import { GFM, parser as commonmark } from "@lezer/markdown"
import type { SyntaxNode } from "@lezer/common"

import { cx } from "./cx"

export const isMarkdownPath = (path: string): boolean => /\.(md|markdown|mdx)$/i.test(path)

const parser = commonmark.configure([GFM])

/** Marks are the syntax a reader does not see: `#`, `*`, backticks, the
 *  brackets of a link, a list's bullet. */
const MARKS = new Set(["HeaderMark", "EmphasisMark", "CodeMark", "LinkMark", "QuoteMark", "ListMark", "StrikethroughMark", "TaskMarker", "TableDelimiter", "URL", "LinkTitle"])

/** The source the tree was parsed from. */
type Walk = { readonly text: string }

const textOf = (walk: Walk, node: SyntaxNode): string => walk.text.slice(node.from, node.to)

const Anchor = ({ href, children }: { readonly href: string; readonly children: ReactNode }) => (
  <a href={href} target="_blank" rel="noreferrer" className="text-accent-text underline decoration-line-strong underline-offset-2">
    {children}
  </a>
)

/** A node's children, in order, as React nodes — text between children is
 *  the node's own words. */
const inline = (walk: Walk, node: SyntaxNode, keyed: string): ReactNode[] => {
  const parts: ReactNode[] = []
  let at = node.from
  let index = 0
  /* The space after a mark (`# `, `[x] `, `> `) is the mark's, not the words'. */
  let afterMark = false
  const words = (from: number, to: number) => {
    const text = walk.text.slice(from, to)
    parts.push(afterMark && text.startsWith(" ") ? text.slice(1) : text)
  }
  for (let child = node.firstChild; child !== null; child = child.nextSibling) {
    if (child.from > at) words(at, child.from)
    const drawn = render(walk, child, `${keyed}-${index}`)
    if (drawn !== null) parts.push(<Fragment key={`${keyed}-${index++}`}>{drawn}</Fragment>)
    afterMark = MARKS.has(child.name)
    at = child.to
  }
  if (node.to > at) words(at, node.to)
  return parts
}

const hrefOf = (walk: Walk, node: SyntaxNode): string | undefined => {
  const url = node.getChild("URL")
  return url === null ? undefined : textOf(walk, url)
}

/** A safe href: http(s), mailto and relative paths; anything with another
 *  scheme (javascript:, data:) is printed as text. */
const SAFE_HREF = /^(https?:|mailto:|#|\.{0,2}\/|[^:]+$)/i

const render = (walk: Walk, node: SyntaxNode, keyed: string): ReactNode => {
  const name = node.name
  if (MARKS.has(name)) return null
  switch (name) {
    case "Document":
      return blocks(walk, node, keyed)
    case "Paragraph":
      return <p className="my-2 first:mt-0 last:mb-0">{inline(walk, node, keyed)}</p>
    case "ATXHeading1":
    case "SetextHeading1":
      return <h1 className="mb-3 mt-5 text-[1.5em] font-semibold leading-tight first:mt-0">{inline(walk, node, keyed)}</h1>
    case "ATXHeading2":
    case "SetextHeading2":
      return <h2 className="mb-2 mt-5 text-[1.25em] font-semibold leading-tight first:mt-0">{inline(walk, node, keyed)}</h2>
    case "ATXHeading3":
      return <h3 className="mb-2 mt-4 text-[1.1em] font-semibold first:mt-0">{inline(walk, node, keyed)}</h3>
    case "ATXHeading4":
    case "ATXHeading5":
    case "ATXHeading6":
      return <h4 className="mb-1 mt-3 font-semibold first:mt-0">{inline(walk, node, keyed)}</h4>
    case "Blockquote":
      return <blockquote className="my-2 border-l-2 border-line-strong pl-3 text-muted">{blocks(walk, node, keyed)}</blockquote>
    case "FencedCode":
    case "CodeBlock": {
      const code = node.getChild("CodeText")
      const info = node.getChild("CodeInfo")
      return (
        <pre className="my-2 overflow-auto rounded-press bg-paper px-3 py-2 font-mono text-meta leading-[1.5]" data-language={info === null ? undefined : textOf(walk, info)}>
          {code === null ? "" : textOf(walk, code)}
        </pre>
      )
    }
    case "HTMLBlock":
      return <pre className="my-2 whitespace-pre-wrap font-mono text-meta text-muted">{textOf(walk, node)}</pre>
    case "HorizontalRule":
      return <hr className="my-4 border-0 border-t border-line" />
    case "BulletList":
      return <ul className="my-2 list-disc pl-5">{blocks(walk, node, keyed)}</ul>
    case "OrderedList": {
      const first = node.getChild("ListItem")?.getChild("ListMark")
      const start = first === null || first === undefined ? 1 : Number.parseInt(textOf(walk, first), 10)
      return (
        <ol className="my-2 list-decimal pl-5" start={Number.isSafeInteger(start) && start !== 1 ? start : undefined}>
          {blocks(walk, node, keyed)}
        </ol>
      )
    }
    case "ListItem": {
      const task = node.getChild("Task")
      const marker = task?.getChild("TaskMarker")
      const checked = marker === null || marker === undefined ? undefined : /x/i.test(textOf(walk, marker))
      return (
        <li className={cx("my-[2px]", checked !== undefined && "list-none -ml-5")}>
          {checked === undefined ? null : <input type="checkbox" checked={checked} readOnly className="mr-2 align-middle" aria-label={checked ? "done" : "to do"} />}
          {blocks(walk, node, keyed)}
        </li>
      )
    }
    case "Task":
      return inline(walk, node, keyed)
    case "Emphasis":
      return <em>{inline(walk, node, keyed)}</em>
    case "StrongEmphasis":
      return <strong className="font-semibold">{inline(walk, node, keyed)}</strong>
    case "Strikethrough":
      return <s>{inline(walk, node, keyed)}</s>
    case "InlineCode":
      return <code className="rounded-press bg-paper px-1 font-mono text-[0.92em]">{inline(walk, node, keyed)}</code>
    case "Link": {
      const href = hrefOf(walk, node)
      const safe = href !== undefined && SAFE_HREF.test(href)
      return safe ? <Anchor href={href}>{inline(walk, node, keyed)}</Anchor> : <span className="text-accent-text">{inline(walk, node, keyed)}</span>
    }
    case "Autolink": {
      const href = textOf(walk, node).replace(/^<|>$/g, "")
      return SAFE_HREF.test(href) ? <Anchor href={href}>{href}</Anchor> : href
    }
    case "Image": {
      const alt = inline(walk, node, keyed)
      return <span className="text-muted">[image: {alt}]</span>
    }
    case "HTMLTag":
    case "Entity":
    case "Escape":
      return textOf(walk, node)
    case "HardBreak":
      return <br />
    case "Table":
      return (
        <div className="my-2 overflow-auto">
          <table className="border-collapse text-[0.95em]">{blocks(walk, node, keyed)}</table>
        </div>
      )
    case "TableHeader":
      return (
        <thead>
          <tr>{cells(walk, node, keyed, true)}</tr>
        </thead>
      )
    case "TableRow":
      return <tr>{cells(walk, node, keyed, false)}</tr>
    case "TableCell":
      return inline(walk, node, keyed)
    default:
      return inline(walk, node, keyed)
  }
}

const cells = (walk: Walk, row: SyntaxNode, keyed: string, head: boolean): ReactNode[] => {
  const out: ReactNode[] = []
  let index = 0
  for (let child = row.firstChild; child !== null; child = child.nextSibling) {
    if (child.name !== "TableCell") continue
    const Cell = head ? "th" : "td"
    out.push(
      <Cell key={`${keyed}-${index++}`} className={cx("border border-line px-2 py-1 text-left align-top", head && "bg-paper font-semibold")}>
        {inline(walk, child, `${keyed}-${index}`)}
      </Cell>,
    )
  }
  return out
}

/** A table's rows come as TableHeader / TableDelimiter / TableRow siblings:
 *  the body rows are gathered under one `tbody`. */
const blocks = (walk: Walk, node: SyntaxNode, keyed: string): ReactNode[] => {
  const out: ReactNode[] = []
  const body: ReactNode[] = []
  let index = 0
  for (let child = node.firstChild; child !== null; child = child.nextSibling) {
    const drawn = render(walk, child, `${keyed}-${index}`)
    if (drawn === null) continue
    if (child.name === "TableRow") body.push(<Fragment key={`${keyed}-${index++}`}>{drawn}</Fragment>)
    else out.push(<Fragment key={`${keyed}-${index++}`}>{drawn}</Fragment>)
  }
  if (body.length > 0) out.push(<tbody key={`${keyed}-body`}>{body}</tbody>)
  return out
}

/** Parsed once per text: the host re-renders for many reasons that are
 *  not the buffer's, and a re-parse for each would be wasted. */
export const MarkdownPreview = memo(function MarkdownPreview({ text, className }: { readonly text: string; readonly className?: string }) {
  const drawn = useMemo(() => render({ text }, parser.parse(text).topNode, "md"), [text])
  return (
    <div data-markdown-preview="" className={cx("min-h-0 flex-1 overflow-auto px-5 py-4 text-ui leading-[1.6] text-ink", className)}>
      {drawn}
    </div>
  )
})
