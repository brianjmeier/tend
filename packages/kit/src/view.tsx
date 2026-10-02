/**
 * The view runtime a station's `tend.view.tsx` composes against — the half
 * of the old `tend/ui` that was never a component library: the §8 props
 * (`RegionProps`, `DeskProps`), the provider the shell wraps a region in,
 * the hooks that read it (`useStationView`, `useSessionAffordances`,
 * `useDispatch`), the controls a view runs its verbs through
 * (`useControls`), a selection over its rows (`useSelection`), and the
 * three pieces that land in the shell's title slot (`RegionIntake`,
 * `RegionActions`) or beside a verb (`Switch`, `Refusal`).
 *
 * Utilities only (h1 kit-first). Slice 6 moved these here from
 * `tend-ui.tsx` and deleted the rest of that file with `styles.css`
 * (ledger 116: tend/ui was legacy; stations import `tend/kit`).
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ComponentType,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react"
import { createPortal } from "react-dom"

import { Switch as BaseSwitch } from "@base-ui/react/switch"

import type { StationSearchPreview } from "../../protocol/src/presentation"
import type { ConversationPresentation } from "./conversation"
import type { SettingField } from "../../tend/src/settings"
import type { ConversationProgramsAnswer } from "../../tend/src/handle"
import type { BoardAddress, TendBoardStation, TendBoardSession, TendMailboxPage, TendMessageDelivery, TendUploadedFile } from "../../protocol/src/client"
import {
  EMPTY_SELECTION,
  pickKey,
  pruneSelection,
  selectAll,
  type SelectionGesture,
  type SelectionState,
} from "./selection"
import type { CarriedCard } from "./board-card"
import { Icon, type IconName, type ProgramIdentity } from "./icons"
import { Intake } from "./intake"
import { refusalOf } from "./intents"
import { Loader } from "./loader"
import { cx } from "./cx"
import { FOCUS_RING, Press } from "./primitives"
import { ProgramPicker, PROVIDER_FIELD_LABEL } from "./program-menu"
import { useDismiss } from "./use-dismiss"
import { useScreen } from "./screen"

/* The wire's own shapes a view reads (the same names `tend/ui` served). */
export type {
  BoardAddress,
  TendBoardStation,
  TendBoardMachinePin,
  TendBoardSession,
  TendStationAction,
  TendMailboxPage,
  TendSessionMessage,
} from "../../protocol/src/client"
export type { FrameKind } from "../../protocol/src/wire-vocabulary"

/* ————— the §8 props ————— */

export type RegionProps<Region = unknown, Card = unknown> = {
  draw: Region | null
  sessions: Array<{
    id: string
    inputRevision?: number
    displayName: string
    subtitle?: string
    /** What the session is on: `{kind, id, url?, target?}` chips. */
    refs?: Array<{ kind: string; id: string; url?: string; target?: { station: string; desk: string } }>
    alive: boolean
    machine: string
    terminal: string
    mail: { revision: number; count: number }
    card: { station: Card | null; agent: unknown }
    conversation?: {
      program: string
      status: "idle" | "failed" | "running" | "compacting" | "waiting" | "stopping" | "exited"
      revision: number
      epoch: number
      pendingRequests: number
      model?: string
      contextPercent?: number
      statusLine?: string
      /** Whether any of the conversation's whiteboards holds a shape — a
       *  fact about the drawing, never the drawing: a view is handed no
       *  geometry here. It is what a desk's board door needs to light up
       *  for a drawing nobody has opened (DK-08). Absent = not known. */
      drawing?: boolean
    }
    createdAt?: string
    lastActiveAt?: string
    parentId?: string
    /** How this session's desk was left, as the desk itself wrote it down
     *  (DK-08). **Opaque**: the shell carries these bytes from the daemon
     *  and hands them over with the session's other facts, and nothing in
     *  core reads a field of them — the shape of a desk is the desk's, not
     *  Tend's (D-01). A desk reads it here and writes back through
     *  `DeskProps.rememberDesk`. Absent = never arranged. */
    desk?: string
    /** Spawned unlisted and not shown yet: off every list, still openable. */
    unlisted?: true
  }>
  frame: { kind: string; detail: string } | null
  dispatch: (action: string, input: object) => Promise<object>
  stage: RegionStage
}

export type SessionOpening = "replace" | "beside" | "tab"
export type SessionCompose = { readonly compose: string }

export type IntakePrefill = {
  readonly prompt?: string
  readonly link?: { readonly session: string; readonly board: string; readonly shape: string }
}
export type IntakeRequest = { readonly id: number; readonly prefill?: IntakePrefill }
export type RegionOpenRequest = { readonly id: number; readonly key: string }

