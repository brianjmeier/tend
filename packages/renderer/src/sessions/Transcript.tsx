/**
 * The transcript (h3): user turns as paper-deep blocks with the fork
 * pencil on hover, prose, traces as 24px rows that fold open, thinking as
 * the same row, 'show N earlier' and 'compacted context' as divider rows,
 * queued steering rows under the live work, a pi ask as OPTION CARDS (the
 * card is the answer), and delegated background workers printed where
 * they happened. Composed from the kit; the rules are the pure files'.
 */

import { createContext, memo, useContext, useEffect, useRef, useState, type ReactNode } from "react"

import { reducedMotionIsRequested } from "../../../kit/src/screen"
import { splitBoardDelta } from "../boards/board-delta"
import { Markdown, ProseLinks } from "../chat/chat-markdown"
import type { PendingRequest } from "../chat/chat-protocol"
import type { ConversationContentRef } from "../../../protocol/src/conversation-pages"
import type { ChatEntry, LiveTail, QueuedMessage, ToolCallView } from "../chat/chat-session"
import { AnnotatableDiff, numberDiffLines, type NumberedDiffLine } from "../chat/DiffAnnotation"
import { splitPromptBlocks, type PromptBlock } from "../chat/prompt-blocks"
import { cx, FOCUS_RING, Icon, Loader, MailTurn, OptionCard, StateDot, Trace, UserTurn, type TraceKind } from "../../../kit/src/index"
import { askOf, nextCardOf, type AskFacts } from "./option-cards"

/* ————— traces: one folded row per step of the agent's process ————— */

const FILE_KEYS = ["path", "file", "filePath"] as const
const ARG_KEYS = [...FILE_KEYS, "command", "pattern", "query", "url"] as const

/** The first of `keys` the call carries as words. */
const argAt = (tool: ToolCallView, keys: readonly string[]): string => {
  for (const key of keys) {
    const value = tool.args[key]
    if (typeof value === "string" && value !== "") return value
  }
  return ""
}

const fileOf = (tool: ToolCallView): string => argAt(tool, FILE_KEYS)

/** pi loads a skill by reading its `SKILL.md` (pi docs/skills.md): the
 *  directory holding that file is the skill, and its name is the skill's. */
const skillOf = (tool: ToolCallView): string => /([^/]+)\/SKILL\.md$/.exec(fileOf(tool))?.[1] ?? ""

const traceKindOf = (tool: ToolCallView): TraceKind => {
  const name = tool.toolName.toLowerCase()
  if (name === "tend") return "mcp"
  if (name.includes("read") && skillOf(tool) !== "") return "skill"
  if (["read", "ls", "glob", "grep", "rg", "find", "list"].some((word) => name.includes(word))) return "read"
  if (["edit", "write", "apply", "patch"].some((word) => name.includes(word))) return "edit"
  if (name.includes("bash") || name.includes("shell") || name.includes("exec")) return "bash"
  if (name.includes("fetch") || name.includes("web") || name.includes("browser")) return "web"
  return "mcp"
}

/** The one-line DATA summary of a call (never a sentence): the tend tool's
 *  command, a skill's name, else the first path-like argument. */
const argOf = (tool: ToolCallView, kind: TraceKind): string => {
  const args = tool.args
  if (kind === "skill") return skillOf(tool)
  if (tool.toolName === "tend" && typeof args.command === "string") {
    const input = args.input
    const first = typeof input === "object" && input !== null ? Object.values(input).find((value): value is string => typeof value === "string") : undefined
    return first === undefined ? args.command : `${args.command} · ${first}`
  }
  const named = argAt(tool, ARG_KEYS)
  if (named !== "") return named
  /* An MCP call names its server and tool: both print, as drawn. */
  return Object.values(args)
    .filter((value): value is string => typeof value === "string" && value !== "")
    .slice(0, 2)
    .join(" · ")
}

const diffTextOf = (tool: ToolCallView): string | null => {
  const diff = tool.details?.diff
  return typeof diff === "string" && diff !== "" ? diff : null
}

