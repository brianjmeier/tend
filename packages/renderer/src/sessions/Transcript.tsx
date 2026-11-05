
import { createContext, memo, useContext, useEffect, useId, useRef, useState, type ReactNode, type ComponentType } from "react"

import { splitBoardDelta } from "../boards/board-delta"
import { decodeGiveReceipt, type GiveReceipt } from "../../../protocol/src/given-files"
import { GivenFileCard } from "./downloads"
import { Markdown, ProseLinks } from "../chat/chat-markdown"
import type { ConversationAnswer, ConversationAskRequest } from "../../../tend/src/index"
import type { ConversationContentRef, Letter, LetterSender, MailStamp, SentBlock, SentTurn } from "../../../protocol/src/conversation-pages"
import type { CommentBoard, LetterComment } from "../../../protocol/src/board-comment-letters"
import type { ChatEntry, LiveTail, QueuedMessage, ToolCallView } from "../chat/chat-session"
import { AnnotatableDiff } from "../chat/DiffAnnotation"
import { SessionChip, useChatSessionRefs } from "../chat/chat-session-refs"
import { Chip, cx, FOCUS_RING, Icon, LinkButton, Loader, FoldedHeading, FoldedTurn, OptionCard, Press, ProgramFace, SecretField, SignInLink, StateDot, TimeLeft, Trace, UserTurn } from "../../../kit/src/index"
import { useDeskAim } from "../../../kit/src/desk"
import { ConversationPart, DefaultConversationTool, DefaultConversationToolBody, DefaultConversationToolHeading, type ConversationToolHeadingProps, type ConversationToolBodyProps, type ConversationToolFacts } from "../../../kit/src/conversation"
import { answerOfQuestions, askOf, nextCardOf, type AskFacts, type QuestionDraft, type QuestionFacts } from "./option-cards"
import { shortModel } from "./names"
import { AimedMailContext } from "./mail-aim"
import { attachmentLabel } from "./attachments"
import { failedSlots, failureWords, type AttachingSend } from "./attaching-send"

const gistOf = (body: string): string => body.split("\n").find((line) => line.trim() !== "")?.trim() ?? ""

function SessionParty({ name }: { readonly name: string }) {
  const refs = useChatSessionRefs()
  const session = refs?.find(name)
  return session === undefined || refs === undefined
    ? <span className="font-mono text-fact text-ink">{name}</span>
    : <SessionChip session={session} refs={refs} />
}

function Party({ from }: { readonly from: LetterSender }) {
  switch (from.kind) {
    case "session": return <SessionParty name={from.name} />
    case "station": return <span className="text-ink">{from.title}</span>
    case "user": return <span className="text-ink">you</span>
    case "tend": return <span className="text-ink">Tend</span>
    case "press": return (
      <span className="truncate text-ink" data-said-party="">
        {`${from.title} · ${from.action} by `}<Party from={from.by} />
      </span>
    )
  }
}

const provenanceOf = (stamp: MailStamp | null): string | null =>
  stamp === null ? null : [
    ...(stamp.via === null ? [] : [`via ${stamp.via}`]),
    ...stamp.tags,
    `message ${stamp.revision}`,
  ].join(" · ")

const counted = (count: number, word: string): string => `${count} ${word}${count === 1 ? "" : "s"}`

function BoardName({ board }: { readonly board: CommentBoard }) {
  return <span className="truncate text-ink">{board.name ?? board.id}</span>
}

/** Where a comment points: the element's words, or its shape. It opens the
 *  board on that place when this session's Desk holds the board. */
const placeOf = (comment: LetterComment): string => {
  if (comment.element === null) return comment.shape
  return comment.element.text === "" ? comment.element.selector : comment.element.text
}