/** The program a session started from this region's intake wears (AG-03).
 *  Present when the station declares an agent: the intake then draws the
 *  same provider picker a conversation has, defaulting to that agent, by
 *  the name and mark the snapshot carries for it. `programs` is the
 *  picker's read (`stations.programs`); `run` runs the intake's submit
 *  with the dispatches it makes tied to the picked program — a
 *  conversation the action spawns without naming one starts on it. The
 *  tie holds from the submit's call until the answer it returns settles,
 *  so a submit written with `await` keeps its pick across its awaits (a
 *  view's submit is plain async code and needs no hand of its own). It
 *  ends with the answer: a submit that throws, or whose answer rejects,
 *  leaves untied as it does. Another intake submitted meanwhile waits its
 *  turn, keeping the program picked for that submit; it runs only after the
 *  first answer settles. The optional phase callback lets the intake show
 *  that wait and take its arrival baseline when its own action begins. An
 *  intake's signal retires its still-queued submit when that intake leaves;
 *  an already-running authored action keeps its own answer.
 *  While a submit stands, a dispatch the region makes beside it (a row's
 *  action pressed while the start is pending) wears the same pick. */
export type RegionStart = {
  readonly agent: ProgramIdentity
  readonly programs: (signal: AbortSignal) => Promise<ConversationProgramsAnswer>
  readonly run: <T>(program: string | null, submit: () => T, onPhase?: (phase: "queued" | "running") => void, signal?: AbortSignal) => T | Promise<Awaited<T>>
}

/** A renderer-local command-center mode supplied by a view. Search is pure
 * and synchronous. Returning another mode keeps the center open; returning
 * nothing completes the selection and closes it. */
export type CommandCenterMode = {
  readonly title: string
  readonly placeholder?: string
  readonly query?: string
  readonly search: (query: string) => readonly CommandCenterSection[]
}

export type CommandCenterSection = {
  readonly label: string
  readonly rows: readonly CommandCenterItem[]
}

export type CommandCenterItem = {
  readonly id: string
  readonly title: string
  readonly subtitle?: string
  readonly icon?: IconName
  readonly checked?: boolean
  readonly disabled?: boolean
  readonly preview?: StationSearchPreview
  readonly onSelect: () => CommandCenterMode | void
}

