/**
 * The session surface (h3): the transcript over the composer card and its
 * print line, composed from the kit; the rules — keys, placeholder, option
 * cards, subagents, print line, stash, attachments — are the pure files
 * beside it, and the stream is `chat-session.ts`. A resting session shows
 * its transcript read-only under a Revive press where the composer was
 * (h8). Refusals print as a toast (4s). Esc follows focus: a menu closes
 * first, then a live run aborts; it never leaves the pane.
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type Dispatch,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  type SetStateAction,
} from "react"

import { speakWithBoards, type BoardsMemory } from "../boards/board-delta"
import type { PendingRequest } from "../chat/chat-protocol"
import type { ChatController, ChatEntry } from "../chat/chat-session"
import { AnnotationContext, type AnnotationPort } from "../chat/DiffAnnotation"
import { splitPromptBlocks, withPromptBlock } from "../chat/prompt-blocks"
import type { PiCommandInfo } from "../chat/chat-protocol"
import type { TendBoardContext, TendBoardSession, TendClientPort, TendUploadedFile } from "../client"
import {
  Banner,
  Chip,
  Composer,
  Confirm,
  cx,
  FOCUS_RING,
  Icon,
  Menu,
  PaletteRow,
  Press,
  SubagentRow,
  Toast,
  type MenuItem,
} from "../kit"
import { useDismiss } from "../shell/use-dismiss"
import { admit, attachmentLabel, isImage, pastedFiles, uploadFromFile } from "./attachments"
import { composerCommandOf, slashQueryOf } from "./composer-keys"
import { shortModel } from "./names"
import { askOf } from "./option-cards"
import { placeholderOf } from "./placeholder"
import { moreFactsOf, printFactsOf, sessionWordOf } from "./print-line"
import { loadStash, saveStash, stashRestore, stashToggle } from "./stash"
import { childrenOf, placeChildren, type SubagentFacts } from "./subagents"
import { Ask, DividerRow, Entry, LiveTailRows, QueuedRow, SkeletonRows, WorkingRow } from "./Transcript"
import { useAgentPalette, useChatController, useChatModel, type ModelChoice } from "./use-chat"

/** The transcript's page: how many entries 'show earlier' reveals. */
const PAGE = 200
const TOAST_MS = 4_000

/* Panel-local commands: they act on the session's controls, not the agent. */
const LOCAL_COMMANDS: readonly PiCommandInfo[] = [
  { name: "fork", description: "Branch from a previous message", source: "extension" },
  { name: "compact", description: "Compact the context", source: "extension" },
  { name: "reload", description: "Reload extensions and resources", source: "extension" },
]

/* What each conversation's agent last saw of its boards (Q20b): renderer
   state for the renderer's life, keyed by session. */
const boardsSeen: BoardsMemory = new Map()

const modelKey = (choice: { readonly provider: string; readonly id: string }): string => `${choice.provider}/${choice.id}`

/** A refusal's own words, or the surface's when it brought none. */
const reasonOf = (error: unknown, fallback: string): string =>
  error instanceof Error && error.message !== "" ? error.message : fallback

const RECENTS_KEY = "tend.chat.recent-models"
const loadRecents = (): readonly string[] => {
  try {
    const parsed = JSON.parse(globalThis.localStorage?.getItem(RECENTS_KEY) ?? "[]") as unknown
    return Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === "string") : []
  } catch {
    return []
  }
}
const noteRecent = (key: string): void => {
  try {
    globalThis.localStorage?.setItem(RECENTS_KEY, JSON.stringify([key, ...loadRecents().filter((entry) => entry !== key)].slice(0, 5)))
  } catch {
    /* persistence only */
  }
}

type Reveal = { readonly boundary: string | null; readonly count: number }

/** The transcript's window: the last PAGE entries, never cut above the
 *  latest compaction, plus whatever 'show earlier' has revealed. */
const windowOf = (
  entries: readonly ChatEntry[],
  reveal: Reveal,
): { readonly boundary: string | null; readonly start: number; readonly shown: readonly ChatEntry[] } => {
  let compactionAt = -1
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    if (entries[index]?.kind === "compaction") {
      compactionAt = index
      break
    }
  }
  const boundary = entries[compactionAt]?.key ?? null
  const revealed = reveal.boundary === boundary ? reveal.count : 0
  const start = Math.max(0, Math.max(0, entries.length - PAGE, compactionAt) - revealed)
  return { boundary, start, shown: start === 0 ? entries : entries.slice(start) }
}

/* ————— the surface's own state, as hooks ————— */

type ToastFacts = { readonly id: number; readonly text: string }

/** The toasts on the surface (4s each); the stream's own notices — refusals,
 *  extension errors — print among them. */
function useToasts(notices: readonly { readonly key: string; readonly message: string }[]): {
  readonly toasts: readonly ToastFacts[]
  readonly toast: (text: string) => void
} {
  const [toasts, setToasts] = useState<readonly ToastFacts[]>([])
  const toast = useCallback((text: string) => {
    const id = Date.now() + Math.random()
    setToasts((held) => [...held, { id, text }])
    window.setTimeout(() => setToasts((held) => held.filter((entry) => entry.id !== id)), TOAST_MS)
  }, [])
  /* The controller keeps only the last few notices: what is new is what
     follows the last key seen, not what lies past a length. */
  const noticed = useRef<string | null>(null)
  useEffect(() => {
    const at = noticed.current === null ? -1 : notices.findIndex((notice) => notice.key === noticed.current)
    const fresh = notices.slice(at + 1)
    if (fresh.length === 0) return
    noticed.current = fresh[fresh.length - 1]!.key
    for (const notice of fresh) toast(notice.message)
  }, [notices, toast])
  return { toasts, toast }
}

