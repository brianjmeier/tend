/**
 * One transcript entry, drawn. Voices (Brian's ruling): the agent's
 * PRESENCE wears the hand — the attribution tick where the speaker changes,
 * the settled mark — while the answer's markdown prints. Thinking is muted
 * mono, collapsed. Tool cards are machine receipts. No third voice.
 *
 * Completed entries are memoized: the controller keeps an unchanged entry's
 * object identity across snapshots, so a re-reduced transcript re-renders
 * only what actually changed.
 */

import { memo, useState } from "react"

import type { ChatEntry, LiveTail, ToolCallView } from "./chat-session"
import type { Json, PendingRequest } from "./chat-protocol"
import { Markdown } from "./chat-markdown"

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

const DiffLines = ({ diff }: { diff: string }) => (
  <div className="chat-diff">
    {diff.split("\n").map((line, i) => {
      const tone =
        line.startsWith("+") && !line.startsWith("+++")
          ? "added"
          : line.startsWith("-") && !line.startsWith("---")
            ? "removed"
            : line.startsWith("@@")
              ? "hunk"
              : "context"
      return (
        <div key={i} className={`chat-diff__line chat-diff__line--${tone}`}>
          {line === "" ? " " : line}
        </div>
      )
    })}
  </div>
)

const DiffPairs = ({ pairs }: { pairs: EditPair[] }) => (
  <div className="chat-diff">
    {pairs.map((pair, p) => (
      <div key={p} className="chat-diff__pair">
        {pair.oldText.split("\n").map((line, i) => (
          <div key={`o${i}`} className="chat-diff__line chat-diff__line--removed">
            -{line}
          </div>
        ))}
        {pair.newText.split("\n").map((line, i) => (
          <div key={`n${i}`} className="chat-diff__line chat-diff__line--added">
            +{line}
          </div>
        ))}
      </div>
    ))}
  </div>
)

const tailOf = (text: string, lines: number): string => {
  const all = text.split("\n")
  return all.length <= lines ? text : all.slice(-lines).join("\n")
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
    <div
      className={`chat-tool chat-tool--${kind}${tool.isError ? " chat-tool--error" : ""}`}
      data-running={running ? "" : undefined}
    >
      <button type="button" className="chat-tool__head" onClick={() => setChoice(!open)}>
        <span className="chat-tool__caret" data-open={open ? "" : undefined} />
        <span className="chat-tool__kind">{kind}</span>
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
      </button>
      {open ? (
        <div className="chat-tool__body">
          {diff !== null ? <DiffLines diff={diff} /> : null}
          {pairs.length > 0 ? <DiffPairs pairs={pairs} /> : null}
          {output !== null && output !== "" && (kind !== "edit" || diff === null) ? (
            <pre className="chat-tool__output">{running ? tailOf(output, 16) : tailOf(output, 60)}</pre>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

/* ————— transcript entries ————— */

const Thinking = ({ parts }: { parts: string[] }) => {
  const body = parts.join("\n\n").trim()
  if (body === "") return null
  return (
    <details className="chat-thinking">
      <summary>thinking · {body.length > 999 ? `${Math.round(body.length / 1000)}k` : body.length} chars</summary>
      <pre>{body}</pre>
    </details>
  )
}

/* The tick prints only where the speaker changes — repeating it on every
   turn is noise (Brian, M0 feedback round 1). */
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

const Tick = ({ speaker, show }: { speaker: Speaker; show: boolean }) => (
  <span
    className={`chat-tick ${speaker === "pi" ? "chat-tick--agent" : "chat-tick--print"}`}
    aria-hidden={!show}
  >
    {show ? speaker : ""}
  </span>
)

const EntryBody = ({ entry, showTick }: { entry: ChatEntry; showTick: boolean }) => {
  switch (entry.kind) {
    case "user":
      return (
        <div className={`chat-turn chat-turn--user${entry.local ? " chat-turn--pending" : ""}`}>
          <Tick speaker="you" show={showTick} />
          <div className="chat-turn__body">
            <p className="chat-user-text">{entry.text}</p>
            {entry.imageCount > 0 ? (
              <span className="chat-attachment-note">{entry.imageCount} image{entry.imageCount > 1 ? "s" : ""}</span>
            ) : null}
          </div>
        </div>
      )
    case "assistant":
      return (
        <div className="chat-turn chat-turn--agent">
          <Tick speaker="pi" show={showTick} />
          <div className="chat-turn__body">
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
        </div>
      )
    case "bash":
      return (
        <div className="chat-turn chat-turn--machine">
          <Tick speaker="$" show={showTick} />
          <div className="chat-turn__body">
            <pre className="chat-tool__output">
              {entry.command}
              {"\n"}
              {entry.output}
            </pre>
          </div>
        </div>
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

export const LiveTailView = ({ live, showTick }: { live: LiveTail; showTick: boolean }) => (
  <div className="chat-turn chat-turn--agent">
    <Tick speaker="pi" show={showTick} />
    <div className="chat-turn__body">
      <Thinking parts={live.thinkingParts} />
      {live.textParts.map((text, i) =>
        text.trim() === "" ? null : <Markdown key={`lt${i}`} text={text} />,
      )}
      {live.tools.map((tool) => (
        <ToolCallCard key={tool.toolCallId} tool={tool} />
      ))}
    </div>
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
