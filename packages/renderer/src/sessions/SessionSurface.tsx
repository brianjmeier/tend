/**
 * The session surface (h3): the transcript over the composer card and its
 * print line, composed from the kit; the rules — keys, placeholder, option
 * cards, subagents, print line, stash, attachments — are the pure files
 * beside it, and the stream is `chat-session.ts`. A resting session shows
 * its transcript under a Revive press AND the composer (prs audit B4.b):
 * words sent to a resting session wake it and are delivered once it is up —
 * the press is the explicit verb, never the only way to say something.
 * Refusals print as a toast (4s). Esc follows focus: a menu closes first,
 * then a live run aborts; it never leaves the pane.
 */

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ClipboardEvent,
  type Dispatch,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type Ref,
  type SetStateAction,
} from "react"

import { ConversationPart, DefaultConversationFooter, DefaultConversationActivity, DefaultConversationInitialLoading, resolveConversationPresentation, type ConversationPresentation, type ConversationFooterProps } from "../../../kit/src/conversation"
import { useConversationPresentation } from "../stations/RegionView"
import { ConversationWidgets, hasConversationWidgets } from "./ConversationWidgets"
import { ConversationDetail } from "./ConversationDetail"
import { CONVERSATION_DRAFT_MAX_BYTES } from "../../../protocol/src/wire-vocabulary"
import type { ConversationContentRef } from "../../../protocol/src/conversation-pages"
import { boardDeltaDelivery, speakWithBoards, type BoardsMemory } from "../boards/board-delta"
import { readBoardPreferences, setWorkersFolded, subscribeBoardPreferences } from "../boards/board-preferences"
import type { ConversationAnswer, ConversationAskRequest } from "../../../tend/src/index"
import { RELOAD_COMMAND, queuedModeOf, settingOf, steerModeOf, type ChatController, type ChatEntry } from "../chat/chat-session"
import { ChatLinkMachineProvider, ChatLinkNoticeProvider, type ChatLinkMachine } from "../chat/chat-markdown"
import { AnnotationContext, annotationText, type DiffNote, type AnnotationPort } from "../chat/DiffAnnotation"
import { splitPromptBlocks, withPromptBlock } from "../chat/prompt-blocks"
import type { TendBoardConversation, TendBoardStation, TendBoardSession, TendChatPort, TendClientPort, TendModelRef, TendUploadedFile } from "../../../protocol/src/client"
import {
  Banner,
  Chip,
  Composer,
  Confirm,
  cx,
  FOCUS_RING,
  Icon,
  LinkButton,
  Menu,
  PaletteRow,
  Press,
  SubagentCard,
  SubagentDeck,
  Toast,
  type LifeState,
  type MenuItem,
} from "../../../kit/src/index"
import { useScreen } from "../../../kit/src/screen"
import { askFollowThrough } from "../../../kit/src/ask-follow-through"
import { openExternalHref } from "../platform/external-links"
import { useDismiss } from "../shell/use-dismiss"
import { useNow } from "../shell/clock"
import type { ProgramIdentity, SessionOpening } from "../../../kit/src/index"
import { admit, attachmentLabel, isImage, MAX_ATTACHED_FILES, pastedFiles, uploadFromFile } from "./attachments"
import { composerCommandOf, slashQueryOf } from "./composer-keys"
import { useFileDrop } from "./file-drop"
import { shortModel } from "./names"
import { askOf, nextCardOf } from "./option-cards"
import { placeholderOf } from "./placeholder"
import { printFactsOf } from "./print-line"
import { LevelSlider, modelKey } from "./model-menu"
import { CombinedModelPicker } from "./combined-model-picker"
import { loadStash, saveStash, stashRestore, stashToggle } from "./stash"
import { historyRecord, historyStep, loadHistory as loadSentHistory, saveHistory as saveSentHistory, type HistoryBrowse } from "./composer-history"
import { childrenOf, glanceOf, type SubagentFacts } from "./subagents"
import { Ask, ContentContext, ToolPresentationContext, DividerRow, Entry, InlineRemainder, LiveTailRows, QueuedRow, type ContentPort } from "./Transcript"
import { catalogAgeFromInfo, modelsFromInfo, splitModelValue, useAgentPalette, useChatController, useChatModel, type ModelCatalogAge, type ModelChoice, type PaletteCommand } from "./use-chat"

/** The transcript's page: how many entries 'show earlier' reveals. */
const PAGE = 200
const TOAST_MS = 4_000

/* Panel-local commands: they act on the session's controls, not the agent.
   `/reload` is not one: it is the program's own command when the program
   declares it (`RELOAD_COMMAND`), listed from its palette like the rest,
   and routed through `controller.reload()` for the settle-and-busy guard. */
const LOCAL_COMMANDS: readonly PaletteCommand[] = [
  { id: "fork", label: "/fork", description: "Branch from a previous message" },
  { id: "compact", label: "/compact", description: "Compact the context" },
  /* The old rows stay beside the chips and ⌥↑/⌥↓ (ledger 60). */
  { id: "model", label: "/model", description: "Choose the model" },
  { id: "effort", label: "/effort", description: "Set the thinking level" },
]

/* What each conversation's agent last saw of its boards (Q20b): renderer
   state for the renderer's life, keyed by session. */
const boardsSeen: BoardsMemory = new Map()


/** A glance's program as its mark is drawn: id, name, authored mark. */
const identityOf = (glance: TendBoardConversation): ProgramIdentity => ({ program: glance.program, label: glance.programLabel, icon: glance.programIcon })

/** A refusal's own words, or the surface's when it brought none. */
const reasonOf = (error: unknown, fallback: string): string =>
  error instanceof Error && error.message !== "" ? error.message : fallback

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

type ToastFacts = { readonly id: number; readonly text: string; readonly tone: "info" | "warning" | "error" }

/** The toasts on the surface (4s each); the stream's own notices — refusals,
 *  extension errors — print among them. */