/** The session's parked drafts (⌘S): held in state, written through to
 *  local storage. */
function useStash(sessionId: string): {
  readonly stash: readonly string[]
  readonly setStash: (next: readonly string[]) => void
} {
  const [stash, hold] = useState<readonly string[]>(() => loadStash(sessionId))
  return {
    stash,
    setStash: (next) => {
      hold(next)
      saveStash(sessionId, next)
    },
  }
}

/** What rides the next prompt: the files a pick, a paste or a drop admits,
 *  how many are still encoding, and the discard. */
function useAttachments(
  client: TendClientPort,
  machine: string,
  toast: (text: string) => void,
): {
  readonly attachments: readonly TendUploadedFile[]
  readonly setAttachments: Dispatch<SetStateAction<readonly TendUploadedFile[]>>
  readonly encoding: number
  readonly attachFiles: (files: Iterable<File>) => void
  readonly discard: (file: TendUploadedFile) => void
} {
  const [attachments, setAttachments] = useState<readonly TendUploadedFile[]>([])
  const [encoding, setEncoding] = useState(0)
  /* Counted before the bytes are read, so a drop cannot slip past the caps
     while it encodes. */
  const pending = useRef({ files: 0, images: 0 })
  const attachFiles = useCallback(
    (files: Iterable<File>) => {
      const { chosen, refusedImages, refusedFiles } = admit(files, {
        files: attachments.length + pending.current.files,
        images: attachments.filter(isImage).length + pending.current.images,
      })
      if (refusedImages > 0) toast("A prompt can carry at most four images.")
      if (refusedFiles > 0) toast("A prompt can carry at most eight files.")
      if (chosen.length === 0) return
      const images = chosen.filter(isImage).length
      pending.current = { files: pending.current.files + chosen.length, images: pending.current.images + images }
      setEncoding((count) => count + 1)
      void Promise.all(
        chosen.map(async (file) => {
          const read = await uploadFromFile(file)
          if ("refusal" in read) {
            toast(read.refusal)
            return null
          }
          return client.machineFiles.upload(machine, read.upload).catch((error: unknown) => {
            toast(reasonOf(error, `Tend could not attach “${file.name}”.`))
            return null
          })
        }),
      )
        .then((loaded) => {
          const accepted = loaded.filter((file): file is TendUploadedFile => file !== null)
          if (accepted.length > 0) setAttachments((held) => [...held, ...accepted])
        })
        .finally(() => {
          pending.current = { files: pending.current.files - chosen.length, images: pending.current.images - images }
          setEncoding((count) => count - 1)
        })
    },
    [attachments, client, machine, toast],
  )
  const discard = (file: TendUploadedFile) => {
    setAttachments((held) => held.filter((entry) => entry.id !== file.id))
    void client.machineFiles.discard(file).catch((error: unknown) => toast(reasonOf(error, `Tend could not discard “${file.name}”.`)))
  }
  return { attachments, setAttachments, encoding, attachFiles, discard }
}

/** Which children stand open. A child opens itself while it is live — its
 *  last turns and its asks are what the parent's reader is waiting on (h3);
 *  returned and resting children fold. A toggle by hand wins from then on. */
function useOpenChildren(children: readonly SubagentFacts[]): {
  readonly openChildren: ReadonlySet<string>
  readonly toggleChild: (slot: string) => void
} {
  /* What a hand decided, per child; the rest follow the child's state, so a
     child that returns folds (and drops its stream) on its own. */
  const [manual, setManual] = useState<ReadonlyMap<string, boolean>>(new Map())
  const isLive = (child: SubagentFacts) => child.state === "working" || child.state === "needs"
  const openChildren = new Set(children.filter((child) => manual.get(child.slot) ?? isLive(child)).map((child) => child.slot))
  const toggleChild = (slot: string) => setManual((held) => new Map(held).set(slot, !openChildren.has(slot)))
  return { openChildren, toggleChild }
}

export type SessionSurfaceProps = {
  readonly client: TendClientPort
  readonly session: TendBoardSession
  /** The session's context: its draw is the roster the children ride on,
   *  its defaults the model the ★ sets. */
  readonly context: TendBoardContext
  /** Every session on the snapshot, for the children's own facts. */
  readonly sessions: ReadonlyMap<string, TendBoardSession>
  /** A block to ride the words — a desk's selection. */
  readonly attach?: () => string | null
  /** Open beside: a subagent row's split. */
  readonly onOpenSession?: (id: string) => void
  readonly className?: string
  /** The clock, for the children's ages. */
  readonly now?: () => number
}

export function SessionSurface(props: SessionSurfaceProps) {
  const controller = useChatController(props.client.chat, props.session.id)
  if (controller === null) return <div className={cx("flex min-h-0 flex-1 flex-col", props.className)} />
  return <Connected {...props} controller={controller} />
}

