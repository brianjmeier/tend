/**
 * The Worker desk (docs/pairing-on-workers.md): one Worker's files and
 * editor beside its board and its chat — surfaces standing at once, never a
 * tab that hides one behind another. There is one desk and it is the
 * Worker's (DK-07): the pairing preview context and the shipped pairing
 * example's own copy were deleted on 2026-09-10, and this file is what they
 * both became. It composes `tend/kit` and the public Desk slots, nothing
 * else; region rows stay each context's own.
 *
 * Parameterised by what the owner's draw says about the staged session:
 * `files[sessionId]` — its one root, the word for it and whether completion
 * is served there (absent: no Files, and the desk says so) — and
 * `reveal[sessionId]`, the agent's cue. A Worker stands on one root — its
 * managed clone or the checkout it joined — so the tree never switches.
 *
 * The shell's own header grammar (one kit `PageHeader`, handed the phone
 * rule as the prop it takes: the session's name over the owner's crumb —
 * dropped on the phone, whose screen bar already carries it — the state and
 * the fold at the right) over peer regions in the kit's `RegionRow` — Files
 * (a path
 * bar, a collapsible tree from `filesList`, the kit's FileEditor under
 * `chrome="host"` over `filesRead` / `filesSave` / `filesComplete`, an
 * inline find), Board (the shell's whiteboard for the session) and the
 * Conversation (the shell's, with the shared selection standing as a card
 * above it and accompanying the human's messages as a `[tend file]`
 * block). The regions are sized by the hairlines between them and tuck to
 * the rail past their floors (DK-01); the row stacks itself when it is
 * narrower than those floors together. Geometry is mostly the stylesheet's
 * (`@container`, and `touch:` for anything a finger presses); JavaScript
 * reads the kit's one screen answer (`useScreen`) for the three things a
 * class cannot say (DK-06): which WAY the regions stand — across on a desk
 * and a landscape iPad, down in portrait, stacked on the phone — how many
 * of them may stand at once on an iPad, and the size a kit component takes
 * as a prop.
 *
 * What it refuses to do on its own: an agent's cue is a row with a Reveal
 * press — pressing it opens the file and selects the lines; the cue alone
 * moves nothing and a reveal never takes focus. Saves go through the
 * user-only `filesSave` action. Ask and Edit attach; they write nothing.
 * The attachment is a pure getter the shell reads at each send: it stays
 * until the human removes it or the editor actually opens another file.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type ComponentType } from "react"

import {
  Banner,
  Chip,
  EmptyState,
  FOCUS_RING,
  EMPTY_REGION_LAYOUT,
  FileEditor,
  Icon,
  IconButton,
  Menu,
  PageHeader,
  Palette,
  Press,
  RegionRow,
  StateDot,
  StateWord,
  cx,
  memoryDraftStore,
  readScreen,
  refusalOf,
  restoreRegion,
  sessionOfKey,
  tuckRegion,
  useDismiss,
  useScreen,
  webStorageDraftStore,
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
  type FileEditorTransport,
  type MenuItem,
  type RegionLayout,
} from "tend/kit"

import { DeskCueContext, DeskCueToolBody } from "./desk-cue-renderer"

import {
  TEND_FILE_HEADER,
  rangeWords,
  type FilesCompleteAnswer,
  type FilesCompleteItem,
  type FilesListAnswer,
  type FilesListEntry,
  type FilesReadAnswer,
  type FilesSaveAnswer,
  type DeskFiles,
  type DeskLsp,
  type DeskPosition,
  type DeskRange,
  type DeskReveal,
  type FileCueReceipt,
  type DeskRoot,
} from "./desk-types"

import {
  openInArrangement,
  restoreArrangement,
  settleFile,
  settleLayout,
  writeArrangement,
  type DeskArrangement,
  type DeskCapacity,
} from "./desk-arrangement"

import { ROW_WORD, sessionLife } from "./worker-life"

/** The desk is region-agnostic: whatever the owner draws, its sessions and
 *  dispatch are the kit's own shapes. */
type Props = DeskProps<unknown, unknown>
export type DeskSession = Props["sessions"][number]
type Dispatch = Props["dispatch"]

/** What the shared desk asks of its owner beside the kit's Desk props. */
export type WorkerDeskProps = Props & {
  /** Explicit owner-selected tool fallback; omitted leaves presentation unchanged. */
  readonly toolBody?: ComponentType<ConversationToolBodyProps>
  /** Per session: its root, the word for it, and completion. */
  readonly files: Readonly<Record<string, DeskFiles>>
  /** Per session: the agent's cue. */
  readonly reveal: Readonly<Record<string, DeskReveal>>
  /** Per session: when an agent last said it moved that Worker's working
   *  tree (DK-12). A value that CHANGES is the whole signal — the desk
   *  lists the folders again and lets its cards be tried again — and
   *  nothing here says what moved, because the desk would not know what to
   *  do with that. Absent until an agent says so.
   *
   *  This is the agent's word, not a watcher: Tend watches no filesystem,
   *  so a checkout made in someone's own terminal is not seen until
   *  something next asks. */
  readonly treeMoved?: Readonly<Record<string, string>>
  /** The line under the session's name: `Pairing · machine` by default. */
  readonly crumb?: (session: DeskSession) => string
  /** What the owner draws at the head of this session's conversation —
   *  between its header and the words, above the transcript's scroll. The
   *  desk hands it to the conversation's `head` place and reads none of
   *  it; nothing when the owner has nothing to say there. */
  readonly head?: (session: DeskSession) => ReactNode
  /** What the owner draws in the desk's `plan` region — a Worker's workflow
   *  as one unit, read before it runs; nothing when the Worker has none,
   *  and then the region is not a region this desk has. */
  readonly plan?: (session: DeskSession) => ReactNode
  /** A region to open on arrival, once — the row that asked for the plan
   *  lands on the plan, over whatever the desk remembered. */
  readonly openOn?: string
  /** Where unsaved buffers are kept — web storage by default. A harness
   *  may hand its own (one that refuses, to prove the refused switch). */
  readonly drafts?: DraftStore
  /** How this Worker's desk stands — which regions, at what shares, which
   *  are tucked, and the file the file region holds — when the owner keeps
   *  it. **One value, not two** (DK-08): `opened` and the row's
   *  `{ sizes, tucked }` were separate lists that could be written down
   *  separately and so could disagree.
   *
   *  The desk holds its own otherwise. Its own dies with the tab, though —
   *  the state lives under `key={session.id}` — which is why the memory
   *  comes from `session.desk` and goes back through `rememberDesk`, and
   *  why this pair exists at all: a harness drives the desk through it.
   *  `onArrangement` is settled: the row commits on release, never
   *  mid-drag. */
  readonly arrangement?: DeskArrangement
  readonly onArrangement?: (arrangement: DeskArrangement) => void
}

/** The cue as a row prints it: `reveal · focus.ts · lines 127–130`. */
export { cueChip } from "./desk-types"

/* ————— small words ————— */

const baseName = (path: string): string => path.slice(path.lastIndexOf("/") + 1)
const shortRevision = (revision: string): string => revision.slice(0, 7)
/** Length-preserving ASCII fold for the filter. */
const fold = (text: string): string => text.replace(/[A-Z]/g, (letter) => letter.toLowerCase())
export const titleOf = (session: DeskSession): string => (session.displayName.length > 0 ? session.displayName : session.id)
/* The kit keeps its own `sameResource` inside file-editor-model, off the
   served catalogue; the three-field compare is restated here once. */
const sameResource = (a: FileEditorResource, b: FileEditorResource): boolean => a.machine === b.machine && a.root === b.root && a.path === b.path
/* One string for one file, for the set of what would not read (DK-12). NUL
   cannot appear in any of the three, so no two files share a key. */
const resourceKey = (of: { readonly machine: string; readonly root: string; readonly path: string }): string =>
  `${of.machine}\u0000${of.root}\u0000${of.path}`
/** The LSP word's tooltip: the draw's reason when off, one sentence when on. */
export const lspTitle = (lsp: DeskLsp): string => (lsp.kind === "on" ? "Completion is served by the context's language server" : lsp.reason)

/** The two regions an iPad can hold honestly are never the file AND the
 *  board (DK-06, decided by Brian): a diagram discussion there is board+chat
 *  or file+chat. They are alternates — standing one puts the other on the
 *  rail, one tap away — and this is the whole of that rule. Three narrower
 *  regions is the failure DK-01 exists to kill; portrait, where only one
 *  region stands over the conversation, is the same rule read down the
 *  column. */
const ALTERNATE: Readonly<Record<string, string>> = { files: "board", board: "files" }
/** And the arithmetic behind that decision, spelled on its own so a region
 *  the doors do not open yet cannot make a third one appear in silence. */
const TABLET_PEERS = 2

