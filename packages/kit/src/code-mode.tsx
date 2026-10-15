import { useState, type ReactNode } from "react"

import { codeModeRunOf, type CodeModeRun, type CountedCall } from "../../protocol/src/code-mode-run"
import { CodePreview, ToolOutput } from "./code-preview"
import type { ConversationToolBodyProps, ConversationToolFacts } from "./conversation"
import { Icon } from "./icons"
import { IconButton, StateDot } from "./primitives"

export { codeModeRunOf, type CodeModeOutcome, type CodeModeRun, type CountedCall } from "../../protocol/src/code-mode-run"

type RunState = CodeModeRun["outcome"]["kind"]

const STATE_WORD: Readonly<Record<RunState, ReactNode>> = {
  running: <span className="inline-flex items-center gap-1.5"><StateDot state="working" size={6} />running</span>,
  returned: <span className="text-faint">done</span>,
  failed: <span className="text-red">failed</span>,
}

const elapsedOf = (ms: number): string => ms < 1000 ? `${String(ms)}ms` : `${(ms / 1000).toFixed(1).replace(/\.0$/, "")}s`

const codeOf = (tool: ConversationToolFacts): string | null => {
  const args = tool.call?.arguments
  const code = typeof args === "object" && args !== null && !Array.isArray(args) ? (args as Record<string, unknown>).code : undefined
  return typeof code === "string" ? code : null
}

const outputOf = (tool: ConversationToolFacts, run: CodeModeRun): string => {
  const { outcome } = run
  if (outcome.kind === "running") return tool.partialText ?? ""
  return [...run.logs, outcome.kind === "failed" ? outcome.reason : outcome.text].join("\n")
}

const callLabel = (call: CountedCall): string => call.count === 1 ? call.tool : `${call.tool} ×${String(call.count)}`

function Calls({ calls }: { readonly calls: readonly CountedCall[] }) {
  return <ul data-codemode-calls="" className="my-1 flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-fact text-faint">
    {calls.map(call => <li key={call.tool} className="inline-flex items-center gap-1"><Icon name="wrench" size={11} />{callLabel(call)}</li>)}
  </ul>
}

function Header({ run, original }: { readonly run: CodeModeRun; readonly original: { readonly open: boolean; readonly toggle: () => void } | null }) {
  return <div className="flex h-7 min-w-0 items-center gap-2 text-meta text-muted">
    <Icon name="terminal" size={12} />
    <span className="font-medium text-ink">codemode</span>
    {STATE_WORD[run.outcome.kind]}
    <span className="flex-1" />
    {run.elapsedMs === null ? null : <span className="font-mono text-fact text-faint">{elapsedOf(run.elapsedMs)}</span>}
    {original === null ? null : <IconButton name="list" label="Original tool data" size={13} box={24} tone="faint" active={original.open} onClick={original.toggle} />}
  </div>
}

function Body({ tool, run }: { readonly tool: ConversationToolFacts; readonly run: CodeModeRun }) {
  const code = codeOf(tool)
  const output = outputOf(tool, run)
  return <>
    {code === null ? null : <CodePreview source={code} streaming={tool.inputCompleteness === "preview" && run.outcome.kind === "running"} />}
    {output === "" ? null : <ToolOutput text={output} tone={run.outcome.kind === "failed" ? "error" : "plain"} />}
    {run.calls.length === 0 ? null : <Calls calls={run.calls} />}
  </>
}

function Row({ tool, run, original }: { readonly tool: ConversationToolFacts; readonly run: CodeModeRun; readonly original: ReactNode }) {
  const [open, setOpen] = useState(false)
  return <div data-codemode="">
    <Header run={run} original={run.outcome.kind === "running" ? null : { open, toggle: () => setOpen(value => !value) }} />
    <div className="pl-5">
      <Body tool={tool} run={run} />
      {open ? <div className="my-2">{original}</div> : null}
    </div>
  </div>
}

/** A whole conversation row for a code mode run, read from the run the
 *  program's transport put on the call's detail; any other call is the host's. */
export function CodeModeTool(props: ConversationToolBodyProps) {
  const run = codeModeRunOf(props.tool.detail)
  return run === null ? <>{props.fallback}</> : <Row tool={props.tool} run={run} original={props.original ?? props.fallback} />
}

/** The body alone of a code mode run: its program, its output and the calls it made. */
export function CodeModeToolBody(props: ConversationToolBodyProps) {
  const run = codeModeRunOf(props.tool.detail)
  return run === null ? <>{props.fallback}</> : <Body tool={props.tool} run={run} />
}
