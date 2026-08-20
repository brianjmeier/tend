/**
 * The chat prototype panel: M0 of the chat-surface plan. Shell-furniture
 * shapes only — nothing here is a kit export yet.
 *
 * Voices (Brian's ruling, 2026-08-19): the agent's PRESENCE wears the hand —
 * the status line, the settled mark, an attribution tick where the speaker
 * changes — while the answer's markdown prints. Thinking is muted mono,
 * collapsed. Tool cards are machine receipts. No third voice.
 */

import { useEffect, useRef, useState, useSyncExternalStore } from "react"

import type {
  ChatController,
  ChatEntry,
  LiveTail,
  ToolCallView,
} from "./controller"
import { Markdown } from "./markdown"
import type { Json, PendingRequest, PiCommandInfo } from "./protocol"

/* ————— glyphs: the leaf-plane send mark and the stop square ————— */

const SendGlyph = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {/* a paper plane with a leaf's curved edges; the fold line is the midrib */}
    <path d="M21 3C15.6 4.3 8.4 7.2 3.6 10.1c-.6.3-.5 1.1.1 1.4l5.6 2.2 2.2 5.6c.3.6 1.1.7 1.4.1C15.8 14.6 19.7 8.3 21 3Z" />
    <path d="M21 3 9.3 13.7" />
  </svg>
)

const StopGlyph = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" stroke="none" aria-hidden>
    <rect x="6.5" y="6.5" width="11" height="11" rx="2.5" />
  </svg>
)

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
  <div className="cp-diff">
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
        <div key={i} className={`cp-diff__line cp-diff__line--${tone}`}>
          {line === "" ? " " : line}
        </div>
      )
    })}
  </div>
)

