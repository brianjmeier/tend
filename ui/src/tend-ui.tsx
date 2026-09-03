/**
 * `tend/ui` — Tend's own design system: the components the default view is
 * made of, and the base library a context's own view may import (§8–§9).
 *
 * Everything here renders the new board exactly as the wire speaks it:
 * Tend-owned facts (titles, alive, the frame) and nothing interpreted — with
 * one deliberate exception. The default card reads the two card slots against
 * its own pinned shape (`DefaultCardDraw`) and renders whatever matches;
 * anything else in a slot is a shape some other card owns, and this card
 * ignores it rather than guessing. The two-voices convention lives here — the
 * context's slot prints, the agent's slot wears the hand — and it travels
 * with the source, because whoever copies a component owns its voice too.
 *
 * The runtime context is the app lending a region's interior what it needs
 * (which context this is); it is provided by the shell and never authored.
 * The dispatch surface (§8's `RegionProps.dispatch`) arrives with views.
 */

import {
  Archive,
  ArrowUpRight,
  Check,
  ChevronRight,
  Leaf,
  Mail,
  Pencil,
  Play,
  Send,
  X,
} from "lucide-react"
import {
  Children,
  createContext,
  Fragment,
  isValidElement,
  type ComponentType,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { createPortal } from "react-dom"

import { IconActionButton } from "./controls"
import {
  EMPTY_SELECTION,
  pickKey,
  pruneSelection,
  selectAll,
  type SelectionGesture,
  type SelectionState,
} from "./selection"

import type {
  BoardAddress,
  TendBoardContext,
  TendBoardSession,
  TendMailboxPage,
  TendMessageAuthor,
  TendSessionMessage,
} from "./client"
import { EmptyState as KitEmptyState, Intake as KitIntake, Press as KitPress, useDismiss, type IconName as KitIconName } from "./kit"
import type { FrameKind } from "../../src/wire-vocabulary"

/* The atoms and facts this library leans on are part of its surface: a copy
   of this file (§9) imports them back from "tend/ui" instead of reaching
   into the app's private layout. */
export { IconActionButton } from "./controls"
export type {
  BoardAddress,
  TendBoardContext,
  TendBoardSession,
  TendMailboxPage,
  TendMessageAuthor,
  TendSessionMessage,
} from "./client"
/* The canvas-era names, kept as type aliases so a view written against them
   still compiles — the board is the same collection under its right name.
   Types only: the runtime export pins (`src/context-view-surface.ts`) are
   untouched. */
export type {
  TendBoardContext as TendCanvasContext,
  TendBoardSession as TendCanvasSession,
} from "./client"
export type { FrameKind } from "../../src/wire-vocabulary"

export type TendTone = "neutral" | "positive" | "warning" | "critical"

/**
 * The design tokens, as typed references to the stylesheet's custom
 * properties. A view that colors with `tokens.color.muted` instead of a
 * literal is on the palette in both appearances by construction — the same
 * `var()` strings the components themselves use, but spelled once here so a
 * typo is a compile error instead of a quietly wrong pixel. The values are
 * plain strings; use them anywhere React accepts a style.
 */
export const tokens = Object.freeze({
  font: Object.freeze({
    /** The agent's live voice — nothing else wears it (§9). */
    hand: "var(--hand)",
    sans: "var(--sans)",
    mono: "var(--mono)",
  }),
  color: Object.freeze({
    ink: "var(--ink)",
    muted: "var(--muted)",
    accent: "var(--accent)",
    danger: "var(--danger)",
    line: "var(--line)",
    hairline: "var(--hairline)",
    paper: "var(--paper)",
    paperDeep: "var(--paper-deep)",
    surface: "var(--surface)",
    positive: "var(--positive-text)",
    warning: "var(--warning-text)",
    critical: "var(--critical-text)",
  }),
  /** The spacing scale — 4 to 40, the rhythm the board is laid out in. */
  space: Object.freeze({
    1: "var(--space-1)",
    2: "var(--space-2)",
    3: "var(--space-3)",
    4: "var(--space-4)",
    5: "var(--space-5)",
    6: "var(--space-6)",
    7: "var(--space-7)",
    8: "var(--space-8)",
  }),
  radius: Object.freeze({
    region: "var(--radius-region)",
    card: "var(--radius-card)",
    control: "var(--radius-control)",
    field: "var(--radius-field)",
  }),
  motion: Object.freeze({
    fast: "var(--motion-fast)",
    med: "var(--motion-med)",
    easeOut: "var(--ease-out)",
  }),
})

/**
 * §8, pinned: a custom view receives the whole region as props — the
 * context's draw, the sessions with their facts and both card slots, the
 * frame — plus a dispatcher for its own context's actions, which rejects
 * with the daemon's speakable sentence. Generic over the same draw types
 * the context declared, imported type-only, so the compiler checks both
 * halves of the contract.
 */
export type RegionProps<Region = unknown, Card = unknown> = {
  draw: Region | null
  sessions: Array<{
    id: string
    displayName: string
    alive: boolean
    machine: string
    terminal: string
    /** The snapshot's mail summary — the same fact the default card reads;
     *  bodies are fetched, never carried (§5). */
    mail: { revision: number; count: number }
    /** The agent's shape is its own. */
    card: { context: Card | null; agent: unknown }
    /** Present when the session runs an agent conversation — the board's
     *  facts-only glance, exactly as the snapshot carries it. The status
     *  list is the pinned wire vocabulary, restated literally so this
     *  contract keeps importing nothing. */
    conversation?: {
      program: string
      status: "idle" | "running" | "compacting" | "waiting" | "exited"
      revision: number
      epoch: number
      pendingRequests: number
      model?: string
      contextPercent?: number
      statusLine?: string
    }
    /** The session's clocks and tether off the wire (ledger 18 a): when it
     *  was spawned, when its conversation last moved, who delegated it. */
    createdAt?: string
    lastActiveAt?: string
    parentId?: string
  }>
  frame: { kind: string; detail: string } | null
  dispatch: (action: string, input: object) => Promise<object>
  /** The stage, as this region may use it: one of its own keys opened onto
   *  it (a PR number, a ticket) — the shell renders the module's `Desk`
   *  export there. A module without one is refused loudly and nothing
   *  moves. */
  stage: RegionStage
  /** True while the region is drawn as the rail beside a stage — a session
   *  or a desk, its own or another region's. */
  rail: boolean
}

/** A region's hand on the stage (§8, the desk). */
/** How a session opens from a row (h2): in the focused pane, beside it, or
 *  as a new tab there (⌘-click). */
export type SessionOpening = "replace" | "beside" | "tab"

/** What an intake opens with when the shell asks for it: the goal
 *  prefilled from a shape's text, and the shape to link at spawn (h4
 *  'delegate from a shape'; the daemon's SpawnLink). */
export type IntakePrefill = {
  readonly goal?: string
  readonly link?: { readonly session: string; readonly board: string; readonly shape: string }
}
export type IntakeRequest = { readonly id: number; readonly prefill?: IntakePrefill }

export type RegionStage = {
  /** The shell's hands on a session row (h5): open, and the same ⋯ menu the
   *  session header carries, anchored at the row's press. Absent in a
   *  harness or on the phone. */
  readonly openSession?: (sessionId: string, how: SessionOpening) => void
  readonly sessionMenu?: (sessionId: string, at: { readonly x: number; readonly y: number }) => void
  /** Standing while the shell asks the page to open its intake (⌘K 'New
   *  worker…', ledger 33; Delegate… from a shape, h4): the view's
   *  `RegionIntake` opens on it and consumes it, so a request present at
   *  mount is never stale (ledger 142). */
  readonly intakeRequest?: IntakeRequest
  readonly consumeIntake?: () => void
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

/**
 * What a view module's `Desk` export receives: the whole region, exactly as
 * the region does, plus the key on the stage and the shell's chat surface
 * for any session on the board — transcript and composer, shell
 * furniture a view cannot import but may place.
 */
export type DeskProps<Region = unknown, Card = unknown> = RegionProps<
  Region,
  Card
> & {
  /** The key on the stage — never null inside a Desk. */
  staged: string
  /** The shell's conversation for any session on the board; renders nothing
   *  for an id the board does not hold. Fills its flex parent.
   *  `attach` is asked at each send for a block to ride the words — a desk's
   *  selection, under its own `[tend …]` header — the way the board delta
   *  rides; null attaches nothing. */
  Conversation: ComponentType<{
    readonly sessionId: string
    readonly attach?: () => string | null
  }>
  /** The shell's whiteboard for any board on the board: a conversation's
   *  by session, or a context's own by `{ context }` — a PR's drawing that
   *  outlives its lanes. `boardId` opens that board, empty until the first
   *  stroke when it does not exist yet. Fills its flex parent. */
  Boards: ComponentType<{
    readonly address: BoardAddress
    readonly boardId?: string
  }>
}

/* The reducer behind `useSelection`, public so a view (or its tests) can
   drive the same gestures without React — and so the user's copy of this
   file, which imports it as `tend/ui`, finds it there. */
export { EMPTY_SELECTION, pickKey, pruneSelection, selectAll } from "./selection"
export type { SelectionGesture, SelectionState } from "./selection"

/** A selection over an ordered list of keys — the one gesture vocabulary
 *  every pickable list shares (a desk's findings today; steps, threads and
 *  rows later). Plain press = only this; ⌘ = toggle; ⇧ = the run from the
 *  anchor; ⌘A all, Esc none. */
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

/**
 * The user's hand on a session (§5): the shipped affordances, wired to the
 * verbs by the shell. Optional on the runtime so a harness can render a
 * region with no daemon behind it.
 */
export interface SessionAffordances {
  readonly takeOver: (session: TendBoardSession) => void
  readonly kill: (session: TendBoardSession) => void
  readonly revive: (session: TendBoardSession) => void
  /** Rides the wire on drop; the gesture is the drag the shell runs through
   *  `onPointerDown` — the 0.1.7 board moved sessions by drag, never a menu. */
  readonly move: (session: TendBoardSession, contextId: string) => void
  readonly archive: (session: TendBoardSession) => void
  /** Resolves or rejects with the daemon's sentence — the rename form shows
   *  the refusal inline, where the person is typing. */
  readonly rename: (
    session: TendBoardSession,
    displayName: string,
  ) => Promise<void>
  /** The mail read (§5), reached only when a drawer opens — bodies are
   *  fetched on demand precisely so they never ride the snapshot. */
  readonly messages: (
    session: TendBoardSession,
    afterRevision: number,
  ) => Promise<TendMailboxPage>
  /** The user speaking into a session's mailbox. The author is stamped by
   *  the daemon from the call's credential, so this card offers no choice of
   *  who is talking. Rejects with the daemon's sentence, which the drawer
   *  prints where the person is typing. */
  readonly send: (
    session: TendBoardSession,
    body: string,
  ) => Promise<void>
  /** The card hands the shell its pointer so the shell can run the drag. */
  readonly onPointerDown: (
    event: ReactPointerEvent<HTMLElement>,
    session: TendBoardSession,
  ) => void
  readonly isDragging: (session: TendBoardSession) => boolean
  /** The last refusal this session's affordances met, to print on the card. */
  readonly failureFor: (session: TendBoardSession) => string | undefined
  /** The board companion: opens one of the session's whiteboards alone,
   *  full-screen. Lent only where the boards are not already on the stage
   *  beside the chat (the phone, the tablet); absent, the card wears no
   *  boards mark. */
  readonly openBoard?: (session: TendBoardSession, boardId: string) => void
}

/** Everything the shell lends a region's interior. Provided, never authored. */
export interface TendViewRuntime {
  readonly context: TendBoardContext
  readonly titleId: string
  readonly affordances?: SessionAffordances
  /** The order this person dragged the region's cards into, by session id —
   *  a preference the shell remembers for them, absent until they move one.
   *  The sessions arrive already in it; a drawn section applies it to its
   *  session cards without disturbing the object rows the context drew. */
  readonly cardOrder?: readonly string[]
  /** The shell's hand on a link that leaves Tend, answering whether it took
   *  the click. A webview swallows a new-window navigation, so `ExternalLink`
   *  offers the address to the shell first; `false` — no shell behind the
   *  board, or none installed — leaves the anchor to be an anchor. The
   *  shell's own opener is installed once (`ui/src/external-links.ts`); this
   *  is only how it reaches a file that may not import it. */
  readonly openExternal?: (href: string) => boolean
  /** This context's action dispatcher — the same one `RegionProps` carries,
   *  lent to the runtime so the default interior can offer a CTA without an
   *  authored view. Optional so a harness can render without a daemon. */
  readonly dispatch?: (action: string, input: object) => Promise<object>
  /** The title bar's action slot, once the chrome has rendered one —
   *  `RegionAdd` portals the region's + into it, right of the name. The
   *  element lives in the shell's header while the view renders in the
   *  interior, so it travels on the runtime rather than through props. */
  readonly titleActions?: HTMLElement | null
  /** Whether the shell offers the region's + here. Absent is yes; the
   *  phone lists what exists and adds nothing, so it lends `false`. */
  readonly addsSessions?: boolean
  /** How `RegionTitle` reports its slot element to the shell. Must be
   *  referentially stable — it is passed straight through as a ref. */
  readonly onTitleActions?: (element: HTMLElement | null) => void
  /** The shell's standing request to open the page's intake (ledger 33),
   *  consumed by `RegionIntake` once it opens. */
  readonly intakeRequest?: IntakeRequest
  readonly consumeIntake?: () => void
}

const RuntimeContext = createContext<TendViewRuntime | undefined>(undefined)

const useRuntime = (): TendViewRuntime => {
  const runtime = useContext(RuntimeContext)
  if (runtime === undefined) {
    throw new Error("Tend view components must be rendered inside a region.")
  }
  return runtime
}

/** Provided by the app around a region's interior. Authors never render it. */
export function TendViewProvider({
  runtime,
  children,
}: {
  readonly runtime: TendViewRuntime
  readonly children: ReactNode
}) {
  return (
    <RuntimeContext.Provider value={runtime}>{children}</RuntimeContext.Provider>
  )
}

/** The region's context, live — re-rendered on every snapshot. */
export const useContextView = (): TendBoardContext => useRuntime().context

/** The shell's hands on a session (rename · archive · kill · revive · move),
 *  when it lent them — a row's inline rename and its ⋯ speak through these. */
export const useSessionAffordances = (): SessionAffordances | undefined => useRuntime().affordances

/** The runtime's dispatcher, when the shell lent one. A custom view already
 *  holds `props.dispatch`; this is how the default interior and shared
 *  components reach the same hand. */
export const useDispatch = ():
  | ((action: string, input: object) => Promise<object>)
  | undefined => useRuntime().dispatch

/** A session's spoken name: what it was named, else its id. */
export const titleOf = (session: TendBoardSession) =>
  session.displayName.length > 0 ? session.displayName : session.id

/** The one sentence a refusal falls back to when the daemon said nothing. */
export const REFUSED_SILENTLY = "Tend refused, and did not say why."

/** A refusal is printed in the daemon's own words wherever there are any;
 *  the fallback exists only for a failure that said nothing. Exported so a
 *  context prints refusals by the kit's rule instead of its own. */
export const refusalOf = (
  failure: unknown,
  fallback: string = REFUSED_SILENTLY,
): string =>
  failure instanceof Error && failure.message.length > 0
    ? failure.message
    : fallback

/* ————— the default card's pinned shape (§9) ————— */

/** tend/ui's default card — either slot draws any subset of this. */
export type DefaultCardDraw = {
  /** one line */
  title?: string
  /** quiet facts */
  chips?: string[]
  tone?: "neutral" | "active" | "warning" | "critical"
  /** A correlation handle, never rendered: the author's own id for the
   *  domain object this session serves (a PR number, a ticket identifier),
   *  so a view can join sessions to the objects they came from instead of
   *  parsing display names. */
  key?: string
}

type CardTone = NonNullable<DefaultCardDraw["tone"]>

const CARD_TONES: readonly CardTone[] = [
  "neutral",
  "active",
  "warning",
  "critical",
]

/* What a slot actually said in the pinned vocabulary. A draw is whatever the
   author published — the default card takes the fields that match its shape
   and ignores the rest, so a foreign draw renders as nothing, never as a
   crash. */
type CardSlotReading = {
  readonly title?: string
  readonly chips: readonly string[]
  readonly tone?: CardTone
  readonly key?: string
}

const readCardSlot = (draw: unknown): CardSlotReading => {
  if (typeof draw !== "object" || draw === null || Array.isArray(draw)) {
    return { chips: [] }
  }
  const slot = draw as Record<string, unknown>
  const title = typeof slot.title === "string" ? slot.title : undefined
  const chips = Array.isArray(slot.chips)
    ? slot.chips.filter((chip): chip is string => typeof chip === "string")
    : []
  const tone = CARD_TONES.find((candidate) => candidate === slot.tone)
  /* The pinned shape says string, but a loop drawing a bare number meant
     the same correlation — read it, speak it as a string. */
  const key =
    typeof slot.key === "string"
      ? slot.key
      : typeof slot.key === "number"
        ? String(slot.key)
        : undefined
  return {
    ...(title === undefined ? {} : { title }),
    chips,
    ...(tone === undefined ? {} : { tone }),
    ...(key === undefined ? {} : { key }),
  }
}

/* The chip palette speaks `positive`; the card vocabulary says `active` for
   the same temperature — the running green. */
const chipToneOf = (tone: CardTone | undefined): TendTone =>
  tone === undefined ? "neutral" : tone === "active" ? "positive" : tone

/* The one strength fold: the strongest non-neutral tone in the set, ranked
   by the `CARD_TONES` order. Every layer that bubbles state — cards,
   sections, trees, groups — folds through here. */
const strongestToneOf = (
  tones: Iterable<CardTone | undefined>,
): CardTone | undefined => {
  let strongest: CardTone | undefined
  for (const tone of tones) {
    if (tone === undefined || tone === "neutral") continue
    if (
      strongest === undefined ||
      CARD_TONES.indexOf(tone) > CARD_TONES.indexOf(strongest)
    ) {
      strongest = tone
    }
  }
  return strongest
}

/* The card wears the strongest tone either slot drew; neutral is the card as
   it stands. */
const strongestCardTone = (
  ...readings: readonly CardSlotReading[]
): CardTone | undefined => strongestToneOf(readings.map(({ tone }) => tone))

/* A session's own tone: the strongest thing either of its two slots drew.
   Reading only the context slot would let a card — or a plate speaking for
   a pile of them, or a closed region's title bar — hide the agent's alarm. */
const sessionTone = (session: TendBoardSession): CardTone | undefined =>
  strongestCardTone(
    readCardSlot(session.card.context),
    readCardSlot(session.card.agent),
  )

/* ————— atoms ————— */

/**
 * A firm chip in one of the four tones. The stamp's geometry with the tone
 * palette's colour — a glance token, not a sentence.
 *
 * The chip clamps its width and ends in an ellipsis, so what it says can be
 * longer than what it prints; the whole string rides along as the native
 * tooltip, which costs nothing and is the one reveal that works before the
 * pointer has decided anything. A chip drawn from something other than text
 * has no such string, and asks for none.
 */
export function Chip({
  tone = "neutral",
  children,
}: {
  readonly tone?: TendTone
  readonly children: ReactNode
}) {
  const spoken =
    typeof children === "string" || typeof children === "number"
      ? String(children)
      : undefined
  return (
    <span
      className={`tend-chip tend-chip--${tone}`}
      data-chip="true"
      {...(spoken === undefined ? {} : { title: spoken })}
    >
      {children}
    </span>
  )
}

/**
 * How many chips of a row print before the overflow chip takes the rest.
 *
 * A chip row is one line. A card that grows a second row of stamps pushes
 * every card under it down the column for facts nobody was reading, so the
 * row prints the chips that fit whole and hands the remainder to a single
 * `+N`. The arithmetic is the same every time: the widths, the gap between
 * neighbours, and the room the `+N` itself needs at the end of the row.
 *
 * Layout is the one thing this file cannot assume it has. Under a test DOM —
 * and before the first paint anywhere — every width reads zero, and a row
 * that trusted those numbers would hide chips it has no evidence do not fit.
 * Unmeasured therefore means every chip prints: the row exactly as it stood
 * before this rule.
 */
export function chipsThatFit({
  rowWidth,
  chipWidths,
  overflowWidth,
  gap,
}: {
  /** the row's own inner width */
  readonly rowWidth: number
  /** each chip's drawn width, in the order they print */
  readonly chipWidths: readonly number[]
  /** what the `+N` chip needs at the end of the row */
  readonly overflowWidth: number
  /** the space between two neighbours */
  readonly gap: number
}): number {
  const count = chipWidths.length
  if (count === 0) return 0
  if (rowWidth <= 0 || chipWidths.some((width) => width <= 0)) return count
  const whole =
    chipWidths.reduce((total, width) => total + width, 0) + gap * (count - 1)
  if (whole <= rowWidth) return count
  let used = 0
  let printed = 0
  for (const width of chipWidths) {
    const reach = used + (printed === 0 ? 0 : gap) + width + gap + overflowWidth
    if (reach > rowWidth) break
    used += (printed === 0 ? 0 : gap) + width
    printed += 1
  }
  /* One chip always prints: it truncates to an ellipsis, which still says
     something, where a row reading only "+4" says nothing at all. */
  return Math.min(Math.max(printed, 1), count - 1)
}

/**
 * The row every card lays its chips in: one line, with whatever did not fit
 * behind a `+N` that reveals it on hover or focus.
 *
 * The count is measured rather than guessed, so the row renders twice on
 * purpose — a pass carrying every chip and a `+N` at its natural width, then
 * the row as it stands. The first pass is never painted, because the layout
 * effect that reads it resolves before the browser draws; `--measuring`
 * holds the chips at their own width for it, since flex would otherwise
 * shrink them into fitting and the row would conclude that everything fits.
 *
 * The revealed list is placed against numbers read when it opens. A column
 * scrolls its interior, so a list positioned inside the card would be cut
 * off at the column's edge; a fixed one is only ever wrong once the page has
 * moved under it, which is why scrolling and resizing close it.
 */
function ChipsRow({
  chips,
  tone,
  className,
}: {
  readonly chips: readonly string[]
  readonly tone: TendTone
  readonly className: string
}) {
  const rowRef = useRef<HTMLSpanElement | null>(null)
  /* One row is one set of chips; a different set measures again. */
  const key = JSON.stringify(chips)
  const [measured, setMeasured] = useState<
    | {
        readonly key: string
        readonly width: number
        readonly printed: number
      }
    | undefined
  >(undefined)
  const [revealed, setRevealed] = useState<CSSProperties | undefined>(undefined)
  /* A different set of chips is a different row: it measures again rather
     than printing the last row's count. */
  const printed = measured?.key === key ? measured.printed : undefined

  useLayoutEffect(() => {
    if (printed !== undefined) return
    const row = rowRef.current
    if (row === null) return
    const drawn = Array.from(row.querySelectorAll<HTMLElement>("[data-chip]"))
    const overflow = row.querySelector<HTMLElement>("[data-chip-overflow]")
    const last = drawn[drawn.length - 1]
    setMeasured({
      key,
      width: row.clientWidth,
      printed: chipsThatFit({
        rowWidth: row.clientWidth,
        chipWidths: drawn.map((chip) => chip.offsetWidth),
        overflowWidth: overflow?.offsetWidth ?? 0,
        /* The gap as drawn, read off the measuring pass rather than
           repeated here from the stylesheet. */
        gap:
          overflow === null || last === undefined
            ? 0
            : Math.max(
                0,
                overflow.offsetLeft - last.offsetLeft - last.offsetWidth,
              ),
      }),
    })
  })

  /* The row's width is a live number between renders: a column resizes, a
     region folds open, the window changes. No clock — the observer speaks
     only when layout does — and a width that did not move measures nothing,
     so the observer cannot talk the row into a loop. */
  useEffect(() => {
    const row = rowRef.current
    if (row === null || typeof ResizeObserver === "undefined") return
    const follow = new ResizeObserver(() => {
      setMeasured((was) =>
        was === undefined || was.width === row.clientWidth ? was : undefined,
      )
    })
    follow.observe(row)
    return () => follow.disconnect()
  }, [])

  useEffect(() => {
    if (revealed === undefined) return
    const close = () => setRevealed(undefined)
    window.addEventListener("scroll", close, true)
    window.addEventListener("resize", close)
    return () => {
      window.removeEventListener("scroll", close, true)
      window.removeEventListener("resize", close)
    }
  }, [revealed])

  const measuring = printed === undefined
  const shown = printed ?? chips.length
  const hidden = chips.slice(shown)
  const reveal = (chip: HTMLElement) => {
    const box = chip.getBoundingClientRect()
    setRevealed({
      left: box.left,
      top: box.bottom + 6,
      /* The list stays on the screen it opened against. */
      maxWidth: Math.max(120, window.innerWidth - box.left - 8),
    })
  }

  return (
    <span
      ref={rowRef}
      className={`tend-chip-row ${className}${
        measuring ? " tend-chip-row--measuring" : ""
      }`}
    >
      {chips.slice(0, shown).map((chip, index) => (
        <Chip key={`${index}-${chip}`} tone={tone}>
          {chip}
        </Chip>
      ))}
      {measuring || hidden.length > 0 ? (
        <span
          className={`tend-chip tend-chip--${tone} tend-chip--overflow`}
          data-chip-overflow="true"
          /* Not a `button`: the whole card already is one, and a button
             inside a button is neither valid nor clickable the way it
             reads. The role and the tab stop give the keyboard the same
             reach, and the stopped click keeps the card from taking over
             underneath it. */
          role="button"
          tabIndex={0}
          aria-expanded={revealed !== undefined}
          aria-label={`${hidden.length} more: ${hidden.join(", ")}`}
          onPointerEnter={(event) => reveal(event.currentTarget)}
          onPointerLeave={() => setRevealed(undefined)}
          onFocus={(event) => reveal(event.currentTarget)}
          onBlur={() => setRevealed(undefined)}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation()
            event.preventDefault()
            if (revealed === undefined) reveal(event.currentTarget)
            else setRevealed(undefined)
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") setRevealed(undefined)
          }}
        >
          {`+${measuring ? chips.length : hidden.length}`}
        </span>
      ) : null}
      {revealed === undefined || hidden.length === 0 ? null : (
        <span className="tend-chip-overflow" role="list" style={revealed}>
          {hidden.map((chip, index) => (
            <span
              key={`${index}-${chip}`}
              className="tend-chip-overflow__item"
              role="listitem"
            >
              {chip}
            </span>
          ))}
        </span>
      )}
    </span>
  )
}