type EditPair = { readonly oldText: string; readonly newText: string }
const editPairsOf = (tool: ToolCallView): EditPair[] => {
  const edits = tool.args.edits
  if (Array.isArray(edits)) {
    return edits
      .map((edit) => edit as Record<string, unknown>)
      .filter((edit) => typeof edit.oldText === "string" || typeof edit.newText === "string")
      .map((edit) => ({ oldText: String(edit.oldText ?? ""), newText: String(edit.newText ?? "") }))
  }
  if (typeof tool.args.oldText === "string" || typeof tool.args.newText === "string") {
    return [{ oldText: String(tool.args.oldText ?? ""), newText: String(tool.args.newText ?? "") }]
  }
  return []
}

/* pi's old/new pairs carry no numbering: old then new, anchored on the file
   alone, the quoted line doing the pointing. */
const pairLines = (pairs: readonly EditPair[]): NumberedDiffLine[] =>
  pairs.flatMap((pair) => [
    ...(pair.oldText === "" ? [] : pair.oldText.split("\n").map((line): NumberedDiffLine => ({ text: `-${line}`, tone: "removed", anchor: null }))),
    ...(pair.newText === "" ? [] : pair.newText.split("\n").map((line): NumberedDiffLine => ({ text: `+${line}`, tone: "added", anchor: null }))),
  ])

const diffCounts = (diff: string | null, pairs: readonly EditPair[]): string | undefined => {
  let added = 0
  let removed = 0
  if (diff !== null) {
    for (const line of diff.split("\n")) {
      if (line.startsWith("+") && !line.startsWith("+++")) added += 1
      else if (line.startsWith("-") && !line.startsWith("---")) removed += 1
    }
  } else if (pairs.length > 0) {
    for (const pair of pairs) {
      removed += pair.oldText === "" ? 0 : pair.oldText.split("\n").length
      added += pair.newText === "" ? 0 : pair.newText.split("\n").length
    }
  } else {
    return undefined
  }
  return `+${added} −${removed}`
}

const tailOf = (text: string, lines: number): string => {
  const all = text.split("\n")
  return all.length <= lines ? text : all.slice(-lines).join("\n")
}

/** A tool's output, as the machine printed it. */
function Output({ children }: { readonly children: string }) {
  return (
    <pre className="my-1 max-h-[320px] overflow-auto whitespace-pre-wrap break-words font-mono text-fact leading-[1.5] text-muted">
      {children}
    </pre>
  )
}

/** What the row needs to finish reading an entry whose page carried only
 *  its head: the read verb, already bound to this conversation. */