export type RegionStage = {
  /** Supply a station page's command mode while it is mounted. The shell
   * opens it on ⌘K when that page is the focused pane. */
  readonly registerCommandCenter?: (mode: () => CommandCenterMode) => () => void
  /** Open the shared command center with an authored mode. Dispose when the
   * supplying view unmounts; disposal only closes this particular opening. */
  readonly openCommandCenter?: (mode: CommandCenterMode) => () => void
  /** Take me to this session's place: its own station's desk, keyed
   *  `session:<id>` (`sessionKey`), in the focused pane, beside it or as a
   *  new tab (DK-09). There is no second destination — a session view and a
   *  desk are the same surface now — so a row that opens a session and a
   *  row that opens its desk land on one tab. A view whose desk key already
   *  IS a session (the Workers page) calls `open` below with `sessionKey`
   *  and reaches the same tab. Absent in a harness or on the phone.
   *  `compose` puts words in the session's composer, unsent — they replace
   *  its draft, and the person reads, edits and sends them. */
  readonly openSession?: (sessionId: string, how: SessionOpening, options?: SessionCompose) => void
  /** Take me to a desk in another station (the desk a session's ref
   *  targets, say): `open` above lands on this station's desks alone, and
   *  `openSession` on a session's, so this is the hand for a desk that is
   *  neither. In place unless told otherwise. Absent in a harness. */
  readonly openDesk?: (target: { readonly station: string; readonly desk: string }, how?: SessionOpening) => void
  /** Take me to another station's page, named by its id on the board. In
   *  place unless told otherwise; a station not on the board is refused in
   *  words and nothing opens. Absent in a harness. */
  readonly openStation?: (stationId: string, how?: SessionOpening) => void
  /** Press another station's action as the person: the same route the
   *  station's own page dispatches through, its confirmation included — a
   *  `confirm` field the action declares must be set by the caller, after
   *  asking. Absent in a harness. */
  readonly dispatchStation?: (stationId: string, action: string, input: object) => Promise<object>
  /** This station's own settings, as the daemon lists them, with the two
   *  hands a page may lend the person: save the file, or hand the refusal
   *  to an agent. Absent when the station declares nothing to configure. */
  readonly settings?: {
    readonly schema: Readonly<Record<string, SettingField>>
    readonly values: Readonly<Record<string, unknown>>
    readonly file: string
    readonly machines: readonly string[]
    readonly needsSetup?: string
    readonly configure: (values: Readonly<Record<string, unknown>>) => Promise<void>
    readonly fix: () => Promise<void>
  }
  /** The ⋯ menu the session header carries, anchored at the row's press —
   *  shell furniture a view cannot build. Its own placements (Split right /
   *  down, Rename, Open board) land on the session's desk, which is where
   *  the row it hangs from lands too (DK-09). */
  readonly sessionMenu?: (
    sessionId: string,
    at: { readonly x: number; readonly y: number },
  ) => void
  /** The session whose ⋯ menu stands open right now — its row keeps the
   *  hover state (ledger 270); null when none. */
  readonly menuFor?: string | null
  /** Tell the shell which session row holds keyboard focus (WK-03): the
   *  shell's session verbs (⌘E, ⌫) then act on that session while a page
   *  or a non-session desk is in front, the way they act on a desk's own
   *  session. Call with the id as the row takes focus, null as it leaves;
   *  the kit `Row`'s `onFocus` / `onBlur` are the place. Absent in a harness. */
  readonly focusRow?: (sessionId: string | null) => void
  /** Standing while the shell asks the page to open its intake (⌘K 'New
   *  worker…', ledger 33; Delegate… from a shape, h4): the view's
   *  `RegionIntake` opens on it and consumes it, so a request present at
   *  mount is never stale (ledger 142). */
  readonly intakeRequest?: IntakeRequest
  readonly consumeIntake?: () => void
  /** Standing while the station's ⋯ asks this view to open something it
   *  owns — an authored menu entry's `opens` key, opaque to the shell. The
   *  view opens it and consumes the request by id, so one present at mount
   *  is never stale and one arriving after it stands. */
  readonly openRequest?: RegionOpenRequest
  readonly consumeOpenRequest?: (id: number) => void
  /** The key this region has on the stage, or null while nothing of its
   *  own is staged. */
  key: string | null
  /** Put one of this region's own keys on the stage — a desk tab in the
   *  focused pane, beside it, or as a new tab there (⌘-click on a PR
   *  title, h5); absent `how` = the focused pane. */
  open(key: string, how?: SessionOpening): void
  /** Leave the stage — the same fold as ← Board and Esc. */
  close(): void
}

/** A shape on a board to frame, and the element inside it when the shape
 *  is an HTML page — named by selector, as a comment names one. */
export type BoardFocus = {
  readonly shape: string
  readonly element: { readonly selector: string } | null
  readonly nonce: number
}

/**
 * What a view module's `Desk` export receives: the whole region, exactly as
 * the region does, plus the key on the stage and the shell's chat surface
 * for any session on the board — transcript and composer, shell
 * furniture a view cannot import but may place.
 */
