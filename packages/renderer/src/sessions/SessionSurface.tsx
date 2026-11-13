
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
import { CONVERSATION_DRAFT_MAX_BYTES, STOP_GRACE_MS } from "../../../protocol/src/wire-vocabulary"
import { sentTurnOf, type ConversationContentRef } from "../../../protocol/src/conversation-pages"
import { boardDeltaDelivery, speakWithBoards, type BoardsMemory } from "../boards/board-delta"
import { readBoardPreferences, setWorkersFolded, subscribeBoardPreferences } from "../boards/board-preferences"
import type { ConversationAnswer, ConversationAskRequest, ConversationPromptAnswer } from "../../../tend/src/index"
import { modelOfValue, modelValueOf } from "../../../tend/src/agent-model"
import { CONTINUE_SETTING, RELOAD_COMMAND, settingOf, type ChatController, type ChatEntry, type ChatModel } from "../chat/chat-session"
import { intentScopeKey } from "../chat/intent-scope"
import { ChatLinkMachineProvider, ChatLinkNoticeProvider, ChatToastProvider, ChatWholeTextProvider, type ChatLinkMachine, type ChatWholeText } from "../chat/chat-markdown"
import { ChatSessionRefsProvider, chatSessionRefsOf } from "../chat/chat-session-refs"
import { turnTimesOf, turnTimeWords } from "./turn-time"
import { AnnotationContext, annotationText, type DiffNote, type AnnotationPort } from "../chat/DiffAnnotation"
import { withPromptBlock } from "../chat/prompt-blocks"
import type { TendBoardConversation, TendBoardStation, TendBoardSession, TendChatPort, TendClientPort, TendMachineFileUpload, TendModelRef, TendUploadedFile } from "../../../protocol/src/client"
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
  TurnTime,
  useIntents,
  untilAnswered,
  useMintId,
  type LifeState,
  type MenuItem,
} from "../../../kit/src/index"
import { TOAST_MS } from "../../../kit/src/overlays"
import { useTimers } from "../../../kit/src/clock"
import { useScreen } from "../../../kit/src/screen"
import { askFollowThrough, useAskFollowThrough } from "../../../kit/src/ask-follow-through"
import { openExternalHref } from "../platform/external-links"
import { useDismiss } from "../shell/use-dismiss"
import { useNow, useViewerZone } from "../shell/clock"
import { freeAgainWords } from "../shell/free-again"
import { PinControl } from "./pin-control"
import { machineAwayOf } from "../shell/machine-reach"
import { MachineAwayBanner } from "../shell/machine-recovery"
import { isTransientFailure } from "../../../protocol/src/connection-state"
import type { ProgramIdentity, SessionOpening } from "../../../kit/src/index"
import { admit, attachmentLabel, isImage, MAX_ATTACHED_FILES, pastedFiles, uploadFromFile } from "./attachments"
import { attachingSendOf, failedSlots, readyFiles, slotAttached, slotFailed, slotRetried, withoutFailed, type AttachingSend, type InFlightUpload } from "./attaching-send"
import { isLongMessage, longMessageFile } from "../../../protocol/src/long-message"
import { completeMention, composerCommandOf, mentionQueryOf, mentionRowsOf, slashQueryOf } from "./composer-keys"
import { useFileDrop } from "./file-drop"
import { shortMachine, shortModel } from "./names"
import { AimedMailContext, useMailAim, useMailAims } from "./mail-aim"
import { askOf, nextCardOf } from "./option-cards"
import { placeholderOf } from "./placeholder"
import { printFactsOf } from "./print-line"
import { LevelSlider, modelKey, stationDefaultChange } from "./model-menu"
import { CombinedModelPicker } from "./combined-model-picker"
import { loadStash, saveStash, stashRestore, stashToggle } from "./stash"
import { historyStep, type HistoryBrowse } from "./composer-history"
import { childrenOf, glanceOf, type SubagentFacts } from "./subagents"
import { Ask, ContentContext, ToolPresentationContext, DividerRow, Entry, InlineRemainder, LiveTailRows, QueuedRow, AttachingRow, type ContentPort } from "./Transcript"
import { catalogAgeFromInfo, modelsFromInfo, splitModelValue, useAgentPalette, useChatController, useChatModel, type ModelCatalogAge, type ModelChoice, type PaletteCommand } from "./use-chat"

const PAGE = 200

const LOCAL_COMMANDS: readonly PaletteCommand[] = [
  { id: "fork", label: "/fork", description: "Return to a previous message to edit it" },
  { id: "compact", label: "/compact", description: "Compact the context" },
  { id: "model", label: "/model", description: "Choose the model" },
  { id: "effort", label: "/effort", description: "Set the thinking level" },
]

const boardsSeen: BoardsMemory = new Map()


const identityOf = (glance: TendBoardConversation): ProgramIdentity => ({ program: glance.program, label: glance.programLabel, icon: glance.programIcon })

const reasonOf = (error: unknown, fallback: string): string =>
  error instanceof Error && error.message !== "" ? error.message : fallback

type Reveal = { readonly boundary: string | null; readonly count: number }

type EditSend = { readonly message: string; readonly recall: string; readonly files: readonly TendUploadedFile[] }
type MessageEdit = {
  readonly entryId: string
  readonly epoch: number | null
  text: string
  changed: boolean
  accepted: boolean
  readonly queued: EditSend[]
}
type EditRow = { readonly id: string; readonly model: ChatModel }
type Recalled = { readonly words: string; readonly files: readonly TendUploadedFile[] }
type EditOwner = {
  current: MessageEdit | null
  recoveredFiles: readonly TendUploadedFile[]
  restorable: Recalled | null
  releaseRecovery: (() => void) | undefined
  version: number
  readonly subscribe: (listener: () => void) => () => void
  readonly publish: () => void
}

const editOwners = new WeakMap<ChatController, EditOwner>()
const editOwnerFor = (controller: ChatController): EditOwner => {
  const known = editOwners.get(controller)
  if (known !== undefined) return known
  const listeners = new Set<() => void>()
  const owner: EditOwner = {
    current: null, recoveredFiles: [], restorable: null, releaseRecovery: undefined, version: 0,
    subscribe: listener => { listeners.add(listener); return () => { listeners.delete(listener) } },
    publish: () => { owner.version += 1; for (const listener of listeners) listener() },
  }
  editOwners.set(controller, owner)
  return owner
}

const windowOf = (
  entries: readonly ChatEntry[],
  reveal: Reveal,
): { readonly boundary: string | null; readonly start: number; readonly shown: readonly ChatEntry[] } => {
  let boundaryAt = -1
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const kind = entries[index]?.kind
    if (kind === "compaction" || kind === "restart") {
      boundaryAt = index
      break
    }
  }
  const boundary = entries[boundaryAt]?.key ?? null
  const revealed = reveal.boundary === boundary ? reveal.count : 0
  const start = Math.max(0, Math.max(0, entries.length - PAGE, boundaryAt) - revealed)
  return { boundary, start, shown: start === 0 ? entries : entries.slice(start) }
}


type ToastFacts = { readonly id: number; readonly text: string; readonly tone: "info" | "warning" | "error" }

const isCut = (entry: ChatEntry): boolean =>
  "omitted" in entry && entry.omitted != null && (entry.omitted.bytes > 0 || entry.omitted.lines > 0)

