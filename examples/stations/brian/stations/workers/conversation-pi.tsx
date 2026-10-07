import { useState, type ReactNode } from "react"
import { CodePreview, Press, type ConversationToolBodyProps, type ConversationToolDiffProps } from "tend/kit"

type Json = Record<string, unknown>
const record = (value: unknown): Json | null => typeof value === "object" && value !== null && !Array.isArray(value) ? value as Json : null
const word = (value: unknown): string | null => typeof value === "string" && value !== "" ? value : null

const textBlockOf = (item: unknown): string | null => {
  const block = record(item)
  return block?.type === "text" && typeof block.text === "string" ? block.text : null
}
const resultText = (content: unknown): string | null => {
  if (typeof content === "string") return content
  if (!Array.isArray(content)) return null
  const blocks = content.map(textBlockOf)
  const isText = (block: string | null): block is string => block !== null
  return blocks.length > 0 && blocks.every(isText) ? blocks.join("") : null
}

type Tone = ConversationToolDiffProps["lines"][number]["tone"]
const isFileHeader = (text: string): boolean => text.startsWith("+++") || text.startsWith("---")
const toneOf = (text: string): Tone => {
  if (isFileHeader(text)) return "context"
  if (text.startsWith("+")) return "added"
  if (text.startsWith("-")) return "removed"
  if (text.startsWith("@@")) return "hunk"
  return "context"
}

const numbered = (diff: string): ConversationToolDiffProps["lines"] => {
  let oldLine: number | null = null
  let newLine: number | null = null
  return diff.split("\n").map(text => {
    const lineTone = toneOf(text)
    if (lineTone === "hunk") {
      const header = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(text)
      oldLine = header ? Number(header[1]) : null
      newLine = header ? Number(header[2]) : null
      return { text, tone: lineTone, anchor: null }
    }
    if (isFileHeader(text)) return { text, tone: lineTone, anchor: null }
    let anchor: string | null = null
    if (lineTone === "added") {
      anchor = newLine === null ? null : String(newLine++)
    } else if (lineTone === "removed") {
      anchor = oldLine === null ? null : `-${oldLine++}`
    } else {
      anchor = newLine === null ? null : String(newLine)
      if (newLine !== null) newLine++
      if (oldLine !== null) oldLine++
    }
    return { text, tone: lineTone, anchor }
  })
}

type Pair = { oldText: string; newText: string }
const pairOf = (edit: Json): Pair | null => {
  const isSide = (value: unknown): value is string | undefined => value === undefined || typeof value === "string"
  if (!isSide(edit.oldText) || !isSide(edit.newText) || (edit.oldText === undefined && edit.newText === undefined)) return null
  return { oldText: edit.oldText ?? "", newText: edit.newText ?? "" }
}
const pairs = (args: Json): Pair[] | null => {
  if (!Array.isArray(args.edits)) {
    const pair = pairOf(args)
    return pair === null ? null : [pair]
  }
  const decoded = args.edits.map((value) => { const edit = record(value); return edit === null ? null : pairOf(edit) })
  const isPair = (pair: Pair | null): pair is Pair => pair !== null
  return decoded.length > 0 && decoded.every(isPair) ? decoded : null
}
const pairLines = (values: readonly Pair[]): ConversationToolDiffProps["lines"] => values.flatMap(pair => [
  ...pair.oldText.split("\n").filter((_, index) => pair.oldText !== "" || index > 0).map(text => ({ text: `-${text}`, tone: "removed" as const, anchor: null })),
  ...pair.newText.split("\n").filter((_, index) => pair.newText !== "" || index > 0).map(text => ({ text: `+${text}`, tone: "added" as const, anchor: null })),
])

const OUTPUT_PREVIEW_CHARS = 4096
function Output({ label, value, aside }: { readonly label: string; readonly value: string; readonly aside?: ReactNode }) {
  const [expanded, setExpanded] = useState(false)
  const limited = value.length > OUTPUT_PREVIEW_CHARS
  return <section><strong>{label}</strong>{aside}<pre className="max-h-[320px] overflow-auto whitespace-pre-wrap break-words font-mono">{expanded ? value : value.slice(0, OUTPUT_PREVIEW_CHARS)}</pre>{limited ? <Press kind="ghost" size="sm" onClick={() => setExpanded(open => !open)}>{expanded ? "Show output preview" : "Show complete output"}</Press> : null}</section>
}
const output = (label: string, value: string, aside?: ReactNode): ReactNode => <Output label={label} value={value} aside={aside} />

