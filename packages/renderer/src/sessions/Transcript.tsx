/**
 * The transcript (h3): user turns as paper-deep blocks with the fork
 * pencil on hover, prose, traces as 24px rows that fold open, thinking as
 * the same row, 'show N earlier' and 'compacted context' as divider rows,
 * queued steering rows under the live work, a pi ask as OPTION CARDS (the
 * card is the answer), and delegated background workers printed where
 * they happened. Composed from the kit; the rules are the pure files'.
 */

import { createContext, memo, useContext, useEffect, useRef, useState, type ReactNode, type ComponentType } from "react"

import { splitBoardDelta } from "../boards/board-delta"
import { Markdown, ProseLinks } from "../chat/chat-markdown"
import type { PendingRequest } from "../chat/chat-protocol"
import type { ConversationContentRef } from "../../../protocol/src/conversation-pages"
import type { ChatEntry, LiveTail, QueuedMessage, ToolCallView } from "../chat/chat-session"
import { AnnotatableDiff } from "../chat/DiffAnnotation"
import { splitPromptBlocks, type PromptBlock } from "../chat/prompt-blocks"
import { cx, FOCUS_RING, Icon, MailTurn, OptionCard, SecretField, StateDot, Trace, UserTurn } from "../../../kit/src/index"
import { ConversationPart, DefaultConversationToolBody, type ConversationToolBodyProps, type ConversationToolFacts } from "../../../kit/src/conversation"
import { askOf, nextCardOf, type AskFacts } from "./option-cards"

/* ————— traces: one folded row per step of the agent's process ————— */

/** A tool's output, as the machine printed it. */
function Output({ children }: { readonly children: string }) {
  return (
    <pre className="my-1 max-h-[320px] overflow-auto whitespace-pre-wrap break-words font-mono text-fact leading-[1.5] text-muted">
      {children}
    </pre>
  )
}

/** What the row needs to finish an entry whose page carried only its head:
 *  the complete verb, already bound to this conversation. */
export type ContentPort = {
  /** Read the whole entry back and re-reduce it, so the row re-renders as
   *  if the page had carried it. `complete: false`: past what a row can
   *  hold. */
  readonly complete: (content: ConversationContentRef) => Promise<{ complete: boolean }>
  /** Where a reader goes when the entry is past what a row can hold: the
   *  bounded viewer, which pages the original exactly. */
  readonly open: (content: ConversationContentRef) => void
}

export const ContentContext = createContext<ContentPort | null>(null)

/** What a page left behind, when it left anything: a row built by hand (a
 *  fixture, an older cache) may carry no such fact at all. */
const waitingOf = (tool: ToolCallView): { bytes: number; lines: number } | null => {
  const omitted = tool.omitted
  return omitted != null && (omitted.bytes > 0 || omitted.lines > 0) ? omitted : null
}

const countOf = (omitted: { bytes: number; lines: number } | null | undefined): string | null =>
  omitted == null || (omitted.bytes === 0 && omitted.lines === 0) ? null
    : omitted.lines > 0 ? `+${omitted.lines.toLocaleString()} line${omitted.lines === 1 ? "" : "s"}`
    : `+${Math.max(1, Math.round(omitted.bytes / 1024)).toLocaleString()} KB`

/** The tail of an entry the page did not carry, under the head that is
 *  already on screen: one press and the entry comes back whole, in its own
 *  shape — never as JSON. A turn's words never wait for the press: the row
 *  asks as soon as it stands, and the press is only its retry. Tend's own
 *  words, never the author's. */