/**
 * The living-state stamp recipe. `SessionState` renders one for what Tend
 * knows; an author who wants the same shape for something they know can use
 * this directly.
 */
export function Stamp({
  tone = "neutral",
  children,
}: {  /** `neutral` is the quiet print a passive state gets; the others stamp. */
  readonly tone?: "neutral" | "positive" | "critical"
  readonly children: ReactNode
}) {
  return (
    <span
      className={`session-card__state${
        tone === "positive"
          ? " session-card__state--running"
          : tone === "critical"
            ? " session-card__state--error"
            : ""
      }`}
    >
      {children}
    </span>
  )
}

/* ————— the authored middle —————
   The primitives every shipped view used to hand-roll: the quiet section
   label, the chip row, the link out, the dispatch button with its pending
   and refusal states, the card-shaped shell for an object that has no
   session yet, and the folder. They exist so the cheapest way to build a
   region is also the one that looks native — the same deal as everything
   else here: import them, or copy the source and own them. */

/** The quiet uppercase eyebrow a group of things sits under. */
export function SectionLabel({ children }: { readonly children: ReactNode }) {
  return <p className="section-label">{children}</p>
}

/**
 * Chips, side by side — the row for children an author composes themselves.
 * It wraps, because it cannot know what it is holding; a row of plain chip
 * strings goes through the card's own one-line row instead, which measures
 * what fits and hands the rest to a `+N`.
 */