/* ————— what the actions answer, checked before it is believed ————— */

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null
const isPosition = (value: unknown): value is DeskPosition =>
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
    const named = item as Record<string, unknown> & { label: string; text: string; start: DeskPosition; end: DeskPosition }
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
type HistoricalReads = {
  pending: FileCueReceipt | null
  readonly revisions: Map<string, string>
}
const cueResource = (receipt: FileCueReceipt): FileEditorResource => ({ machine: receipt.target.machine, root: receipt.target.root, path: receipt.target.path })
function transportFor(sessionId: string, editorId: string, lsp: boolean, dispatchRef: { readonly current: Dispatch }, wire: { current: number }, history: HistoricalReads): FileEditorTransport {
  const identity = (resource: FileEditorResource) => ({ sessionId, machine: resource.machine, root: resource.root, path: resource.path })
  const call = async (action: string, input: object, signal: AbortSignal): Promise<unknown> => {
    cancelled(signal)
    const answer = await dispatchRef.current(action, input)
    cancelled(signal)
    return answer
  }
  return {
    load: async (resource, signal) => {
      const receipt = history.pending
      const guards = receipt !== null && sameResource(cueResource(receipt), resource)
        ? { expectedRootPath: receipt.target.rootPath, expectedRevision: receipt.observedRevision } : {}
      const loaded = decodeReadAnswer(await call("filesRead", { ...identity(resource), ...guards }, signal))
      history.revisions.set(resourceKey(resource), loaded.revision)
      return loaded
    },
    save: async ({ resource, expectedRevision, text }, signal) => {
      const result = decodeSaveAnswer(await call("filesSave", { ...identity(resource), expectedRevision, text }, signal))
      // A conflict supplies the saved copy that Reload saved will adopt.
      // Until adoption, dirty/conflict status still refuses historical return.
      history.revisions.set(resourceKey(resource), result.kind === "saved" ? result.revision : result.saved.revision)
      return result
    },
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
    storage.getItem("tend.desk.draft-probe")
    return webStorageDraftStore(storage)
  } catch {
    return memoryDraftStore()
  }
}

const randomId = (): string =>
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : Math.random().toString(36).slice(2)

/* ————— what accompanies the human's messages ————— */

/** What rides with the next message. There is no Ask/Edit toggle (DK-03):
 *  selecting raises a bubble at the selection, and the sentence typed is the
 *  intent. */
export type DeskAttachment = { readonly share: FileEditorShare }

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
export function fileBlockOf(sessionId: string, attachment: DeskAttachment): string {
  const { share } = attachment
  const fence = fenceFor(share.text)
  return [
    TEND_FILE_HEADER,
    `session: ${sessionId} · machine: ${share.resource.machine} · root: ${share.resource.root} · path: ${share.resource.path}`,
    `${rangeWords(share.range)} · ${provenanceWords(share)}`,
    /* The guarantee the deleted Edit toggle used to carry, now said by the
       block itself: this is a REFERENCE to lines in a file. Tend has
       written nothing and will write nothing on account of it — the only
       path that writes is the human's own save (`filesSave`, user-only). */
    "reference only — nothing has been written to this file",
    `${fence}${languageOf(share.resource.path)}`,
    share.text,
    fence,
  ].join("\n")
}

/* ————— the desk ————— */

/** Where each region stops being worth keeping in the row — the width at
 *  which a drag tucks it to the rail instead of squeezing it further
 *  (DK-01). This is a floor of usefulness, not of comfort: the old preset
 *  table's numbers (500 · 300 · 200) were the widths a surface wanted, and
 *  reusing them here left a 1196px desk with 16px of play, so every drag
 *  ended in a tuck. Files needs its tree beside a code column, the board a
 *  diagram and most of its tools bar, the conversation a readable line —
 *  below these they are stubs pretending to be regions.
 *
 *  **Raised for DK-11 (Brian, 2026-09-11), from 380 · 280 · 260.** These
 *  are now the numbers that decide which way the row runs, not only when a
 *  drag tucks: `RegionRow` stands its regions across where the box holds
 *  their floors and down where it does not. At the old numbers a portrait
 *  iPad — 834px — held two of them (640) and so would have stood them
 *  across, quietly reversing DK-06's decision that portrait gets a column.
 *  Either the numbers were wrong or that decision was; Brian's call is that
 *  the numbers were. A file region at 380px shows about 45 characters of
 *  code beside a tree, which is the stub this floor exists to prevent.
 *
 *  The board moves with the file for the same reason and the same pair: it
 *  also stands beside the conversation on a tablet, and 280 + 280 would
 *  have left the portrait board desk across while the file desk stood down.
 *
 *  What they now add up to: 840 for either pair — above 834 and below 1024,
 *  which is exactly the gap between the two iPads — and 1400 for all three,
 *  so a 1440 window still stands them across. Between 920 and 1400 a
 *  three-region desk now runs DOWN where it used to run across; at 1100 it
 *  was giving each region 367px, under every floor here. */
const REGION_MIN = { files: 560, board: 560, plan: 360, chat: 280 } as const
/** The same floors down the column: heights, and smaller than the widths —
 *  a file region reads at 260px tall where it needs a code column across. */
const REGION_MIN_BLOCK = { files: 260, board: 240, plan: 200, chat: 220 } as const

type FilesStatus = { readonly text: string; readonly amber: boolean }
const said = (text: string, amber = false): FilesStatus => ({ text, amber })
const openedFromCue = (path: string): FilesStatus => said(`Opened ${baseName(path)} from the cue.`)

/** What a session without a `files` entry is told: no Files, and why. */
export const NO_FILES = "No workspace to pair on: this Worker has none yet, or works in a checkout Tend never provisioned."

