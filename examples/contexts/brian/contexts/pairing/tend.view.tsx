/**
 * The pairing desk (SS-01 / SS-04): one session's files and editor beside
 * its board and its chat — three surfaces standing at once, never a tab
 * that hides one behind another. A copy-owned authored example under the
 * §9 deal: it composes `tend/kit` and the public Desk slots, nothing else.
 *
 * Region (default export): this context's sessions, each with a Pair press
 * that puts the session on the stage (the stage key IS the session id), the
 * roots the draw labels, and the agent's reveal cue as a chip on the row it
 * belongs to — a background session's cue, never a jump.
 *
 * Desk: a header (name · machine · state · Layout · fold) over three
 * labelled regions — Files (a collapsible tree from `filesList`, the kit's
 * FileEditor over `filesRead` / `filesSave` / `filesComplete`, find), Board
 * (the shell's whiteboard for the session) and Chat (the shell's
 * conversation, with the shared selection accompanying the human's
 * messages as a `[tend file]` block). Layout is a bounded choice of
 * proportions. Geometry is the stylesheet's (`@container`, `phone:`);
 * JavaScript reads the phone rule only where a kit component takes its
 * size as a prop and for the tree's fold at mount.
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
  Press,
  Segmented,
  cx,
  memoryDraftStore,
  refusalOf,
  webStorageDraftStore,
  type DeskProps,
  type DraftStore,
  type FileEditorResource,
  type FileEditorShare,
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

const attachmentWords = (attachment: PairingAttachment): string =>
  `${baseName(attachment.share.resource.path)} · ${rangeWords(attachment.share.range)} · ${provenanceWords(attachment.share)}`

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
        return (
          <div
            key={session.id}
            data-pairing-row={session.id}
            aria-current={staged ? "true" : undefined}
            className={cx("flex h-[38px] items-center gap-2 border-b border-line px-2 phone:h-11 phone:pr-3", staged && "bg-selected")}
          >
            <span className={cx("min-w-0 flex-1 truncate text-row-title font-medium phone:text-touch", session.alive ? "text-ink" : "text-muted")}>{titleOf(session)}</span>
            <span className="text-meta text-muted">{session.alive ? "running" : "resting"}</span>
            <Chip className="phone:hidden" title={session.machine}>{session.machine}</Chip>
            {cue === undefined ? null : (
              <Chip tone="accent" mono={false} title={`${cue.by === "agent" ? "The agent" : "The context"} points at ${cue.path}${cue.note === undefined ? "" : ` — ${cue.note}`}`}>
                reveal · {cueWords(cue)}
              </Chip>
            )}
            <Press size={phone ? "touch" : "sm"} kind={staged ? "quiet" : "primary"} icon="file" title="Files, board and chat for this session" onClick={() => stage.open(session.id)}>
              Pair
            </Press>
            <span className="inline-flex phone:hidden">
              <IconButton name="split" label={`Pair beside · ${titleOf(session)}`} size={13} box={24} onClick={() => stage.open(session.id, "beside")} />
            </span>
          </div>
        )
      })}
    </div>
  )
}

/* ————— the desk ————— */

