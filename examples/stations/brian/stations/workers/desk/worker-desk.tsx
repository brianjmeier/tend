
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type ComponentType } from "react"

import {
  Banner,
  Chip,
  EmptyState,
  FOCUS_RING,
  FileEditor,
  Icon,
  IconButton,
  Menu,
  PageHeader,
  Press,
  RegionRow,
  StateDot,
  StateWord,
  cx,
  refusalOf,
  sessionOfKey,
  useDismiss,
  useNonceRequest,
  useScreen,
  useMintId,
  type DeskProps,
  type ConversationToolBodyProps,
  type DeskRegion,
  type DraftStore,
  carryCard,
  type CarriedCard,
  type FileEditorCue,
  type FileEditorResource,
  type FileEditorStatus,
  type FileEditorShare,
  type MenuItem,
} from "tend/kit"

import { opt } from "../lib/decode"
import { decodeReadAnswer } from "./desk-answers"
import { fileBlockOf, provenanceWords, type DeskAttachment } from "./desk-attachment"
import { DeskCueContext, DeskCueToolBody } from "./desk-cue-renderer"
import { decodeGrepAnswer, decodeSymbolsAnswer } from "./desk-answers"
import { FileDoor } from "./desk-file-door"
import { FileTree, useListings } from "./desk-file-tree"
import { labelOnBranch, useFileIndex, useTreeStatus } from "./desk-tree-status"
import { cueResource, draftStoreFor, resourceKey, sameResource, transportFor, type HistoricalReads } from "./desk-transport"

import { baseName, rangeWords, type DeskFiles, type DeskRange, type DeskReveal, type FileCueReceipt, type FilesGrepAnswer, type FilesSymbolsAnswer } from "../lib/desk-types"

import { FIRST_DESK, openInArrangement, settleFile, type DeskArrangement, type DeskCapacity } from "../lib/desk-arrangement"
import { isLeadSession } from "../lib/lead-slot"
import { LEAD_REF } from "../lead-ref"
import { listenForCompose } from "./desk-compose-key"
import { useDeskStanding, type Standing } from "../lib/desk-standing"

import { ROW_WORD, sessionLife } from "./worker-life"

export { decodeCompleteAnswer, decodeListAnswer, decodeReadAnswer, decodeSaveAnswer } from "./desk-answers"
export { fileBlockOf, type DeskAttachment } from "./desk-attachment"

type Props = DeskProps<unknown, unknown>
export type DeskSession = Props["sessions"][number]

export type WorkerDeskProps = Props & {
  readonly toolBody?: ComponentType<ConversationToolBodyProps>
  readonly files: Readonly<Record<string, DeskFiles>>
  readonly reveal: Readonly<Record<string, DeskReveal>>
  readonly treeMoved?: Readonly<Record<string, string>>
  readonly crumb?: (session: DeskSession, label: string | undefined) => string
  readonly head?: (session: DeskSession) => ReactNode
  readonly drafts?: DraftStore
  readonly arrangement?: DeskArrangement
  readonly onArrangement?: (arrangement: DeskArrangement) => void
}

export { cueChip } from "../lib/desk-types"


export const titleOf = (session: DeskSession): string => (session.displayName.length > 0 ? session.displayName : session.id)

const isNotOnDisk = (message: string | undefined): boolean => /ENOENT|no such file/i.test(message ?? "")
const isInside = (selector: string) => (target: EventTarget | null): boolean => target instanceof Element && target.closest(selector) !== null
const insideFileMenu = isInside("[data-desk-file-menu], [data-desk-file-menu-trigger]")
const insideDoors = isInside("[data-desk-doors]")

const BOARD_DOOR: Readonly<Record<Standing | "unavailable" | "waiting", { readonly state: "unavailable" | "absent" | "waiting" | "tucked" | "open"; readonly label: string; readonly row: string }>> = {
  unavailable: { state: "unavailable", label: "No whiteboard here: the shell lent this desk none", row: "Board" },
  closed: { state: "absent", label: "Open the board · B", row: "Board" },
  waiting: { state: "waiting", label: "Open the board · B — a drawing is waiting", row: "Board (a drawing is waiting)" },
  tucked: { state: "tucked", label: "Bring the board back · B", row: "Board (on the rail)" },
  standing: { state: "open", label: "Tuck the board · B", row: "Board" },
}

const cueOfReceipt = (receipt: FileCueReceipt): DeskReveal => ({ root: receipt.target.root, path: receipt.target.path, at: receipt.at, by: "agent", ...opt("range", receipt.target.range) })
const BUFFER_NOT_AS_CUED = "The open buffer does not match this historical cue. Keep or discard your edits before returning."


const LEAD_FIRST = openInArrangement(FIRST_DESK, "board")
const REGION_MIN = { files: 560, board: 560, chat: 280 } as const
const REGION_MIN_BLOCK = { files: 260, board: 240, chat: 220 } as const

const foundWords = (found: { readonly matches: number; readonly index: number } | null): string => {
  if (found === null) return ""
  return found.matches === 0 ? "No matches" : `${found.index} of ${found.matches}`
}

type FilesStatus = { readonly text: string; readonly amber: boolean }
const said = (text: string, amber = false): FilesStatus => ({ text, amber })
const openedFromCue = (path: string): FilesStatus => said(`Opened ${baseName(path)} from the cue.`)

export const NO_FILES = "This Worker has no Files to pair on."