type ToolFacts = {
  readonly args: Json
  readonly text: string | null
  readonly result: ConversationToolBodyProps["tool"]["result"]
  readonly Diff: ConversationToolBodyProps["Diff"]
}
const patternBody = (found: string) => ({ args, text }: ToolFacts): ReactNode | null => {
  const pattern = word(args.pattern)
  return pattern === null ? null : <>{output("Pattern", pattern)}{text === null ? null : output(found, text)}</>
}
const BODY_OF_TOOL: Readonly<Record<string, (facts: ToolFacts) => ReactNode | null>> = {
  edit: ({ args, result, Diff }) => {
    if (result === null) return null
    const path = word(args.path)
    const diff = word(record(result.details)?.diff)
    const edits = pairs(args)
    if (path === null || (diff === null && edits === null)) return null
    return <Diff file={path} lines={diff === null ? pairLines(edits!) : numbered(diff)} />
  },
  read: ({ args, text }) => {
    const path = word(args.path)
    if (path === null || text === null) return null
    const skill = /(?:^|\/)([^/]+)\/SKILL\.md$/.exec(path)?.[1] ?? null
    return output(path, text, skill === null ? undefined : <small>Skill · {skill}</small>)
  },
  bash: ({ args, text }) => {
    const command = word(args.command)
    return command === null ? null : <>{output("Command", command)}{text === null ? null : output("Output", text)}</>
  },
  write: ({ args }) => {
    const path = word(args.path)
    const content = typeof args.content === "string" ? args.content : null
    return path === null || content === null ? null : output(path, content)
  },
  grep: patternBody("Matches"),
  find: patternBody("Files"),
  ls: ({ args, text }) => {
    const path = typeof args.path === "string" ? args.path : "."
    return text === null ? null : output(path, text)
  },
}

export function PiConversationTool(props: ConversationToolBodyProps) {
  const code = record(props.tool.call?.arguments)?.code
  if (props.tool.toolName === "codemode" && props.tool.inputCompleteness === "preview" && props.tool.phase === "running" && code === undefined && props.tool.result === null) return <p className="mb-1 text-meta font-medium text-muted">codemode</p>
  const readable = props.tool.result === null || resultText(props.tool.result.content) !== null
  return props.tool.toolName === "codemode" && typeof code === "string" && props.tool.phase !== "unknown" && readable ? <><p className="mb-1 text-meta font-medium text-muted">codemode</p><PiConversationToolBody {...props} /></> : <>{props.fallback}</>
}

export function PiConversationToolBody({ tool, fallback, original, Diff }: ConversationToolBodyProps) {
  const code = record(tool.call?.arguments)?.code
  if (tool.toolName === "codemode" && typeof code === "string" && tool.phase !== "unknown") {
    const text = tool.result === null ? tool.partialText : resultText(tool.result.content)
    if (tool.result !== null && text === null) return <>{fallback}</>
    return <><CodePreview source={code} streaming={tool.inputCompleteness === "preview" && tool.result === null} />{text ? <pre className={`my-2 max-h-[320px] overflow-auto whitespace-pre-wrap break-words font-mono text-meta ${tool.result?.isError ? "text-red" : "text-muted"}`}>{text}</pre> : null}{tool.result === null ? null : <details className="my-1 text-meta text-muted"><summary className="cursor-pointer">Original tool data</summary>{original ?? fallback}</details>}</>
  }
  if (tool.phase === "unknown" || tool.call?.completeness !== "complete") return <>{fallback}</>
  if (tool.result !== null && (tool.result.completeness !== "complete" || tool.result.isError === true)) return <>{fallback}</>
  const args = record(tool.call.arguments)
  if (!args || tool.toolName === null) return <>{fallback}</>
  const body = BODY_OF_TOOL[tool.toolName]
  const drawn = body === undefined ? null : body({ args, text: tool.result === null ? null : resultText(tool.result.content), result: tool.result, Diff })
  return drawn === null ? <>{fallback}</> : <>{drawn}</>
}
