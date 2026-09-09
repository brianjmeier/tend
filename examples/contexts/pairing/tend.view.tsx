/**
 * The pairing desk (SS-01 / SS-04): one session's files and editor beside
 * its board and its chat — three surfaces standing at once, never a tab
 * that hides one behind another. A copy-owned authored example under the
 * §9 deal: it composes `tend/kit` and the public Desk slots, nothing else.
 *
 * Region (default export): this context's sessions in the kit's own `Row`
 * — one grammar for every list in Tend — each opening this session's desk
 * (the stage key IS the session id), with a Pair press in the row's verb
 * slot, the roots the draw labels, and the agent's reveal cue as a chip on
 * the row it belongs to — a background session's cue, never a jump.
 *
 * Desk: the shell's own header grammar (one kit `PageHeader`, handed the
 * phone rule as the prop it takes: the session's name over `Pairing ·
 * machine` — dropped on the phone, whose screen bar already carries it —
 * the state, Layout and the fold at the right) over three regions — Files
 * (a path bar, a collapsible tree from `filesList`, the kit's FileEditor
 * over `filesRead` / `filesSave` / `filesComplete`, an inline find), Board
 * (the shell's whiteboard for the session) and Chat (the shell's
 * conversation, with the shared selection standing as a card above it and
 * accompanying the human's messages as a `[tend file]` block). Layout is a
 * bounded choice of proportions. Geometry is the stylesheet's
 * (`@container`, `phone:`); JavaScript reads the phone rule only where a
 * kit component takes its size as a prop and for the tree's fold at mount.
 *
 * What it refuses to do on its own: an agent's cue is a row with a Reveal
 * press — pressing it opens the file and selects the lines; the cue alone
 * moves nothing and a reveal never takes focus. Saves go through the
 * user-only `filesSave` action. Ask and Edit attach; they write nothing.
 * The attachment is a pure getter the shell reads at each send: it stays
 * until the human removes it or the editor actually opens another file.
 * See backend-contract.md for every action's shape.
 */

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react"

import {
  Banner,
  Chip,
  EmptyState,
  FOCUS_RING,
  FileEditor,
  Icon,
  IconButton,
  IntakeChoice,
  PageHeader,
  Press,
  Row,
  Segmented,
  StateWord,
  cx,
  memoryDraftStore,
  refusalOf,
  webStorageDraftStore,
  type DeskProps,
  type DraftStore,
  type FileEditorResource,
  type FileEditorStatus,
  type FileEditorShare,
  type ContextPresenter,
  type FileEditorTransport,
  type RegionProps,
} from "tend/kit"

import {
  EMPTY_PAIRING_DRAW,
  TEND_FILE_HEADER,
  type FilesCompleteAnswer,
  type FilesCompleteItem,
  type FilesListAnswer,
  type FilesListEntry,
  type FilesReadAnswer,
  type FilesSaveAnswer,
  type PairingCard,
  type PairingDraw,
  type PairingPosition,
  type PairingRange,
  type PairingReveal,
} from "./types"

type Props = RegionProps<PairingDraw, PairingCard>
type PairingSession = Props["sessions"][number]
type Dispatch = Props["dispatch"]

/* ————— small words ————— */

const baseName = (path: string): string => path.slice(path.lastIndexOf("/") + 1)
const shortRevision = (revision: string): string => revision.slice(0, 7)
const rangeWords = (range: PairingRange): string =>
  range.start.line === range.end.line ? `line ${range.start.line}` : `lines ${range.start.line}–${range.end.line}`
/** Length-preserving ASCII fold for the filter. */
const fold = (text: string): string => text.replace(/[A-Z]/g, (letter) => letter.toLowerCase())
const titleOf = (session: PairingSession): string => (session.displayName.length > 0 ? session.displayName : session.id)
/* The kit keeps its own `sameResource` inside file-editor-model, off the
   served catalogue; the three-field compare is restated here once. */
const sameResource = (a: FileEditorResource, b: FileEditorResource): boolean => a.machine === b.machine && a.root === b.root && a.path === b.path
/** The LSP word's tooltip: the draw's reason when off, one sentence when on. */
const lspTitle = (lsp: PairingDraw["lsp"]): string => (lsp.kind === "on" ? "Completion is served by the context's language server" : lsp.reason)

/** The phone's width rule (screen.ts: under 700px), read here because the
 *  served `tend/kit` catalogue does not carry `useScreen` (a reported gap).
 *  Used only where a kit piece takes its size as a prop (Press, Segmented,
 *  IconButton) and for the tree's fold at mount; the desk's own boxes wear
 *  the stylesheet's `phone:` variants instead. */
const PHONE_QUERY = "(max-width: 699px)"
const canMatch = (): boolean => typeof window !== "undefined" && typeof window.matchMedia === "function"
const subscribePhone = (listener: () => void): (() => void) => {
  if (!canMatch()) return () => {}
  const list = window.matchMedia(PHONE_QUERY)
  list.addEventListener("change", listener)
  return () => list.removeEventListener("change", listener)
}
const readPhone = (): boolean => canMatch() && window.matchMedia(PHONE_QUERY).matches
const usePhone = (): boolean => useSyncExternalStore(subscribePhone, readPhone, () => false)

/* ————— what the actions answer, checked before it is believed ————— */

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null
const isPosition = (value: unknown): value is PairingPosition =>
  isRecord(value) && Number.isSafeInteger(value.line) && Number.isSafeInteger(value.column)
const refuse = (action: string, why: string): never => {
  throw new Error(`The ${action} answer ${why}`)
}

export function decodeListAnswer(value: unknown, root: string, path: string): FilesListAnswer {
  if (!isRecord(value) || !Array.isArray(value.entries)) refuse("filesList", "has no entries")
  const answer = value as Record<string, unknown> & { entries: unknown[] }
  if (answer.root !== root || answer.path !== path) refuse("filesList", `names ${String(answer.root)}/${String(answer.path)}, not ${root}/${path}`)
  const entries = answer.entries.map((entry): FilesListEntry => {
    if (!isRecord(entry) || typeof entry.name !== "string" || entry.name.length === 0 || entry.name.includes("/")) refuse("filesList", "holds an entry without a plain name")
    const named = entry as Record<string, unknown> & { name: string }
    const kind = named.kind === "file" || named.kind === "directory" || named.kind === "link" ? named.kind : "other"
    return { name: named.name, kind, ...(Number.isSafeInteger(named.bytes) ? { bytes: named.bytes as number } : {}) }
  })
  return { root, path, entries, truncated: answer.truncated === true, limit: Number.isSafeInteger(answer.limit) ? (answer.limit as number) : entries.length }
}

