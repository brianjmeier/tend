import { useState, type ReactNode } from "react"
import { CodePreview, Press, type ConversationToolBodyProps, type ConversationToolDiffProps } from "tend/kit"

type Json = Record<string, unknown>
const record = (value: unknown): Json | null => typeof value === "object" && value !== null && !Array.isArray(value) ? value as Json : null
const word = (value: unknown): string | null => typeof value === "string" && value !== "" ? value : null

const resultText = (content: unknown): string | null => {
  if (typeof content === "string") return content
  if (!Array.isArray(content)) return null
  const parts: string[] = []
  for (const item of content) {
    const block = record(item)
    if (block?.type !== "text" || typeof block.text !== "string") return null
    parts.push(block.text)
  }
  return parts.length === 0 ? null : parts.join("")
}

const tone = (text: string): ConversationToolDiffProps["lines"][number]["tone"] =>
  text.startsWith("+") && !text.startsWith("+++") ? "added"
    : text.startsWith("-") && !text.startsWith("---") ? "removed"
      : text.startsWith("@@") ? "hunk" : "context"

const numbered = (diff: string): ConversationToolDiffProps["lines"] => {
  let oldLine: number | null = null
  let newLine: number | null = null
  return diff.split("\n").map(text => {
    const lineTone = tone(text)
    if (lineTone === "hunk") {
      const header = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(text)
      oldLine = header ? Number(header[1]) : null
      newLine = header ? Number(header[2]) : null
      return { text, tone: lineTone, anchor: null }
    }
    if (text.startsWith("+++") || text.startsWith("---")) return { text, tone: lineTone, anchor: null }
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
const pairs = (args: Json): Pair[] | null => {
  if (Array.isArray(args.edits)) {
    const decoded: Pair[] = []
    for (const value of args.edits) {
      const edit = record(value)
      if (!edit || (edit.oldText !== undefined && typeof edit.oldText !== "string") ||
        (edit.newText !== undefined && typeof edit.newText !== "string") ||
        (edit.oldText === undefined && edit.newText === undefined)) return null
      decoded.push({ oldText: typeof edit.oldText === "string" ? edit.oldText : "", newText: typeof edit.newText === "string" ? edit.newText : "" })
    }
    return decoded.length > 0 ? decoded : null
  }
  if ((args.oldText !== undefined && typeof args.oldText !== "string") ||
    (args.newText !== undefined && typeof args.newText !== "string") ||
    (args.oldText === undefined && args.newText === undefined)) return null
  return [{ oldText: typeof args.oldText === "string" ? args.oldText : "", newText: typeof args.newText === "string" ? args.newText : "" }]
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
  const text = tool.result === null ? null : resultText(tool.result.content)

  if (tool.toolName === "edit") {
    if (tool.result === null) return <>{fallback}</>
    const path = word(args.path)
    const details = record(tool.result.details)
    const diff = word(details?.diff)
    const edits = pairs(args)
    if (!path || (!diff && !edits)) return <>{fallback}</>
    return <Diff file={path} lines={diff ? numbered(diff) : pairLines(edits!)} />
  }
  if (tool.toolName === "read") {
    const path = word(args.path)
    const skill = path === null ? null : /(?:^|\/)([^/]+)\/SKILL\.md$/.exec(path)?.[1] ?? null
    return path && text !== null ? output(path, text, skill === null ? undefined : <small>Skill · {skill}</small>) : <>{fallback}</>
  }
  if (tool.toolName === "bash") {
    const command = word(args.command)
    if (!command) return <>{fallback}</>
    return <>{output("Command", command)}{text === null ? null : output("Output", text)}</>
  }
  if (tool.toolName === "write") {
    const path = word(args.path)
    const content = typeof args.content === "string" ? args.content : null
    return path && content !== null ? output(path, content) : <>{fallback}</>
  }
  if (tool.toolName === "grep") {
    const pattern = word(args.pattern)
    if (!pattern) return <>{fallback}</>
    return <>{output("Pattern", pattern)}{text === null ? null : output("Matches", text)}</>
  }
  if (tool.toolName === "find") {
    const pattern = word(args.pattern)
    return pattern ? <>{output("Pattern", pattern)}{text === null ? null : output("Files", text)}</> : <>{fallback}</>
  }
  if (tool.toolName === "ls") {
    const path = typeof args.path === "string" ? args.path : "."
    return text === null ? <>{fallback}</> : output(path, text)
  }
  return <>{fallback}</>
}