export type DeskProps<Region = unknown, Card = unknown> = RegionProps<Region, Card> & {
  /** The key on the stage — never null inside a Desk. */
  staged: string
  /** The user's catalogued session rename verb, limited to sessions this
   *  station owns. For a desk that prints a session title of its own;
   *  absent in a standalone preview or harness. */
  renameSession?: (id: string, displayName: string) => Promise<void>
  /** The shell's conversation for any session on the board; renders nothing
   *  for an id the board does not hold. Fills its flex parent.
   *  `attach` is asked at each send for a block to ride the words — a desk's
   *  selection, under its own `[tend …]` header — the way the board delta
   *  rides; null attaches nothing. Two named places take whatever the
   *  station draws for the conversation: `head` stands between the session's
   *  header and the words, above the transcript's scroll — what is read
   *  before the words (a station's own strip: the checks it keeps for this
   *  session, a cue, a warning); `composerLead` is drawn directly above the
   *  composer, in its column — where what rides the next message is named
   *  (the desk's attachment card). Tend draws neither of its own. */
  Conversation: ComponentType<{
    readonly sessionId: string
    readonly attach?: () => string | null
    readonly head?: ReactNode
    readonly composerLead?: ReactNode
    /** Partial overrides of the session owner's authored conversation parts.
     * Omitted parts inherit; null hides a part without replacing its host. */
    readonly presentation?: ConversationPresentation
    /** A station desk may route a person's prose through one of its actions;
     * the shell still owns draft, attachment, mode and retry behavior. */
    readonly onPrompt?: (input: {
      readonly message: string
      readonly attachments?: readonly TendUploadedFile[]
      readonly mode?: string
      readonly invocationId?: string
    }) => Promise<void>
  }>
  /** The shell's whiteboard for any board on the board: a conversation's
   *  by session, or a station's own by `{ station }` — a PR's drawing that
   *  outlives its lanes. `boardId` opens that board, empty until the first
   *  stroke when it does not exist yet. Fills its flex parent.
   *
   *  **Optional (DK-02):** a desk is regions that were *opened*, and a
   *  board is one of them. A desk with a file and a conversation and no
   *  board is complete, not degraded — so the type stops saying every desk
   *  must have a board, and a view that is handed no `Boards` must say the
   *  board's door is unavailable rather than draw a dead one. */
  Boards?: ComponentType<{
    readonly address: BoardAddress
    readonly boardId?: string
    /** A card on the board was pressed (DK-04). A card names a file — and,
     *  where it has one, the lines it was taken from — so the desk that
     *  lent the board is the one that opens it: the board itself has no
     *  file region and no opinion about where a file belongs. */
    readonly onOpenCard?: (card: {
      readonly machine: string
      readonly root: string
      readonly path: string
      readonly range?: { readonly from: number; readonly to: number }
    }) => void
    /** A card added by a verb rather than a drag (DK-04): a hand that
     *  cannot drag across a rail asks for one, and the board places it
     *  where the eye already is. Applied once per nonce, like a reveal. */
    readonly place?: { readonly card: CarriedCard; readonly nonce: number }
    /** A shape the desk points at — or an element inside an HTML shape, by
     *  selector: the board frames it and marks it for a moment. Applied
     *  once per nonce, like `place`, so the same link pressed again frames
     *  it again. A shape the board does not hold is nothing; null points
     *  at nothing. */
    readonly focus: BoardFocus | null
    /** Whether the desk could open what a card names, asked per card
     *  (DK-12). A card may honestly point at something not reachable from
     *  here — a file on another branch, or on a machine this conversation
     *  is not on — and that is allowed; what it must not do is look
     *  openable and then fail under the hand.
     *
     *  The board holds no opinion about files, so the desk answers:
     *  `"here"` is openable as far as anyone knows, `"away"` names another
     *  machine and cannot be opened from this conversation at all, and
     *  `"gone"` is on this machine at a path that was looked for and not
     *  found. **`"here"` costs nothing** — it is the answer for a card
     *  nobody has tried yet, so a board of cards makes no reads of its own.
     *  Absent means every card is drawn as `"here"`. */
    readonly reachOf?: (source: {
      readonly machine: string
      readonly root: string
      readonly path: string
    }) => "here" | "away" | "gone"
  }>
  /** Remember how this desk was left, beside the session it names (DK-08).
   *  The desk names the session because the key on the stage need not be
   *  one: a Worker's desk names its own session, a PR's desk the
   *  conversation it shows. The desk hands back a **settled** value — the
   *  row commits on release, never mid-drag — and the shell writes it to
   *  the daemon beside that session, where it outlives the tab, the window
   *  and the machine's next boot. `null` forgets it.
   *
   *  The bytes are the desk's own and core reads none of them: what a desk
   *  holds, at what sizes, with which file open is the desk's shape, not
   *  Tend's (D-01). The desk reads what it left on that session's `desk`
   *  and writes back through here. Absent where nothing can store it — a
   *  harness, a board with no daemon — and then a desk simply opens on its
   *  default each time. */
  rememberDesk?: (session: string, desk: string | null) => void
  /** Whether the desk is on screen: its tab is the one selected in its
   *  pane. The shell keeps every tab of a pane mounted and hides the
   *  others, so a desk is told rather than left to guess — a window-wide
   *  key (DK-01's ⌘J) must be answered by a desk the person can see, never
   *  by one standing behind another tab. Absent = on screen (a harness). */
  active?: boolean
  /** The shell asking this desk to show its board (DK-09): a session's
   *  `⋯ → Open board` from a row, a tab or ⌘K lands on the session's desk,
   *  and where the view draws that desk the board is a region of the
   *  view's — the shell's own sheet never reaches it, so the shell asks.
   *  It is handed over exactly once: a request that arrived before the
   *  desk mounted is handed on the mount, and once a desk has been drawn
   *  with it the shell counts it delivered — so a desk answers a request by
   *  its `id` and never sees the same one on a later mount, and a desk that
   *  reads no request leaves none standing for the next surface that draws
   *  this session. A desk lent no `Boards` opens nothing. Absent in a
   *  harness. */
  boardRequest?: { readonly id: number }
}

/* ————— the selection ————— */

export { EMPTY_SELECTION, pickKey, pruneSelection, selectAll } from "./selection"
export type { SelectionGesture, SelectionState } from "./selection"

