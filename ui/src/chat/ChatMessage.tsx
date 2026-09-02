/**
 * One transcript entry, drawn. The chat prints (D10): your turns are
 * right-hand bubbles, the agent's answer is the sheet's own type, and the
 * agent's process — thinking, tool calls — is one quiet trace of folded
 * rows before the answer. No attribution ticks: alignment carries the
 * speaker. No hand voice here; the hand stays on the board.
 *
 * Completed entries are memoized: the controller keeps an unchanged entry's
 * object identity across snapshots, so a re-reduced transcript re-renders
 * only what actually changed.
 */

import {
  Brain,
  ChevronRight,
  FileText,
  Globe,
  MousePointerClick,
  Pencil,
  Shapes,
  Terminal,
  Wrench,
  type LucideIcon,
} from "lucide-react"
import { memo, useState, type ReactNode } from "react"

import { splitBoardDelta } from "../boards/board-delta"
import { splitPromptBlocks, type PromptBlock } from "./prompt-blocks"
import type { ChatEntry, LiveTail, QueuedMessage, ToolCallView } from "./chat-session"
import type { Json, PendingRequest } from "./chat-protocol"
import { Markdown } from "./chat-markdown"
import {
  AnnotatableDiff,
  numberDiffLines,
  type NumberedDiffLine,
} from "./DiffAnnotation"

/* ————— tool vocabulary: kind + a one-line DATA summary (never a sentence) ————— */

type ToolKind = "read" | "edit" | "execute" | "fetch" | "other"

const kindOf = (toolName: string): ToolKind => {
  const name = toolName.toLowerCase()
  if (["read", "ls", "glob", "grep", "rg", "find", "list"].some((n) => name.includes(n)))
    return "read"
  if (["edit", "write", "apply", "patch"].some((n) => name.includes(n))) return "edit"
  if (name.includes("bash") || name.includes("shell") || name.includes("exec"))
    return "execute"
  if (name.includes("fetch") || name.includes("web") || name.includes("browser"))
    return "fetch"
  return "other"
}

/* The kind is drawn, not written: an icon carries it. */
const KIND_ICON: Record<ToolKind, LucideIcon> = {
  read: FileText,
  edit: Pencil,
  execute: Terminal,
  fetch: Globe,
  other: Wrench,
}

const summaryOf = (tool: ToolCallView): string => {
  const args = tool.args
  const first = (keys: string[]): string | null => {
    for (const key of keys) {
      const value = args[key]
      if (typeof value === "string" && value !== "") return value
    }
    return null
  }
  return (
    first(["path", "file", "filePath", "command", "pattern", "query", "url"]) ??
    Object.values(args).find((v): v is string => typeof v === "string") ??
    ""
  )
}

/* ————— diffs: pi's edit tool ships a display diff in result details ————— */

const diffTextOf = (tool: ToolCallView): string | null => {
  const diff = tool.details?.diff
  return typeof diff === "string" && diff !== "" ? diff : null
}

type EditPair = { oldText: string; newText: string }
const editPairsOf = (tool: ToolCallView): EditPair[] => {
  const edits = tool.args.edits
  if (Array.isArray(edits)) {
    return edits
      .map((e) => e as Json)
      .filter((e) => typeof e.oldText === "string" || typeof e.newText === "string")
      .map((e) => ({ oldText: String(e.oldText ?? ""), newText: String(e.newText ?? "") }))
  }
  if (typeof tool.args.oldText === "string" || typeof tool.args.newText === "string") {
    return [{ oldText: String(tool.args.oldText ?? ""), newText: String(tool.args.newText ?? "") }]
  }
  return []
}

const diffCounts = (tool: ToolCallView): { added: number; removed: number } | null => {
  const diff = diffTextOf(tool)
  if (diff !== null) {
    let added = 0
    let removed = 0
    for (const line of diff.split("\n")) {
      if (line.startsWith("+") && !line.startsWith("+++")) added += 1
      else if (line.startsWith("-") && !line.startsWith("---")) removed += 1
    }
    return { added, removed }
  }
  const pairs = editPairsOf(tool)
  if (pairs.length === 0) return null
  let added = 0
  let removed = 0
  for (const pair of pairs) {
    removed += pair.oldText === "" ? 0 : pair.oldText.split("\n").length
    added += pair.newText === "" ? 0 : pair.newText.split("\n").length
  }
  return { added, removed }
}