export function InlineRemainder({ omitted, content, eager = false }: {
  readonly omitted: { bytes: number; lines: number } | null | undefined
  readonly content: ConversationContentRef | null | undefined
  readonly eager?: boolean
}) {
  const port = useContext(ContentContext)
  const [loading, setLoading] = useState(eager && content != null && port !== null)
  const [oversized, setOversized] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  const complete = (): void => {
    if (content == null || port === null) return
    setLoading(true); setFailed(null)
    void port.complete(content).then(
      (answer) => { setLoading(false); if (!answer.complete) setOversized(true) },
      (error: unknown) => { setFailed(error instanceof Error ? error.message : "The rest of this entry could not be read"); setLoading(false) },
    )
  }
  useEffect(() => { if (eager) complete() }, [eager, content?.id])
  const count = countOf(omitted)
  if (content == null || port === null) {
    return count === null ? null : <p className="my-1 font-mono text-fact text-faint">{`${count} not shown`}</p>
  }
  const link = cx("cursor-pointer border-0 bg-transparent p-0 font-mono text-fact text-faint underline", FOCUS_RING)
  if (oversized) {
    return (
      <p className="my-1 font-mono text-fact text-faint">
        {`${Math.round(content.byteLength / (1024 * 1024))} MB is too much for this row — `}
        <button type="button" className={link} onClick={() => port.open(content)}>open the full content</button>
      </p>
    )
  }
  return (
    <p className="my-1 font-mono text-fact text-faint">
      <button type="button" className={link} disabled={loading} onClick={complete}>
        {loading ? "Reading…" : count === null ? "show the rest" : `${count} — show the rest`}
      </button>
      {failed === null ? null : <span className="ml-2 text-red">{failed}</span>}
    </p>
  )
}

export const ToolPresentationContext = createContext<{
  readonly sessionId: string
  readonly epoch: number | null
  readonly component: ComponentType<ConversationToolBodyProps> | null
}>({ sessionId: "", epoch: null, component: DefaultConversationToolBody })

const literalText = (value: unknown): string => {
  if (typeof value === "string") return value
  if (value === undefined) return "(not supplied)"
  try { return JSON.stringify(value, null, 2) ?? String(value) } catch { return "(unreadable value)" }
}

/** Paint a bounded preview while retaining every locally supplied character. */
function LiteralValue({ value }: { readonly value: unknown }) {
  const [expanded, setExpanded] = useState(false)
  const text = literalText(value)
  return <><Output>{expanded ? text : text.slice(0, 8192)}</Output>{text.length > 8192 ? <button type="button" onClick={() => setExpanded(value => !value)}>{expanded ? "Show preview" : "Show all supplied content"}</button> : null}</>
}

function GenericToolBody({ tool }: { readonly tool: ConversationToolFacts }) {
  return <div data-generic-tool-body="">
    {tool.call === null ? null : <><p className="text-meta text-faint">Arguments{tool.call.completeness === "preview" ? " · preview" : ""}</p><LiteralValue value={tool.call.arguments} /></>}
    {tool.result === null ? null : <><p className="text-meta text-faint">Result{tool.result.completeness === "preview" ? " · preview" : ""}</p><LiteralValue value={tool.result.content} />{tool.result.details === undefined || tool.result.details === null ? null : <><p className="text-meta text-faint">Details</p><LiteralValue value={tool.result.details} /></>}</>}
    {tool.partialText ? <><p className="text-meta text-faint">Progress · preview</p><LiteralValue value={tool.partialText} /></> : null}
  </div>
}

