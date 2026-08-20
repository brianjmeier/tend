/**
 * The composer: Codex-parity keys (Brian's ruling 5) — Enter steers a
 * running turn and sends an idle one, Tab with a draft mid-run queues it
 * for when the run is done, Shift+Enter breaks the line, Esc aborts a
 * stream, ⌘/Ctrl+S parks the draft in the per-session stash. The slash
 * palette completes extension commands, prompts, and skills.
 *
 * On a resting session the same field wakes: the send button reads
 * "Wake & send", and the one gesture revives through the ordinary verb and
 * speaks the first prompt (lawful — prompt is a verb, unlike mail).
 */

import { useState } from "react"

import type { TendChatImage } from "../client"
import type { ChatModel } from "./chat-session"
import type { PiCommandInfo } from "./chat-protocol"

/* ————— attachments: paste or drop an image, it rides the next prompt ————— */

const MAX_ATTACHED_IMAGES = 4
const MAX_IMAGE_BYTES = 8 * 1024 * 1024

const imageFromFile = (file: File): Promise<TendChatImage | null> =>
  new Promise((resolve) => {
    if (!file.type.startsWith("image/") || file.size > MAX_IMAGE_BYTES) {
      resolve(null)
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      const url = typeof reader.result === "string" ? reader.result : ""
      const comma = url.indexOf(",")
      if (comma === -1) {
        resolve(null)
        return
      }
      resolve({ type: "image", data: url.slice(comma + 1), mimeType: file.type })
    }
    reader.onerror = () => resolve(null)
    reader.readAsDataURL(file)
  })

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

/* ————— the draft stash: ⌘/Ctrl+S parks a message, survives reloads.
   Keyed per session (decision D6) — one conversation's parked thought does
   not surface in another's composer. ————— */

const stashKeyFor = (sessionId: string): string => `tend.chat.stash.${sessionId}`

const loadStash = (sessionId: string): string[] => {
  try {
    const raw = window.localStorage.getItem(stashKeyFor(sessionId))
    const parsed = raw === null ? [] : (JSON.parse(raw) as unknown)
    return Array.isArray(parsed) ? parsed.filter((s): s is string => typeof s === "string") : []
  } catch {
    return []
  }
}

const saveStash = (sessionId: string, stash: string[]): void => {
  try {
    window.localStorage.setItem(stashKeyFor(sessionId), JSON.stringify(stash))
  } catch {
    /* a full or absent storage only costs persistence */
  }
}

/* ————— the slash palette ————— */

const SOURCE_LABEL: Record<PiCommandInfo["source"], string> = {
  extension: "cmd",
  prompt: "prompt",
  skill: "skill",
}

/* Panel-local commands: they act on the session's controls, not the agent. */
export const LOCAL_COMMANDS: PiCommandInfo[] = [
  { name: "model", description: "Cycle the model — the bar dropdown picks directly", source: "extension" },
  { name: "effort", description: "Cycle the thinking level — Tab does this too", source: "extension" },
]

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