function CommentPlace({ board, comment }: { readonly board: CommentBoard; readonly comment: LetterComment }) {
  const desk = useDeskAim()
  const words = <><Icon name="pointer" size={11} /><span className="truncate">{placeOf(comment)}</span></>
  if (desk === null || board.holder.kind !== "session" || board.holder.id !== desk.sessionId) {
    return <span className="inline-flex min-w-0 max-w-full items-center gap-1 self-start font-mono text-fact text-muted" data-comment-place="">{words}</span>
  }
  return (
    <button
      type="button"
      className={cx("inline-flex min-w-0 max-w-full cursor-pointer items-center gap-1 self-start rounded-[5px] border-0 bg-accent-wash py-px pl-[5px] pr-[7px] font-mono text-fact text-accent-text hover:underline", FOCUS_RING)}
      data-comment-place=""
      onClick={() => desk.showBoard({ board: board.id, shape: comment.shape, selector: comment.element?.selector ?? null })}
    >
      {words}
    </button>
  )
}

/** One thing somebody other than the person said into this session, folded
 *  to who said it and its first line; waiting while its program has yet to
 *  hear it. Board comments fold to the board and how many there are. */
function LetterRow({ letter, waiting, onSteer }: { readonly letter: Letter; readonly waiting: boolean; readonly onSteer: (() => void) | null }) {
  const revision = letter.mail?.revision ?? null
  const aimed = useContext(AimedMailContext)
  const [open, setOpen] = useState(false)
  const toggle = () => setOpen((held) => !held)
  useEffect(() => {
    if (aimed !== null && aimed === revision) setOpen(true)
  }, [aimed, revision])
  const row = <LetterTurn letter={letter} waiting={waiting} open={open} onToggle={toggle} onSteer={onSteer} />
  return revision === null ? row : <div data-mail-revision={revision}>{row}</div>
}

function LetterTurn({ letter, waiting, open, onToggle: toggle, onSteer }: { readonly letter: Letter; readonly waiting: boolean; readonly open: boolean; readonly onToggle: () => void; readonly onSteer: (() => void) | null }) {
  const word = waiting ? "waiting" : null
  const action = onSteer === null ? null : <Press kind="ghost" size="sm" icon="send" label="Steer now" onClick={onSteer}>Steer now</Press>
  const provenance = provenanceOf(letter.mail)
  const stamp = provenance === null ? null : <p className="my-1 font-mono text-fact text-faint" data-said-provenance="">{provenance}</p>
  const content = letter.content
  switch (content.kind) {
    case "words":
      return (
        <FoldedTurn icon="inbox" verb="Message from" party={<Party from={letter.from} />} gist={gistOf(content.body)} word={word} open={open} onToggle={toggle} action={action}>
          <Markdown text={content.body} />
          {stamp}
        </FoldedTurn>
      )
    case "board-comments":
      return (
        <FoldedTurn icon="shapes" verb={`${counted(content.comments.length, "comment")} on`} party={<BoardName board={content.board} />} gist={gistOf(content.comments[0]?.body ?? "")} word={word} open={open} onToggle={toggle} action={action}>
          <ol className="my-1 flex list-none flex-col gap-2 p-0" data-said-comments="">
            {content.comments.map((comment) => (
              <li key={comment.id} className="flex min-w-0 flex-col gap-0.5">
                <CommentPlace board={content.board} comment={comment} />
                <Markdown text={comment.body} />
              </li>
            ))}
          </ol>
          {stamp}
        </FoldedTurn>
      )
    case "board-reply":
      return (
        <FoldedTurn icon="shapes" verb="Reply on" party={<BoardName board={content.board} />} gist={gistOf(content.body)} word={word} open={open} onToggle={toggle} action={action}>
          <CommentPlace board={content.board} comment={content.comment} />
          <p className="my-1 text-meta text-muted">{content.comment.body}</p>
          <Markdown text={content.body} />
          {stamp}
        </FoldedTurn>
      )
  }
}

function SaidLetter({ letter }: { readonly letter: Letter }) {
  if (letter.from.kind === "user" && letter.mail === null && letter.content.kind === "words") {
    return (
      <UserTurn>
        <span className="whitespace-pre-wrap">
          <ProseLinks text={letter.content.body} />
        </span>
      </UserTurn>
    )
  }
  return <LetterRow letter={letter} waiting={false} onSteer={null} />
}

const TEND_CALL_PREFIXES = [/^mcp__tend__/, /^tend[/_.]/] as const