function ToolTrace({ tool, entryKey }: { readonly tool: ToolCallView; readonly entryKey: string }) {
  const presentation = useContext(ToolPresentationContext)
  const port = useContext(ContentContext)
  const [showOriginal, setShowOriginal] = useState(false)
  const [choice, setChoice] = useState<boolean | null>(null)
  const running = !tool.done && tool.hasCall !== false
  const open = choice ?? (running || tool.isError)
  const hasResult = "resultContent" in tool || tool.resultText !== null
  const facts: ConversationToolFacts = {
    sessionId: presentation.sessionId, epoch: presentation.epoch, entryKey,
    toolCallId: tool.toolCallId || null, toolName: tool.toolName || null,
    call: tool.hasCall === false ? null : { arguments: tool.args, completeness: tool.callCompleteness ?? "preview" },
    result: !hasResult ? null : {
      content: "resultContent" in tool ? tool.resultContent : tool.resultText,
      details: "resultDetails" in tool ? tool.resultDetails : tool.details,
      isError: tool.resultIsError ?? null,
      completeness: tool.resultCompleteness ?? "preview",
    },
    partialText: tool.partial,
    phase: hasResult ? "completed" : running ? "running" : "unknown",
  }
  const fallback = <GenericToolBody tool={facts} />
  return <Trace kind="mcp" label={tool.toolName || "Tool result"} arg={tool.toolCallId || undefined}
    word={tool.isError ? "failed" : running ? "running" : waitingOf(tool) !== null ? countOf(waitingOf(tool)!) : undefined}
    {...(tool.isError ? { tone: "error" as const } : {})} open={open} onToggle={() => setChoice(!open)}>
    <ConversationPart component={presentation.component} facts={{ tool: facts, fallback, Diff: AnnotatableDiff }} fallback={fallback} label="tool body" />
    {/* Raw access and status belong to the host, outside the authored boundary. */}
    <details className="my-1 text-meta text-muted" onToggle={event => setShowOriginal(event.currentTarget.open)}><summary className="cursor-pointer">Original tool data</summary>{showOriginal ? fallback : null}</details>
    {tool.callContent && port ? <button type="button" onClick={() => port.open(tool.callContent!)}>Open original call</button> : null}
    {tool.content && port ? <button type="button" onClick={() => port.open(tool.content!)}>Open original result</button> : null}
    <InlineRemainder omitted={waitingOf(tool)} content={tool.content} />
  </Trace>
}

function Thinking({ parts }: { readonly parts: readonly string[] }) {
  const [open, setOpen] = useState(false)
  const body = parts.join("\n\n").trim()
  if (body === "") return null
  return (
    <Trace kind="think" label="Thinking" open={open} onToggle={() => setOpen((held) => !held)}>
      <div className="my-1 whitespace-pre-wrap text-meta leading-[1.5] text-muted">{body}</div>
    </Trace>
  )
}

/** A block that rode a user's words — the board delta, a desk's
 *  selection — folds under them in the trace idiom. */
function AttachedBlock({ block }: { readonly block: PromptBlock }) {
  const [open, setOpen] = useState(false)
  const lines = block.text.split("\n").length - 1
  const board = block.name === "board"
  return (
    <Trace
      kind={board ? "board" : "mcp"}
      label={board ? "board" : block.name}
      arg={board ? splitBoardDelta(block.text).summary : `${lines} line${lines === 1 ? "" : "s"}`}
      open={open}
      onToggle={() => setOpen((held) => !held)}
    >
      <Output>{block.text}</Output>
    </Trace>
  )
}

function UserWords({ text, imageCount, attachmentNames = [] }: { readonly text: string; readonly imageCount: number; readonly attachmentNames?: readonly string[] }) {
  const { words, blocks } = splitPromptBlocks(text)
  return (
    <>
      {words === "" ? null : (
        <span className="whitespace-pre-wrap">
          <ProseLinks text={words} />
        </span>
      )}
      {imageCount > 0 ? (
        <span className="ml-2 font-mono text-fact text-faint">
          {imageCount} image{imageCount > 1 ? "s" : ""}
        </span>
      ) : null}
      {attachmentNames.length === 0 ? null : <span className="block text-fact text-muted">{attachmentNames.join(" · ")}</span>}
      {blocks.map((block) => (
        <AttachedBlock key={block.text} block={block} />
      ))}
    </>
  )
}

/* ————— divider rows: 'show N earlier', 'compacted context' ————— */

export function DividerRow({
  children,
  open,
  onToggle,
}: {
  readonly children: ReactNode
  readonly open?: boolean
  readonly onToggle?: () => void
}) {
  return (
    <button
      type="button"
      aria-expanded={open}
      className={cx(
        "my-1 flex h-6 w-full cursor-pointer items-center gap-2 rounded-chip border-0 bg-transparent px-0 font-mono text-fact text-faint before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line",
        FOCUS_RING,
      )}
      onClick={onToggle}
    >
      {open === undefined ? null : <Icon name={open ? "chevron_d" : "chevron_r"} size={11} />}
      {children}
    </button>
  )
}