export function ChipRow({ children }: { readonly children: ReactNode }) {
  return <span className="chip-row">{children}</span>
}

/**
 * A link that leaves Tend — opens outside, wears the leaving mark.
 *
 * Inside the shell the anchor's own navigation goes nowhere: a webview
 * swallows a new window, which is a link that looks alive and is not. So the
 * address is offered to the shell first, and the click is handed over when
 * the shell takes it. Outside the shell — the visual harness in a real
 * browser — nobody takes it and the anchor behaves the way an anchor
 * behaves.
 */
export function ExternalLink({
  href,
  className = "quiet-link",
  children,
}: {
  readonly href: string
  /** The link's look: the kit's quiet link (a bordered press with the arrow)
   *  unless the author lays their own utilities on it — a bare number on a
   *  row is a door too, and must not dress as a button. */
  readonly className?: string
  readonly children: ReactNode
}) {
  /* Read directly, not through `useRuntime`: a link is the one component an
     author might reach for outside a region, and it must not throw there. */
  const openExternal = useContext(RuntimeContext)?.openExternal
  return (
    <a
      className={className}
      href={href}
      target="_blank"
      rel="noreferrer"
      onClick={(event) => {
        if (openExternal?.(href) === true) event.preventDefault()
      }}
    >
      {children}
      <ArrowUpRight size={12} aria-hidden="true" />
    </a>
  )
}

/**
 * A CTA wired to one of this context's actions, carrying the states every
 * shipped view rebuilt by hand: disabled and `aria-busy` while the dispatch
 * is in flight, and the daemon's refusal printed beside it — persisting
 * until this control's next success, so a refusal cannot vanish on a
 * snapshot tick before it has been read.
 *
 * Inside the default interior the runtime's dispatcher answers; a custom
 * view passes its own `props.dispatch`.
 */
export function ActionButton({
  action,
  input,
  dispatch,
  icon,
  children,
}: {
  readonly action: string
  readonly input?: object
  readonly dispatch?: (action: string, input: object) => Promise<object>
  readonly icon?: ReactNode
  readonly children: ReactNode
}) {
  const runtime = useRuntime()
  const send = dispatch ?? runtime.dispatch
  const [pending, setPending] = useState(false)
  const [refusal, setRefusal] = useState<string | undefined>()
  return (
    <>
      <button
        className="action-button"
        type="button"
        disabled={pending || send === undefined}
        aria-busy={pending || undefined}
        onClick={() => {
          if (send === undefined || pending) return
          setPending(true)
          void send(action, input ?? {}).then(
            () => {
              setPending(false)
              setRefusal(undefined)
            },
            (failure) => {
              setPending(false)
              setRefusal(
                refusalOf(
                  failure,
                  "Tend could not run this action. Try again.",
                ),
              )
            },
          )
        }}
      >
        {icon}
        {children}
      </button>
      {refusal === undefined ? null : (
        <span className="action-refusal" role="alert">
          {refusal}
        </span>
      )}
    </>
  )
}

/* ————— a view's hand on the daemon, keyed ————— */

/** One control's life: in flight, refused in the daemon's words, or answered. */
export type ControlState = {
  readonly busy?: boolean
  readonly failure?: string
  readonly note?: string
}

export type Controls = {
  readonly state: (key: string) => ControlState
  readonly run: (
    key: string,
    action: string,
    input: object,
    answered?: (answer: object) => string,
  ) => void
}

/** One control's identity, shared by the press and the line that prints its
 *  refusal underneath: `controlKey("fix", 3075)` → `"fix:3075"`. */
export const controlKey = (kind: string, id: string | number): string =>
  `${kind}:${id}`

/**
 * Every authored view with more than one call to action needs the same
 * three facts per press — is it in flight, what did Tend refuse with, what
 * did it answer — and each view used to keep them for itself, with its own
 * fallback sentence and its own refusal markup. This is that record, keyed,
 * once: `run` marks the key busy, then either clears it (keeping the answer
 * `answered` turns into a note) or prints the refusal, which stays until
 * the key's next press so a snapshot tick cannot erase it unread.
 */
export const useControls = (
  dispatch: (action: string, input: object) => Promise<object>,
): Controls => {
  const [states, setStates] = useState<Record<string, ControlState>>({})
  const patch = (key: string, state: ControlState) =>
    setStates((current) => ({ ...current, [key]: state }))
  return {
    state: (key) => states[key] ?? {},
    run: (key, action, input, answered) => {
      patch(key, { busy: true })
      void dispatch(action, input).then(
        (answer) =>
          patch(key, answered === undefined ? {} : { note: answered(answer) }),
        (failure: unknown) => patch(key, { failure: refusalOf(failure) }),
      )
    },
  }
}

/** The daemon's refusal, printed under the control that earned it. Nothing
 *  when there is none, so a caller passes the state through unguarded. */
export function Refusal({ text }: { readonly text?: string | undefined }) {
  return text === undefined ? null : (
    <div className="type-mono-copy text-critical-text" role="alert">
      {text}
    </div>
  )
}

/**
 * The card's geometry without a session behind it: for the domain objects a
 * loop discovered that no one has started yet — a PR with no babysitter, a
 * delegation still pending. It shares the real card's skin, so an object row
 * and a live session read as the same species; `sessionId` marks a shell
 * standing in for a known session so the move layer can still measure it.
 */
export function CardShell({
  tone,
  sessionId,
  title,
  chips,
  trailing,
  children,
}: {
  readonly tone?: DefaultCardDraw["tone"]
  readonly sessionId?: string
  /** The row's one-line name, in the card's own face. */
  readonly title?: string
  /** Quiet facts under the title, toned with the shell. */
  readonly chips?: readonly string[]
  readonly trailing?: ReactNode
  readonly children?: ReactNode
}) {
  return (
    <article
      className={`session-card session-card--shell${
        tone === undefined || tone === "neutral" ? "" : ` session-card--${tone}`
      }`}
      {...(sessionId === undefined ? {} : { "data-session-id": sessionId })}
    >
      <span className="session-card__body">
        {title === undefined ? null : (
          <span className="session-card__title">{title}</span>
        )}
        {chips === undefined || chips.length === 0 ? null : (
          <ChipsRow
            className="chip-row"
            chips={chips}
            tone={chipToneOf(tone)}
          />
        )}
        {children}
      </span>
      {trailing === undefined ? null : (
        <div className="session-card__trailing">{trailing}</div>
      )}
    </article>
  )
}

/** The vertical rhythm a region interior stacks in — sections, rows, decks. */
export function Stack({ children }: { readonly children: ReactNode }) {
  return <div className="tend-stack">{children}</div>
}

/* ————— the fold: stacked cards —————
   One containment primitive for everything that holds more: a stack of
   cards under a plate. The plate — the name and its drawn line — is
   always visible and is the single toggle: nothing floats anywhere else.
   Stacked, the cards travel up under the plate and press flat into drawn
   edges, one edge per card up to three, the count and any fire riding
   the plate's line. Dealt, the edges release and the cards drop back
   into their slots. Every travel distance and the body's height are
   measured from the real layout, never guessed, so the motion is exact
   for any mix of cards and rows. Open state is component state — a
   snapshot tick never re-stacks what the user dealt out. */

/**
 * The stack of cards. `speech` names it whole — "Unstack <speech>" /
 * "Stack <speech>"; `label` is what the plate prints (a bare drawn dash
 * when nameless); the plate's line says `edge` (the card count unless
 * told otherwise) and wears the fire while pressed, so stacking never
 * hides one silently.
 *
 * The state is one synchronous fact — open or pressed — and every bit of
 * motion is a CSS transition between those two class states. Heights are
 * pixels, never `fr` tricks: interpolating `grid-template-rows` collapses
 * on a curve the choreography can't share, so the body's height is a
 * layout read after render, like each card's travel distance. Cards slide
 * between their slots and the pile with their own delays — travel first,
 * press second, bottom card leading the gather — and a click mid-flight
 * simply reverses; no clock runs anywhere. Pressed cards are not removed;
 * they are sealed — `inert` and hidden from the tree — which is what the
 * tests assert. Open state is component state — a snapshot tick never
 * re-stacks what the user dealt out.
 */