const savedFileOf = (value: unknown, action: string): FilesReadAnswer => {
  if (!isRecord(value) || typeof value.revision !== "string" || value.revision.length === 0 || typeof value.text !== "string") refuse(action, "has no revision and text")
  const file = value as Record<string, unknown> & { revision: string; text: string }
  return { revision: file.revision, text: file.text }
}

export const decodeReadAnswer = (value: unknown): FilesReadAnswer => savedFileOf(value, "filesRead")

export function decodeSaveAnswer(value: unknown): FilesSaveAnswer {
  if (isRecord(value) && value.kind === "saved" && typeof value.revision === "string" && value.revision.length > 0) return { kind: "saved", revision: value.revision }
  if (isRecord(value) && value.kind === "conflict") return { kind: "conflict", saved: savedFileOf(value.saved, "filesSave") }
  return refuse("filesSave", "is neither saved nor conflict")
}

export function decodeCompleteAnswer(value: unknown): FilesCompleteAnswer {
  if (!isRecord(value) || !Number.isSafeInteger(value.version) || !Array.isArray(value.items)) refuse("filesComplete", "has no version and items")
  const answer = value as Record<string, unknown> & { version: number; items: unknown[] }
  const items = answer.items.map((item): FilesCompleteItem => {
    if (!isRecord(item) || typeof item.label !== "string" || typeof item.text !== "string" || !isPosition(item.start) || !isPosition(item.end)) refuse("filesComplete", "holds an item without label, text and positions")
    const named = item as Record<string, unknown> & { label: string; text: string; start: PairingPosition; end: PairingPosition }
    return { label: named.label, text: named.text, start: named.start, end: named.end, ...(typeof named.detail === "string" ? { detail: named.detail } : {}) }
  })
  return { version: answer.version, items }
}

/* ————— the transport: the editor's three calls, as plain dispatches ————— */

const cancelled = (signal: AbortSignal) => {
  if (signal.aborted) throw new Error("Cancelled")
}

/** No signal crosses the wire: a request the editor cancelled is refused
 *  when its answer lands, and the controller drops it by generation too.
 *
 *  `wire` is the completion version sequence of this editor identity. It
 *  only grows — across reopened buffers, whose own versions restart at 1,
 *  and across a recreated transport — so the backend's per-editor stale
 *  rule never refuses a fresh request. The answer must name exactly the
 *  number sent; it is then handed back as the buffer version the
 *  controller asked with, whose own stale checks (version and text
 *  unchanged since the request, same open) stand untouched. */
function transportFor(sessionId: string, editorId: string, lsp: boolean, dispatchRef: { readonly current: Dispatch }, wire: { current: number }): FileEditorTransport {
  const identity = (resource: FileEditorResource) => ({ sessionId, machine: resource.machine, root: resource.root, path: resource.path })
  const call = async (action: string, input: object, signal: AbortSignal): Promise<unknown> => {
    cancelled(signal)
    const answer = await dispatchRef.current(action, input)
    cancelled(signal)
    return answer
  }
  return {
    load: async (resource, signal) => decodeReadAnswer(await call("filesRead", identity(resource), signal)),
    save: async ({ resource, expectedRevision, text }, signal) => decodeSaveAnswer(await call("filesSave", { ...identity(resource), expectedRevision, text }, signal)),
    ...(lsp
      ? {
          complete: async (request, signal) => {
            const sent = ++wire.current
            const answer = decodeCompleteAnswer(
              await call(
                "filesComplete",
                { ...identity(request.resource), editorId, version: sent, text: request.text, line: request.position.line, column: request.position.column },
                signal,
              ),
            )
            if (answer.version !== sent) throw new Error(`The filesComplete answer names version ${answer.version}, not ${sent}`)
            return { version: request.version, items: answer.items }
          },
        }
      : {}),
  }
}

/** Drafts outlive a reload when the webview lends storage; otherwise they
 *  live for this desk's life and the editor prints that truth. */
function draftStoreFor(): DraftStore {
  try {
    const storage = window.localStorage
    storage.getItem("tend.pairing.draft-probe")
    return webStorageDraftStore(storage)
  } catch {
    return memoryDraftStore()
  }
}

const randomId = (): string =>
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : Math.random().toString(36).slice(2)

/* ————— what accompanies the human's messages ————— */

export type PairingIntent = "ask" | "edit"
export type PairingAttachment = { readonly share: FileEditorShare; readonly intent: PairingIntent }

const provenanceWords = (share: FileEditorShare): string =>
  share.provenance.kind === "saved"
    ? `saved ${shortRevision(share.provenance.revision)}`
    : `unsaved v${share.provenance.version} over ${shortRevision(share.provenance.baseRevision)} · ${share.provenance.stored ? "draft stored" : "draft in memory only"}`

const fenceFor = (text: string): string => {
  let fence = "```"
  while (text.includes(fence)) fence += "`"
  return fence
}

const languageOf = (path: string): string => {
  const dot = path.lastIndexOf(".")
  const extension = dot < 0 ? "" : path.slice(dot + 1).toLowerCase()
  return /^[a-z0-9]{1,12}$/.test(extension) ? extension : ""
}

/** The block the conversation carries under the human's words: the exact
 *  selected text with its whole identity and honest provenance. */
export function fileBlockOf(sessionId: string, attachment: PairingAttachment): string {
  const { share, intent } = attachment
  const fence = fenceFor(share.text)
  return [
    TEND_FILE_HEADER,
    `session: ${sessionId} · machine: ${share.resource.machine} · root: ${share.resource.root} · path: ${share.resource.path}`,
    `${rangeWords(share.range)} · ${provenanceWords(share)}`,
    intent === "ask" ? "intent: ask" : "intent: edit — propose a change to these lines; nothing has been written",
    `${fence}${languageOf(share.resource.path)}`,
    share.text,
    fence,
  ].join("\n")
}

/* ————— the region: sessions to pair with ————— */

