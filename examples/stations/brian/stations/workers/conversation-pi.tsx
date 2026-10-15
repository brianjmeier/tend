import { useState, type ReactNode } from "react"
import { CodePreview, Icon, IconButton, Press, StateDot, ToolOutput, type ConversationToolBodyProps, type ConversationToolDiffProps } from "tend/kit"

import { readCodemodeCalls, readCodemodeOutcome, readCodemodeResult, record, type CountedCall, type Json } from "./codemode-result"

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

type CodemodeState = "running" | "done" | "failed"
const codeOf = (tool: ConversationToolBodyProps["tool"]): unknown => record(tool.call?.arguments)?.code
const CODEMODE_TOOLS: readonly string[] = ["codemode", "mcp__codemode__run"]
const isCodemodeTool = (tool: ConversationToolBodyProps["tool"]): boolean => tool.toolName !== null && CODEMODE_TOOLS.includes(tool.toolName)
const isCodemode = (tool: ConversationToolBodyProps["tool"]): boolean => isCodemodeTool(tool) && typeof codeOf(tool) === "string" && tool.phase !== "unknown"
const codemodeTextOf = (tool: ConversationToolBodyProps["tool"]): string | null => tool.result === null ? tool.partialText : resultText(tool.result.content)

const STATE_WORD: Readonly<Record<CodemodeState, ReactNode>> = {
  running: <span className="inline-flex items-center gap-1.5"><StateDot state="working" size={6} />running</span>,
  done: <span className="text-faint">done</span>,
  failed: <span className="text-red">failed</span>,
}

function CodemodeHeader({ state, wallTime, original }: { readonly state: CodemodeState; readonly wallTime: string | null; readonly original: { readonly open: boolean; readonly toggle: () => void } | null }) {
  return <div className="flex h-7 min-w-0 items-center gap-2 text-meta text-muted">
    <Icon name="terminal" size={12} />
    <span className="font-medium text-ink">codemode</span>
    {STATE_WORD[state]}
    <span className="flex-1" />
    {wallTime === null ? null : <span className="font-mono text-fact text-faint">{wallTime}</span>}
    {original === null ? null : <IconButton name="list" label="Original tool data" size={13} box={24} tone="faint" active={original.open} onClick={original.toggle} />}
  </div>
}

type CodemodeRun = { readonly output: string; readonly wallTime: string | null; readonly failed: boolean; readonly calls: readonly CountedCall[] }
const runOf = (tool: ConversationToolBodyProps["tool"]): CodemodeRun => {
  const details = tool.result === null ? null : tool.result.details
  const read = readCodemodeOutcome(details) ?? readCodemodeResult(codemodeTextOf(tool) ?? "")
  return { output: read.output, wallTime: read.wallTime, failed: tool.result?.isError === true || read.failed, calls: readCodemodeCalls(details) }
}
const stateOf = (tool: ConversationToolBodyProps["tool"], run: CodemodeRun): CodemodeState => {
  if (tool.result === null) return "running"
  return run.failed ? "failed" : "done"
}

function CodemodeBody({ tool, run }: { readonly tool: ConversationToolBodyProps["tool"]; readonly run: CodemodeRun }) {
  return <>
    <CodePreview source={String(codeOf(tool))} streaming={tool.inputCompleteness === "preview" && tool.result === null} />
    {run.output === "" ? null : <ToolOutput text={run.output} tone={run.failed ? "error" : "plain"} />}
    {run.calls.length === 0 ? null : <CodemodeCalls calls={run.calls} />}
  </>
}

const callLabel = (call: CountedCall): string => call.count === 1 ? call.tool : `${call.tool} ×${String(call.count)}`

function CodemodeCalls({ calls }: { readonly calls: readonly CountedCall[] }) {
  return <ul data-codemode-calls="" className="my-1 flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-fact text-faint">
    {calls.map(call => <li key={call.tool} className="inline-flex items-center gap-1"><Icon name="wrench" size={11} />{callLabel(call)}</li>)}
  </ul>
}

function CodemodeCall({ tool, original }: { readonly tool: ConversationToolBodyProps["tool"]; readonly original: ReactNode }) {
  const [open, setOpen] = useState(false)
  const run = runOf(tool)
  return <div data-codemode="">
    <CodemodeHeader state={stateOf(tool, run)} wallTime={run.wallTime} original={tool.result === null ? null : { open, toggle: () => setOpen(value => !value) }} />
    <div className="pl-5">
      <CodemodeBody tool={tool} run={run} />
      {open ? <div className="my-2">{original}</div> : null}
    </div>
  </div>
}

export function PiConversationTool(props: ConversationToolBodyProps) {
  const { tool } = props
  if (isCodemodeTool(tool) && tool.inputCompleteness === "preview" && tool.phase === "running" && codeOf(tool) === undefined && tool.result === null) return <CodemodeHeader state="running" wallTime={null} original={null} />
  const readable = tool.result === null || resultText(tool.result.content) !== null
  return isCodemode(tool) && readable ? <CodemodeCall tool={tool} original={props.original ?? props.fallback} /> : <>{props.fallback}</>
}

export function PiConversationToolBody({ tool, fallback, Diff }: ConversationToolBodyProps) {
  if (isCodemode(tool)) return tool.result !== null && codemodeTextOf(tool) === null ? <>{fallback}</> : <CodemodeBody tool={tool} run={runOf(tool)} />
  if (tool.phase === "unknown" || tool.call?.completeness !== "complete") return <>{fallback}</>
  if (tool.result !== null && (tool.result.completeness !== "complete" || tool.result.isError === true)) return <>{fallback}</>
  const args = record(tool.call.arguments)
  if (!args || tool.toolName === null) return <>{fallback}</>
  const body = BODY_OF_TOOL[tool.toolName]
  const drawn = body === undefined ? null : body({ args, text: tool.result === null ? null : resultText(tool.result.content), result: tool.result, Diff })
  return drawn === null ? <>{fallback}</> : <>{drawn}</>
}