export type Selection = {
  readonly keys: ReadonlySet<string>
  has(key: string): boolean
  pick(key: string, gesture?: SelectionGesture): void
  all(): void
  none(): void
  /** ⌘A → all, Esc → none (only while something is selected, so an Esc on
   *  an empty selection still reaches the shell). Call from the list's
   *  container. */
  onKeyDown(event: {
    readonly key: string
    readonly metaKey: boolean
    readonly ctrlKey: boolean
    preventDefault(): void
  }): void
}

/** A selection kept in React state over `order`; keys that leave the order
 *  leave the selection. */
export function useSelection(order: readonly string[]): Selection {
  const [state, setState] = useState<SelectionState>(EMPTY_SELECTION)
  const live = pruneSelection(state, order)
  return useMemo<Selection>(
    () => ({
      keys: live.keys,
      has: (key) => live.keys.has(key),
      pick: (key, gesture) => setState((held) => pickKey(pruneSelection(held, order), order, key, gesture)),
      all: () => setState(selectAll(order)),
      none: () => setState(EMPTY_SELECTION),
      onKeyDown: (event) => {
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "a") {
          event.preventDefault()
          setState(selectAll(order))
          return
        }
        if (event.key === "Escape" && live.keys.size > 0) {
          event.preventDefault()
          setState(EMPTY_SELECTION)
        }
      },
    }),
    [live, order],
  )
}

/* ————— the runtime ————— */

/**
 * The user's hand on a session (§5): the shipped affordances, wired to the
 * verbs by the shell. Optional on the runtime so a harness can render a
 * region with no daemon behind it.
 */
export interface SessionAffordances {
  readonly takeOver: (session: TendBoardSession) => void
  readonly revive: (session: TendBoardSession) => void
  readonly move: (session: TendBoardSession, stationId: string) => void
  readonly archive: (session: TendBoardSession) => void
  /** A press archiving sessions through the station's own verb: they and
   *  everything under them leave every surface now, and come back if
   *  `answer` refuses. */
  readonly archiving: (sessionIds: readonly string[], answer: Promise<unknown>) => void
  readonly rename: (session: TendBoardSession, displayName: string) => Promise<void>
  readonly messages: (session: TendBoardSession, afterRevision: number) => Promise<TendMailboxPage>
  readonly send: (session: TendBoardSession, body: string, delivery: TendMessageDelivery) => Promise<void>
  readonly onPointerDown: (event: ReactPointerEvent<HTMLElement>, session: TendBoardSession) => void
  readonly isDragging: (session: TendBoardSession) => boolean
  readonly failureFor: (session: TendBoardSession) => string | undefined
  readonly openBoard?: (session: TendBoardSession, boardId: string) => void
}

export interface TendViewRuntime {
  readonly station: TendBoardStation
  readonly titleId: string
  readonly affordances?: SessionAffordances
  readonly cardOrder?: readonly string[]
  readonly openExternal?: (href: string) => boolean
  readonly dispatch?: (action: string, input: object) => Promise<object>
  readonly titleActions?: HTMLElement | null
  readonly addsSessions?: boolean
  readonly onTitleActions?: (element: HTMLElement | null) => void
  readonly intakeRequest?: IntakeRequest
  readonly consumeIntake?: () => void
  /** The start picker's hands (AG-03); absent when the station declares no
   *  agent, and the intake draws no picker. */
  readonly start?: RegionStart
  /** Ask the shell to reload authored stations through its existing receipt fence. */
  readonly reloadStations?: (stationIds: readonly string[]) => Promise<void>
  /** Apply opaque configuration keys after their authored views are active. */
  readonly applyStationConfiguration?: (targets: readonly { readonly stationId: string; readonly key: string }[]) => Promise<void>
  /** The shell's hands on a session row, for the default interior (a view
   *  gets the same on its props). */
  readonly stage?: RegionStage
  /** The stamp every printed age is read against, moved by the shell's one
   *  minute clock (ledger 210 #11) — so a view's rows say '3m' on an idle
   *  board without a timer of their own. Absent outside the shell (a
   *  harness, a test), where `useNow` falls back to the host's clock. */
  readonly now?: number
}

const RuntimeContext = createContext<TendViewRuntime | undefined>(undefined)

/** The runtime the region was wrapped in — for the shell's own pieces
 *  (the default interior); a view reads it through the hooks below. */
export const useRuntime = (): TendViewRuntime => {
  const runtime = useContext(RuntimeContext)
  if (runtime === undefined) {
    throw new Error("Tend view components must be rendered inside a region.")
  }
  return runtime
}

