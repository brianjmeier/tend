/**
 * The composer: Codex-parity keys (Brian's ruling 5) — Enter steers a
 * running turn and sends an idle one; while compacting, Enter queues for
 * the rewritten context. Tab with a draft mid-run queues it for when the
 * run is done, Shift+Enter breaks the line, Esc aborts a stream, ⌘/Ctrl+S
 * parks the draft in the per-session stash. The slash palette completes
 * extension commands, prompts, and skills.
 *
 * On a resting session the same field wakes: the send button reads
 * "Wake & send", and the one gesture revives through the ordinary verb and
 * speaks the first prompt (lawful — prompt is a verb, unlike mail).
 */

import { ChevronDown, Paperclip, Search, Square } from "lucide-react"
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ForwardedRef,
} from "react"

import type {
  TendMachineFileUpload,
  TendUploadedFile,
} from "../client"
import { FloatingMenu } from "../FloatingMenu"
import type { ChatModel } from "./chat-session"
import type { PiCommandInfo } from "./chat-protocol"
import { splitPromptBlocks } from "./prompt-blocks"

/* ————— attachments: picker, paste, or drop snapshots source bytes now so
   a temporary filesystem item can disappear before the prompt is sent. ————— */

const MAX_ATTACHED_IMAGES = 4
const MAX_IMAGE_BYTES = 8 * 1024 * 1024
const MAX_ATTACHED_FILES = 8
const MAX_FILE_BYTES = 10 * 1024 * 1024

const fileData = async (file: File): Promise<string> => {
  const bytes = new Uint8Array(await file.arrayBuffer())
  let binary = ""
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000))
  }
  return btoa(binary)
}

const uploadFromFile = async (
  file: File,
): Promise<TendMachineFileUpload | null> => {
  const limit = file.type.startsWith("image/")
    ? MAX_IMAGE_BYTES
    : MAX_FILE_BYTES
  if (file.size <= 0 || file.size > limit) return null
  try {
    return {
      name: file.name || "file",
      mimeType: file.type || "application/octet-stream",
      sizeBytes: file.size,
      data: await fileData(file),
    }
  } catch {
    return null
  }
}

/* ————— the send mark: a leaf paper plane. The blade bows, the fold line
   is the midrib, the tail notch grows a petiole — Tend's leaf, folded to
   fly (Brian, 2026-08-27: "a custom leaf paper plane"). Drawn to lucide's
   grid so it sits beside the other marks. ————— */

const SendGlyph = () => (
  <svg
    viewBox="0 0 24 24"
    width="17"
    height="17"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden
  >
    <path d="M21 3C14.6 4.1 8.9 6.5 4.6 9.7c-.7.5-.5 1.5.3 1.8l5.5 2" />
    <path d="M21 3c-1.1 6.5-3.5 12.3-7 17.2-.5.7-1.5.5-1.7-.3l-1.9-6.4" />
    <path d="M21 3c-3.6 3.1-7.2 6.6-10.6 10.5" />
    <path d="M10.4 13.5 6.8 18" />
  </svg>
)

/* ————— the controls: model and thinking level, each a chip at the
   composer's foot that opens Tend's own menu (the strip picker's, hung
   above from the body). A resting session's controls are facts: nothing to
   choose until it wakes. ————— */

export type ModelChoice = { id: string; name: string; provider: string }

type MenuGroup = {
  label: string | null
  items: { key: string; label: string; checked: boolean; isDefault?: boolean }[]
}

export const modelKey = (choice: { provider: string; id: string }): string =>
  `${choice.provider}/${choice.id}`

/** Models by provider, in the order the child listed them. The context's
 *  default, when one is set, is marked on its row — a second fact beside
 *  the session's own choice, never the same mark. */
const modelGroups = (
  models: ModelChoice[],
  current: string | null,
  defaultKey: string | null = null,
): MenuGroup[] => {
  const groups: MenuGroup[] = []
  for (const choice of models) {
    let group = groups.find((g) => g.label === choice.provider)
    if (group === undefined) {
      group = { label: choice.provider, items: [] }
      groups.push(group)
    }
    const key = modelKey(choice)
    group.items.push({
      key,
      label: choice.name,
      checked: choice.name === current || choice.id === current,
      isDefault: key === defaultKey,
    })
  }
  return groups
}