/* pi's old/new pairs carry no numbering: old then new, anchored on the file
   alone, the quoted line doing the pointing. */
const pairLines = (pairs: EditPair[]): NumberedDiffLine[] =>
  pairs.flatMap((pair) => [
    ...(pair.oldText === ""
      ? []
      : pair.oldText
          .split("\n")
          .map((line): NumberedDiffLine => ({ text: `-${line}`, tone: "removed", anchor: null }))),
    ...(pair.newText === ""
      ? []
      : pair.newText
          .split("\n")
          .map((line): NumberedDiffLine => ({ text: `+${line}`, tone: "added", anchor: null }))),
  ])

/** The file an edit touched, for the annotation's anchor. */
const fileOf = (tool: ToolCallView): string => {
  for (const key of ["path", "file", "filePath"]) {
    const value = tool.args[key]
    if (typeof value === "string" && value !== "") return value
  }
  return ""
}

const tailOf = (text: string, lines: number): string => {
  const all = text.split("\n")
  return all.length <= lines ? text : all.slice(-lines).join("\n")
}

/* ————— the trace: one folded row per step of the agent's process ————— */

const TraceRow = ({
  icon: Icon,
  open,
  onToggle,
  headClassName,
  children,
  body,
  tone,
}: {
  icon: LucideIcon
  open: boolean
  onToggle: () => void
  /** The head's extra class — the tool card's tests find it by name. */
  headClassName?: string
  children: ReactNode
  body: ReactNode
  tone?: "running" | "error"
}) => (
  <div className="chat-trace" data-tone={tone}>
    <button
      type="button"
      className={`chat-trace__head${headClassName === undefined ? "" : ` ${headClassName}`}`}
      aria-expanded={open}
      onClick={onToggle}
    >
      <ChevronRight
        size={12}
        strokeWidth={2}
        className="chat-trace__chevron"
        data-open={open ? "" : undefined}
        aria-hidden="true"
      />
      <Icon size={14} strokeWidth={1.8} className="chat-trace__icon" aria-hidden="true" />
      {children}
    </button>
    {open ? <div className="chat-trace__body">{body}</div> : null}
  </div>
)

/** The board delta under a user message: one folded row, closed by default. */
const BoardDeltaCard = ({ summary, delta }: { summary: string; delta: string }) => {
  const [open, setOpen] = useState(false)
  return (
    <TraceRow
      icon={Shapes}
      open={open}
      onToggle={() => setOpen((held) => !held)}
      headClassName="chat-board-delta__head"
      body={<pre className="chat-tool__output">{delta}</pre>}
    >
      <span className="chat-trace__label">{summary === "" ? "board" : summary}</span>
    </TraceRow>
  )
}

export const ToolCallCard = ({ tool }: { tool: ToolCallView }) => {
  const kind = kindOf(tool.toolName)
  /* tri-state: null = the card decides (running/error open), true/false = the
     reader's choice, which always wins */
  const [choice, setChoice] = useState<boolean | null>(null)
  const running = !tool.done
  const open = choice ?? (running || tool.isError)
  const counts = kind === "edit" ? diffCounts(tool) : null
  const diff = kind === "edit" ? diffTextOf(tool) : null
  const pairs = kind === "edit" && diff === null ? editPairsOf(tool) : []
  const output = tool.done ? tool.resultText : tool.partial
  return (
    <TraceRow
      icon={KIND_ICON[kind]}
      open={open}
      onToggle={() => setChoice(!open)}
      headClassName={`chat-tool__head chat-tool--${kind}`}
      tone={tool.isError ? "error" : running ? "running" : undefined}
      body={
        <>
          {diff !== null ? (
            <AnnotatableDiff file={fileOf(tool)} lines={numberDiffLines(diff)} />
          ) : null}
          {pairs.length > 0 ? (
            <AnnotatableDiff file={fileOf(tool)} lines={pairLines(pairs)} />
          ) : null}
          {output !== null && output !== "" && (kind !== "edit" || diff === null) ? (
            <pre className="chat-tool__output">{running ? tailOf(output, 16) : tailOf(output, 60)}</pre>
          ) : null}
        </>
      }
    >
      <span className="chat-tool__name">{tool.toolName}</span>
      <span className="chat-tool__summary">{summaryOf(tool)}</span>
      {counts !== null ? (
        <span className="chat-tool__counts">
          <span className="chat-tool__added">+{counts.added}</span>{" "}
          <span className="chat-tool__removed">−{counts.removed}</span>
        </span>
      ) : null}
      {running ? <span className="chat-tool__running">running</span> : null}
      {tool.isError ? <span className="chat-tool__failed">failed</span> : null}
    </TraceRow>
  )
}