const DiffPairs = ({ pairs }: { pairs: EditPair[] }) => (
  <div className="cp-diff">
    {pairs.map((pair, p) => (
      <div key={p} className="cp-diff__pair">
        {pair.oldText.split("\n").map((line, i) => (
          <div key={`o${i}`} className="cp-diff__line cp-diff__line--removed">
            -{line}
          </div>
        ))}
        {pair.newText.split("\n").map((line, i) => (
          <div key={`n${i}`} className="cp-diff__line cp-diff__line--added">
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

const ToolCard = ({ tool }: { tool: ToolCallView }) => {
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
      className={`cp-tool cp-tool--${kind}${tool.isError ? " cp-tool--error" : ""}`}
      data-running={running ? "" : undefined}
    >
      <button type="button" className="cp-tool__head" onClick={() => setChoice(!open)}>
        <span className="cp-tool__caret" data-open={open ? "" : undefined} />
        <span className="cp-tool__kind">{kind}</span>
        <span className="cp-tool__name">{tool.toolName}</span>
        <span className="cp-tool__summary">{summaryOf(tool)}</span>
        {counts !== null ? (
          <span className="cp-tool__counts">
            <span className="cp-tool__added">+{counts.added}</span>{" "}
            <span className="cp-tool__removed">−{counts.removed}</span>
          </span>
        ) : null}
        {running ? <span className="cp-tool__running">running</span> : null}
        {tool.isError ? <span className="cp-tool__failed">failed</span> : null}
      </button>
      {open ? (
        <div className="cp-tool__body">
          {diff !== null ? <DiffLines diff={diff} /> : null}
          {pairs.length > 0 ? <DiffPairs pairs={pairs} /> : null}
          {output !== null && output !== "" && (kind !== "edit" || diff === null) ? (
            <pre className="cp-tool__output">{running ? tailOf(output, 16) : tailOf(output, 60)}</pre>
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
    <details className="cp-thinking">
      <summary>thinking · {body.length > 999 ? `${Math.round(body.length / 1000)}k` : body.length} chars</summary>
      <pre>{body}</pre>
    </details>
  )
}

/* The tick prints only where the speaker changes — repeating it on every
   turn is noise (Brian, M0 feedback round 1). */
type Speaker = "you" | "pi" | "$" | null

const speakerOf = (entry: ChatEntry): Speaker => {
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
    className={`cp-tick ${speaker === "pi" ? "cp-tick--agent" : "cp-tick--print"}`}
    aria-hidden={!show}
  >
    {show ? speaker : ""}
  </span>
)

const EntryView = ({ entry, showTick }: { entry: ChatEntry; showTick: boolean }) => {
  switch (entry.kind) {
    case "user":
      return (
        <div className={`cp-turn cp-turn--user${entry.local ? " cp-turn--pending" : ""}`}>
          <Tick speaker="you" show={showTick} />
          <div className="cp-turn__body">
            <p className="cp-user-text">{entry.text}</p>
            {entry.imageCount > 0 ? (
              <span className="cp-attachment-note">{entry.imageCount} image{entry.imageCount > 1 ? "s" : ""}</span>
            ) : null}
          </div>
        </div>
      )
    case "assistant":
      return (
        <div className="cp-turn cp-turn--agent">
          <Tick speaker="pi" show={showTick} />
          <div className="cp-turn__body">
            <Thinking parts={entry.thinkingParts} />
            {entry.textParts.map((text, i) =>
              text.trim() === "" ? null : <Markdown key={`t${i}`} text={text} />,
            )}
            {entry.tools.map((tool) => (
              <ToolCard key={tool.toolCallId} tool={tool} />
            ))}
            {entry.errorMessage !== null ? (
              <p className="cp-turn__error">{entry.errorMessage}</p>
            ) : null}
            {entry.stopReason === "aborted" ? (
              <p className="cp-receipt">aborted</p>
            ) : null}
          </div>
        </div>
      )
    case "bash":
      return (
        <div className="cp-turn cp-turn--machine">
          <Tick speaker="$" show={showTick} />
          <div className="cp-turn__body">
            <pre className="cp-tool__output">
              {entry.command}
              {"\n"}
              {entry.output}
            </pre>
          </div>
        </div>
      )
    case "receipt":
      return (
        <p className="cp-receipt">
          {entry.label} · {entry.body.slice(0, 200)}
        </p>
      )
    default:
      return null
  }
}

const LiveView = ({ live, showTick }: { live: LiveTail; showTick: boolean }) => (
  <div className="cp-turn cp-turn--agent">
    <Tick speaker="pi" show={showTick} />
    <div className="cp-turn__body">
      <Thinking parts={live.thinkingParts} />
      {live.textParts.map((text, i) =>
        text.trim() === "" ? null : <Markdown key={`lt${i}`} text={text} />,
      )}
      {live.tools.map((tool) => (
        <ToolCard key={tool.toolCallId} tool={tool} />
      ))}
    </div>
  </div>
)

/* ————— extension-UI request, inline in the transcript ————— */

const RequestCard = ({
  request,
  respond,
}: {
  request: PendingRequest
  respond: (requestId: string, response: Json) => void
}) => {
  const [value, setValue] = useState(
    typeof request.prefill === "string" ? request.prefill : "",
  )
  const title = typeof request.title === "string" ? request.title : request.method
  const message = typeof request.message === "string" ? request.message : null
  return (
    <div className="cp-request">
      <p className="cp-request__title">{title}</p>
      {message !== null ? <p className="cp-request__message">{message}</p> : null}
      {request.method === "select" && Array.isArray(request.options) ? (
        <div className="cp-request__options">
          {request.options.map((option) => (
            <button
              key={String(option)}
              type="button"
              className="cp-button"
              onClick={() => respond(request.id, { value: String(option) })}
            >
              {String(option)}
            </button>
          ))}
        </div>
      ) : null}
      {request.method === "confirm" ? (
        <div className="cp-request__options">
          <button type="button" className="cp-button" onClick={() => respond(request.id, { confirmed: true })}>
            Yes
          </button>
          <button type="button" className="cp-button" onClick={() => respond(request.id, { confirmed: false })}>
            No
          </button>
        </div>
      ) : null}
      {request.method === "input" || request.method === "editor" ? (
        <div className="cp-request__options">
          <textarea
            className="cp-request__input"
            rows={request.method === "editor" ? 5 : 1}
            value={value}
            placeholder={typeof request.placeholder === "string" ? request.placeholder : ""}
            onChange={(e) => setValue(e.target.value)}
          />
          <button type="button" className="cp-button" onClick={() => respond(request.id, { value })}>
            Send
          </button>
        </div>
      ) : null}
      <button
        type="button"
        className="cp-request__cancel"
        onClick={() => respond(request.id, { cancelled: true })}
      >
        Dismiss
      </button>
      {typeof request.timeout === "number" ? (
        <span className="cp-request__deadline">auto-resolves in {Math.round(request.timeout / 1000)}s</span>
      ) : null}
    </div>
  )
}

/* ————— the command palette: extension commands, prompts, and skills ————— */

const SOURCE_LABEL: Record<PiCommandInfo["source"], string> = {
  extension: "cmd",
  prompt: "prompt",
  skill: "skill",
}

/* Panel-local commands: they act on the session's controls, not the agent. */
const LOCAL_COMMANDS: PiCommandInfo[] = [
  { name: "model", description: "Cycle the model — the bar dropdown picks directly", source: "extension" },
  { name: "effort", description: "Cycle the thinking level — Tab does this too", source: "extension" },
]

type ModelChoice = { id: string; name: string; provider: string }

/* ————— the draft stash: ⌘/Ctrl+S parks a message, survives reloads ————— */

const STASH_KEY = "tend.chatproto.stash"

const loadStash = (): string[] => {
  try {
    const raw = window.localStorage.getItem(STASH_KEY)
    const parsed = raw === null ? [] : (JSON.parse(raw) as unknown)
    return Array.isArray(parsed) ? parsed.filter((s): s is string => typeof s === "string") : []
  } catch {
    return []
  }
}

const saveStash = (stash: string[]): void => {
  try {
    window.localStorage.setItem(STASH_KEY, JSON.stringify(stash))
  } catch {
    /* a full or absent storage only costs persistence */
  }
}

const formatTokens = (tokens: number): string =>
  tokens >= 1000 ? `${Math.round(tokens / 1000)}k` : String(tokens)

const formatCost = (cost: number): string =>
  cost >= 10 ? `$${cost.toFixed(0)}` : `$${cost.toFixed(2)}`

const paletteQueryOf = (draft: string): string | null => {
  if (!draft.startsWith("/")) return null
  const token = draft.slice(1)
  if (/\s/.test(token)) return null
  return token
}

const paletteMatches = (
  commands: PiCommandInfo[],
  query: string,
): PiCommandInfo[] => {
  const lower = query.toLowerCase()
  const starts = commands.filter((c) => c.name.toLowerCase().startsWith(lower))
  const contains = commands.filter(
    (c) => !c.name.toLowerCase().startsWith(lower) && c.name.toLowerCase().includes(lower),
  )
  return [...starts, ...contains].slice(0, 8)
}

/* ————— the panel ————— */

export const ChatProto = ({ controller }: { controller: ChatController }) => {
  const model = useSyncExternalStore(controller.subscribe, controller.getModel)
  const [draft, setDraft] = useState("")
  const [commands, setCommands] = useState<PiCommandInfo[] | null>(null)
  const [models, setModels] = useState<ModelChoice[]>([])
  const [stash, setStash] = useState<string[]>(loadStash)
  const [paletteIndex, setPaletteIndex] = useState(0)
  const [paletteDismissed, setPaletteDismissed] = useState<string | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const pinnedRef = useRef(true)

  useEffect(() => {
    const element = scrollRef.current
    if (element !== null && pinnedRef.current) {
      element.scrollTop = element.scrollHeight
    }
  }, [model])

  useEffect(() => {
    if (model.connection !== "live" || commands !== null) return
    void controller.command({ type: "get_commands" }).then((response) => {
      const data = response.data as { commands?: PiCommandInfo[] } | undefined
      setCommands([...LOCAL_COMMANDS, ...(Array.isArray(data?.commands) ? data.commands : [])])
    })
    void controller.command({ type: "get_available_models" }).then((response) => {
      const data = response.data as { models?: (Json & ModelChoice)[] } | undefined
      if (Array.isArray(data?.models)) {
        setModels(
          data.models.map((m) => ({
            id: String(m.id),
            name: typeof m.name === "string" ? m.name : String(m.id),
            provider: String(m.provider ?? ""),
          })),
        )
      }
    })
  }, [model.connection, commands, controller])

  const updateStash = (next: string[]): void => {
    setStash(next)
    saveStash(next)
  }

  /* ⌘S with a draft parks it; ⌘S on an empty composer pops the latest back. */
  const stashDraft = (): void => {
    const message = draft.trim()
    if (message !== "") {
      updateStash([...stash, message])
      setDraft("")
      return
    }
    const latest = stash[stash.length - 1]
    if (latest !== undefined) {
      updateStash(stash.slice(0, -1))
      setDraft(latest)
    }
  }

  /* Restoring over a non-empty draft swaps rather than clobbers. */
  const restoreStash = (index: number): void => {
    const chosen = stash[index]
    if (chosen === undefined) return
    const rest = stash.filter((_, i) => i !== index)
    const current = draft.trim()
    updateStash(current === "" ? rest : [...rest, current])
    setDraft(chosen)
  }

  const cycleThinking = (): void => {
    void controller.command({ type: "cycle_thinking_level" })
  }
  const cycleModel = (): void => {
    void controller.command({ type: "cycle_model" })
  }

  const running = model.status === "running"

  const query = paletteQueryOf(draft)
  const matches =
    query !== null && commands !== null ? paletteMatches(commands, query) : []
  const paletteOpen = matches.length > 0 && paletteDismissed !== query
  const selected = Math.min(paletteIndex, Math.max(0, matches.length - 1))

  const complete = (command: PiCommandInfo): void => {
    setDraft(`/${command.name} `)
    setPaletteIndex(0)
  }

  const send = (mode: "auto" | "followUp"): void => {
    const message = draft.trim()
    if (message === "") return
    setDraft("")
    setPaletteIndex(0)
    /* the two panel-local commands act on the controls, not the agent */
    if (message === "/model") {
      cycleModel()
      return
    }
    if (message === "/effort") {
      cycleThinking()
      return
    }
    if (mode === "followUp") void controller.followUp(message)
    else void controller.prompt(message)
  }

  /* Speaker-change ticks: one pass over what the transcript will show. */
  let previousSpeaker: Speaker = null
  const rows = model.entries.map((entry) => {
    const speaker = speakerOf(entry)
    const showTick = speaker !== null && speaker !== previousSpeaker
    previousSpeaker = speaker
    return { entry, showTick }
  })
  const liveShowsTick = previousSpeaker !== "pi" && model.live !== null

  return (
    <div className="cp-panel">
      <header className="cp-bar">
        <span className="cp-bar__title type-mono-body">chat prototype</span>
        {models.length > 0 ? (
          <select
            className="cp-bar__select type-mono-fact"
            value={models.find((m) => m.name === model.modelName || m.id === model.modelName)?.id ?? ""}
            onChange={(e) => {
              const chosen = models.find((m) => m.id === e.target.value)
              if (chosen !== undefined) {
                void controller.command({
                  type: "set_model",
                  provider: chosen.provider,
                  modelId: chosen.id,
                })
              }
            }}
          >
            <option value="" disabled>
              {model.modelName ?? "model"}
            </option>
            {models.map((m) => (
              <option key={`${m.provider}/${m.id}`} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        ) : (
          <span className="cp-bar__model type-mono-fact">{model.modelName ?? "—"}</span>
        )}
        {model.thinkingLevel !== null ? (
          <button
            type="button"
            className="cp-bar__effort type-mono-fact"
            title="Thinking level — click or Tab cycles"
            onClick={cycleThinking}
          >
            {model.thinkingLevel}
          </button>
        ) : null}
        {model.stats !== null ? (
          <span className="cp-bar__stats type-mono-fact">
            {model.stats.contextTokens !== null ? (
              <>
                ctx {formatTokens(model.stats.contextTokens)}
                {model.stats.contextPercent !== null ? ` · ${model.stats.contextPercent}%` : ""}
              </>
            ) : null}
            {model.stats.cost !== null ? ` · ${formatCost(model.stats.cost)}` : ""}
            {model.stats.cacheHitPercent !== null ? ` · cache ${model.stats.cacheHitPercent}%` : ""}
          </span>
        ) : null}
        <span className="cp-bar__status type-hand-note" data-status={model.status}>
          {model.status === "running"
            ? (model.statusLines[0] ?? "thinking…")
            : model.status === "exited"
              ? "gone"
              : model.status === "starting"
                ? "waking…"
                : (model.statusLines[0] ?? "settled ✓")}
        </span>
        {model.connection !== "live" ? (
          <span className="cp-bar__connection type-stamp">{model.connection}</span>
        ) : null}
      </header>

      <div
        ref={scrollRef}
        className="cp-transcript"
        onScroll={(e) => {
          const el = e.currentTarget
          pinnedRef.current = el.scrollTop + el.clientHeight >= el.scrollHeight - 48
        }}
      >
        <div className="cp-transcript__inner">
          {rows.map(({ entry, showTick }) => (
            <EntryView key={entry.key} entry={entry} showTick={showTick} />
          ))}
          {model.live !== null ? (
            <LiveView live={model.live} showTick={liveShowsTick} />
          ) : null}
          {running && model.live === null ? (
            <p className="cp-working type-hand-note">working…</p>
          ) : null}
          {model.pendingRequests.map((request) => (
            <RequestCard
              key={request.id}
              request={request}
              respond={(id, response) => void controller.respond(id, response)}
            />
          ))}
          {model.exit !== null ? (
            <p className="cp-receipt cp-receipt--error">
              pi exited ({model.exit.code ?? "?"}) {model.exit.stderrTail.slice(-300)}
            </p>
          ) : null}
        </div>
      </div>

      {!pinnedRef.current && running ? (
        <button
          type="button"
          className="cp-jump"
          onClick={() => {
            pinnedRef.current = true
            const el = scrollRef.current
            if (el !== null) el.scrollTop = el.scrollHeight
          }}
        >
          jump to latest
        </button>
      ) : null}

      <footer className="cp-composer">
        {model.notices.map((notice) => (
          <p key={notice.key} className={`cp-notice cp-notice--${notice.tone}`}>
            {notice.message}
          </p>
        ))}
        {model.widgets.map((lines, i) => (
          <pre key={`w${i}`} className="cp-widget">
            {lines.join("\n")}
          </pre>
        ))}
        {stash.length > 0 ? (
          <div className="cp-queue">
            {stash.map((text, i) => (
              <span key={`st${i}`} className="cp-stash__chip">
                <button
                  type="button"
                  className="cp-stash__restore"
                  title="Restore to the composer"
                  onClick={() => restoreStash(i)}
                >
                  stashed · {text.slice(0, 60)}
                </button>
                <button
                  type="button"
                  className="cp-stash__drop"
                  aria-label="Discard stashed message"
                  onClick={() => updateStash(stash.filter((_, j) => j !== i))}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        ) : null}
        {model.queue.steering.length > 0 || model.queue.followUp.length > 0 ? (
          <div className="cp-queue">
            {model.queue.steering.map((text, i) => (
              <span key={`s${i}`} className="cp-queue__chip">
                next tool call · {text.slice(0, 60)}
              </span>
            ))}
            {model.queue.followUp.map((text, i) => (
              <span key={`f${i}`} className="cp-queue__chip cp-queue__chip--follow">
                when done · {text.slice(0, 60)}
              </span>
            ))}
          </div>
        ) : null}
        <div className="cp-composer__field">
          {paletteOpen ? (
            <div className="cp-palette" role="listbox">
              {matches.map((command, index) => (
                <button
                  key={command.name}
                  type="button"
                  role="option"
                  aria-selected={index === selected}
                  className={`cp-palette__row${index === selected ? " cp-palette__row--selected" : ""}`}
                  onMouseDown={(e) => {
                    e.preventDefault()
                    complete(command)
                  }}
                >
                  <span className="cp-palette__name">/{command.name}</span>
                  <span className={`cp-palette__source cp-palette__source--${command.source}`}>
                    {SOURCE_LABEL[command.source]}
                  </span>
                  {command.description !== undefined ? (
                    <span className="cp-palette__description">{command.description}</span>
                  ) : null}
                </button>
              ))}
            </div>
          ) : null}
          <textarea
            className="cp-composer__input"
            rows={Math.min(6, Math.max(1, draft.split("\n").length))}
            value={draft}
            placeholder={
              running ? "↩ steer now · ⇥ queue for after" : "Talk to the agent — / for commands"
            }
            onChange={(e) => {
              setDraft(e.target.value)
              setPaletteIndex(0)
            }}
            onKeyDown={(e) => {
              if (paletteOpen) {
                if (e.key === "ArrowDown") {
                  e.preventDefault()
                  setPaletteIndex((selected + 1) % matches.length)
                  return
                }
                if (e.key === "ArrowUp") {
                  e.preventDefault()
                  setPaletteIndex((selected - 1 + matches.length) % matches.length)
                  return
                }
                if (e.key === "Tab" || e.key === "Enter") {
                  e.preventDefault()
                  const chosen = matches[selected]
                  if (chosen !== undefined) complete(chosen)
                  return
                }
                if (e.key === "Escape") {
                  /* close the palette without touching the run */
                  e.preventDefault()
                  setPaletteDismissed(query)
                  setPaletteIndex(0)
                  return
                }
              }
              if (e.key === "s" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault()
                stashDraft()
                return
              }
              if (e.key === "Tab" && !e.shiftKey) {
                e.preventDefault()
                /* Codex CLI parity: with a drafted message mid-run, Tab queues
                   it for when the turn is DONE (pi followUp) while Enter
                   steers after the current tool call. An empty Tab keeps
                   cycling the thinking level. */
                if (running && draft.trim() !== "") send("followUp")
                else cycleThinking()
                return
              }
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault()
                send(e.metaKey && running ? "followUp" : "auto")
              }
              if (e.key === "Escape" && running) {
                e.preventDefault()
                void controller.abort()
              }
            }}
          />
          <button
            type="button"
            className={`cp-icon-send${running && draft.trim() === "" ? " cp-icon-send--stop" : ""}`}
            aria-label={running && draft.trim() === "" ? "Stop the run" : running ? "Steer" : "Send"}
            disabled={!running && draft.trim() === ""}
            onClick={() => {
              if (running && draft.trim() === "") void controller.abort()
              else send("auto")
            }}
          >
            {running && draft.trim() === "" ? <StopGlyph /> : <SendGlyph />}
          </button>
        </div>
        <p className="cp-composer__hint type-mono-fact">
          {running
            ? "↩ steer — lands after the current tool call · ⇥ queue for when the run is done · ⌘s stash · esc stop"
            : "↩ send · shift-↩ newline · / commands · ⇥ effort · ⌘s stash"}
        </p>
      </footer>
    </div>
  )
}