type Layout = "even" | "files" | "board" | "chat"
const GROW: Readonly<Record<Layout, { readonly files: number; readonly board: number; readonly chat: number }>> = {
  even: { files: 3, board: 2, chat: 2 },
  files: { files: 6, board: 1, chat: 1 },
  board: { files: 1, board: 5, chat: 1 },
  chat: { files: 1, board: 1, chat: 5 },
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

  const grow = GROW[layout]
  const pressSize = phone ? "touch" : "sm"
  /* The header's boxes are 28px, the row-level ones 24; both the phone's 44. */
  const boxSize = phone ? 44 : 28
  const smallBox = phone ? 44 : 24
  const frameBusy = frame !== null && (frame.kind === "provisioning" || frame.kind === "reconnecting")

  return (
    <div data-pairing-desk={session.id} className="@container/desk flex min-h-0 min-w-0 flex-1 flex-col bg-paper text-ink">
      <div className="flex flex-none flex-wrap items-center gap-2 border-b border-line bg-paper px-3 py-1" data-pairing-desk-header="">
        <Icon name="file" size={14} className="text-muted" />
        <span className="min-w-0 truncate text-ui font-semibold text-ink">{titleOf(session)}</span>
        <Chip title={session.machine}>{session.machine}</Chip>
        <span className="text-meta text-muted">{session.alive ? "running" : "resting"}</span>
        <span className="flex-1" />
        <Segmented label="Layout" value={layout} options={LAYOUTS} onChange={setLayout} size={pressSize} />
        <IconButton name="x" label="Back to the board" size={phone ? 18 : 14} box={boxSize} onClick={stage.close} />
      </div>
      {frame === null ? null : (
        <Banner tone={frameBusy ? "warn" : "lost"} busy={frameBusy} title={frame.detail}>
          {frame.kind} · {frame.detail}
        </Banner>
      )}
      {cueShown === undefined ? null : (
        <div role="group" aria-label="Agent reveal cue" data-pairing-cue={cueShown.at} className="flex flex-none flex-wrap items-center gap-2 border-b border-line bg-accent-wash px-3 py-1 text-meta text-ink">
          <Icon name="pointer" size={13} className="text-accent-text" />
          <span className="min-w-0 flex-1 truncate">
            {cueShown.by === "agent" ? "The agent" : "The context"} points at <span className="font-mono text-fact">{cueShown.path}</span>
            {cueShown.range === undefined ? "" : ` · ${rangeWords(cueShown.range)}`}
            {/* The note is the agent's own words: it wears the hand (§4). */}
            {cueShown.note === undefined ? "" : <> — <span className={cx(cueShown.by === "agent" && "type-hand-note text-muted")}>{cueShown.note}</span></>}
            {cueShown.revision === undefined ? "" : ` · at ${shortRevision(cueShown.revision)}`}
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
          className="flex min-w-0 basis-0 flex-col border-b border-line bg-surface @min-[1000px]:min-h-0 @min-[1000px]:min-w-[360px] @min-[1000px]:border-b-0 @min-[1000px]:border-r"
        >
          <div className="flex min-h-9 flex-none flex-wrap items-center gap-2 border-b border-line bg-paper px-2 py-1" data-pairing-files-header="">
            <IconButton name="panel_left" label={treeOpen ? "Hide the file tree" : "Show the file tree"} active={treeOpen} size={14} box={boxSize} onClick={() => setTreeOpen((held) => !held)} />
            <span data-pairing-files-word="" className="text-ui font-medium text-ink" title={lspTitle(region.lsp)}>
              Files
            </span>
            <span className="inline-flex min-w-[140px] flex-1 items-center gap-1 rounded-press border border-line-strong bg-surface px-2 text-muted has-[:disabled]:opacity-40">
              <Icon name="search" size={12} className="text-faint" />
              <input
                type="search"
                aria-label="Find in file"
                placeholder="Find"
                value={query}
                disabled={requested === null}
                className={cx("h-6 min-w-0 flex-1 border-0 bg-transparent text-ui text-ink outline-none placeholder:text-faint phone:h-9", FOCUS_RING)}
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
                  } else if (event.key === "Escape" && query !== "") {
                    event.preventDefault()
                    event.stopPropagation()
                    setQuery("")
                    setFound(null)
                  }
                }}
              />
              <span className="font-mono text-fact text-muted" data-pairing-find-count="">
                {found === null ? "" : found.matches === 0 ? "No matches" : `${found.index} of ${found.matches}`}
              </span>
            </span>
            <Press size={pressSize} kind="ghost" disabled={requested === null || query === ""} title="Select the next match" onClick={() => nextFind(query)}>
              Next
            </Press>
            <span role="status" aria-live="polite" data-pairing-files-status="" className={cx("min-w-0 basis-full truncate text-meta empty:hidden", filesStatus?.amber === true ? "text-amber" : "text-muted")}>
              {filesStatus?.text}
            </span>
          </div>
          <div className="@container/files flex min-h-0 flex-1 flex-col @min-[640px]/files:flex-row">
            {treeOpen ? (
              <div className="flex max-h-[45%] min-h-[120px] flex-none flex-col border-b border-line bg-paper @max-[1000px]/desk:max-h-[30dvh] @min-[640px]/files:max-h-none @min-[640px]/files:min-h-0 @min-[640px]/files:w-[240px] @min-[640px]/files:border-b-0 @min-[640px]/files:border-r">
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
                the phone, attachment 2.25rem) plus about nine lines of code. Without
                it the zero-minimum column absorbed the whole shortage and CodeMirror
                stood at height 0 on a 390px phone. Size containment keeps the
                column's contribution at that floor rather than the whole document,
                as the tree's viewport cap above does for the listing: Files then
                asks for header + tree + floor and the surfaces box scrolls past it
                to Board and Chat. Beside (≥1000px desk) the row shares the height
                as before. */}
            <div data-pairing-editor-column="" className="flex min-h-[22rem] min-w-0 flex-1 flex-col contain-size @min-[1000px]/desk:min-h-0">
              {requested === null ? (
                <EmptyState icon="file">{region.roots.length === 0 ? "No roots are configured for this context" : "Pick a file to read or write it here"}</EmptyState>
              ) : (
                <FileEditor
                  owner={session.id}
                  resource={requested}
                  transport={transport}
                  store={store}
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
              <div className="flex min-h-9 flex-none flex-wrap items-center gap-2 border-t border-line bg-paper px-3 py-1" data-pairing-attachment="">
                {attachment === null ? (
                  <span className="min-w-0 flex-1 truncate text-meta text-muted">Share a selection: it accompanies your messages until you remove it.</span>
                ) : (
                  <>
                    {/* The reference's card: file · lines · provenance, then the word that says what it does. */}
                    <span className="inline-flex min-w-0 items-center gap-[6px] rounded-card border border-line bg-card px-2 py-[3px] text-meta text-ink" title={attachment.share.text.slice(0, 240)} data-pairing-attached="">
                      <Icon name="file" size={12} className="text-muted" />
                      <span className="truncate">
                        <span className="font-medium">{attachment.intent === "ask" ? "Ask about" : "Edit"}</span> · {attachmentWords(attachment)}
                      </span>
                    </span>
                    <span className="text-meta text-muted">accompanies your messages · writes nothing</span>
                    <Segmented label="Intent" value={attachment.intent} options={INTENTS} onChange={(intent) => setAttachment((held) => (held === null ? null : { ...held, intent }))} size={pressSize} />
                    <IconButton name="x" label="Remove attachment" size={13} box={smallBox} onClick={() => setAttachment(null)} />
                  </>
                )}
              </div>
            </div>
          </div>
        </section>
        <section
          aria-label="Board"
          data-pairing-board=""
          style={{ flexGrow: grow.board }}
          className="flex min-h-[180px] min-w-0 basis-0 flex-col border-b border-line @min-[1000px]:min-h-0 @min-[1000px]:border-b-0 @min-[1000px]:border-r"
        >
          <Boards address={{ session: session.id }} />
        </section>
        <section aria-label="Chat" data-pairing-chat="" style={{ flexGrow: grow.chat }} className="flex min-h-[220px] min-w-0 basis-0 flex-col @min-[1000px]:min-h-0">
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

  useEffect(() => {
    generation.current += 1
    setListings(new Map())
    setExpanded(new Set())
    list("")
  }, [list])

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
      <div className="flex flex-none items-center gap-2 border-b border-line px-2 py-1">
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
        <IconButton name="refresh" label="List the folders again" size={13} box={phone ? 44 : 24} disabled={root === null} onClick={refresh} />
      </div>
      {root === null ? null : (
        <div className="flex flex-none items-center gap-2 border-b border-line px-2 py-1">
          <Icon name="search" size={12} className="text-faint" />
          <input
            type="search"
            aria-label="Filter files"
            placeholder="Filter listed files"
            value={filter}
            className="h-6 min-w-0 flex-1 border-0 bg-transparent text-ui text-ink outline-none placeholder:text-faint phone:h-9 phone:text-touch"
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