const Thinking = ({ parts, live = false }: { parts: string[]; live?: boolean }) => {
  const [open, setOpen] = useState(false)
  const body = parts.join("\n\n").trim()
  if (body === "") return null
  return (
    <TraceRow
      icon={Brain}
      open={open}
      onToggle={() => setOpen((current) => !current)}
      headClassName="chat-thinking__head"
      tone={live ? "running" : undefined}
      body={<div className="chat-thinking__body">{body}</div>}
    >
      <span className="chat-trace__label">Thinking</span>
    </TraceRow>
  )
}

/* ————— transcript entries ————— */

export type Speaker = "you" | "pi" | "$" | null

export const speakerOf = (entry: ChatEntry): Speaker => {
  switch (entry.kind) {
    case "user":
      return "you"
    case "assistant":
      return "pi"
    case "bash":
      return "$"
    default:
      return null
  }
}

/** Any other block that rode along — a desk's selection — folds the same
 *  way, named by its header and how many lines it carried. */
const AttachedBlockCard = ({ block }: { block: PromptBlock }) => {
  const [open, setOpen] = useState(false)
  const lines = block.text.split("\n").length - 1
  return (
    <TraceRow
      icon={MousePointerClick}
      open={open}
      onToggle={() => setOpen((held) => !held)}
      headClassName="chat-attached-block__head"
      body={<pre className="chat-tool__output">{block.text}</pre>}
    >
      <span className="chat-trace__label">
        {block.name} · {lines} line{lines === 1 ? "" : "s"}
      </span>
    </TraceRow>
  )
}

/** The user's own words print; every block that rode along — the board
 *  delta, a desk's selection — folds beneath them in the trace idiom, named
 *  by what it carried. */
const UserWords = ({ text, imageCount }: { text: string; imageCount: number }) => {
  const { words, blocks } = splitPromptBlocks(text)
  return (
    <>
      {words === "" ? null : <p className="chat-user-text">{words}</p>}
      {imageCount > 0 ? (
        <span className="chat-attachment-note">{imageCount} image{imageCount > 1 ? "s" : ""}</span>
      ) : null}
      {blocks.map((block) =>
        block.name === "board" ? (
          <BoardDeltaCard
            key={block.text}
            summary={splitBoardDelta(block.text).summary}
            delta={block.text}
          />
        ) : (
          <AttachedBlockCard key={block.text} block={block} />
        ),
      )}
    </>
  )
}