export function TendViewProvider({ runtime, children }: { readonly runtime: TendViewRuntime; readonly children: ReactNode }) {
  return <RuntimeContext.Provider value={runtime}>{children}</RuntimeContext.Provider>
}

export const useStationView = (): TendBoardStation => useRuntime().station
/** @deprecated alias, dies in the alpha after this one ships */
export const useContextView = useStationView

/** The stamp a view prints its ages against: the shell's ticking clock
 *  where there is one, this machine's otherwise. */
export const useNow = (): number => useRuntime().now ?? Date.now()

export const useSessionAffordances = (): SessionAffordances | undefined => useRuntime().affordances

export const useDispatch = (): ((action: string, input: object) => Promise<object>) | undefined => useRuntime().dispatch

export const titleOf = (session: TendBoardSession) => (session.displayName.length > 0 ? session.displayName : session.id)

/* ————— controls: a view's verbs, keyed (intents.ts) ————— */

export { REFUSED_SILENTLY, refusalOf, useControls, type ControlState, type Controls } from "./intents"

export const controlKey = (kind: string, id: string | number): string => `${kind}:${id}`

export function Refusal({ text }: { readonly text?: string | undefined }) {
  return text === undefined || text.trim() === "" ? null : (
    <div className="type-mono-copy text-red" role="alert">
      {text}
    </div>
  )
}

/* ————— the title slot: the intake and the actions ————— */

/**
 * The region's + as the page-3 intake card (h5 / g-q6): a primary press in
 * the shell's title slot that opens the kit's `Intake` under it; the
 * fields are the view's, the submit lifecycle is here. Nothing renders
 * where the shell lends no slot, or where the region adds nothing.
 */