const textsOf = (entry: ChatEntry): readonly string[] => {
  switch (entry.kind) {
    case "assistant": return entry.textParts
    case "user": return [entry.text]
    case "said": return entry.said.letters.flatMap(letter => (letter.content.kind === "words" ? [letter.content.body] : []))
    case "compaction": return [entry.summary]
    default: return []
  }
}

function useToasts(notices: readonly { readonly key: string; readonly message: string; readonly tone: string }[]): {
  readonly toasts: readonly ToastFacts[]
  readonly toast: (text: string, tone?: ToastFacts["tone"]) => void
} {
  const timers = useTimers()
  const [toasts, setToasts] = useState<readonly ToastFacts[]>([])
  const lastToast = useRef(0)
  const toast = useCallback((text: string, tone: ToastFacts["tone"] = "error") => {
    const id = ++lastToast.current
    setToasts((held) => [...held, { id, text, tone }])
    timers.setTimeout(() => setToasts((held) => held.filter((entry) => entry.id !== id)), TOAST_MS)
  }, [timers])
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

function useAttachments(
  client: TendClientPort,
  machine: string,
  mintId: () => string,
  toast: (text: string) => void,
): {
  readonly attachments: readonly TendUploadedFile[]
  readonly setAttachments: Dispatch<SetStateAction<readonly TendUploadedFile[]>>
  readonly uploading: number
  readonly attachFiles: (files: Iterable<File>) => void
  readonly discard: (file: TendUploadedFile) => void
  readonly take: () => { readonly attachments: readonly TendUploadedFile[]; readonly inFlight: readonly InFlightUpload[] }
  readonly reupload: (file: File) => InFlightUpload
} {
  const [attachments, setAttachments] = useState<readonly TendUploadedFile[]>([])
  const [inFlight, setInFlight] = useState<readonly InFlightUpload[]>([])
  const held = useRef<readonly InFlightUpload[]>([])
  const hold = (next: readonly InFlightUpload[]) => {
    held.current = next
    setInFlight(next)
  }
  const reupload = useCallback((file: File): InFlightUpload => {
    const read = uploadFromFile(file, null)
    const upload = "refusal" in read ? Promise.reject(new Error(read.refusal)) : client.machineFiles.upload(machine, read.upload)
    return { key: mintId(), file, upload }
  }, [client, machine, mintId])
  const attachFiles = useCallback(
    (files: Iterable<File>) => {
      const { chosen, refusedImages, refusedFiles } = admit(files, {
        files: attachments.length + held.current.length,
        images: attachments.filter(isImage).length + held.current.filter(each => isImage(each.file)).length,
      })
      if (refusedImages > 0) toast("A prompt can carry at most four images.")
      if (refusedFiles > 0) toast("A prompt can carry at most eight files.")
      const started = chosen.flatMap((file) => {
        const read = uploadFromFile(file, null)
        if ("refusal" in read) {
          toast(read.refusal)
          return []
        }
        return [reupload(file)]
      })
      if (started.length === 0) return
      hold([...held.current, ...started])
      for (const each of started) {
        const settle = () => {
          const owned = held.current.some(entry => entry.key === each.key)
          if (owned) hold(held.current.filter(entry => entry.key !== each.key))
          return owned
        }
        each.upload.then(
          (file) => { if (settle()) setAttachments((current) => [...current, file]) },
          (error: unknown) => { if (settle()) toast(reasonOf(error, `Tend could not attach “${each.file.name}”.`)) },
        )
      }
    },
    [attachments, reupload, toast],
  )
  const discard = (file: TendUploadedFile) => {
    setAttachments((current) => current.filter((entry) => entry.id !== file.id))
    void client.machineFiles.discard(file).catch((error: unknown) => toast(reasonOf(error, `Tend could not discard “${file.name}”.`)))
  }
  const take = () => {
    const taken = { attachments, inFlight: held.current }
    hold([])
    setAttachments([])
    return taken
  }
  return { attachments, setAttachments, uploading: inFlight.length, attachFiles, discard, take, reupload }
}

export type SessionSurfaceProps = {
  readonly presentation?: ConversationPresentation

  readonly client: TendClientPort
  readonly session: TendBoardSession
  readonly active?: boolean
  readonly station: TendBoardStation
  readonly sessions: ReadonlyMap<string, TendBoardSession>
  readonly attach?: () => string | null
  readonly head?: ReactNode
  readonly composerLead?: ReactNode
  readonly deck?: ReactNode
  readonly onPrompt?: (input: Parameters<TendChatPort["prompt"]>[1]) => Promise<void>
  readonly sshHost?: string
  readonly onOpenSession?: (id: string, how: SessionOpening) => void
  readonly onDragSession?: (id: string, event: PointerEvent<HTMLElement>, facts: { readonly label: string; readonly state: LifeState }) => void
  readonly openSessionIds?: ReadonlySet<string>
  readonly drawer?: { readonly open: boolean; readonly onToggle: () => void; readonly onHide?: () => void }
  readonly className?: string
  readonly recents?: readonly TendModelRef[]
}

export function SessionSurface(props: SessionSurfaceProps) {
  const promptRoute = useRef(props.onPrompt)
  promptRoute.current = props.onPrompt
  const chat = useMemo<TendChatPort>(() => ({
    ...props.client.chat,
    prompt: (sessionId, input) => promptRoute.current === undefined
      ? props.client.chat.prompt(sessionId, input)
      : promptRoute.current(input).then((): ConversationPromptAnswer => ({ turn: "started" })),
  }), [props.client.chat])
  const controller = useChatController(
    chat,
    props.session.id,
    props.active !== false,
    undefined,
    undefined,
    props.client.chat,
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
  deck,
  sshHost,
  onOpenSession,
  onDragSession,
  openSessionIds,
  drawer,
  className,
  recents,
  active,
  controller,
  parts,
  presentationError,
  onPrompt,
}: SessionSurfaceProps & { readonly controller: ChatController; readonly parts: ReturnType<typeof resolveConversationPresentation>; readonly presentationError: string | undefined }) {
  const phone = useScreen().kind === "phone"
  const stamp = useNow()
  const zone = useViewerZone()
  const sessionId = session.id
  const alive = session.alive
  const surfaceActive = active !== false
  const away = machineAwayOf(station)
  const machineAway = away !== null
  const authoritativeModel = useChatModel(controller)
  const mintId = useMintId()
  const editing = editOwnerFor(controller)
  useSyncExternalStore(editing.subscribe, () => editing.version)
  const [stopsAnswered, setStopsAnswered] = useState(0)
  const [isStillStopping, setStillStopping] = useState(false)
  const editIntents = useIntents<EditRow>({
    identity: `chat-message-edit:${intentScopeKey(client)}:${sessionId}`,
    rows: [{ id: sessionId, model: authoritativeModel }],
    keyOf: row => row.id,
    dispatch: async (action, input) => {
      if (action === "stop") {
        const taken = await controller.recall()
        setStopsAnswered(count => count + 1)
        if (taken.length === 0) return {}
        const recalled = { words: taken.map(each => each.recall ?? each.message).filter(part => part.trim() !== "").join("\n\n"), files: taken.flatMap(each => each.attachments) }
        if (recalled.files.length > 0) editing.releaseRecovery = controller.retainWork()
        if (controller.getModel().draft.trim() === "") {
          controller.draft(recalled.words)
          editing.recoveredFiles = recalled.files
        } else {
          editing.restorable = recalled
        }
        editing.publish()
        return {}
      }
      const edit = input as MessageEdit
      const release = controller.holdInputs()
      try {
        const accepted = await controller.configure({ setting: "fork", value: edit.entryId })
        if (!accepted) {
          if (edit.changed) {
            const words = edit.queued.map(send => send.recall).concat(edit.text ? [edit.text] : []).join("\n\n")
            editing.recoveredFiles = edit.queued.flatMap(send => send.files)
            if (editing.recoveredFiles.length > 0) editing.releaseRecovery = controller.retainWork()
            controller.draft(words)
          }
          editing.current = null
          editing.publish()
          throw new Error(controller.getModel().notices.filter(notice => notice.tone === "error").at(-1)?.message ?? "The earlier message could not be restored.")
        }
        edit.accepted = true
        controller.draft(edit.text)
        while (edit.queued.length > 0) {
          const send = edit.queued[0]!
          await controller.prompt(send.message, send.recall, send.files.length === 0 ? undefined : [...send.files])
          edit.queued.shift()
        }
        editing.publish()
        return {}
      } finally { release() }
    },
    projectionOf: (action, input) => {
      if (action === "stop") return untilAnswered<EditRow>()
      const edit = input as MessageEdit
      return {
        subject: sessionId,
        project: row => {
          if (edit.accepted && row.model.epoch !== edit.epoch && row.model.synced) return { ...row, model: { ...row.model, draft: edit.text } }
          const point = row.model.entries.findIndex(entry => entry.kind === "user" && entry.entryId === edit.entryId)
          const prefix = point === -1 ? row.model.entries
            : [...row.model.entries.slice(0, point), ...row.model.entries.slice(point).filter(entry => entry.kind === "user" && entry.local)]
          const queued: ChatEntry[] = edit.queued.map((send, index) => ({ kind: "user", key: `edit-${edit.entryId}-${index}`, text: send.recall,
            turn: sentTurnOf(send.recall, send.message, send.files), entryId: null, imageCount: send.files.filter(file => file.mimeType.startsWith("image/")).length, local: true, delivery: "sending", omitted: null }))
          return { ...row, model: { ...row.model, entries: [...prefix, ...queued], draft: edit.text, live: null } }
        },
        isSettled: (row, answered) => answered && (row === undefined ||
          row.model.epoch !== edit.epoch && row.model.synced && row.model.draft === edit.text),
      }
    },
  })
  const editState = editIntents.controls.state("edit")
  const stopState = editIntents.controls.state("stop")
  const model = editIntents.rows[0]?.model ?? authoritativeModel
  useEffect(() => { if (!editState.busy && editing.current?.accepted) { editing.current = null; editing.publish() } }, [editState.busy, editing])
  const retryDelivery = useCallback((key: string) => {
    const focused = document.activeElement
    const refocus = () => {
      if (focused !== null && !focused.isConnected && document.activeElement === document.body) textarea.current?.focus()
    }
    void controller.retryDelivery(key).then(refocus, refocus)
  }, [controller])
  const deleteFailedDelivery = useCallback((key: string) => {
    controller.deleteFailedDelivery(key)
    textarea.current?.focus()
  }, [controller])
  const steerQueued = useCallback((text: string) => {
    void controller.steerQueued(text).catch(() => {})
  }, [controller])
  const palette = useAgentPalette(model)
  const running = model.status === "running" && alive
  const busy = (model.status === "running" || model.busy !== null) && alive
  const hasWordsOnTheWay = useMemo(() => model.entries.some((entry) => entry.kind === "user" &&
    (entry.delivery === "sending" || (entry.delivery === "accepted" && !alive))), [model.entries, alive])
  const stoppable = running || hasWordsOnTheWay || model.queued.some(row => row.said === undefined)
  const { toasts, toast } = useToasts(model.notices)
  const toastFailure = useCallback((error: unknown, fallback: string) => {
    if (!isTransientFailure(error)) toast(reasonOf(error, fallback))
  }, [toast])
  const abortRun = () => {
    if (stopState.busy) return
    editIntents.controls.run("stop", "stop", {})
  }
  const restoreRecalled = () => {
    const recalled = editing.restorable
    if (recalled === null) return
    editing.restorable = null
    controller.draft([recalled.words, controller.getModel().draft].filter(part => part.trim() !== "").join("\n\n"))
    editing.recoveredFiles = recalled.files
    editing.publish()
  }

  const lastFacts = useRef<readonly string[]>([])
  const facts = printFactsOf(model, lastFacts.current)
  useEffect(() => {
    lastFacts.current = facts
  }, [facts])

  const draft = model.draft
  const setDraft = useCallback<Dispatch<SetStateAction<string>>>((next) => {
    const edit = editing.current
    if (edit !== null) {
      edit.text = typeof next === "function" ? next(edit.text) : next
      edit.changed = true
      if (edit.accepted) controller.draft(edit.text)
      editing.publish()
      return
    }
    controller.draft(typeof next === "function" ? next(controller.getModel().draft) : next)
  }, [controller])
  const { attachments, setAttachments, uploading, attachFiles, discard, take, reupload } = useAttachments(client, session.machine, mintId, toast)
  useEffect(() => {
    if (editing.recoveredFiles.length === 0) return
    const restored = editing.recoveredFiles
    editing.recoveredFiles = []
    setAttachments(held => [...restored.filter(file => !held.some(existing => existing.id === file.id && existing.machine === file.machine)), ...held])
    editing.releaseRecovery?.()
    editing.releaseRecovery = undefined
  }, [editing, editing.version, setAttachments])
  const [continuing, setContinuing] = useState(false)
  const continueInFlight = useRef(false)
  const continueRun = () => {
    if (continueInFlight.current) return
    const current = controller.getModel()
    if (current.status !== "idle" || current.busy !== null || current.pendingRequests.length > 0 || settingOf(current.program, CONTINUE_SETTING)?.kind !== "action") return
    continueInFlight.current = true
    setContinuing(true)
    const focused = document.activeElement
    void controller.configure({ setting: CONTINUE_SETTING, value: null }).finally(() => {
      continueInFlight.current = false
      setContinuing(false)
      if (focused !== null && !focused.isConnected && document.activeElement === document.body) textarea.current?.focus()
    })
  }
  const canContinue = alive && model.status === "idle" && model.busy === null && model.pendingRequests.length === 0 &&
    !hasWordsOnTheWay && attachments.length === 0 && uploading === 0 && settingOf(model.program, CONTINUE_SETTING)?.kind === "action"
  const currentAttachments = useRef(attachments)
  currentAttachments.current = attachments
  const sendingBoardFile = useRef(false)
  const { isDraggingFiles, dropHandlers } = useFileDrop(attachFiles)
  const { stash, setStash } = useStash(sessionId)
  const historyBrowse = useRef<HistoryBrowse | null>(null)
  const recalledCaret = useRef<"start" | "end" | null>(null)
  useLayoutEffect(() => {
    const field = textarea.current
    const lands = recalledCaret.current
    recalledCaret.current = null
    if (field === null || lands === null) return
    const at = lands === "start" ? 0 : field.value.length
    field.setSelectionRange(at, at)
  }, [draft])
  const [slashIndex, setSlashIndex] = useState(0)
  const [mentionIndex, setMentionIndex] = useState(0)
  const [mentionDismissed, setMentionDismissed] = useState<string | null>(null)
  const [caret, setCaret] = useState<number | null>(null)
  const [slashDismissed, setSlashDismissed] = useState<string | null>(null)
  const [fork, setFork] = useState<{ readonly index: number } | null>(null)
  const [popover, setPopover] = useState<"model" | "level" | null>(null)
  const [freshModels, setFreshModels] = useState<{ readonly sessionId: string; readonly epoch: typeof model.epoch; readonly rows: readonly ModelChoice[]; readonly catalog: ModelCatalogAge | null } | null>(null)
  const [failedModelRead, setFailedModelRead] = useState<string | null>(null)
  const timers = useTimers()
  useEffect(() => {
    if (!running) {
      setStillStopping(false)
      setStopsAnswered(0)
      return
    }
    if (stopsAnswered === 0) return
    const timer = timers.setTimeout(() => { setStillStopping(true) }, STOP_GRACE_MS)
    return () => { timers.clearTimeout(timer) }
  }, [running, stopsAnswered, timers])
  useEffect(() => {
    if (!surfaceActive) { setFreshModels(null); return }
    if (client.chat.agentInfo === undefined) return
    let cancelled = false
    let pending = false
    const read = new AbortController()
    const refresh = () => {
      if (pending) return
      pending = true
      void client.chat.agentInfo!(sessionId, undefined, read.signal).then(
        answer => {
          if (!cancelled) {
            setFreshModels({ sessionId, epoch: model.epoch, rows: modelsFromInfo(answer), catalog: catalogAgeFromInfo(answer) })
            setFailedModelRead(null)
          }
        },
        (error: unknown) => { if (!cancelled && !isTransientFailure(error)) setFailedModelRead(sessionId) },
      ).finally(() => { pending = false })
    }
    let timer: unknown
    const again = () => {
      timer = timers.setTimeout(() => { refresh(); again() }, alive ? 30_000 : 5_000)
    }
    refresh()
    again()
    return () => { cancelled = true; read.abort(); timers.clearTimeout(timer) }
  }, [surfaceActive, alive, client.chat.agentInfo, sessionId, model.epoch, timers])
  const [answered, setAnswered] = useState<Readonly<Record<string, { readonly request: ConversationAskRequest; readonly letter: string | null }>>>({})
  const sending = useRef<Readonly<Record<string, true>>>({})
  const [sendingState, setSending] = useState<Readonly<Record<string, true>>>({})
  const [confirm, setConfirm] = useState<{ readonly title: string; readonly body: string; readonly verb: string; readonly run: () => void } | null>(null)
  const [childMenu, setChildMenu] = useState<string | null>(null)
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
  const composerColumn = useRef<HTMLDivElement | null>(null)
  const [providerStandsAlone, setProviderStandsAlone] = useState(false)
  useLayoutEffect(() => {
    const drawn = composerColumn.current?.querySelector("[data-composer] [data-provider-control]") != null
    if (drawn === providerStandsAlone) setProviderStandsAlone(!drawn)
  })

  useEffect(() => {
    if (!alive) void controller.seed()
  }, [alive, controller])
  useEffect(() => {
    setAnswered({})
    sending.current = {}
    setSending({})
  }, [model.epoch, sessionId])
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
  const wholeTextOf = (entry: ChatEntry, content: ConversationContentRef | undefined): ChatWholeText | null =>
    content === undefined || !isCut(entry) ? null : async () => {
      const answer = await controller.completeEntry(content)
      if (!answer.complete) return null
      const read = controller.getModel().entries.find(held => held.key === entry.key)
      return read === undefined ? [] : textsOf(read)
    }
  const contentPort = useMemo<ContentPort>(() => ({
    complete: (content) => controller.completeEntry(content),
    open: (content) => setDetail(content),
  }), [controller])
  const viewerClock = useMemo(() => {
    const { timeZone, locale } = Intl.DateTimeFormat().resolvedOptions()
    return { timeZone, locale }
  }, [])
  const sessionRefs = useMemo(() => onOpenSession === undefined ? undefined : chatSessionRefsOf(sessions, onOpenSession), [sessions, onOpenSession])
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

  const insideFloating = useCallback(
    (target: EventTarget | null) => target instanceof Node && (floating.current?.contains(target) ?? false),
    [],
  )
  const closePopover = useCallback(() => {
    setPopover(null)
    setChildMenu(null)
  }, [])
  useDismiss((popover !== null && popover !== "model") || childMenu !== null, insideFloating, closePopover)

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
    if (controller.getModel().epoch !== askedEpoch) return
    markSending(request.requestId, false)
    askFollowThrough.noteAnswered(sessionId)
    setAnswered((held) => ({ ...held, [request.requestId]: { request, letter } }))
  }
  const secretToFollow = pendingAsks.map(askOf).find((candidate) => candidate.secret?.open !== undefined)
  useAskFollowThrough(sessionId, secretToFollow === undefined ? undefined : { requestId: secretToFollow.id, open: secretToFollow.secret?.open }, openExternalHref)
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

  const answeringStatus = ask === undefined ? null : <p className="px-3 text-meta text-muted" role="status">Answering: {ask.message ?? ask.title}. Review your draft, then send.</p>
  const keptDraftStatus = ask !== undefined || awaitingFreeform === null ? null : <div className="px-3 text-meta text-muted" role="status">Your draft is kept. Waiting for an input to review. <LinkButton disabled={freeformAsk !== undefined} onClick={() => setAwaitingFreeform(null)}>Use as message</LinkButton></div>
  const sendsWhileAsked = pendingAsks.length > 0 && draft.trim() !== ""

  const aliveNow = useRef(alive)
  aliveNow.current = alive
  const [attachingSends, setAttachingSends] = useState<readonly AttachingSend[]>([])
  const attaching = useRef<{ sends: readonly AttachingSend[]; readonly deliver: Map<string, (files: readonly TendUploadedFile[]) => void> }>({ sends: [], deliver: new Map() })
  const reviseAttaching = (key: string, revise: (send: AttachingSend) => AttachingSend | null) => {
    const held = attaching.current
    const before = held.sends.find(send => send.key === key)
    if (before === undefined) return
    const next = revise(before)
    const files = next === null ? null : readyFiles(next)
    const deliver = held.deliver.get(key)
    if (next === null || files !== null) {
      held.sends = held.sends.filter(send => send.key !== key)
      held.deliver.delete(key)
    } else held.sends = held.sends.map(send => send.key === key ? next : send)
    setAttachingSends(held.sends)
    if (files !== null) deliver?.(files)
  }
  const watchUpload = (key: string, upload: InFlightUpload) => {
    upload.upload.then(
      file => reviseAttaching(key, send => slotAttached(send, upload.key, file)),
      (error: unknown) => reviseAttaching(key, send => slotFailed(send, upload.key, reasonOf(error, "The upload failed."))),
    )
  }
  const startAttaching = (words: string, taken: ReturnType<typeof take>, deliver: (files: readonly TendUploadedFile[]) => void) => {
    const send = attachingSendOf(mintId(), words, taken.attachments, taken.inFlight)
    attaching.current.sends = [...attaching.current.sends, send]
    attaching.current.deliver.set(send.key, deliver)
    setAttachingSends(attaching.current.sends)
    for (const upload of taken.inFlight) watchUpload(send.key, upload)
  }
  const retryAttaching = (key: string) => {
    const send = attaching.current.sends.find(each => each.key === key)
    if (send === undefined) return
    for (const slot of failedSlots(send)) {
      const again = reupload(slot.file)
      reviseAttaching(key, held => slotRetried(held, slot.key, again.key))
      watchUpload(key, again)
    }
  }
  const restoreWords = (words: string, files: readonly TendUploadedFile[] = []) => {
    const empty = controller.getModel().draft === "" && (editing.current === null || editing.current.text === "")
    if (empty && words !== "") setDraft(words)
    if (empty) setAttachments(held => [...files, ...held])
    else for (const file of files) void client.machineFiles.discard(file).catch(() => {})
  }
  const dismissAttaching = (key: string) => {
    const send = attaching.current.sends.find(each => each.key === key)
    if (send === undefined) return
    reviseAttaching(key, () => null)
    restoreWords(send.words, send.slots.flatMap(slot => slot.kind === "attached" ? [slot.file] : []))
    textarea.current?.focus()
  }

  const send = (mode: "send" | "follow-up") => {
    if (sendingBoardFile.current) return
    const words = draft.trim()
    if (words === "" && attachments.length === 0 && uploading === 0) return
    historyBrowse.current = null
    if (runLocalCommand(words)) {
      setDraft("")
      return
    }
    if ((ask !== undefined || freeformAsk !== undefined) && (attachments.length > 0 || uploading > 0)) {
      toast("This answer accepts text only. Remove the attachments before answering.")
      return
    }
    if (ask !== undefined) {
      const request = model.pendingRequests.find((candidate) => candidate.requestId === ask.id)!
      if (isSending(request.requestId)) return
      setAwaitingFreeform(null)
      setDraft("")
      const response: ConversationAnswer = request.kind === "questions"
        ? { kind: "answers", answers: [{ questionId: request.questions![0]!.id, answer: { kind: "text", text: words } }] }
        : { kind: "text", text: words }
      void answer(request, response, null).catch(() => setDraft((held) => (held === "" ? words : held)))
      return
    }
    if (awaitingFreeform !== null) {
      toast("Your draft is kept. Review the next input before sending, or choose Use as message.")
      return
    }
    if (freeformAsk !== undefined) {
      const request = model.pendingRequests.find((candidate) => candidate.requestId === freeformAsk.id)!
      if (isSending(request.requestId)) return
      setAwaitingFreeform(request.requestId)
      void answer(request, { kind: "text", text: words }, null).catch(() => {
        setAwaitingFreeform(held => held === request.requestId ? null : held)
      })
      return
    }
    let prepared: ReturnType<typeof speakWithBoards> | { spoken: string; remember: () => void; delta: null }
    let delivery: ReturnType<typeof boardDeltaDelivery> | { readonly kind: "upload"; readonly spoken: string; readonly upload: TendMachineFileUpload }
    try {
      const wordsWithBlock = mode === "follow-up" ? words : withPromptBlock(words, attach?.() ?? null)
      prepared = mode === "follow-up"
        ? { spoken: words, remember: () => {}, delta: null }
        : speakWithBoards(boardsSeen, sessionId, session.conversation?.boards, wordsWithBlock)
      delivery = prepared.delta === null
        ? { kind: "inline", spoken: prepared.spoken }
        : boardDeltaDelivery(wordsWithBlock, prepared.delta)
      if (delivery.kind === "inline" && isLongMessage(delivery.spoken)) {
        const folded = longMessageFile(delivery.spoken, mintId())
        delivery = { kind: "upload", spoken: folded.message, upload: folded.upload }
      }
    } catch (error) {
      toastFailure(error, "The Board state could not be prepared. Your draft is kept.")
      return
    }
    const submit = (spoken: string, recall: string, files: readonly TendUploadedFile[]) => {
      const edit = editing.current
      if (edit !== null) {
        if (edit.accepted) void controller.prompt(spoken, recall, files.length === 0 ? undefined : [...files]).then(prepared.remember, () => {})
        else { edit.queued.push({ message: spoken, recall, files }); prepared.remember() }
        edit.text = ""
        edit.changed = true
        if (edit.accepted) controller.draft("")
        setAttachments([])
        editing.publish()
        return true
      }
      if (controller.getModel().draftVersion !== model.draftVersion) return false
      if (!alive) {
        setDraft("")
        setAttachments([])
        textarea.current?.focus()
        void controller.prompt(spoken, recall, files.length > 0 ? [...files] : undefined, { wakes: true }).then(prepared.remember, () => {})
        return true
      }
      const sending = controller.submit({
        draftVersion: model.draftVersion,
        message: spoken,
        attachments: files,
        recall,
        delivery: mode === "send" ? "steer" : "queue",
      })
      if (sending === null) return false
      if (mode === "send") for (const request of pendingAsks) void answer(request, { kind: "cancelled" }, null).catch(() => {})
      setSlashIndex(0)
      setAttachments([])
      textarea.current?.focus()
      void sending.then(prepared.remember, () => {})
      return true
    }
    const submitLater = (spoken: string, recall: string, files: readonly TendUploadedFile[]) => {
      const edit = editing.current
      if (edit !== null && !edit.accepted) {
        edit.queued.push({ message: spoken, recall, files })
        prepared.remember()
        editing.publish()
        return true
      }
      const delivers = mode === "send" ? "steer" : "queue"
      void controller.prompt(spoken, recall, files.length === 0 ? undefined : [...files], { wakes: !aliveNow.current, delivery: delivers }).then(prepared.remember, () => {})
      return true
    }
    const filed = delivery.kind === "file" || delivery.kind === "upload" ? delivery : null
    if (filed !== null && attachments.length + uploading >= MAX_ATTACHED_FILES) {
      toast(`${filed.kind === "file" ? "The Board changes need" : "This message needs"} a file, but this prompt already has eight attachments. Remove one and try again.`)
      return
    }
    const sendWith = (files: readonly TendUploadedFile[], later: boolean) => {
      if (filed === null) {
        if (later) submitLater(delivery.spoken, words, files)
        else submit(delivery.spoken, words, files)
        return
      }
      const what = filed.kind === "file" ? "the Board file" : "this message"
      sendingBoardFile.current = true
      void (async () => {
        let uploaded: TendUploadedFile | undefined
        try {
          const read = filed.kind === "file" ? uploadFromFile(filed.file, filed.note) : { upload: filed.upload }
          if ("refusal" in read) throw new Error(read.refusal)
          uploaded = await client.machineFiles.upload(session.machine, read.upload)
          if (!later && (currentAttachments.current.length !== files.length ||
            currentAttachments.current.some((file, index) => file.id !== files[index]?.id || file.machine !== files[index]?.machine))) {
            void client.machineFiles.discard(uploaded).catch(() => {})
            toast(`Attachments changed while ${what} was uploading. Send again with the current files.`)
            return
          }
          const recall = filed.kind === "file" ? words : filed.spoken
          if (later) submitLater(filed.spoken, recall, [...files, uploaded])
          else if (!submit(filed.spoken, recall, [...files, uploaded])) {
            void client.machineFiles.discard(uploaded).catch(() => {})
            toast(`Your draft changed while ${what} was attaching. Send again to include the current draft.`)
          }
        } catch (error) {
          if (uploaded !== undefined) void client.machineFiles.discard(uploaded).catch(() => {})
          if (later) restoreWords(words)
          toastFailure(error, `Tend could not attach ${filed.kind === "file" ? "the Board changes" : "this message"}.`)
        } finally {
          sendingBoardFile.current = false
        }
      })()
    }
    if (uploading > 0) {
      const taken = take()
      setDraft("")
      if (mode === "send") for (const request of pendingAsks) void answer(request, { kind: "cancelled" }, null).catch(() => {})
      setSlashIndex(0)
      textarea.current?.focus()
      startAttaching(words, taken, files => { if (words !== "" || files.length > 0) sendWith(files, true) })
      return
    }
    try {
      sendWith(attachments, false)
    } catch (error) {
      toastFailure(error, "The message could not be submitted.")
    }
  }
  const forkChoices = useMemo(
    () => [...model.forkMessages].reverse().map((choice) => ({ ...choice, label: choice.words || choice.text })),
    [model.forkMessages],
  )
  const forkAt = (entryId: string) => {
    if (editing.current !== null) return
    if (busy || model.pendingRequests.length > 0) {
      toast("Edit after the current run settles.")
      return
    }
    const selected = authoritativeModel.entries.find(entry => entry.kind === "user" && entry.entryId === entryId)
    if (selected?.kind !== "user") return
    if (isCut(selected)) { toast("Load the full message before editing it."); return }
    const edit: MessageEdit = { entryId, epoch: authoritativeModel.epoch, text: selected.text, changed: false, accepted: false, queued: [] }
    editing.current = edit
    setFork(null)
    editIntents.controls.run("edit", "rewind", edit)
    textarea.current?.focus()
  }
  const runLocalCommand = (words: string): boolean => {
    if (words === "/fork") {
      if (busy) toast("Edit after the current run settles.")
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
      openLevel()
      return true
    }
    return false
  }

  const levels = palette.levels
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
    void client.composer.recent(modelOfValue(choice.value)).catch(() => {})
    return controller.configure({ setting: "model", value: choice.value })
  }
  const defaultKey = station.defaults?.model === undefined ? null : modelValueOf(station.defaults.model)
  const setDefault = (choice: ModelChoice | null) =>
    void client
      .configureStationDefaults(station.id, stationDefaultChange(station.agent, choice))
      .catch((error: unknown) => toastFailure(error, String(error)))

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
  const mention = slashQuery === null ? mentionQueryOf(draft, Math.min(caret ?? draft.length, draft.length)) : null
  const mentionKey = mention === null ? null : `${mention.start}:${mention.query}`
  const mentionRows = useMemo(() => (mention === null ? [] : mentionRowsOf(sessions.values(), mention.query, sessionId)), [mentionKey, sessions, sessionId])
  const mentionOpen = mention !== null && mentionRows.length > 0 && mentionDismissed !== mentionKey
  const selectedMention = Math.min(mentionIndex, Math.max(0, mentionRows.length - 1))
  const completeWith = (callsign: string) => {
    if (mention === null) return
    const completed = completeMention(draft, mention, callsign)
    setDraft(completed.draft)
    setCaret(completed.caret)
    setMentionIndex(0)
    requestAnimationFrame(() => textarea.current?.setSelectionRange(completed.caret, completed.caret))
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
    if (mentionOpen) {
      const count = mentionRows.length
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault()
        setMentionIndex((selectedMention + (event.key === "ArrowDown" ? 1 : count - 1)) % count)
        return
      }
      if (event.key === "Tab" || event.key === "Enter") {
        event.preventDefault()
        const chosen = mentionRows[selectedMention]
        if (chosen !== undefined) completeWith(chosen.callsign)
        return
      }
      if (event.key === "Escape") {
        event.preventDefault()
        setMentionDismissed(mentionKey)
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
        caretAtStart: isCaretCollapsed && field.selectionStart === 0,
        caretAtEnd: isCaretCollapsed && field.selectionEnd === draft.length,
      },
    )
    if (command?.kind === "history") {
      const recalled = historyStep(model.sent, historyBrowse.current, draft, command.delta)
      if (recalled === null) return
      event.preventDefault()
      historyBrowse.current = recalled.browse
      recalledCaret.current = command.delta === -1 ? "start" : "end"
      setDraft(recalled.draft)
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

  const { boundary, start: windowStart, shown: loadedWindow } = windowOf(model.entries, reveal)
  const start = model.history && pinned.current ? Math.max(windowStart, model.entries.length - PAGE * 2) : windowStart
  const shown = model.history ? model.entries.slice(start, start + PAGE * 2) : loadedWindow
  const turnTimes = turnTimesOf(model.entries)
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
  const chatHidden = drawer !== undefined && !drawer.open

  const children = useMemo(() => childrenOf(station.presentation, sessionId, sessions, stamp), [station.presentation, sessionId, sessions, stamp])
  const childMenuItems = (child: SubagentFacts): readonly MenuItem[] => {
    const childId = child.sessionId
    const verb = (run: (id: string) => Promise<unknown>) => () => {
      closePopover()
      if (childId !== null) void run(childId).catch((error: unknown) => toastFailure(error, "Tend refused"))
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
    ]
  }
  const childCard = (child: SubagentFacts): ReactNode => {
    const childId = child.sessionId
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

  const deckStands = children.length > 0 && !chatHidden
  const deckNodes = (): readonly ReactNode[] => {
    if (deck === undefined) return deckStands ? [workersDeck()] : []
    return deck === null ? [] : [deck]
  }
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

  const identity = { sessionId, epoch: model.epoch }
  const activityFacts = { ...identity, ...(model.busy === null ? { status: "running" as const } : { status: "busy" as const, word: model.busy }) }
  const leaf = !machineAway && (busy || hasWordsOnTheWay) ? <ConversationPart component={parts.Activity} facts={activityFacts} fallback={<DefaultConversationActivity {...activityFacts} />} label="activity" /> : null

  const strip = (...nodes: readonly ReactNode[]): ReactNode => <div className={cx("pt-2 @container", phone && "px-4")}>
    {nodes.length === 1 ? nodes[0] : <div data-strip-row="" className="grid items-start gap-x-3 @xl:grid-cols-2">{nodes.map((node, index) => <div key={index} className="min-w-0">{node}</div>)}</div>}
  </div>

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

  const fresh = freshModels?.sessionId === sessionId && freshModels.epoch === model.epoch ? freshModels : null
  const models = fresh?.rows ?? (alive ? palette.models : [])
  const catalog = fresh?.catalog ?? null
  const catalogNote = catalog === null ? undefined : `Catalog updated ${catalog.updatedAt.slice(0, 16).replace("T", " ")} UTC${catalog.stale || failedModelRead === sessionId || stamp - Date.parse(catalog.updatedAt) >= 60 * 60_000 ? " · may be stale" : ""}`
  const recentKeys = (recents ?? []).map(modelValueOf)
  const recentsKey = recentKeys.join("\n")
  const modelRows = useMemo(() => {
    const byKey = new Map(models.map((choice) => [modelKey(choice), choice]))
    const recent = recentKeys.map((key) => byKey.get(key)).filter((choice): choice is ModelChoice => choice !== undefined)
    const rest = models.filter((choice) => !recentKeys.includes(modelKey(choice)))
    return [...recent, ...rest]
  }, [models, recentsKey])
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
  } else if (mentionOpen) {
    float = (
      <div role="listbox" aria-label="Sessions" className="rounded-menu bg-surface p-1 shadow-pop">
        {mentionRows.map((candidate, index) => (
          <PaletteRow
            key={candidate.id}
            icon="users"
            label={`@${candidate.callsign}`}
            {...(candidate.displayName.length === 0 ? {} : { sub: candidate.displayName })}
            selected={index === selectedMention}
            onSelect={() => completeWith(candidate.callsign)}
            onHover={() => setMentionIndex(index)}
          />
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
        {

}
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
    void client.sessions.revive(sessionId, "continue").catch((error: unknown) => {
      setWaking(false)
      toastFailure(error, "Tend could not revive this session.")
    })
  }
  useEffect(() => {
    if (alive) setWaking(false)
  }, [alive])

  const drawerDrag = useRef<number | null>(null)
  const drawerDragged = useRef(false)
  const seenEntries = useRef(model.entries.length)
  if (drawer === undefined || drawer.open || seenEntries.current === 0) seenEntries.current = model.entries.length
  const unseen = Math.max(0, model.entries.length - seenEntries.current)
  const lost = model.exit !== null && alive || model.connection === "lost" || model.connection === "over"
  const loading = !machineAway && !model.hasSynced && !lost && model.entries.length === 0 && model.live === null
  const needsYou = pendingAsks.length > 0
  const mailAims = useMailAims()
  const mailAim = useMailAim(sessionId)
  useLayoutEffect(() => {
    if (mailAim === null || loading) return
    const letter = scroller.current?.querySelector<HTMLElement>(`[data-mail-revision="${mailAim}"]`)
    if (letter) {
      pinned.current = false
      letter.scrollIntoView({ block: "center" })
      mailAims.settle(sessionId, mailAim)
    } else if (start > 0) setReveal({ boundary, count: model.entries.length })
    else if (model.history?.before) {
      if (!model.history.loading) void loadHistory("older")
    } else mailAims.settle(sessionId, mailAim)
  }, [mailAim, mailAims, loading, model.entries, model.history, start])
  const asks: readonly ConversationAskRequest[] = [
    ...model.pendingRequests,
    ...Object.values(answered)
      .map((receipt) => receipt.request)
      .filter((request) => !model.pendingRequests.some((pending) => pending.requestId === request.requestId))
      .filter((request) => askOf(request).cards.length > 0),
  ]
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
      if (entry.tools.some((tool) => !tool.done)) return entry.key
    }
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

  const glance = session.conversation
  const shownModel = shortModel(model.modelName ?? glance?.model ?? "")
  const shownLevel = model.effort ?? glance?.thinkingLevel ?? ""
  const loadPrograms = useCallback((signal: AbortSignal) => controller.programs(signal), [controller])
  const loadProgramCatalog = useCallback((program: string, signal: AbortSignal) =>
    client.chat.agentInfo === undefined
      ? Promise.resolve({ status: "unavailable", sourceProgram: program, models: { models: [] } })
      : client.chat.agentInfo(sessionId, program, signal), [client.chat.agentInfo, sessionId])
  const pinnableLadders = async (): Promise<readonly string[]> => {
    const { hosts } = await client.agents.policy()
    const host = hosts.find(each => each.machine === session.machine) ?? hosts.find(each => each.local)
    return host?.stations.find(row => row.stationId === station.id)?.pinnable ?? []
  }
  const pin = glance === undefined ? null : (
    <PinControl
      key={`pin-${sessionId}`}
      pinned={glance.pinned?.ladder}
      loadLadders={pinnableLadders}
      onPin={ladder => client.sessions.pin(sessionId, ladder)}
      onUnpin={() => client.sessions.unpin(sessionId)}
    />
  )
  const picker = glance === undefined ? undefined : (
    <CombinedModelPicker
      key={sessionId}
      sessionId={sessionId}
      intentScope={client}
      holdInputs={controller.holdInputs}
      retryTimers={timers}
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
      {...(!alive ? { emptyMessage: client.chat.agentInfo === undefined ? "Model catalog unavailable" : failedModelRead === sessionId ? "Model catalog unavailable; retry shortly" : "Loading models…" } : {})}
      {...(modelLabel === undefined ? {} : { modelLabel })}
    />
  )
  const provider = picker === undefined ? undefined : <>{picker}{pin}</>
  const providerLine = provider === undefined || !providerStandsAlone ? null : (
    <div className={cx("flex h-[34px] items-center px-1", phone && "px-3")} data-provider-line="">{provider}</div>
  )
  const footerFacts: ConversationFooterProps = {
    ...identity, phone, bare: drawer !== undefined,
    model: shownModel,
    modelInProvider: provider !== undefined,
    level: shownLevel, facts,
    ...(provider === undefined ? {} : { provider }),
    modelValue: model.modelValue, effort: model.effort,
    chips: model.chips, statusLine: model.statusLine,
    usage: model.limit === null ? null : { limit: model.limit, now: stamp, zone },
    ...(modelLabel === undefined ? {} : { modelLabel }), ...(levelLabel === undefined ? {} : { levelLabel }),
    modelOpen: popover === "model", levelOpen: popover === "level",
    onModel: () => setPopover(held => held === "model" ? null : "model"),
    onLevel: openLevel,
  }
  const visibleDetails = model.details?.filter(item => item.field !== "widgets")
  const deferredWidgets = model.details?.find(item => item.field === "widgets")?.content
  const widgets = (placement: "aboveEditor" | "belowEditor") => <ConversationWidgets
    widgets={model.widgets ?? []} placement={placement} component={parts.Widget} {...identity}
    deferred={deferredWidgets} onOpen={setDetail}
  />
  const upperNodes = [
    ...(hasConversationWidgets(model.widgets ?? [], "aboveEditor", deferredWidgets) ? [widgets("aboveEditor")] : []),
    ...deckNodes(),
  ]
  const upperStrip = upperNodes.length === 0 ? null : strip(...upperNodes)

  return (
    <ChatSessionRefsProvider value={sessionRefs}>
    <ChatLinkMachineProvider value={linkMachine}>
    {
}
    <ChatLinkNoticeProvider value={toast}>
    <ChatToastProvider value={toast}>
    <div
      className={cx("relative flex min-h-0 min-w-0 flex-1 flex-col", className)}
      data-session-surface={sessionId}
      data-running={running ? "" : undefined}
      {...dropHandlers}
      onKeyDown={(event) => {
        if (event.key === "Escape" && stoppable && !event.defaultPrevented) {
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
      {lost && (model.exit !== null || model.connection === "over" || !machineAway) ? (
        <Banner tone="lost" {...(model.connection === "lost" ? { onRetry: () => void client.retry().catch((error: unknown) => toastFailure(error, "Tend could not reconnect")) } : {})}>
          {model.exit !== null
            ? `The agent exited (${model.exit.code ?? "?"}) ${(model.exit.reason ?? "").slice(-200)}`
            : model.connection === "over"
              ? "This conversation left the board"
              : "The connection dropped — reconnecting"}
        </Banner>
      ) : null}
      {away === null ? null : (
        <MachineAwayBanner away={away} machine={shortMachine(session.machine)} onFailure={(error) => toastFailure(error, "Tend could not reach the machine")} />
      )}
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
      {

}
      {head === undefined ? null : <ConversationHead hidden={chatHidden}>{head}</ConversationHead>}
      <ContentContext.Provider value={contentPort}>
      <AnnotationContext.Provider key={sessionId} value={annotationPort}>
      <ToolPresentationContext.Provider value={{ ...identity, component: parts.ToolBody, heading: parts.ToolHeading, row: parts.Tool }}>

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
        {

}
        <AimedMailContext.Provider value={mailAim}>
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
          {
}
          {[
            ...shown.flatMap((entry) => [
              <div key={entry.key} data-entry-key={entry.key} data-turn={entry.kind === "assistant" ? "agent" : undefined}>
                {turnTimes.has(entry.key) ? <TurnTime at={turnTimes.get(entry.key)!} words={turnTimeWords(turnTimes.get(entry.key)!, stamp, viewerClock)} side={entry.kind === "user" ? "end" : "start"} /> : null}
                <ChatWholeTextProvider value={wholeTextOf(entry, model.contentRefs?.[entry.key])}>
                  <Entry entry={entry} onRetry={retryDelivery} onDelete={deleteFailedDelivery} {...(asksUnder.has(entry.key) ? { hostsAsk: true } : {})} {...(busy || !model.synced ? {} : { onFork: forkAt })} />
                </ChatWholeTextProvider>
                {

}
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
          {session.conversation?.waitingForAgent !== undefined ? <p className="my-3 text-meta" role="status">Waiting for an agent: {freeAgainWords(session.conversation.waitingForAgent, stamp, zone)}</p> : null}
          {session.conversation?.interruptedTurn !== undefined ? <p className="my-3 text-meta" role="status">Tend stopped during this turn. The agent picks it up when it is back, or answers you first if you write.</p> : null}
          {model.live !== null ? <LiveTailRows live={model.live} /> : null}
          {asksLoose.map(askNode)}
          { }
          {model.queued.map((queued) => (
            <QueuedRow key={queued.key} queued={queued} onRetry={retryDelivery} onDelete={deleteFailedDelivery} {...(model.steers ? { onSteer: steerQueued } : {})} />
          ))}
          {attachingSends.map((send) => (
            <AttachingRow key={send.key} send={send} onRetry={retryAttaching} onSendWithout={key => reviseAttaching(key, withoutFailed)} onDelete={dismissAttaching} />
          ))}
        </div>
        </AimedMailContext.Provider>
      </div>
      </ToolPresentationContext.Provider>
      </AnnotationContext.Provider>
      </ContentContext.Provider>
      {!alive && !hasWordsOnTheWay && session.conversation?.released !== true ? (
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
          {
}
          <div ref={composerColumn} className={cx("flex-none", !phone && "px-5")} data-composer-column="">
          <div className={phone ? "" : "mx-auto w-full max-w-[800px]"}>
          {composerLead === undefined ? null : <div className={phone ? "px-3" : ""} data-composer-lead="">{composerLead}</div>}
          {stopState.busy ? <p role="status" className="m-0 px-3 text-meta text-muted">Stopping…</p> : null}
          {!stopState.busy && isStillStopping ? <p role="status" className="m-0 px-3 text-meta text-muted">Still stopping…</p> : null}
          {editState.busy ? <p role="status" className="m-0 px-3 text-meta text-muted">Restoring earlier message…</p> : null}
          {editState.failure ? <p role="status" className="m-0 px-3 text-meta text-red">{editState.failure}</p> : null}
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
          {answeringStatus}
          {keptDraftStatus}
          {editing.restorable === null ? null : <div className="flex items-center gap-2 px-3 text-meta text-muted" role="status"><span className="min-w-0 truncate">Taken back: “{editing.restorable.words}”</span><LinkButton onClick={restoreRecalled}>Restore</LinkButton></div>}
          {isLongMessage(draft.trim()) ? <p className="px-3 text-meta text-muted" role="status">This will be sent as an attachment.</p> : null}
          {providerLine}
          {controlsDeferred ? <div className="py-3 text-meta" role="status">Conversation controls are unavailable while their full data is deferred.{stoppable ? <LinkButton className="ml-3" onClick={abortRun}>Stop</LinkButton> : null}</div> : <Composer
            footer={<ConversationPart component={parts.Footer} facts={footerFacts} fallback={<DefaultConversationFooter {...footerFacts} />} label="footer" />}
            padding="pb-[6px] pt-2"
            phone={phone}
            bare={drawer !== undefined}
            textareaRef={textarea}
            placeholder={placeholderOf({ needsYou })}
            value={draft}
            onChange={(next) => {
              setDraft(next)
              setCaret(textarea.current?.selectionStart ?? next.length)
              setSlashIndex(0)
            }}
            model={shownModel}
            modelInProvider={provider !== undefined}
            level={shownLevel}
            {...(provider === undefined ? {} : { provider })}
            {...(modelLabel === undefined ? {} : { modelLabel })}
            {...(levelLabel === undefined ? {} : { levelLabel })}
            running={stoppable}
            facts={facts}
            above={drawer === undefined ? selectionChip : null}
            chips={
              <>
              {sendsWhileAsked ? <Press kind="primary" size="sm" icon="send" label="Send" onClick={() => send("send")}>Send</Press> : null}
              <ComposerChips
                attachments={attachments}
                uploading={uploading}
                stash={stash}
                onDiscard={discard}
                onRestore={(index) => {
                  const next = stashRestore(draft, stash, index)
                  setDraft(next.draft)
                  setStash(next.stash)
                }}
                onForget={(index) => setStash(stash.filter((_, at) => at !== index))}
              />
              </>
            }
            float={float}
            modelOpen={popover === "model"}
            levelOpen={popover === "level"}
            onSend={() => send("send")}
            onFollowUp={() => send("follow-up")}
            onStop={abortRun}
            {...(canContinue ? { onContinue: continueRun, continuing } : {})}
            onAttach={() => fileInput.current?.click()}
            onModel={() => setPopover((held) => (held === "model" ? null : "model"))}
            onLevel={openLevel}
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
        <Toast key={entry.id} tone={entry.tone} standsMs={TOAST_MS}>{entry.text}</Toast>
      ))}
    </div>
    </ChatToastProvider>
    </ChatLinkNoticeProvider>
    </ChatLinkMachineProvider>
    </ChatSessionRefsProvider>
  )
}



function ComposerChips({
  attachments,
  uploading,
  stash,
  onDiscard,
  onRestore,
  onForget,
}: {
  readonly attachments: readonly TendUploadedFile[]
  readonly uploading: number
  readonly stash: readonly string[]
  readonly onDiscard: (file: TendUploadedFile) => void
  readonly onRestore: (index: number) => void
  readonly onForget: (index: number) => void
}) {
  if (attachments.length === 0 && stash.length === 0 && uploading === 0) return null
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
      {uploading > 0 ? <Chip>attaching…</Chip> : null}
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

function ConversationHead({ hidden, children }: { readonly hidden: boolean; readonly children: ReactNode }) {
  const [isOpen, setOpen] = useState(true)
  return (
    <div className={cx("relative flex-none", hidden && "hidden")} data-conversation-head="">
      {isOpen ? children : null}
      <div className="relative flex h-5 items-center justify-center">
        {isOpen ? null : <span aria-hidden="true" className="absolute inset-x-4 top-1/2 h-px bg-line" />}
        <button
          type="button"
          aria-expanded={isOpen}
          aria-label={isOpen ? "Hide the details above the chat" : "Show the details above the chat"}
          title={isOpen ? "Hide details" : "Show details"}
          className="relative inline-flex h-5 items-center gap-1 rounded-full border border-line bg-surface px-2 text-meta leading-none text-muted hover:border-line-strong hover:text-ink"
          onClick={() => { setOpen(!isOpen) }}>
          <Icon name="chevron_d" size={11} className={cx(isOpen && "rotate-180")} />
          {isOpen ? null : <span>Details</span>}
        </button>
      </div>
    </div>
  )
}