export const ChatComposer = ({
  model,
  sessionId,
  commands,
  resting,
  onPrompt,
  onFollowUp,
  onAbort,
  onCycleModel,
  onCycleThinking,
  onNotice,
}: {
  model: ChatModel
  sessionId: string
  commands: PiCommandInfo[] | null
  /** True for a resting session: the send becomes Wake & send, and the
   *  caller's onPrompt carries the revive. */
  resting: boolean
  onPrompt: (message: string, images?: TendChatImage[]) => Promise<void>
  onFollowUp: (message: string) => Promise<void>
  onAbort: () => void
  onCycleModel: () => void
  onCycleThinking: () => void
  onNotice: (message: string) => void
}) => {
  const [draft, setDraft] = useState("")
  const [images, setImages] = useState<TendChatImage[]>([])
  const [encoding, setEncoding] = useState(0)
  const [stash, setStash] = useState<string[]>(() => loadStash(sessionId))
  const [paletteIndex, setPaletteIndex] = useState(0)
  const [paletteDismissed, setPaletteDismissed] = useState<string | null>(null)

  const running = model.status === "running" && !resting

  const updateStash = (next: string[]): void => {
    setStash(next)
    saveStash(sessionId, next)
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

  const query = paletteQueryOf(draft)
  const matches =
    query !== null && commands !== null ? paletteMatches(commands, query) : []
  const paletteOpen = matches.length > 0 && paletteDismissed !== query
  const selected = Math.min(paletteIndex, Math.max(0, matches.length - 1))

  const complete = (command: PiCommandInfo): void => {
    setDraft(`/${command.name} `)
    setPaletteIndex(0)
  }

  const attach = (files: Iterable<File>): void => {
    /* Cap BEFORE encoding: a hundred-file drop must not base64 a hundred
       files to keep four. */
    const room = Math.max(0, MAX_ATTACHED_IMAGES - images.length)
    const chosen = [...files].slice(0, room)
    if (chosen.length === 0) return
    setEncoding((count) => count + 1)
    void Promise.all(chosen.map(imageFromFile))
      .then((loaded) => {
        const accepted = loaded.filter(
          (image): image is TendChatImage => image !== null,
        )
        if (accepted.length === 0) return
        setImages((current) =>
          [...current, ...accepted].slice(0, MAX_ATTACHED_IMAGES),
        )
      })
      .finally(() => setEncoding((count) => count - 1))
  }

  const send = (mode: "auto" | "followUp"): void => {
    const message = draft.trim()
    if (message === "") return
    setDraft("")
    setPaletteIndex(0)
    /* the two panel-local commands act on the controls, not the agent */
    if (message === "/model") {
      onCycleModel()
      return
    }
    if (message === "/effort") {
      onCycleThinking()
      return
    }
    if (encoding > 0) {
      /* An attachment is still encoding: sending now would silently hand
         it to a LATER prompt. Keep the words; say why. */
      setDraft(message)
      onNotice("An image is still attaching — one moment.")
      return
    }
    if (mode === "followUp" && images.length > 0) {
      /* pi's follow_up carries text only (S4's law): refuse the whole
         submission rather than quietly leaving the images behind. */
      setDraft(message)
      onNotice("Images ride only an ordinary prompt — send them after the run settles.")
      return
    }
    const attached = images
    if (mode !== "followUp") setImages([])
    const spoken =
      mode === "followUp"
        ? onFollowUp(message)
        : onPrompt(message, attached.length > 0 ? attached : undefined)
    void spoken.catch(() => {
      /* A refusal hands the words back — into an empty composer only, so a
         newer draft is never clobbered. */
      setDraft((current) => (current === "" ? message : current))
      if (mode !== "followUp" && attached.length > 0) {
        setImages((current) => (current.length === 0 ? attached : current))
      }
    })
  }

  return (
    <footer className="chat-composer">
      {model.notices.map((notice) => (
        <p key={notice.key} className={`chat-notice chat-notice--${notice.tone}`}>
          {notice.message}
        </p>
      ))}
      {images.length > 0 ? (
        <div className="chat-queue">
          {images.map((image, i) => (
            <span key={`img${i}`} className="chat-stash__chip">
              <span className="chat-stash__restore">
                image · {image.mimeType.replace("image/", "")} ·{" "}
                {Math.max(1, Math.round((image.data.length * 3) / 4 / 1024))}kb
              </span>
              <button
                type="button"
                className="chat-stash__drop"
                aria-label="Remove attached image"
                onClick={() =>
                  setImages((current) => current.filter((_, j) => j !== i))
                }
              >
                ×
              </button>
            </span>
          ))}
        </div>
      ) : null}
      {stash.length > 0 ? (
        <div className="chat-queue">
          {stash.map((text, i) => (
            <span key={`st${i}`} className="chat-stash__chip">
              <button
                type="button"
                className="chat-stash__restore"
                title="Restore to the composer"
                onClick={() => restoreStash(i)}
              >
                stashed · {text.slice(0, 60)}
              </button>
              <button
                type="button"
                className="chat-stash__drop"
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
        <div className="chat-queue">
          {model.queue.steering.map((text, i) => (
            <span key={`s${i}`} className="chat-queue__chip">
              next tool call · {text.slice(0, 60)}
            </span>
          ))}
          {model.queue.followUp.map((text, i) => (
            <span key={`f${i}`} className="chat-queue__chip chat-queue__chip--follow">
              when done · {text.slice(0, 60)}
            </span>
          ))}
        </div>
      ) : null}
      <div className="chat-composer__field">
        {paletteOpen ? (
          <div className="chat-palette" role="listbox">
            {matches.map((command, index) => (
              <button
                key={command.name}
                type="button"
                role="option"
                aria-selected={index === selected}
                className={`chat-palette__row${index === selected ? " chat-palette__row--selected" : ""}`}
                onMouseDown={(e) => {
                  e.preventDefault()
                  complete(command)
                }}
              >
                <span className="chat-palette__name">/{command.name}</span>
                <span className={`chat-palette__source chat-palette__source--${command.source}`}>
                  {SOURCE_LABEL[command.source]}
                </span>
                {command.description !== undefined ? (
                  <span className="chat-palette__description">{command.description}</span>
                ) : null}
              </button>
            ))}
          </div>
        ) : null}
        <textarea
          className="chat-composer__input"
          rows={Math.min(6, Math.max(1, draft.split("\n").length))}
          value={draft}
          onPaste={(e) => {
            const files = [...e.clipboardData.items]
              .filter((item) => item.kind === "file")
              .map((item) => item.getAsFile())
              .filter((file): file is File => file !== null)
            if (files.length > 0) {
              e.preventDefault()
              attach(files)
            }
          }}
          onDrop={(e) => {
            if (e.dataTransfer.files.length > 0) {
              e.preventDefault()
              attach(e.dataTransfer.files)
            }
          }}
          onDragOver={(e) => e.preventDefault()}
          placeholder={
            resting
              ? "This conversation is resting — speak to wake it"
              : running
                ? "↩ steer now · ⇥ queue for after"
                : "Talk to the agent — / for commands"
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
              else onCycleThinking()
              return
            }
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault()
              send(e.metaKey && running ? "followUp" : "auto")
            }
            /* Esc-to-abort lives on the panel root, so it works from any
               focus — only the palette's dismiss outranks it here. */
          }}
        />
        <button
          type="button"
          className={`chat-icon-send${running && draft.trim() === "" ? " chat-icon-send--stop" : ""}`}
          aria-label={
            running && draft.trim() === ""
              ? "Stop the run"
              : running
                ? "Steer"
                : resting
                  ? "Wake & send"
                  : "Send"
          }
          disabled={!running && draft.trim() === ""}
          onClick={() => {
            if (running && draft.trim() === "") onAbort()
            else send("auto")
          }}
        >
          {running && draft.trim() === "" ? <StopGlyph /> : <SendGlyph />}
        </button>
      </div>
      <p className="chat-composer__hint type-mono-fact">
        {resting
          ? "↩ wake & send — the same conversation picks back up"
          : running
            ? "↩ steer — lands after the current tool call · ⇥ queue for when the run is done · ⌘s stash · esc stop"
            : "↩ send · shift-↩ newline · / commands · ⇥ effort · ⌘s stash"}
      </p>
    </footer>
  )
}