function Compaction({ summary }: { readonly summary: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div>
      <DividerRow open={open} onToggle={() => setOpen((held) => !held)}>
        compacted context
      </DividerRow>
      {open ? (
        <div className="ml-[5px] border-l-2 border-line-strong pl-3">
          <Markdown text={summary} />
        </div>
      ) : null}
    </div>
  )
}

/* ————— entries ————— */

/** What an agent's turn is made of, live or settled: its thinking, its
 *  words, its calls. */
function AgentParts({
  thinkingParts,
  textParts,
  tools,
  entryKey,
}: {
  readonly thinkingParts: readonly string[]
  readonly textParts: readonly string[]
  readonly tools: readonly ToolCallView[]
  readonly entryKey: string
}) {
  return (
    <>
      <Thinking parts={thinkingParts} />
      {textParts.map((text, index) => (text.trim() === "" ? null : <Markdown key={`t${index}`} text={text} />))}
      {tools.map((tool) => (
        /* Every actual tool keeps its own row and literal identity. */
        <ToolTrace key={tool.toolCallId} tool={tool} entryKey={entryKey} />
      ))}
    </>
  )
}

/** pi-ask-user's tool, the one that asks dialogs. */
export const isAsker = (tool: ToolCallView): boolean => /ask/i.test(tool.toolName)

type DeliveryActions = { readonly onCheckDelivery?: () => void; readonly checkingDelivery?: boolean }

function EntryRow({ entry, onFork, hostsAsk, onCheckDelivery, checkingDelivery }: { readonly entry: ChatEntry; readonly onFork?: (entryId: string) => void; readonly hostsAsk?: boolean } & DeliveryActions) {
  switch (entry.kind) {
    case "user":
      return (
        <UserTurn
          pending={entry.local}
          delivery={entry.delivery}
          deliveryError={entry.deliveryError}
          onCheckDelivery={onCheckDelivery}
          checkingDelivery={checkingDelivery}
          {...(entry.entryId !== null && onFork !== undefined ? { onFork: () => onFork(entry.entryId!) } : {})}
        >
          <UserWords text={entry.text} imageCount={entry.imageCount} attachmentNames={entry.attachmentNames} />
        </UserTurn>
      )
    case "mail":
      /* Messages preserve the delivered sender's words and provenance
         separately from ordinary human chat (WC-04). */
      return (
        <MailTurn>
          <Markdown text={entry.text} />
        </MailTurn>
      )
    case "assistant":
      return (
        <div data-turn="agent">
          <AgentParts entryKey={entry.key} thinkingParts={entry.thinkingParts} textParts={entry.textParts} tools={entry.tools} />
          {/* An abort is the hand's own Esc, not a failure: one muted row,
              never pi's sentence in red (ledger 191, h8). */}
          {entry.stopReason === "aborted" ? (
            <p className="my-1 text-meta text-muted" data-aborted="">
              aborted
            </p>
          ) : entry.errorMessage !== null ? (
            <p className="my-1 text-meta text-red">{entry.errorMessage}</p>
          ) : null}
        </div>
      )
    case "tool-result":
      return <ToolTrace tool={entry.tool} entryKey={entry.key} />
    case "bash":
      return (
        <Trace kind="bash" label="bash" arg={entry.command} word={entry.exitCode === null || entry.exitCode === 0 ? undefined : `exit ${entry.exitCode}`}>
          <Output>{entry.output}</Output>
        </Trace>
      )
    case "compaction":
      return <Compaction summary={entry.summary} />
    case "receipt":
      return (
        <p className="my-1 truncate font-mono text-fact text-faint">
          {entry.label} · {entry.body.slice(0, 200)}
        </p>
      )
  }
}

/** Frozen rows skip re-render: the controller keeps entry identity stable
 *  across snapshots, so this memo's shallow check is the whole test. */
export const Entry = memo(EntryRow)

