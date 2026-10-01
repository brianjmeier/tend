/**
 * The transcript (h3): user turns as paper-deep blocks with the fork
 * pencil on hover, prose, traces as 24px rows that fold open, thinking as
 * the same row, 'show N earlier' and 'compacted context' as divider rows,
 * queued steering rows under the live work, an ask as OPTION CARDS (the
 * card is the answer), and delegated background workers printed where
 * they happened. Composed from the kit; the rules are the pure files'.
 */

import { createContext, memo, useContext, useEffect, useId, useRef, useState, type ReactNode, type ComponentType } from "react"

import { splitBoardDelta } from "../boards/board-delta"
import { Markdown, ProseLinks } from "../chat/chat-markdown"
import type { ConversationAnswer, ConversationAskRequest } from "../../../tend/src/index"
import { deliveredMessages, type ConversationContentRef, type MailHeader } from "../../../protocol/src/conversation-pages"
import type { ChatEntry, LiveTail, QueuedMessage, ToolCallView } from "../chat/chat-session"
import { AnnotatableDiff } from "../chat/DiffAnnotation"
import { splitPromptBlocks, type PromptBlock } from "../chat/prompt-blocks"
import { cx, FOCUS_RING, Icon, LinkButton, MailTurn, OptionCard, Press, ProgramFace, SecretField, StateDot, Trace, UserTurn } from "../../../kit/src/index"
import { ConversationPart, DefaultConversationToolBody, type ConversationToolBodyProps, type ConversationToolFacts } from "../../../kit/src/conversation"
import { answerOfQuestions, askOf, nextCardOf, type AskFacts, type QuestionDraft, type QuestionFacts } from "./option-cards"
import { shortModel } from "./names"

/* ————— traces: one folded row per step of the agent's process ————— */

/** A tool's output, as the machine printed it. */
/** `from · via · tag`: who sent it, the station it went through, its tags. */
const provenanceOf = (header: MailHeader): string =>
  [header.from, ...(header.via === null ? [] : [`via ${header.via}`]), ...header.tags].join(" · ")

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
const waitingOf = (omitted: { bytes: number; lines: number } | null | undefined): { bytes: number; lines: number } | null =>
  omitted != null && (omitted.bytes > 0 || omitted.lines > 0) ? omitted : null

const countOf = (omitted: { bytes: number; lines: number }): string =>
  omitted.lines > 0 ? `+${omitted.lines.toLocaleString()} line${omitted.lines === 1 ? "" : "s"}`
    : `+${Math.max(1, Math.round(omitted.bytes / 1024)).toLocaleString()} KB`

/** The tail of an entry the page did not carry, under the head that is
 *  already on screen: one press and the entry comes back whole, in its own
 *  shape — never as JSON. An eager row asks as soon as it stands, and the
 *  press is only its retry. Tend's own words, never the author's. */