/** Past this many rows the menu grows a filter field: a provider list of
 *  forty models is a search, not a scroll. */
const FILTER_FROM = 12

/* A control's popover: opens from its chip, closes on Esc (focus back on
   the chip), on a click away, or on a choice. Shared by the model menu and
   the thinking slider so the two controls behave as one kind of thing. */
const usePopover = (onDismiss?: () => void) => {
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const dismiss = (): void => {
    setOpen(false)
    onDismiss?.()
  }
  useEffect(() => {
    if (!open) return
    const away = (event: MouseEvent): void => {
      const target = event.target
      if (!(target instanceof Node)) return
      if (trigger.current?.contains(target) === true) return
      if (target instanceof HTMLElement && target.closest(".chat-menu") !== null) return
      dismiss()
    }
    document.addEventListener("mousedown", away)
    return () => document.removeEventListener("mousedown", away)
  }, [open])
  const close = (): void => {
    dismiss()
    trigger.current?.focus()
  }
  const chip = (name: string, value: string) => (
    <button
      ref={trigger}
      type="button"
      className="chat-control"
      aria-haspopup="menu"
      aria-expanded={open}
      aria-label={name}
      title={name}
      onClick={() => (open ? dismiss() : setOpen(true))}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.preventDefault()
          close()
        }
      }}
    >
      <span className="chat-control__value">{value}</span>
      <ChevronDown size={13} strokeWidth={2} aria-hidden="true" />
    </button>
  )
  return { trigger, open, dismiss, close, chip }
}