export function WorkerDesk(props: WorkerDeskProps) {
  /* The key is `session:<id>` (DK-09); a tab saved before that spelling
     held the bare id, and still opens the same Worker. */
  const staged = sessionOfKey(props.staged) ?? props.staged
  const session = props.sessions.find((candidate) => candidate.id === staged)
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
  files: allFiles,
  reveal: allReveals,
  treeMoved: allTreeMoved,
  crumb,
  head,
  plan,
  openOn,
  arrangement: givenArrangement,
  onArrangement,
  rememberDesk,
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
  /* The one root this Worker stands on, or none while it has no workspace.
     Kept as the two strings the tree actually needs: an object rebuilt on
     every draw would re-list the tree each time the owner redraws. */
  const root = files?.root ?? null
  const rootLabel = files?.label ?? ""

  /* One read of the screen, the kit's own (screen.ts). `touch` is a phone
     OR an iPad: what it changes is the size of anything a finger presses.

     What the screen does NOT decide any more is which way the regions
     stand. That was `portrait`, and it was a media query about the window
     standing in for the shape of a box (DK-11): in Split View the two
     disagree. `RegionRow` measures itself now, so the desk's last reading
     of the turn is gone. */
  const screen = useScreen()
  const phone = screen.kind === "phone"
  const touch = screen.touch
  /* The iPad, either way up: two regions is the honest limit at 1024 across
     and one region over the conversation is what 834 down holds, so both
     turns take the same rule below. This one is still the screen's, and
     rightly: it is about what a desk OFFERS, not how a box is laid out. */
  const tablet = screen.kind === "tablet"
  const dispatchRef = useRef(dispatch)
  dispatchRef.current = dispatch
  const [editorId] = useState(() => `pair:${session.id}:${randomId()}`)
  const [store] = useState(() => drafts ?? draftStoreFor())
  const lsp = files !== undefined && files.lsp.kind === "on"
  /* The completion wire sequence lives as long as the editor identity does,
     whatever happens to the transport or the buffer. */
  const wire = useRef(0)
  const history = useRef<HistoricalReads>({ pending: null, revisions: new Map() })
  const returnSerial = useRef(0)
  const transport = useMemo(() => transportFor(session.id, editorId, lsp, dispatchRef, wire, history.current), [session.id, editorId, lsp])

  /* What this Worker's desk was left on (DK-08). The daemon keeps the bytes
     beside the session; the shell hands them over with the session's other
     facts and reads none of them; `desk-arrangement.ts` is the only code
     that knows their shape.

     Read ONCE, at mount. A desk that re-read the memory on every snapshot
     would fight the person's own hands with the value they had a moment
     ago — and the snapshot's echo of a write is exactly that value.

     Nothing here fails whole: a region this desk cannot hold — no
     workspace, no whiteboard lent, a key this build has never heard of —
     is dropped with the sentence it was dropped for, and the desk opens on
     what is left. */
  const planNode = plan?.(session)
  const capacity: DeskCapacity = {
    chat: true,
    plan: planNode === undefined ? "this Worker has no workflow to plan." : true,
    /* The file region comes back even on a Worker with no workspace: it is
       a region that explains itself (DK-02's `NO_FILES`), and a person
       whose clone was deleted is better served by the region saying so
       where the files were than by the region silently going. What cannot
       come back is the FILE under it, and that is said below. */
    files: true,
    board: Boards === undefined ? "the shell lent this desk no whiteboard." : true,
  }
  const [restored] = useState(() => {
    const remembered = restoreArrangement(session.desk, capacity)
    if (openOn === undefined || capacity[openOn] !== true) return remembered
    return { ...remembered, arrangement: openInArrangement(remembered.arrangement, openOn) }
  })
  const [restorationNotes, setRestorationNotes] = useState<readonly string[]>(() =>
    restored.arrangement.file !== undefined && root === null
      ? [...restored.dropped, `The file you left open could not be reopened — ${NO_FILES}`]
      : restored.dropped,
  )
  const [heldArrangement, setHeldArrangement] = useState<DeskArrangement>(restored.arrangement)
  const desk = givenArrangement ?? heldArrangement
  const opened = desk.opened
  /** The iPad's limit, applied to a layout on its way in or out (DK-06).
   *  It is a *reading* of the arrangement, not an edit of it: the desk keeps
   *  the layout it was given, so turning the iPad back — or carrying the
   *  same remembered desk to a window — stands every region again without
   *  having lost one. What just arrived keeps the screen; what has to go
   *  goes to the rail, one tap away.
   *
   *  Two rules, in order. The **alternates** rule is Brian's decision: the
   *  file and the board never share an iPad's screen. The **two peers**
   *  rule is the same decision's arithmetic, and it is written separately
   *  so it still holds for a region that does not exist yet — the doors
   *  already name Web and Terminal, and a rule spelled only as `files` ↔
   *  `board` would let the third one through in silence. */
  const capped = useCallback(
    (before: RegionLayout, next: RegionLayout, keys: readonly string[] = opened): RegionLayout => {
      if (!tablet) return next
      const standing = (layout: RegionLayout): readonly string[] => keys.filter((key) => !layout.tucked.includes(key))
      const stood = standing(before)
      let held = next
      const up = standing(held)
      if (up.includes("files") && up.includes("board")) {
        /* Both stood before this (a turn, or a desk arriving from a window):
           the file is the desk's centre and the board goes, as the artboard
           draws it. Otherwise the one already standing is the one that
           yields to the one just asked for. */
        held = tuckRegion(held, stood.includes("files") && !stood.includes("board") ? "files" : "board")
      }
      /* Whatever is left over two: the ones that were already there go
         first, oldest in `opened` order, so what the hand just asked for is
         the one that stays. */
      for (const key of standing(held).filter((one) => stood.includes(one))) {
        if (standing(held).length <= TABLET_PEERS) break
        held = tuckRegion(held, key)
      }
      return held
    },
    [tablet, opened],
  )

  const rawRegions = desk.layout
  const regions = useMemo(() => capped(rawRegions, rawRegions), [capped, rawRegions])
  /* The last bytes the daemon has. The restored file arrives at the editor
     and comes back through `onOpened`; without this the desk would write
     its own memory back at the daemon on every mount. */
  const written = useRef<string | undefined>(session.desk)
  const settle = useCallback(
    (next: DeskArrangement) => {
      if (givenArrangement === undefined) setHeldArrangement(next)
      onArrangement?.(next)
      /* Every one of these is settled — the row commits on release, a door
         on a press, a file on the open the editor answered — so it goes
         straight to the daemon with nothing to debounce. */
      const bytes = writeArrangement(next)
      if (bytes === written.current) return
      written.current = bytes
      rememberDesk?.(bytes)
    },
    [givenArrangement, onArrangement, rememberDesk],
  )
  const [treeOpen, setTreeOpen] = useState(() => readScreen().kind !== "phone")

  /* Two truths about the file: the one asked of the editor, and the one
     the editor answered for. A refused switch (a dirty buffer the store
     would not keep) leaves the previous file open — the tree, the
     attachment and the status follow `shown`, never the request. */
  const [requested, setRequested] = useState<FileEditorResource | null>(() =>
    restored.arrangement.file === undefined || root === null
      ? null
      : /* The file the file region held, reopened under the root this Worker
           stands on NOW — the remembered path is a path, never a machine or
           a checkout that may have moved. Whether it still reads is the
           machine's answer, and the editor is what says so. */
        { machine: session.machine, root, path: restored.arrangement.file },
  )
  const [shown, setShown] = useState<FileEditorResource | null>(null)
  /* The shown file when the editor could not read it: asking for it again
     is a retry (the daemon may answer now), not the echo of an open file.
     The retry number only grows; the editor reopens on each new one. */
  const [failed, setFailed] = useState<FileEditorResource | null>(null)
  const [retry, setRetry] = useState(0)
  const unread = (which: FileEditorResource): boolean => failed !== null && sameResource(failed, which)

  const [attachment, setAttachment] = useState<DeskAttachment | null>(null)
  const attachmentRef = useRef(attachment)
  attachmentRef.current = attachment
  /* A pure getter: the shell reads it before each send and may still fail
     the send after. Nothing is consumed or claimed here; the attachment
     stands until Remove or the editor actually opens another file. */
  const attach = useCallback((): string | null => (attachmentRef.current === null ? null : fileBlockOf(session.id, attachmentRef.current)), [session.id])
  /* The owner's head for this session, asked once per render; an owner
     with nothing to say there lends nothing, and the conversation draws
     no place for it. */
  const headNode = head?.(session)

  const [reveal, setReveal] = useState<{ resource: FileEditorResource; range: DeskRange; whole?: boolean; nonce: number } | undefined>(undefined)
  /* Every ranged Reveal is a new request to the editor, which applies each
     nonce once for as long as it is mounted. The count therefore lives
     here for the desk's life and never restarts when the request state is
     cleared (a cue without lines, a refused open) — a restarted count
     would repeat a nonce the editor already applied and lose the reveal. */
  const revealSerial = useRef(0)
  const [filesStatus, setFilesStatus] = useState<FilesStatus | null>(null)
  const [cueSeen, setCueSeen] = useState<string | null>(null)
  const cue = allReveals[session.id]
  const cueShown = cue !== undefined && cue.at !== cueSeen ? cue : undefined
  /** The standing cue folded: the mark goes, and so does the path bar's
   *  reveal glyph. Dismissing it does this, and so does a cue the file
   *  cannot carry. */
  const foldCue = () => {
    if (cueShown !== undefined) setCueSeen(cueShown.at)
  }
  /* The agent's cue as the editor draws it — a wash on the lines, a lens
     line naming it, a tick in the ruler (DK-03) — for the file that is
     open. A cue for another file is not a mark here: the path bar's reveal
     glyph opens it, and the mark lands when it does. The moment it was set
     is its identity on the wire, and that is what the editor applies once. */
  const cueMark: FileEditorCue | undefined =
    cueShown === undefined || cueShown.range === undefined || shown === null || shown.path !== cueShown.path || shown.root !== cueShown.root
      ? undefined
      : {
          range: { start: cueShown.range.start, end: cueShown.range.end },
          ...(cueShown.note === undefined ? {} : { note: cueShown.note }),
          by: cueShown.by,
          nonce: cueShown.at,
        }
  /** A cue without lines: the open itself is the outcome to report. */
  const cueOpening = useRef<string | null>(null)

  const [query, setQuery] = useState("")
  const [findOpen, setFindOpen] = useState(false)
  const [fileMenu, setFileMenu] = useState(false)
  /* The file's ⋯ closes the way the doors do: Escape, or a press outside
     it — its trigger included, which toggles it itself. */
  const insideFileMenu = useCallback((target: EventTarget | null) => target instanceof Element && target.closest("[data-desk-file-menu], [data-desk-file-menu-trigger]") !== null, [])
  const closeFileMenu = useCallback(() => setFileMenu(false), [])
  useDismiss(fileMenu, insideFileMenu, closeFileMenu)
  const [find, setFind] = useState<{ query: string; nonce: number } | undefined>(undefined)
  const [found, setFound] = useState<{ matches: number; index: number } | null>(null)
  const nextFind = (text: string) => {
    setFind((held) => ({ query: text, nonce: (held?.nonce ?? 0) + 1 }))
  }

  /* Cards the desk has TRIED and could not read (DK-12). A card is drawn as
     reachable until something has actually looked, so this only grows by a
     press that failed — a board of cards never makes a read of its own, and
     the ordinary card costs nothing to draw. An agent saying it moved the
     tree empties it: what was not there may be now. */
  const [missing, setMissing] = useState<ReadonlySet<string>>(() => new Set<string>())

  const openFile = (next: FileEditorResource) => {
    returnSerial.current++
    history.current.pending = null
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

  const isNotOnDisk = (message: string | undefined) => /ENOENT|no such file/i.test(message ?? "")
  const onOpened = ({ resource, outcome }: { readonly resource: FileEditorResource; readonly outcome: { readonly kind: "opened" | "failed" | "refused"; readonly reason?: string; readonly message?: string } }) => {
    if (outcome.kind !== "opened" && history.current.pending !== null && sameResource(cueResource(history.current.pending), resource)) history.current.pending = null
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
    /* What the cards on the board are told (DK-12): a file the machine says
       is not there is one a card should stop offering, and one that read is
       one a card may offer again. A read that failed any other way — a byte
       limit, a machine briefly unreachable — proves nothing about the disk,
       and the card keeps its "here". */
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
    /* What is remembered is the file the region HOLDS, not the one it was
       asked for: a refused switch (a dirty buffer the store would not keep)
       returns above without ever reaching here, so the desk never writes
       down a file it did not open. A file it opened but could not READ is
       still the file it holds — reopening asks the machine again, which is
       what a person coming back to an unreachable Worker wants. */
    settle(settleFile(desk, resource.path))
    setFailed(outcome.kind === "failed" ? resource : null)
    if (outcome.kind === "failed") setReveal(undefined)
    else if (cueOpening.current === resource.path) setFilesStatus(openedFromCue(resource.path))
    cueOpening.current = null
  }

  const revealCue = (which: DeskReveal) => {
    const target = { machine: session.machine, root: which.root, path: which.path }
    /* The reveal is a door too (DK-08): on a Worker opened as a
       conversation alone there is no file region for the file to land in,
       and a Reveal that quietly loads a file nobody can see is not a
       reveal. It opens the region the same way ⌘P's door does — and, being
       the same `openRegion`, it is remembered the same way. */
    openRegion("files")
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

  const pressSize = touch ? "touch" : "sm"
  /* The header's boxes are 28px, the row-level ones 24; both 44 under a
     finger — the iPad's as much as the phone's (DK-06). */
  const boxSize = touch ? 44 : 28
  const smallBox = touch ? 44 : 24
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
  const currentEditor = useRef({ requested, shown, status })
  currentEditor.current = { requested, shown, status }
  useEffect(() => () => { returnSerial.current++ }, [])
  const revealReceipt = (receipt: FileCueReceipt) => {
    if (receipt.sessionId !== session.id || receipt.target.machine !== session.machine) {
      setFilesStatus(said("This cue belongs to another session or machine.", true))
      return
    }
    const target = cueResource(receipt)
    const cue: DeskReveal = { root: target.root, path: target.path, at: receipt.at, by: "agent", ...(receipt.target.range ? { range: receipt.target.range } : {}) }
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
      if (held.status.dirty || held.status.conflict || held.status.saving || history.current.revisions.get(resourceKey(target)) !== receipt.observedRevision) {
        setFilesStatus(said("The open buffer does not match this historical cue. Keep or discard your edits before returning.", true))
        return
      }
      const attempt = ++returnSerial.current
      void dispatchRef.current("filesRead", { sessionId: session.id, ...target, expectedRootPath: receipt.target.rootPath, expectedRevision: receipt.observedRevision })
        .then(value => {
          const now = currentEditor.current
          if (attempt !== returnSerial.current || now.shown === null || !sameResource(now.shown, target) || now.requested === null || !sameResource(now.requested, target)) return
          const read = decodeReadAnswer(value)
          if (read.revision !== receipt.observedRevision || now.status?.dirty || now.status?.conflict || now.status?.saving
            || history.current.revisions.get(resourceKey(target)) !== receipt.observedRevision) {
            setFilesStatus(said("The open buffer changed while checking this historical cue.", true))
            return
          }
          revealCue(cue)
        }).catch(error => { if (attempt === returnSerial.current) setFilesStatus(said(refusalOf(error), true)) })
      return
    }
    // Opening may restore a local draft. Wait for the editor's ready status
    // before giving it a historical selection or claiming a successful return.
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
    if (status.dirty || status.conflict || status.saving || history.current.revisions.get(resourceKey(target)) !== receipt.observedRevision) {
      setFilesStatus(said("The open buffer does not match this historical cue. Keep or discard your edits before returning.", true))
      return
    }
    revealCue({ root: target.root, path: target.path, at: receipt.at, by: "agent", ...(receipt.target.range ? { range: receipt.target.range } : {}) })
  }, [status, shown, requested])
  /* The row's word, by the row's rule (WK-02): the desk says of a Worker
     exactly what its row on the board said — settled, working, needs you,
     resting — never a second, process-only vocabulary. */
  const life = sessionLife(session)
  const stateWord = ROW_WORD[life]

  /* A tucked conversation that has moved since it was tucked. The wire has
     no per-conversation unread count — the kit's `unread` dot is scoped to
     inbox rows — so the desk derives one: the revision the conversation
     stood at when it went to the rail, stamped in the same transition that
     tucks it rather than watched by an effect afterwards. */
  const [tuckedAt, setTuckedAt] = useState<number | null>(null)
  const revision = session.conversation?.revision ?? 0
  const arrangeOn = (base: DeskArrangement, given: RegionLayout) => {
    const next = capped(regions, given, base.opened)
    const goes = next.tucked.includes("chat")
    setTuckedAt(goes ? (base.layout.tucked.includes("chat") ? tuckedAt : revision) : null)
    settle(settleLayout(base, next))
  }
  const arrange = (next: RegionLayout) => arrangeOn(desk, next)
  const chatActivity = regions.tucked.includes("chat") && tuckedAt !== null && revision > tuckedAt

  /* ⌘J: the conversation comes back focused in its composer, from any
     layout — the answer to "tucking chat hides the composer" that keeps the
     peer model whole (§12a). A tucked region is never unmounted, so the
     draft it holds is still there when it lands. */
  const deskRef = useRef<HTMLDivElement | null>(null)
  /* The desk's bindings listen where the focus already is — they are the
     desk's, not the window's, so two desks in split tiles never both answer
     one press. The desk does NOT take focus to make that work: a document
     holding no focus at all is the shell keymap's case, not a reason for a
     background tile to grab the caret. */

  const [doors, setDoors] = useState(false)
  /* Escape and a press outside close the doors, like every other menu in the
     kit — the `Menu` traps Tab and moves focus into itself, so without this a
     keyboard could open it and never get back out (review, #109). */
  const insideDoors = useCallback((target: EventTarget | null) => target instanceof Element && target.closest("[data-desk-doors]") !== null, [])
  const closeDoors = useCallback(() => setDoors(false), [])
  useDismiss(doors, insideDoors, closeDoors)
  const [browsing, setBrowsing] = useState(false)
  /* One listing of this Worker's tree, read by the file region's tree and
     by ⌘P's door alike — and asked for only once one of them is looking.
     A Worker opened as a conversation alone lists nothing (DK-08): a desk
     with no file region on it has no tree to draw. */
  const listings = useListings(session.id, root, dispatchRef, opened.includes("files") || browsing)
  /* An agent says it moved this Worker's tree (DK-12). What was not there
     may be now, so every card the desk had written off is given back its
     chance; the folders are listed again down in the tree, which is where
     the expanded ones are known. */
  const treeMoved = allTreeMoved?.[session.id]
  useEffect(() => {
    setMissing((held) => (held.size === 0 ? held : new Set<string>()))
  }, [treeMoved])
  const openRegion = (key: string) => {
    setDoors(false)
    /* One settled arrangement carries both the opened region and its
       layout. On the iPad the requested region replaces its alternate. */
    const opening = openInArrangement(desk, key)
    let next = restoreRegion(opening.layout, key, opening.opened)
    const other = tablet ? ALTERNATE[key] : undefined
    if (other !== undefined && opening.opened.includes(other) && !next.tucked.includes(other)) next = tuckRegion(next, other)
    arrangeOn(opening, next)
  }
  /* A door is a toggle where the region is already standing: pressing the
     lit glyph puts the board on the rail, the way the shell's own board
     verb toggles (`menus.ts`). A door that lights up and then does nothing
     is not a door. */
  const toggleRegion = (key: string) => {
    setDoors(false)
    if (opened.includes(key) && !regions.tucked.includes(key)) arrange(tuckRegion(regions, key))
    else openRegion(key)
  }

  /* What the board's glyph says about the board: lit in the row, a dot on
     the rail, plain when the desk has none — and absent outright where the
     shell lent no whiteboard to place. */
  const boardDoor =
    Boards === undefined
      ? { state: "unavailable" as const, label: "No whiteboard here: the shell lent this desk none" }
      : !opened.includes("board")
        ? { state: "absent" as const, label: "Open the board · B" }
        : regions.tucked.includes("board")
          ? { state: "tucked" as const, label: "Bring the board back · B" }
          : { state: "open" as const, label: "Tuck the board · B" }

  /* An agent's stroke does NOT press this door (DK-08). The desk has no
     board mounted while the region is closed, so watching for a first
     stroke would mean mounting one to find out — the conjuring DK-02
     forbids — and a region arriving under your hands while you read a file
     is the desk moving itself. Lighting the glyph instead needs a fact the
     authored props do not carry (whether the session's boards hold any
     shapes); widening that contract is not this ticket's, and DK-08 says
     so rather than reaching past the seam for it. */

  /* The doors, in one menu. Two of them are real; the other two name the
     region they would open and why it is not there yet, rather than opening
     an empty box (SS-03 owns the browser; the terminal is the shell's own
     surface and no desk slot lends it). */
  /* A card is carried onto a board, so it can only be picked up where there
     IS one — open or tucked to the rail. Neither gesture conjures a board:
     with none on the desk there is nowhere for a card to go, and the desk
     says nothing rather than offering a drag that would fall on the floor
     (DK-04). */
  const hasBoard = Boards !== undefined && opened.includes("board")

  /** The card a selection makes: the file, the lines, and — only where it
   *  can be told truthfully — the revision the file read as when they were
   *  taken. No bytes: a card carries none, and nothing keeps a frozen copy
   *  (DK-04).
   *
   *  An UNSAVED selection carries no revision at all. The saved
   *  `baseRevision` is the hash of what is on disk, and the lines being
   *  carried are not in it — stamping the card with it would have it claim
   *  a revision whose content it does not hold, and the claim would look
   *  identical to a saved card's. The card still points at the file and the
   *  lines; it just makes no promise about what they said. */
  const cardOfShare = (share: FileEditorShare): CarriedCard => ({
    source: { machine: share.resource.machine, root: share.resource.root, path: share.resource.path },
    range: { from: share.range.start.line, to: share.range.end.line },
    ...(share.provenance.kind === "saved" ? { revision: share.provenance.revision } : {}),
  })
  /* A card added by a verb rather than a drag has no drop point, so the
     board places it: the same act, for a hand that cannot cross a rail
     (DK-04). Opening the board first is what makes the card visible — the
     verb is only offered where there is a board to open. */
  const setDropped = (card: CarriedCard) => {
    openRegion("board")
    setPlaced({ card, nonce: placedSerial.current + 1 })
    placedSerial.current += 1
  }
  const [placed, setPlaced] = useState<{ readonly card: CarriedCard; readonly nonce: number } | undefined>(undefined)
  const placedSerial = useRef(0)

  const regionDoors: readonly MenuItem[] = [
    files === undefined
      ? { label: "File…", kbd: "⌘P", disabled: true, title: NO_FILES }
      : { label: "File…", kbd: "⌘P", onSelect: () => { setDoors(false); setBrowsing(true) } },
    /* The same value the glyph reads, so the two doors onto one board can
       never say different things. */
    boardDoor.state === "unavailable"
      ? { label: "Board", kbd: "B", disabled: true, title: "The shell lent this desk no whiteboard." }
      : {
          label: boardDoor.state === "tucked" ? "Board (on the rail)" : "Board",
          kbd: "B",
          title: boardDoor.label,
          onSelect: () => toggleRegion("board"),
        },
    planNode === undefined
      ? { label: "Plan", disabled: true, title: "This Worker has no workflow to plan." }
      : { label: opened.includes("plan") && !regions.tucked.includes("plan") ? "Plan (standing)" : "Plan", title: "The workflow as one unit: its nodes, its edges, what flows", onSelect: () => toggleRegion("plan") },
    { label: "Web…", kbd: "⌘L", disabled: true, title: "No web region yet — SS-03 owns the browser surface." },
    { label: "Terminal", kbd: "⌘T", disabled: true, title: "No terminal region yet: the desk is lent no terminal surface." },
  ]

  /* The desk's peer regions (DK-01). Each is a node the row places, sizes
     and — past its floor — tucks to the rail; none of them is privileged by
     the layout, and the row keeps every one of them mounted while it is
     tucked, so a draft, a scroll position and a running terminal survive the
     trip to the rail and back. */
  const everyRegion: readonly DeskRegion[] = [
    {
      key: "files",
      name: "Files",
      icon: "file",
      keyLabel: "⌘P",
      min: REGION_MIN.files,
      minBlock: REGION_MIN_BLOCK.files,
      node: (
        <div data-desk-files="" className="@container/files flex min-h-0 min-w-0 flex-1 flex-col bg-surface">
        {files === undefined ? (
          /* A session with no root here (a Worker without a workspace yet,
             or in a foreign checkout) has no Files: said, never pretended. */
          <div data-desk-no-files="" className="flex min-h-[12rem] flex-1 flex-col">
            <EmptyState icon="file">{NO_FILES}</EmptyState>
          </div>
        ) : (
          <>
        {/* The drawing's path bar (36px): the file, where it stands, the
            word for what has happened to it, then the quiet glyphs. */}
        <div className="flex h-9 flex-none items-center gap-1 border-b border-line bg-paper pl-3 pr-1 touch:h-11" data-desk-path-bar="">
          <Icon name="file" size={13} className="flex-none text-faint" />
          {/* The name is the half that must survive: the path ellipsises at
              its START (the drawing's own rule — an RTL box around an
              isolated `bdi`, so the words keep their order and only the
              folders are eaten), because on touch there is no hover to
              fall back on the title. */}
          {/* The path bar IS the file's handle, the way a file explorer's
              tab is: pick it up here and drop it on the board (DK-04). Only
              where there is a board to drop it on. */}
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
              onClick={() => (findOpen ? closeFind() : setFindOpen(true))}
            />
          </span>
          <IconButton name="panel_left" label={treeOpen ? "Hide the file tree" : "Show the file tree"} active={treeOpen} size={13} box={smallBox} onClick={() => setTreeOpen((held) => !held)} />
          {/* The file's own `⋯`: the drag's equivalent for a hand that cannot
              carry a tab across a rail (DK-04). Only where there is a board,
              and only while a file is open — it is the open file the verb
              names. */}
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
          {/* The cue's door while its file is elsewhere — or its lines are
              scrolled off. It stands only while the cue itself does: folding
              the cue takes the glyph with it (DK-03). */}
          {cueShown === undefined ? null : (
            <IconButton name="arrow_ur" label={`Reveal the agent's lines · ${baseName(cueShown.path)}`} size={13} box={smallBox} onClick={() => revealCue(cueShown)} />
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
          <div className="flex h-8 flex-none items-center gap-1 border-b border-line bg-paper pl-3 pr-1 touch:h-11" data-desk-find="">
            <Icon name="search" size={12} className="flex-none text-faint" />
            <input
              type="search"
              aria-label="Find in file"
              placeholder="Find"
              autoFocus
              value={query}
              className={cx("h-6 min-w-0 flex-1 border-0 bg-transparent text-ui text-ink outline-none placeholder:text-faint touch:h-9 touch:text-touch", FOCUS_RING)}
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
            <span className="flex-none whitespace-nowrap font-mono text-fact text-muted" data-desk-find-count="">
              {found === null ? "" : found.matches === 0 ? "No matches" : `${found.index} of ${found.matches}`}
            </span>
            <IconButton name="chevron_d" label="Next match" size={13} box={smallBox} disabled={query === ""} onClick={() => nextFind(query)} />
            <IconButton name="x" label="Close find" size={13} box={smallBox} onClick={closeFind} />
          </div>
        ) : null}
        {/* The pane's quiet second line: present only while it has words. */}
        <div role="status" aria-live="polite" data-desk-files-status="" className={cx("flex-none truncate border-b border-line bg-paper px-3 py-[3px] text-meta empty:hidden", filesStatus?.amber === true ? "text-amber" : "text-muted")}>
          {filesStatus?.text}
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
                touch={touch}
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
                {...(reveal === undefined ? {} : { reveal })}
                {...(cueMark === undefined ? {} : { cue: cueMark })}
                onCueDismissed={foldCue}
                onCueMarked={({ nonce, applied }) => {
                  if (applied || cueShown === undefined || cueShown.at !== nonce || cueShown.range === undefined) return
                  /* The file no longer has those lines, so there is nothing to
                     point at and nothing to dismiss: saying so IS the cue's
                     outcome, and the cue folds with it. It is said here rather
                     than off the Reveal press, so a cue that cannot land on
                     the file already open says so too, instead of leaving a
                     glyph that could only ever repeat this sentence. */
                  setFilesStatus(said(`${baseName(cueShown.path)} no longer has ${rangeWords(cueShown.range)} as it stands now — the file changed since the cue.`, true))
                  foldCue()
                }}
                onRevealed={({ nonce, applied }) => {
                  /* Only the success: a reveal is always a standing cue's, so
                     a refused one is `onCueMarked`'s to say. A refused OPEN is
                     neither — the reveal is withdrawn there and the cue
                     stands, so pressing again after a discard works. */
                  if (!applied || reveal === undefined || reveal.nonce !== nonce) return
                  setFilesStatus(said(`Revealed ${rangeWords(reveal.range)} of ${baseName(reveal.resource.path)}.`))
                }}
                {...(find === undefined ? {} : { find })}
                onFound={({ nonce, matches, index }) => {
                  if (find !== undefined && find.nonce === nonce) setFound({ matches, index })
                }}
              />
            )}
          </div>
        </div>
          </>
        )}
        </div>
      ),
    },
    {
      key: "board",
      name: "Board",
      icon: "shapes",
      keyLabel: "B",
      min: REGION_MIN.board,
      minBlock: REGION_MIN_BLOCK.board,
      node: (
        <div data-desk-board="" className="flex min-h-0 min-w-0 flex-1 flex-col">
          {/* The region is only in the row when the shell lent a whiteboard
              and its door was pressed, so this is never a dead box. */}
          {Boards === undefined ? null : (
            <Boards
              address={{ session: session.id }}
              /* A card names a file, and the only place Tend shows a file is
                 a desk — so the board hands the press back here and the file
                 region opens it, at its lines where it has them (DK-04). */
              {...(placed === undefined ? {} : { place: placed })}
              /* What the board draws on each card, and never works out
                 itself (DK-12): `here` costs nothing and is the answer for
                 every card nobody has tried, so a board of cards makes no
                 reads. The desk knows the other two — another machine is a
                 comparison, and a path that would not read is remembered
                 from the press that found out. */
              reachOf={(source) =>
                source.machine !== session.machine ? "away" : missing.has(resourceKey(source)) ? "gone" : "here"
              }
              onOpenCard={(card) => {
                /* A card is a DOOR, like the cue and like ⌘P's picker: the
                   file region it sends the file to may not be standing, and
                   on a tablet it is guaranteed not to be — asking for the
                   board there puts the file on the rail (DK-06). Loading a
                   file into a region nobody can see is the same failure
                   DK-08 fixed for the agent's reveal, and being the same
                   `openRegion` it is remembered the same way. */
                openRegion("files")
                /* A card naming another machine is not a failure to report
                   as one: the agent meant it, and a file on another box is
                   a reasonable thing for a conversation to hold (DK-12).
                   The desk says so in its own words rather than asking for
                   a read it knows will be refused — a context may only read
                   its own machine, so the backend's sentence about machine
                   identity would be the truth told the wrong way round. */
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
                  /* A card knows line numbers and no columns, so the editor
                     takes those lines entire — otherwise a card for one line
                     would open as a caret and one for 12–40 would leave 40
                     out (DK-04). */
                  range: { start: { line: card.range.from, column: 0 }, end: { line: card.range.to, column: 0 } },
                  whole: true,
                  nonce: ++revealSerial.current,
                })
              }}
            />
          )}
        </div>
      ),
    },
    {
      key: "plan",
      name: "Plan",
      icon: "map",
      min: REGION_MIN.plan,
      minBlock: REGION_MIN_BLOCK.plan,
      node: (
        <div data-desk-plan-region="" className="flex min-h-0 min-w-0 flex-1 flex-col bg-surface">
          {planNode}
        </div>
      ),
    },
    {
      key: "chat",
      name: "Conversation",
      icon: "leaf",
      keyLabel: "⌘J",
      min: REGION_MIN.chat,
      minBlock: REGION_MIN_BLOCK.chat,
      /* A tucked conversation says it has moved since it went to the rail:
         the wire carries no per-conversation unread count (the kit's own
         `unread` dot is scoped to inbox rows), so the desk derives one
         honestly from the revision it had when it was tucked. */
      ...(chatActivity ? { dot: "unread" as const } : {}),
      node: (
        <div data-desk-chat="" className="flex min-h-0 min-w-0 flex-1 flex-col">
        <DeskCueContext.Provider value={{ Next: toolBody, onReveal: revealReceipt }}>
        <Conversation
          {...(toolBody === undefined ? {} : { presentation: { ToolBody: DeskCueToolBody } })}
          sessionId={session.id}
          attach={attach}
          {...(headNode === undefined ? {} : { head: headNode })}
          /* The drawing's card: what rides with the next message, directly
             above the composer where the message is written. */
          composerLead={attachment === null ? undefined : (
          <div className="mt-2 flex flex-none flex-wrap items-center gap-2 rounded-card border border-line bg-card px-3 py-[6px] text-meta text-ink" data-desk-attachment="">
            {/* Two lines, never one truncating one: what the card holds can
                ellipsise, but what it DOES is the only thing that explains
                the card, so it stands on a line of its own and always
                prints — at 390px as at 1440. */}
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
    },
  ]

  /* Only what was opened stands in the row — and the board is not built at
     all while it is closed, so a desk with no board asks the shell for no
     whiteboard. */
  /* The arrangement already stands the conversation last, so the row reads
     it at the right edge — and portrait, the same order turned down, reads
     the content above the conversation. */
  const deskRegions = opened.flatMap((key) => everyRegion.filter((region) => region.key === key))

  return (
    <div
      ref={deskRef}
      tabIndex={-1}
      data-worker-desk={session.id}
      className="@container/desk flex min-h-0 min-w-0 flex-1 flex-col bg-paper text-ink"
      /* ⌘J brings the conversation back, focused in its composer, from any
         arrangement (§12a). The binding is the DESK's, not the window's: two
         desks in split tiles must not both answer one press, so it listens
         where the focus already is. A shell-wide keymap is DK-02's. */
      onKeyDown={(event) => {
        const command = event.metaKey || event.ctrlKey
        const key = event.key.toLowerCase()
        /* The desk's own bindings (DK-01's ⌘J, DK-02's ⌘P / B / ⌘L / ⌘T).
           They are the DESK's, not the window's: two desks in split tiles
           must not both answer one press, so they listen where the focus
           already is. A shell-wide keymap is still owed. */
        if (command && key === "j") {
          event.preventDefault()
          /* Opening, not just untucking: a desk whose conversation is not
             on it at all is still one press from having it back. */
          openRegion("chat")
          /* The composer is the shell's: the desk reaches for the field it
             renders rather than owning focus. After the row has placed it. */
          window.setTimeout(() => deskRef.current?.querySelector<HTMLTextAreaElement>("[data-desk-chat] textarea")?.focus(), 0)
          return
        }
        if (command && key === "p") {
          event.preventDefault()
          /* A Worker with no workspace has no files to browse; the desk
             says so where it says everything else about this file region. */
          if (files === undefined) setFilesStatus(said(NO_FILES, true))
          else setBrowsing(true)
          return
        }
        /* ⌘L and ⌘T are the web and terminal regions' keys and are NOT
           bound: neither region exists yet, and taking the browser's own
           address bar and new tab to show a dimmed menu row costs more than
           it says. The `+` menu prints both keys beside what owns them. */
        /* `B` is a bare key: only when nothing is being typed into — the
           editor's surface is a contenteditable, not an input. */
        const target = event.target instanceof HTMLElement ? event.target : null
        const typing = target !== null && (["INPUT", "TEXTAREA"].includes(target.tagName) || target.isContentEditable)
        if (!command && key === "b" && !typing && Boards !== undefined) {
          event.preventDefault()
          openRegion("board")
        }
      }}
    >
      {/* One header, the kit's own (PageHeader, 50px; the phone's 48px screen
          bar is the same component under its `phone` prop, which is why the
          rule is handed to it and never forked in JavaScript): the session's
          name over its crumb line, the verbs at the right. On the phone the
          shell's screen bar already carries that name, so the title block
          hides by a class and the verbs take the row. The language server's
          word is not restated here: the editor prints it where completion
          happens, and the shell's own status strip carries the draw's. */}
      <PageHeader title={titleOf(session)} sub={crumb === undefined ? `Pairing · ${session.machine}` : crumb(session)} phone={phone} className="phone:hidden">
        <span aria-hidden="true" className="hidden flex-1 phone:block" />
        {/* One state, one word: the phone keeps the kit's dot and reads the
            word out rather than printing it beside a 44px Layout. */}
        <StateWord state={life} className="flex-none">
          <span className="phone:sr-only">{stateWord}</span>
        </StateWord>
        {/* The board keeps a door of its own — Brian: "I love that the CTA
            right now is a logo and not an 'Open board' text" — and the glyph
            carries its state: lit while it stands in the row, a dot while it
            is on the rail, plain when the desk has no board at all. */}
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
          {boardDoor.state === "tucked" ? (
            <span aria-hidden="true" className="pointer-events-none absolute right-[3px] top-[3px]" data-desk-board-tucked="">
              <StateDot state="unread" />
            </span>
          ) : null}
        </span>
        {/* Every other region opens through one door: the menu says what a
            desk can hold, and what it cannot hold yet, in one place. */}
        <span className="relative flex-none" data-menu-trigger={doors ? "" : undefined}>
          <IconButton name="plus" label="Open a region" title="Open a region" active={doors} size={touch ? 18 : 14} box={boxSize} onClick={() => setDoors((held) => !held)} />
          {doors ? (
            <span className="absolute right-0 top-8 z-[4]" data-desk-doors="">
              <Menu label="Open a region" items={regionDoors} />
            </span>
          ) : null}
        </span>
        <IconButton name="x" label="Back to the board" size={touch ? 18 : 14} box={boxSize} onClick={stage.close} />
      </PageHeader>
      {frame === null ? null : (
        <Banner tone={frameBusy ? "warn" : "lost"} busy={frameBusy} title={frame.detail}>
          {frame.kind} · {frame.detail}
        </Banner>
      )}
      {/* The desk you left, minus what this one could not stand up (DK-08).
          It opens on what it can and says the rest here — above the row, so
          a desk that lost its file region still has somewhere to say so.
          Dismissible: it is a note about one arrival, not a condition. */}
      {restorationNotes.length === 0 ? null : (
        <div role="status" data-desk-dropped={restorationNotes.length} className="flex min-h-8 flex-none items-center gap-2 border-b border-line bg-paper px-3 pr-1 text-meta text-amber phone:min-h-11 phone:flex-wrap phone:py-1">
          <span className="min-w-0 flex-1 truncate phone:whitespace-normal" title={restorationNotes.join(" ")}>
            The desk you left did not all come back. {restorationNotes.join(" ")}
          </span>
          <IconButton name="x" label="Dismiss" size={13} box={smallBox} onClick={() => setRestorationNotes([])} />
        </div>
      )}
      {/* A closed or tucked file region has no visible path bar. Keep the
          cue's explicit door reachable there; once the file stands, its
          editor and path bar carry the cue without a second banner. */}
      {cueShown !== undefined && (!opened.includes("files") || regions.tucked.includes("files")) ? (
        <div role="group" aria-label="Agent reveal cue" data-desk-cue={cueShown.at} className="flex min-h-8 flex-none items-center gap-2 border-b border-line bg-accent-wash pl-3 pr-1 text-meta text-ink touch:min-h-11">
          <span className="min-w-0 flex-1 truncate">{cueShown.by === "agent" ? "The agent" : "The context"} points at {baseName(cueShown.path)}</span>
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
          peekAt={transport.load}
          shown={shown}
          phone={phone}
          onClose={() => setBrowsing(false)}
          onOpen={(path) => {
            setBrowsing(false)
            openRegion("files")
            openFile({ machine: session.machine, root, path })
          }}
        />
      ) : null}
      {/* One row, standing whichever way ITS OWN BOX does — across where the
          box holds the regions' widths, down where it holds their heights
          instead, stacked where it holds neither (DK-11). The desk does not
          tell it: a desk in Split View is not the screen, so the screen's
          turn was the wrong thing to read. `stacked` stays a prop because
          the phone's scroll is a product rule, not a size. */}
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

/* ————— one listing of the tree, for everything that reads it ————— */

type Listing =
  | { readonly kind: "loading" }
  | { readonly kind: "loaded"; readonly answer: FilesListAnswer }
  | { readonly kind: "failed"; readonly message: string }

/**
 * The Worker's folders, listed once each and kept — read by the tree in the
 * file region AND by ⌘P's door, which are two views of one filesystem and
 * must not disagree about what is in it or ask for it twice. A folder is
 * asked for the first time something looks at it; `refresh` starts over.
 */
function useListings(
  sessionId: string,
  root: string | null,
  dispatchRef: { readonly current: Dispatch },
  /** Whether anything on this desk is looking at the tree. False on a
   *  Worker whose desk is a conversation alone, and then the root itself
   *  is never asked for (DK-08). */
  wanted: boolean,
) {
  const [listings, setListings] = useState<ReadonlyMap<string, Listing>>(() => new Map())
  /* One generation per root: a listing answered for the root before lands
     nowhere. */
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

  /* A new root is a new tree: what was listed for the one before is not
     this one's, and the root itself is asked for again — the first time
     something on the desk looks at it, and not before. */
  useEffect(() => {
    generation.current += 1
    setListings(new Map())
    if (wanted) list("")
  }, [list, wanted])

  const refresh = useCallback(
    (open: readonly string[]) => {
      generation.current += 1
      setListings(new Map())
      list("")
      for (const path of open) list(path)
    },
    [list],
  )

  /** Ask for a folder nobody has looked at yet. */
  const reach = useCallback(
    (path: string) => {
      setListings((held) => {
        if (!held.has(path)) list(path)
        return held
      })
    },
    [list],
  )

  return { listings, list, reach, refresh }
}

/** What the door's peek shows of a file: enough to recognise it, never a
 *  reading surface — the file region is that. */
const PEEK_LINES = 40

/** A row of the tree: 28px, 44 under a finger — the stylesheet's rule. */
const ROW = "h-7 touch:h-auto touch:min-h-11 touch:py-2"

function FileTree({
  root,
  rootLabel,
  current,
  onOpen,
  listings,
  moved,
  touch,
}: {
  /** The Worker's own root name, or null while it has no workspace here. */
  readonly root: string | null
  /** The word for that root, as the draw labels it. */
  readonly rootLabel: string
  /** The open file's path under this root, or null. */
  readonly current: string | null
  readonly onOpen: (path: string) => void
  readonly listings: ReturnType<typeof useListings>
  /** Changes when an agent says it moved the tree (DK-12): the same folders
   *  are listed again, the open ones included. Undefined until one does. */
  readonly moved?: string
  /** A finger presses these rows: a phone's or an iPad's (DK-06). */
  readonly touch: boolean
}) {
  const { listings: folders, list, refresh } = listings
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set())
  const [filter, setFilter] = useState("")
  /* Which folds are open, read by the re-list above without making it run
     again every time one is turned. */
  const expandedRef = useRef(expanded)
  expandedRef.current = expanded

  /* What the fold below has already followed, and what is listed right now:
     both read from a ref, so following a file never depends on — and never
     re-runs with — the listings that answer while it happens. */
  const listingsRef = useRef(folders)
  listingsRef.current = folders
  const followed = useRef<string | null>(null)

  /* A new root is a new tree: the folds it had were the tree before's. */
  useEffect(() => {
    followed.current = null
    setExpanded(new Set())
  }, [root])

  /* An agent moved the tree (DK-12). The folds stand — they are where the
     person was looking, and a checkout does not change that — but what is
     IN them is asked for again, the open ones included. `moved` is
     undefined until an agent first says so, and the effect that runs on
     mount for that undefined does nothing but list what is already listed. */
  const first = useRef(true)
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    refresh([...expandedRef.current])
  }, [moved, refresh])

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
    if (opening && !folders.has(path)) list(path)
  }

  const rowClass = cx("flex w-full cursor-pointer items-center gap-[6px] rounded-press border-0 bg-transparent text-left text-ui text-ink hover:bg-hover touch:text-touch", ROW, FOCUS_RING)
  const noteClass = cx("flex items-center gap-[6px] text-meta", ROW)

  const renderListing = (path: string, depth: number): ReactNode => {
    const listing = folders.get(path)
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
          <Press size={touch ? "touch" : "sm"} kind="ghost" onClick={() => list(path)}>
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
              <div key={child} data-desk-folder={child}>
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
  const loaded = [...folders.entries()].filter((entry): entry is [string, Extract<Listing, { kind: "loaded" }>] => entry[1].kind === "loaded")
  const matches =
    needle === ""
      ? null
      : loaded
          .flatMap(([path, listing]) => listing.answer.entries.filter((entry) => entry.kind === "file").map((entry) => (path === "" ? entry.name : `${path}/${entry.name}`)))
          .filter((full) => fold(full).includes(needle))
          .sort()

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-desk-tree="">
      <div className="flex h-6 flex-none items-center gap-2 px-2 touch:h-11">
        {/* The reference's tree head: the Worker's root as an eyebrow. */}
        <span className="min-w-0 truncate text-eyebrow uppercase text-muted" data-desk-root="">
          {rootLabel}
        </span>
        <span className="flex-1" />
        <IconButton name="refresh" label="List the folders again" size={13} box={touch ? 44 : 22} disabled={root === null} onClick={() => refresh([...expanded])} />
      </div>
      {root === null ? null : (
        <div className="flex flex-none items-center gap-[6px] px-2 pb-1">
          <Icon name="search" size={11} className="flex-none text-faint" />
          <input
            type="search"
            aria-label="Filter files"
            placeholder="Filter"
            value={filter}
            className="h-5 min-w-0 flex-1 border-0 bg-transparent text-meta text-ink outline-none placeholder:text-faint touch:h-9 touch:text-touch"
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
            <div className={cx(noteClass, "px-2 text-muted")} data-desk-filter-note="">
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

/* ————— ⌘P: the file door, which browses as well as finds ————— */

/**
 * The desk's way into a file (DK-02). It is a path field over the Worker's
 * own machine, and it does two things at once because a person arriving
 * knows one of two things — the name of a file, or where they want to look:
 *
 * - **Finding.** What is typed filters the folder in view by name.
 * - **Browsing.** A path ending in `/` lists that folder. `→` on a folder
 *   walks into it, `←` walks back up, and the crumb over the list says
 *   where you are. A folder is listed once and kept, so walking back is
 *   instant and asks the daemon nothing.
 *
 * Beside the list, a **peek**: the highlighted file's first lines, read
 * through the same `filesRead` the editor uses, so choosing is a look
 * rather than a guess. The peek is what the highlighted row is; moving the
 * highlight cancels a read that has not landed.
 */
function FileDoor({
  machine,
  root,
  rootLabel,
  listings,
  peekAt,
  shown,
  phone,
  onOpen,
  onClose,
}: {
  readonly machine: string
  readonly root: string
  readonly rootLabel: string
  /** The desk's one listing of this tree — the same the file region's tree
     reads, so the two never disagree and no folder is asked for twice. */
  readonly listings: ReturnType<typeof useListings>
  /** The editor's own read, for the peek: one loader, one cancellation
     story, and the signal a moved highlight aborts with. */
  readonly peekAt: (resource: FileEditorResource, signal: AbortSignal) => Promise<{ readonly text: string }>
  /** What the editor already shows, if anything: peeking that file would
     read what is already on screen (and would show the saved text under an
     unsaved draft), so the door does not. */
  readonly shown: FileEditorResource | null
  readonly phone: boolean
  readonly onOpen: (path: string) => void
  readonly onClose: () => void
}) {
  /* Where the door is looking, and what was typed into it. The folder is
     the part up to the last `/`; the rest filters what it holds. */
  const [query, setQuery] = useState("")
  const [at, setAt] = useState(0)
  const [peek, setPeek] = useState<{ readonly path: string; readonly text: string } | null>(null)
  const { listings: folders, list, reach } = listings

  const cut = query.lastIndexOf("/")
  const folder = cut === -1 ? "" : query.slice(0, cut)
  const needle = fold(cut === -1 ? query : query.slice(cut + 1))

  /* Each folder is asked for once, the first time anything looks at it —
     the tree's folds and this door's walk share both the asking and the
     answer. */
  useEffect(() => {
    reach(folder)
  }, [folder, reach])

  const listing = folders.get(folder)
  const rows =
    listing?.kind === "loaded"
      ? listing.answer.entries.filter((entry) => needle === "" || fold(entry.name).includes(needle))
      : []
  const here = Math.min(at, Math.max(0, rows.length - 1))
  const highlighted = rows[here]
  const pathOf = (name: string) => (folder === "" ? name : `${folder}/${name}`)

  /* The peek: the highlighted file, read through the editor's own loader
     and cancelled the moment the highlight moves on — a read that lands
     late for a row nobody is on any more says nothing, and a held ↓ does
     not leave a hundred reads running behind it. */
  const name = highlighted?.kind === "file" ? highlighted.name : null
  useEffect(() => {
    if (name === null) {
      setPeek(null)
      return
    }
    const path = folder === "" ? name : `${folder}/${name}`
    const stop = new AbortController()
    void peekAt({ machine, root, path }, stop.signal).then(
      (answer) => setPeek({ path, text: answer.text.split("\n").slice(0, PEEK_LINES).join("\n") }),
      () => {
        /* Cancelled, refused, or gone: the peek says nothing rather than
           guessing, and the row itself already names the file. */
        if (!stop.signal.aborted) setPeek(null)
      },
    )
    return () => stop.abort()
  }, [name, folder, machine, root, peekAt])

  const walkInto = (name: string) => {
    setQuery(`${pathOf(name)}/`)
    setAt(0)
  }
  const walkUp = () => {
    const above = folder.lastIndexOf("/")
    setQuery(above === -1 ? "" : `${folder.slice(0, above)}/`)
    setAt(0)
  }

  /** What a row DOES — the one answer a press and a keypress both take
   *  (review, #109). A link is listed and not followed, so it carries no
   *  action and is drawn refused; Enter has to refuse it for the same
   *  reason, rather than opening what the list says it will not. */
  const runFor = (entry: FilesListEntry): (() => void) | undefined =>
    entry.kind === "directory" ? () => walkInto(entry.name) : entry.kind === "file" ? () => onOpen(pathOf(entry.name)) : undefined

  /** And the highlighted row's, whatever the palette is showing. A refused
   *  folder draws one enabled row — *↵ to ask again* — which is an action
   *  like any other; Enter used to look for it among the entries, find none,
   *  and do nothing at all. */
  const activate: (() => void) | undefined =
    listing?.kind === "failed" ? () => list(folder) : highlighted === undefined ? undefined : runFor(highlighted)

  return (
    <div className="absolute inset-0 z-[5] flex items-start justify-center bg-paper-deep/60 pt-[10vh]" data-desk-file-door="" onClick={onClose}>
      <div className="flex gap-3 phone:flex-col" onClick={(event) => event.stopPropagation()}>
        <Palette
          query={query}
          onQuery={(next) => {
            setQuery(next)
            setAt(0)
          }}
          /* `shell` is the ⌘K geometry — and the only size whose field
             takes focus as it opens, which is the whole point of a door
             you reach by pressing a key. */
          size={phone ? "phone" : "shell"}
          onCancel={onClose}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault()
              setAt((held) => Math.min(held + 1, Math.max(0, rows.length - 1)))
            } else if (event.key === "ArrowUp") {
              event.preventDefault()
              setAt((held) => Math.max(held - 1, 0))
            } else if (event.key === "ArrowRight" && highlighted?.kind === "directory") {
              event.preventDefault()
              walkInto(highlighted.name)
            } else if (event.key === "ArrowLeft" && folder !== "") {
              event.preventDefault()
              walkUp()
            } else if (event.key === "Enter") {
              event.preventDefault()
              activate?.()
            } else if (event.key === "Escape") {
              event.preventDefault()
              onClose()
            }
          }}
          sections={[
            {
              /* Where you are, always: the root's word, then the folder. */
              label: folder === "" ? rootLabel : `${rootLabel} · ${folder}`,
              rows:
                listing?.kind === "failed"
                  ? [{ icon: "file", label: listing.message, sub: "↵ to ask again", onSelect: activate }]
                  : listing === undefined || listing.kind === "loading"
                    ? [{ icon: "file", label: "Listing…", disabled: true }]
                    : rows.length === 0
                      ? [{ icon: "file", label: needle === "" ? "Empty folder" : `Nothing here matches “${needle}”`, disabled: true }]
                      : [
                          ...rows.map((entry, index) => ({
                            id: `door-${entry.name}`,
                            icon: entry.kind === "directory" ? ("chevron_r" as const) : ("file" as const),
                            label: entry.name,
                            /* A link is listed and not followed, exactly as
                               the tree lists it: the door and the tree say
                               the same thing about the same folder. */
                            ...(entry.kind === "directory" ? { kbd: "→" } : entry.kind === "file" ? {} : { sub: entry.kind, disabled: true }),
                            selected: index === here,
                            onHover: () => setAt(index),
                            onSelect: runFor(entry),
                          })),
                          /* A folder the daemon cut short says so here too,
                             or ⌘P quietly tells you a file does not exist. */
                          ...(listing.answer.truncated
                            ? [{ icon: "file" as const, label: `Showing the first ${listing.answer.limit} entries; the folder holds more.`, disabled: true }]
                            : []),
                        ],
            },
          ]}
          foot={
            <span data-desk-door-foot="">
              A path ending in <span className="font-mono">/</span> lists that folder · → walks in · ← walks up · ↵ opens
            </span>
          }
        />
        {/* The peek stands beside the list on the desk; the phone has no
            room beside anything, so it goes under. */}
        {peek === null ? null : (
          <div className="max-h-[46vh] w-[420px] overflow-hidden rounded-card border border-line bg-surface phone:w-full" data-desk-door-peek={peek.path}>
            <div className="truncate border-b border-line bg-paper px-3 py-[6px] font-mono text-fact text-muted">{peek.path}</div>
            <pre className="m-0 overflow-hidden px-3 py-2 font-mono text-fact leading-[1.5] text-ink">{peek.text}</pre>
          </div>
        )}
      </div>
    </div>
  )
}