function useToasts(notices: readonly { readonly key: string; readonly message: string; readonly tone: string }[]): {
  readonly toasts: readonly ToastFacts[]
  readonly toast: (text: string) => void
} {
  const [toasts, setToasts] = useState<readonly ToastFacts[]>([])
  const toast = useCallback((text: string, tone: ToastFacts["tone"] = "error") => {
    const id = Date.now() + Math.random()
    setToasts((held) => [...held, { id, text, tone }])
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
    for (const notice of fresh) toast(notice.message, notice.tone === "info" || notice.tone === "warning" ? notice.tone : "error")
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

/** The session's sent words (↑ / ↓), written through to local storage,
 *  and where the walk through them stands. */
function useSentHistory(sessionId: string): {
  readonly record: (words: string) => void
  readonly step: (draft: string, delta: 1 | -1) => string | null
} {
  const [history, hold] = useState<readonly string[]>(() => loadSentHistory(sessionId))
  const browse = useRef<HistoryBrowse | null>(null)
  return {
    record: (words) => {
      const next = historyRecord(history, words)
      browse.current = null
      if (next === history) return
      hold(next)
      saveSentHistory(sessionId, next)
    },
    step: (draft, delta) => {
      const next = historyStep(history, browse.current, draft, delta)
      if (next === null) return null
      browse.current = next.browse
      return next.draft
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

export type SessionSurfaceProps = {
  readonly presentation?: ConversationPresentation

  readonly client: TendClientPort
  readonly session: TendBoardSession
  /** Selected in its pane. Recently deselected tabs retain their stream briefly. */
  readonly active?: boolean
  /** The session's station: its draw is the roster the children ride on,
   *  its defaults the model the ★ sets. */
  readonly station: TendBoardStation
  /** Every session on the snapshot, for the children's own facts. */
  readonly sessions: ReadonlyMap<string, TendBoardSession>
  /** A block to ride the words — a desk's selection. */
  readonly attach?: () => string | null
  /** Drawn between the header and the transcript, outside its scroll: what
   *  a station wants read before the words. */
  readonly head?: ReactNode
  /** Drawn directly above the composer, in its column: what rides the next
   *  message, named where the message is written. */
  readonly composerLead?: ReactNode
  /** An authored desk's route for ordinary prose. The chat controller still
   * owns the draft, outgoing row, retry and attachment lifecycle. */
  readonly onPrompt?: (input: Parameters<TendChatPort["prompt"]>[1]) => Promise<void>
  /** The station's authored SSH alias when the session's canonical machine
   *  id is reached through one: a file link in the words opens by that route. */
  readonly sshHost?: string
  /** A subagent card's click (the sidebar row's rule, G22b): here, as a
   *  tab with ⌘, beside from the hover verb. */
  readonly onOpenSession?: (id: string, how: SessionOpening) => void
  /** A subagent card carried to a pane's edge: the shell's own drag. */
  readonly onDragSession?: (id: string, event: PointerEvent<HTMLElement>, facts: { readonly label: string; readonly state: LifeState }) => void
  /** Sessions open in a pane right now: their cards wear the ring. */
  readonly openSessionIds?: ReadonlySet<string>
  /** The phone's sheet (page 3 M5): the chat as a bottom DRAWER — the
   *  handle, 'N new', the selection line and the composer show; pulled up,
   *  the transcript. */
  readonly drawer?: { readonly open: boolean; readonly onToggle: () => void; readonly onHide?: () => void }
  readonly className?: string
  /** The clock, for the children's ages; absent, the shell's ticking one,
   *  so an idle pane's '2m' becomes '3m' (ledger 210 #11). */
  readonly now?: () => number
  /** The composer's model recents off the snapshot (ledger 59): the
   *  daemon's, never local storage. */
  readonly recents?: readonly TendModelRef[]
}

export function SessionSurface(props: SessionSurfaceProps) {
  const promptRoute = useRef(props.onPrompt)
  promptRoute.current = props.onPrompt
  const chat = useMemo<TendChatPort>(() => ({
    ...props.client.chat,
    prompt: (sessionId, input) => promptRoute.current === undefined
      ? props.client.chat.prompt(sessionId, input)
      : promptRoute.current(input),
  }), [props.client.chat])
  const controller = useChatController(
    chat,
    props.session.id,
    props.active !== false,
  )
  const owner = useConversationPresentation(props.station, props.client.fetchViewBundle)
  const parts = resolveConversationPresentation(owner?.presentation, props.presentation)
  if (controller === null) return <div className={cx("flex min-h-0 flex-1 flex-col", props.className)} />
  return <Connected {...props} controller={controller} parts={parts} presentationError={owner?.error} />
}

function Connected({
  client,
  session,
  station,
  sessions,
  attach,
  head,
  composerLead,
  sshHost,
  onOpenSession,
  onDragSession,
  openSessionIds,
  drawer,
  className,
  now,
  recents,
  active,
  controller,
  parts,
  presentationError,
  onPrompt,
}: SessionSurfaceProps & { readonly controller: ChatController; readonly parts: ReturnType<typeof resolveConversationPresentation>; readonly presentationError: string | undefined }) {
  const phone = useScreen().kind === "phone"
  /* The window's one minute clock: the child rows re-read their ages on its
     tick and hold no timer of their own (ledger 210 #11). A caller may still
     pin the stamp. */
  const ticking = useNow()
  const stamp = now === undefined ? ticking : now()
  const sessionId = session.id
  const alive = session.alive
  const surfaceActive = active !== false
  const model = useChatModel(controller)
  const retryDelivery = useCallback((key: string) => {
    const focused = document.activeElement
    // The Retry press leaves with the failed state. Return its focus to
    // the composer only if the user has not already moved somewhere else.
    const refocus = () => {
      if (focused !== null && !focused.isConnected && document.activeElement === document.body) textarea.current?.focus()
    }
    void controller.retryDelivery(key).then(refocus, refocus)
  }, [controller])
  const palette = useAgentPalette(model)
  const running = model.status === "running" && alive
  const busy = (model.status === "running" || model.busy !== null) && alive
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
  /* The last facts the print line showed, kept through the wire's zeros;
     written after commit so an abandoned render never becomes 'previous'. */
  const lastFacts = useRef<readonly string[]>([])
  const facts = printFactsOf(model, lastFacts.current)
  useEffect(() => {
    lastFacts.current = facts
  }, [facts])

  /* ————— the composer's state ————— */
  const draft = model.draft
  const setDraft = useCallback<Dispatch<SetStateAction<string>>>((next) => {
    controller.draft(typeof next === "function" ? next(controller.getModel().draft) : next)
  }, [controller])
  const { attachments, setAttachments, encoding, attachFiles, discard } = useAttachments(client, session.machine, toast)
  const currentAttachments = useRef(attachments)
  currentAttachments.current = attachments
  const sendingBoardFile = useRef(false)
  const { isDraggingFiles, dropHandlers } = useFileDrop(attachFiles)
  const { stash, setStash } = useStash(sessionId)
  const sentHistory = useSentHistory(sessionId)
  const [slashIndex, setSlashIndex] = useState(0)
  const [slashDismissed, setSlashDismissed] = useState<string | null>(null)
  const [fork, setFork] = useState<{ readonly index: number } | null>(null)
  const [popover, setPopover] = useState<"model" | "level" | null>(null)
  const [freshModels, setFreshModels] = useState<{ readonly sessionId: string; readonly epoch: typeof model.epoch; readonly rows: readonly ModelChoice[]; readonly catalog: ModelCatalogAge | null } | null>(null)
  const [failedModelRead, setFailedModelRead] = useState<string | null>(null)
  useEffect(() => {
    if (popover !== "model" || client.chat.agentInfo === undefined) return
    let cancelled = false
    let pending = false
    const refresh = () => {
      if (pending) return
      pending = true
      void client.chat.agentInfo!(sessionId).then(
        answer => {
          if (!cancelled) {
            setFreshModels({ sessionId, epoch: model.epoch, rows: modelsFromInfo(answer), catalog: catalogAgeFromInfo(answer) })
            setFailedModelRead(null)
          }
        },
        () => { if (!cancelled) setFailedModelRead(sessionId) },
      ).finally(() => { pending = false })
    }
    refresh()
    const timer = setInterval(refresh, alive ? 30_000 : 5_000)
    return () => { cancelled = true; clearInterval(timer) }
  }, [popover, alive, client.chat.agentInfo, sessionId, model.epoch])
  /* Answered asks keep their cards on the page — the chosen ring, the rest
     faded — after the daemon drops them from the pending list (h3). A null
     letter is the composer's words answering (an input / editor, or a
     freeform select): no card was chosen, so none rings and none fades, and
     an ask without cards is not kept on the page at all (ledger 285 #21). */
  const [answered, setAnswered] = useState<Readonly<Record<string, { readonly request: ConversationAskRequest; readonly letter: string | null }>>>({})
  /* The requests being answered right now, keyed by request id. Set
     synchronously before `respond` is awaited — the ref is the guard a
     second press reads in the same tick, the state is what the ask wears. */
  const sending = useRef<Readonly<Record<string, true>>>({})
  const [sendingState, setSending] = useState<Readonly<Record<string, true>>>({})
  const [confirm, setConfirm] = useState<{ readonly title: string; readonly body: string; readonly verb: string; readonly run: () => void } | null>(null)
  const [childMenu, setChildMenu] = useState<string | null>(null)
  /* The deck's fold is a standing drawing preference beside the rail's, not
     a fact about this session: it holds across conversations, and every open
     pane hears the press at once rather than at its next mount. */
  const workersFolded = useSyncExternalStore(subscribeBoardPreferences, readBoardPreferences, readBoardPreferences).workersFolded === true
  const [reveal, setReveal] = useState<Reveal>({ boundary: null, count: 0 })
  const [waking, setWaking] = useState(false)
  const [detail, setDetail] = useState<ConversationContentRef | null>(null)
  const detailTimeline = JSON.stringify(model.history?.timeline)
  useEffect(() => { setDetail(null); prependAnchor.current = null }, [detailTimeline])
  const prependAnchor = useRef<{ key: string; offset: number; waiting: boolean } | null>(null)
  const textarea = useRef<HTMLTextAreaElement | null>(null)
  const fileInput = useRef<HTMLInputElement | null>(null)
  const scroller = useRef<HTMLDivElement | null>(null)
  const pinned = useRef(true)
  const floating = useRef<HTMLDivElement | null>(null)
  /* The program's control stands on a line of its own only where the
     composer drew none (see `providerLine`): measured off the composer's
     column after each commit, before the paint. */
  const composerColumn = useRef<HTMLDivElement | null>(null)
  const [providerStandsAlone, setProviderStandsAlone] = useState(false)
  useLayoutEffect(() => {
    const drawn = composerColumn.current?.querySelector("[data-composer] [data-provider-control]") != null
    if (drawn === providerStandsAlone) setProviderStandsAlone(!drawn)
  })

  /* A resting session's words come off the durable record: one pull. */
  useEffect(() => {
    if (!alive) void controller.seed()
  }, [alive, controller])
  /* A new child forgets the old one's answers, and a new session forgets
     the last one's. A completion from before the switch is ignored by the
     epoch check in `answer`. */
  useEffect(() => {
    setAnswered({})
    sending.current = {}
    setSending({})
  }, [model.epoch, sessionId])
  /* Pending review stays with its originating session until explicitly appended
     to the controller's ordinary draft. Refs fence duplicate clicks before paint. */
  const noteQueues = useRef(new Map<string, readonly DiffNote[]>())
  const [, redrawNotes] = useState(0)
  const notes = noteQueues.current.get(sessionId) ?? []
  const updateNotes = (next: readonly DiffNote[]) => {
    noteQueues.current.set(sessionId, next)
    redrawNotes(version => version + 1)
  }
  const annotationPort = useMemo<AnnotationPort>(() => ({ collect: (note) => {
    const held = noteQueues.current.get(sessionId) ?? []
    const key = JSON.stringify(note)
    if (held.some(existing => JSON.stringify(existing) === key)) return
    noteQueues.current.set(sessionId, [...held, note])
    redrawNotes(version => version + 1)
  } }), [sessionId])
  const contentPort = useMemo<ContentPort>(() => ({
    complete: (content) => controller.completeEntry(content),
    open: (content) => setDetail(content),
  }), [controller])
  /* The machine the words' file links belong to: the session's own id, and
     the alias it is reached by (ProxyJump and friends still apply). */
  const linkMachine = useMemo<ChatLinkMachine>(() => ({ id: session.machine, ...(sshHost === undefined ? {} : { sshHost }) }), [session.machine, sshHost])

  const pinVisible = (): void => {
    const element = scroller.current
    if (!element) return
    const viewport = element.getBoundingClientRect()
    const keys = [...element.querySelectorAll<HTMLElement>("[data-entry-key]")].filter(row => {
      const rect = row.getBoundingClientRect()
      return (rect.bottom >= viewport.top && rect.top <= viewport.bottom) || row.contains(document.activeElement)
    }).map(row => row.dataset.entryKey!)
    controller.pinHistory(keys)
  }
  const captureAnchor = (): void => {
    const element = scroller.current
    if (!element) return
    const top = element.getBoundingClientRect().top
    const row = [...element.querySelectorAll<HTMLElement>("[data-entry-key]")].find(candidate => candidate.getBoundingClientRect().bottom > top)
    prependAnchor.current = row ? { key: row.dataset.entryKey!, offset: row.getBoundingClientRect().top - top, waiting: false } : null
    pinned.current = false
  }
  /* Restore the exact visible row after a prepend, before the browser paints. */
  useLayoutEffect(() => {
    const element = scroller.current
    if (!element) return
    const anchor = prependAnchor.current
    if (anchor?.waiting) { pinVisible(); return }
    if (anchor) {
      const row = [...element.querySelectorAll<HTMLElement>("[data-entry-key]")].find(candidate => candidate.dataset.entryKey === anchor.key)
      if (row) { element.scrollTop += row.getBoundingClientRect().top - element.getBoundingClientRect().top - anchor.offset; prependAnchor.current = null }
    } else if (pinned.current) element.scrollTop = element.scrollHeight
    pinVisible()
  }, [model.entries, reveal])

  /* ————— menus close on a press outside or Esc (Esc closes them first) ————— */
  const insideFloating = useCallback(
    (target: EventTarget | null) => target instanceof Node && (floating.current?.contains(target) ?? false),
    [],
  )
  const closePopover = useCallback(() => {
    setPopover(null)
    setChildMenu(null)
  }, [])
  useDismiss((popover !== null && popover !== "model") || childMenu !== null, insideFloating, closePopover)

  /* ————— speaking ————— */
  const pendingAsks = model.pendingRequests.filter((request) => answered[request.requestId] === undefined)
  const ask = pendingAsks.map(askOf).find((candidate) => candidate.composerAnswers)
  const isSending = (requestId: string): boolean => sending.current[requestId] === true
  const markSending = (requestId: string, on: boolean): void => {
    const next = { ...sending.current }
    if (on) next[requestId] = true
    else delete next[requestId]
    sending.current = next
    setSending(next)
  }
  /** An answer goes to the daemon first; the card wears its ring only once
   *  the daemon took it (a refusal toasts and leaves the ask open). The
   *  request is marked sending synchronously, so a repeated card press or
   *  composer submit in the same tick cannot speak to the daemon twice. */
  const answer = async (request: ConversationAskRequest, response: ConversationAnswer, letter: string | null) => {
    if (isSending(request.requestId)) return
    markSending(request.requestId, true)
    const askedEpoch = controller.getModel().epoch
    try {
      await controller.respond(request.requestId, response)
    } catch (error) {
      if (controller.getModel().epoch === askedEpoch) markSending(request.requestId, false)
      throw error
    }
    /* A revive raced the answer: the new child owns a fresh epoch, and this
       completion is stale — the epoch reset already cleared its state. */
    if (controller.getModel().epoch !== askedEpoch) return
    markSending(request.requestId, false)
    askFollowThrough.noteAnswered(sessionId)
    setAnswered((held) => ({ ...held, [request.requestId]: { request, letter } }))
  }
  /* A secret ask's address opens once, on the device that answered the
     ask before it — the Allow was pressed here, so the sign-in page opens
     here (and nowhere else the row is showing). */
  const secretToFollow = pendingAsks.map(askOf).find((candidate) => candidate.secret?.open !== undefined)
  useEffect(() => {
    if (secretToFollow === undefined) return
    const href = askFollowThrough.addressToFollow(sessionId, { requestId: secretToFollow.id, open: secretToFollow.secret?.open })
    if (href !== undefined) openExternalHref(href)
  }, [sessionId, secretToFollow?.id])
  /* Selecting custom text never transfers a draft to a future request. The
     same draft stays visible until the person reviews and submits a target. */
  const freeformAsk = pendingAsks.map(askOf).find((candidate) => candidate.freeform)
  const [awaitingFreeform, setAwaitingFreeform] = useState<string | null>(null)
  const noteTransferReason = ask !== undefined || freeformAsk !== undefined || awaitingFreeform !== null
    ? "Answer the current question before adding notes to the draft."
    : model.controlsDeferred || model.details?.some(item => item.field === "draft")
      ? "The full draft and controls must be available before adding notes."
      : null
  const transferNotes = () => {
    const held = noteQueues.current.get(sessionId) ?? []
    if (held.length === 0) return
    const current = controller.getModel()
    const waiting = current.pendingRequests.filter(request => answered[request.requestId] === undefined)
      .map(askOf).some(candidate => candidate.composerAnswers || candidate.freeform)
    if (waiting || awaitingFreeform !== null || current.controlsDeferred || current.details?.some(item => item.field === "draft")) return
    const next = current.draft + (current.draft === "" ? "" : "\n\n") + held.map(annotationText).join("\n\n")
    if (new TextEncoder().encode(next).byteLength > CONVERSATION_DRAFT_MAX_BYTES) {
      toast("These notes exceed the 16 KiB draft limit. Shorten the draft or remove a note; nothing was added.")
      return
    }
    controller.draft(next)
    if (controller.getModel().draft !== next) return
    updateNotes([])
    textarea.current?.focus()
  }

  const send = (mode: "send" | "follow-up") => {
    if (sendingBoardFile.current) return
    const words = draft.trim()
    if (words === "" && attachments.length === 0) return
    sentHistory.record(words)
    if (runLocalCommand(words)) {
      setDraft("")
      return
    }
    if (encoding > 0) {
      toast("A file is still attaching — one moment.")
      return
    }
    if ((ask !== undefined || freeformAsk !== undefined) && attachments.length > 0) {
      toast("This answer accepts text only. Remove the attachments before answering.")
      return
    }
    if (ask !== undefined) {
      /* The composer answers the ask (input / editor): free text is the answer. */
      const request = model.pendingRequests.find((candidate) => candidate.requestId === ask.id)!
      if (isSending(request.requestId)) return
      setAwaitingFreeform(null)
      setDraft("")
      void answer(request, { kind: "text", text: words }, null).catch(() => setDraft((held) => (held === "" ? words : held)))
      return
    }
    if (awaitingFreeform !== null) {
      toast("Your draft is kept. Review the next input before sending, or choose Use as message.")
      return
    }
    if (freeformAsk !== undefined) {
      /* The desk says "the person typed their own": the program's adapter
         knows how its program spells that — pi asks a follow-up text ask,
         which takes the words kept in the composer (ledger 269). */
      const request = model.pendingRequests.find((candidate) => candidate.requestId === freeformAsk.id)!
      if (isSending(request.requestId)) return
      setAwaitingFreeform(request.requestId)
      void answer(request, { kind: "text", text: words }, null).catch(() => {
        setAwaitingFreeform(held => held === request.requestId ? null : held)
      })
      return
    }
    let prepared: ReturnType<typeof speakWithBoards> | { spoken: string; remember: () => void; delta: null }
    let delivery: ReturnType<typeof boardDeltaDelivery>
    try {
      const wordsWithBlock = mode === "follow-up" ? words : withPromptBlock(words, attach?.() ?? null)
      prepared = mode === "follow-up"
        ? { spoken: words, remember: () => {}, delta: null }
        : speakWithBoards(boardsSeen, sessionId, session.conversation?.boards, wordsWithBlock)
      delivery = prepared.delta === null
        ? { kind: "inline", spoken: prepared.spoken }
        : boardDeltaDelivery(wordsWithBlock, prepared.delta)
    } catch (error) {
      toast(reasonOf(error, "The Board state could not be prepared. Your draft is kept."))
      return
    }
    const submit = (spoken: string, files: readonly TendUploadedFile[]) => {
      if (controller.getModel().draftVersion !== model.draftVersion) return false
      if (!alive) {
        /* Wake-on-send (B4.b): the words wait on the revive, then go as an
           ordinary prompt into the woken conversation; a refused wake hands
           them back to the composer. */
        setWaking(true)
        setDraft("")
        setAttachments([])
        void (onPrompt === undefined
          ? client.sessions.revive(sessionId).then(() => controller.prompt(spoken, files.length > 0 ? [...files] : undefined))
          : controller.prompt(spoken, files.length > 0 ? [...files] : undefined))
          .then(prepared.remember)
          .catch((error: unknown) => {
            setWaking(false)
            setDraft((held) => (held === "" ? words : held))
            setAttachments((held) => [...attachments.filter((file) => !held.some((entry) => entry.id === file.id)), ...held])
            toast(reasonOf(error, "Tend could not wake this session."))
          })
        return
      }
      // One admission consumes this edit and publishes its outgoing message.
      // Dialog steering remains the same ordinary prompt mode.
      const sending = controller.submit({
        draftVersion: model.draftVersion,
        message: spoken,
        attachments: files,
        ...(mode === "follow-up" ? queuedModeOf(model.modes) === undefined ? {} : { mode: queuedModeOf(model.modes) }
          : pendingAsks.length > 0 && ask === undefined && steerModeOf(model.modes) !== undefined ? { mode: steerModeOf(model.modes) } : {}),
      })
      if (sending === null) return false
      setSlashIndex(0)
      setAttachments([])
      textarea.current?.focus()
      void sending.then(prepared.remember, () => {})
      return true
    }
    if (delivery.kind === "file") {
      if (attachments.length >= MAX_ATTACHED_FILES) {
        toast("The Board changes need a file, but this prompt already has eight attachments. Remove one and try again.")
        return
      }
      sendingBoardFile.current = true
      void (async () => {
        let uploaded: TendUploadedFile | undefined
        try {
          const read = await uploadFromFile(delivery.file)
          if ("refusal" in read) throw new Error(read.refusal)
          uploaded = await client.machineFiles.upload(session.machine, read.upload)
          if (currentAttachments.current.length !== attachments.length ||
            currentAttachments.current.some((file, index) => file.id !== attachments[index]?.id || file.machine !== attachments[index]?.machine)) {
            void client.machineFiles.discard(uploaded).catch(() => {})
            toast("Attachments changed while the Board file was uploading. Send again with the current files.")
            return
          }
          if (!submit(delivery.spoken, [...attachments, uploaded])) {
            void client.machineFiles.discard(uploaded).catch(() => {})
            toast("Your draft changed while the Board file was attaching. Send again to include the current draft.")
          }
        } catch (error) {
          if (uploaded !== undefined) void client.machineFiles.discard(uploaded).catch(() => {})
          toast(reasonOf(error, "Tend could not attach the Board changes."))
        } finally {
          sendingBoardFile.current = false
        }
      })()
      return
    }
    try {
      submit(delivery.spoken, attachments)
    } catch (error) {
      // Local validation refused admission: the draft and files are intact.
      toast(reasonOf(error, "The message could not be submitted."))
    }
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
    setFork(null)
    if (answer.id !== undefined && answer.id !== "") {
      onOpenSession?.(answer.id, "replace")
      return
    }
    /* The branch has not seen the remembered board state: the next prompt
       carries a fresh full delta; injected blocks stay out of the words. */
    boardsSeen.delete(sessionId)
    setDraft(splitPromptBlocks(answer.text).words)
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
      else void controller.configure({ setting: "compact", value: null })
      return true
    }
    if (words === `/${RELOAD_COMMAND}`) {
      void controller.reload().catch(() => {})
      return true
    }
    if (words === "/model") {
      setPopover("model")
      return true
    }
    if (words === "/effort") {
      if (effortIsFact) toast(`${effortSetting.label} is not picked here: it is a fact of the launch.`)
      else openLevel()
      return true
    }
    return false
  }

  /* ————— the controls ————— */
  const levels = palette.levels
  /* Whether the effort is a fact or a press is the program's own shape —
     the reserved `effort` setting's kind — never the picker's row count:
     a text effort (Claude Code's launch effort) is read, not pressed. A
     program that has not described itself yet has no rows either, and its
     effort, drawn from the glance, is neither a fact of the launch nor
     pickable yet: the line keeps the press, so a choice effort (pi, Codex)
     is the same element from first paint, and a press before the
     description says so instead of opening an empty picker. */
  const effortSetting = settingOf(model.program, "effort")
  const effortIsFact = effortSetting?.kind === "text"
  const openLevel = () => {
    if (levels.length > 0) setPopover(held => held === "level" ? null : "level")
    else toast("The program has not described its effort yet.")
  }
  const stepThinking = (delta: 1 | -1) => {
    if (levels.length === 0 || model.effort === null) return
    const at = levels.indexOf(model.effort)
    const next = levels[(at + delta + levels.length) % levels.length]
    if (next !== undefined) void controller.configure({ setting: "effort", value: next })
  }
  const setThinking = (level: string) => void controller.configure({ setting: "effort", value: level })
  const chooseModel = (choice: ModelChoice) => {
    void client.composer.recent({ provider: choice.provider, modelId: choice.id }).catch(() => {})
    void controller.configure({ setting: "model", value: choice.value })
  }
  const defaultKey = station.defaults?.model === undefined ? null : `${station.defaults.model.provider}/${station.defaults.model.modelId}`
  const setDefault = (choice: ModelChoice | null) =>
    void client
      .configureStationDefaults(station.id, { model: choice === null ? null : { provider: choice.provider, modelId: choice.id } })
      .catch((error: unknown) => toast(reasonOf(error, String(error))))

  /* ————— the keys ————— */
  const slashQuery = slashQueryOf(draft)
  const slashRows = useMemo(() => {
    if (slashQuery === null) return []
    const all = [...LOCAL_COMMANDS, ...palette.commands]
    const lower = slashQuery.toLowerCase()
    const starts = all.filter((command) => command.id.toLowerCase().startsWith(lower))
    const contains = all.filter((command) => !command.id.toLowerCase().startsWith(lower) && command.id.toLowerCase().includes(lower))
    return [...starts, ...contains].slice(0, 8)
  }, [slashQuery, palette.commands])
  const slashOpen = slashRows.length > 0 && slashDismissed !== slashQuery
  const selectedSlash = Math.min(slashIndex, Math.max(0, slashRows.length - 1))
  const complete = (command: PaletteCommand) => {
    setDraft(`/${command.id} `)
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
    const field = event.currentTarget
    const isCaretCollapsed = field.selectionStart === field.selectionEnd
    const command = composerCommandOf(
      { key: event.key, metaKey: event.metaKey, ctrlKey: event.ctrlKey, shiftKey: event.shiftKey, altKey: event.altKey, composing: event.nativeEvent.isComposing },
      {
        running,
        draft,
        onFirstLine: isCaretCollapsed && !draft.slice(0, field.selectionStart).includes("\n"),
        onLastLine: isCaretCollapsed && !draft.slice(field.selectionEnd).includes("\n"),
      },
    )
    if (command?.kind === "history") {
      const recalled = sentHistory.step(draft, command.delta)
      if (recalled === null) return
      event.preventDefault()
      setDraft(recalled)
      return
    }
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
  const { boundary, start: windowStart, shown: loadedWindow } = windowOf(model.entries, reveal)
  const start = model.history && pinned.current ? Math.max(windowStart, model.entries.length - PAGE * 2) : windowStart
  const shown = model.history ? model.entries.slice(start, start + PAGE * 2) : loadedWindow
  const moreLoadedBelow = start + shown.length < model.entries.length
  const loadHistory = async (direction: "older" | "newer", cursor?: string): Promise<void> => {
    captureAnchor()
    if (prependAnchor.current) prependAnchor.current.waiting = true
    const count = controller.getModel().entries.length
    await controller.loadHistory(direction, cursor)
    if (prependAnchor.current) prependAnchor.current.waiting = false
    setReveal(held => ({ boundary, count: (held.boundary === boundary ? held.count : 0) + (direction === "older" ? Math.max(0, controller.getModel().entries.length - count) : 0) }))
  }
  const controlsDeferred = model.controlsDeferred === true
  /* The sheet's chat drawer, pulled shut (M5): the transcript and the head
     stay MOUNTED but hidden — a scroll position is worth keeping — while
     chrome that would take room over the composer is not drawn at all. */
  const chatHidden = drawer !== undefined && !drawer.open

  /* ————— the children ————— */
  const children = useMemo(() => childrenOf(station.presentation, sessionId, sessions, stamp), [station.presentation, sessionId, sessions, stamp])
  /* Every verb behind a child's ⋯ closes the menu first, then speaks. */
  const childMenuItems = (child: SubagentFacts): readonly MenuItem[] => {
    const childId = child.sessionId
    const verb = (run: (id: string) => Promise<unknown>) => () => {
      closePopover()
      if (childId !== null) void run(childId).catch((error: unknown) => toast(reasonOf(error, "Tend refused")))
    }
    return [
      {
        label: "Open beside",
        disabled: childId === null || onOpenSession === undefined,
        onSelect: () => {
          closePopover()
          if (childId !== null) onOpenSession?.(childId, "beside")
        },
      },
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
  /* The subagent CARD (page 5 G22b + G22c b): everything at rest, the click
     is the sidebar row's click, the drag is a row's drag; no small view, no
     steer line (Brian's ruling 3). The last line is sans: the returned
     summary, else the QUESTION a needs-you child is asking (ledger 127),
     else the child's own words (its hand) — never Caveat, never an
     extension fact (the glance's statusLine is the `hand` key alone). */
  const childCard = (child: SubagentFacts): ReactNode => {
    const childId = child.sessionId
    /* Model then effort, the two facts the glance carries (ledger 223). */
    const chips = [
      ...(child.model === undefined ? [] : [shortModel(child.model)]),
      ...(child.effort === undefined ? [] : [child.effort]),
    ]
    const program = child.session?.conversation
    return (
      <SubagentCard
        key={child.slot}
        name={child.name}
        {...(program === undefined ? {} : { program: identityOf(program) })}
        subtitle={child.subtitle}
        state={child.state}
        word={child.word}
        age={child.age}
        chips={chips}
        last={child.returned ?? child.question ?? child.hand}
        ring={childId !== null && openSessionIds?.has(childId) === true}
        {...(childId !== null && onOpenSession !== undefined
          ? {
              onOpen: (event) => onOpenSession(childId, event.metaKey || event.ctrlKey ? "tab" : "replace"),
              onOpenBeside: () => onOpenSession(childId, "beside"),
            }
          : {})}
        {...(childId !== null && onDragSession !== undefined
          ? { onPointerDown: (event) => onDragSession(childId, event, { label: child.name, state: child.state }) }
          : {})}
        onMore={() => setChildMenu((held) => (held === child.slot ? null : child.slot))}
        {...(childMenu === child.slot
          ? {
              menu: (
                <div ref={floating}>
                  <Menu label={child.name} items={childMenuItems(child)} />
                </div>
              ),
            }
          : {})}
      />
    )
  }

  /* Children stay pinned above the composer. The live status keeps its own
     left-aligned strip directly above the composer, with or without children. */
  const deckStands = children.length > 0 && !chatHidden
  const workersDeck = (): ReactNode => (
    <SubagentDeck
      count={children.length}
      states={glanceOf(children)}
      open={!workersFolded}
      onToggle={() => setWorkersFolded(!workersFolded)}
    >
      {children.map(childCard)}
    </SubagentDeck>
  )

  /* The session's live word has the same position regardless of children. */
  const identity = { sessionId, epoch: model.epoch }
  const activityFacts = { ...identity, ...(model.busy === null ? { status: "running" as const } : { status: "busy" as const, word: model.busy }) }
  const leaf = busy ? <ConversationPart component={parts.Activity} facts={activityFacts} fallback={<DefaultConversationActivity {...activityFacts} />} label="activity" /> : null

  /* The strip over the composer, inside the composer's own centred column —
     which a resting session draws too, under its Revive, so the children
     stay pinned there whether or not the words can be answered. */
  const strip = (...nodes: readonly ReactNode[]): ReactNode => <div className={cx("pt-2 @container", phone && "px-4")}>
    {nodes.length === 1 ? nodes[0] : <div data-strip-row="" className="grid items-start gap-x-3 @xl:grid-cols-2">{nodes.map((node, index) => <div key={index} className="min-w-0">{node}</div>)}</div>}
  </div>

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
  const fresh = freshModels?.sessionId === sessionId && freshModels.epoch === model.epoch && popover === "model" ? freshModels : null
  const models = fresh?.rows ?? (alive ? palette.models : [])
  const catalog = fresh?.catalog ?? null
  const catalogExpired = !alive && catalog?.selectable === false
  const catalogNote = catalog === null ? undefined : `Catalog updated ${catalog.updatedAt.slice(0, 16).replace("T", " ")} UTC${catalogExpired ? " · too old to select; waiting for refresh" : catalog.stale || failedModelRead === sessionId || stamp - Date.parse(catalog.updatedAt) >= 60 * 60_000 ? " · may be stale" : ""}`
  const recentKeys = (recents ?? []).map((model) => `${model.provider}/${model.modelId}`)
  const recentsKey = recentKeys.join("\n")
  const modelRows = useMemo(() => {
    const byKey = new Map(models.map((choice) => [modelKey(choice), choice]))
    const recent = recentKeys.map((key) => byKey.get(key)).filter((choice): choice is ModelChoice => choice !== undefined)
    const rest = models.filter((choice) => !recentKeys.includes(modelKey(choice)))
    return [...recent, ...rest]
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the keys are the dependency
  }, [models, recentsKey])
  /* The program's own labels for its model and effort settings, worn by
     the presses' tips and the pickers' names as given — "Model (next
     turn)" says what a Codex change does (A21). */
  const modelLabel = settingOf(model.program, "model")?.label
  const levelLabel = settingOf(model.program, "effort")?.label
  let float: ReactNode = null
  if (popover === "level") {
    float = <LevelSlider ref={floating} levels={levels} level={model.effort} onLevel={setThinking} {...(levelLabel === undefined ? {} : { label: levelLabel })} />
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
            key={command.id}
            icon="command"
            label={command.label}
            {...(command.description === undefined ? {} : { sub: command.description })}
            selected={index === selectedSlash}
            onSelect={() => complete(command)}
            onHover={() => setSlashIndex(index)}
          />
        ))}
        {/* Which guidance this process registered — a machine fact, not a row
            to pick, and only ever a registration claim. Refreshed with the
            palette after /reload. */}
        {palette.guidance === null ? null : (
          <div data-testid="guidance-fact" className="px-2 pb-1 pt-1.5 text-meta text-faint">
            {palette.guidance.line}
          </div>
        )}
      </div>
    )
  }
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

  const drawerDrag = useRef<number | null>(null)
  const drawerDragged = useRef(false)
  /* The drawer's 'N new' chip: entries that arrived while it stood closed. */
  const seenEntries = useRef(model.entries.length)
  /* What the stream brings first is the transcript, not news. */
  if (drawer === undefined || drawer.open || seenEntries.current === 0) seenEntries.current = model.entries.length
  const unseen = Math.max(0, model.entries.length - seenEntries.current)
  const lost = model.exit !== null || model.connection === "lost" || model.connection === "over"
  const loading = !model.synced && !lost && model.entries.length === 0 && model.live === null
  const needsYou = pendingAsks.length > 0
  /* The asks on the page: the pending ones, then the answered ones the
     daemon already dropped, still wearing their answer. Each renders ONCE,
     in place under the turn whose tool asked it (h3; ledger 269) — the
     asking tool is the one still running when the request stands; the
     place is remembered so an answered ask keeps it. Nothing is pinned. */
  const asks: readonly ConversationAskRequest[] = [
    ...model.pendingRequests,
    ...Object.values(answered)
      .map((receipt) => receipt.request)
      .filter((request) => !model.pendingRequests.some((pending) => pending.requestId === request.requestId))
      /* Only cards are worth keeping: an answered input / editor (the
         freeform follow-up) would print as an empty second ask. */
      .filter((request) => askOf(request).cards.length > 0),
  ]
  /* With the transcript itself focused, ↓↑ and a letter reach the live
     ask's cards (h3; ledger 285 #22): the key lands focus on its card, and
     from there the ask's own keys take over (↵ answers). */
  const steerCards = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || event.metaKey || event.ctrlKey || event.altKey) return
    const live = pendingAsks.map(askOf).find((candidate) => candidate.cards.length > 0)
    if (live === undefined) return
    const at = nextCardOf(event.key, null, live.cards.length)
    if (at === null) return
    const card = event.currentTarget.querySelectorAll<HTMLElement>(`[data-ask="${live.id}"] [role="radio"]`)[at]
    if (card === undefined) return
    event.preventDefault()
    event.stopPropagation()
    card.focus()
  }
  const askPlaces = useRef(new Map<string, string>())
  const hostOf = (): string | null => {
    for (let at = model.entries.length - 1; at >= 0; at -= 1) {
      const entry = model.entries[at]!
      if (entry.kind !== "assistant") continue
      /* The asking tool is the one still running when the request stands. */
      if (entry.tools.some((tool) => !tool.done)) return entry.key
    }
    // Extension hooks (such as a cold-cache prompt before sending) have no
    // running tool. Keep their place after the entry visible when they arrive.
    return model.entries.at(-1)?.key ?? null
  }
  for (const request of model.pendingRequests) {
    if (askPlaces.current.has(request.requestId)) continue
    const host = hostOf()
    if (host !== null) askPlaces.current.set(request.requestId, host)
  }
  const shownKeys = new Set(shown.map((entry) => entry.key))
  const asksUnder = new Map<string, ConversationAskRequest[]>()
  const asksLoose: ConversationAskRequest[] = []
  for (const request of asks) {
    const host = askPlaces.current.get(request.requestId)
    if (host !== undefined && shownKeys.has(host)) asksUnder.set(host, [...(asksUnder.get(host) ?? []), request])
    // A live question must remain reachable. An answered receipt belongs
    // only beside its original entry; compaction or the history window
    // must not turn it into a stale choice pinned to the transcript tail.
    else if (answered[request.requestId] === undefined) asksLoose.push(request)
  }
  const askNode = (request: ConversationAskRequest): ReactNode => (
    <Ask
      key={`${String(model.epoch)}:${request.requestId}`}
      request={request}
      {...(answered[request.requestId] === undefined ? {} : { answered: answered[request.requestId]!.letter })}
      {...(sendingState[request.requestId] === true ? { isSending: true } : {})}
      onAnswer={(_requestId, response, letter) => answer(request, response, letter)}
      onOpenExternal={openExternalHref}
    />
  )

  /* One program/model control: the glance supplies the mark and the stream
     supplies the model name. The control stays reachable without either a
     described model or a running child. */
  const glance = session.conversation
  const shownModel = shortModel(model.modelName ?? glance?.model ?? "")
  const shownLevel = model.effort ?? glance?.thinkingLevel ?? ""
  const loadPrograms = useCallback((signal: AbortSignal) => controller.programs(signal), [controller])
  const loadProgramCatalog = useCallback((program: string) =>
    client.chat.agentInfo === undefined
      ? Promise.resolve({ status: "unavailable", sourceProgram: program, models: { models: [] } })
      : client.chat.agentInfo(sessionId, program), [client.chat.agentInfo, sessionId])
  const provider = glance === undefined ? undefined : (
    <CombinedModelPicker
      key={sessionId}
      sessionId={sessionId}
      active={surfaceActive}
      face={identityOf(glance)}
      busy={busy}
      blocked={model.pendingRequests.length > 0}
      busyReason="Answer request first"
      open={popover === "model"}
      onOpenChange={open => setPopover(open ? "model" : null)}
      modelName={shownModel || null}
      currentModel={model.modelValue ?? model.modelName}
      rows={modelRows}
      defaultKey={defaultKey}
      onModel={chooseModel}
      {...(station.agent === glance.program ? { onDefault: setDefault } : {})}
      loadPrograms={loadPrograms}
      loadCatalog={loadProgramCatalog}
      onProgramModel={(program, choice) => controller.configure({ setting: "program", value: program, targetModel: { value: choice.value } })}
      failureReason={() => controller.getModel().notices.filter(notice => notice.tone === "error").at(-1)?.message ?? null}
      {...(catalogNote === undefined ? {} : { note: catalogNote })}
      disabled={catalogExpired}
      {...(!alive ? { emptyMessage: client.chat.agentInfo === undefined ? "Model catalog unavailable" : failedModelRead === sessionId ? "Model catalog unavailable; retry shortly" : "Loading models…" } : {})}
      {...(modelLabel === undefined ? {} : { modelLabel })}
    />
  )
  /* Where the control stands. On the desktop the composer's own line
     holds it. On the phone that line is the print line, which the footer
     draws: the default one, or an authored Footer that redraws the default
     line from its facts. Wherever no
     composer line is drawn — the drawer folds it away (ledger 245), an
     authored Footer hides it or replaces it with its own words, the
     controls are deferred over the view budget — the control stands on a
     line of its own above the composer, so the catalog stays reachable in
     every state it could be before it moved into the line.
     Whether the composer drew it is measured after each commit, never
     guessed from the Footer's identity: a Footer is the author's, and only
     what it drew says whether the control is on the screen. The own line
     is outside the composer, so the measure never reads its own result. */
  const providerLine = provider === undefined || !providerStandsAlone ? null : (
    <div className={cx("flex h-[34px] items-center px-1", phone && "px-3")} data-provider-line="">{provider}</div>
  )
  /* Facts, never placeholders (ledger 278): the stream's model and effort,
     else the glance's, else nothing. */
  const footerFacts: ConversationFooterProps = {
    ...identity, phone, bare: drawer !== undefined,
    model: shownModel,
    modelInProvider: provider !== undefined,
    level: shownLevel, facts,
    ...(provider === undefined ? {} : { provider }),
    modelValue: model.modelValue, effort: model.effort,
    chips: model.chips, statusLine: model.statusLine,
    ...(modelLabel === undefined ? {} : { modelLabel }), ...(levelLabel === undefined ? {} : { levelLabel }),
    modelOpen: popover === "model", levelOpen: popover === "level",
    onModel: () => setPopover(held => held === "model" ? null : "model"),
    ...(effortIsFact ? {} : { onLevel: openLevel }),
  }
  const visibleDetails = model.details?.filter(item => item.field !== "widgets")
  const deferredWidgets = model.details?.find(item => item.field === "widgets")?.content
  const widgets = (placement: "aboveEditor" | "belowEditor") => <ConversationWidgets
    widgets={model.widgets ?? []} placement={placement} component={parts.Widget} {...identity}
    deferred={deferredWidgets} onOpen={setDetail}
  />
  /* Widgets to the LEFT of a standing deck, in one strip (Brian 2026-09-17:
     side by side, tasks left of workers); alone, either keeps the strip. */
  const upperNodes = [
    ...(hasConversationWidgets(model.widgets ?? [], "aboveEditor", deferredWidgets) ? [widgets("aboveEditor")] : []),
    ...(deckStands ? [workersDeck()] : []),
  ]
  const upperStrip = upperNodes.length === 0 ? null : strip(...upperNodes)

  return (
    <ChatLinkMachineProvider value={linkMachine}>
    {/* A refused open — no editor on that machine, no shell to ask (the
        phone) — prints where every other refusal on this surface does. */}
    <ChatLinkNoticeProvider value={toast}>
    <div
      className={cx("relative flex min-h-0 min-w-0 flex-1 flex-col", className)}
      data-session-surface={sessionId}
      data-running={running ? "" : undefined}
      {...dropHandlers}
      onKeyDown={(event) => {
        /* Esc follows focus: with nothing closer claiming it, a live run aborts. */
        if (event.key === "Escape" && running && !event.defaultPrevented) {
          event.preventDefault()
          abortRun()
        }
      }}
    >
      {isDraggingFiles ? (
        <div
          data-file-drop=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-2 z-20 flex items-center justify-center gap-2 rounded-card border border-dashed border-accent bg-surface/95 text-ui font-medium text-accent-text"
        >
          <Icon name="paperclip" size={16} />
          Drop to attach
        </div>
      ) : null}
      {lost ? (
        <Banner tone="lost" {...(model.connection === "lost" ? { onRetry: () => void client.retry().catch((error: unknown) => toast(reasonOf(error, "Tend could not reconnect"))) } : {})}>
          {model.exit !== null
            ? `The agent exited (${model.exit.code ?? "?"}) ${(model.exit.reason ?? "").slice(-200)}`
            : model.connection === "over"
              ? "This conversation left the board"
              : "The connection dropped — reconnecting"}
        </Banner>
      ) : null}
      {drawer === undefined ? null : (
        <div className="flex flex-none flex-col gap-2 px-3 pt-[6px]" data-drawer-head="">
          <button type="button" aria-label={drawer.open ? "Close the transcript" : "Open the transcript"} aria-expanded={drawer.open} title="Drag down to hide chat" className={cx("relative mx-auto block h-11 w-16 touch-none cursor-row-resize rounded border-0 bg-transparent p-0", FOCUS_RING)}
            onKeyDown={(event) => {
              if (event.key === "End" && drawer.onHide !== undefined) { event.preventDefault(); drawer.onHide() }
            }}
            onPointerDown={(event) => {
              if (event.button !== 0) return
              drawerDrag.current = event.clientY
              drawerDragged.current = false
              event.currentTarget.setPointerCapture?.(event.pointerId)
            }}
            onPointerMove={(event) => {
              if (drawerDrag.current === null) return
              const delta = event.clientY - drawerDrag.current
              if (Math.abs(delta) < 48) return
              drawerDragged.current = true
              drawerDrag.current = null
              if (delta > 0) drawer.onHide?.()
              else if (!drawer.open) drawer.onToggle()
            }}
            onPointerUp={() => { drawerDrag.current = null }}
            onPointerCancel={() => { drawerDrag.current = null; drawerDragged.current = true }}
            onClick={() => { if (!drawerDragged.current) drawer.onToggle(); drawerDragged.current = false }}>
            <span aria-hidden="true" className="absolute left-1/2 top-1/2 h-1 w-9 -translate-x-1/2 -translate-y-1/2 rounded bg-line-strong" />
          </button>
          <div className="flex h-5 items-center gap-2 text-row-title text-muted">
            {selection === undefined ? null : (
              <>
                <Icon name="shapes" size={14} />
                <span className="whitespace-nowrap font-medium text-ink">{selection[1].selection!.length} selected</span>
                <span className="whitespace-nowrap">· rides along</span>
              </>
            )}
            <span className="flex-1" />
            {unseen === 0 ? null : (
              <Chip tone="accent" mono={false}>
                {unseen} new
              </Chip>
            )}
          </div>
        </div>
      )}
      {/* Read before the words: with the words folded into a closed
          drawer, it folds with them, so the sheet the drawer was closed
          to show is not buried under a strip. */}
      {head === undefined ? null : <div className={cx("flex-none", chatHidden && "hidden")} data-conversation-head="">{head}</div>}
      <ContentContext.Provider value={contentPort}>
      <AnnotationContext.Provider key={sessionId} value={annotationPort}>
      <ToolPresentationContext.Provider value={{ ...identity, component: parts.ToolBody }}>

      <div
        ref={scroller}
        className={cx("min-h-0 flex-1 overflow-y-auto [overflow-anchor:none] pt-[14px] phone:pt-3", phone ? "px-4" : "px-5", chatHidden && "hidden")}
        data-transcript=""
        tabIndex={-1}
        onKeyDown={steerCards}
        onScroll={(event) => {
          const element = event.currentTarget
          pinned.current = !moreLoadedBelow && element.scrollTop + element.clientHeight >= element.scrollHeight - 48
          pinVisible()
        }}
      >
        {/* The transcript column: capped at 800 and CENTRED in the pane
            (Brian's ruling, supersedes ledger 53); below the cap it takes
            the pane's width minus the 20px padding. */}
        <div className="mx-auto w-full max-w-[800px]" data-column="">
          {presentationError ? <p className="text-meta text-muted" role="status">Custom conversation unavailable. Showing defaults. {presentationError}</p> : null}
          {loading ? <ConversationPart component={parts.InitialLoading} facts={identity} fallback={<DefaultConversationInitialLoading {...identity} />} label="initial loading" /> : null}
          {visibleDetails?.length ? <div className="my-3 text-meta" role="status">
            <p>Some current data is too large for this view. Open its full content below.</p>
            {visibleDetails.map(item => <LinkButton className="mr-3" key={item.field} onClick={() => setDetail(item.content)}>Open {item.field}</LinkButton>)}
          </div> : null}
          {start > 0 ? (
            <DividerRow onToggle={() => { captureAnchor(); setReveal((held) => ({ boundary, count: (held.boundary === boundary ? held.count : 0) + PAGE })) }}>
              show {Math.min(PAGE, start)} earlier · {start} above
            </DividerRow>
          ) : null}
          {start === 0 && model.history?.before ? <DividerRow onToggle={() => { if (!model.history?.loading) void loadHistory("older") }}>{model.history.loading ? "Loading earlier…" : "Load earlier messages"}</DividerRow> : null}
          {/* One flat, keyed list: a child row keeps its instance (and its
              stream) when a snapshot moves it under another turn. */}
          {[
            ...shown.flatMap((entry) => [
              <div key={entry.key} data-entry-key={entry.key} data-turn={entry.kind === "assistant" ? "agent" : undefined}>
                <Entry entry={entry} onRetry={retryDelivery} {...(asksUnder.has(entry.key) ? { hostsAsk: true } : {})} {...(busy || !alive ? {} : { onFork: (entryId: string) => void forkAt(entryId) })} />
                {/* An entry the page carried head-first says so in Tend's own
                    words, under the row and never inside it, and the rest
                    comes back as the entry itself, unasked. */}
                {model.contentRefs?.[entry.key]
                  ? <div className={entry.kind === "user" ? "flex justify-end" : undefined}>
                      <InlineRemainder omitted={"omitted" in entry ? entry.omitted : null} content={model.contentRefs[entry.key]!} eager />
                    </div>
                  : null}
                {model.history?.gaps.filter(gap => gap.afterKey === entry.key).map(gap => <DividerRow key={gap.cursor} onToggle={() => { if (!model.history?.loading) void loadHistory("newer", gap.cursor) }}>Load messages in this gap</DividerRow>)}
              </div>,
              ...(asksUnder.get(entry.key) ?? []).map(askNode),
            ]),
          ]}
          {moreLoadedBelow ? <>
            <DividerRow onToggle={() => { captureAnchor(); setReveal(held => ({ boundary, count: Math.max(0, held.count - PAGE) })) }}>Show newer loaded messages</DividerRow>
            <DividerRow onToggle={() => { prependAnchor.current = null; pinned.current = true; setReveal({ boundary, count: 0 }) }}>Jump to latest</DividerRow>
          </> : null}
          {!moreLoadedBelow && model.history?.after ? <DividerRow onToggle={() => { if (!model.history?.loading) void loadHistory("newer") }}>Load newer messages</DividerRow> : null}
          {model.interrupted ? <p className="my-3 text-meta" role="status">Live output was interrupted. Waiting for the completed message.</p> : null}
          {session.conversation?.interruptedTurn !== undefined ? <p className="my-3 text-meta" role="status">The daemon stopped during this turn. The interrupted work did not restart automatically; give the agent a new instruction to continue safely.</p> : null}
          {model.live !== null ? <LiveTailRows live={model.live} /> : null}
          {asksLoose.map(askNode)}
          {/* Unread: after the live work and any ask that blocks it. */}
          {model.queued.map((queued) => (
            <QueuedRow key={queued.key} queued={queued} onRetry={retryDelivery} />
          ))}
        </div>
      </div>
      </ToolPresentationContext.Provider>
      </AnnotationContext.Provider>
      </ContentContext.Provider>
      {!alive ? (
        <div className="mt-auto flex justify-center px-4 pb-1 pt-2">
          <Press kind="primary" size="md" icon="play" disabled={waking} onClick={revive}>
            {waking ? "Reviving…" : "Revive"}
          </Press>
        </div>
      ) : null}
      {(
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
          {/* The working indicator stays above the composer, outside the
              transcript's scroll. Both share its centred column. */}
          <div ref={composerColumn} className={cx("flex-none", !phone && "px-5")} data-composer-column="">
          <div className={phone ? "" : "mx-auto w-full max-w-[800px]"}>
          {composerLead === undefined ? null : <div className={phone ? "px-3" : ""} data-composer-lead="">{composerLead}</div>}
          {notes.length > 0 ? <section aria-label="Review notes" className="mb-2 grid gap-2 rounded-tab border border-line bg-surface p-3">
            <div className="text-meta text-muted">{notes.length} {notes.length === 1 ? "note" : "notes"} to review · not sent</div>
            <ol className="m-0 grid max-h-64 list-none gap-2 overflow-y-auto p-0">
              {notes.map((note, index) => <li key={JSON.stringify(note)} className="flex min-w-0 items-start gap-2">
                <pre className="m-0 min-w-0 flex-1 whitespace-pre-wrap text-fact [overflow-wrap:anywhere]">{annotationText(note)}</pre>
                <Press kind="ghost" size="sm" onClick={() => updateNotes((noteQueues.current.get(sessionId) ?? []).filter(item => item !== note))}>Remove note {index + 1}</Press>
              </li>)}
            </ol>
            {noteTransferReason === null ? null : <p role="status" className="text-meta text-muted">{noteTransferReason}</p>}
            <div className="flex justify-end gap-2">
              <Press kind="ghost" size="sm" onClick={() => updateNotes([])}>Discard notes</Press>
              <Press kind="primary" size="sm" disabled={noteTransferReason !== null} onClick={transferNotes}>Add notes to draft</Press>
            </div>
          </section> : null}
          {upperStrip}
          {leaf === null ? null : strip(leaf)}
          {ask !== undefined ? <p className="px-3 text-meta text-muted" role="status">Answering: {ask.message ?? ask.title}. Review your draft, then send.</p> : awaitingFreeform !== null ? <div className="px-3 text-meta text-muted" role="status">Your draft is kept. Waiting for an input to review. <LinkButton disabled={freeformAsk !== undefined} onClick={() => setAwaitingFreeform(null)}>Use as message</LinkButton></div> : null}
          {providerLine}
          {controlsDeferred ? <div className="py-3 text-meta" role="status">Conversation controls are unavailable while their full data is deferred.{running ? <LinkButton className="ml-3" onClick={abortRun}>Stop</LinkButton> : null}</div> : <Composer
            footer={<ConversationPart component={parts.Footer} facts={footerFacts} fallback={<DefaultConversationFooter {...footerFacts} />} label="footer" />}
            padding="pb-[6px] pt-2"
            phone={phone}
            bare={drawer !== undefined}
            textareaRef={textarea}
            placeholder={placeholderOf({ needsYou })}
            value={draft}
            onChange={(next) => {
              setDraft(next)
              setSlashIndex(0)
            }}
            model={shownModel}
            modelInProvider={provider !== undefined}
            level={shownLevel}
            {...(provider === undefined ? {} : { provider })}
            {...(modelLabel === undefined ? {} : { modelLabel })}
            {...(levelLabel === undefined ? {} : { levelLabel })}
            running={running}
            facts={facts}
            above={drawer === undefined ? selectionChip : null}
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
            modelOpen={popover === "model"}
            levelOpen={popover === "level"}
            onSend={() => send("send")}
            onFollowUp={() => send("follow-up")}
            onStop={abortRun}
            onAttach={() => fileInput.current?.click()}
            onModel={() => setPopover((held) => (held === "model" ? null : "model"))}
            {...(effortIsFact ? {} : { onLevel: openLevel })}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
          />}
          {widgets("belowEditor")}
          </div>
          </div>
        </>
      )}
      {detail ? <ConversationDetail key={detail.id} controller={controller} content={detail} onClose={() => setDetail(null)} /> : null}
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
        <Toast key={entry.id} tone={entry.tone}>{entry.text}</Toast>
      ))}
    </div>
    </ChatLinkNoticeProvider>
    </ChatLinkMachineProvider>
  )
}

/* ————— what floats over the composer's top edge ————— */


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
          <LinkButton className="truncate" title="Restore" onClick={() => onRestore(index)}>
            stashed · {text.slice(0, 60)}
          </LinkButton>
          <button type="button" aria-label="Discard stashed message" className={cx("flex size-[18px] cursor-pointer items-center justify-center rounded-chip border-0 bg-transparent text-faint hover:text-ink", FOCUS_RING)} onClick={() => onForget(index)}>
            <Icon name="x" size={10} />
          </button>
        </Chip>
      ))}
    </div>
  )
}