const cueWords = (cue: PairingReveal): string => `${baseName(cue.path)}${cue.range === undefined ? "" : ` · ${rangeWords(cue.range)}`}`

export default function PairingRegion({ draw, sessions, stage }: Props) {
  const region = draw ?? EMPTY_PAIRING_DRAW
  const phone = usePhone()
  if (sessions.length === 0) return <EmptyState icon="file">No sessions to pair with</EmptyState>
  return (
    <div className="flex flex-col px-2 pb-2 pt-1" data-pairing-region="">
      <div className="flex flex-wrap items-center gap-2 px-2 py-1 text-meta text-muted">
        <Icon name="file" size={13} className="text-faint" />
        <span className="min-w-0 truncate">{region.roots.length === 0 ? "No roots configured" : `Roots: ${region.roots.map((root) => root.label).join(" · ")}`}</span>
        <Chip tone={region.lsp.kind === "on" ? "green" : "neutral"} mono={false} title={lspTitle(region.lsp)}>
          {region.lsp.kind === "on" ? "LSP on" : "LSP off"}
        </Chip>
      </div>
      {sessions.map((session) => {
        const cue = region.reveal[session.id]
        const staged = stage.key === session.id
        const state = session.alive ? ("working" as const) : ("resting" as const)
        /* The kit's own `Row` — the one list grammar in Tend (rows.tsx): the
           row itself opens (press, Enter or Space), Pair rides in its verb
           slot, the cue is a chip and the agent's note wears the hand. The
           phone's four tracks are the kit's too, so the name keeps its share
           and the cue follows on a quiet line of its own. */
        return (
          <div key={session.id} data-pairing-row={session.id} aria-current={staged ? "true" : undefined} className={cx("rounded-press", staged && "bg-selected")}>
            <Row
              name={titleOf(session)}
              state={state}
              word={session.alive ? "running" : "resting"}
              age=""
              chips={[session.machine, ...(cue === undefined ? [] : [`reveal · ${cueWords(cue)}`])]}
              {...(cue?.note === undefined ? {} : { hand: cue.note })}
              verbs={
                <Press size={phone ? "touch" : "sm"} kind={staged ? "quiet" : "primary"} icon="file" title="Files, board and chat for this session" onClick={() => stage.open(session.id)}>
                  Pair
                </Press>
              }
              onOpen={() => stage.open(session.id)}
              onOpenBeside={() => stage.open(session.id, "beside")}
              {...(stage.sessionMenu === undefined ? {} : { onMore: (event) => stage.sessionMenu!(session.id, { x: event.clientX, y: event.clientY }) })}
              menuOpen={stage.menuFor === session.id}
            />
            {cue === undefined ? null : (
              /* The phone drops the chips track (the kit's row, h7), and the
                 agent's cue is not a thing to lose: it stands under the row
                 in the desk's own sentence. */
              <div className="hidden items-center gap-[6px] px-3 pb-2 text-meta text-accent-text phone:flex" data-pairing-row-cue={session.id}>
                <Icon name="pointer" size={12} className="flex-none" />
                <span className="min-w-0 truncate">
                  {cue.by === "agent" ? "The agent" : "The context"} points at {cueWords(cue)}
                </span>
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

/* ————— what the shell may print about this context on its own ————— */

/** The desk key IS the session id, so a desk tab left to itself prints that
 *  id. The presentation contract is where an author says otherwise: one
 *  navigation row per session, targeting its desk, titled with the session's
 *  own name. The shell reads it for the desk tab's label and state, for the
 *  sidebar's rows and for ⌘K — all of which land on the pairing desk, which
 *  is where this context's work is done. */
export const present: ContextPresenter<PairingDraw | null> = ({ sessions }) => ({
  navigation: {
    label: "Pairing",
    rows: sessions.map((session) => ({
      id: session.id,
      title: session.displayName.length > 0 ? session.displayName : session.id,
      state: session.alive ? ("working" as const) : ("resting" as const),
      target: { desk: session.id },
    })),
  },
})

/* ————— the desk ————— */

type Layout = "even" | "files" | "board" | "chat"
const GROW: Readonly<Record<Layout, { readonly files: number; readonly board: number; readonly chat: number }>> = {
  /* Even is not equal: the drawing's files pane carries a tree AND a code
     column, so it takes the largest share — but never so large that the
     board is left with chrome it cannot draw in. The shell's tools bar is a
     fixed 500px island, wider than a third of a 1440 window's desk: Even
     gives the board room for the diagram and most of that bar, and the
     human who wants the whole of it presses Board, where the other two give
     their floors up (FLOOR below) instead of holding it under its tools. */
  even: { files: 6, board: 4, chat: 3 },
  files: { files: 6, board: 1, chat: 1 },
  board: { files: 1, board: 5, chat: 1 },
  chat: { files: 1, board: 1, chat: 5 },
}
/** Beside, the floors are the layout's own: the surface given the room keeps
 *  a floor its chrome can live in (Files 500 = the 196px tree beside a code
 *  column; Board 480 ≈ the shell's 500px tools bar; Chat 440), and the two
 *  that gave it the room fall back to a plain minimum instead of pinning
 *  every surface at once. Each row adds up to at most the 1000px of desk
 *  the beside row itself begins at, so no layout ever overflows it. */
const FLOOR: Readonly<Record<Layout, { readonly files: string; readonly board: string; readonly chat: string }>> = {
  even: { files: "@min-[1000px]/desk:min-w-[500px]", board: "@min-[1000px]/desk:min-w-[300px]", chat: "@min-[1000px]/desk:min-w-[200px]" },
  files: { files: "@min-[1000px]/desk:min-w-[500px]", board: "@min-[1000px]/desk:min-w-[240px]", chat: "@min-[1000px]/desk:min-w-[200px]" },
  board: { files: "@min-[1000px]/desk:min-w-[320px]", board: "@min-[1000px]/desk:min-w-[480px]", chat: "@min-[1000px]/desk:min-w-[200px]" },
  chat: { files: "@min-[1000px]/desk:min-w-[320px]", board: "@min-[1000px]/desk:min-w-[240px]", chat: "@min-[1000px]/desk:min-w-[440px]" },
}
const LAYOUTS: ReadonlyArray<{ readonly value: Layout; readonly label: string }> = [
  { value: "even", label: "Even" },
  { value: "files", label: "Files" },
  { value: "board", label: "Board" },
  { value: "chat", label: "Chat" },
]
const INTENTS: ReadonlyArray<{ readonly value: PairingIntent; readonly label: string }> = [
  { value: "ask", label: "Ask" },
  { value: "edit", label: "Edit" },
]

type FilesStatus = { readonly text: string; readonly amber: boolean }
const said = (text: string, amber = false): FilesStatus => ({ text, amber })
const openedFromCue = (path: string): FilesStatus => said(`Opened ${baseName(path)} from the cue.`)

export function Desk(
  props: DeskProps<PairingDraw, PairingCard> & {
    /** Where unsaved buffers are kept — web storage by default. A harness
     *  may hand its own (one that refuses, to prove the refused switch). */
    readonly drafts?: DraftStore
  },
) {
  const session = props.sessions.find((candidate) => candidate.id === props.staged)
  if (session === undefined) {
    return (
      <EmptyState icon="file" verb={<Press kind="quiet" size="sm" onClick={props.stage.close}>Back to the board</Press>}>
        This session is no longer on the board
      </EmptyState>
    )
  }
  /* Keyed by the session: every held thing — the open file, the attachment,
     the tree — is that session's and starts over for another. */
  return <SessionDesk key={session.id} {...props} session={session} />
}

function SessionDesk({
  draw,
  frame,
  dispatch,
  stage,
  Conversation,
  Boards,
  session,
  drafts,
}: DeskProps<PairingDraw, PairingCard> & { readonly session: PairingSession; readonly drafts?: DraftStore }) {
  const region = draw ?? EMPTY_PAIRING_DRAW
  const phone = usePhone()
  const dispatchRef = useRef(dispatch)
  dispatchRef.current = dispatch
  const [editorId] = useState(() => `pair:${session.id}:${randomId()}`)
  const [store] = useState(() => drafts ?? draftStoreFor())
  const lsp = region.lsp.kind === "on"
  /* The completion wire sequence lives as long as the editor identity does,
     whatever happens to the transport or the buffer. */
  const wire = useRef(0)
  const transport = useMemo(() => transportFor(session.id, editorId, lsp, dispatchRef, wire), [session.id, editorId, lsp])

  const [layout, setLayout] = useState<Layout>("even")
  const [treeOpen, setTreeOpen] = useState(() => !readPhone())
  const [rootName, setRootName] = useState<string | null>(null)
  const root = region.roots.find((candidate) => candidate.name === rootName)?.name ?? region.roots[0]?.name ?? null

  /* Two truths about the file: the one asked of the editor, and the one
     the editor answered for. A refused switch (a dirty buffer the store
     would not keep) leaves the previous file open — the tree, the
     attachment and the status follow `shown`, never the request. */
  const [requested, setRequested] = useState<FileEditorResource | null>(null)
  const [shown, setShown] = useState<FileEditorResource | null>(null)
  /* The shown file when the editor could not read it: asking for it again
     is a retry (the daemon may answer now), not the echo of an open file.
     The retry number only grows; the editor reopens on each new one. */
  const [failed, setFailed] = useState<FileEditorResource | null>(null)
  const [retry, setRetry] = useState(0)
  const unread = (which: FileEditorResource): boolean => failed !== null && sameResource(failed, which)

  const [attachment, setAttachment] = useState<PairingAttachment | null>(null)
  const attachmentRef = useRef(attachment)
  attachmentRef.current = attachment
  /* A pure getter: the shell reads it before each send and may still fail
     the send after. Nothing is consumed or claimed here; the attachment
     stands until Remove or the editor actually opens another file. */
  const attach = useCallback((): string | null => (attachmentRef.current === null ? null : fileBlockOf(session.id, attachmentRef.current)), [session.id])

  const [reveal, setReveal] = useState<{ resource: FileEditorResource; range: PairingRange; nonce: number } | undefined>(undefined)
  /* Every ranged Reveal is a new request to the editor, which applies each
     nonce once for as long as it is mounted. The count therefore lives
     here for the desk's life and never restarts when the request state is
     cleared (a cue without lines, a refused open) — a restarted count
     would repeat a nonce the editor already applied and lose the reveal. */
  const revealSerial = useRef(0)
  const [filesStatus, setFilesStatus] = useState<FilesStatus | null>(null)
  const [cueSeen, setCueSeen] = useState<string | null>(null)
  const cue = region.reveal[session.id]
  const cueShown = cue !== undefined && cue.at !== cueSeen ? cue : undefined
  /** A cue without lines: the open itself is the outcome to report. */
  const cueOpening = useRef<string | null>(null)

  const [query, setQuery] = useState("")
  const [findOpen, setFindOpen] = useState(false)
  const [find, setFind] = useState<{ query: string; nonce: number } | undefined>(undefined)
  const [found, setFound] = useState<{ matches: number; index: number } | null>(null)
  const nextFind = (text: string) => {
    setFind((held) => ({ query: text, nonce: (held?.nonce ?? 0) + 1 }))
  }

  const openFile = (next: FileEditorResource) => {
    if (requested !== null && sameResource(requested, next)) {
      /* The file already asked for. Open, it stays as it is — a second press
         never reloads a buffer, clean or dirty. Unread, it is asked for
         again: the read may land now. */
      if (!unread(next)) return
      setRetry((held) => held + 1)
      setFilesStatus(null)
      return
    }
    setRequested(next)
    setFilesStatus(null)
  }

  const onOpened = ({ resource, outcome }: { readonly resource: FileEditorResource; readonly outcome: { readonly kind: "opened" | "failed" | "refused"; readonly reason?: string } }) => {
    if (outcome.kind === "refused") {
      /* The cue's open, if this was it, did not happen: a later ordinary
         open of that file is the human's press, not the cue's. */
      if (cueOpening.current === resource.path) cueOpening.current = null
      /* The withdrawal below asks the editor for the file it already holds;
         that echo is refused too and says nothing new. */
      if (shown !== null && sameResource(shown, resource)) return
      /* The editor kept the file it had; withdraw the request so the same
         file can be asked for again once the draft is stored or dropped. */
      setRequested(shown)
      if (reveal !== undefined && sameResource(reveal.resource, resource)) setReveal(undefined)
      setFilesStatus(said(`Could not open ${baseName(resource.path)}: ${outcome.reason ?? "the switch was refused"}`, true))
      return
    }
    /* Another file is what the editor shows now (or what it failed to
       read): the selection and the find belonged to the one before. */
    if (shown === null || !sameResource(shown, resource)) {
      setAttachment(null)
      setFound(null)
    }
    setShown(resource)
    setFailed(outcome.kind === "failed" ? resource : null)
    if (outcome.kind === "failed") setReveal(undefined)
    else if (cueOpening.current === resource.path) setFilesStatus(openedFromCue(resource.path))
    cueOpening.current = null
  }

  const revealCue = (which: PairingReveal) => {
    const target = { machine: session.machine, root: which.root, path: which.path }
    openFile(target)
    const range = which.range
    if (range === undefined) {
      setReveal(undefined)
      cueOpening.current = which.path
      /* Already open, nothing more happens and the open is said now; an
         unread file is being asked for again, and the read's outcome says. */
      if (shown !== null && sameResource(shown, target) && !unread(target)) setFilesStatus(openedFromCue(which.path))
      return
    }
    cueOpening.current = null
    setReveal({ resource: target, range, nonce: ++revealSerial.current })
  }

  /* Find is mounted only while it is open, so closing it takes the focused
     element away with it: the focus goes back to the glyph that opens it,
     never to <body> and the top of the document. */
  const findGlyph = useRef<HTMLSpanElement | null>(null)
  const closeFind = () => {
    setFindOpen(false)
    setQuery("")
    setFound(null)
    findGlyph.current?.querySelector("button")?.focus()
  }

  const grow = GROW[layout]
  const floor = FLOOR[layout]
  const pressSize = phone ? "touch" : "sm"
  /* The header's boxes are 28px, the row-level ones 24; both the phone's 44. */
  const boxSize = phone ? 44 : 28
  const smallBox = phone ? 44 : 24
  const frameBusy = frame !== null && (frame.kind === "provisioning" || frame.kind === "reconnecting")

  /* The desk's own truth about the open file: the kit editor keeps its
     saved/unsaved words to itself, so the path bar says only what this desk
     knows — the file is read, or the read failed. */
  const fileUnread = shown !== null && unread(shown)
  /* The bar's word for the file is the editor's own (Saved · Unsaved · Conflict),
     reported through `onStatus`; only an unread file has a word of the desk's. */
  const fileWord = fileUnread ? "unread" : ""
  const [editorStatus, setEditorStatus] = useState<FileEditorStatus | null>(null)
  const status = requested === null ? null : editorStatus
  const life = session.alive ? ("working" as const) : ("resting" as const)
  const stateWord = session.alive ? "running" : "resting"

  return (
    <div data-pairing-desk={session.id} className="@container/desk flex min-h-0 min-w-0 flex-1 flex-col bg-paper text-ink">
      {/* One header, the kit's own (PageHeader, 50px; the phone's 48px screen
          bar is the same component under its `phone` prop, which is why the
          rule is handed to it and never forked in JavaScript): the session's
          name over its crumb line, the verbs at the right. On the phone the
          shell's screen bar already carries that name, so the title block
          hides by a class and the verbs take the row. The language server's
          word is not restated here: the editor prints it where completion
          happens, and the shell's own status strip carries the draw's. */}
      <PageHeader title={titleOf(session)} sub={`Pairing · ${session.machine}`} phone={phone} className="phone:hidden">
        <span aria-hidden="true" className="hidden flex-1 phone:block" />
        {/* One state, one word: the phone keeps the kit's dot and reads the
            word out rather than printing it beside a 44px Layout. */}
        <StateWord state={life} className="flex-none">
          <span className="phone:sr-only">{stateWord}</span>
        </StateWord>
        <Segmented label="Layout" value={layout} options={LAYOUTS} onChange={setLayout} size={pressSize} />
        <IconButton name="x" label="Back to the board" size={phone ? 18 : 14} box={boxSize} onClick={stage.close} />
      </PageHeader>
      {frame === null ? null : (
        <Banner tone={frameBusy ? "warn" : "lost"} busy={frameBusy} title={frame.detail}>
          {frame.kind} · {frame.detail}
        </Banner>
      )}
      {cueShown === undefined ? null : (
        <div role="group" aria-label="Agent reveal cue" data-pairing-cue={cueShown.at} className="flex min-h-8 flex-none items-center gap-2 border-b border-line bg-accent-wash pl-3 pr-1 text-meta text-ink phone:min-h-11 phone:flex-wrap phone:py-1">
          <Icon name="pointer" size={13} className="flex-none text-accent-text" />
          <span className="min-w-0 flex-1 truncate phone:whitespace-normal" title={`${cueShown.root}/${cueShown.path}`}>
            {cueShown.by === "agent" ? "The agent" : "The context"} points at <span className="font-mono text-fact">{baseName(cueShown.path)}</span>
            {cueShown.range === undefined ? "" : ` · ${rangeWords(cueShown.range)}`}
            {/* The note is the agent's own words: it wears the hand (§4). */}
            {cueShown.note === undefined ? "" : <> — <span className={cx(cueShown.by === "agent" && "type-hand-note text-accent-text")}>{cueShown.note}</span></>}
            {cueShown.revision === undefined ? "" : <span className="text-muted"> · at {shortRevision(cueShown.revision)}</span>}
          </span>
          <Press size={pressSize} kind="accent" icon="arrow_ur" title="Open the file here and select the lines" onClick={() => revealCue(cueShown)}>
            Reveal
          </Press>
          <IconButton name="x" label="Dismiss cue" size={13} box={smallBox} onClick={() => setCueSeen(cueShown.at)} />
        </div>
      )}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto @min-[1000px]:flex-row @min-[1000px]:overflow-hidden" data-pairing-surfaces="">
        <section
          aria-label="Files"
          data-pairing-files=""
          style={{ flexGrow: grow.files }}
          /* Stacked, Files keeps its content-based automatic minimum (no fixed
             floor): the editor column below carries the floor, and the surfaces
             box scrolls when the three minimums outgrow the viewport. Beside,
             the row shares the height and Files may shrink to zero. */
          className={cx(
            "@container/files flex min-w-0 basis-0 flex-col border-b border-line bg-surface @min-[1000px]/desk:min-h-0 @min-[1000px]/desk:border-b-0 @min-[1000px]/desk:border-r",
            floor.files,
          )}
        >
          {/* The drawing's path bar (36px): the file, where it stands, the
              word for what has happened to it, then the quiet glyphs. */}
          <div className="flex h-9 flex-none items-center gap-1 border-b border-line bg-paper pl-3 pr-1 phone:h-11" data-pairing-path-bar="">
            <Icon name="file" size={13} className="flex-none text-faint" />
            {/* The name is the half that must survive: the path ellipsises at
                its START (the drawing's own rule — an RTL box around an
                isolated `bdi`, so the words keep their order and only the
                folders are eaten), because on touch there is no hover to
                fall back on the title. */}
            <span
              data-pairing-path=""
              dir="rtl"
              className={cx("min-w-0 flex-1 truncate text-left font-mono text-fact", shown === null ? "text-faint" : "text-muted")}
              title={shown === null ? undefined : `${shown.machine} · ${shown.root}/${shown.path}`}
            >
              <bdi>{shown === null ? "No file open" : shown.path}</bdi>
            </span>
            {fileWord === "" ? null : (
              <span data-pairing-file-word="" className={cx("flex-none px-1 text-meta", fileUnread ? "text-amber" : "text-faint")}>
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
                onClick={() => (findOpen ? closeFind() : setFindOpen(true))}
              />
            </span>
            <IconButton name="panel_left" label={treeOpen ? "Hide the file tree" : "Show the file tree"} active={treeOpen} size={13} box={smallBox} onClick={() => setTreeOpen((held) => !held)} />
            {cue === undefined ? null : (
              <IconButton name="arrow_ur" label={`Reveal the agent's lines · ${baseName(cue.path)}`} size={13} box={smallBox} onClick={() => revealCue(cue)} />
            )}
            {/* The editor's two verbs, drawn here so the file wears one header
                (the kit prints none under chrome="host"): Discard / Reload saved
                only while there is a draft or a conflict, Save always. */}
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
            <div className="flex h-8 flex-none items-center gap-1 border-b border-line bg-paper pl-3 pr-1 phone:h-11" data-pairing-find="">
              <Icon name="search" size={12} className="flex-none text-faint" />
              <input
                type="search"
                aria-label="Find in file"
                placeholder="Find"
                autoFocus
                value={query}
                className={cx("h-6 min-w-0 flex-1 border-0 bg-transparent text-ui text-ink outline-none placeholder:text-faint phone:h-9 phone:text-touch", FOCUS_RING)}
                /* onInput and the capture phase, as the kit's own fields do:
                   both fire where React's delegated handlers do not (the
                   ui test-dom). */
                onInput={(event) => {
                  const text = (event.target as HTMLInputElement).value
                  setQuery(text)
                  if (text === "") setFound(null)
                  else nextFind(text)
                }}
                onKeyDownCapture={(event) => {
                  if (event.key === "Enter" && query !== "") {
                    event.preventDefault()
                    nextFind(query)
                  } else if (event.key === "Escape") {
                    event.preventDefault()
                    event.stopPropagation()
                    closeFind()
                  }
                }}
              />
              <span className="flex-none whitespace-nowrap font-mono text-fact text-muted" data-pairing-find-count="">
                {found === null ? "" : found.matches === 0 ? "No matches" : `${found.index} of ${found.matches}`}
              </span>
              <IconButton name="chevron_d" label="Next match" size={13} box={smallBox} disabled={query === ""} onClick={() => nextFind(query)} />
              <IconButton name="x" label="Close find" size={13} box={smallBox} onClick={closeFind} />
            </div>
          ) : null}
          {/* The pane's quiet second line: present only while it has words. */}
          <div role="status" aria-live="polite" data-pairing-files-status="" className={cx("flex-none truncate border-b border-line bg-paper px-3 py-[3px] text-meta empty:hidden", filesStatus?.amber === true ? "text-amber" : "text-muted")}>
            {filesStatus?.text}
          </div>
          <div className="flex min-h-0 flex-1 flex-col @min-[480px]/files:flex-row">
            {treeOpen ? (
              <div className="flex max-h-[45%] min-h-[120px] flex-none flex-col border-b border-line bg-paper @max-[1000px]/desk:max-h-[30dvh] @min-[480px]/files:max-h-none @min-[480px]/files:min-h-0 @min-[480px]/files:w-[196px] @min-[480px]/files:border-b-0 @min-[480px]/files:border-r @min-[760px]/files:w-[220px]">
                <FileTree
                  sessionId={session.id}
                  roots={region.roots}
                  root={root}
                  onRoot={setRootName}
                  current={shown !== null && shown.root === root ? shown.path : null}
                  onOpen={(path) => {
                    if (root !== null) openFile({ machine: session.machine, root, path })
                  }}
                  dispatchRef={dispatchRef}
                  phone={phone}
                />
              </div>
            ) : null}
            {/* The editor column's stacked floor: the editor's own chrome (header
                2.5rem, status 1.5rem, selection up to 4.5rem once Share wraps on
                the phone) plus about nine lines of code. Without it the
                zero-minimum column absorbed the whole shortage and CodeMirror
                stood at height 0 on a 390px phone. Size containment keeps the
                column's contribution at that floor rather than the whole document,
                as the tree's viewport cap above does for the listing: Files then
                asks for the bar + tree + floor and the surfaces box scrolls past it
                to Board and Chat. Beside (≥1000px desk) the row shares the height
                as before. */}
            <div data-pairing-editor-column="" className="flex min-h-[20rem] min-w-0 flex-1 flex-col contain-size @min-[1000px]/desk:min-h-0">
              {requested === null ? (
                <EmptyState icon="file">{region.roots.length === 0 ? "No roots are configured for this context" : "Pick a file to read or write it here"}</EmptyState>
              ) : (
                <FileEditor
                  owner={session.id}
                  resource={requested}
                  transport={transport}
                  store={store}
                  chrome="host"
                  onStatus={setEditorStatus}
                  onShare={(share) => setAttachment({ share, intent: "ask" })}
                  onOpened={onOpened}
                  retry={retry}
                  {...(reveal === undefined ? {} : { reveal })}
                  onRevealed={({ nonce, applied }) => {
                    if (reveal === undefined || reveal.nonce !== nonce) return
                    const lines = rangeWords(reveal.range)
                    const name = baseName(reveal.resource.path)
                    setFilesStatus(applied ? said(`Revealed ${lines} of ${name}.`) : said(`${name} no longer has ${lines} as it stands now — the file changed since the cue.`, true))
                  }}
                  {...(find === undefined ? {} : { find })}
                  onFound={({ nonce, matches, index }) => {
                    if (find !== undefined && find.nonce === nonce) setFound({ matches, index })
                  }}
                />
              )}
            </div>
          </div>
        </section>
        <section
          aria-label="Board"
          data-pairing-board=""
          style={{ flexGrow: grow.board }}
          /* Beside, each surface keeps the floor its layout names (FLOOR), so
             the surface given the room is never held back by the two that
             gave it — and none of them is pinned at a stub. */
          className={cx("flex min-h-[180px] min-w-0 basis-0 flex-col border-b border-line @min-[1000px]/desk:min-h-0 @min-[1000px]/desk:border-b-0 @min-[1000px]/desk:border-r", floor.board)}
        >
          {/* Stacked, each surface says its name once; beside, the hairline
              between them is the whole label. */}
          <div className="flex h-6 flex-none items-center border-b border-line bg-paper px-3 text-eyebrow uppercase text-faint @min-[1000px]:hidden">Board</div>
          <Boards address={{ session: session.id }} />
        </section>
        <section aria-label="Chat" data-pairing-chat="" style={{ flexGrow: grow.chat }} className={cx("flex min-h-[220px] min-w-0 basis-0 flex-col @min-[1000px]/desk:min-h-0", floor.chat)}>
          <div className="flex h-6 flex-none items-center border-b border-line bg-paper px-3 text-eyebrow uppercase text-faint @min-[1000px]:hidden">Chat</div>
          {/* The drawing's card: what rides with the next message, at the top
              of the chat where the message is written. */}
          {attachment === null ? null : (
            <div className="flex flex-none flex-wrap items-center gap-2 border-b border-line bg-card px-3 py-[6px] text-meta text-ink" data-pairing-attachment="">
              {/* Two lines, never one truncating one: what the card holds can
                  ellipsise, but what it DOES is the only thing that explains
                  the card, so it stands on a line of its own and always
                  prints — at 390px as at 1440. */}
              <span className="flex min-w-0 flex-1 flex-col" title={attachment.share.text.slice(0, 240)} data-pairing-attached="">
                <span className="flex min-w-0 items-center gap-[6px]">
                  <Icon name="file" size={12} className="flex-none text-muted" />
                  <span className="min-w-0 truncate">
                    <span className="font-medium">{baseName(attachment.share.resource.path)}</span> · {rangeWords(attachment.share.range)} · {provenanceWords(attachment.share)}
                  </span>
                </span>
                <span className="pl-[18px] text-meta text-muted">rides with your next message</span>
              </span>
              <Segmented label="Intent" value={attachment.intent} options={INTENTS} onChange={(intent) => setAttachment((held) => (held === null ? null : { ...held, intent }))} size={pressSize} />
              <IconButton name="x" label="Remove attachment" size={13} box={smallBox} onClick={() => setAttachment(null)} />
            </div>
          )}
          <Conversation sessionId={session.id} attach={attach} />
        </section>
      </div>
    </div>
  )
}

/* ————— the tree: folders listed as they are opened ————— */

type Listing =
  | { readonly kind: "loading" }
  | { readonly kind: "loaded"; readonly answer: FilesListAnswer }
  | { readonly kind: "failed"; readonly message: string }

/** A row of the tree: 28px, the phone's 44px — the stylesheet's rule. */
const ROW = "h-7 phone:h-auto phone:min-h-11 phone:py-2"

function FileTree({
  sessionId,
  roots,
  root,
  onRoot,
  current,
  onOpen,
  dispatchRef,
  phone,
}: {
  readonly sessionId: string
  readonly roots: PairingDraw["roots"]
  readonly root: string | null
  readonly onRoot: (root: string) => void
  /** The open file's path under this root, or null. */
  readonly current: string | null
  readonly onOpen: (path: string) => void
  readonly dispatchRef: { readonly current: Dispatch }
  readonly phone: boolean
}) {
  const [listings, setListings] = useState<ReadonlyMap<string, Listing>>(() => new Map())
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set())
  const [filter, setFilter] = useState("")
  /* One generation per root: a listing answered for the root before lands nowhere. */
  const generation = useRef(0)

  const list = useCallback(
    (path: string) => {
      if (root === null) return
      const mine = generation.current
      const at = root
      setListings((held) => new Map(held).set(path, { kind: "loading" }))
      const land = (listing: Listing) => {
        if (generation.current !== mine) return
        setListings((held) => new Map(held).set(path, listing))
      }
      void dispatchRef.current("filesList", { sessionId, root: at, path }).then(
        (answer) => {
          try {
            land({ kind: "loaded", answer: decodeListAnswer(answer, at, path) })
          } catch (failure) {
            land({ kind: "failed", message: refusalOf(failure) })
          }
        },
        (failure: unknown) => land({ kind: "failed", message: refusalOf(failure) }),
      )
    },
    [sessionId, root, dispatchRef],
  )

  /* What the fold below has already followed, and what is listed right now:
     both read from a ref, so following a file never depends on — and never
     re-runs with — the listings that answer while it happens. */
  const listingsRef = useRef(listings)
  listingsRef.current = listings
  const followed = useRef<string | null>(null)

  useEffect(() => {
    generation.current += 1
    followed.current = null
    setListings(new Map())
    setExpanded(new Set())
    list("")
  }, [list])

  /* The tree follows the open file: whichever way it was opened — a press
     here, the filter, the cue's Reveal — the folders it lives in unfold, so
     the wash on its row is where the eye can find it. Once per newly opened
     file, never again: a fold the human closed afterwards is theirs, and no
     later listing (or any other press) may reopen it. Folders already listed
     (or being listed) are never asked for twice. */
  useEffect(() => {
    if (current === null || followed.current === current) return
    followed.current = current
    const parts = current.split("/")
    parts.pop()
    if (parts.length === 0) return
    const ancestors: string[] = []
    for (const part of parts) ancestors.push(ancestors.length === 0 ? part : `${ancestors[ancestors.length - 1]!}/${part}`)
    setExpanded((held) => (ancestors.every((path) => held.has(path)) ? held : new Set([...held, ...ancestors])))
    for (const path of ancestors) if (!listingsRef.current.has(path)) list(path)
  }, [current, list])

  const toggle = (path: string) => {
    const opening = !expanded.has(path)
    setExpanded((held) => {
      const next = new Set(held)
      if (opening) next.add(path)
      else next.delete(path)
      return next
    })
    if (opening && !listings.has(path)) list(path)
  }

  const refresh = () => {
    generation.current += 1
    setListings(new Map())
    list("")
    for (const path of expanded) list(path)
  }

  const rowClass = cx("flex w-full cursor-pointer items-center gap-[6px] rounded-press border-0 bg-transparent text-left text-ui text-ink hover:bg-hover phone:text-touch", ROW, FOCUS_RING)
  const noteClass = cx("flex items-center gap-[6px] text-meta", ROW)

  const renderListing = (path: string, depth: number): ReactNode => {
    const listing = listings.get(path)
    const indent = { paddingLeft: 8 + depth * 14 }
    if (listing === undefined || listing.kind === "loading") {
      return (
        <div className={cx(noteClass, "text-muted")} style={indent}>
          Listing…
        </div>
      )
    }
    if (listing.kind === "failed") {
      return (
        <div className="flex flex-wrap items-center gap-2 py-1 text-meta text-red" role="alert" style={indent}>
          <span className="min-w-0 flex-1">{listing.message}</span>
          <Press size={phone ? "touch" : "sm"} kind="ghost" onClick={() => list(path)}>
            Retry
          </Press>
        </div>
      )
    }
    const { entries, truncated, limit } = listing.answer
    return (
      <>
        {entries.length === 0 ? (
          <div className={cx(noteClass, "text-muted")} style={indent}>
            Empty folder
          </div>
        ) : null}
        {entries.map((entry) => {
          const child = path === "" ? entry.name : `${path}/${entry.name}`
          if (entry.kind === "directory") {
            const open = expanded.has(child)
            return (
              <div key={child} data-pairing-folder={child}>
                <button type="button" aria-expanded={open} className={rowClass} style={indent} title={child} onClick={() => toggle(child)}>
                  <Icon name={open ? "chevron_d" : "chevron_r"} size={12} className="text-faint" />
                  <span className="truncate">{entry.name}</span>
                </button>
                {open ? renderListing(child, depth + 1) : null}
              </div>
            )
          }
          if (entry.kind === "file") {
            const open = current === child
            return (
              <button
                key={child}
                type="button"
                aria-current={open ? "true" : undefined}
                className={cx(rowClass, open && "bg-selected")}
                style={indent}
                title={child}
                onClick={() => onOpen(child)}
              >
                <Icon name="file" size={12} className="text-faint" />
                <span className="truncate">{entry.name}</span>
              </button>
            )
          }
          return (
            <div key={child} className={cx(noteClass, "text-faint")} style={indent} title={entry.kind === "link" ? "A link — not followed" : "Not a file"}>
              <span className="truncate">{entry.name}</span>
              <Chip>{entry.kind}</Chip>
            </div>
          )
        })}
        {truncated ? (
          <div className={cx(noteClass, "text-amber")} style={indent}>
            Showing the first {limit} entries; the folder holds more.
          </div>
        ) : null}
      </>
    )
  }

  const needle = fold(filter.trim())
  const loaded = [...listings.entries()].filter((entry): entry is [string, Extract<Listing, { kind: "loaded" }>] => entry[1].kind === "loaded")
  const matches =
    needle === ""
      ? null
      : loaded
          .flatMap(([path, listing]) => listing.answer.entries.filter((entry) => entry.kind === "file").map((entry) => (path === "" ? entry.name : `${path}/${entry.name}`)))
          .filter((full) => fold(full).includes(needle))
          .sort()

  const rootLabel = roots.find((candidate) => candidate.name === root)?.label ?? root ?? ""
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-pairing-tree="">
      <div className="flex h-6 flex-none items-center gap-2 px-2 phone:h-11">
        {roots.length === 0 ? (
          <span className="text-meta text-muted">No roots are configured for this context.</span>
        ) : roots.length === 1 ? (
          /* The reference's tree head: the root as an eyebrow. */
          <span className="min-w-0 truncate text-eyebrow uppercase text-muted" data-pairing-root="">
            {rootLabel}
          </span>
        ) : (
          /* Several roots: the kit's choice press with its menu under it. */
          <span className="min-w-0 flex-1" data-pairing-root="">
            <IntakeChoice value={rootLabel} icon="file" options={roots.map((candidate) => ({ value: candidate.name, label: candidate.label }))} onChoose={onRoot} />
          </span>
        )}
        <span className="flex-1" />
        <IconButton name="refresh" label="List the folders again" size={13} box={phone ? 44 : 22} disabled={root === null} onClick={refresh} />
      </div>
      {root === null ? null : (
        <div className="flex flex-none items-center gap-[6px] px-2 pb-1">
          <Icon name="search" size={11} className="flex-none text-faint" />
          <input
            type="search"
            aria-label="Filter files"
            placeholder="Filter"
            value={filter}
            className="h-5 min-w-0 flex-1 border-0 bg-transparent text-meta text-ink outline-none placeholder:text-faint phone:h-9 phone:text-touch"
            onInput={(event) => setFilter((event.target as HTMLInputElement).value)}
            onKeyDownCapture={(event) => {
              if (event.key === "Escape" && filter !== "") {
                event.preventDefault()
                event.stopPropagation()
                setFilter("")
              }
            }}
          />
        </div>
      )}
      <div role="group" aria-label={`Files in ${rootLabel}`} className="min-h-0 flex-1 overflow-auto px-1 py-1">
        {root === null ? null : matches === null ? (
          renderListing("", 0)
        ) : (
          <>
            <div className={cx(noteClass, "px-2 text-muted")} data-pairing-filter-note="">
              {matches.length} of the files in {loaded.length} listed {loaded.length === 1 ? "folder" : "folders"} match — expand folders to search deeper.
            </div>
            {matches.map((full) => (
              <button key={full} type="button" aria-current={current === full ? "true" : undefined} className={cx(rowClass, "px-2", current === full && "bg-selected")} title={full} onClick={() => onOpen(full)}>
                <Icon name="file" size={12} className="text-faint" />
                <span className="truncate">{full}</span>
              </button>
            ))}
          </>
        )}
      </div>
    </div>
  )
}