export function LiveTailRows({ live }: { readonly live: LiveTail }) {
  return (
    <div data-turn="agent">
      <AgentParts entryKey="live" thinkingParts={live.thinkingParts} textParts={live.textParts} tools={live.tools} />
    </div>
  )
}

export function QueuedRow({ queued, onCheckDelivery, checkingDelivery }: { readonly queued: QueuedMessage } & DeliveryActions) {
  return (
    <UserTurn queued={queued.mode === "steer" ? "steer" : "follow-up"} delivery={queued.delivery} deliveryError={queued.deliveryError} onCheckDelivery={onCheckDelivery} checkingDelivery={checkingDelivery}>
      <UserWords text={queued.text} imageCount={0} />
    </UserTurn>
  )
}

/* ————— a pi ask as option cards ————— */

/** The ask's cards; with the transcript focused ↑↓ move, ↵ answers, a
 *  letter jumps (h3). Once answered the chosen card keeps its ring. A
 *  secret has no cards: its masked field is the answer, and the words go
 *  nowhere else. */
export function Ask({
  request,
  answered,
  onAnswer,
}: {
  readonly request: PendingRequest
  /** The letter answered, once the answer went — null when the composer's
   *  words answered (a freeform select): the cards stay whole, none ringed,
   *  none faded (ledger 285 #21). */
  readonly answered?: string | null
  /** Rejects when the daemon refused the answer; the ask stays open. */
  readonly onAnswer: (requestId: string, answer: object, letter: string | null) => Promise<void>
}) {
  const ask: AskFacts = askOf(request)
  const [focused, setFocused] = useState<number | null>(null)
  const cards = useRef<(HTMLElement | null)[]>([])
  useEffect(() => {
    if (focused !== null) cards.current[focused]?.focus()
  }, [focused])
  const group = `ask-${request.id}`
  return (
    <div
      role="radiogroup"
      aria-label={ask.title ?? "Answer"}
      data-ask={request.id}
      onKeyDown={(event) => {
        if (answered !== undefined || ask.cards.length === 0) return
        if (event.metaKey || event.ctrlKey || event.altKey) return
        const next = nextCardOf(event.key, focused, ask.cards.length)
        if (next === null) return
        /* A letter or arrow the cards answer to is theirs alone — never the
           shell's bare-letter verbs (B opens the board). */
        event.preventDefault()
        event.stopPropagation()
        if (next !== focused) setFocused(next)
      }}
    >
      {/* pi's select carries the question as both title and message: it
          prints once (ledger 269). */}
      {ask.title === null || (ask.message !== null && ask.message.startsWith(ask.title)) ? null : <p className="my-2 text-prose font-medium text-ink phone:text-[15px]">{ask.title}</p>}
      {ask.message === null ? null : <Markdown text={ask.message} />}
      {ask.secret === undefined || answered !== undefined ? null : (
        <SecretField
          label={ask.title ?? "Secret"}
          busy={false}
          autoFocus
          onSend={(words) => onAnswer(request.id, { value: words }, null).then(() => true, () => false)}
        />
      )}
      {ask.cards.map((card, index) => (
        <span
          key={card.letter}
          ref={(node) => {
            cards.current[index] = node?.firstElementChild instanceof HTMLElement ? node.firstElementChild : null
          }}
          className="contents"
        >
          <OptionCard
            id={`${group}-${card.letter}`}
            letter={card.letter}
            title={card.title}
            {...(card.body === undefined ? {} : { body: card.body })}
            {...(card.lean === true ? { lean: true } : {})}
            chosen={answered === card.letter}
            faded={typeof answered === "string" && answered !== card.letter}
            focused={focused === null ? index === 0 : focused === index}
            onFocus={() => setFocused(index)}
            onAnswer={answered === undefined ? () => void onAnswer(request.id, card.answer, card.letter).catch(() => {}) : undefined}
          />
        </span>
      ))}
    </div>
  )
}

/* ————— the loading rows (h8) ————— */

export { LEAF_PHRASES, SkeletonRows, TailLoader } from "../../../kit/src/conversation"