function Connected({
  client,
  session,
  context,
  sessions,
  attach,
  onOpenSession,
  className,
  now = () => Date.now(),
  controller,
}: SessionSurfaceProps & { readonly controller: ChatController }) {
  const sessionId = session.id
  const alive = session.alive
  const model = useChatModel(controller)
  const { palette, refresh } = useAgentPalette(controller, model, alive)
  const running = model.status === "running" && alive
  const busy = (model.status === "running" || model.status === "compacting") && alive
  const { state, word } = sessionWordOf(model, alive)
  const { toasts, toast } = useToasts(model.notices)
  /* Esc / the stop square abort the live turn only: pi keeps its steer and
     follow-up queue and runs it at once (no wire verb drops it — ledger 75),
     so the toast names what still runs. */
  const abortRun = () => {
    const queued = model.queued.length
    void controller
      .abort()
      .then(() => {
        if (queued > 0) toast(`Aborted · ${queued} queued ${queued === 1 ? "message runs" : "messages run"} next`)
      })
      .catch(() => {})
  }
  /* The last facts the print line showed, kept through the wire's zeros. */
  const lastFacts = useRef<readonly string[]>([])

  /* ————— the composer's state ————— */
  const [draft, setDraft] = useState("")
  const { attachments, setAttachments, encoding, attachFiles, discard } = useAttachments(client, session.machine, toast)
  const { stash, setStash } = useStash(sessionId)
  const [slashIndex, setSlashIndex] = useState(0)
  const [slashDismissed, setSlashDismissed] = useState<string | null>(null)
  const [fork, setFork] = useState<{ readonly index: number } | null>(null)
  const [popover, setPopover] = useState<"model" | "level" | "more" | null>(null)
  /* Answered asks keep their cards on the page — the chosen ring, the rest
     faded — after the daemon drops them from the pending list (h3). */
  const [answered, setAnswered] = useState<Readonly<Record<string, { readonly request: PendingRequest; readonly letter: string }>>>({})
  const [confirm, setConfirm] = useState<{ readonly title: string; readonly body: string; readonly verb: string; readonly run: () => void } | null>(null)
  const [childMenu, setChildMenu] = useState<string | null>(null)
  const [reveal, setReveal] = useState<Reveal>({ boundary: null, count: 0 })
  const [waking, setWaking] = useState(false)
  const textarea = useRef<HTMLTextAreaElement | null>(null)
  const fileInput = useRef<HTMLInputElement | null>(null)
  const scroller = useRef<HTMLDivElement | null>(null)
  const pinned = useRef(true)
  const floating = useRef<HTMLDivElement | null>(null)

  /* A resting session's words come off the durable record: one pull. */
  useEffect(() => {
    if (!alive) void controller.seed()
  }, [alive, controller])
  /* A new child forgets the old one's answers. */
  useEffect(() => {
    setAnswered({})
  }, [model.epoch])
  /* A note on a diff line is mail to this session (DiffAnnotation). */
  const annotationPort = useMemo<AnnotationPort>(() => ({ send: (body) => client.sessions.send(sessionId, body) }), [client, sessionId])

  /* Pinned to the tail while the reader has not scrolled up. */
  useEffect(() => {
    const element = scroller.current
    if (element !== null && pinned.current) element.scrollTop = element.scrollHeight
  }, [model])

  /* ————— menus close on a press outside or Esc (Esc closes them first) ————— */
  const insideFloating = useCallback(
    (target: EventTarget | null) => target instanceof Node && (floating.current?.contains(target) ?? false),
    [],
  )
  const closePopover = useCallback(() => {
    setPopover(null)
    setChildMenu(null)
  }, [])
  useDismiss(popover !== null || childMenu !== null, insideFloating, closePopover)

  /* ————— speaking ————— */
  const pendingAsks = model.pendingRequests.filter((request) => answered[request.id] === undefined)
  const ask = pendingAsks.map(askOf).find((candidate) => candidate.composerAnswers)
  /* An input's prefill seeds an empty composer once per ask. */
  useEffect(() => {
    if (ask !== undefined && ask.prefill !== "") setDraft((held) => (held === "" ? ask.prefill : held))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ask?.id])
  /** An answer goes to the daemon first; the card wears its ring only once
   *  the daemon took it (a refusal toasts and leaves the ask open). */
  const answer = async (request: PendingRequest, response: object, letter: string) => {
    await controller.respond(request.id, response)
    setAnswered((held) => ({ ...held, [request.id]: { request, letter } }))
  }
  const speak = async (message: string, files: readonly TendUploadedFile[]) => {
    const { spoken, remember } = speakWithBoards(boardsSeen, sessionId, session.conversation?.boards, withPromptBlock(message, attach?.() ?? null))
    /* Words beside a card ask (select / confirm) steer: the agent is waiting
       on its dialog, not idle (ledger 58). */
    const steer = pendingAsks.length > 0 && ask === undefined
    await controller.prompt(spoken, files.length > 0 ? [...files] : undefined, steer ? { steer } : undefined)
    remember()
  }
  const send = (mode: "send" | "follow-up") => {
    const words = draft.trim()
    if (words === "" && attachments.length === 0) return
    if (runLocalCommand(words)) {
      setDraft("")
      return
    }
    if (encoding > 0) {
      toast("A file is still attaching — one moment.")
      return
    }
    if (ask !== undefined) {
      /* The composer answers the ask (input / editor): free text is the answer. */
      const request = model.pendingRequests.find((candidate) => candidate.id === ask.id)!
      setDraft("")
      void answer(request, { value: words }, "").catch(() => setDraft((held) => (held === "" ? words : held)))
      return
    }
    if (mode === "follow-up" && attachments.length > 0) {
      toast("Attachments ride only an ordinary prompt — send them after the run settles.")
      return
    }
    const files = attachments
    setDraft("")
    setSlashIndex(0)
    if (mode === "send") setAttachments([])
    const spoken = mode === "follow-up" ? controller.followUp(words) : speak(words, files)
    void spoken.catch(() => {
      /* A refusal hands the words back — into an empty composer only. */
      setDraft((held) => (held === "" ? words : held))
      if (mode === "send" && files.length > 0) setAttachments((held) => (held.length === 0 ? files : held))
    })
  }
  const forkChoices = useMemo(
    () => [...model.forkMessages].reverse().map((choice) => ({ ...choice, label: splitPromptBlocks(choice.text).words || choice.text })),
    [model.forkMessages],
  )
  const forkAt = async (entryId: string) => {
    if (busy) {
      toast("Fork after the current run settles.")
      return
    }
    const answer = await controller.fork(entryId).catch(() => null)
    if (answer === null || answer.cancelled) return
    /* The branch has not seen the remembered board state: the next prompt
       carries a fresh full delta; injected blocks stay out of the words. */
    boardsSeen.delete(sessionId)
    setDraft(splitPromptBlocks(answer.text).words)
    setFork(null)
    textarea.current?.focus()
  }
  const runLocalCommand = (words: string): boolean => {
    if (words === "/fork") {
      if (busy) toast("Fork after the current run settles.")
      else if (forkChoices.length === 0) toast("There is no previous message to fork from yet.")
      else setFork({ index: 0 })
      return true
    }
    if (words === "/compact") {
      if (running) toast("Compact after the current run settles.")
      else void controller.configure({ compact: true })
      return true
    }
    if (words === "/reload") {
      void controller.reload().then(refresh, () => {})
      return true
    }
    return false
  }

  /* ————— the controls ————— */
  const levels = palette.levels
  const stepThinking = (delta: 1 | -1) => {
    if (levels.length === 0 || model.thinkingLevel === null) return
    const at = levels.indexOf(model.thinkingLevel)
    const next = levels[(at + delta + levels.length) % levels.length]
    if (next !== undefined) void controller.configure({ thinkingLevel: next })
  }
  const setThinking = (level: string) => void controller.configure({ thinkingLevel: level })
  const chooseModel = (choice: ModelChoice) => {
    noteRecent(modelKey(choice))
    void controller.configure({ model: { provider: choice.provider, modelId: choice.id } })
  }
  const defaultKey = context.defaults?.model === undefined ? null : `${context.defaults.model.provider}/${context.defaults.model.modelId}`
  const setDefault = (choice: ModelChoice | null) =>
    void client
      .configureContext(context.id, { model: choice === null ? null : { provider: choice.provider, modelId: choice.id } })
      .catch((error: unknown) => toast(reasonOf(error, String(error))))

  /* ————— the keys ————— */
  const slashQuery = slashQueryOf(draft)
  const slashRows = useMemo(() => {
    if (slashQuery === null) return []
    const all = [...LOCAL_COMMANDS, ...palette.commands]
    const lower = slashQuery.toLowerCase()
    const starts = all.filter((command) => command.name.toLowerCase().startsWith(lower))
    const contains = all.filter((command) => !command.name.toLowerCase().startsWith(lower) && command.name.toLowerCase().includes(lower))
    return [...starts, ...contains].slice(0, 8)
  }, [slashQuery, palette.commands])
  const slashOpen = slashRows.length > 0 && slashDismissed !== slashQuery
  const selectedSlash = Math.min(slashIndex, Math.max(0, slashRows.length - 1))
  const complete = (command: PiCommandInfo) => {
    setDraft(`/${command.name} `)
    setSlashIndex(0)
  }
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (fork !== null) {
      const count = forkChoices.length
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault()
        setFork({ index: (fork.index + (event.key === "ArrowDown" ? 1 : count - 1)) % count })
        return
      }
      if (event.key === "Enter") {
        event.preventDefault()
        const chosen = forkChoices[fork.index]
        if (chosen !== undefined) void forkAt(chosen.entryId)
        return
      }
      if (event.key === "Escape") {
        event.preventDefault()
        setFork(null)
        return
      }
    }
    if (slashOpen) {
      const count = slashRows.length
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault()
        setSlashIndex((selectedSlash + (event.key === "ArrowDown" ? 1 : count - 1)) % count)
        return
      }
      if (event.key === "Tab" || event.key === "Enter") {
        event.preventDefault()
        const chosen = slashRows[selectedSlash]
        if (chosen !== undefined) complete(chosen)
        return
      }
      if (event.key === "Escape") {
        event.preventDefault()
        setSlashDismissed(slashQuery)
        return
      }
    }
    const command = composerCommandOf(
      { key: event.key, metaKey: event.metaKey, ctrlKey: event.ctrlKey, shiftKey: event.shiftKey, altKey: event.altKey, composing: event.nativeEvent.isComposing },
      { running, draft },
    )
    if (command === null) return
    event.preventDefault()
    switch (command.kind) {
      case "send":
        send("send")
        return
      case "follow-up":
      case "queue":
        send("follow-up")
        return
      case "stash": {
        const next = stashToggle(draft, stash)
        setDraft(next.draft)
        setStash(next.stash)
        return
      }
      case "abort":
        event.stopPropagation()
        abortRun()
        return
      case "thinking":
        stepThinking(command.delta)
        return
    }
  }
  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = pastedFiles(event.clipboardData)
    if (files.length === 0) return
    event.preventDefault()
    attachFiles(files)
  }

  /* ————— the transcript's window ————— */
  const { boundary, start, shown } = windowOf(model.entries, reveal)

  /* ————— the children ————— */
  const children = useMemo(() => childrenOf(context.draw, sessionId, sessions, now()), [context.draw, sessionId, sessions, now])
  const placed = useMemo(() => placeChildren(model.entries, children), [model.entries, children])
  const { openChildren, toggleChild } = useOpenChildren(children)
  /* Every verb behind a child's ⋯ closes the menu first, then speaks. */
  const childMenuItems = (child: SubagentFacts): readonly MenuItem[] => {
    const childId = child.sessionId
    const verb = (run: (id: string) => Promise<unknown>) => () => {
      closePopover()
      if (childId !== null) void run(childId).catch((error: unknown) => toast(reasonOf(error, "Tend refused")))
    }
    return [
      {
        label: "Copy session id",
        disabled: childId === null,
        onSelect: () => {
          closePopover()
          void navigator.clipboard?.writeText(childId ?? "")
        },
      },
      { label: "Archive", disabled: childId === null, onSelect: verb((id) => client.sessions.archive(id)) },
      {
        label: "Kill",
        danger: true,
        disabled: childId === null || child.session?.alive !== true,
        /* h8: Kill confirms, naming the session. */
        onSelect: () => {
          closePopover()
          setConfirm({
            title: `Kill ${child.name}?`,
            body: "The clone is kept.",
            verb: "Kill",
            run: () => {
              if (childId !== null) void client.sessions.kill(childId).catch((error: unknown) => toast(reasonOf(error, "Tend refused")))
            },
          })
        },
      },
    ]
  }
  const childRow = (child: SubagentFacts): ReactNode => {
    const childId = child.sessionId
    const steerable = childId !== null && child.session?.alive === true
    return (
      <SubagentRow
        key={child.slot}
        name={child.name}
        state={child.state}
        word={child.word}
        age={child.age}
        {...(child.hand === undefined ? {} : { hand: child.hand })}
        {...(child.returned === undefined ? {} : { returned: child.returned })}
        open={openChildren.has(child.slot)}
        onToggle={() => toggleChild(child.slot)}
        {...(childId !== null && onOpenSession !== undefined ? { onOpenBeside: () => onOpenSession(childId) } : {})}
        onMore={() => setChildMenu((held) => (held === child.slot ? null : child.slot))}
        {...(childMenu === child.slot
          ? {
              menu: (
                <div ref={floating}>
                  <Menu items={childMenuItems(child)} />
                </div>
              ),
            }
          : {})}
        {...(steerable
          ? {
              onSteer: (text: string) =>
                client.chat.prompt(childId, { message: text }).catch((error: unknown) => {
                  toast(reasonOf(error, "The steer was refused"))
                  throw error
                }),
            }
          : {})}
      >
        {childId === null ? (
          <p className="my-1 font-mono text-fact text-faint">{child.word}</p>
        ) : (
          <ChildTurns
            client={client}
            sessionId={childId}
            onAnswer={(requestId, response) =>
              client.chat.respond(childId, requestId, response).catch((error: unknown) => {
                toast(reasonOf(error, "The answer was refused"))
                throw error
              })
            }
          />
        )}
      </SubagentRow>
    )
  }

  /* ————— the sheet's selection, as a chip ————— */
  const selection = Object.entries(session.conversation?.boards ?? {}).find(([, board]) => (board.selection?.length ?? 0) > 0)
  const selectionChip =
    selection === undefined ? null : (
      <div className="mb-[6px] flex">
        <Chip mono={false} className="gap-[6px]">
          <Icon name="shapes" size={11} />
          {selection[1].name ?? selection[0]} · {selection[1].selection!.length} selected
        </Chip>
      </div>
    )

  /* ————— the floats ————— */
  const models = palette.models
  const recents = loadRecents()
  const modelRows = useMemo(() => {
    const byKey = new Map(models.map((choice) => [modelKey(choice), choice]))
    const recent = recents.map((key) => byKey.get(key)).filter((choice): choice is ModelChoice => choice !== undefined)
    const rest = models.filter((choice) => !recents.includes(modelKey(choice)))
    return [...recent, ...rest]
  }, [models, recents])
  let float: ReactNode = null
  if (popover === "model") {
    float = (
      <ModelMenu
        ref={floating}
        rows={modelRows}
        current={model.modelName}
        defaultKey={defaultKey}
        onChoose={(choice) => {
          closePopover()
          chooseModel(choice)
        }}
        onDefault={setDefault}
      />
    )
  } else if (popover === "level") {
    float = <LevelSlider ref={floating} levels={levels} level={model.thinkingLevel} onLevel={setThinking} />
  } else if (fork !== null) {
    float = (
      <div role="listbox" aria-label="Fork from a message" className="rounded-menu bg-surface p-1 shadow-pop">
        {forkChoices.map((choice, index) => (
          <PaletteRow key={choice.entryId} icon="pencil" label={choice.label} selected={index === fork.index} onSelect={() => void forkAt(choice.entryId)} onHover={() => setFork({ index })} />
        ))}
      </div>
    )
  } else if (slashOpen) {
    float = (
      <div role="listbox" aria-label="Commands" className="rounded-menu bg-surface p-1 shadow-pop">
        {slashRows.map((command, index) => (
          <PaletteRow
            key={command.name}
            icon="command"
            label={`/${command.name}`}
            {...(command.description === undefined ? {} : { sub: command.description })}
            kbd={command.source === "extension" ? undefined : command.source}
            selected={index === selectedSlash}
            onSelect={() => complete(command)}
            onHover={() => setSlashIndex(index)}
          />
        ))}
      </div>
    )
  }
  const moreFacts = moreFactsOf(model)
  const facts = printFactsOf(model, lastFacts.current)
  lastFacts.current = facts
  const moreItems: readonly MenuItem[] = moreFacts.length === 0 ? [{ label: "Nothing more", disabled: true }] : moreFacts.map((line) => ({ label: line, disabled: true }))

  const revive = () => {
    setWaking(true)
    void client.sessions.revive(sessionId).catch((error: unknown) => {
      setWaking(false)
      toast(reasonOf(error, "Tend could not revive this session."))
    })
  }
  useEffect(() => {
    if (alive) setWaking(false)
  }, [alive])

  const lost = model.exit !== null || model.connection === "lost" || model.connection === "over"
  const loading = model.connection === "connecting" && model.entries.length === 0 && model.live === null
  const needsYou = pendingAsks.length > 0
  /* The asks on the page: the pending ones, then the answered ones the
     daemon already dropped, still wearing their answer. */
  const asks: readonly PendingRequest[] = [
    ...model.pendingRequests,
    ...Object.values(answered)
      .map((receipt) => receipt.request)
      .filter((request) => !model.pendingRequests.some((pending) => pending.id === request.id)),
  ]

  return (
    <div
      className={cx("flex min-h-0 min-w-0 flex-1 flex-col", className)}
      data-session-surface={sessionId}
      data-running={running ? "" : undefined}
      onDragEnter={(event) => {
        if (event.dataTransfer.types.includes("Files")) event.preventDefault()
      }}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return
        event.preventDefault()
        event.dataTransfer.dropEffect = "copy"
      }}
      onDrop={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return
        event.preventDefault()
        attachFiles(event.dataTransfer.files)
      }}
      onKeyDown={(event) => {
        /* Esc follows focus: with nothing closer claiming it, a live run aborts. */
        if (event.key === "Escape" && running && !event.defaultPrevented) {
          event.preventDefault()
          abortRun()
        }
      }}
    >
      {lost ? (
        <Banner tone="lost" {...(model.connection === "lost" ? { onRetry: () => void client.retry().catch((error: unknown) => toast(reasonOf(error, "Tend could not reconnect"))) } : {})}>
          {model.exit !== null
            ? `The agent exited (${model.exit.code ?? "?"}) ${model.exit.stderrTail.slice(-200)}`
            : model.connection === "over"
              ? "This conversation left the board"
              : "The connection dropped — reconnecting"}
        </Banner>
      ) : null}
      <AnnotationContext.Provider value={annotationPort}>
      <div
        ref={scroller}
        className="min-h-0 flex-1 overflow-y-auto px-5 pt-[14px]"
        data-transcript=""
        tabIndex={-1}
        onScroll={(event) => {
          const element = event.currentTarget
          pinned.current = element.scrollTop + element.clientHeight >= element.scrollHeight - 48
        }}
      >
        {/* h3: an 800px max column; the drawing's left edge (padding 20). */}
        <div className="max-w-[800px]">
          {loading ? <SkeletonRows /> : null}
          {start > 0 ? (
            <DividerRow onToggle={() => setReveal((held) => ({ boundary, count: (held.boundary === boundary ? held.count : 0) + PAGE }))}>
              show {Math.min(PAGE, start)} earlier · {start} above
            </DividerRow>
          ) : null}
          {/* One flat, keyed list: a child row keeps its instance (and its
              stream) when a snapshot moves it under another turn. */}
          {[
            ...shown.flatMap((entry) => [
              <Entry key={entry.key} entry={entry} {...(busy || !alive ? {} : { onFork: (entryId: string) => void forkAt(entryId) })} />,
              ...(placed.under.get(entry.key) ?? []).map(childRow),
            ]),
            ...placed.rest.map(childRow),
          ]}
          {model.live !== null ? <LiveTailRows live={model.live} /> : null}
          {model.status === "compacting" || (running && model.live === null) ? <WorkingRow word={model.status === "compacting" ? "compacting" : "working"} /> : null}
          {asks.map((request) => (
            <Ask
              key={request.id}
              request={request}
              {...(answered[request.id] === undefined ? {} : { answered: answered[request.id]!.letter })}
              onAnswer={(_requestId, response, letter) => void answer(request, response, letter).catch(() => {})}
            />
          ))}
          {/* Unread: after the live work and any ask that blocks it. */}
          {model.queued.map((queued) => (
            <QueuedRow key={queued.key} queued={queued} />
          ))}
        </div>
      </div>
      </AnnotationContext.Provider>
      {!alive ? (
        <div className="mt-auto flex justify-center px-4 pb-4 pt-2">
          <Press kind="primary" size="md" icon="play" disabled={waking} onClick={revive}>
            {waking ? "Reviving…" : "Revive"}
          </Press>
        </div>
      ) : (
        <>
          <input
            ref={fileInput}
            type="file"
            multiple
            className="hidden"
            onChange={(event) => {
              attachFiles(event.currentTarget.files ?? [])
              event.currentTarget.value = ""
            }}
          />
          <Composer
            textareaRef={textarea}
            placeholder={placeholderOf({ needsYou })}
            value={draft}
            onChange={(next) => {
              setDraft(next)
              setSlashIndex(0)
            }}
            model={model.modelName === null ? "model" : shortModel(model.modelName)}
            level={model.thinkingLevel ?? "—"}
            running={running}
            state={state}
            word={word}
            facts={facts}
            above={selectionChip}
            chips={
              <ComposerChips
                attachments={attachments}
                encoding={encoding}
                stash={stash}
                onDiscard={discard}
                onRestore={(index) => {
                  const next = stashRestore(draft, stash, index)
                  setDraft(next.draft)
                  setStash(next.stash)
                }}
                onForget={(index) => setStash(stash.filter((_, at) => at !== index))}
              />
            }
            float={float}
            more={popover === "more" ? <div ref={floating}><Menu items={moreItems} width={260} /></div> : undefined}
            modelOpen={popover === "model"}
            levelOpen={popover === "level"}
            onSend={() => send("send")}
            onFollowUp={() => send("follow-up")}
            onStop={abortRun}
            onAttach={() => fileInput.current?.click()}
            onModel={() => setPopover((held) => (held === "model" ? null : "model"))}
            onLevel={() => setPopover((held) => (held === "level" ? null : "level"))}
            onMore={() => setPopover((held) => (held === "more" ? null : "more"))}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
          />
        </>
      )}
      {confirm === null ? null : (
        <Confirm
          title={confirm.title}
          verb={confirm.verb}
          onConfirm={() => {
            const { run } = confirm
            setConfirm(null)
            run()
          }}
          onCancel={() => setConfirm(null)}
        >
          {confirm.body}
        </Confirm>
      )}
      {toasts.map((entry) => (
        <Toast key={entry.id}>{entry.text}</Toast>
      ))}
    </div>
  )
}

