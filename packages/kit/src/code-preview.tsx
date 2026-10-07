import { useMemo, type ReactNode } from "react"
import { javascriptLanguage } from "@codemirror/lang-javascript"
import { highlightTree, tagHighlighter, tags } from "@lezer/highlight"

const syntax = tagHighlighter([
  { tag: [tags.keyword, tags.modifier, tags.controlKeyword, tags.definitionKeyword, tags.operatorKeyword], class: "text-accent-text" },
  { tag: [tags.string, tags.regexp], class: "text-green" },
  { tag: [tags.number, tags.bool, tags.null, tags.atom], class: "text-amber" },
  { tag: [tags.comment, tags.meta], class: "text-muted" },
])

const highlighted = (source: string): ReactNode => {
  const spans: ReactNode[] = []
  let end = 0
  highlightTree(javascriptLanguage.parser.parse(source), syntax, (from, to, className) => {
    if (from > end) spans.push(source.slice(end, from))
    spans.push(<span key={from} className={className}>{source.slice(from, to)}</span>)
    end = to
  })
  if (end < source.length) spans.push(source.slice(end))
  return spans
}

export function CodePreview({ source, streaming = false, maxLines = 12 }: {
  readonly source: string
  readonly streaming?: boolean
  readonly maxLines?: number
}) {
  const shown = source.slice(0, 8192).split("\n", maxLines).join("\n")
  const code = useMemo(() => highlighted(shown), [shown])
  const caret = streaming && shown.length === source.length
  return <div className="my-2 flex min-w-0 gap-4 font-mono text-meta leading-[1.6] text-ink" data-code-preview="">
    <pre aria-hidden="true" className="m-0 shrink-0 select-none text-right text-faint">{Array.from({ length: shown.split("\n").length }, (_, index) => index + 1).join("\n")}</pre>
    <pre className="m-0 min-w-0 max-h-[320px] overflow-auto whitespace-pre" aria-label="Code">{code}{caret ? <span aria-hidden="true" data-code-caret="" className="inline-block h-[1em] w-px align-text-bottom bg-accent" /> : null}</pre>
  </div>
}