/** The Tend procedure a program's tool call names, across the spellings
 *  each program gives an MCP tool; null for any other tool. */
const tendProcedureOf = (toolName: string): string | null => {
  const prefix = TEND_CALL_PREFIXES.find((pattern) => pattern.test(toolName))
  return prefix === undefined ? null : toolName.replace(prefix, "").replaceAll("_", ".")
}

const sentMailOf = (tool: ToolCallView): { readonly to: string; readonly body: string } | null => {
  if (tendProcedureOf(tool.toolName) !== "sessions.send") return null
  const args = tool.args
  if (typeof args !== "object" || args === null) return null
  const { id, body } = args as Record<string, unknown>
  return typeof id === "string" && typeof body === "string" ? { to: id, body } : null
}

const receiptIn = (value: unknown, depth: number): GiveReceipt | null => {
  if (depth > 3 || value === null || value === undefined) return null
  if (typeof value === "string") {
    try { return receiptIn(JSON.parse(value) as unknown, depth + 1) } catch { return null }
  }
  if (Array.isArray(value)) {
    for (const part of value) {
      const found = receiptIn(typeof part === "object" && part !== null && "text" in part ? (part as { text: unknown }).text : part, depth + 1)
      if (found !== null) return found
    }
    return null
  }
  try { return decodeGiveReceipt(value) } catch { /* not the receipt itself */ }
  return typeof value === "object" && "structuredContent" in value ? receiptIn((value as { structuredContent: unknown }).structuredContent, depth + 1) : null
}

/** The file a files.give call handed the person, read from its answer; null for any other call. */
export const givenReceiptOf = (tool: ToolCallView): GiveReceipt | null => {
  if (tendProcedureOf(tool.toolName) !== "files.give" || tool.isError || tool.resultIsError === true) return null
  return receiptIn("resultContent" in tool ? tool.resultContent : undefined, 0) ?? receiptIn(tool.resultText, 0) ?? receiptIn(tool.resultDetails ?? tool.details, 0)
}

function Output({ children }: { readonly children: string }) {
  return (
    <pre className="my-1 max-h-[320px] overflow-auto whitespace-pre-wrap break-words font-mono text-fact leading-[1.5] text-muted">
      {children}
    </pre>
  )
}

export type ContentPort = {
  readonly complete: (content: ConversationContentRef) => Promise<{ complete: boolean }>
  readonly open: (content: ConversationContentRef) => void
}

export const ContentContext = createContext<ContentPort | null>(null)

const waitingOf = (omitted: { bytes: number; lines: number } | null | undefined): { bytes: number; lines: number } | null =>
  omitted != null && (omitted.bytes > 0 || omitted.lines > 0) ? omitted : null

const countOf = (omitted: { bytes: number; lines: number }): string =>
  omitted.lines > 0 ? `+${omitted.lines.toLocaleString()} line${omitted.lines === 1 ? "" : "s"}`
    : `+${Math.max(1, Math.round(omitted.bytes / 1024)).toLocaleString()} KB`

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
  readonly heading?: ComponentType<ConversationToolHeadingProps> | null
  readonly row?: ComponentType<ConversationToolBodyProps> | null
}>({ sessionId: "", epoch: null, component: DefaultConversationToolBody })

const literalText = (value: unknown): string => {
  if (typeof value === "string") return value
  if (value === undefined) return "(not supplied)"
  try { return JSON.stringify(value, null, 2) ?? String(value) } catch { return "(unreadable value)" }
}

function LiteralValue({ value }: { readonly value: unknown }) {
  const [expanded, setExpanded] = useState(false)
  const text = literalText(value)
  return <><Output>{expanded ? text : text.slice(0, 8192)}</Output>{text.length > 8192 ? <LinkButton onClick={() => setExpanded(value => !value)}>{expanded ? "Show preview" : "Show all supplied content"}</LinkButton> : null}</>
}