/* ————— what floats over the composer's top edge ————— */

/** The model rows: recents first, the ★ setting the context's default. */
function ModelMenu({
  ref,
  rows,
  current,
  defaultKey,
  onChoose,
  onDefault,
}: {
  readonly ref: Ref<HTMLDivElement>
  readonly rows: readonly ModelChoice[]
  /** The model the conversation is on. */
  readonly current: string | null
  /** The context's default, as `provider/id`. */
  readonly defaultKey: string | null
  readonly onChoose: (choice: ModelChoice) => void
  /** null clears the context's default. */
  readonly onDefault: (choice: ModelChoice | null) => void
}) {
  return (
    <div ref={ref} role="menu" aria-label="Model" className="max-h-[50vh] w-[320px] overflow-y-auto rounded-menu bg-surface p-1 shadow-pop">
      {rows.length === 0 ? <div className="px-[10px] py-2 text-ui text-muted">No models yet</div> : null}
      {rows.map((choice) => {
        const key = modelKey(choice)
        const chosen = choice.name === current || choice.id === current
        const isDefault = key === defaultKey
        return (
          <div key={key} className="group flex items-center gap-1">
            <button
              type="button"
              role="menuitemradio"
              aria-checked={chosen}
              className={cx("flex h-7 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-row border-0 bg-transparent px-[10px] text-left text-ui text-ink hover:bg-hover", FOCUS_RING)}
              onClick={() => onChoose(choice)}
            >
              <span className="w-3 text-accent">{chosen ? <Icon name="check" size={12} /> : null}</span>
              <span className="truncate">{shortModel(choice.name)}</span>
              <span className="ml-auto font-mono text-fact text-faint">{choice.provider}</span>
            </button>
            <button
              type="button"
              aria-pressed={isDefault}
              aria-label={isDefault ? `${choice.name} is the context's default` : `Make ${choice.name} the context's default`}
              className={cx(
                "size-6 flex-none cursor-pointer rounded-chip border-0 bg-transparent text-[13px] hover:bg-hover",
                isDefault ? "text-accent" : "text-faint opacity-0 group-hover:opacity-100 focus-visible:opacity-100",
                FOCUS_RING,
              )}
              onClick={() => onDefault(isDefault ? null : choice)}
            >
              {isDefault ? "★" : "☆"}
            </button>
          </div>
        )
      })}
    </div>
  )
}

