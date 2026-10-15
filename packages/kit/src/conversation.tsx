import { Component, Suspense, useEffect, useState, type ComponentType, type ReactNode } from "react"
import { ComposerFooter, type ComposerFooterProps } from "./chat"
import { Loader } from "./loader"
import { useTimers } from "./clock"
import { reducedMotionIsRequested } from "./screen"
import { Press, StateWord } from "./primitives"
import { readWidgetHeading, readWidgetLine, type WidgetLine } from "./widget-lines"
import { Icon } from "./icons"
import { CodeModeTool } from "./code-mode"

export type ConversationIdentity = { readonly sessionId: string; readonly epoch: number | null }
/** One fact the program chose to show, in its own words. */
export type ConversationChip = { readonly id?: string; readonly label: string; readonly value: string }
export type ConversationFooterProps = ConversationIdentity & ComposerFooterProps & {
  /** The reserved `model` setting's literal value (`provider/id`), never
   *  inferred from the shortened display name; null until the program said. */
  readonly modelValue: string | null
  /** The reserved `effort` setting's literal value; null until the program said. */
  readonly effort: string | null
  /** The program's chips, whole — the raw facts behind the printed line. */
  readonly chips: readonly ConversationChip[]
  /** The agent's own hand line. */
  readonly statusLine: string | null
}
export type ConversationActivityProps = ConversationIdentity & {
  readonly status: "running" | "busy"
  /** The program's own word for what keeps it busy ("compacting"). */
  readonly word?: string
}
export type ConversationInitialLoadingProps = ConversationIdentity
export type ConversationWidgetProps = ConversationIdentity & {
  readonly widget: {
    readonly key: string
    readonly placement: "aboveEditor" | "belowEditor"
    readonly lines: readonly string[]
  }
}

/** Transport facts only. Preview values must not be treated as complete schemas. */
export type ConversationToolFacts = ConversationIdentity & {
  readonly entryKey: string
  readonly toolCallId: string | null
  readonly toolName: string | null
  readonly call: { readonly arguments: unknown; readonly completeness: "complete" | "preview" } | null
  readonly inputCompleteness?: "complete" | "preview"
  readonly result: { readonly content: unknown; readonly isError: boolean | null; readonly completeness: "complete" | "preview" } | null
  readonly partialText: string | null
  readonly phase: "running" | "completed" | "unknown"
  /** The program's detail on this call as it last stood: the running call's, then its result's. */
  readonly detail: unknown
}
/** Presentational lines only. Anchors name the supplied file: a new-side line,
 * -N for an old-side line, or null when numbering is unavailable. The stable
 * host component retains the session's existing annotation capability. */
export type ConversationToolDiffProps = {
  readonly file: string
  readonly lines: readonly { readonly text: string; readonly tone: "added" | "removed" | "hunk" | "context"; readonly anchor: string | null }[]
}
export type ConversationToolBodyProps = {
  readonly tool: ConversationToolFacts
  readonly fallback: ReactNode
  readonly Diff: ComponentType<ConversationToolDiffProps>
  readonly original?: ReactNode
}
export type ConversationToolHeadingProps = {
  readonly tool: ConversationToolFacts
  readonly fallback: ReactNode
}

/** Omitted parts inherit; null deliberately hides a part. Shared authored
 * modules can be imported by any view, with local overrides at Conversation. */
export type ConversationPresentation = {
  readonly Tool?: ComponentType<ConversationToolBodyProps> | null | undefined
  readonly ToolHeading?: ComponentType<ConversationToolHeadingProps> | null | undefined
  readonly ToolBody?: ComponentType<ConversationToolBodyProps> | null | undefined
  readonly Footer?: ComponentType<ConversationFooterProps> | null | undefined
  readonly Activity?: ComponentType<ConversationActivityProps> | null | undefined
  readonly InitialLoading?: ComponentType<ConversationInitialLoadingProps> | null | undefined
  readonly Widget?: ComponentType<ConversationWidgetProps> | null | undefined
}