function GenericToolBody({ tool }: { readonly tool: ConversationToolFacts }) {
  return <div data-generic-tool-body="">
    {tool.call === null ? null : <><p className="text-meta text-faint">Arguments{tool.call.completeness === "preview" ? " · preview" : ""}</p><LiteralValue value={tool.call.arguments} /></>}
    {tool.result === null ? null : <><p className="text-meta text-faint">Result{tool.result.completeness === "preview" ? " · preview" : ""}</p><LiteralValue value={tool.result.content} />{tool.detail === undefined || tool.detail === null ? null : <><p className="text-meta text-faint">Details</p><LiteralValue value={tool.detail} /></>}</>}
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
    inputCompleteness: tool.inputCompleteness ?? "complete",
    result: !hasResult ? null : {
      content: "resultContent" in tool ? tool.resultContent : tool.resultText,
      isError: tool.resultIsError ?? null,
      completeness: tool.resultCompleteness ?? "preview",
    },
    partialText: tool.partial,
    phase: hasResult ? "completed" : running ? "running" : "unknown",
    detail: "resultDetails" in tool ? tool.resultDetails : tool.details,
  }
  const given = givenReceiptOf(tool)
  if (given !== null) return <GivenFileCard give={given.id} fallback={given} />
  const fallback = <GenericToolBody tool={facts} />
  const label = tool.toolName || "Tool result"
  const sent = sentMailOf(tool)
  const headingFallback = sent !== null ? <FoldedHeading icon="send" verb="Message to" party={<SessionParty name={sent.to} />} gist={gistOf(sent.body)} /> : <>
    <span className="shrink-0"><Icon name="wrench" size={12} /></span>
    <span className="shrink-0 whitespace-nowrap font-medium">{label}</span>
    <span className="min-w-0 truncate font-mono text-fact text-faint">{tool.toolCallId}</span>
  </>
  const waiting = waitingOf(tool.omitted)
  const wordOf = (): string | undefined => {
    if (tool.isError) return "failed"
    if (running) return "running"
    return waiting === null ? undefined : countOf(waiting)
  }
  const trace = <Trace kind="mcp" label={label} arg={tool.toolCallId || undefined}
    heading={<ConversationPart component={presentation.heading === undefined ? DefaultConversationToolHeading : presentation.heading} facts={{ tool: facts, fallback: headingFallback }} fallback={headingFallback} label="tool heading" />}
    word={wordOf()}
    {...(tool.isError ? { tone: "error" as const } : {})} open={open} onToggle={() => setChoice(!open)}>
    <ConversationPart component={presentation.component} facts={{ tool: facts, fallback, Diff: AnnotatableDiff }} fallback={fallback} label="tool body" />
    { }
    <details className="my-1 text-meta text-muted" onToggle={event => setShowOriginal(event.currentTarget.open)}><summary className="cursor-pointer">Original tool data</summary>{showOriginal ? fallback : null}</details>
    {tool.callContent && port ? <LinkButton onClick={() => port.open(tool.callContent!)}>Open original call</LinkButton> : null}
    {tool.content && port ? <LinkButton onClick={() => port.open(tool.content!)}>Open original result</LinkButton> : null}
    <InlineRemainder omitted={tool.omitted} content={tool.content} />
  </Trace>
  return <ConversationPart component={presentation.row === undefined ? DefaultConversationTool : presentation.row} facts={{ tool: facts, fallback: trace, original: fallback, Diff: AnnotatableDiff }} fallback={trace} label="tool" />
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

const blockChipLabel = (block: SentBlock): string => {
  if (block.name === "board") return splitBoardDelta(block.text).summary || "Board"
  const lines = block.text.split("\n").length - 1
  return `${block.name} · ${lines} line${lines === 1 ? "" : "s"}`
}

const openableOf = (turn: SentTurn): readonly SentBlock[] =>
  turn.board?.kind === "inline" ? [...turn.blocks, { name: "board", text: turn.board.text }] : turn.blocks

const fileChipsOf = (turn: SentTurn): readonly { readonly label: string; readonly icon: "shapes" | "paperclip" }[] => [
  ...turn.files.map((file) => ({ label: file.name, icon: "paperclip" as const })),
  ...(turn.board?.kind === "file" ? [{ label: "Board state", icon: "shapes" as const }] : []),
]