/** The thinking level, as the drawing's slider over its words. */
function LevelSlider({
  ref,
  levels,
  level,
  onLevel,
}: {
  readonly ref: Ref<HTMLDivElement>
  readonly levels: readonly string[]
  readonly level: string | null
  readonly onLevel: (level: string) => void
}) {
  return (
    <div ref={ref} role="dialog" aria-label="Thinking level" className="w-[300px] rounded-menu bg-surface p-3 shadow-pop">
      <input
        key={level}
        type="range"
        min={0}
        max={Math.max(0, levels.length - 1)}
        step={1}
        defaultValue={Math.max(0, levels.indexOf(level ?? ""))}
        autoFocus
        aria-label="Thinking level"
        aria-valuetext={level ?? ""}
        className="block w-full accent-accent"
        onInput={(event) => {
          const next = levels[Number((event.target as HTMLInputElement).value)]
          if (next !== undefined && next !== level) onLevel(next)
        }}
      />
      <div className="mt-1 flex justify-between font-mono text-fact text-faint" aria-hidden="true">
        {levels.map((each) => (
          <span key={each} className={cx(each === level && "text-ink")}>
            {each}
          </span>
        ))}
      </div>
    </div>
  )
}

/** Inside the composer card, above the words: what rides the next prompt
 *  and what is parked. */
