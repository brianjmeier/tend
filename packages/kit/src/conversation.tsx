/** Public presentational conversation parts. No controller or transport lives here. */
import { Component, Suspense, useEffect, useState, type ComponentType, type ReactNode } from "react"
import { ComposerFooter, type ComposerFooterProps } from "./chat"
import { Loader } from "./loader"
import { reducedMotionIsRequested } from "./screen"
import { Chip, Press, StateDot } from "./primitives"
import { readWidgetLines, type WidgetLine } from "./widget-lines"

export type ConversationIdentity = { readonly sessionId: string; readonly epoch: number | null }
export type ConversationStats = {
  readonly contextTokens: number | null
  readonly contextWindow: number | null
  readonly contextPercent: number | null
  readonly cost: number | null
  readonly cacheHitPercent: number | null
}
export type ConversationModelIdentity = {
  readonly provider: string | null
  readonly id: string | null
  readonly name: string | null
}
export type ConversationFooterProps = ConversationIdentity & ComposerFooterProps & {
  /** Literal supplied identity; never inferred from a shortened display name. */
  readonly modelIdentity: ConversationModelIdentity | null
  readonly thinkingLevel: string | null
  /** Raw current values, independent of the default's retained display facts. */
  readonly stats: ConversationStats | null
  readonly statusLines: readonly string[]
}
export type ConversationActivityProps = ConversationIdentity & {
  readonly status: "running" | "compacting"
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
  readonly result: { readonly content: unknown; readonly details: unknown; readonly isError: boolean | null; readonly completeness: "complete" | "preview" } | null
  readonly partialText: string | null
  readonly phase: "running" | "completed" | "unknown"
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
}

/** Omitted parts inherit; null deliberately hides a part. Shared authored
 * modules can be imported by any view, with local overrides at Conversation. */
export type ConversationPresentation = {
  readonly ToolBody?: ComponentType<ConversationToolBodyProps> | null | undefined
  readonly Footer?: ComponentType<ConversationFooterProps> | null | undefined
  readonly Activity?: ComponentType<ConversationActivityProps> | null | undefined
  readonly InitialLoading?: ComponentType<ConversationInitialLoadingProps> | null | undefined
  readonly Widget?: ComponentType<ConversationWidgetProps> | null | undefined
}

/** The generic body has no tool-name or argument-schema conventions. */
export function DefaultConversationToolBody({ fallback }: ConversationToolBodyProps) {
  return <>{fallback}</>
}
export function DefaultConversationFooter(props: ConversationFooterProps) {
  return <ComposerFooter {...props} />
}
export function DefaultConversationActivity({ status }: ConversationActivityProps) {
  return <TailLoader word={status === "compacting" ? "compacting" : "working"} />
}
export function DefaultConversationInitialLoading(_props: ConversationInitialLoadingProps) {
  return <SkeletonRows />
}
const WIDGET_PREVIEW_LINES = 10

/** One widget line in Tend's vocabulary: the eyebrow and its count, the
 *  dot · word pair before the words, the faint stamp before an event. */
function WidgetRow({ line }: { readonly line: WidgetLine }) {
  switch (line.kind) {
    case "heading":
      return <div className="flex h-6 items-center gap-2">
        <span className="text-eyebrow uppercase text-faint">{line.title}</span>
        {line.count === null ? null : <Chip>{line.count}</Chip>}
      </div>
    case "state":
      return <div className="flex h-6 min-w-0 items-center gap-2 text-meta text-muted">
        <StateDot state={line.state} />
        <span className="shrink-0 font-medium">{line.word}</span>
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

/** Preview limits affect paint only; all accepted lines remain available. */
export function DefaultConversationWidget({ widget }: ConversationWidgetProps) {
  const [expanded, setExpanded] = useState(false)
  const limited = widget.lines.length > WIDGET_PREVIEW_LINES
  const shown = expanded ? widget.lines : widget.lines.slice(0, WIDGET_PREVIEW_LINES)
  return <div className="min-w-0 py-1" data-conversation-widget={widget.key}>
    {readWidgetLines(shown).map((line, index) => <WidgetRow key={index} line={line} />)}
    {limited ? <Press kind="ghost" size="sm" icon="list" onClick={() => setExpanded(value => !value)}>{expanded ? "Show fewer widget lines" : "Show complete widget"}</Press> : null}
  </div>
}
export function resolveConversationPresentation(owner?: ConversationPresentation, local?: ConversationPresentation) {
  return {
    ToolBody: local?.ToolBody !== undefined ? local.ToolBody : owner?.ToolBody !== undefined ? owner.ToolBody : DefaultConversationToolBody,
    Footer: local?.Footer !== undefined ? local.Footer : owner?.Footer !== undefined ? owner.Footer : DefaultConversationFooter,
    Activity: local?.Activity !== undefined ? local.Activity : owner?.Activity !== undefined ? owner.Activity : DefaultConversationActivity,
    InitialLoading: local?.InitialLoading !== undefined ? local.InitialLoading : owner?.InitialLoading !== undefined ? owner.InitialLoading : DefaultConversationInitialLoading,
    Widget: local?.Widget !== undefined ? local.Widget : owner?.Widget !== undefined ? owner.Widget : DefaultConversationWidget,
  }
}

/** A faulty authored part can only replace its own slot, never the editor,
 * transcript or their controller. A new component retries that slot. */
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

/** The transcript before its first page: one leaf in the wind over three
 *  STILL bars (UX-10, TDA-27 — the bars used to pulse against the leaf). */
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

/** The live tail: one leaf with unhurried working words. The actual lifecycle
 *  state remains the stable screen-reader label and the header's concern. */
export function TailLoader({
  word,
  random = Math.random,
  rotateEveryMs = 6_000,
}: {
  readonly word: string
  readonly random?: () => number
  readonly rotateEveryMs?: number
}) {
  const [phrase, setPhrase] = useState<string>("Tending")
  useEffect(() => {
    if (word === "compacting" || reducedMotionIsRequested()) return
    const timer = window.setInterval(() => {
      setPhrase((current) => nextLeafPhrase(current, random))
    }, rotateEveryMs)
    return () => window.clearInterval(timer)
  }, [word, random, rotateEveryMs])

  return (
    <div role="status" aria-label={word} className="flex h-6 items-center gap-2" data-tail-loader="">
      <Loader size="sm" quiet />
      <span aria-hidden="true" className="font-mono text-fact text-faint" data-leaf-phrase="">{word === "compacting" ? "Compacting…" : phrase}</span>
    </div>
  )
}
