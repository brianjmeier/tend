import { useMemo, useState } from "react"
import { javascriptLanguage } from "@codemirror/lang-javascript"
import { highlightTree, tagHighlighter, tags } from "@lezer/highlight"

import { cx } from "./cx"
import { Icon } from "./icons"
import { FOCUS_RING } from "./primitives"
import { capToolOutput, readToolOutput, type CodeLanguage, type ToolOutputBlock } from "./tool-output"

type Segment = { readonly text: string; readonly className: string | null }

const KEYWORD = "text-accent-text"
const STRING = "text-green"
const LITERAL = "text-amber"

const syntax = tagHighlighter([
  { tag: [tags.keyword, tags.modifier, tags.controlKeyword, tags.definitionKeyword, tags.operatorKeyword], class: KEYWORD },
  { tag: [tags.string, tags.regexp], class: STRING },
  { tag: [tags.number, tags.bool, tags.null, tags.atom], class: LITERAL },
  { tag: [tags.comment, tags.meta], class: "text-muted" },
])

const javascriptSegments = (source: string): Segment[] => {
  const segments: Segment[] = []
  let end = 0
  highlightTree(javascriptLanguage.parser.parse(source), syntax, (from, to, className) => {
    if (from > end) segments.push({ text: source.slice(end, from), className: null })
    segments.push({ text: source.slice(from, to), className })
    end = to
  })
  if (end < source.length) segments.push({ text: source.slice(end), className: null })
  return segments
}

const JSON_TOKEN = /("(?:[^"\\\n]|\\.)*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)/g

const jsonSegments = (source: string): Segment[] => {
  const segments: Segment[] = []
  let end = 0
  for (const match of source.matchAll(JSON_TOKEN)) {
    const at = match.index
    if (at > end) segments.push({ text: source.slice(end, at), className: null })
    const key = match[2] !== undefined
    if (match[1] !== undefined) segments.push({ text: match[1], className: key ? KEYWORD : STRING })
    if (key) segments.push({ text: match[2]!, className: null })
    if (match[3] !== undefined) segments.push({ text: match[3], className: LITERAL })
    end = at + match[0].length
  }
  if (end < source.length) segments.push({ text: source.slice(end), className: null })
  return segments
}

const SEGMENTS_OF: Readonly<Record<CodeLanguage, (source: string) => Segment[]>> = {
  javascript: javascriptSegments,
  json: jsonSegments,
  plain: source => [{ text: source, className: null }],
}

const linesOf = (segments: readonly Segment[]): Segment[][] => {
  const lines: Segment[][] = [[]]
  for (const segment of segments) {
    segment.text.split("\n").forEach((text, index) => {
      if (index > 0) lines.push([])
      if (text !== "") lines[lines.length - 1]!.push({ text, className: segment.className })
    })
  }
  return lines
}

function CodeLines({ source, language, numbered, caret }: {
  readonly source: string
  readonly language: CodeLanguage
  readonly numbered: boolean
  readonly caret: boolean
}) {
  const lines = useMemo(() => linesOf(SEGMENTS_OF[language](source)), [source, language])
  return <div aria-label="Code" className={cx("grid min-w-0 gap-x-3", numbered ? "grid-cols-[auto_minmax(0,1fr)]" : "grid-cols-[minmax(0,1fr)]")}>
    {lines.map((line, index) => <div key={index} className="contents">
      {numbered ? <span aria-hidden="true" className="select-none text-right text-faint">{index + 1}</span> : null}
      <div className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">
        {line.length === 0 ? " " : line.map((segment, at) => segment.className === null ? segment.text : <span key={at} className={segment.className}>{segment.text}</span>)}
        {caret && index === lines.length - 1 ? <span aria-hidden="true" data-code-caret="" className="inline-block h-[1em] w-px align-text-bottom bg-accent" /> : null}
      </div>
    </div>)}
  </div>
}

const PREVIEW_CHARS = 4096
const CODE_TYPE = "min-w-0 rounded-row px-3 py-2 font-mono text-meta leading-[1.6] text-ink"
const CODE_BOX = `${CODE_TYPE} bg-hover`
const OUTPUT_BOX = `${CODE_TYPE} border border-line`
const ALIGNED = /\S(?: {2,}|\t)\S/

function ShowAll({ open, lines, onToggle }: { readonly open: boolean; readonly lines: number; readonly onToggle: () => void }) {
  return <button type="button" aria-expanded={open} onClick={onToggle} className={cx("inline-flex h-6 cursor-pointer items-center gap-1.5 self-start rounded-chip border-0 bg-transparent px-1 text-meta text-muted hover:bg-hover hover:text-ink", FOCUS_RING)}>
    <Icon name="chevron_d" size={12} className={open ? "rotate-180" : ""} />
    {open ? "Show less" : `Show all ${lines} lines`}
  </button>
}

export function CodePreview({ source, streaming = false, maxLines = 12 }: {
  readonly source: string
  readonly streaming?: boolean
  readonly maxLines?: number
}) {
  const [all, setAll] = useState(false)
  const lines = source.split("\n")
  const first = lines.slice(0, maxLines).join("\n").slice(0, PREVIEW_CHARS)
  const cut = first.length < source.length
  const shown = all && !streaming ? source : first
  const caret = streaming && shown.length === source.length
  return <div className="my-2 flex min-w-0 flex-col gap-1" data-code-preview="">
    <div className={CODE_BOX}><CodeLines source={shown} language="javascript" numbered={lines.length > 1} caret={caret} /></div>
    {cut && !streaming ? <ShowAll open={all} lines={lines.length} onToggle={() => setAll(open => !open)} /> : null}
  </div>
}

function OutputBlock({ block, tone }: { readonly block: ToolOutputBlock; readonly tone: "plain" | "error" }) {
  if (block.kind === "code") return <div className={OUTPUT_BOX}><CodeLines source={block.text} language={block.language} numbered={false} caret={false} /></div>
  return <p className={cx("m-0 min-w-0 whitespace-pre-wrap text-meta leading-[1.6] [overflow-wrap:anywhere]", ALIGNED.test(block.text) && "font-mono", tone === "error" ? "text-red" : "text-ink")}>{block.text}</p>
}

export function ToolOutput({ text, tone = "plain", maxRows = 12 }: {
  readonly text: string
  readonly tone?: "plain" | "error"
  readonly maxRows?: number
}) {
  const [all, setAll] = useState(false)
  const blocks = useMemo(() => readToolOutput(text), [text])
  const capped = capToolOutput(blocks, maxRows)
  const lines = blocks.reduce((total, block) => total + block.text.split("\n").length, 0)
  return <div className="my-2 flex min-w-0 flex-col gap-2" data-tool-output="">
    {(all ? blocks : capped.blocks).map((block, index) => <OutputBlock key={index} block={block} tone={tone} />)}
    {capped.cut ? <ShowAll open={all} lines={lines} onToggle={() => setAll(open => !open)} /> : null}
  </div>
}