export type ContentPort = {
  readonly read: (content: ConversationContentRef, signal?: AbortSignal) => Promise<{ text: string; complete: boolean; byteLength: number }>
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

const countOf = (omitted: { bytes: number; lines: number }): string =>
  omitted.lines > 0 ? `+${omitted.lines.toLocaleString()} line${omitted.lines === 1 ? "" : "s"}`
    : `+${Math.max(1, Math.round(omitted.bytes / 1024)).toLocaleString()} KB`

/** The tail of an entry the page did not carry: pulled in place, under the
 *  head that is already on screen. Tend's own words, never the author's. */
export function InlineRemainder({ omitted, content }: {
  readonly omitted: { bytes: number; lines: number } | null | undefined
  readonly content: ConversationContentRef | null | undefined
}) {
  const port = useContext(ContentContext)
  const [rest, setRest] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [oversized, setOversized] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  if (omitted == null || (omitted.bytes === 0 && omitted.lines === 0)) return null
  if (rest !== null) return <Output>{rest}</Output>
  if (oversized && content != null && port !== null) {
    return (
      <p className="my-1 font-mono text-fact text-faint">
        {`${Math.round(content.byteLength / (1024 * 1024))} MB is too much for this row — `}
        <button type="button" className={cx("cursor-pointer border-0 bg-transparent p-0 font-mono text-fact text-faint underline", FOCUS_RING)} onClick={() => port.open(content)}>
          open the full content
        </button>
      </p>
    )
  }
  const reachable = content != null && port !== null
  return (
    <p className="my-1 font-mono text-fact text-faint">
      {reachable ? (
        <button
          type="button"
          className={cx("cursor-pointer border-0 bg-transparent p-0 font-mono text-fact text-faint underline", FOCUS_RING)}
          disabled={loading}
          onClick={() => {
            setLoading(true); setFailed(null)
            void port.read(content!).then(
              (answer) => {
                setLoading(false)
                /* Past the row's budget: the viewer pages it exactly, and
                   the reader is told so rather than handed a piece. */
                if (!answer.complete) { setOversized(true); return }
                setRest(answer.text)
              },
              (error: unknown) => { setFailed(error instanceof Error ? error.message : "The rest of this output could not be read"); setLoading(false) },
            )
          }}
        >
          {loading ? "Reading…" : `${countOf(omitted)} — show the rest`}
        </button>
      ) : `${countOf(omitted)} not shown`}
      {failed === null ? null : <span className="ml-2 text-red">{failed}</span>}
    </p>
  )
}

/** The row's verb: the tend tool by name, an MCP call by its own tool's
 *  name, everything else by its kind. */
const labelOf = (tool: ToolCallView, kind: TraceKind): string => {
  if (tool.toolName === "tend") return "tend"
  return kind === "mcp" ? tool.toolName : kind
}

function ToolTrace({ tool, quiet }: { readonly tool: ToolCallView; readonly quiet?: boolean }) {
  const kind = traceKindOf(tool)
  /* tri-state: null = the row decides (running / failed open), a choice wins */
  const [choice, setChoice] = useState<boolean | null>(null)
  const running = !tool.done
  const open = choice ?? (running || tool.isError)
  const diff = kind === "edit" ? diffTextOf(tool) : null
  const pairs = kind === "edit" && diff === null ? editPairsOf(tool) : []
  const output = tool.done ? tool.resultText : tool.partial
  let word: string | undefined
  if (tool.isError) word = "failed"
  else if (running) word = "running"
  else if (kind === "edit") word = diffCounts(diff, pairs)
  else if (waitingOf(tool) !== null) word = countOf(waitingOf(tool)!)
  return (
    <Trace
      kind={kind}
      label={labelOf(tool, kind)}
      arg={quiet ? "" : argOf(tool, kind)}
      word={word}
      {...(tool.isError ? { tone: "error" as const } : {})}
      open={open}
      onToggle={() => setChoice(!open)}
    >
      {diff !== null ? <AnnotatableDiff file={fileOf(tool)} lines={numberDiffLines(diff)} /> : null}
      {pairs.length > 0 ? <AnnotatableDiff file={fileOf(tool)} lines={pairLines(pairs)} /> : null}
      {output !== null && output !== "" && (kind !== "edit" || diff === null) ? (
        /* A head the page truncated stays head-first: its own last lines are
           not the end of anything. */
        <Output>{waitingOf(tool) === null ? tailOf(output, running ? 16 : 60) : output}</Output>
      ) : null}
      <InlineRemainder omitted={waitingOf(tool)} content={tool.content} />
    </Trace>
  )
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
  hostsAsk,
}: {
  readonly thinkingParts: readonly string[]
  readonly textParts: readonly string[]
  readonly tools: readonly ToolCallView[]
  readonly hostsAsk?: boolean
}) {
  return (
    <>
      <Thinking parts={thinkingParts} />
      {textParts.map((text, index) => (text.trim() === "" ? null : <Markdown key={`t${index}`} text={text} />))}
      {tools.map((tool) => (
        /* The ask's cards under this turn say the question (h3): the asking
           tool's own arg line would print it twice (ledger 269). */
        <ToolTrace key={tool.toolCallId} tool={tool} quiet={hostsAsk === true && isAsker(tool)} />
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
          <AgentParts thinkingParts={entry.thinkingParts} textParts={entry.textParts} tools={entry.tools} {...(hostsAsk === undefined ? {} : { hostsAsk })} />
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
      <AgentParts thinkingParts={live.thinkingParts} textParts={live.textParts} tools={live.tools} />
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
 *  letter jumps (h3). Once answered the chosen card keeps its ring. */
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
  readonly onAnswer: (requestId: string, answer: object, letter: string) => void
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
            onAnswer={answered === undefined ? () => onAnswer(request.id, card.answer, card.letter) : undefined}
          />
        </span>
      ))}
    </div>
  )
}

/* ————— the loading rows (h8) ————— */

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
        <div key={width} aria-hidden="true" className="h-3 rounded-chip bg-hover" style={{ width }} />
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