function ComposerChips({
  attachments,
  encoding,
  stash,
  onDiscard,
  onRestore,
  onForget,
}: {
  readonly attachments: readonly TendUploadedFile[]
  /** How many files are still encoding. */
  readonly encoding: number
  readonly stash: readonly string[]
  readonly onDiscard: (file: TendUploadedFile) => void
  readonly onRestore: (index: number) => void
  readonly onForget: (index: number) => void
}) {
  if (attachments.length === 0 && stash.length === 0 && encoding === 0) return null
  return (
    <div className="flex flex-wrap gap-1 px-3 pt-2">
      {attachments.map((file) => (
        <Chip key={file.id} className="gap-1 pr-0">
          {attachmentLabel(file)}
          <button type="button" aria-label={`Remove ${file.name}`} className={cx("flex size-[18px] cursor-pointer items-center justify-center rounded-chip border-0 bg-transparent text-faint hover:text-ink", FOCUS_RING)} onClick={() => onDiscard(file)}>
            <Icon name="x" size={10} />
          </button>
        </Chip>
      ))}
      {encoding > 0 ? <Chip>attaching…</Chip> : null}
      {stash.map((text, index) => (
        <Chip key={`stash-${index}`} tone="accent" className="gap-1 pr-0">
          <button type="button" className={cx("cursor-pointer truncate border-0 bg-transparent p-0 text-accent-text", FOCUS_RING)} title="Restore" onClick={() => onRestore(index)}>
            stashed · {text.slice(0, 60)}
          </button>
          <button type="button" aria-label="Discard stashed message" className={cx("flex size-[18px] cursor-pointer items-center justify-center rounded-chip border-0 bg-transparent text-faint hover:text-ink", FOCUS_RING)} onClick={() => onForget(index)}>
            <Icon name="x" size={10} />
          </button>
        </Chip>
      ))}
    </div>
  )
}