export function WorkerDesk(props: WorkerDeskProps) {
  const staged = sessionOfKey(props.staged) ?? props.staged
  const session = props.sessions.find((candidate) => candidate.id === staged)
  if (session === undefined) {
    return (
      <EmptyState icon="file" verb={<Press kind="quiet" size="sm" onClick={props.stage.close}>Close desk</Press>}>
        This session is no longer on the board
      </EmptyState>
    )
  }
  return <SessionDesk key={session.id} {...props} session={session} />
}

function SessionDesk({
  files: allFiles,
  reveal: allReveals,
  treeMoved: allTreeMoved,
  crumb,
  head,
  arrangement: givenArrangement,
  onArrangement,
  rememberDesk,
  renameSession,
  active,
  boardRequest,
  frame,
  dispatch,
  stage,
  Conversation,
  Boards,
  session,
  drafts,
  toolBody,
}: WorkerDeskProps & { readonly session: DeskSession }) {
  const files = allFiles[session.id]
  const root = files?.root ?? null
  const rootLabel = files?.label ?? ""

  const screen = useScreen()
  const phone = screen.kind === "phone"
  const touch = screen.touch
  const tablet = screen.kind === "tablet"
  const [composeFocus, setComposeFocus] = useState(false)
  const [editingName, setEditingName] = useState(false)
  const [nextName, setNextName] = useState("")
  const [renamePending, setRenamePending] = useState(false)
  const [renameError, setRenameError] = useState<string | null>(null)
  const beginRename = () => {
    setNextName(titleOf(session))
    setRenameError(null)
    setEditingName(true)
  }
  const saveName = () => {
    const name = nextName.trim()
    if (renamePending || name.length === 0) return
    if (name === titleOf(session)) {
      setEditingName(false)
      return
    }
    if (renameSession === undefined) return
    setRenamePending(true)
    setRenameError(null)
    void renameSession(session.id, name).then(
      () => setEditingName(false),
      (error: unknown) => setRenameError(refusalOf(error)),
    ).finally(() => setRenamePending(false))
  }
  const dispatchRef = useRef(dispatch)
  dispatchRef.current = dispatch
  const mintId = useMintId()
  const [editorId] = useState(() => `pair:${session.id}:${mintId()}`)
  const [store] = useState(() => drafts ?? draftStoreFor())
  const lsp = files !== undefined && files.lsp.kind === "on"
  const wire = useRef(0)
  const history = useRef<HistoricalReads>({ pending: null, revisions: new Map() })
  const returnSerial = useRef(0)
  const transport = useMemo(() => transportFor(session.id, editorId, lsp, dispatchRef, wire, history.current), [session.id, editorId, lsp])

  const capacity: DeskCapacity = {
    chat: true,
    files: true,
    board: Boards === undefined ? "the shell lent this desk no whiteboard." : true,
  }
  const standing = useDeskStanding({
    remembered: session.desk,
    first: isLeadSession(session, LEAD_REF) ? LEAD_FIRST : FIRST_DESK,
    revision: session.conversation?.revision ?? 0,
    capacity,
    given: givenArrangement,
    onArrangement,
    rememberDesk: rememberDesk === undefined ? undefined : (bytes) => rememberDesk(session.id, bytes),
    tablet,
  })
  const { restored, desk, opened, regions, settle, arrange, standingOf, chatActivity } = standing
  const [restorationNotes, setRestorationNotes] = useState<readonly string[]>(() =>
    restored.arrangement.file !== undefined && root === null
      ? [...restored.dropped, `The file you left open could not be reopened — ${NO_FILES}`]
      : restored.dropped,
  )
  const [treeOpen, setTreeOpen] = useState(() => !phone)

  const [requested, setRequested] = useState<FileEditorResource | null>(() =>
    restored.arrangement.file === undefined || root === null
      ? null
      :



        { machine: session.machine, root, path: restored.arrangement.file },
  )
  const [shown, setShown] = useState<FileEditorResource | null>(null)
  const [failed, setFailed] = useState<FileEditorResource | null>(null)
  const [retry, setRetry] = useState(0)
  const unread = (which: FileEditorResource): boolean => failed !== null && sameResource(failed, which)

  const [attachment, setAttachment] = useState<DeskAttachment | null>(null)
  const attachmentRef = useRef(attachment)
  attachmentRef.current = attachment
  const attach = useCallback((): string | null => (attachmentRef.current === null ? null : fileBlockOf(session.id, attachmentRef.current)), [session.id])
  const headNode = head?.(session)

  const [reveal, setReveal] = useState<{ resource: FileEditorResource; range: DeskRange; whole?: boolean; nonce: number } | undefined>(undefined)
  const revealSerial = useRef(0)
  const [filesStatus, setFilesStatus] = useState<FilesStatus | null>(null)
  const [cueSeen, setCueSeen] = useState<string | null>(null)
  const cue = allReveals[session.id]
  const cueShown = cue !== undefined && cue.at !== cueSeen ? cue : undefined
  const foldCue = () => {
    if (cueShown !== undefined) setCueSeen(cueShown.at)
  }
  const cueMark: FileEditorCue | undefined =
    cueShown === undefined || cueShown.range === undefined || shown === null || shown.path !== cueShown.path || shown.root !== cueShown.root
      ? undefined
      : {
          range: { start: cueShown.range.start, end: cueShown.range.end },
          ...opt("note", cueShown.note),
          by: cueShown.by,
          nonce: cueShown.at,
        }
  const cueOpening = useRef<string | null>(null)

  const [query, setQuery] = useState("")
  const [findOpen, setFindOpen] = useState(false)
  const [prose, setProse] = useState(false)
  const markdownShown = shown !== null && /\.(md|markdown|mdx)$/i.test(shown.path)
  const [fileMenu, setFileMenu] = useState(false)
  const closeFileMenu = useCallback(() => setFileMenu(false), [])
  useDismiss(fileMenu, insideFileMenu, closeFileMenu)
  const [find, nextFind] = useNonceRequest<{ query: string }>()
  const [found, setFound] = useState<{ matches: number; index: number } | null>(null)

  const [missing, setMissing] = useState<ReadonlySet<string>>(() => new Set<string>())
  const reachOf = (source: { readonly machine: string; readonly root: string; readonly path: string }): "here" | "away" | "gone" => {
    if (source.machine !== session.machine) return "away"
    return missing.has(resourceKey(source)) ? "gone" : "here"
  }

  const openFile = (next: FileEditorResource) => {
    returnSerial.current++
    history.current.pending = null
    if (requested !== null && sameResource(requested, next)) {
      if (!unread(next)) return
      setFailed(null)
      setRetry((held) => held + 1)
      setFilesStatus(null)
      return
    }
    setRequested(next)
    setFilesStatus(null)
  }

  const onOpened = ({ resource, outcome }: { readonly resource: FileEditorResource; readonly outcome: { readonly kind: "opened" | "failed" | "refused"; readonly reason?: string; readonly message?: string } }) => {
    if (outcome.kind !== "opened" && history.current.pending !== null && sameResource(cueResource(history.current.pending), resource)) history.current.pending = null
    if (outcome.kind === "refused") {
      if (cueOpening.current === resource.path) cueOpening.current = null
      if (shown !== null && sameResource(shown, resource)) return
      setRequested(shown)
      if (reveal !== undefined && sameResource(reveal.resource, resource)) setReveal(undefined)
      setFilesStatus(said(`Could not open ${baseName(resource.path)}: ${outcome.reason ?? "the switch was refused"}`, true))
      return
    }
    if (shown === null || !sameResource(shown, resource)) {
      setAttachment(null)
      setFound(null)
    }
    setShown(resource)
    setMissing((held) => {
      const key = resourceKey(resource)
      const isGone = outcome.kind === "failed" && isNotOnDisk(outcome.message)
      if (outcome.kind === "failed" && !isGone) return held
      if (isGone === held.has(key)) return held
      const next = new Set(held)
      if (isGone) next.add(key)
      else next.delete(key)
      return next
    })
    settle(settleFile(desk, resource.path))
    setFailed(outcome.kind === "failed" ? resource : null)
    if (outcome.kind === "failed") setReveal(undefined)
    else if (cueOpening.current === resource.path) setFilesStatus(openedFromCue(resource.path))
    cueOpening.current = null
  }

  const revealCue = (which: DeskReveal) => {
    const target = { machine: session.machine, root: which.root, path: which.path }
    openRegion("files")
    openFile(target)
    const range = which.range
    if (range === undefined) {
      setReveal(undefined)
      cueOpening.current = which.path
      if (shown !== null && sameResource(shown, target) && !unread(target)) setFilesStatus(openedFromCue(which.path))
      return
    }
    cueOpening.current = null
    setReveal({ resource: target, range, nonce: ++revealSerial.current })
  }

  const findGlyph = useRef<HTMLSpanElement | null>(null)
  const findField = useRef<HTMLInputElement | null>(null)
  const openFind = () => {
    if (requested === null) return
    setProse(false)
    setFindOpen(true)
    findField.current?.focus()
    findField.current?.select()
  }
  const advanceFind = (query: string) => {
    setProse(false)
    nextFind({ query })
  }
  const closeFind = () => {
    setFindOpen(false)
    setQuery("")
    setFound(null)
    findGlyph.current?.querySelector("button")?.focus()
  }

  const pressSize = touch ? "touch" : "sm"
  const boxSize = touch ? 44 : 28
  const smallBox = touch ? 44 : 24
  const frameBusy = frame !== null && (frame.kind === "provisioning" || frame.kind === "reconnecting")

  const fileUnread = shown !== null && unread(shown)
  const fileWord = fileUnread ? "unread" : ""
  const [editorStatus, setEditorStatus] = useState<FileEditorStatus | null>(null)
  const status = requested === null ? null : editorStatus
  const openingTarget = requested !== null && status !== null && !status.ready && sameResource(status.resource, requested) && (shown === null || !sameResource(shown, requested)) ? requested : null
  const currentEditor = useRef({ requested, shown, status })
  currentEditor.current = { requested, shown, status }
  useEffect(() => () => { returnSerial.current++ }, [])
  const isBufferAsCued = (status: FileEditorStatus | null, target: FileEditorResource, receipt: FileCueReceipt): boolean =>
    !status?.dirty && !status?.conflict && !status?.saving && history.current.revisions.get(resourceKey(target)) === receipt.observedRevision
  const revealReceipt = (receipt: FileCueReceipt) => {
    if (receipt.sessionId !== session.id || receipt.target.machine !== session.machine) {
      setFilesStatus(said("This cue belongs to another session or machine.", true))
      return
    }
    const target = cueResource(receipt)
    const held = currentEditor.current
    if (held.requested !== null && sameResource(held.requested, target)
      && (!held.status?.ready || !sameResource(held.status.resource, target))) {
      setFilesStatus(said("This file is still opening. Try the historical cue again when it is ready.", true))
      return
    }
    if (held.shown !== null && sameResource(held.shown, target) && held.status?.ready) {
      if (held.requested === null || !sameResource(held.requested, target)) {
        setFilesStatus(said("Another file is opening. Try this historical cue again afterward.", true))
        return
      }
      if (!isBufferAsCued(held.status, target, receipt)) {
        setFilesStatus(said(BUFFER_NOT_AS_CUED, true))
        return
      }
      const attempt = ++returnSerial.current
      void dispatchRef.current("filesRead", { sessionId: session.id, ...target, expectedRootPath: receipt.target.rootPath, expectedRevision: receipt.observedRevision })
        .then(value => {
          const now = currentEditor.current
          if (attempt !== returnSerial.current || now.shown === null || !sameResource(now.shown, target) || now.requested === null || !sameResource(now.requested, target)) return
          const read = decodeReadAnswer(value)
          if (read.revision !== receipt.observedRevision || !isBufferAsCued(now.status, target, receipt)) {
            setFilesStatus(said("The open buffer changed while checking this historical cue.", true))
            return
          }
          revealCue(cueOfReceipt(receipt))
        }).catch(error => { if (attempt === returnSerial.current) setFilesStatus(said(refusalOf(error), true)) })
      return
    }
    openRegion("files")
    openFile(target)
    setReveal(undefined)
    cueOpening.current = null
    history.current.pending = receipt
  }
  useEffect(() => {
    const receipt = history.current.pending
    if (receipt === null || !status?.ready || shown === null || requested === null) return
    const target = cueResource(receipt)
    if (!sameResource(status.resource, target) || !sameResource(shown, target) || !sameResource(requested, target)) return
    history.current.pending = null
    if (!isBufferAsCued(status, target, receipt)) {
      setFilesStatus(said(BUFFER_NOT_AS_CUED, true))
      return
    }
    revealCue(cueOfReceipt(receipt))
  }, [status, shown, requested])
  const life = sessionLife(session)
  const stateWord = ROW_WORD[life]

  const deskRef = useRef<HTMLDivElement | null>(null)
  const chatStanding = standingOf("chat")
  useEffect(() => {
    if (!composeFocus || chatStanding !== "standing") return
    deskRef.current?.querySelector<HTMLTextAreaElement>("[data-desk-chat] textarea")?.focus()
    setComposeFocus(false)
  }, [composeFocus, chatStanding])

  const [doors, setDoors] = useState(false)
  const closeDoors = useCallback(() => setDoors(false), [])
  useDismiss(doors, insideDoors, closeDoors)
  const [browsing, setBrowsing] = useState(false)
  const looking = opened.includes("files") || browsing
  const listings = useListings(session.id, root, dispatchRef, looking)
  const tree = useTreeStatus(session.id, root, dispatchRef, looking)
  const agentMoved = allTreeMoved?.[session.id]
  const treeMoved = agentMoved === undefined && tree.moved === 0 ? undefined : `${agentMoved ?? ""}·${tree.moved}`
  const failedRef = useRef(failed)
  failedRef.current = failed
  useEffect(() => {
    if (treeMoved === undefined) return
    setMissing((held) => (held.size === 0 ? held : new Set<string>()))
    if (failedRef.current !== null) setRetry((held) => held + 1)
  }, [treeMoved])
  const fileIndex = useFileIndex(session.id, root, dispatchRef, looking, treeMoved)
  const shownPath = shown?.path
  const searchContent = useCallback(
    async (query: string): Promise<FilesGrepAnswer> => decodeGrepAnswer(await dispatchRef.current("filesGrep", { sessionId: session.id, root, query })),
    [session.id, root, dispatchRef],
  )
  const searchSymbols = useCallback(
    async (query: string): Promise<FilesSymbolsAnswer> =>
      decodeSymbolsAnswer(await dispatchRef.current("filesSymbols", { sessionId: session.id, root, query, ...(shownPath === undefined ? {} : { anchorPath: shownPath }) })),
    [session.id, root, dispatchRef, shownPath],
  )
  const openRegion = (key: string) => {
    setDoors(false)
    standing.open(key)
  }
  const toggleRegion = (key: string) => {
    setDoors(false)
    standing.toggle(key)
  }
  const compose = () => {
    openRegion("chat")
    setComposeFocus(true)
  }
  const composeRef = useRef(compose)
  composeRef.current = compose
  const shownRef = useRef(active !== false)
  shownRef.current = active !== false
  useEffect(() => {
    const desk = deskRef.current
    if (desk === null) return
    return listenForCompose(desk, () => composeRef.current(), () => shownRef.current)
  }, [])

  const boardStanding = Boards === undefined ? "unavailable" : standingOf("board")
  const boardDoor = BOARD_DOOR[boardStanding === "closed" && session.conversation?.drawing === true ? "waiting" : boardStanding]

  const boardRequestId = boardRequest?.id
  const answerBoard = useRef(() => {})
  answerBoard.current = () => { if (Boards !== undefined) standing.open("board") }
  useEffect(() => {
    if (boardRequestId !== undefined) answerBoard.current()
  }, [boardRequestId])

  const hasBoard = Boards !== undefined && standingOf("board") !== "closed"

  const cardOfShare = (share: FileEditorShare): CarriedCard => ({
    source: { machine: share.resource.machine, root: share.resource.root, path: share.resource.path },
    range: { from: share.range.start.line, to: share.range.end.line },
    ...(share.provenance.kind === "saved" ? { revision: share.provenance.revision } : {}),
  })
  const setDropped = (card: CarriedCard) => {
    openRegion("board")
    setPlaced({ card, nonce: ++placedSerial.current })
  }
  const [placed, setPlaced] = useState<{ readonly card: CarriedCard; readonly nonce: number } | undefined>(undefined)
  const placedSerial = useRef(0)

  const regionDoors: readonly MenuItem[] = [
    files === undefined
      ? { label: "File…", kbd: "⌘P", disabled: true, title: NO_FILES }
      : { label: "File…", kbd: "⌘P", onSelect: () => { setDoors(false); setBrowsing(true) } },
    boardDoor.state === "unavailable"
      ? { label: "Board", kbd: "B", disabled: true, title: "The shell lent this desk no whiteboard." }
      : { label: boardDoor.row, kbd: "B", title: boardDoor.label, onSelect: () => toggleRegion("board") },
  ]

  const REGION: Readonly<Record<string, () => DeskRegion>> = {
    files: () => ({
      key: "files",
      name: "Files",
      icon: "file",
      keyLabel: "⌘P",
      min: REGION_MIN.files,
      minBlock: REGION_MIN_BLOCK.files,
      node: (
        <div
          data-desk-files=""
          className="@container/files flex min-h-0 min-w-0 flex-1 flex-col bg-surface"
          onKeyDown={(event) => {
            if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "f") {
              event.preventDefault()
              openFind()
            }
          }}
        >
        {files === undefined ? (
          <div data-desk-no-files="" className="flex min-h-[12rem] flex-1 flex-col">
            <EmptyState icon="file">{NO_FILES}</EmptyState>
          </div>
        ) : (
          <>
        {
}
        <div className="flex h-9 flex-none items-center gap-1 border-b border-line bg-paper pl-3 pr-1 touch:h-11" data-desk-path-bar="">
          <Icon name="file" size={13} className="flex-none text-faint" />
          {



}
          {

}
          <span
            data-desk-path=""
            dir="rtl"
            draggable={shown !== null && hasBoard}
            onDragStart={(event) => {
              if (shown === null || !hasBoard) return
              carryCard(event.dataTransfer, { source: { machine: shown.machine, root: shown.root, path: shown.path } })
              event.dataTransfer.effectAllowed = "copy"
            }}
            className={cx(
              "min-w-0 flex-1 truncate text-left font-mono text-fact",
              shown === null ? "text-faint" : "text-muted",
              shown !== null && hasBoard ? "cursor-grab active:cursor-grabbing" : "",
            )}
            title={shown === null ? undefined : `${shown.machine} · ${shown.root}/${shown.path}`}
          >
            <bdi>{shown === null ? "No file open" : shown.path}</bdi>
          </span>
          {fileWord === "" ? null : (
            <span data-desk-file-word="" className={cx("flex-none px-1 text-meta", fileUnread ? "text-amber" : "text-faint")}>
              {fileWord}
            </span>
          )}
          {status === null ? null : (
            <>
              <Chip tone={status.saved.tone} mono={false} className="flex-none" title={status.saved.word}>{status.saved.word}</Chip>
              <Chip tone={status.completion.tone} mono={false} className="flex-none phone:hidden" title={status.completion.title}>{status.completion.word}</Chip>
            </>
          )}
          <span aria-hidden="true" className="mx-1 h-4 w-px flex-none bg-line-strong phone:hidden" />
          <span ref={findGlyph} className="inline-flex flex-none">
            <IconButton
              name="search"
              label={findOpen ? "Close find" : "Find in file"}
              active={findOpen}
              size={13}
              box={smallBox}
              disabled={requested === null}
              onClick={() => (findOpen ? closeFind() : openFind())}
            />
          </span>
          {markdownShown ? (
            <IconButton name="eye" label={prose ? "Edit the source" : "Read as prose"} active={prose} size={13} box={smallBox} onClick={() => setProse((held) => !held)} />
          ) : null}
          <IconButton name="panel_left" label={treeOpen ? "Hide the file tree" : "Show the file tree"} active={treeOpen} size={13} box={smallBox} onClick={() => setTreeOpen((held) => !held)} />
          {


}
          {!hasBoard || shown === null ? null : (
            <span className="relative inline-flex flex-none" data-menu-trigger={fileMenu ? "" : undefined} data-desk-file-menu-trigger="">
              <IconButton name="dots" label={`More for ${baseName(shown.path)}`} size={13} box={smallBox} active={fileMenu} onClick={() => setFileMenu((held) => !held)} />
              {fileMenu ? (
                <span className="absolute right-0 top-8 z-[4]" data-desk-file-menu="">
                  <Menu
                    label={`More for ${baseName(shown.path)}`}
                    items={[
                      {
                        label: "Add this file to the board",
                        onSelect: () => {
                          setFileMenu(false)
                          setDropped({ source: { machine: shown.machine, root: shown.root, path: shown.path } })
                        },
                      },
                    ]}
                  />
                </span>
              ) : null}
            </span>
          )}
          {

}
          {cueShown === undefined ? null : (
            <IconButton name="arrow_ur" label={`Reveal the agent's lines · ${baseName(cueShown.path)}`} size={13} box={smallBox} onClick={() => revealCue(cueShown)} />
          )}
          {

}
          {status === null ? null : (
            <>
              {!status.dirty && !status.conflict ? null : (
                <Press size={pressSize} kind={status.conflict ? "danger" : "ghost"} disabled={status.saving} title={status.saving ? "Wait for the save to finish" : "Drop this draft and take the saved copy"} onClick={status.discard}>
                  {status.conflict ? "Reload saved" : "Discard"}
                </Press>
              )}
              <Press size={pressSize} kind={status.dirty && !status.conflict ? "primary" : "quiet"} busy={status.saving} disabled={!status.dirty || status.conflict || status.saving || !status.ready} title={status.conflict ? "The saved file changed: reload it or keep the draft" : "Save · ⌘S"} onClick={status.save} className="ml-1">
                Save
              </Press>
            </>
          )}
        </div>
        {findOpen ? (
          <div className="flex h-8 flex-none items-center gap-1 border-b border-line bg-paper pl-3 pr-1 touch:h-11" data-desk-find="">
            <Icon name="search" size={12} className="flex-none text-faint" />
            <input
              ref={findField}
              type="search"
              aria-label="Find in file"
              placeholder="Find"
              autoFocus
              value={query}
              className={cx("h-6 min-w-0 flex-1 border-0 bg-transparent text-ui text-ink outline-none placeholder:text-faint touch:h-9 touch:text-touch", FOCUS_RING)}
              onInput={(event) => {
                const text = (event.target as HTMLInputElement).value
                setQuery(text)
                if (text === "") setFound(null)
                else advanceFind(text)
              }}
              onKeyDownCapture={(event) => {
                if (event.key === "Enter" && query !== "") {
                  event.preventDefault()
                  advanceFind(query)
                } else if (event.key === "Escape") {
                  event.preventDefault()
                  event.stopPropagation()
                  closeFind()
                }
              }}
            />
            <span className="flex-none whitespace-nowrap font-mono text-fact text-muted" data-desk-find-count="">
              {foundWords(found)}
            </span>
            <IconButton name="chevron_d" label="Next match" size={13} box={smallBox} disabled={query === ""} onClick={() => advanceFind(query)} />
            <IconButton name="x" label="Close find" size={13} box={smallBox} onClick={closeFind} />
          </div>
        ) : null}
        {fileUnread && shown !== null && requested !== null && sameResource(shown, requested) ? (
          <div role="alert" data-desk-file-recovery="" className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2 text-meta">
            <span className="min-w-0 break-words">Could not open {requested.machine} · {requested.root}/{requested.path}</span>
            <Press kind="quiet" size={pressSize} onClick={() => openFile(requested)}>Retry file</Press>
            <Press kind="ghost" size={pressSize} onClick={() => setBrowsing(true)}>Browse workspace files</Press>
          </div>
        ) : null}
        <div role="status" aria-live="polite" data-desk-files-status="" className={cx("flex-none border-b border-line bg-paper px-3 py-[3px] text-meta empty:hidden", openingTarget === null ? "truncate" : "[overflow-wrap:anywhere]", filesStatus?.amber === true ? "text-amber" : "text-muted")}>
          {openingTarget === null ? filesStatus?.text : `Opening ${openingTarget.machine} · ${openingTarget.root}/${openingTarget.path}`}
        </div>
        <div className="flex min-h-0 flex-1 flex-col @min-[480px]/files:flex-row">
          {treeOpen ? (
            <div className="flex max-h-[45%] min-h-[120px] flex-none flex-col border-b border-line bg-paper @max-[1000px]/desk:max-h-[30dvh] @min-[480px]/files:max-h-none @min-[480px]/files:min-h-0 @min-[480px]/files:w-[196px] @min-[480px]/files:border-b-0 @min-[480px]/files:border-r @min-[760px]/files:w-[220px]">
              <FileTree
                listings={listings}
                root={root}
                rootLabel={rootLabel}
                current={shown !== null && shown.root === root ? shown.path : null}
                onOpen={(path) => {
                  if (root !== null) openFile({ machine: session.machine, root, path })
                }}
                {...(treeMoved === undefined ? {} : { moved: treeMoved })}
                status={tree.status}
                index={fileIndex}
                onAsk={tree.ask}
                touch={touch}
              />
            </div>
          ) : null}
          {








}
          <div data-desk-editor-column="" className="flex min-h-[20rem] min-w-0 flex-1 flex-col contain-size @min-[1000px]/desk:min-h-0">
            {requested === null ? (
              <EmptyState icon="file">Pick a file to read or write it here</EmptyState>
            ) : (
              <FileEditor
                owner={session.id}
                resource={requested}
                transport={transport}
                store={store}
                chrome="host"
                onStatus={setEditorStatus}
                onShare={(share) => setAttachment({ share })}
                {...(hasBoard ? { carry: { label: "Add these lines to the board", onDrag: (share: FileEditorShare, transfer: DataTransfer) => carryCard(transfer, cardOfShare(share)), pick: (share: FileEditorShare) => setDropped(cardOfShare(share)) } } : {})}
                onOpened={onOpened}
                retry={retry}
                {...(treeMoved === undefined ? {} : { refresh: treeMoved })}
                view={prose ? "preview" : "source"}
                {...(reveal === undefined ? {} : { reveal })}
                {...(cueMark === undefined ? {} : { cue: cueMark })}
                onCueDismissed={foldCue}
                onCueMarked={({ nonce, applied }) => {
                  if (applied || cueShown === undefined || cueShown.at !== nonce || cueShown.range === undefined) return
                  setFilesStatus(said(`${baseName(cueShown.path)} no longer has ${rangeWords(cueShown.range)} as it stands now — the file changed since the cue.`, true))
                  foldCue()
                }}
                onRevealed={({ nonce, applied }) => {
                  if (!applied || reveal === undefined || reveal.nonce !== nonce) return
                  setFilesStatus(said(`Revealed ${rangeWords(reveal.range)} of ${baseName(reveal.resource.path)}.`))
                }}
                {...(find === null ? {} : { find })}
                onFound={({ nonce, matches, index }) => {
                  if (find !== null && find.nonce === nonce) setFound({ matches, index })
                }}
              />
            )}
          </div>
        </div>
          </>
        )}
        </div>
      ),
    }),
    board: () => ({
      key: "board",
      name: "Board",
      icon: "shapes",
      keyLabel: "B",
      min: REGION_MIN.board,
      minBlock: REGION_MIN_BLOCK.board,
      node: (
        <div data-desk-board="" className="flex min-h-0 min-w-0 flex-1 flex-col">
          {
}
          {Boards === undefined ? null : (
            <Boards
              address={{ session: session.id }}
              focus={null}
              {...(placed === undefined ? {} : { place: placed })}
              reachOf={reachOf}
              onOpenCard={(card) => {
                openRegion("files")
                if (card.machine !== session.machine) {
                  setFilesStatus(
                    said(
                      `${baseName(card.path)} is on ${card.machine}; this Worker is on ${session.machine}. A desk opens files from its own machine only.`,
                      true,
                    ),
                  )
                  return
                }
                openFile({ machine: card.machine, root: card.root, path: card.path })
                if (card.range === undefined) return
                setReveal({
                  resource: { machine: card.machine, root: card.root, path: card.path },
                  range: { start: { line: card.range.from, column: 0 }, end: { line: card.range.to, column: 0 } },
                  whole: true,
                  nonce: ++revealSerial.current,
                })
              }}
            />
          )}
        </div>
      ),
    }),
    chat: () => ({
      key: "chat",
      name: "Conversation",
      icon: "leaf",
      keyLabel: "⌘J",
      min: REGION_MIN.chat,
      minBlock: REGION_MIN_BLOCK.chat,
      ...(chatActivity ? { dot: "unread" as const } : {}),
      node: (
        <div data-desk-chat="" className="flex min-h-0 min-w-0 flex-1 flex-col">
        <DeskCueContext.Provider value={{ Next: toolBody, onReveal: revealReceipt }}>
        <Conversation
          {...(toolBody === undefined ? {} : { presentation: { ToolBody: DeskCueToolBody } })}
          sessionId={session.id}
          attach={attach}
          {...(headNode === undefined ? {} : { head: headNode })}
          composerLead={attachment === null ? undefined : (
          <div className="mt-2 flex flex-none flex-wrap items-center gap-2 rounded-card border border-line bg-card px-3 py-[6px] text-meta text-ink" data-desk-attachment="">
            {


}
            <span className="flex min-w-0 flex-1 flex-col" title={attachment.share.text.slice(0, 240)} data-desk-attached="">
              <span className="flex min-w-0 items-center gap-[6px]">
                <Icon name="file" size={12} className="flex-none text-muted" />
                <span className="min-w-0 truncate">
                  <span className="font-medium">{baseName(attachment.share.resource.path)}</span> · {rangeWords(attachment.share.range)} · {provenanceWords(attachment.share)}
                </span>
              </span>
              <span className="pl-[18px] text-meta text-muted">rides with your next message</span>
            </span>
            <IconButton name="x" label="Remove attachment" size={13} box={smallBox} onClick={() => setAttachment(null)} />
          </div>
          )}
        />
        </DeskCueContext.Provider>
        </div>
      ),
    }),
  }

  const deskRegions = opened.flatMap((key) => (REGION[key] === undefined ? [] : [REGION[key]()]))

  return (
    <div
      ref={deskRef}
      tabIndex={-1}
      data-worker-desk={session.id}
      className="@container/desk flex min-h-0 min-w-0 flex-1 flex-col bg-paper text-ink"
      onKeyDown={(event) => {
        const command = event.metaKey || event.ctrlKey
        const key = event.key.toLowerCase()
        if (command && key === "j") {
          event.preventDefault()
          compose()
          return
        }
        if (command && key === "p") {
          event.preventDefault()
          if (files === undefined) setFilesStatus(said(NO_FILES, true))
          else setBrowsing(true)
          return
        }
        const target = event.target instanceof HTMLElement ? event.target : null
        const typing = target !== null && (["INPUT", "TEXTAREA"].includes(target.tagName) || target.isContentEditable)
        if (!command && key === "b" && !typing && Boards !== undefined) {
          event.preventDefault()
          openRegion("board")
        }
      }}
    >
      {






}
      <PageHeader
        title={titleOf(session)}
        titleSlot={renameSession === undefined ? undefined : editingName ? (
          <span className="inline-flex max-w-full items-center gap-1">
            <input
              aria-label="Session name"
              autoFocus
              value={nextName}
              disabled={renamePending}
              className={cx("min-w-0 max-w-[320px] border-0 bg-transparent p-0 font-sans font-semibold text-ink outline-none", FOCUS_RING)}
              onChange={(event) => setNextName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") { event.preventDefault(); saveName() }
                if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setEditingName(false); setRenameError(null) }
              }}
            />
            <IconButton name="check" label="Save session name" size={14} box={24} disabled={renamePending || nextName.trim().length === 0} onClick={saveName} />
            <IconButton name="x" label="Cancel rename" size={14} box={24} disabled={renamePending} onClick={() => { setEditingName(false); setRenameError(null) }} />
          </span>
        ) : (
          <button type="button" title="Double-click to rename" className={cx("max-w-full cursor-text truncate rounded-chip border-0 bg-transparent p-0 text-left font-semibold text-ink", FOCUS_RING)} onClick={(event) => { if (event.detail === 0) beginRename() }} onDoubleClick={beginRename}>
            {titleOf(session)}
          </button>
        )}
        sub={crumb === undefined ? `Pairing · ${session.machine}` : crumb(session, files === undefined ? undefined : labelOnBranch(files.label, tree.status))}
        callsign={session.callsign}
        phone={phone}
        className="phone:hidden"
      >
        <span aria-hidden="true" className="hidden flex-1 phone:block" />
        {
}
        <StateWord state={life} className="flex-none">
          <span className="phone:sr-only">{stateWord}</span>
        </StateWord>
        {



}
        <span className="relative flex-none" data-desk-board-door={boardDoor.state}>
          <IconButton
            name="shapes"
            label={boardDoor.label}
            title={boardDoor.label}
            active={boardDoor.state === "open"}
            size={touch ? 18 : 14}
            box={boxSize}
            disabled={Boards === undefined}
            onClick={() => toggleRegion("board")}
          />
          {boardDoor.state === "tucked" || boardDoor.state === "waiting" ? (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute right-[3px] top-[3px]"
              {...(boardDoor.state === "tucked" ? { "data-desk-board-tucked": "" } : { "data-desk-board-waiting": "" })}
            >
              <StateDot state="unread" />
            </span>
          ) : null}
        </span>
        {
}
        <span className="relative flex-none" data-menu-trigger={doors ? "" : undefined}>
          <IconButton name="plus" label="Open a region" title="Open a region" active={doors} size={touch ? 18 : 14} box={boxSize} onClick={() => setDoors((held) => !held)} />
          {doors ? (
            <span className="absolute right-0 top-8 z-[4]" data-desk-doors="">
              <Menu label="Open a region" items={regionDoors} />
            </span>
          ) : null}
        </span>
        <IconButton name="x" label="Close desk" size={touch ? 18 : 14} box={boxSize} onClick={stage.close} />
      </PageHeader>
      {renameError === null ? null : <Banner tone="lost">{renameError}</Banner>}
      {frame === null ? null : (
        <Banner tone={frameBusy ? "warn" : "lost"} busy={frameBusy} title={frame.detail}>
          {frame.kind} · {frame.detail}
        </Banner>
      )}
      {


}
      {restorationNotes.length === 0 ? null : (
        <div role="status" data-desk-dropped={restorationNotes.length} className="flex min-h-8 flex-none items-center gap-2 border-b border-line bg-paper px-3 pr-1 text-meta text-amber phone:min-h-11 phone:flex-wrap phone:py-1">
          <span className="min-w-0 flex-1 truncate phone:whitespace-normal" title={restorationNotes.join(" ")}>
            The desk you left did not all come back. {restorationNotes.join(" ")}
          </span>
          <IconButton name="x" label="Dismiss" size={13} box={smallBox} onClick={() => setRestorationNotes([])} />
        </div>
      )}
      {

}
      {cueShown !== undefined && standingOf("files") !== "standing" ? (
        <div role="group" aria-label="Agent reveal cue" data-desk-cue={cueShown.at} className="flex min-h-8 flex-none items-center gap-2 border-b border-line bg-accent-wash pl-3 pr-1 text-meta text-ink touch:min-h-11">
          <span className="min-w-0 flex-1 truncate">{cueShown.by === "agent" ? "The agent" : "The station"} points at {baseName(cueShown.path)}</span>
          <Press size={pressSize} kind="accent" icon="arrow_ur" onClick={() => revealCue(cueShown)}>Reveal</Press>
          <IconButton name="x" label="Dismiss cue" size={13} box={smallBox} onClick={foldCue} />
        </div>
      ) : null}
      {browsing && files !== undefined && root !== null ? (
        <FileDoor
          machine={session.machine}
          root={root}
          rootLabel={rootLabel}
          listings={listings}
          index={fileIndex}
          status={tree.status}
          lsp={files.lsp}
          peekAt={transport.load}
          grep={searchContent}
          symbols={searchSymbols}
          phone={phone}
          onClose={() => setBrowsing(false)}
          onOpen={(path, range) => {
            setBrowsing(false)
            openRegion("files")
            const target = { machine: session.machine, root, path }
            openFile(target)
            if (range !== undefined) setReveal({ resource: target, range, nonce: ++revealSerial.current })
          }}
        />
      ) : null}
      {




}
      <RegionRow
        label="Desk regions"
        touch={touch}
        stacked={phone}
        regions={deskRegions}
        layout={regions}
        onLayout={arrange}
      />
    </div>
  )
}