/** A droppable reading convention; the transport and renderer keep tool data opaque. */
export function DefaultConversationToolHeading({ tool, fallback }: ConversationToolHeadingProps) {
  if (tool.call?.completeness !== "complete" || (tool.toolName !== "read" && tool.toolName !== "Read")) return <>{fallback}</>
  const args = tool.call.arguments
  if (typeof args !== "object" || args === null || Array.isArray(args)) return <>{fallback}</>
  const path = tool.toolName === "Read" ? (args as Record<string, unknown>).file_path : (args as Record<string, unknown>).path
  if (typeof path !== "string") return <>{fallback}</>
  const skill = /(?:^|[\\/])([^\\/]+)[\\/]SKILL\.md$/.exec(path)?.[1]
  if (!skill || skill === "." || skill === "..") return <>{fallback}</>
  return <>
    <span className="shrink-0" data-skill-read=""><Icon name="package" size={12} /></span>
    <span className="shrink-0 whitespace-nowrap font-medium">Reading skill</span>
    <span className="min-w-0 truncate font-mono text-fact text-faint" title={path}>{skill}</span>
  </>
}

/** The generic body has no tool-name or argument-schema conventions. */
export function DefaultConversationToolBody({ fallback }: ConversationToolBodyProps) {
  return <>{fallback}</>
}
export function DefaultConversationTool(props: ConversationToolBodyProps) {
  return <CodeModeTool {...props} />
}
export function DefaultConversationFooter(props: ConversationFooterProps) {
  return <ComposerFooter {...props} />
}
export function DefaultConversationActivity({ status, word }: ConversationActivityProps) {
  return <TailLoader word={status === "busy" ? word ?? "busy" : "working"} still={status === "busy"} />
}
export function DefaultConversationInitialLoading(_props: ConversationInitialLoadingProps) {
  return <SkeletonRows />
}
const WIDGET_PREVIEW_LINES = 10

function WidgetRow({ line }: { readonly line: WidgetLine }) {
  switch (line.kind) {
    case "state":
      return <div className="flex h-6 min-w-0 items-center gap-2 text-meta text-muted">
        <StateWord state={line.state} className="shrink-0 font-medium capitalize">{line.word}</StateWord>
        <span className="min-w-0 truncate" title={line.text}>{line.text}</span>
      </div>
    case "stamped":
      return <div className="flex h-6 min-w-0 items-center gap-2 font-mono text-fact">
        <span className="shrink-0 text-faint">{line.time}</span>
        <span className="min-w-0 truncate text-muted" title={line.text}>{line.text}</span>
      </div>
    case "more":
      return <div className="flex h-6 items-center font-mono text-fact text-faint">{line.text}</div>
    case "plain":
      return <pre className="m-0 whitespace-pre-wrap font-mono text-meta text-muted [overflow-wrap:anywhere]">{line.text}</pre>
  }
}

/** The lines under the fold the host draws; the heading, when the widget
 *  printed one, is the fold's and not repeated here. Preview limits affect
 *  paint only; all accepted lines remain available. */
export function DefaultConversationWidget({ widget }: ConversationWidgetProps) {
  const [expanded, setExpanded] = useState(false)
  const { body } = readWidgetHeading(widget.lines)
  const limited = body.length > WIDGET_PREVIEW_LINES
  const shown = expanded ? body : body.slice(0, WIDGET_PREVIEW_LINES)
  return <div className="min-w-0 px-[10px] pb-1" data-conversation-widget={widget.key}>
    {shown.map((line, index) => <WidgetRow key={index} line={readWidgetLine(line)} />)}
    {limited ? <Press kind="ghost" size="sm" icon="list" onClick={() => setExpanded(value => !value)}>{expanded ? "Show fewer widget lines" : "Show complete widget"}</Press> : null}
  </div>
}
export function resolveConversationPresentation(owner?: ConversationPresentation, local?: ConversationPresentation) {
  return {
    Tool: local?.Tool !== undefined ? local.Tool : owner?.Tool !== undefined ? owner.Tool : DefaultConversationTool,
    ToolHeading: local?.ToolHeading !== undefined ? local.ToolHeading : owner?.ToolHeading !== undefined ? owner.ToolHeading : DefaultConversationToolHeading,
    ToolBody: local?.ToolBody !== undefined ? local.ToolBody : owner?.ToolBody !== undefined ? owner.ToolBody : DefaultConversationToolBody,
    Footer: local?.Footer !== undefined ? local.Footer : owner?.Footer !== undefined ? owner.Footer : DefaultConversationFooter,
    Activity: local?.Activity !== undefined ? local.Activity : owner?.Activity !== undefined ? owner.Activity : DefaultConversationActivity,
    InitialLoading: local?.InitialLoading !== undefined ? local.InitialLoading : owner?.InitialLoading !== undefined ? owner.InitialLoading : DefaultConversationInitialLoading,
    Widget: local?.Widget !== undefined ? local.Widget : owner?.Widget !== undefined ? owner.Widget : DefaultConversationWidget,
  }
}