const EntryBody = ({
  entry,
  continues,
  onEdit,
}: {
  entry: ChatEntry
  continues: boolean
  onEdit?: (entryId: string) => void
}) => {
  switch (entry.kind) {
    case "user": {
      const editableEntryId = entry.entryId
      return (
        <div className={`chat-turn chat-turn--user${entry.local ? " chat-turn--pending" : ""}`}>
          <UserWords text={entry.text} imageCount={entry.imageCount} />
          {editableEntryId !== null && onEdit !== undefined ? (
            <button
              type="button"
              className="chat-user-edit"
              aria-label="Edit this message in a fork"
              title="Edit in a fork"
              onClick={() => onEdit(editableEntryId)}
            >
              <Pencil size={13} strokeWidth={1.8} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      )
    }
    case "assistant":
      return (
        <div
          className="chat-turn chat-turn--agent"
          data-continues={continues ? "" : undefined}
        >
          <Thinking parts={entry.thinkingParts} />
          {entry.textParts.map((text, i) =>
            text.trim() === "" ? null : <Markdown key={`t${i}`} text={text} />,
          )}
          {entry.tools.map((tool) => (
            <ToolCallCard key={tool.toolCallId} tool={tool} />
          ))}
          {entry.errorMessage !== null ? (
            <p className="chat-turn__error">{entry.errorMessage}</p>
          ) : null}
          {entry.stopReason === "aborted" ? (
            <p className="chat-receipt">aborted</p>
          ) : null}
        </div>
      )
    case "bash":
      return (
        <div className="chat-turn chat-turn--machine">
          <pre className="chat-tool__output">
            {entry.command}
            {"\n"}
            {entry.output}
          </pre>
        </div>
      )
    case "compaction":
      return (
        <section className="chat-compaction" aria-label="Compacted context">
          <p className="chat-compaction__label">compacted context</p>
          <div className="chat-compaction__body">
            <Markdown text={entry.summary} />
          </div>
        </section>
      )
    case "receipt":
      return (
        <p className="chat-receipt">
          {entry.label} · {entry.body.slice(0, 200)}
        </p>
      )
    default:
      return null
  }
}

/** Frozen rows skip re-render entirely: the controller keeps entry identity
 *  stable across snapshots, so this memo's shallow check is the whole test. */
export const ChatMessage = memo(EntryBody)

export const LiveTailView = ({ live, continues }: { live: LiveTail; continues: boolean }) => (
  <div className="chat-turn chat-turn--agent" data-continues={continues ? "" : undefined}>
    <Thinking parts={live.thinkingParts} live={live.textParts.length === 0 && live.tools.length === 0} />
    {live.textParts.map((text, i) =>
      text.trim() === "" ? null : <Markdown key={`lt${i}`} text={text} />,
    )}
    {live.tools.map((tool) => (
      <ToolCallCard key={tool.toolCallId} tool={tool} />
    ))}
  </div>
)

/* ————— a message the agent has not read yet ————— */

/** A queued row stands BELOW the agent's live work — where it is in the
 *  conversation: submitted, not read. The outline (not the filled bubble)
 *  says unread; solid accent = after the current tool call, dashed = once
 *  the turn or compaction settles. When pi folds it in, the row leaves and
 *  the filled bubble prints above the answer it actually shaped. */
export const QueuedTurn = ({ queued }: { queued: QueuedMessage }) => (
  <div
    className="chat-turn chat-turn--user chat-turn--queued"
    data-mode={queued.mode}
    aria-label={queued.mode === "steer" ? "queued for the next tool call" : "queued for when the turn is done"}
  >
    <UserWords text={queued.text} imageCount={0} />
    <span className="chat-queued-note">
      {queued.mode === "steer" ? "next tool call" : "when done"}
    </span>
  </div>
)

/* ————— extension-UI request, inline in the transcript ————— */

export const RequestCard = ({
  request,
  respond,
}: {
  request: PendingRequest
  respond: (requestId: string, response: object) => void
}) => {
  const [value, setValue] = useState(
    typeof request.prefill === "string" ? request.prefill : "",
  )
  const title = typeof request.title === "string" ? request.title : request.method
  const message = typeof request.message === "string" ? request.message : null
  return (
    <div className="chat-request">
      <p className="chat-request__title">{title}</p>
      {message !== null ? <p className="chat-request__message">{message}</p> : null}
      {request.method === "select" && Array.isArray(request.options) ? (
        <div className="chat-request__options">
          {request.options.map((option) => (
            <button
              key={String(option)}
              type="button"
              className="chat-button"
              onClick={() => respond(request.id, { value: String(option) })}
            >
              {String(option)}
            </button>
          ))}
        </div>
      ) : null}
      {request.method === "confirm" ? (
        <div className="chat-request__options">
          <button type="button" className="chat-button" onClick={() => respond(request.id, { confirmed: true })}>
            Yes
          </button>
          <button type="button" className="chat-button" onClick={() => respond(request.id, { confirmed: false })}>
            No
          </button>
        </div>
      ) : null}
      {request.method === "input" || request.method === "editor" ? (
        <div className="chat-request__options">
          <textarea
            className="chat-request__input"
            rows={request.method === "editor" ? 5 : 1}
            value={value}
            placeholder={typeof request.placeholder === "string" ? request.placeholder : ""}
            onChange={(e) => setValue(e.target.value)}
          />
          <button type="button" className="chat-button" onClick={() => respond(request.id, { value })}>
            Send
          </button>
        </div>
      ) : null}
      <button
        type="button"
        className="chat-request__cancel"
        onClick={() => respond(request.id, { cancelled: true })}
      >
        Dismiss
      </button>
      {typeof request.timeout === "number" ? (
        <span className="chat-request__deadline">auto-resolves in {Math.round(request.timeout / 1000)}s</span>
      ) : null}
    </div>
  )
}