export function InlineRemainder({ omitted, content, eager = false }: {
  readonly omitted: { bytes: number; lines: number } | null | undefined
  readonly content: ConversationContentRef | null | undefined
  readonly eager?: boolean
}) {
  const port = useContext(ContentContext)
  const [loading, setLoading] = useState(eager)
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
  const waiting = waitingOf(omitted)
  if (content == null || port === null) {
    return waiting === null ? null : <p className="my-1 font-mono text-fact text-faint">{`${countOf(waiting)} not shown`}</p>
  }
  const link = "font-mono text-fact text-faint"
  if (oversized) {
    return (
      <p className="my-1 font-mono text-fact text-faint">
        {`${Math.round(content.byteLength / (1024 * 1024))} MB is too much for this row — `}
        <LinkButton className={link} onClick={() => port.open(content)}>open the full content</LinkButton>
      </p>
    )
  }
  const label = waiting === null ? "show the rest" : `${countOf(waiting)} — show the rest`
  return (
    <p className="my-1 font-mono text-fact text-faint">
      <LinkButton className={link} disabled={loading} onClick={complete}>{loading ? "Reading…" : label}</LinkButton>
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
  return <><Output>{expanded ? text : text.slice(0, 8192)}</Output>{text.length > 8192 ? <LinkButton onClick={() => setExpanded(value => !value)}>{expanded ? "Show preview" : "Show all supplied content"}</LinkButton> : null}</>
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
  const waiting = waitingOf(tool.omitted)
  const wordOf = (): string | undefined => {
    if (tool.isError) return "failed"
    if (running) return "running"
    return waiting === null ? undefined : countOf(waiting)
  }
  return <Trace kind="mcp" label={tool.toolName || "Tool result"} arg={tool.toolCallId || undefined}
    word={wordOf()}
    {...(tool.isError ? { tone: "error" as const } : {})} open={open} onToggle={() => setChoice(!open)}>
    <ConversationPart component={presentation.component} facts={{ tool: facts, fallback, Diff: AnnotatableDiff }} fallback={fallback} label="tool body" />
    {/* Raw access and status belong to the host, outside the authored boundary. */}
    <details className="my-1 text-meta text-muted" onToggle={event => setShowOriginal(event.currentTarget.open)}><summary className="cursor-pointer">Original tool data</summary>{showOriginal ? fallback : null}</details>
    {tool.callContent && port ? <LinkButton onClick={() => port.open(tool.callContent!)}>Open original call</LinkButton> : null}
    {tool.content && port ? <LinkButton onClick={() => port.open(tool.content!)}>Open original result</LinkButton> : null}
    <InlineRemainder omitted={tool.omitted} content={tool.content} />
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

/** Sends a failed message (by its row key) again. */
type DeliveryActions = { readonly onRetry?: (key: string) => void }
const retryOf = (onRetry: DeliveryActions["onRetry"], key: string) =>
  onRetry === undefined ? {} : { onRetry: () => onRetry(key) }

function EntryRow({ entry, onFork, hostsAsk, onRetry }: { readonly entry: ChatEntry; readonly onFork?: (entryId: string) => void; readonly hostsAsk?: boolean } & DeliveryActions) {
  switch (entry.kind) {
    case "user":
      return (
        <UserTurn
          pending={entry.local}
          delivery={entry.delivery}
          deliveryError={entry.deliveryError}
          {...retryOf(onRetry, entry.key)}
          {...(entry.entryId !== null && onFork !== undefined ? { onFork: () => onFork(entry.entryId!) } : {})}
        >
          <UserWords text={entry.text} imageCount={entry.imageCount} attachmentNames={entry.attachmentNames} />
        </UserTurn>
      )
    case "mail":
      /* Messages preserve the delivered sender's words and provenance
         separately from ordinary human chat (WC-04): each body as it was
         sent, then one muted line Tend wrote from its metadata. */
      return (
        <MailTurn>
          {deliveredMessages(entry.text).map((message, index) => (
            <div key={index} className="flex min-w-0 flex-col gap-0.5" data-mail-message>
              <Markdown text={message.body} />
              {message.header === null ? null : <p className="text-meta text-muted">{provenanceOf(message.header)}</p>}
            </div>
          ))}
        </MailTurn>
      )
    case "assistant":
      return (
        <div data-turn="agent">
          <AgentParts entryKey={entry.key} thinkingParts={entry.thinkingParts} textParts={entry.textParts} tools={entry.tools} />
          {/* An abort is the hand's own Esc, not a failure: one muted row,
              never the program's sentence in red (ledger 191, h8). */}
          {entry.aborted ? (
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
    case "compaction":
      return <Compaction summary={entry.summary} />
    case "note":
      /* Tend's own line (a program switch's sentence): muted and whole, set
         apart from both the person's and the program's words. A switch note
         that carries its programs draws them as marks — [from mark] model
         effort → [to mark] — with the names in the marks' tooltips, and its
         caveats under (Brian, 2026-09-23); the sentence itself stays the
         accessible text. The model is the program's own label for its
         setting (`moonshot/Kimi K3`, `Kimi K3 US Modal (litellm)`) and
         prints as the composer prints it, through `shortModel`: the name
         alone (`Kimi K3` for both) — no route, no region, no endpoint. */
      if (entry.switched !== undefined) {
        const { from, to, caveats } = entry.switched
        return (
          <div className="my-2 text-meta text-muted" data-note="system" data-switch="">
            <span className="sr-only">{entry.text}</span>
            <span aria-hidden="true" className="inline-flex min-w-0 flex-wrap items-center gap-1">
              <ProgramFace program={from.program} label={from.label} icon={from.icon} model={from.model === undefined ? undefined : shortModel(from.model)} effort={from.effort} />
              <span className="px-[2px]">→</span>
              <ProgramFace program={to.program} label={to.label} icon={to.icon} />
            </span>
            {caveats.length === 0 ? null : <p aria-hidden="true" className="my-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{caveats}</p>}
          </div>
        )
      }
      return (
        <p className="my-2 whitespace-pre-wrap text-meta text-muted [overflow-wrap:anywhere]" data-note="system">
          {entry.text}
        </p>
      )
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

export function QueuedRow({ queued, onRetry }: { readonly queued: QueuedMessage } & DeliveryActions) {
  return (
    <UserTurn queued={queued.queued ? "follow-up" : "steer"} delivery={queued.delivery} deliveryError={queued.deliveryError} {...retryOf(onRetry, queued.key)}>
      <UserWords text={queued.text} imageCount={0} />
    </UserTurn>
  )
}

/* ————— an ask as option cards ————— */

/** An ask's own words. A program may carry the question as both title and
 *  message: it prints once (ledger 269). */
function AskWords({ title, message }: { readonly title: string | null; readonly message: string | null }) {
  const showsTitle = title !== null && (message === null || !message.startsWith(title))
  return (
    <>
      {showsTitle ? <p className="my-2 text-prose font-medium text-ink phone:text-[15px]">{title}</p> : null}
      {message === null ? null : <Markdown text={message} />}
    </>
  )
}

/** The ask's cards; with the transcript focused ↑↓ move, ↵ answers, a
 *  letter jumps (h3). Once answered the chosen card keeps its ring. A
 *  secret has no cards: its masked field is the answer, and the words go
 *  nowhere else. */
export function Ask({
  request,
  answered,
  isSending,
  onAnswer,
  onOpenExternal,
}: {
  readonly request: ConversationAskRequest
  /** The letter answered, once the answer went — null when the composer's
   *  words answered (a freeform select): the cards stay whole, none ringed,
   *  none faded (ledger 285 #21). */
  readonly answered?: string | null
  /** The answer is with the daemon and not yet acknowledged: the ask stays
   *  visible with its controls disabled until `respond` settles. */
  readonly isSending?: boolean
  /** Rejects when the daemon refused the answer; the ask stays open. */
  readonly onAnswer: (requestId: string, answer: ConversationAnswer, letter: string | null) => Promise<void>
  /** The one door out, for a group secret's sign-in page or a permission's
   *  address (an MCP server's URL elicitation): opened by the press, never
   *  launched on its own. */
  readonly onOpenExternal?: (href: string) => void
}) {
  const ask: AskFacts = askOf(request)
  const [focused, setFocused] = useState<number | null>(null)
  const cards = useRef<(HTMLElement | null)[]>([])
  useEffect(() => {
    if (focused !== null) cards.current[focused]?.focus()
  }, [focused])
  const groupFacts = ask.group
  if (groupFacts !== undefined && groupFacts.length > 0) {
    return <GroupAsk request={request} questions={groupFacts} single={ask.groupSingle === true} title={ask.title} message={ask.message} {...(answered === undefined ? {} : { answered })} {...(isSending === undefined ? {} : { isSending })} {...(onOpenExternal === undefined ? {} : { onOpenExternal })} onAnswer={onAnswer} />
  }
  const group = `ask-${request.requestId}`
  const isBusy = isSending === true
  const cardFocused = (index: number): boolean => {
    if (isBusy) return false
    return focused === null ? index === 0 : focused === index
  }
  return (
    <div
      role="radiogroup"
      aria-label={ask.title ?? "Answer"}
      aria-busy={isBusy || undefined}
      data-ask={request.requestId}
      onKeyDown={(event) => {
        if (isBusy || answered !== undefined || ask.cards.length === 0) return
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
      <AskWords title={ask.title} message={ask.message} />
      {ask.open === undefined || answered !== undefined ? null : (
        <div className="my-2">
          <Press kind="quiet" size="sm" icon="external" className={ASK_PRESS_TOUCH} disabled={isBusy} onClick={() => onOpenExternal?.(ask.open!)}>Open link</Press>
        </div>
      )}
      {ask.secret === undefined || answered !== undefined ? null : (
        <SecretField
          label={ask.title ?? "Secret"}
          busy={isBusy}
          autoFocus
          onSend={(words) => onAnswer(request.requestId, { kind: "text", text: words }, null).then(() => true, () => false)}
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
            focused={cardFocused(index)}
            onFocus={() => setFocused(index)}
            onAnswer={answered === undefined && !isBusy ? () => void onAnswer(request.requestId, card.answer, card.letter).catch(() => {}) : undefined}
          />
        </span>
      ))}
      {isBusy ? <p role="status" className="my-2 text-meta text-muted">Sending…</p> : null}
    </div>
  )
}

/* ————— a questions ask (or one multiple select): every question its own ————— */

/** An ask's presses and choice rows on a touch layout: the phone's 36px
 *  press (the kit's `touch` box) and a 44px row, so a finger lands on the
 *  answer it meant — the desktop keeps its compact sizes. */
const ASK_PRESS_TOUCH = "phone:h-9 phone:rounded-card phone:px-[14px] phone:text-[14px]"
const ASK_ROW_TOUCH = "phone:min-h-11 phone:py-1"

const QUESTION_INPUT = "block w-full min-w-0 rounded-press border border-line-strong bg-card px-2 py-1 font-sans text-ui text-ink outline-none placeholder:text-faint"

/** One question's own control: a group's answers stay separate, each keyed
 *  by the question's id, and nothing here speaks to the daemon. A select
 *  that allows the person's own words keeps them exclusive with its
 *  choices: picking replaces the words, typing replaces the picks. A group
 *  secret carries its sign-in address as a press — opened by the hand, never
 *  on its own — and its field stays masked. */
function QuestionField({
  question,
  index,
  busy,
  draft,
  onChange,
  onOpenExternal,
}: {
  readonly question: QuestionFacts
  readonly index: number
  readonly busy: boolean
  readonly draft: QuestionDraft | undefined
  readonly onChange: (draft: QuestionDraft) => void
  readonly onOpenExternal?: (href: string) => void
}) {
  const label = question.title ?? question.message ?? `Question ${index + 1}`
  const showsMessage = question.title !== null && question.message !== null && question.message !== question.title
  /* Names are scoped to THIS instance: two groups that reuse a question id
     must never share a radio or check name. */
  const name = `${useId()}-choice`
  const secretOpen = question.secret?.open
  return (
    <fieldset disabled={busy} className="flex flex-col gap-1.5 border-0 p-0">
      <legend className="text-prose font-medium text-ink phone:text-[15px]">{label}</legend>
      {showsMessage ? <Markdown text={question.message!} /> : null}
      {question.kind === "text" ? (
        <textarea
          aria-label={label}
          rows={2}
          placeholder={question.placeholder === "" ? "Reply…" : question.placeholder}
          value={draft?.text ?? ""}
          onChange={(event) => onChange({ text: event.target.value })}
          className={QUESTION_INPUT}
        />
      ) : null}
      {question.kind === "secret" ? (
        <>
          <input
            type="password"
            autoComplete="off"
            aria-label={label}
            placeholder="Paste…"
            value={draft?.text ?? ""}
            onChange={(event) => onChange({ text: event.target.value })}
            className={`${QUESTION_INPUT} font-mono text-fact`}
          />
          {secretOpen === undefined ? null : (
            <Press kind="quiet" size="sm" icon="external" className={ASK_PRESS_TOUCH} onClick={() => onOpenExternal?.(secretOpen)}>Open sign-in page</Press>
          )}
        </>
      ) : null}
      {question.kind === "select" ? (
        <>
          {question.choices.map((choice) => {
            if (question.multiple) {
              return (
                <label key={choice.value} className={`flex items-center gap-2 text-ui text-ink ${ASK_ROW_TOUCH}`}>
                  <input
                    type="checkbox"
                    name={name}
                    value={choice.value}
                    checked={(draft?.choices ?? []).includes(choice.value)}
                    onChange={() => {
                      const held = draft?.choices ?? []
                      onChange({ choices: held.includes(choice.value) ? held.filter((value) => value !== choice.value) : [...held, choice.value] })
                    }}
                    className={FOCUS_RING}
                  />
                  <span>{choice.title}</span>
                  {choice.body === undefined ? null : <span className="text-meta text-muted">{choice.body}</span>}
                </label>
              )
            }
            return (
              <label key={choice.value} className={`flex items-center gap-2 text-ui text-ink ${ASK_ROW_TOUCH}`}>
                <input
                  type="radio"
                  name={name}
                  value={choice.value}
                  checked={draft?.choice === choice.value}
                  onChange={() => onChange({ choice: choice.value })}
                  className={FOCUS_RING}
                />
                <span>{choice.title}</span>
                {choice.body === undefined ? null : <span className="text-meta text-muted">{choice.body}</span>}
              </label>
            )
          })}
          {question.freeform ? (
            <input
              type="text"
              aria-label={`${label} — your own words`}
              placeholder={question.placeholder === "" ? "Your own words…" : question.placeholder}
              value={draft?.text ?? ""}
              onChange={(event) => onChange({ text: event.target.value })}
              className={QUESTION_INPUT}
            />
          ) : null}
        </>
      ) : null}
    </fieldset>
  )
}

/** A `questions` ask — or one select that takes several — as one labelled
 *  section per question: each answered on its own, submitted once as the
 *  group the SDK carries. The person's entries stay local until submit; a
 *  refusal keeps them for a retry; the whole group is answered only once
 *  the daemon acknowledges. Default no selections. */
export function GroupAsk({
  request,
  questions,
  single,
  title,
  message,
  answered,
  isSending,
  onAnswer,
  onOpenExternal,
}: {
  readonly request: ConversationAskRequest
  readonly questions: readonly QuestionFacts[]
  readonly single: boolean
  readonly title: string | null
  readonly message: string | null
  /** The answer is acknowledged — `null` for a group or a freeform leaf,
   *  a letter for a chosen card. Only `undefined` is unacknowledged. */
  readonly answered?: string | null
  readonly isSending?: boolean
  readonly onAnswer: (requestId: string, answer: ConversationAnswer, letter: string | null) => Promise<void>
  readonly onOpenExternal?: (href: string) => void
}) {
  const [drafts, setDrafts] = useState<Readonly<Record<string, QuestionDraft>>>({})
  const acknowledged = answered !== undefined
  const busy = isSending === true
  const locked = acknowledged || busy
  const answer = answerOfQuestions(questions, drafts, single)
  const hold = (id: string, draft: QuestionDraft) => {
    if (locked) return
    setDrafts((held) => ({ ...held, [id]: draft }))
  }
  const cancel = () => {
    if (locked) return
    void onAnswer(request.requestId, { kind: "cancelled" }, null).catch(() => {})
  }
  const submit = () => {
    if (locked || answer === null) return
    void onAnswer(request.requestId, answer, null).catch(() => {})
  }
  return (
    <div
      role="group"
      aria-label={questions.length === 1 ? "Answer" : `Answer ${questions.length} questions`}
      aria-busy={busy || undefined}
      data-ask={request.requestId}
      className="my-2 flex flex-col gap-3"
    >
      {single ? null : <AskWords title={title} message={message} />}
      {questions.map((question, index) => (
        <QuestionField key={question.id} question={question} index={index} busy={locked} draft={drafts[question.id]} onChange={(draft) => hold(question.id, draft)} {...(onOpenExternal === undefined ? {} : { onOpenExternal })} />
      ))}
      <div className="flex items-center gap-2">
        <Press kind="primary" size="sm" className={ASK_PRESS_TOUCH} disabled={locked || answer === null} onClick={submit}>Submit</Press>
        <Press kind="quiet" size="sm" className={ASK_PRESS_TOUCH} disabled={locked} onClick={cancel}>Cancel</Press>
      </div>
      {busy ? <p role="status" className="text-meta text-muted">Sending…</p> : null}
    </div>
  )
}

/* ————— the loading rows (h8) ————— */

export { LEAF_PHRASES, SkeletonRows, TailLoader } from "../../../kit/src/conversation"