export function RegionIntake({
  label,
  title = label,
  submitLabel,
  submitIcon,
  canSubmit = true,
  onSubmit,
  onRequest,
  openRequest,
  children,
}: {
  readonly label: string
  readonly title?: string
  readonly submitLabel: string
  readonly submitIcon?: IconName
  readonly canSubmit?: boolean
  readonly onSubmit: () => Promise<unknown>
  /** The shell asked for the intake with a prefill (⌘K, Delegate…). */
  readonly onRequest?: (prefill: IntakePrefill | undefined) => void
  /** A counter the view bumps to open the intake itself. */
  readonly openRequest?: number
  readonly children: ReactNode
}) {
  const { titleActions, addsSessions, intakeRequest, consumeIntake, station, start } = useRuntime()
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const [queued, setQueued] = useState(false)
  const [refusal, setRefusal] = useState<string | undefined>()
  /* The picked program (AG-03): null wears the station's agent. It stands
     while the card is open and is forgotten with the card, so every new
     intake starts on the station's agent again. */
  const [program, setProgram] = useState<string | null>(null)
  const phone = useScreen().kind === "phone"
  const card = useRef<HTMLDivElement | null>(null)
  const press = useRef<HTMLButtonElement | null>(null)
  const submitted = useRef<AbortController | null>(null)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      submitted.current?.abort()
    }
  }, [])
  /* A standing request opens the intake and is consumed — present at
     mount or arriving later alike (ledger 142). */
  const onRequestRef = useRef(onRequest)
  onRequestRef.current = onRequest
  const consumeRef = useRef(consumeIntake)
  consumeRef.current = consumeIntake
  useEffect(() => {
    if (intakeRequest === undefined) return
    setOpen(true)
    onRequestRef.current?.(intakeRequest.prefill)
    consumeRef.current?.()
  }, [intakeRequest])
  const opened = useRef(openRequest ?? 0)
  useEffect(() => {
    if (openRequest !== undefined && openRequest > opened.current) {
      opened.current = openRequest
      setOpen(true)
    }
  }, [openRequest])
  /* ledger 124 (a): the card closes as soon as a session of this station
     appears on the snapshot. A station answers its own action when the seat
     is ready (a minute on some), and the session stands on the board long
     before that — the arrival is the daemon's fact, so the card waits on it
     and not on the answer. The ids standing at the submit; null while
     nothing is in flight. */
  const awaited = useRef<ReadonlySet<string> | null>(null)
  /* A queued submit can see an earlier submit's session arrive after it
     begins. Without an authored identity for that arrival, its own answer
     is the safe close signal; immediate starts still close early on arrival. */
  const queuedSubmit = useRef(false)
  const sessions = useRef(station.sessions)
  sessions.current = station.sessions
  const close = useCallback(() => {
    awaited.current = null
    queuedSubmit.current = false
    setOpen(false)
    setProgram(null)
    setQueued(false)
  }, [])
  const roster = station.sessions.map((session) => session.id).join(" ")
  useEffect(() => {
    const standing = awaited.current
    if (standing === null) return
    if (!station.sessions.some((session) => !standing.has(session.id))) return
    setPending(false)
    close()
  }, [roster, station.sessions, close])
  const insideIntake = useCallback(
    (target: EventTarget | null) =>
      target instanceof Node && (card.current?.contains(target) === true || press.current?.contains(target) === true),
    [],
  )
  /* A queued submit still belongs to this visible intake; an outside press
     cannot hide work that has not begun. */
  useDismiss(open && !queued, insideIntake, close)
  const submit = () => {
    if (pending || !canSubmit) return
    setPending(true)
    setQueued(false)
    setRefusal(undefined)
    queuedSubmit.current = false
    awaited.current = new Set(station.sessions.map((session) => session.id))
    const controller = new AbortController()
    submitted.current = controller
    /* The pick rides the dispatches this submit makes (AG-03): the view's
       submit runs inside the start's own run, which holds the pick until
       the answer settles — across the submit's awaits. A submit that
       throws instead of answering is a refusal like any other. */
    const answer = new Promise<unknown>((resolve) => {
      resolve(start === undefined ? onSubmit() : start.run(program, onSubmit, (phase) => {
        const waiting = phase === "queued"
        if (waiting) queuedSubmit.current = true
        setQueued(waiting)
        awaited.current = queuedSubmit.current ? null : new Set(sessions.current.map((session) => session.id))
      }, controller.signal))
    })
    void answer.then(
      () => {
        /* Arrival can close this card before its answer; a new submit may
           already be queued on the same intake. Only the current submit may
           update that card when the older answer finally settles. */
        if (submitted.current !== controller) return
        submitted.current = null
        if (!mounted.current) return
        setPending(false)
        setQueued(false)
        close()
      },
      (failure: unknown) => {
        if (submitted.current !== controller) return
        submitted.current = null
        if (!mounted.current) return
        setPending(false)
        setQueued(false)
        awaited.current = null
        /* A refusal is always printed (h8), even where the card already
           closed on an arrival: it opens again to say why. */
        setOpen(true)
        setRefusal(refusalOf(failure))
      },
    )
  }
  /* The provider picker (AG-03), first among the fields: the same trigger
     and rows as a conversation's, over the station's catalog, under the
     word its accessible name and menu open with. On the phone it is one of
     the form's rows, whole: the row is the press, and the rows open as a
     bottom sheet, as every other choice row of the screen opens. */
  const programPicker =
    start === undefined ? null : (
      <ProgramPicker stationId={station.id} agent={start.agent} value={program} onPick={setProgram} load={start.programs} row={phone} blocked={pending} />
    )
  const picker =
    programPicker === null || phone ? programPicker : (
      <div className="flex flex-col gap-[5px]">
        <span className="text-meta font-medium text-muted">{PROVIDER_FIELD_LABEL}</span>
        {programPicker}
      </div>
    )
  if (titleActions === undefined || titleActions === null || addsSessions === false) return null
  return createPortal(
    <>
      <Press ref={press} kind="primary" size="sm" icon="plus" onClick={() => { if (open) { if (!queued) close() } else setOpen(true) }}>
        {label}
      </Press>
      {open ? (
        <div ref={card} className="absolute right-3 top-[56px] z-20" data-intake={label}>
          <Intake
            title={title}
            submitLabel={queued ? "Waiting to start" : submitLabel}
            {...(submitIcon === undefined ? {} : { submitIcon })}
            canSubmit={canSubmit}
            busy={pending}
            {...(refusal === undefined ? {} : { refusal })}
            onSubmit={submit}
            {...(queued ? {} : { onCancel: close })}
          >
            {picker}
            {children}
          </Intake>
        </div>
      ) : null}
    </>,
    titleActions,
  )
}

/** The region's own controls, on its title line — the same slot the +
 *  lands in. A view puts its region-wide presses and switches here, in one
 *  row; without a slot (a bare harness) nothing renders. On the phone the
 *  row is the view's own under the bar (M3), so it fills. */
export function RegionActions({ children }: { readonly children: ReactNode }) {
  const { titleActions } = useRuntime()
  if (titleActions === undefined || titleActions === null) return null
  return createPortal(
    <span className="inline-flex items-center gap-3 phone:flex-1" data-region-actions="">
      {children}
    </span>,
    titleActions,
  )
}

export type LinkVariant = "ink" | "accent"

