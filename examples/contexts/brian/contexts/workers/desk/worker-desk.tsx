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
  useScreen,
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
import { cueResource, draftStoreFor, randomId, resourceKey, sameResource, transportFor, type HistoricalReads } from "./desk-transport"

import { baseName, rangeWords, type DeskFiles, type DeskRange, type DeskReveal, type FileCueReceipt, type FilesGrepAnswer, type FilesSymbolsAnswer } from "../lib/desk-types"

import { settleFile, type DeskArrangement, type DeskCapacity } from "./desk-arrangement"
import { listenForCompose } from "./desk-compose-key"
import { useDeskStanding, type Standing } from "./desk-standing"

import { ROW_WORD, sessionLife } from "./worker-life"

export { decodeCompleteAnswer, decodeListAnswer, decodeReadAnswer, decodeSaveAnswer } from "./desk-answers"
export { fileBlockOf, type DeskAttachment } from "./desk-attachment"

/** The desk is region-agnostic: whatever the owner draws, its sessions and
 *  dispatch are the kit's own shapes. */
type Props = DeskProps<unknown, unknown>
export type DeskSession = Props["sessions"][number]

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
   *  This is the agent's word, not a watcher: Tend watches no filesystem.
   *  The desk's other ear is git's own answer changing (`useTreeStatus`,
   *  polled while the file region is looking), which is how a checkout
   *  made in someone's own terminal is seen — on the next poll, and not at
   *  all while nothing on the desk is looking at the tree. */
  readonly treeMoved?: Readonly<Record<string, string>>
  /** The line under the session's name: `Pairing · machine` by default.
   *  `label` is the root's word as the tree wears it now — the repository
   *  and the branch git says it is on, once git has answered; the draw's
   *  own label until then; undefined for a Worker with no Files. */
  readonly crumb?: (session: DeskSession, label: string | undefined) => string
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
export { cueChip } from "../lib/desk-types"

/* ————— small words ————— */

export const titleOf = (session: DeskSession): string => (session.displayName.length > 0 ? session.displayName : session.id)

const isNotOnDisk = (message: string | undefined): boolean => /ENOENT|no such file/i.test(message ?? "")
/** Whether an event's target stands inside what the selector names — the
 *  dismissal question every menu on the desk asks. */
const isInside = (selector: string) => (target: EventTarget | null): boolean => target instanceof Element && target.closest(selector) !== null
const insideFileMenu = isInside("[data-desk-file-menu], [data-desk-file-menu-trigger]")
const insideDoors = isInside("[data-desk-doors]")

/** The board's glyph, by where the board stands: lit in the row, a dot on
 *  the rail, plain when the desk has none — a dot too when a drawing is
 *  waiting behind a door nobody has pressed (DK-08) — and absent outright
 *  where the shell lent no whiteboard to place. */
const BOARD_DOOR: Readonly<Record<Standing | "unavailable" | "waiting", { readonly state: "unavailable" | "absent" | "waiting" | "tucked" | "open"; readonly label: string; readonly row: string }>> = {
  unavailable: { state: "unavailable", label: "No whiteboard here: the shell lent this desk none", row: "Board" },
  closed: { state: "absent", label: "Open the board · B", row: "Board" },
  waiting: { state: "waiting", label: "Open the board · B — a drawing is waiting", row: "Board (a drawing is waiting)" },
  tucked: { state: "tucked", label: "Bring the board back · B", row: "Board (on the rail)" },
  standing: { state: "open", label: "Tuck the board · B", row: "Board" },
}

/** The historical cue as a standing one, for the same Reveal the agent's takes. */
const cueOfReceipt = (receipt: FileCueReceipt): DeskReveal => ({ root: receipt.target.root, path: receipt.target.path, at: receipt.at, by: "agent", ...opt("range", receipt.target.range) })
const BUFFER_NOT_AS_CUED = "The open buffer does not match this historical cue. Keep or discard your edits before returning."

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
 *  Either the numbers were wrong or that decision was; the person's call is that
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