function UserWords({ turn, imageCount }: { readonly turn: SentTurn; readonly imageCount: number }) {
  const blocks = openableOf(turn)
  const files = fileChipsOf(turn)
  const [opened, setOpened] = useState<number | null>(null)
  const shown = opened === null ? undefined : blocks[opened]
  return (
    <>
      {turn.words === "" ? null : (
        <span className="whitespace-pre-wrap">
          <ProseLinks text={turn.words} />
        </span>
      )}
      {imageCount > 0 ? (
        <span className="ml-2 font-mono text-fact text-faint">
          {imageCount} image{imageCount > 1 ? "s" : ""}
        </span>
      ) : null}
      {blocks.length + files.length === 0 ? null : (
        <span className="mt-1 flex flex-wrap justify-end gap-1">
          {blocks.map((block, index) => (
            <button
              key={`${index}-${block.name}`}
              type="button"
              aria-expanded={opened === index}
              className={cx("cursor-pointer rounded-chip border-0 bg-transparent p-0", FOCUS_RING)}
              onClick={() => setOpened((held) => (held === index ? null : index))}
            >
              <Chip className="gap-1">
                <Icon name={block.name === "board" ? "shapes" : "list"} size={11} />
                {blockChipLabel(block)}
              </Chip>
            </button>
          ))}
          {files.map((chip, index) => (
            <Chip key={`${index}-${chip.label}`} className="gap-1">
              <Icon name={chip.icon} size={11} />
              {chip.label}
            </Chip>
          ))}
        </span>
      )}
      {shown === undefined ? null : <Output>{shown.text}</Output>}
    </>
  )
}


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
        <ToolTrace key={tool.toolCallId} tool={tool} entryKey={entryKey} />
      ))}
    </>
  )
}

type DeliveryActions = { readonly onRetry?: (key: string) => void; readonly onDelete?: (key: string) => void }
const retryOf = (onRetry: DeliveryActions["onRetry"], key: string) =>
  onRetry === undefined ? {} : { onRetry: () => onRetry(key) }