/** The one link. Its voice is the base layer's (ledger 322): weight 600,
 *  the surrounding colour, underlined only under the pointer, the focus
 *  ring — `ink` for an identifier in a row or a desk head, `accent` for
 *  prose, `leaves` drawing the arrow out for prose only, never in a row.
 *  It leaves Tend through the region's door out when one is lent, through
 *  `onOpen` when the caller brings its own (Settings and the chat stand
 *  outside every region), the browser's own tab otherwise; the opener sees
 *  the anchor's resolved address, and a press stops at the link so the
 *  row under it keeps its own. */
export function Link({
  href,
  children,
  variant = "ink",
  leaves = false,
  label,
  className,
  onOpen,
}: {
  readonly href: string
  readonly children: ReactNode
  readonly variant?: LinkVariant
  readonly leaves?: boolean
  readonly label?: string
  readonly className?: string
  readonly onOpen?: (href: string) => boolean
}) {
  const runtime = useContext(RuntimeContext)
  const open = onOpen ?? runtime?.openExternal
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      aria-label={label}
      className={cx(variant === "accent" && "text-accent-text", className)}
      onAuxClick={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation()
        if (open?.(event.currentTarget.href) === true) event.preventDefault()
      }}
    >
      {children}
      {leaves ? (
        <span aria-hidden="true" className="ml-0.5 inline-block align-middle">
          <Icon name="arrow_ur" size={11} />
        </span>
      ) : null}
    </a>
  )
}

/** An action that reads as a link — the link's voice on a button. */
export function LinkButton({ children, className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      className={cx("cursor-pointer border-0 bg-transparent p-0 font-semibold hover:underline underline-offset-[3px] decoration-[1.5px]", FOCUS_RING, className)}
      {...rest}
    >
      {children}
    </button>
  )
}

/** A switch: the word, then a track and a knob — accent when on. The flip
 *  is live only while `onFlip` is given; without it the switch is drawn
 *  where it stands, dimmed and inert. While `busy`, the XS leaf (a 14px
 *  box inside the 16px track — TDA-29) is in the wind where the knob was
 *  and the switch keeps showing the state last confirmed until the redraw
 *  flips it. A switch over several things only some of which are on stands
 *  `"mixed"`: the knob between the ends on a half-lit track, read out as
 *  mixed, and its flip turns them all on. */
export function Switch({
  label,
  labelClassName = "type-mono-fact text-muted",
  on,
  busy,
  onFlip,
  title,
}: {
  readonly label: string
  /** The voice the visible word wears — the mono fact unless a caller sets
   *  the whole class list (a settings label in ui sans, TDA-19). The spoken
   *  name, the flip and the busy leaf are untouched by it. */
  readonly labelClassName?: string
  readonly on: boolean | "mixed"
  readonly busy?: boolean
  readonly onFlip?: (on: boolean) => void
  readonly title?: string
}) {
  const isMixed = on === "mixed"
  const inert = onFlip === undefined || busy === true
  const track = useRef<HTMLElement | null>(null)
  return (
    <label
      onClickCapture={(event) => {
        const target = event.target
        if (target instanceof Node && track.current?.contains(target) === true) event.preventDefault()
      }}
      className={`inline-flex items-center gap-2 ${onFlip === undefined ? "opacity-50" : ""} ${inert ? "cursor-default" : "cursor-pointer"}`}
    >
      <span aria-hidden="true" className={labelClassName}>{label}</span>
      <BaseSwitch.Root
        ref={track}
        checked={on === true}
        disabled={inert}
        {...(isMixed ? { "aria-checked": "mixed" as const, "data-mixed": "" } : {})}
        onCheckedChange={(next) => onFlip === undefined ? undefined : onFlip(next)}
        aria-label={title === undefined ? label : title}
        aria-busy={busy === true}
        className={`relative h-4 w-[30px] shrink-0 cursor-[inherit] rounded-full border-0 p-0 focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none transition-colors data-checked:bg-accent ${isMixed ? "bg-accent-wash" : "bg-line"}`}
      >
        {busy === true ? (
          <span aria-hidden="true" className={`absolute inset-0 grid place-items-center ${on === false ? "text-muted" : "text-paper"}`}>
            <Loader size="xs" quiet />
          </span>
        ) : (
          /* Both switch compositions share the same thumb role. */
          <BaseSwitch.Thumb
            aria-hidden="true"
            className={`absolute left-0.5 top-0.5 size-3 rounded-full shadow-thumb bg-control-thumb transition-transform motion-reduce:transition-none data-checked:translate-x-3.5 ${isMixed ? "translate-x-[7px]" : "translate-x-0"}`}
          />
        )}
      </BaseSwitch.Root>
    </label>
  )
}