const ControlMenu = ({
  name,
  value,
  groups,
  onChoose,
  onDefault,
}: {
  /** What the control is, for the label and the menu's name. */
  name: string
  value: string
  groups: MenuGroup[]
  onChoose: (key: string) => void
  /** Present when rows can be named the context's default: a mark beside
   *  each row sets it, the marked row's mark clears it. */
  onDefault?: (key: string, isDefault: boolean) => void
}) => {
  const menu = useRef<HTMLDivElement>(null)
  const [filter, setFilter] = useState("")
  /* Closing always forgets the filter — reopening shows the whole list. */
  const { trigger, open, close, chip } = usePopover(() => setFilter(""))
  /* Focus lands in the menu as it mounts: the filter when there is one,
     else the chosen row — and the arrows walk the rows from there. A ref
     callback, not an effect: FloatingMenu renders nothing until it has
     measured its anchor, so the menu's DOM arrives a pass after `open`. */
  const mountMenu = useCallback((root: HTMLDivElement | null) => {
    menu.current = root
    if (root === null) return
    const field = root.querySelector<HTMLElement>("input")
    const chosen = root.querySelector<HTMLElement>('[role="menuitemradio"][aria-checked="true"]')
    const first = root.querySelector<HTMLElement>('[role="menuitemradio"]')
    ;(field ?? chosen ?? first)?.focus()
  }, [])
  const step = (from: Element | null, delta: 1 | -1): void => {
    const rows = [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? [])]
    if (rows.length === 0) return
    const index = rows.findIndex((row) => row === from)
    const next = index === -1 ? (delta === 1 ? 0 : rows.length - 1) : (index + delta + rows.length) % rows.length
    rows[next]?.focus()
  }
  const total = groups.reduce((count, group) => count + group.items.length, 0)
  const filterable = total > FILTER_FROM
  const needle = filter.trim().toLowerCase()
  const shown =
    needle === ""
      ? groups
      : groups
          .map((group) => ({
            ...group,
            items: group.items.filter(
              (item) =>
                item.label.toLowerCase().includes(needle) ||
                (group.label ?? "").toLowerCase().includes(needle),
            ),
          }))
          .filter((group) => group.items.length > 0)
  return (
    <>
      {chip(name, value)}
      {open && trigger.current !== null ? (
        <FloatingMenu
          anchor={trigger.current}
          placement="above"
          className="workspace-tab-picker chat-menu"
          label={name}
        >
          <div
            ref={mountMenu}
            onKeyDown={(e) => {
              /* Esc closes the menu and nothing else: preventDefault keeps
                 the panel's Esc-aborts-the-run contract out of it. */
              if (e.key === "Escape") {
                e.preventDefault()
                close()
                return
              }
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault()
                step(document.activeElement, e.key === "ArrowDown" ? 1 : -1)
              }
            }}
          >
            {filterable ? (
              <label className="chat-menu__filter">
                <Search size={13} strokeWidth={2} aria-hidden="true" />
                <input
                  type="text"
                  autoFocus
                  value={filter}
                  aria-label={`Filter ${name.toLowerCase()}`}
                  placeholder="Filter"
                  onChange={(e) => setFilter(e.target.value)}
                />
              </label>
            ) : null}
            <div className="chat-menu__rows">
              {shown.map((group, index) => (
                <div
                  key={group.label ?? index}
                  className="chat-menu__group"
                  role="group"
                  aria-label={group.label ?? undefined}
                >
                  {group.label !== null ? (
                    <div className="chat-menu__heading">{group.label}</div>
                  ) : null}
                  {group.items.map((item) => (
                    <div key={item.key} className="chat-menu__row">
                      <button
                        type="button"
                        role="menuitemradio"
                        aria-checked={item.checked}
                        className="workspace-tab-picker__item"
                        onClick={() => {
                          onChoose(item.key)
                          close()
                        }}
                      >
                        <span className="workspace-tab-picker__title">{item.label}</span>
                        <span className="chat-menu__mark" aria-hidden="true">
                          {item.checked ? "✓" : ""}
                        </span>
                      </button>
                      {onDefault === undefined ? null : (
                        <button
                          type="button"
                          className="chat-menu__default"
                          aria-pressed={item.isDefault === true}
                          aria-label={
                            item.isDefault === true
                              ? `${item.label} is this context's default — press to clear`
                              : `Make ${item.label} this context's default`
                          }
                          title={item.isDefault === true ? "Default for new sessions" : "Make default"}
                          onClick={(e) => {
                            e.stopPropagation()
                            onDefault(item.key, item.isDefault === true)
                          }}
                        >
                          {item.isDefault === true ? "★" : "☆"}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </FloatingMenu>
      ) : null}
    </>
  )
}

/* ————— the thinking level: a chip like the model's; clicking it opens
   the slider where the menu would hang — one stop per level pi reports,
   the levels printed under the track, the arrows step it, a choice
   closes it. (Brian, 2026-08-27: "a slider, not a dropdown … if I click
   the current effort level then the slider should appear where the
   drop-down was.") ————— */

const ThinkingControl = ({
  levels,
  value,
  onChoose,
}: {
  levels: string[]
  value: string
  onChoose: (level: string) => void
}) => {
  const { trigger, open, close, chip } = usePopover()
  const index = Math.max(0, levels.indexOf(value))
  return (
    <>
      {chip("Thinking level", value)}
      {open && trigger.current !== null ? (
        <FloatingMenu
          anchor={trigger.current}
          placement="above"
          className="workspace-tab-picker chat-menu chat-effort"
          label="Thinking level"
        >
          <div
            className="chat-effort__body"
            onKeyDown={(e) => {
              /* Esc closes the popover and nothing else (the panel's
                 Esc-aborts contract stays out of it). */
              if (e.key === "Escape") {
                e.preventDefault()
                close()
              }
            }}
          >
            <span className="chat-effort__track" style={{ "--stops": levels.length } as CSSProperties}>
              {/* Uncontrolled and keyed on the value: the child's word resets
                  the thumb, and `onInput` fires where React's delegated
                  onChange does not (the ui test-dom). */}
              <input
                key={value}
                ref={(node) => node?.focus()}
                type="range"
                min={0}
                max={Math.max(0, levels.length - 1)}
                step={1}
                defaultValue={index}
                aria-label="Thinking level"
                aria-valuetext={value}
                onInput={(e) => {
                  const next = levels[Number(e.currentTarget.value)]
                  if (next !== undefined && next !== value) onChoose(next)
                }}
              />
            </span>
            <div className="chat-effort__levels" aria-hidden="true">
              {levels.map((level) => (
                <span key={level} data-current={level === value ? "" : undefined}>
                  {level}
                </span>
              ))}
            </div>
          </div>
        </FloatingMenu>
      ) : null}
    </>
  )
}

/* ————— the print line's facts: context and cost ————— */

const formatTokens = (tokens: number): string =>
  tokens >= 1000 ? `${Math.round(tokens / 1000)}k` : String(tokens)

const formatCost = (cost: number): string =>
  cost >= 10 ? `$${cost.toFixed(0)}` : `$${cost.toFixed(2)}`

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
  { name: "model", description: "Cycle the model — the Model menu picks directly", source: "extension" },
  { name: "effort", description: "Cycle the thinking level — Tab does this too", source: "extension" },
  { name: "fork", description: "Branch from a previous message", source: "extension" },
]

export const dispatchLocalCommand = (
  message: string,
  handlers: {
    readonly model: () => void
    readonly effort: () => void
    readonly compact: () => void
    readonly fork: () => void
    readonly reload: () => void
  },
): boolean => {
  if (message === "/model") handlers.model()
  else if (message === "/effort") handlers.effort()
  else if (message === "/compact") handlers.compact()
  else if (message === "/fork") handlers.fork()
  else if (message === "/reload") handlers.reload()
  else return false
  return true
}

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

export type ChatComposerHandle = {
  attachFiles(files: Iterable<File>): void
}

export const ChatComposer = forwardRef(function ChatComposer({
  model,
  sessionId,
  commands,
  resting,
  waking,
  alive,
  models,
  levels,
  onPrompt,
  onUploadFile,
  onDiscardFile,
  onFollowUp,
  onCompact,
  onReload,
  onFork,
  onAbort,
  onCycleModel,
  onCycleThinking,
  onChooseModel,
  onChooseThinking,
  defaultModel = null,
  onSetDefaultModel,
  onNotice,
  restoreDraft,
}: {
  model: ChatModel
  sessionId: string
  commands: PiCommandInfo[] | null
  /** True for a resting session: the send becomes Wake & send, and the
   *  caller's onPrompt carries the revive. */
  resting: boolean
  /** True while a wake-on-send revive is in flight. */
  waking: boolean
  /** The session's own liveness — the controls are choices only while the
   *  child is there to take them. */
  alive: boolean
  /** The child's palette, once it has answered; empty until then. */
  models: ModelChoice[]
  levels: string[]
  onPrompt: (
    message: string,
    attachments?: TendUploadedFile[],
  ) => Promise<void>
  onUploadFile: (input: TendMachineFileUpload) => Promise<TendUploadedFile>
  onDiscardFile: (file: TendUploadedFile) => Promise<void>
  onFollowUp: (message: string) => Promise<void>
  onCompact: () => Promise<void>
  onReload: () => Promise<void>
  onFork: (entryId: string) => Promise<string | null>
  onAbort: () => void
  onCycleModel: () => void
  onCycleThinking: () => void
  onChooseModel: (choice: ModelChoice) => void
  onChooseThinking: (level: string) => void
  /** The context's default model, the snapshot's fact; null when none. */
  defaultModel?: { provider: string; modelId: string } | null
  /** Present when the stage knows the context: names its default, or
   *  clears it with null. */
  onSetDefaultModel?: (choice: ModelChoice | null) => void
  onNotice: (message: string) => void
  /** A transcript edit forks first, then hands its original words here. */
  restoreDraft?: { text: string }
}, forwardedRef: ForwardedRef<ChatComposerHandle>) {
  const [draft, setDraft] = useState("")
  const [attachments, setAttachments] = useState<TendUploadedFile[]>([])
  const [encoding, setEncoding] = useState(0)
  const [stash, setStash] = useState<string[]>(() => loadStash(sessionId))
  const [paletteIndex, setPaletteIndex] = useState(0)
  const [paletteDismissed, setPaletteDismissed] = useState<string | null>(null)
  const [forkOpen, setForkOpen] = useState(false)
  const [forkIndex, setForkIndex] = useState(0)
  const textarea = useRef<HTMLTextAreaElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const pendingAttachmentCount = useRef(0)
  const pendingImageCount = useRef(0)

  useEffect(() => {
    if (restoreDraft === undefined) return
    setDraft(restoreDraft.text)
    setForkOpen(false)
    textarea.current?.focus()
  }, [restoreDraft])

  const running = model.status === "running" && !resting
  const compacting = model.status === "compacting" && !resting

  const statusWord = resting
    ? "resting"
    : waking
      ? "waking…"
      : compacting
        ? "compacting…"
        : model.status === "running"
          ? "thinking…"
          : model.status === "exited"
            ? "gone"
            : model.status === "starting"
              ? "waking…"
              : "settled"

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
  const forkChoices = useMemo(
    () =>
      [...model.forkMessages].reverse().map((choice) => ({
        ...choice,
        label: splitPromptBlocks(choice.text).words || choice.text,
      })),
    [model.forkMessages],
  )
  const selectedFork = Math.min(forkIndex, Math.max(0, forkChoices.length - 1))

  const complete = (command: PiCommandInfo): void => {
    setDraft(`/${command.name} `)
    setPaletteIndex(0)
  }

  const attach = useCallback((files: Iterable<File>): void => {
    /* Cap BEFORE encoding: a hundred-file drop must not base64 a hundred
       files to keep the admitted set. */
    const room = Math.max(
      0,
      MAX_ATTACHED_FILES - attachments.length - pendingAttachmentCount.current,
    )
    let imageRoom = Math.max(
      0,
      MAX_ATTACHED_IMAGES -
        attachments.filter((file) => file.mimeType.startsWith("image/")).length -
        pendingImageCount.current,
    )
    const chosen: File[] = []
    let chosenImageCount = 0
    for (const file of files) {
      if (chosen.length >= room) break
      if (file.type.startsWith("image/")) {
        if (imageRoom === 0) {
          onNotice("A prompt can carry at most four images.")
          continue
        }
        imageRoom -= 1
        chosenImageCount += 1
      }
      chosen.push(file)
    }
    if (chosen.length === 0) return
    pendingAttachmentCount.current += chosen.length
    pendingImageCount.current += chosenImageCount
    setEncoding((count) => count + 1)
    void Promise.all(
      chosen.map(async (file) => {
        const upload = await uploadFromFile(file)
        if (upload === null) {
          onNotice(
            file.type.startsWith("image/")
              ? `“${file.name}” must be a readable image under 8 MiB.`
              : `“${file.name}” must be a readable file between 1 byte and 10 MiB.`,
          )
          return null
        }
        return onUploadFile(upload).catch((error: unknown) => {
          onNotice(
            error instanceof Error
              ? error.message
              : `Tend could not attach “${file.name}”.`,
          )
          return null
        })
      }),
    )
      .then((loaded) => {
        const acceptedAttachments = loaded.filter(
          (attachment): attachment is TendUploadedFile => attachment !== null,
        )
        if (acceptedAttachments.length > 0) {
          setAttachments((current) => [
            ...current,
            ...acceptedAttachments,
          ])
        }
      })
      .finally(() => {
        pendingAttachmentCount.current -= chosen.length
        pendingImageCount.current -= chosenImageCount
        setEncoding((count) => count - 1)
      })
  }, [attachments, onNotice, onUploadFile])

  useImperativeHandle(forwardedRef, () => ({ attachFiles: attach }), [attach])

  const chooseFork = (entryId: string): void => {
    setForkOpen(false)
    void onFork(entryId)
      .then((text) => {
        if (text === null) return
        setDraft(text)
        textarea.current?.focus()
      })
      .catch(() => {})
  }

  const send = (mode: "auto" | "followUp"): void => {
    const written = draft.trim()
    const message = written
    if (message === "" && attachments.length === 0) return
    setDraft("")
    setPaletteIndex(0)
    /* Panel-local commands act on the session's controls, not the agent. */
    if (
      dispatchLocalCommand(message, {
        model: onCycleModel,
        effort: onCycleThinking,
        compact: () => {
          if (running) {
            onNotice("Compact after the current run settles.")
            return
          }
          void onCompact()
        },
        fork: () => {
          if (running) {
            onNotice("Fork after the current run settles.")
            return
          }
          if (forkChoices.length === 0) {
            onNotice("There is no previous message to fork from yet.")
            return
          }
          setForkIndex(0)
          setForkOpen(true)
        },
        reload: () => {
          if (running) {
            setDraft(message)
            onNotice("Reload after the current run settles.")
            return
          }
          void onReload().catch(() => {
            setDraft((current) => (current === "" ? message : current))
          })
        },
      })
    )
      return
    if (encoding > 0) {
      /* An attachment is still encoding: sending now would silently hand
         it to a LATER prompt. Keep the words; say why. */
      setDraft(written)
      onNotice("A file is still attaching — one moment.")
      return
    }
    if (mode === "followUp" && attachments.length > 0) {
      /* pi's follow_up carries text only (S4's law): refuse the whole
         submission rather than quietly leaving the files behind. */
      setDraft(message)
      onNotice(
        "Attachments ride only an ordinary prompt — send them after the run settles.",
      )
      return
    }
    const attachedFiles = attachments
    if (mode !== "followUp") {
      setAttachments([])
    }
    const spoken =
      mode === "followUp"
        ? onFollowUp(message)
        : onPrompt(
            message,
            attachedFiles.length > 0 ? attachedFiles : undefined,
          )
    void spoken.catch(() => {
      /* A refusal hands the words back — into an empty composer only, so a
         newer draft is never clobbered. */
      setDraft((current) => (current === "" ? written : current))
      if (mode !== "followUp" && attachedFiles.length > 0) {
        setAttachments((current) =>
          current.length === 0 ? attachedFiles : current,
        )
      }
    })
  }

  const hasAttachedFiles = attachments.length > 0
  const stopControl = running && draft.trim() === "" && !hasAttachedFiles

  return (
    <footer className="chat-composer">
      {model.notices.map((notice) => (
        <p key={notice.key} className={`chat-notice chat-notice--${notice.tone}`}>
          {notice.message}
        </p>
      ))}
      {attachments.length > 0 ? (
        <div className="chat-queue">
          {attachments.map((attachment) => (
            <span key={attachment.id} className="chat-stash__chip">
              <span className="chat-stash__restore">
                {attachment.name} ·{" "}
                {Math.max(1, Math.round(attachment.sizeBytes / 1024))}kb
              </span>
              <button
                type="button"
                className="chat-stash__drop"
                aria-label={`Remove ${attachment.name}`}
                onClick={() => {
                  setAttachments((current) =>
                    current.filter((item) => item.id !== attachment.id),
                  )
                  void onDiscardFile(attachment).catch((error: unknown) =>
                    onNotice(
                      error instanceof Error
                        ? error.message
                        : `Tend could not discard “${attachment.name}”.`,
                    ),
                  )
                }}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      ) : null}
      {encoding > 0 ? (
        <div className="chat-queue" role="status">
          <span className="chat-stash__chip">
            <span className="chat-stash__restore">attaching…</span>
          </span>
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
      <div className="chat-composer__field">
        {forkOpen ? (
          <div
            className="chat-palette chat-fork-picker"
            role="listbox"
            aria-label="Fork from a message"
          >
            {forkChoices.map((choice, index) => (
              <button
                key={choice.entryId}
                type="button"
                role="option"
                aria-selected={index === selectedFork}
                className={`chat-palette__row chat-fork-picker__row${
                  index === selectedFork ? " chat-palette__row--selected" : ""
                }`}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => chooseFork(choice.entryId)}
              >
                {choice.label}
              </button>
            ))}
          </div>
        ) : null}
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
          ref={textarea}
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
          placeholder={
            compacting
              ? "Queue after compaction…"
              : resting
              ? "Wake this conversation…"
              : running
                ? "Steer the run…"
                : "Message the agent — / for commands"
          }
          onInput={(e) => {
            setDraft(e.currentTarget.value)
            setPaletteIndex(0)
          }}
          onKeyDown={(e) => {
            if (forkOpen) {
              if (e.key === "ArrowDown") {
                e.preventDefault()
                setForkIndex((selectedFork + 1) % forkChoices.length)
                return
              }
              if (e.key === "ArrowUp") {
                e.preventDefault()
                setForkIndex(
                  (selectedFork - 1 + forkChoices.length) % forkChoices.length,
                )
                return
              }
              if (e.key === "Enter") {
                e.preventDefault()
                const chosen = forkChoices[selectedFork]
                if (chosen !== undefined) chooseFork(chosen.entryId)
                return
              }
              if (e.key === "Escape") {
                e.preventDefault()
                setForkOpen(false)
                return
              }
            }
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
        <div className="chat-composer__foot">
          <input
            ref={fileInput}
            type="file"
            multiple
            className="chat-composer__file-input"
            onChange={(event) => {
              attach(event.currentTarget.files ?? [])
              event.currentTarget.value = ""
            }}
          />
          <button
            type="button"
            className="chat-composer__attach"
            aria-label="Attach files"
            title="Attach files"
            disabled={compacting}
            onClick={() => fileInput.current?.click()}
          >
            <Paperclip size={15} strokeWidth={1.9} aria-hidden="true" />
          </button>
          {alive && models.length > 0 ? (
            <ControlMenu
              name="Model"
              value={model.modelName ?? "model"}
              groups={modelGroups(
                models,
                model.modelName,
                defaultModel === null
                  ? null
                  : `${defaultModel.provider}/${defaultModel.modelId}`,
              )}
              onChoose={(key) => {
                const chosen = models.find((m) => modelKey(m) === key)
                if (chosen !== undefined) onChooseModel(chosen)
              }}
              {...(onSetDefaultModel === undefined
                ? {}
                : {
                    onDefault: (key: string, isDefault: boolean) => {
                      const chosen = models.find((m) => modelKey(m) === key)
                      if (chosen === undefined) return
                      onSetDefaultModel(isDefault ? null : chosen)
                    },
                  })}
            />
          ) : (
            <span className="chat-composer__fact">{model.modelName ?? "—"}</span>
          )}
          {model.thinkingLevel === null ? null : alive && levels.length > 0 ? (
            <ThinkingControl
              levels={levels}
              value={model.thinkingLevel}
              onChoose={onChooseThinking}
            />
          ) : (
            <span className="chat-composer__fact">{model.thinkingLevel}</span>
          )}
          <button
            type="button"
            className={`chat-composer__send${stopControl ? " chat-composer__send--stop" : ""}`}
            aria-label={
              stopControl
                ? "Stop the run"
                : compacting
                  ? "Queue after compaction"
                : running
                  ? "Steer"
                  : resting
                    ? "Wake & send"
                    : "Send"
            }
            disabled={
              !running && draft.trim() === "" && !hasAttachedFiles
            }
            onClick={() => {
              if (stopControl) onAbort()
              else send("auto")
            }}
          >
            {stopControl ? (
              <Square size={12} strokeWidth={0} fill="currentColor" aria-hidden="true" />
            ) : (
              <SendGlyph />
            )}
          </button>
        </div>
      </div>
      {/* The print line: pi's own state as a dot and a word, an extension's
          setStatus footer as a fact beside it (Brian's ruling, 2026-08-26 —
          a machine print, never the hand), the context and cost at the
          right. While the stream is down the connection stamp speaks alone —
          pi's own state is unknown to us then, and "waking… LOST" beside it
          reads as one broken phrase. */}
      <div className="chat-composer__line type-mono-fact">
        {model.connection === "live" || model.connection === "over" ? (
          <span
            className="chat-composer__status"
            data-status={resting ? "exited" : model.status}
          >
            {statusWord}
          </span>
        ) : (
          <span className="chat-composer__connection type-stamp">{model.connection}</span>
        )}
        {model.statusLines.map((line) => (
          <span key={line} className="chat-composer__fact chat-composer__fact--extension">
            {line}
          </span>
        ))}
        <span className="chat-composer__facts">
          {model.stats?.contextTokens != null ? (
            <>
              ctx {formatTokens(model.stats.contextTokens)}
              {model.stats.contextPercent !== null ? ` · ${model.stats.contextPercent}%` : ""}
            </>
          ) : null}
          {model.stats?.cost != null ? ` · ${formatCost(model.stats.cost)}` : ""}
          {model.stats?.cacheHitPercent != null ? ` · cache ${model.stats.cacheHitPercent}%` : ""}
        </span>
      </div>
    </footer>
  )
})