export function CardStack({
  speech,
  label,
  edge,
  fire,
  defaultOpen = false,
  children,
}: {
  /** The stack's name, spoken whole: "Unstack <speech>" / "Stack <speech>". */
  readonly speech: string
  /** What the plate prints; a bare drawn dash when omitted. */
  readonly label?: ReactNode
  /** What the pressed stack's plate line prints; defaults to the card count. */
  readonly edge?: string
  /** The strongest state pressed inside, marked on the plate while pressed. */
  readonly fire?: "warning" | "critical"
  readonly defaultOpen?: boolean
  readonly children: ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  const bodyRef = useRef<HTMLDivElement | null>(null)
  const itemsRef = useRef<HTMLDivElement | null>(null)
  const items = Children.toArray(children)
  const edges = Math.min(items.length, 3)
  /* A card's identity is its own key, never the slot it happens to sit in: a
     snapshot that inserts, removes or reorders items must move the cards, not
     re-deal what is inside them — a dispatch in flight, a refusal on screen, a
     rename half typed all belong to the card, and remounting would hand a
     running action's disabled state to whoever inherited its position. Only a
     child that named nothing falls back to its position, and so does a
     repeated name, since two cards cannot be the same card. */
  const claimed = new Set<string>()
  const keys = items.map((item, index) => {
    const own = isValidElement(item) ? item.key : null
    const key = own === null || claimed.has(own) ? `at ${index}` : own
    claimed.add(key)
    return key
  })

  /* The two measured numbers, read from the real layout: the body's natural
     height (the slot glides between it and 0) and each card's offset to the
     pile at the container's top. The lifts change whenever the cards
     reorder, so they are read every render; the height is read once here and
     kept honest by the observer below.

     The shell folds a region on this exact grammar (`ui/src/fold.ts`), and
     the two are deliberately not one function: this file is copied whole
     into a context that owns it (§9), so everything it reaches for has to be
     either a public `tend/ui` export or spelled here. */
  useLayoutEffect(() => {
    const rows = itemsRef.current
    if (rows === null) return
    for (const child of Array.from(rows.children)) {
      if (child instanceof HTMLElement && child.dataset.stackItem === "true") {
        child.style.setProperty("--stack-lift", `${-child.offsetTop}px`)
      }
    }
  })

  /* An empty stack renders nothing at all, so a stack whose first cards
     arrive in a later snapshot mounts its body only then — both effects key
     on that emptiness flipping, or the height would stay unset and the
     first fold would jump instead of glide. */
  const empty = items.length === 0
  useLayoutEffect(() => {
    const body = bodyRef.current
    body?.parentElement?.style.setProperty(
      "--stack-height",
      `${body.offsetHeight}px`,
    )
  }, [empty])

  /* The body's height is a live number between renders too: a nested stack
     dealing open, or any card growing, resizes the body without this
     component rendering. Still no clock — the observer speaks only when
     layout does — and it holds the slot and the body it measures, nothing
     more. */
  useEffect(() => {
    const body = bodyRef.current
    if (body === null || typeof ResizeObserver === "undefined") return
    const slot = body.parentElement
    if (slot === null) return
    const follow = new ResizeObserver(() => {
      slot.style.setProperty("--stack-height", `${body.offsetHeight}px`)
    })
    follow.observe(body)
    return () => follow.disconnect()
  }, [empty])

  if (items.length === 0) return null
  const bare = label === undefined
  return (
    <div
      className={`card-stack${open ? " card-stack--open" : ""}${
        bare ? " card-stack--bare" : ""
      }`}
    >
      <button
        className="card-stack__plate"
        type="button"
        aria-expanded={open}
        aria-label={`${open ? "Stack" : "Unstack"} ${speech}`}
        onClick={() => setOpen((wasOpen) => !wasOpen)}
      >
        <span className="card-stack__plate-row">
          {bare ? (
            <span className="card-stack__dash" />
          ) : (
            <span className="section-label">{label}</span>
          )}
          <span className="card-stack__edge">
            {fire === undefined ? null : (
              <span className={`tend-fire tend-fire--${fire}`} />
            )}
            {edge ?? String(items.length)}
          </span>
        </span>
        <span
          className="card-stack__under"
          style={{ "--under-height": `${edges * 6 + (edges - 1) * 3}px` } as CSSProperties}
        >
          {Array.from({ length: edges }, (_, index) => (
            <span
              key={index}
              className={`card-stack__line card-stack__line--${index + 1}`}
            />
          ))}
        </span>
      </button>
      <div
        className="card-stack__body-slot"
        inert={!open}
        aria-hidden={!open || undefined}
      >
        <div className="card-stack__body" ref={bodyRef}>
          <div className="card-stack__items" ref={itemsRef}>
            {items.map((item, index) => (
              <div
                key={keys[index]}
                className="card-stack__item"
                data-stack-item="true"
                style={
                  {
                    "--stack-index": index,
                    "--stack-rindex": items.length - 1 - index,
                  } as CSSProperties
                }
              >
                <div className="card-stack__press">{item}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

/**
 * A named group of stacked cards: the plate is the eyebrow — the name and
 * its drawn line — and the whole interaction lives on it. Open by default —
 * a section is a room, not a drawer; folded, the section is literally its
 * cards pressed flat under the name, the count and any warning or critical
 * still speaking from the plate.
 */
export function Section({
  label,
  speech = label,
  count,
  tone,
  defaultOpen = true,
  children,
}: {
  readonly label: string
  /** How the fold speaks of it — "Stack <speech>" / "Unstack <speech>";
   *  the label unless told. A label that already says what the pile is
   *  ("Stack #40") passes the bare name here so the verb never stutters. */
  readonly speech?: string
  readonly count?: number
  /** The strongest state inside — only warning and critical mark the stack. */
  readonly tone?: DefaultCardDraw["tone"]
  readonly defaultOpen?: boolean
  readonly children: ReactNode
}) {
  return (
    <section className="tend-section">
      <CardStack
        speech={speech}
        label={label}
        {...(count === undefined ? {} : { edge: String(count) })}
        {...(tone === "warning" || tone === "critical" ? { fire: tone } : {})}
        defaultOpen={defaultOpen}
      >
        {children}
      </CardStack>
    </section>
  )
}

/**
 * A folder: the holder's card with what it holds listed in its own foot.
 * One frame — the summary's own border gives way to the folder's, so a
 * holder never reads as a box in a box. The foot is one edge line (the
 * fold, the count, a live dot while something inside runs, and the tree's
 * verb at its end) and, dealt out, the rows under it. Closed by default —
 * a drawer, not a room. Open state is component state — a snapshot tick
 * never re-folds a folder the user dealt out; the rows stay mounted and
 * sealed (`inert`, hidden) so a dispatch in flight on one survives the fold.
 */
export function Disclosure({
  label,
  count,
  tone,
  live = false,
  defaultOpen = false,
  summary,
  edge,
  verb,
  className,
  children,
}: {
  /** What unstacking reveals, spoken whole: "Unstack <label>" / "Stack <label>". */
  readonly label: string
  readonly count?: number
  /** The strongest state inside — only warning and critical mark the edge. */
  readonly tone?: DefaultCardDraw["tone"]
  /** Something inside is running: a positive dot on the edge line. */
  readonly live?: boolean
  readonly defaultOpen?: boolean
  /** The always-visible layer — the holder's own card. */
  readonly summary: ReactNode
  /** What the edge line prints; "<count> inside" unless told. */
  readonly edge?: string
  /** The tree's verb, at the edge line's end — a stop for everything inside. */
  readonly verb?: ReactNode
  /** Extra classes on the frame — a context whose tiles wear a firmer line. */
  readonly className?: string
  /** Rows (`SessionRow` or row-shaped nodes), never cards. */
  readonly children: ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  const rowsId = useId()
  const fire = tone === "warning" || tone === "critical" ? tone : undefined
  return (
    <div
      className={`disclosure${className === undefined ? "" : ` ${className}`}`}
      data-open={open ? "true" : "false"}
    >
      {summary}
      <div className="disclosure__foot">
        <div className="disclosure__edge">
          <button
            className="disclosure__press"
            type="button"
            aria-expanded={open}
            aria-controls={rowsId}
            aria-label={`${open ? "Stack" : "Unstack"} ${label}`}
            onClick={() => setOpen((wasOpen) => !wasOpen)}
          >
            <ChevronRight
              size={14}
              aria-hidden="true"
              className="disclosure__chevron"
            />
            <span>{edge ?? `${count ?? Children.count(children)} inside`}</span>
            {fire === undefined ? null : (
              <span className={`tend-fire tend-fire--${fire}`} />
            )}
            {live ? <span className="tend-fire tend-fire--live" /> : null}
          </button>
          {verb === undefined ? null : (
            <span className="disclosure__verb">{verb}</span>
          )}
        </div>
        <div
          id={rowsId}
          className="disclosure__rows"
          role="group"
          inert={!open}
          hidden={!open}
          aria-hidden={!open || undefined}
        >
          {children}
        </div>
      </div>
    </div>
  )
}

/* ————— the high middle: policies over the primitives —————
   The kit serves three hands: contexts that pick up a template whole,
   views that want a policy without rebuilding it, and views composing the
   primitives raw. These components are the second hand's shelf — each one
   is a policy (how trees fold, how groups file, how sessions join) that a
   template is a single thin component over. */

export type StackTreeNode<T> = {
  readonly key: string
  readonly item: T
  readonly children: ReadonlyArray<StackTreeNode<T>>
}

/**
 * Chains flat items into the forest `TreeStack` renders. Order belongs to
 * the caller: roots and children keep the order of `items`, so sort first.
 * An item whose parent key is unknown roots its own tree, and one a cycle
 * makes unreachable still roots — nothing hidden.
 */
export const treeOf = <T,>(
  items: readonly T[],
  keyOf: (item: T) => string | number,
  parentKeyOf: (item: T) => string | number | undefined,
): Array<StackTreeNode<T>> => {
  const idOf = (item: T): string => String(keyOf(item))
  const parentIdOf = (item: T): string | undefined => {
    const parent = parentKeyOf(item)
    return parent === undefined ? undefined : String(parent)
  }
  const keys = new Set(items.map(idOf))
  const childrenBy = new Map<string, T[]>()
  for (const item of items) {
    const parent = parentIdOf(item)
    if (parent === undefined || !keys.has(parent)) continue
    const siblings = childrenBy.get(parent)
    if (siblings === undefined) childrenBy.set(parent, [item])
    else siblings.push(item)
  }
  const placed = new Set<string>()
  const build = (item: T): StackTreeNode<T> => {
    const key = idOf(item)
    placed.add(key)
    return {
      key,
      item,
      children: (childrenBy.get(key) ?? []).flatMap((child) =>
        placed.has(idOf(child)) ? [] : [build(child)],
      ),
    }
  }
  const roots: Array<StackTreeNode<T>> = []
  for (const item of items) {
    const parent = parentIdOf(item)
    if (parent !== undefined && keys.has(parent)) continue
    /* Two items sharing a key would build twice — the first one stands. */
    if (!placed.has(idOf(item))) roots.push(build(item))
  }
  for (const item of items) {
    if (!placed.has(idOf(item))) roots.push(build(item))
  }
  return roots
}

const treeSizeOf = <T,>(node: StackTreeNode<T>): number =>
  1 + node.children.reduce((sum, child) => sum + treeSizeOf(child), 0)

/**
 * A forest of cards rendered as stacks you navigate — and the room they
 * stand in. Each tree is a section named "Stack <speech>" (a lone card
 * stands plain); inside, a linear run flows flat with a crumb naming what
 * each card grows on, and at a fork each side branch folds into a nested
 * closed section right where it leaves — dealt open as you walk down.
 * `unplaced` sessions render at the tail, so the nothing-hidden law is
 * discharged by the layer that states it. Feed it `treeOf`, or any forest
 * of the same shape.
 */
export function TreeStack<T>({
  nodes,
  row,
  speechFor,
  crumbFor,
  toneOf,
  unplaced = [],
}: {
  readonly nodes: ReadonlyArray<StackTreeNode<T>>
  /** The card an item wears — a session's card, a shell, anything. */
  readonly row: (item: T) => ReactNode
  /** Names an item wherever the tree speaks of it — sections and forks. */
  readonly speechFor: (item: T) => string
  /** What a card says about the one it grows on; "on <speech>" unless told. */
  readonly crumbFor?: (parent: T) => string
  /** The strongest state a single card carries. */
  readonly toneOf?: (item: T) => DefaultCardDraw["tone"]
  /** Sessions the tree does not know — they still render, at the tail. */
  readonly unplaced?: readonly TendBoardSession[]
}) {
  const crumb = crumbFor ?? ((parent: T) => `on ${speechFor(parent)}`)
  const toneIn = (node: StackTreeNode<T>): DefaultCardDraw["tone"] =>
    strongestToneOf([toneOf?.(node.item), ...node.children.map(toneIn)])
  const rows = (
    node: StackTreeNode<T>,
    depth: number,
    parent?: T,
  ): ReactNode[] => {
    const [runsOn, ...forks] = node.children
    const lift = { "--tree-depth": depth } as CSSProperties
    return [
      <div key={node.key} className="tree-stack__row" style={lift}>
        {parent === undefined ? null : (
          <p className="tree-stack__crumb">{crumb(parent)}</p>
        )}
        {row(node.item)}
      </div>,
      ...forks.map((fork) => (
        <div key={`fork-${fork.key}`} className="tree-stack__fork" style={lift}>
          <Section
            label={speechFor(fork.item)}
            count={treeSizeOf(fork)}
            tone={toneIn(fork)}
            defaultOpen={false}
          >
            {rows(fork, 0, node.item)}
          </Section>
        </div>
      )),
      ...(runsOn === undefined ? [] : rows(runsOn, depth + 1, node.item)),
    ]
  }
  return (
    <SessionList>
      {nodes.map((root) =>
        root.children.length === 0 ? (
          <Fragment key={root.key}>{row(root.item)}</Fragment>
        ) : (
          <Section
            key={root.key}
            label={`Stack ${speechFor(root.item)}`}
            speech={speechFor(root.item)}
            count={treeSizeOf(root)}
            tone={toneIn(root)}
          >
            {rows(root, 0)}
          </Section>
        ),
      )}
      {unplaced.map((session) => (
        <SessionCard key={session.id} session={session} />
      ))}
    </SessionList>
  )
}

/**
 * Items filed under their group's section, the groupless gathered last
 * under `ungrouped` — and when nothing names a group at all, the plain
 * list stands (a lone ungrouped header would just be noise). Each section
 * folds, wearing its count and the strongest warning or critical inside.
 */
export function GroupedSections<T>({
  items,
  groupOf,
  ungrouped,
  row,
  toneOf,
}: {
  readonly items: readonly T[]
  readonly groupOf: (item: T) => string | undefined
  /** The name the groupless file under. */
  readonly ungrouped: string
  /** The card an item wears; the element carries its own key. */
  readonly row: (item: T) => ReactNode
  /** The strongest state a single item carries. */
  readonly toneOf?: (item: T) => DefaultCardDraw["tone"]
}) {
  const groups = new Map<string, T[]>()
  for (const item of items) {
    const group = groupOf(item) ?? ungrouped
    const members = groups.get(group)
    if (members === undefined) groups.set(group, [item])
    else members.push(item)
  }
  if (groups.size === 1 && groups.has(ungrouped)) {
    return <SessionList>{items.map(row)}</SessionList>
  }
  const sections = [...groups].sort(
    ([left], [right]) => Number(left === ungrouped) - Number(right === ungrouped),
  )
  return (
    <Stack>
      {sections.map(([label, members]) => (
        <Section
          key={label}
          label={label}
          count={members.length}
          tone={
            toneOf === undefined ? undefined : strongestToneOf(members.map(toneOf))
          }
        >
          {members.map(row)}
        </Section>
      ))}
    </Stack>
  )
}

/**
 * The draw↔session join, one level up from `useContextView`: a session
 * stands for the object whose key its card carries. The card's own `key`
 * is the correlation; `fallback` (usually a read of the display name)
 * joins only the sessions whose cards have not been drawn yet. `unplaced`
 * keeps the nothing-hidden law — every session the draw does not know,
 * keyless ones included, still renders somewhere.
 */
export const useSessionIndex = (
  fallback?: (session: TendBoardSession) => string | number | undefined,
): {
  readonly sessionFor: (key: string | number) => TendBoardSession | undefined
  readonly unplaced: (known: Iterable<string | number>) => TendBoardSession[]
} => {
  const { sessions } = useContextView()
  /* Each session's key, derived once: the card read through the one pinned
     reader, then the caller's fallback. */
  const keyed = sessions.map((session) => {
    const drawn = readCardSlot(session.card.context).key
    if (drawn !== undefined) return [drawn, session] as const
    const fell = fallback?.(session)
    return [fell === undefined ? undefined : String(fell), session] as const
  })
  const index = new Map<string, TendBoardSession>()
  for (const [key, session] of keyed) {
    if (key !== undefined) index.set(key, session)
  }
  return {
    sessionFor: (key) => index.get(String(key)),
    unplaced: (known) => {
      const drawn = new Set([...known].map(String))
      /* Two sessions may carry one key — an author's mistake, a stale draw, a
         second babysitter on the same PR. Only the one the join actually
         answers with has been placed; the other has no card standing for it
         anywhere, so it belongs in the tail. Nothing hidden means nothing
         hidden even when the keys collide. */
      return keyed
        .filter(
          ([key, session]) =>
            key === undefined ||
            !drawn.has(key) ||
            index.get(key) !== session,
        )
        .map(([, session]) => session)
    },
  }
}

/**
 * A session in miniature — the row a folder's interior is made of: the
 * liveness dot, the name (click takes the session over), the agent's
 * latest word in its own hand, a mono fact when the holder has one, and
 * the quiet actions that show under the hand. The full card is one layer
 * up; this row is what lets a holder contain many without the region
 * growing by a card each. Depth is the holder's to say — one step per
 * level, the stylesheet owns the step.
 */
export function SessionRow({
  session,
  name,
  fact,
  depth = 0,
  actions,
  trailing,
}: {
  readonly session: TendBoardSession
  /** Prints instead of the session's display name — a holder that knows a
   *  truer name (the goal, while the name is still a join key). */
  readonly name?: string
  /** A mono fact after the name: "returned", "launch lost". */
  readonly fact?: string
  /** How deep the row sits under its holder; 0 for a direct child. */
  readonly depth?: number
  /** Archive, and Kill while alive — shown under the hand, never at rest. */
  readonly actions?: "quiet"
  readonly trailing?: ReactNode
}) {
  const { affordances } = useRuntime()
  const title = name ?? titleOf(session)
  const agent = readCardSlot(session.card.agent)
  return (
    <div
      className={`session-row${
        session.alive ? "" : " session-row--resting"
      }`}
      data-session-id={session.id}
      style={{ "--row-depth": depth } as CSSProperties}
    >
      <span
        className={`session-row__dot${
          session.alive ? " session-row__dot--running" : ""
        }`}
        aria-hidden="true"
      />
      <button
        className="session-row__open"
        type="button"
        aria-label={`Open ${title} — ${session.alive ? "running" : "resting"}`}
        title={`Open ${title}`}
        disabled={affordances === undefined}
        onClick={() => affordances?.takeOver(session)}
      >
        <span className="session-row__name">{title}</span>
      </button>
      {agent.title === undefined ? null : (
        <span className="session-row__hand">{agent.title}</span>
      )}
      {fact === undefined ? null : (
        <span className="session-row__fact">{fact}</span>
      )}
      {trailing}
      {actions === undefined || affordances === undefined ? null : (
        <span className="session-row__actions">
          <IconActionButton
            label={`Archive ${title}`}
            title="Archive"
            onClick={() => affordances.archive(session)}
          >
            <Archive size={15} aria-hidden="true" />
          </IconActionButton>
          {session.alive ? (
            <IconActionButton
              label={`Kill ${title}`}
              title="Kill"
              onClick={() => affordances.kill(session)}
            >
              <X size={15} aria-hidden="true" />
            </IconActionButton>
          ) : null}
        </span>
      )}
    </div>
  )
}

/**
 * A row with nothing behind it — the `SessionRow` geometry for a thing that
 * is not a session: a delegation whose launch was lost, a place kept for a
 * session that never came. The dot says what stands there (`running`,
 * `resting`, or `kept` — hollow and dashed); `onOpen` makes the name a
 * press; `trailing` waits under the hand and shows on hover; depth steps
 * 14px per level like the session row. Utilities only, no stylesheet: this
 * is the shape the kit's rows migrate to.
 */
export function Row({
  dot,
  name,
  fact,
  depth = 0,
  trailing,
  onOpen,
  id,
}: {
  readonly dot: "running" | "resting" | "kept"
  readonly name: string
  /** A mono fact after the name: "launch lost". */
  readonly fact?: string
  readonly depth?: number
  /** Quiet controls, shown on hover or while one of them holds focus. */
  readonly trailing?: ReactNode
  readonly onOpen?: () => void
  /** A correlation handle for the row's element (`data-row`), never drawn. */
  readonly id?: string
}) {
  const dotLook =
    dot === "running"
      ? "border-positive-dot bg-positive-dot"
      : dot === "kept"
        ? "border-dashed border-hairline"
        : "border-hairline"
  const nameLook = "block min-w-0 truncate text-card text-ink"
  return (
    <div
      className={`group flex min-w-0 min-h-8 items-center gap-[9px] rounded-control py-[3px] pr-2.5 font-mono transition-colors hover:bg-paper-deep${
        dot === "running" ? "" : " opacity-[0.66]"
      }`}
      style={{ paddingLeft: `calc(10px + ${depth} * 14px)` }}
      {...(id === undefined ? {} : { "data-row": id })}
    >
      <span
        aria-hidden="true"
        className={`size-[7px] flex-none rounded-full border-[1.5px] ${dotLook}`}
      />
      {onOpen === undefined ? (
        <span className={nameLook}>{name}</span>
      ) : (
        <button
          type="button"
          className={`${nameLook} cursor-pointer border-0 bg-transparent p-0 text-left hover:text-accent`}
          aria-label={`Open ${name}`}
          title={`Open ${name}`}
          onClick={onOpen}
        >
          {name}
        </button>
      )}
      {fact === undefined ? null : (
        <span className="flex-none text-fact tracking-[0.04em] text-muted [.board-scroll--focus_&]:hidden">
          {fact}
        </span>
      )}
      {trailing === undefined ? null : (
        <span className="flex flex-none opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 [.board-scroll--focus_&]:hidden">
          {trailing}
        </span>
      )}
    </div>
  )
}

/* ————— region furniture ————— */

/**
 * The region's name and its session count, exactly as the board prints
 * them. `children` land on the title line.
 *
 * The name never breaks mid-word: it runs on one line and ends in an
 * ellipsis, wearing its whole self as the `title` — the name, not a
 * sentence about it. And the count rests silent at zero: the rule under
 * the title bar already says the region is empty, and a "0" printed at
 * glance size reads as a mark rather than as nothing.
 *
 * The rail's title bar. On Home the workspace tab names the region and
 * counts its sessions, and the region renders no title bar at all — only
 * a heading for assistive tech.
 */
export function RegionTitle({ children }: { readonly children?: ReactNode }) {
  const runtime = useRuntime()
  const count = runtime.context.sessions.length
  return (
    <div className="context-region__title">
      <div className="context-region__title-line">
        <h2 id={runtime.titleId} title={runtime.context.title}>
          {runtime.context.title}
        </h2>
        {/* Where a region's + lands (`RegionAdd`): right of the name, on the
            one line a closed context keeps. Rendered empty here — the button
            arrives by portal from the interior, which owns its behavior. */}
        <span
          className="context-region__title-actions"
          ref={runtime.onTitleActions}
        />
        {children}
      </div>
      {count === 0 ? null : (
        <span className="context-region__count">
          {count} {count === 1 ? "session" : "sessions"}
        </span>
      )}
    </div>
  )
}

/* ————— Tend's loader ————— */

/**
 * Tend's one loader: the brand's leaf, swaying in the wind while something
 * grows — a clone being prepared, a session being spawned. Anywhere the app
 * waits on real work, this is the mark it wears; the generic turning ring
 * is for controls too small to hold a leaf.
 */
export function TendLoader({
  label = "Working…",
}: {
  readonly label?: string
}) {
  return (
    <span className="tend-loader" role="status" aria-label={label} title={label}>
      <Leaf className="tend-loader__leaf" size={15} aria-hidden="true" />
    </span>
  )
}

/**
 * The card a session will be, while it is still being prepared: the same
 * paper and geometry as `SessionCard`, holding placeholder bars instead of
 * facts. Rendered by a view from the moment its + is pressed until the
 * snapshot brings the real card, so the column shows where the work will
 * land rather than nothing.
 */
export function SkeletonCard({
  label = "Preparing a session…",
}: {
  readonly label?: string
}) {
  return (
    <div className="skeleton-card" role="status" aria-label={label}>
      <span className="skeleton-card__bar skeleton-card__bar--title" />
      <span className="skeleton-card__row">
        <span className="skeleton-card__bar skeleton-card__bar--chip" />
        <span className="skeleton-card__bar skeleton-card__bar--chip" />
      </span>
    </div>
  )
}

/* ————— the region's + ————— */

const REGION_ADD_PANEL_WIDTH = 320

/**
 * The one new-session affordance every region wears the same way: a + on the
 * title bar, right of the name. What pressing it means belongs to the
 * context — `onPress` runs an instant action (a new shell, a new worker);
 * `children` opens a small panel under the button instead (choose a ticket,
 * choose a pull request) and receives `close` to call when the choice lands.
 *
 * The button lives in the header's slot by portal, so it stays reachable
 * while the region is folded — the title bar is the one line a closed
 * context keeps. The panel is fixed-position, measured from the button when
 * it opens, so no scrolling column or narrow rail can clip it; any outside
 * press, Esc, or outside scroll closes it.
 */
export function RegionAdd({
  label,
  title,
  busy: busyProp,
  onPress,
  onSubmit,
  canSubmit = true,
  submitLabel = "Send",
  busyLabel,
  skeleton,
  children,
}: {
  readonly label: string
  readonly title?: string
  /** A dispatch in flight: the + itself turns and disables. */
  readonly busy?: boolean
  /** The instant flow — one press, one action. Ignored when `children`
   *  makes the + open a panel instead. */
  readonly onPress?: () => void
  /** The submit flow: the + owns the dispatch's life. With `children` the
   *  panel becomes a form ending in a submit press; the resolved promise
   *  closes it, a rejection prints the refusal under the fields. Without
   *  `children` the + itself is the press. Either way the region shows a
   *  skeleton card where the new session will land while it is in flight,
   *  and the refusal under the +'s own row. */
  readonly onSubmit?: () => Promise<unknown>
  readonly canSubmit?: boolean
  readonly submitLabel?: string
  readonly busyLabel?: string
  /** The skeleton's caption while `onSubmit` is in flight. */
  readonly skeleton?: string
  /** The panel flow: rendered under the button until `close` is called. */
  readonly children?: (close: () => void) => ReactNode
}) {
  const { titleActions, addsSessions } = useRuntime()
  const buttonRef = useRef<HTMLButtonElement | null>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)
  const [anchor, setAnchor] = useState<{ top: number; left: number } | null>(
    null,
  )
  const [pending, setPending] = useState(false)
  const [refusal, setRefusal] = useState<string | undefined>()
  const busy = busyProp === true || pending
  const open = anchor !== null
  const close = useCallback(() => setAnchor(null), [])
  /* The one submit: busy while Tend answers; success closes the panel and
     clears the last refusal, a rejection prints it where the press was. */
  const submit = useCallback(() => {
    if (onSubmit === undefined || pending || !canSubmit) return
    setPending(true)
    setRefusal(undefined)
    void onSubmit().then(
      () => {
        setPending(false)
        close()
      },
      (failure: unknown) => {
        setPending(false)
        setRefusal(refusalOf(failure))
      },
    )
  }, [onSubmit, pending, canSubmit, close])

  useEffect(() => {
    if (!open) return
    const outside = (target: EventTarget | null): boolean =>
      !(target instanceof Node) ||
      (panelRef.current?.contains(target) !== true &&
        buttonRef.current?.contains(target) !== true)
    const onPointerDown = (event: PointerEvent) => {
      if (outside(event.target)) close()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      /* Esc means the panel here, nothing above it: the shell's own Esc
         (closing the focus fold) yields to a defaultPrevented key. */
      event.preventDefault()
      event.stopPropagation()
      close()
    }
    /* A fixed panel does not follow what it was measured against, so any
       scroll outside the panel closes it rather than letting it drift. */
    const onScroll = (event: Event) => {
      if (outside(event.target)) close()
    }
    document.addEventListener("pointerdown", onPointerDown, true)
    document.addEventListener("keydown", onKeyDown, true)
    document.addEventListener("scroll", onScroll, true)
    window.addEventListener("resize", close)
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true)
      document.removeEventListener("keydown", onKeyDown, true)
      document.removeEventListener("scroll", onScroll, true)
      window.removeEventListener("resize", close)
    }
  }, [open, close])

  /* No slot, no + — a harness rendering a bare interior loses nothing; a
     shell that adds nothing here (the phone) lends the same answer. */
  if (titleActions === undefined || titleActions === null) return null
  if (addsSessions === false) return null
  /* The slot says how the + is worn. On Home the tile's row lends a slot
     marked `data-look="worded"`: there the add is the kit's action-button
     with its verb written out (+ New worker), because the row already
     holds a + that means "another tab", and two identical glyphs for two
     nouns is what kept getting mixed up. The rail's title bar lends an
     unmarked slot and keeps the icon, its label spoken by aria alone. */
  const worded = titleActions.dataset.look === "worded"

  const press = () => {
    if (children === undefined) {
      if (onSubmit === undefined) onPress?.()
      else submit()
      return
    }
    if (open) {
      close()
      return
    }
    const rect = buttonRef.current?.getBoundingClientRect()
    if (rect === undefined) return
    setAnchor({
      top: rect.bottom + 6,
      left: Math.max(
        12,
        Math.min(rect.left, window.innerWidth - REGION_ADD_PANEL_WIDTH - 12),
      ),
    })
  }

  /* A drawn +, not an icon import: the runtime pins exactly the lucide
     subset this kit draws with, and Plus is not in it. */
  const glyph = (
    <span aria-hidden="true" className="region-add__glyph">
      +
    </span>
  )
  const portal = createPortal(
    <>
      {worded ? (
        <button
          ref={buttonRef}
          type="button"
          className="action-button min-h-[30px] px-3 py-0"
          title={title ?? label}
          disabled={busy === true}
          {...(children === undefined
            ? {}
            : { "aria-expanded": open, "aria-haspopup": "dialog" as const })}
          onClick={press}
        >
          {glyph}
          <span>{label}</span>
        </button>
      ) : (
        <IconActionButton
          ref={buttonRef}
          label={label}
          {...(title === undefined ? {} : { title })}
          disabled={busy === true}
          {...(children === undefined ? {} : { expanded: open, hasPopup: "dialog" as const })}
          onClick={press}
        >
          {glyph}
        </IconActionButton>
      )}
      {/* While the press is being answered, the leaf sways beside the + —
          Tend's loader, not the generic ring: the work behind this button
          clones repositories, and the wait deserves the brand's own mark. */}
      {busy === true ? <TendLoader /> : null}
      {open && children !== undefined ? (
        <div
          ref={panelRef}
          className="region-add__panel"
          role="dialog"
          aria-label={label}
          style={{ top: anchor.top, left: anchor.left }}
        >
          {onSubmit === undefined ? (
            children(close)
          ) : (
            <form
              className="grid gap-2"
              onSubmit={(event) => {
                event.preventDefault()
                submit()
              }}
            >
              {children(close)}
              <Refusal text={refusal} />
              <button
                className="compact-action"
                type="submit"
                disabled={busy || !canSubmit}
                aria-busy={busy || undefined}
              >
                {busy ? (busyLabel ?? `${submitLabel}…`) : submitLabel}
              </button>
            </form>
          )}
        </div>
      ) : null}
    </>,
    titleActions,
  )
  /* The body's share of the submit flow lands where the view placed the +:
     the skeleton standing in for the session, and — for the instant press,
     which has no panel — the refusal. */
  const body =
    onSubmit === undefined ? null : (
      <>
        {pending && skeleton !== undefined ? <SkeletonCard label={skeleton} /> : null}
        {children === undefined ? <Refusal text={refusal} /> : null}
      </>
    )
  return (
    <>
      {portal}
      {body}
    </>
  )
}

/**
 * The intake (h5): every context's + opens this popover before anything
 * spawns — the primary press rides the header's slot by portal, the kit's
 * `Intake` card hangs under the header's right edge. The fields are the
 * view's (their state lives in the view, so a closed draft is kept for the
 * pane until the app closes); the submit is the context's action, and a
 * refusal prints under the fields. ⌘K's 'New worker…' opens it through the
 * runtime's `intakeRequest`.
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
  /** The primary press's word: New worker · Open shell · Send a Toolwright · New plan. */
  readonly label: string
  /** The popover's title (the label when absent). */
  readonly title?: string
  /** The primary press inside: Start worker · Open shell · Send · New plan. */
  readonly submitLabel: string
  readonly submitIcon?: KitIconName
  readonly canSubmit?: boolean
  /** Resolves to close; rejects with the refusal, printed under the fields. */
  readonly onSubmit: () => Promise<unknown>
  /** The shell opened the intake: what it asked the fields to start with
   *  (a goal from a shape, the shape to link at spawn) — the view's fields
   *  are the view's, so it fills them. */
  readonly onRequest?: (prefill: IntakePrefill | undefined) => void
  /** The view's own ask to open the intake (the empty state's + verb,
   *  h8): bumps open it. */
  readonly openRequest?: number
  /** The fields. */
  readonly children: ReactNode
}) {
  const { titleActions, addsSessions, intakeRequest, consumeIntake } = useRuntime()
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const [refusal, setRefusal] = useState<string | undefined>()
  const card = useRef<HTMLDivElement | null>(null)
  const press = useRef<HTMLButtonElement | null>(null)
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
  const close = useCallback(() => setOpen(false), [])
  const insideIntake = useCallback(
    (target: EventTarget | null) =>
      target instanceof Node && (card.current?.contains(target) === true || press.current?.contains(target) === true),
    [],
  )
  useDismiss(open, insideIntake, close)
  const submit = () => {
    if (pending || !canSubmit) return
    setPending(true)
    setRefusal(undefined)
    void onSubmit().then(
      () => {
        setPending(false)
        close()
      },
      (failure: unknown) => {
        setPending(false)
        setRefusal(refusalOf(failure))
      },
    )
  }
  if (titleActions === undefined || titleActions === null || addsSessions === false) return null
  return createPortal(
    <>
      <KitPress ref={press} kind="primary" size="sm" icon="plus" onClick={() => setOpen((held) => !held)}>
        {label}
      </KitPress>
      {open ? (
        <div ref={card} className="absolute right-3 top-[56px] z-20" data-intake={label}>
          <KitIntake
            title={title}
            submitLabel={submitLabel}
            {...(submitIcon === undefined ? {} : { submitIcon })}
            canSubmit={canSubmit}
            busy={pending}
            {...(refusal === undefined ? {} : { refusal })}
            onSubmit={submit}
            onCancel={close}
          >
            {children}
          </KitIntake>
        </div>
      ) : null}
    </>,
    titleActions,
  )
}

/** The region's own controls, on its title line — the same slot the + lands
 *  in (the tile row's right end on Home, a row of its own under the title
 *  bar in the rail). A view puts its region-wide presses and switches here,
 *  in one row; without a slot (a bare harness) there is nothing to land on
 *  and nothing renders. */
export function RegionActions({ children }: { readonly children: ReactNode }) {
  const { titleActions } = useRuntime()
  if (titleActions === undefined || titleActions === null) return null
  return createPortal(
    <span className="inline-flex items-center gap-3" data-region-actions="">
      {children}
    </span>,
    titleActions,
  )
}

/** A switch: the word, then a track and a knob — accent when on. The flip
 *  is live only while `onFlip` is given; without it the switch is drawn
 *  where it stands, dimmed and inert. While `busy`, the leaf sways inside
 *  the fixed-width track and the switch keeps showing the state last
 *  confirmed until the redraw flips it. */
export function Switch({
  label,
  on,
  busy,
  onFlip,
  title,
}: {
  readonly label: string
  readonly on: boolean
  readonly busy?: boolean
  readonly onFlip?: (on: boolean) => void
  /** The accessible name when the label alone does not say enough. */
  readonly title?: string
}) {
  const inert = onFlip === undefined || busy === true
  return (
    <label
      className={`inline-flex items-center gap-2 ${onFlip === undefined ? "opacity-50" : ""} ${inert ? "cursor-default" : "cursor-pointer"}`}
    >
      <span className="type-mono-fact text-muted">{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-busy={busy === true}
        aria-label={title ?? label}
        disabled={inert}
        onClick={() => onFlip?.(!on)}
        className={`relative h-4 w-[30px] shrink-0 cursor-[inherit] rounded-full border-0 p-0 transition-colors ${on ? "bg-accent" : "bg-line"}`}
      >
        {busy === true ? (
          <span
            aria-hidden="true"
            className={`absolute inset-0 grid place-items-center ${on ? "text-paper" : "text-muted"}`}
          >
            <Leaf className="tend-loader__leaf" size={13} />
          </span>
        ) : (
          <span
            aria-hidden="true"
            className={`absolute left-0.5 top-0.5 size-3 rounded-full bg-paper shadow-[0_1px_2px_rgba(0,0,0,.25)] transition-transform ${on ? "translate-x-3.5" : "translate-x-0"}`}
          />
        )}
      </button>
    </label>
  )
}

/** The region's margin note — one line, the author's words, a tone. */
export function StatusNote({
  text,
  tone = "neutral",
}: {
  readonly text: string
  readonly tone?: TendTone
}) {
  return (
    <span
      className={`context-region__margin-note context-region__margin-note--${tone}`}
    >
      {text}
    </span>
  )
}

/**
 * Tend's one line about a region's machinery (§7): the frame, in Tend's own
 * voice. The detail is already a whole sentence — the kind only sets the
 * temperature.
 */
export const frameTone: Record<FrameKind, TendTone> = {
  "context-unavailable": "critical",
  "duplicate-id": "critical",
  provisioning: "neutral",
  reconnecting: "warning",
  "reload-failing": "critical",
  "unpinned-activation": "warning",
  "adapter-failing": "critical",
  "arrival-failing": "critical",
  "loop-failing": "critical",
}

/**
 * Whether a kind is one the chrome treats as broken. Read off `frameTone` so
 * the region's error border and the frame's own colour cannot disagree.
 */
export const isCriticalFrameKind = (kind: FrameKind): boolean =>
  frameTone[kind] === "critical"

/* ————— the frame's detail, spoken for humans —————
   The wire carries whatever the machinery printed — often a sentence with
   a JSON envelope stapled to it. The region's one line says what a person
   needs (the envelope's own message when it carries one, the plain first
   sentence otherwise); the raw print waits behind the disclosure. Private
   here on purpose: the droppable tend/ui copy is one self-contained file
   speaking only public module names, so this cannot be a sibling import
   or a promised surface export. */

const FRAME_SUMMARY_MAX = 140

const truncate = (text: string): string =>
  text.length <= FRAME_SUMMARY_MAX
    ? text
    : `${text.slice(0, FRAME_SUMMARY_MAX - 1).trimEnd()}…`

/** The one-line human reading of a frame's detail. */
const humanizeFrameDetail = (detail: string): string => {
  const trimmed = detail.trim()
  const envelopeAt = trimmed.search(/[{[]/)
  const prose = (envelopeAt >= 0 ? trimmed.slice(0, envelopeAt) : trimmed)
    .trim()
  if (envelopeAt >= 0) {
    try {
      const envelope: unknown = JSON.parse(trimmed.slice(envelopeAt))
      if (typeof envelope === "object" && envelope !== null) {
        const record = envelope as {
          readonly userPresentableMessage?: unknown
          readonly message?: unknown
          readonly errors?: unknown
        }
        const spoken =
          [record.userPresentableMessage, record.message]
            .find(
              (value): value is string =>
                typeof value === "string" && value.trim().length > 0,
            ) ??
          (Array.isArray(record.errors)
            ? record.errors.find(
                (entry): entry is { readonly message: string } =>
                  typeof entry === "object" &&
                  entry !== null &&
                  typeof (entry as { message?: unknown }).message ===
                    "string" &&
                  (entry as { message: string }).message.trim().length > 0,
              )?.message
            : undefined)
        if (spoken !== undefined) {
          const lead = prose.replace(/[\s.]+$/, "")
          return truncate(
            lead.length > 0 ? `${lead} — ${spoken.trim()}` : spoken.trim(),
          )
        }
      }
    } catch {
      /* A truncated envelope is no envelope — the prose carries the line. */
    }
  }
  const text = prose.length > 0 ? prose : trimmed
  const firstSentence = text.split(/(?<=[.!?])\s|\n/)[0] ?? text
  return truncate(firstSentence)
}

export function RegionFrame() {
  const { context } = useRuntime()
  if (context.frame === null) return null
  const detail = context.frame.detail
  const summary = humanizeFrameDetail(detail)
  return (
    <div className="context-region__frame-block">
      <p
        className={`context-region__frame context-region__frame-summary context-region__frame--${frameTone[context.frame.kind]}`}
        data-frame-kind={context.frame.kind}
        title={summary === detail.trim() ? undefined : detail}
      >
        {summary}
      </p>
      {summary === detail.trim() ? null : (
        <details className="context-region__frame-details">
          <summary>details</summary>
          <p className="context-region__frame-raw">{detail}</p>
        </details>
      )}
    </div>
  )
}

/** What a region with nothing in it says: the kit's empty state (h8 —
 *  icon · one line; a view with an intake adds its + verb through
 *  `tend/kit`'s EmptyState). */
export function EmptyState({ children }: { readonly children?: ReactNode }) {
  return <KitEmptyState icon="leaf">{children ?? "No sessions"}</KitEmptyState>
}

/* ————— sessions ————— */

export function SessionTitle({
  session,
}: {
  readonly session: TendBoardSession
}) {
  return <span className="session-card__title">{titleOf(session)}</span>
}

/** The compact status mark shared by cards, title bars, and phone rows. */
export function SessionStatusGlyph({
  status,
}: {
  readonly status: "running" | "settled"
}) {
  const label = status === "settled" ? "idle" : status

  return (
    <span
      className={`session-card__liveness session-card__liveness--${status}`}
      aria-label={label}
      title={label}
    />
  )
}

/** What Tend knows about the session. A stopped process is an ordinary resting
 * state: the authored card may already say the work is done, so Tend must not
 * dress that lifecycle fact as an error. */
export function SessionState({
  session,
}: {
  readonly session: TendBoardSession
}) {
  /* A conversation session speaks its agent's state (chat-surface S9):
     waiting is the needs-you stamp — the one state that summons a person —
     running keeps the living green, and a settled agent sits quiet. */
  const conversation = session.conversation
  if (conversation !== undefined && session.alive) {
    if (conversation.status === "waiting") {
      return (
        <span className="session-card__liveness session-card__liveness--needs-you">
          needs you
        </span>
      )
    }
    if (
      conversation.status === "running" ||
      conversation.status === "compacting"
    ) {
      return <SessionStatusGlyph status="running" />
    }
    /* The settled mark wears the hand (ruling 2): the agent's presence,
       not the machine's print. */
    return <SessionStatusGlyph status="settled" />
  }
  return (
    session.alive ? (
      <SessionStatusGlyph status="running" />
    ) : (
      <span className="session-card__liveness">resting</span>
    )
  )
}

/* One slot's matched reading, in its voice: the context slot prints and the
   whole agent slot wears the hand, chips included (§2, §9). */
function CardSlot({
  reading,
  voice,
}: {
  readonly reading: CardSlotReading
  readonly voice: "print" | "hand"
}) {
  if (reading.title === undefined && reading.chips.length === 0) return null
  return (
    <span
      className={`session-card__slot session-card__slot--${voice}`}
    >
      {reading.title === undefined ? null : (
        <span
          className={
            voice === "hand"
              ? "session-card__agent-status"
              : "session-card__context-status"
          }
        >
          {reading.title}
        </span>
      )}
      {reading.chips.length === 0 ? null : (
        <ChipsRow
          className="session-card__chips"
          chips={reading.chips}
          tone={chipToneOf(reading.tone)}
        />
      )}
    </span>
  )
}

/* The card the pencil takes over (0.1.7's inline pattern): FormData at
   submit rather than controlled state — React's delegated onChange never
   fires for input targets under happy-dom — Escape cancels, and a refusal
   prints inside the form, where the person is typing. */
function RenameForm({
  session,
  onDone,
}: {
  readonly session: TendBoardSession
  readonly onDone: () => void
}) {
  const { affordances } = useRuntime()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | undefined>()

  return (
    <form
      className="session-card__rename-form"
      onSubmit={(event) => {
        event.preventDefault()
        if (pending || affordances === undefined) return
        const displayName = String(
          new FormData(event.currentTarget).get("displayName") ?? "",
        ).trim()
        setPending(true)
        setError(undefined)
        void affordances.rename(session, displayName).then(
          () => {
            setPending(false)
            onDone()
          },
          (failure) => {
            setPending(false)
            setError(
              refusalOf(
                failure,
                "Tend could not rename this session. Retry to try again.",
              ),
            )
          },
        )
      }}
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return
        event.stopPropagation()
        onDone()
      }}
    >
      <label className="path-field session-card__rename-label">
        <span>Session display name</span>
        <input
          aria-label="Session display name"
          autoFocus
          maxLength={80}
          name="displayName"
          defaultValue={session.displayName}
        />
      </label>
      <div className="session-card__rename-actions">
        <button
          className="compact-action session-card__rename-save"
          type="submit"
          aria-label="Save session display name"
          disabled={pending}
        >
          <Check size={15} aria-hidden="true" />
          {pending ? "Saving…" : "Save"}
        </button>
        <button
          className="compact-action session-card__rename-cancel"
          type="button"
          disabled={pending}
          onClick={onDone}
        >
          Cancel
        </button>
      </div>
      {error === undefined ? null : (
        <span className="session-card__rename-error" role="alert">
          {error}
        </span>
      )}
    </form>
  )
}

/* The card's editing mode, shared between the card and its actions: the
   pencil inside a card takes the whole card over with the rename form, the
   way 0.1.7 did. */
interface SessionEditScope {
  readonly session: TendBoardSession
  readonly setRenaming: (renaming: boolean) => void
}

const SessionEditContext = createContext<SessionEditScope | undefined>(
  undefined,
)

/**
 * The affordance icons, exactly where 0.1.7 kept them: revive stands in
 * ahead of the row when the session is dead, the pencil opens the inline
 * rename, the box archives (amendment 01 gave it its meaning back), and the
 * kill X removes. Reply stays retired. Inside a `SessionCard` the rename
 * form takes over the card; standing on its own it opens in place.
 * Tooltips speak the bare verb — hovering, the session is under the
 * pointer; aria-labels keep the session's name, because a screen reader
 * announces the button out of visual context.
 */
export function SessionActions({
  session,
}: {
  readonly session: TendBoardSession
}) {
  const { affordances } = useRuntime()
  const scope = useContext(SessionEditContext)
  const [ownRenaming, setOwnRenaming] = useState(false)
  if (affordances === undefined) return null
  const insideCard = scope !== undefined && scope.session.id === session.id
  const setRenaming = insideCard ? scope.setRenaming : setOwnRenaming
  if (!insideCard && ownRenaming) {
    return <RenameForm session={session} onDone={() => setOwnRenaming(false)} />
  }
  const title = titleOf(session)
  return (
    <>
      {session.alive ? null : (
        <IconActionButton
          className="session-card__revive"
          label={`Revive ${title}`}
          title="Revive"
          onClick={() => affordances.revive(session)}
        >
          <Play size={17} aria-hidden="true" />
        </IconActionButton>
      )}
      <IconActionButton
        className="session-card__rename"
        label={`Rename ${title}`}
        title="Rename"
        onClick={() => setRenaming(true)}
      >
        <Pencil size={17} aria-hidden="true" />
      </IconActionButton>
      <IconActionButton
        className="session-card__archive"
        label={`Archive ${title}`}
        title="Archive"
        onClick={() => affordances.archive(session)}
      >
        <Archive size={18} aria-hidden="true" />
      </IconActionButton>
      <IconActionButton
        className="session-card__kill"
        label={`Kill ${title}`}
        title="Kill"
        onClick={() => affordances.kill(session)}
      >
        <X size={17} aria-hidden="true" />
      </IconActionButton>
    </>
  )
}

/** The card's boards mark: how many whiteboards the conversation holds,
 *  as a press that opens the first of them alone — the way into the board
 *  companion. Drawn only where the shell lends `openBoard`. */
function BoardsMark({ session }: { readonly session: TendBoardSession }) {
  const { affordances } = useRuntime()
  const boards = session.conversation?.boards
  const ids = boards === undefined ? [] : Object.keys(boards)
  const first = ids[0]
  if (affordances?.openBoard === undefined || first === undefined) return null
  const open = affordances.openBoard
  return (
    <button
      type="button"
      className="tend-chip tend-chip--neutral min-h-11 cursor-pointer border-0 px-2.5 font-mono"
      aria-label={`Open the board of ${titleOf(session)}`}
      data-boards-mark={session.id}
      onClick={(event) => {
        event.stopPropagation()
        open(session, first)
      }}
    >
      {ids.length} {ids.length === 1 ? "board" : "boards"}
    </button>
  )
}

/* ————— the card's mail (§9, amendment 2026-08-12) ————— */

/* A mailbox retains at most 1,000 messages (§5), so reading it forward can
   never run further than that however small the daemon's pages are. The
   drawer pages ascending because that is the only direction the read
   speaks; it stops at the first empty page. */
const MAILBOX_MESSAGE_LIMIT = 1_000

type MailDrawerState =
  | { readonly status: "loading" }
  | {
      readonly status: "ready"
      readonly messages: readonly TendSessionMessage[]
    }
  | { readonly status: "failed"; readonly message: string }

/* Authorship is wire truth, and the voice follows it: the agent's speech
   wears the same hand its card slot does, everyone else prints (§2, §9). */
const authorOf = (
  from: TendMessageAuthor,
): { readonly voice: "print" | "hand"; readonly name: string } =>
  from.kind === "agent"
    ? { voice: "hand", name: from.sessionId }
    : from.kind === "context"
      ? { voice: "print", name: from.contextId }
      : { voice: "print", name: "you" }

/**
 * The mail affordances as composable source: the snapshot's summary as an
 * unread count, a drawer that fetches bodies only once it is opened, and the
 * user's own line into the mailbox. The default card deliberately does not
 * render this — on the board you glance; you talk to a session inside the
 * session. It stays published for a view that wants a mailbox anyway.
 *
 * The read cursor is this renderer's presentation and nothing else (§11,
 * decision 6): unread is whatever the mailbox's revision has run past what
 * this card has actually put on screen. It lives in component state — no
 * write leaves the app, and nobody else's idea of "read" is touched.
 */
export function SessionMail({
  session,
}: {
  readonly session: TendBoardSession
}) {
  const { affordances } = useRuntime()
  const [open, setOpen] = useState(false)
  const [seenRevision, setSeenRevision] = useState(0)
  const [drawer, setDrawer] = useState<MailDrawerState | null>(null)
  const [sending, setSending] = useState(false)
  const [sendFailure, setSendFailure] = useState<string | undefined>()
  /* Which read the drawer is waiting on. A read is several awaited pages, so
     two of them can be in the air at once — a close and a reopen, a send that
     asks for the mailbox back while the first read still pages. Only the
     latest may speak: an older one landing last would paint the drawer with
     what it found before, and worse, move the cursor over mail that was never
     on screen. Closing the drawer retires the read the same way. */
  const readGeneration = useRef(0)
  if (affordances === undefined) return null

  const title = titleOf(session)
  const unread = Math.max(
    0,
    Math.min(session.mail.count, session.mail.revision - seenRevision),
  )

  const read = () => {
    const generation = (readGeneration.current += 1)
    const standing = () => readGeneration.current === generation
    setDrawer({ status: "loading" })
    void (async () => {
      try {
        const collected: TendSessionMessage[] = []
        let cursor = 0
        while (collected.length < MAILBOX_MESSAGE_LIMIT) {
          const page = await affordances.messages(session, cursor)
          if (!standing()) return
          if (page.messages.length === 0) break
          collected.push(...page.messages)
          if (page.nextRevision <= cursor) break
          cursor = page.nextRevision
        }
        setDrawer({ status: "ready", messages: collected })
        /* The cursor advances over what was shown, never over what was
           merely announced — a read that failed leaves the summary unread. */
        setSeenRevision((seen) => Math.max(seen, cursor))
      } catch (failure) {
        if (!standing()) return
        setDrawer({
          status: "failed",
          message: refusalOf(
            failure,
            "Tend could not read this mailbox. Open it again to retry.",
          ),
        })
      }
    })()
  }

  /* Closing retires whatever is in the air: what the drawer never showed is
     not read, and a reopen starts its own. */
  const close = () => {
    readGeneration.current += 1
    setOpen(false)
  }

  return (
    <div
      className="session-card__mail"
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return
        event.stopPropagation()
        close()
      }}
    >
      <button
        className={`session-card__mail-toggle${
          unread === 0 ? "" : " session-card__mail-toggle--unread"
        }`}
        type="button"
        title="Mail"
        aria-expanded={open}
        aria-label={`Mail for ${title} — ${unread} unread of ${session.mail.count}`}
        onClick={() => {
          if (open) {
            close()
            return
          }
          setOpen(true)
          read()
        }}
      >
        <Mail size={14} aria-hidden="true" />
        <span className="session-card__mail-count">{session.mail.count}</span>
        {unread === 0 ? null : (
          <span className="session-card__mail-unread">{unread} unread</span>
        )}
      </button>
      {!open ? null : (
        <div className="session-card__mail-drawer">
          {drawer === null ? null : drawer.status === "loading" ? (
            <p className="session-card__mail-note">Reading the mailbox…</p>
          ) : drawer.status === "failed" ? (
            <p className="session-card__mail-error" role="alert">
              {drawer.message}
            </p>
          ) : drawer.messages.length === 0 ? (
            <p className="session-card__mail-note">
              Nothing has been said to this session yet.
            </p>
          ) : (
            <ol className="session-card__mail-messages">
              {drawer.messages.map((message) => {
                const author = authorOf(message.from)
                return (
                  <li
                    key={message.id}
                    className={`session-card__message session-card__message--${author.voice}`}
                    data-author-kind={message.from.kind}
                  >
                    <span className="session-card__message-author">
                      {author.name}
                    </span>
                    <span className="session-card__message-body">
                      {message.body}
                    </span>
                  </li>
                )
              })}
            </ol>
          )}
          <form
            className="session-card__mail-form"
            onSubmit={(event) => {
              event.preventDefault()
              if (sending) return
              const form = event.currentTarget
              const body = String(new FormData(form).get("body") ?? "").trim()
              if (body.length === 0) return
              setSending(true)
              setSendFailure(undefined)
              void affordances.send(session, body).then(
                () => {
                  setSending(false)
                  form.reset()
                  /* The mailbox is the truth about what was said — read it
                     back rather than pretending the send is the record. */
                  read()
                },
                (failure) => {
                  setSending(false)
                  setSendFailure(
                    refusalOf(
                      failure,
                      "Tend could not send this message. Try again.",
                    ),
                  )
                },
              )
            }}
          >
            <label className="path-field session-card__mail-label">
              <span>Message {title}</span>
              <input aria-label={`Message ${title}`} name="body" />
            </label>
            <button
              className="compact-action session-card__mail-send"
              type="submit"
              aria-label={`Send to ${title}`}
              disabled={sending}
            >
              <Send size={15} aria-hidden="true" />
              {sending ? "Sending…" : "Send"}
            </button>
            {sendFailure === undefined ? null : (
              <span className="session-card__mail-error" role="alert">
                {sendFailure}
              </span>
            )}
          </form>
        </div>
      )}
    </div>
  )
}

/**
 * A session's tile in 0.1.7's shape: the body is the take-over button —
 * clicking the title attaches — with the author's trailing slot followed by
 * Tend's icon affordances and the last refusal printed under. The two card
 * slots render in the body, each in its own voice; the drag rides the
 * article's pointer.
 */
export function SessionCard({
  session,
  trailing,
}: {
  readonly session: TendBoardSession
  readonly trailing?: ReactNode
}) {
  const { affordances } = useRuntime()
  const [renaming, setRenaming] = useState(false)
  const scope: SessionEditScope = { session, setRenaming }

  if (renaming) {
    return (
      <SessionEditContext.Provider value={scope}>
        <article
          className="session-card session-card--editing"
          data-session-id={session.id}
        >
          <RenameForm session={session} onDone={() => setRenaming(false)} />
        </article>
      </SessionEditContext.Provider>
    )
  }

  const failure = affordances?.failureFor(session)
  const title = titleOf(session)
  const contextSlot = readCardSlot(session.card.context)
  const agentSlot = readCardSlot(session.card.agent)
  const cardTone = sessionTone(session)
  return (
    <SessionEditContext.Provider value={scope}>
      <article
        className={`session-card${
          cardTone === undefined ? "" : ` session-card--${cardTone}`
        }${session.alive ? "" : " session-card--resting"}${
          affordances?.isDragging(session) === true
            ? " session-card--dragging"
            : ""
        }`}
        data-session-id={session.id}
        onPointerDown={
          affordances === undefined
            ? undefined
            : (event) => affordances.onPointerDown(event, session)
        }
      >
        <button
          className="session-card__open"
          type="button"
          aria-label={`Open ${title}`}
          title={`Open ${title}`}
          disabled={affordances === undefined}
          onClick={() => affordances?.takeOver(session)}
        >
          <span className="session-card__body">
            <SessionTitle session={session} />
            <CardSlot reading={contextSlot} voice="print" />
            <CardSlot reading={agentSlot} voice="hand" />
            {/* The setStatus line (S9) — an extension's footer, a machine
                print (Brian's ruling, 2026-08-26: the hand is pi's own
                state, never a footer). The drawn agent slot — title OR
                chips — outranks it. A resting card says nothing for a
                child that is gone. */}
            {agentSlot.title === undefined &&
            agentSlot.chips.length === 0 &&
            session.alive &&
            session.conversation?.statusLine !== undefined ? (
              <span className="session-card__slot session-card__slot--print">
                <span className="session-card__context-status">
                  {session.conversation.statusLine}
                </span>
              </span>
            ) : null}
          </span>
          <SessionState session={session} />
        </button>
        <span className="session-card__side">
          {trailing === undefined ? null : (
            <div className="session-card__trailing">{trailing}</div>
          )}
          <BoardsMark session={session} />
          <SessionActions session={session} />
        </span>
        {failure === undefined ? null : (
          <div className="session-card__mutation-error" role="alert">
            <span>{failure}</span>
          </div>
        )}
      </article>
    </SessionEditContext.Provider>
  )
}

export function SessionList({ children }: { readonly children?: ReactNode }) {
  const { context } = useRuntime()
  if (context.sessions.length === 0 && children === undefined) {
    return <EmptyState />
  }
  return (
    <div className="session-grid">
      {children ??
        context.sessions.map((session) => (
          <SessionCard key={session.id} session={session} />
        ))}
    </div>
  )
}

/* ————— the default view ————— */

/**
 * tend/ui's default region — the pinned shape the default view renders when
 * a context draws it. The mirror of `DefaultCardDraw`, one level up: a
 * context with no view of its own draws this and has a face — sections of
 * labeled items, each with its facts, a link out, a CTA into the context's
 * own actions, or the live session standing in its place. Like the card
 * shape, this is a convention of the default components, not a schema Tend
 * core knows: the draw stays opaque on the wire, a foreign shape renders as
 * nothing matched, and a copied default view may change it freely.
 */
export type DefaultRegionDraw = {
  /** one quiet line above everything */
  note?: string
  sections?: Array<{
    /** printed as the section's eyebrow */
    label?: string
    items?: Array<DefaultRegionItem>
  }>
}

export type DefaultRegionItem = {
  /** the author's own id for this object — a stable React key, and the
   *  join to a session card slot's `key` */
  key?: string
  /** one line */
  title: string
  /** quiet facts */
  chips?: string[]
  tone?: "neutral" | "active" | "warning" | "critical"
  /** a link out of Tend */
  href?: string
  /** a CTA dispatching one of this context's actions */
  action?: { label: string; name: string; input?: object }
  /** a session standing for this item: its live card renders here instead
   *  of an object row */
  sessionId?: string
}

/* What the region draw actually said in the pinned vocabulary — the same
   discipline as `readCardSlot`: take what matches, ignore the rest, never
   crash on a foreign shape. `null` means nothing matched at all and the
   default view falls back to the plain session list. */
type RegionItemReading = {
  readonly key?: string
  readonly title: string
  readonly chips: readonly string[]
  readonly tone?: CardTone
  readonly href?: string
  readonly action?: {
    readonly label: string
    readonly name: string
    readonly input: object
  }
  readonly sessionId?: string
}

type RegionDrawReading = {
  readonly note?: string
  readonly sections: ReadonlyArray<{
    readonly label?: string
    readonly items: readonly RegionItemReading[]
  }>
}

const readRegionItem = (candidate: unknown): RegionItemReading | undefined => {
  if (
    typeof candidate !== "object" ||
    candidate === null ||
    Array.isArray(candidate)
  ) {
    return undefined
  }
  const item = candidate as Record<string, unknown>
  if (typeof item.title !== "string") return undefined
  const chips = Array.isArray(item.chips)
    ? item.chips.filter((chip): chip is string => typeof chip === "string")
    : []
  const tone = CARD_TONES.find((tone) => tone === item.tone)
  const action =
    typeof item.action === "object" &&
    item.action !== null &&
    typeof (item.action as Record<string, unknown>).label === "string" &&
    typeof (item.action as Record<string, unknown>).name === "string"
      ? {
          label: (item.action as { label: string }).label,
          name: (item.action as { name: string }).name,
          input:
            typeof (item.action as Record<string, unknown>).input === "object" &&
            (item.action as Record<string, unknown>).input !== null
              ? ((item.action as { input: object }).input)
              : {},
        }
      : undefined
  return {
    ...(typeof item.key === "string" ? { key: item.key } : {}),
    title: item.title,
    chips,
    ...(tone === undefined ? {} : { tone }),
    ...(typeof item.href === "string" ? { href: item.href } : {}),
    ...(action === undefined ? {} : { action }),
    ...(typeof item.sessionId === "string" ? { sessionId: item.sessionId } : {}),
  }
}

const readRegionDraw = (draw: unknown): RegionDrawReading | null => {
  if (typeof draw !== "object" || draw === null || Array.isArray(draw)) {
    return null
  }
  const region = draw as Record<string, unknown>
  const note = typeof region.note === "string" ? region.note : undefined
  const sections = Array.isArray(region.sections)
    ? region.sections.flatMap((candidate) => {
        if (
          typeof candidate !== "object" ||
          candidate === null ||
          Array.isArray(candidate)
        ) {
          return []
        }
        const section = candidate as Record<string, unknown>
        const label =
          typeof section.label === "string" ? section.label : undefined
        const items = Array.isArray(section.items)
          ? section.items.flatMap((item) => {
              const reading = readRegionItem(item)
              return reading === undefined ? [] : [reading]
            })
          : []
        return [{ ...(label === undefined ? {} : { label }), items }]
      })
    : undefined
  if (note === undefined && sections === undefined) return null
  return { ...(note === undefined ? {} : { note }), sections: sections ?? [] }
}

/**
 * The strongest attention anywhere in a region: the same one-strength fold
 * the plates use, one level up — the frame Tend itself is showing, both
 * card slots of every session, and the tones of a default draw's items.
 * Only warning and critical are attention; anything else is the region
 * standing as it stands, and answers `undefined`. The shell marks a region
 * closed into its title bar with this, so a closed context can still call
 * for help; a view that folds something of its own can ask the same
 * question.
 *
 * The draw is read only for the default view: an authored view's draw is
 * its own payload (§8), and a coincidental `sections` field must not
 * fabricate a fire on the shell. Card slots and the frame are wire
 * vocabulary either way, so they always count — a reconnecting frame
 * sealed inside the fold still marks the title it folded under.
 */
export const attentionToneOf = (
  context: TendBoardContext,
): "warning" | "critical" | undefined => {
  const reading =
    context.view === null ? readRegionDraw(context.draw ?? null) : null
  const frame =
    context.frame === null ? undefined : frameTone[context.frame.kind]
  const tone = strongestToneOf([
    frame === "warning" || frame === "critical" ? frame : undefined,
    ...context.sessions.map(sessionTone),
    ...(reading === null
      ? []
      : reading.sections.flatMap((section) =>
          section.items.map((item) => item.tone),
        )),
  ])
  return tone === "warning" || tone === "critical" ? tone : undefined
}

/* The user's card order, applied inside a drawn section: only the rows that
   stand for a session may move, so an object row the context drew keeps the
   place the context gave it, and a card the order does not name sits after
   the ones it does. The shell applies the very same rule to a region's whole
   session list (`ui/src/card-order.ts`); the two are spelled separately
   because this file is copied whole into a context that owns it (§9). */
const orderSessionRows = <
  Row extends { readonly session: TendBoardSession | undefined },
>(
  rows: readonly Row[],
  order: readonly string[] | undefined,
): readonly Row[] => {
  if (order === undefined || order.length === 0) return rows
  const slots = rows.flatMap((row, index) =>
    row.session === undefined ? [] : [index],
  )
  if (slots.length < 2) return rows
  /* Ranked once, by key, rather than searched per comparison. */
  const rank = new Map(order.map((key, index) => [key, index]))
  const ranked = slots.map((slot) => ({
    slot,
    rank: rank.get(rows[slot].session?.id ?? "") ?? Number.POSITIVE_INFINITY,
  }))
  const sorted = [...ranked].sort((left, right) =>
    left.rank === right.rank ? left.slot - right.slot : left.rank - right.rank,
  )
  const next = [...rows]
  slots.forEach((slot, position) => {
    next[slot] = rows[sorted[position].slot]
  })
  return next
}

/* One drawn item: the live session's whole card when it stands for one, an
   object row in the card's shell otherwise. */
function DefaultRegionItemRow({
  item,
  session,
}: {
  readonly item: RegionItemReading
  readonly session: TendBoardSession | undefined
}) {
  if (session !== undefined) return <SessionCard session={session} />
  const trailing =
    item.action === undefined && item.href === undefined ? undefined : (
      <>
        {item.action === undefined ? null : (
          <ActionButton action={item.action.name} input={item.action.input}>
            {item.action.label}
          </ActionButton>
        )}
        {item.href === undefined ? null : (
          <ExternalLink href={item.href}>Open</ExternalLink>
        )}
      </>
    )
  return (
    <CardShell
      tone={item.tone}
      title={item.title}
      chips={item.chips}
      trailing={trailing}
    />
  )
}

/**
 * The region interior a context gets when it ships no view of its own —
 * and exactly what a custom view replaces (§8). A draw in the pinned
 * `DefaultRegionDraw` shape renders as sections of items — which is what
 * makes a loop-only context a complete workflow surface; any other draw
 * belongs to a custom view's own shape and renders as it always did: the
 * sessions as cards. Sessions the draw did not place render below the
 * sections regardless, so nothing on the board is ever hidden by a stale
 * or partial draw. The chrome around this — the title, the frame — is the
 * shell's, which is what lets a failing loop gray the interior from
 * outside it.
 */
export function DefaultContextView() {
  const { context, cardOrder } = useRuntime()
  const reading = readRegionDraw(context.draw ?? null)
  if (reading === null) return <SessionList />

  const placed = new Set<string>()
  for (const section of reading.sections) {
    for (const item of section.items) {
      if (item.sessionId !== undefined) placed.add(item.sessionId)
    }
  }
  const loose = context.sessions.filter((session) => !placed.has(session.id))
  const drewNothing = reading.sections.every(
    (section) => section.items.length === 0,
  )

  return (
    <div className="region-sections">
      {reading.note === undefined ? null : (
        <p className="region-note">{reading.note}</p>
      )}
      {reading.sections.map((section, index) => {
        const rows = orderSessionRows(
          section.items.map((item, itemIndex) => ({
            item,
            key: item.key ?? item.sessionId ?? `${index}-${itemIndex}`,
            session:
              item.sessionId === undefined
                ? undefined
                : context.sessions.find(
                    (session) => session.id === item.sessionId,
                  ),
          })),
          cardOrder,
        )
        /* A nameless section cannot fold — the stack's speech needs a name. */
        if (section.label === undefined) {
          return (
            <section className="region-section" key={index}>
              <div className="session-grid">
                {rows.map(({ item, key, session }) => (
                  <DefaultRegionItemRow key={key} item={item} session={session} />
                ))}
              </div>
            </section>
          )
        }
        return (
          <Section
            key={section.label}
            label={section.label}
            count={rows.length}
            /* The plate speaks for the cards under it, and a session's card
               is drawn from both slots — reading only the context slot would
               let a stacked section hide the agent's own alarm. */
            tone={strongestToneOf(
              rows.map(({ item, session }) =>
                session === undefined ? item.tone : sessionTone(session),
              ),
            )}
          >
            {rows.map(({ item, key, session }) => (
              <DefaultRegionItemRow key={key} item={item} session={session} />
            ))}
          </Section>
        )
      })}
      {loose.length === 0 ? (
        drewNothing && reading.note === undefined ? (
          <EmptyState />
        ) : null
      ) : (
        <div className="session-grid">
          {loose.map((session) => (
            <SessionCard key={session.id} session={session} />
          ))}
        </div>
      )}
    </div>
  )
}