/** The find's count: nothing until a search, then `3 of 12` or `No matches`. */
const foundWords = (found: { readonly matches: number; readonly index: number } | null): string => {
  if (found === null) return ""
  return found.matches === 0 ? "No matches" : `${found.index} of ${found.matches}`
}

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
  const standing = useDeskStanding({
    remembered: session.desk,
    revision: session.conversation?.revision ?? 0,
    capacity,
    openOn,
    given: givenArrangement,
    onArrangement,
    rememberDesk,
    tablet,
  })
  const { restored, desk, opened, regions, settle, arrange, standingOf, chatActivity } = standing
  const [restorationNotes, setRestorationNotes] = useState<readonly string[]>(() =>
    restored.arrangement.file !== undefined && root === null
      ? [...restored.dropped, `The file you left open could not be reopened — ${NO_FILES}`]
      : restored.dropped,
  )
  const [treeOpen, setTreeOpen] = useState(() => !phone)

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
          ...opt("note", cueShown.note),
          by: cueShown.by,
          nonce: cueShown.at,
        }
  /** A cue without lines: the open itself is the outcome to report. */
  const cueOpening = useRef<string | null>(null)

  const [query, setQuery] = useState("")
  const [findOpen, setFindOpen] = useState(false)
  /* A Markdown file read as prose rather than edited as source: the path
     bar's glyph turns it, and the choice stands for the desk's life — a
     person reading handoffs reads the next one the same way. Spelled here
     rather than imported: the kit's `isMarkdownPath` is newer than the
     installed app may be, and a name the installed kit lacks refuses the
     whole view — an unknown prop is merely ignored. */
  const [prose, setProse] = useState(false)
  const markdownShown = shown !== null && /\.(md|markdown|mdx)$/i.test(shown.path)
  const [fileMenu, setFileMenu] = useState(false)
  /* The file's ⋯ closes the way the doors do: Escape, or a press outside
     it — its trigger included, which toggles it itself. */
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
  const reachOf = (source: { readonly machine: string; readonly root: string; readonly path: string }): "here" | "away" | "gone" => {
    if (source.machine !== session.machine) return "away"
    return missing.has(resourceKey(source)) ? "gone" : "here"
  }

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
  const findField = useRef<HTMLInputElement | null>(null)
  const openFind = () => {
    if (requested === null) return
    setFindOpen(true)
    window.setTimeout(() => {
      findField.current?.focus()
      findField.current?.select()
    }, 0)
  }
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
  /** Whether the open buffer is the very bytes the historical cue looked at:
   *  clean, not mid-save, and read at the revision the receipt observed. */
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
    if (!isBufferAsCued(status, target, receipt)) {
      setFilesStatus(said(BUFFER_NOT_AS_CUED, true))
      return
    }
    revealCue(cueOfReceipt(receipt))
  }, [status, shown, requested])
  /* The row's word, by the row's rule (WK-02): the desk says of a Worker
     exactly what its row on the board said — settled, working, needs you,
     resting — never a second, process-only vocabulary. */
  const life = sessionLife(session)
  const stateWord = ROW_WORD[life]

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
  const closeDoors = useCallback(() => setDoors(false), [])
  useDismiss(doors, insideDoors, closeDoors)
  const [browsing, setBrowsing] = useState(false)
  /* One listing of this Worker's tree, read by the file region's tree and
     by ⌘P's door alike — and asked for only once one of them is looking.
     A Worker opened as a conversation alone lists nothing (DK-08): a desk
     with no file region on it has no tree to draw. */
  const looking = opened.includes("files") || browsing
  const listings = useListings(session.id, root, dispatchRef, looking)
  /* And what git says about it, asked while the same things are looking:
     the branch for the eyebrow, the marks for the rows, and the word that
     something moved. */
  const tree = useTreeStatus(session.id, root, dispatchRef, looking)
  /* An agent says it moved this Worker's tree (DK-12), or git did — a
     checkout, a commit, an edit in a terminal — which the desk noticed
     itself. Either way what was not there may be now, so every card the
     desk had written off is given back its chance; the folders are listed
     again down in the tree, which is where the expanded ones are known;
     and the open file is read again — a clean buffer takes the change, a
     dirty one is shown the conflict. One word for both, so the tree hears
     the two the same way. */
  const agentMoved = allTreeMoved?.[session.id]
  const treeMoved = agentMoved === undefined && tree.moved === 0 ? undefined : `${agentMoved ?? ""}·${tree.moved}`
  const failedRef = useRef(failed)
  failedRef.current = failed
  useEffect(() => {
    if (treeMoved === undefined) return
    setMissing((held) => (held.size === 0 ? held : new Set<string>()))
    /* The file the region holds but could not read is asked for again the
       same way — the editor re-reads only a file it has, so the desk asks
       for the one it does not (the card pressed before its file arrived). */
    if (failedRef.current !== null) setRetry((held) => held + 1)
  }, [treeMoved])
  /* And every path under the root as one list, for finding a file from
     anywhere in the tree: asked for while the same things are looking,
     and again each time the tree moves. */
  const fileIndex = useFileIndex(session.id, root, dispatchRef, looking, treeMoved)
  /* The door's two searches, as plain dispatches: lines holding words, and
     what the language server knows by a name — handed the file on screen
     so the server has a project to look in. */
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
  /* ⌘J's whole answer (DK-01): the conversation back on the desk — opening,
     not just untucking, so a desk whose conversation is not on it at all is
     still one press from having it back — with the focus in its composer.
     The composer is the shell's: the desk reaches for the field it renders
     rather than owning focus, after the row has placed it. */
  const compose = () => {
    openRegion("chat")
    window.setTimeout(() => deskRef.current?.querySelector<HTMLTextAreaElement>("[data-desk-chat] textarea")?.focus(), 0)
  }
  /* And from the rest of the window — the sidebar, a strip, no focus at
     all — the same answer, by the desk that last held the focus among the
     desks on screen: one behind another tab of its pane (`active` false)
     is still mounted and still listening, and must not answer. */
  const composeRef = useRef(compose)
  composeRef.current = compose
  const shownRef = useRef(active !== false)
  shownRef.current = active !== false
  useEffect(() => {
    const desk = deskRef.current
    if (desk === null) return
    return listenForCompose(desk, () => composeRef.current(), () => shownRef.current)
  }, [])

  /* An agent's stroke does NOT press this door (DK-08). The desk has no
     board mounted while the region is closed, so watching for a first
     stroke would mean mounting one to find out — the conjuring DK-02
     forbids — and a region arriving under your hands while you read a file
     is the desk moving itself. The glyph lights instead: the shell says
     whether the session holds a drawing (`conversation.drawing`, a fact and
     not the geometry), and a door with a drawing behind it and nobody's
     press on it wears a dot. A board on the rail already wears one. */
  const boardStanding = Boards === undefined ? "unavailable" : standingOf("board")
  const boardDoor = BOARD_DOOR[boardStanding === "closed" && session.conversation?.drawing === true ? "waiting" : boardStanding]

  /* The shell's own `⋯ → Open board` — a row's, a tab's, ⌘K's — lands here
     (DK-09): this desk draws its board as a region the shell's sheet never
     reaches, so the shell asks and the desk answers with the region. Once
     per request, by its id: the shell hands each request over exactly
     once, so a re-render with the same one is not a second press. */
  const boardRequestId = boardRequest?.id
  const answerBoard = useRef(() => {})
  answerBoard.current = () => { if (Boards !== undefined) standing.open("board") }
  useEffect(() => {
    if (boardRequestId !== undefined) answerBoard.current()
  }, [boardRequestId])

  /* The doors, in one menu. Two of them are real; the other two name the
     region they would open and why it is not there yet, rather than opening
     an empty box (SS-03 owns the browser; the terminal is the shell's own
     surface and no desk slot lends it). */
  /* A card is carried onto a board, so it can only be picked up where there
     IS one — open or tucked to the rail. Neither gesture conjures a board:
     with none on the desk there is nowhere for a card to go, and the desk
     says nothing rather than offering a drag that would fall on the floor
     (DK-04). */
  const hasBoard = Boards !== undefined && standingOf("board") !== "closed"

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
    setPlaced({ card, nonce: ++placedSerial.current })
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
      : { label: boardDoor.row, kbd: "B", title: boardDoor.label, onSelect: () => toggleRegion("board") },
    planNode === undefined
      ? { label: "Plan", disabled: true, title: "This Worker has no workflow to plan." }
      : { label: standingOf("plan") === "standing" ? "Plan (standing)" : "Plan", title: "The workflow as one unit: its nodes, its edges, what flows", onSelect: () => toggleRegion("plan") },
    { label: "Web…", kbd: "⌘L", disabled: true, title: "No web region yet — SS-03 owns the browser surface." },
    { label: "Terminal", kbd: "⌘T", disabled: true, title: "No terminal region yet: the desk is lent no terminal surface." },
  ]

  /* The desk's peer regions (DK-01). Each is a node the row places, sizes
     and — past its floor — tucks to the rail; none of them is privileged by
     the layout, and the row keeps every one of them mounted while it is
     tucked, so a draft, a scroll position and a running terminal survive the
     trip to the rail and back. */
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
              onClick={() => (findOpen ? closeFind() : openFind())}
            />
          </span>
          {markdownShown ? (
            <IconButton name="eye" label={prose ? "Edit the source" : "Read as prose"} active={prose} size={13} box={smallBox} onClick={() => setProse((held) => !held)} />
          ) : null}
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
              ref={findField}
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
              {foundWords(found)}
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
                status={tree.status}
                index={fileIndex}
                onAsk={tree.ask}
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
                {...(treeMoved === undefined ? {} : { refresh: treeMoved })}
                view={prose ? "preview" : "source"}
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
              reachOf={reachOf}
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
    }),
    plan: () => ({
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
    }),
    chat: () => ({
      key: "chat",
      name: "Conversation",
      icon: "leaf",
      keyLabel: "⌘J",
      min: REGION_MIN.chat,
      minBlock: REGION_MIN_BLOCK.chat,
      /* A tucked conversation says it has moved since it went to the rail:
         the wire carries no per-conversation unread count, so the desk
         derives one honestly from the revision it had when it was tucked. */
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
    }),
  }

  /* Only what was opened stands in the row — and the board is not built at
     all while it is closed, so a desk with no board asks the shell for no
     whiteboard. */
  /* The arrangement already stands the conversation last, so the row reads
     it at the right edge — and portrait, the same order turned down, reads
     the content above the conversation. */
  const deskRegions = opened.flatMap((key) => (REGION[key] === undefined ? [] : [REGION[key]()]))

  return (
    <div
      ref={deskRef}
      tabIndex={-1}
      data-worker-desk={session.id}
      className="@container/desk flex min-h-0 min-w-0 flex-1 flex-col bg-paper text-ink"
      /* ⌘J brings the conversation back, focused in its composer, from any
         arrangement (§12a). Here it is the DESK's binding, answering where
         the focus already is; the rest of the window is `listenForCompose`
         above, which lets exactly one desk answer. A shell-wide keymap for
         the other keys is DK-02's. */
      onKeyDown={(event) => {
        const command = event.metaKey || event.ctrlKey
        const key = event.key.toLowerCase()
        /* The desk's own bindings (DK-01's ⌘J, DK-02's ⌘P / B / ⌘L / ⌘T).
           They are the DESK's, not the window's: two desks in split tiles
           must not both answer one press, so they listen where the focus
           already is. A shell-wide keymap is still owed. */
        if (command && key === "j") {
          event.preventDefault()
          compose()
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
        phone={phone}
        className="phone:hidden"
      >
        <span aria-hidden="true" className="hidden flex-1 phone:block" />
        {/* One state, one word: the phone keeps the kit's dot and reads the
            word out rather than printing it beside a 44px Layout. */}
        <StateWord state={life} className="flex-none">
          <span className="phone:sr-only">{stateWord}</span>
        </StateWord>
        {/* The board keeps a door of its own — Brian: "I love that the CTA
            right now is a logo and not an 'Open board' text" — and the glyph
            carries its state: lit while it stands in the row, a dot while it
            is on the rail or while a drawing waits behind a door nobody has
            pressed (DK-08), plain when the desk has no board at all. */}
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
      {renameError === null ? null : <Banner tone="lost">{renameError}</Banner>}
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
      {cueShown !== undefined && standingOf("files") !== "standing" ? (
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
            /* A symbol or a line is a place in the file, and the editor
               is asked to select it the way a cue's Reveal is — once, by
               nonce, without taking focus. */
            if (range !== undefined) setReveal({ resource: target, range, nonce: ++revealSerial.current })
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