function EntryRow({ entry, onFork, hostsAsk, onRetry, onDelete }: { readonly entry: ChatEntry; readonly onFork?: (entryId: string) => void; readonly hostsAsk?: boolean } & DeliveryActions) {
  switch (entry.kind) {
    case "user":
      return (
        <UserTurn
          pending={entry.local}
          delivery={entry.delivery}
          deliveryError={entry.deliveryError}
          {...retryOf(onRetry, entry.key)}
          {...(onDelete === undefined ? {} : { onDelete: () => onDelete(entry.key) })}
          {...(entry.entryId !== null && onFork !== undefined ? { onFork: () => onFork(entry.entryId!) } : {})}
        >
          <UserWords turn={entry.turn} imageCount={entry.imageCount} />
        </UserTurn>
      )
    case "said":
      return (
        <>{entry.said.letters.map((letter, index) => <SaidLetter key={index} letter={letter} />)}</>
      )
    case "assistant":
      return (
        <div data-turn="agent">
          <AgentParts entryKey={entry.key} thinkingParts={entry.thinkingParts} textParts={entry.textParts} tools={entry.tools} />
          {
}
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
    case "restart":
      return (
        <p className="my-1 flex h-6 items-center gap-2 font-mono text-fact text-faint before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line" data-note="restart">
          started over
        </p>
      )
    case "note":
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

export const Entry = memo(EntryRow)

export function LiveTailRows({ live }: { readonly live: LiveTail }) {
  return (
    <div data-turn="agent">
      <AgentParts entryKey="live" thinkingParts={live.thinkingParts} textParts={live.textParts} tools={live.tools} />
    </div>
  )
}

export function QueuedRow({ queued, onRetry, onDelete, onSteer }: { readonly queued: QueuedMessage; readonly onSteer?: (text: string) => void } & DeliveryActions) {
  const steers = onSteer !== undefined && queued.queued === "queue" && queued.delivery === undefined
  if (queued.said !== undefined) {
    return <>{queued.said.letters.map((letter, index) => <LetterRow key={index} letter={letter} waiting onSteer={steers && index === 0 ? () => onSteer(queued.text) : null} />)}</>
  }
  return (
    <UserTurn queued={queued.queued} delivery={queued.delivery} deliveryError={queued.deliveryError} {...retryOf(onRetry, queued.key)} {...(onDelete === undefined ? {} : { onDelete: () => onDelete(queued.key) })} {...(steers ? { onSteer: () => onSteer(queued.text) } : {})}>
      <UserWords turn={queued.turn} imageCount={0} />
    </UserTurn>
  )
}

export function AttachingRow({ send, onRetry, onSendWithout, onDelete }: {
  readonly send: AttachingSend
  readonly onRetry: (key: string) => void
  readonly onSendWithout: (key: string) => void
  readonly onDelete: (key: string) => void
}) {
  const failed = failedSlots(send).length > 0
  return (
    <div data-attaching-send="">
      <UserTurn
        delivery={failed ? "failed" : "sending"}
        {...(failed ? { deliveryError: failureWords(send), onRetry: () => onRetry(send.key), onSendWithout: () => onSendWithout(send.key), onDelete: () => onDelete(send.key) } : {})}
      >
        {send.words === "" ? null : <span className="whitespace-pre-wrap"><ProseLinks text={send.words} /></span>}
        <span className="mt-1 flex flex-wrap justify-end gap-1">
          {send.slots.map(slot => {
            if (slot.kind === "attached") return <Chip key={slot.file.id}>{attachmentLabel(slot.file)}</Chip>
            if (slot.kind === "failed") return <Chip key={slot.key} tone="red" className="gap-1"><Icon name="x" size={10} />{slot.file.name}</Chip>
            return <Chip key={slot.key} className="gap-1"><Loader size="xs" label={`Attaching ${slot.file.name}`} />{slot.file.name}</Chip>
          })}
        </span>
      </UserTurn>
    </div>
  )
}

function AskWords({ title, message }: { readonly title: string | null; readonly message: string | null }) {
  const showsTitle = title !== null && (message === null || !message.startsWith(title))
  return (
    <>
      {showsTitle ? <p className="my-2 text-prose font-medium text-ink phone:text-[15px]">{title}</p> : null}
      {message === null ? null : <Markdown text={message} />}
    </>
  )
}

export function Ask({
  request,
  answered,
  isSending,
  onAnswer,
  onOpenExternal,
}: {
  readonly request: ConversationAskRequest
  readonly answered?: string | null
  readonly isSending?: boolean
  readonly onAnswer: (requestId: string, answer: ConversationAnswer, letter: string | null) => Promise<void>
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
        event.preventDefault()
        event.stopPropagation()
        if (next !== focused) setFocused(next)
      }}
    >
      <AskWords title={ask.title} message={ask.message} />
      {request.timeoutMs === undefined || request.expiresAt === undefined || answered !== undefined || isBusy ? null : (
        <div className="relative my-2 h-[2px] overflow-hidden rounded-full bg-line">
          <TimeLeft stand={{ startedAt: Date.parse(request.expiresAt) - request.timeoutMs, ms: request.timeoutMs }} isPaused={false} label="Time left to answer" />
        </div>
      )}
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
          {...(ask.secret.open === undefined || onOpenExternal === undefined ? {} : { open: { address: ask.secret.open, onOpen: onOpenExternal } })}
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


const ASK_PRESS_TOUCH = "phone:h-9 phone:rounded-card phone:px-[14px] phone:text-[14px]"
const ASK_ROW_TOUCH = "phone:min-h-11 phone:py-1"

const QUESTION_INPUT = "block w-full min-w-0 rounded-press border border-line-strong bg-card px-2 py-1 font-sans text-ui text-ink outline-none placeholder:text-faint"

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
          {secretOpen === undefined || onOpenExternal === undefined ? null : <SignInLink address={secretOpen} className={ASK_PRESS_TOUCH} onOpen={onOpenExternal} />}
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


export { LEAF_PHRASES, SkeletonRows, TailLoader } from "../../../kit/src/conversation"