export class ConversationPart<Props extends object> extends Component<{
  readonly component: ComponentType<Props> | null
  readonly facts: Props
  readonly fallback: ReactNode
  readonly label: string
}, { component: ComponentType<Props> | null; failed: boolean }> {
  override state = { component: this.props.component, failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  static getDerivedStateFromProps<Props extends object>(props: { component: ComponentType<Props> | null }, state: { component: ComponentType<Props> | null }) {
    return props.component === state.component ? null : { component: props.component, failed: false }
  }
  override render() {
    const Part = this.props.component
    if (Part === null) return null
    if (this.state.failed) return <><p className="text-meta text-muted" role="status">Custom {this.props.label} unavailable. Showing the default.</p>{this.props.fallback}</>
    return <Suspense fallback={<><p className="text-meta text-muted" role="status">Custom {this.props.label} loading. Showing the default.</p>{this.props.fallback}</>}><Part {...this.props.facts} /></Suspense>
  }
}

export const LEAF_PHRASES: readonly string[] = [
  "Meditating",
  "Drifting gently",
  "Following the breeze",
  "Listening to the rain",
  "Gathering thoughts",
  "Watching clouds pass",
  "Tending",
  "Steeping quietly",
  "Tracing the current",
  "Floating downstream",
  "Wandering softly",
  "Breathing with the trees",
  "Unfolding slowly",
  "Finding the rhythm",
  "Warming in the sun",
  "Arranging pebbles",
  "Waiting for the tide",
  "Moving with the wind",
  "Letting ideas settle",
  "Resting in the shade",
]

const nextLeafPhrase = (current: string, random: () => number): string => {
  const currentIndex = LEAF_PHRASES.indexOf(current)
  const slot = Math.floor(Math.abs(random()) * (LEAF_PHRASES.length - 1)) % (LEAF_PHRASES.length - 1)
  return LEAF_PHRASES[slot >= currentIndex ? slot + 1 : slot]!
}

export function SkeletonRows() {
  return (
    <div role="status" aria-label="Loading" className="flex flex-col gap-3 py-2">
      <Loader size="sm" quiet />
      {[220, 360, 300].map((width) => (
        <div key={width} aria-hidden="true" className="h-3 max-w-full rounded-chip bg-hover" style={{ width }} />
      ))}
    </div>
  )
}

export function TailLoader({
  word,
  still = false,
  random = Math.random,
  rotateEveryMs = 6_000,
}: {
  readonly word: string
  readonly still?: boolean
  readonly random?: () => number
  readonly rotateEveryMs?: number
}) {
  const [phrase, setPhrase] = useState<string>("Tending")
  const timers = useTimers()
  useEffect(() => {
    if (still || reducedMotionIsRequested()) return
    let timer: unknown
    const rotate = () => {
      timer = timers.setTimeout(() => {
        setPhrase((current) => nextLeafPhrase(current, random))
        rotate()
      }, rotateEveryMs)
    }
    rotate()
    return () => timers.clearTimeout(timer)
  }, [word, random, rotateEveryMs, timers])

  return (
    <div role="status" aria-label={word} className="flex h-6 items-center gap-2" data-tail-loader="">
      <Loader size="sm" quiet />
      <span aria-hidden="true" className="font-mono text-fact text-faint" data-leaf-phrase="">{still ? `${word.charAt(0).toUpperCase()}${word.slice(1)}…` : phrase}</span>
    </div>
  )
}