/* ————— a subagent's open body: its last turns, its asks ————— */

function ChildTurns({
  client,
  sessionId,
  onAnswer,
}: {
  readonly client: TendClientPort
  readonly sessionId: string
  readonly onAnswer: (requestId: string, answer: object) => Promise<void>
}) {
  const controller = useChatController(client.chat, sessionId)
  if (controller === null) return <SkeletonRows />
  return <ChildTurnsOf controller={controller} onAnswer={onAnswer} />
}

function ChildTurnsOf({ controller, onAnswer }: { readonly controller: ChatController; readonly onAnswer: (requestId: string, answer: object) => Promise<void> }) {
  const model = useChatModel(controller)
  const [answered, setAnswered] = useState<Readonly<Record<string, { readonly request: PendingRequest; readonly letter: string }>>>({})
  const asks = [...model.pendingRequests, ...Object.values(answered).map((receipt) => receipt.request).filter((request) => !model.pendingRequests.some((pending) => pending.id === request.id))]
  /* The child's last turns are the agent's: the goal it was handed is the
     parent's own words, already on the page. */
  const last = model.entries.filter((entry) => entry.kind !== "user").slice(-2)
  if (model.connection === "connecting" && last.length === 0) return <SkeletonRows />
  return (
    <div>
      {last.map((entry) => (
        <Entry key={entry.key} entry={entry} />
      ))}
      {model.live !== null ? <LiveTailRows live={model.live} /> : null}
      {asks.map((request) => (
        <Ask
          key={request.id}
          request={request}
          {...(answered[request.id] === undefined ? {} : { answered: answered[request.id]!.letter })}
          onAnswer={(requestId, response, letter) =>
            void onAnswer(requestId, response).then(
              () => setAnswered((held) => ({ ...held, [requestId]: { request, letter } })),
              () => {},
            )
          }
        />
      ))}
    </div>
  )
}
