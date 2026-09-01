/**
 * The Tend app: the board, whole.
 *
 * One client port in, regions out. Every context in the snapshot owns a
 * region; the region's chrome — title, session count, the frame — is the
 * shell's, and its interior is the default view until custom views land.
 * A failing loop grays the interior from the chrome outside it (§6), which
 * is why the chrome and the interior are separate elements here rather
 * than one component's children.
 *
 * The app bar carries the connection truth: a daemon that cannot be
 * reached offers Retry; a daemon of a different build does not, because
 * retrying cannot change which binary is on the far end. The workspace
 * below it is one split tree (workspace-layout) — the Board is the tree's
 * flattened reading, and every other shape is the hand's own work.
 *
 * The shell also runs the two gestures the cards cannot run alone: the
 * drag that moves a session between regions (the pointer leaves the card,
 * so the listeners live on the window), and the Session-history drawer —
 * the archive, read whole, restored from here.
 */

import {
  Archive,
  ArrowLeft,
  ChevronDown,
  LayoutGrid,
  Leaf,
  PanelLeftClose,
  PanelLeftOpen,
  PenTool,
  Plus,
  RotateCcw,
  Search,
  Settings,
  X,
} from "lucide-react"
import { AppWindow } from "lucide-react"
import {
  useCallback,
  useMemo,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react"

import { reducedMotionIsRequested, trapTabKey, useRestoreFocus } from "./a11y"
import type { NativeAppearancePort } from "./appearance"
import {
  applyCardOrder,
  rememberedCardOrder,
  reorderedKeys,
} from "./card-order"
import {
  DEFAULT_WORKSPACE,
  closeBoardWorkspace,
  openBoardWorkspace,
  pruneBoardPreferences,
  setBoardFocus,
  readBoardPreferences,
  rememberAppearance,
  setContextCardOrder,
  setContextCollapsed,
  setWorkspaceActiveContext,
  setWorkspaceTree,
  setRailFolded,
  subscribeBoardPreferences,
} from "./board-preferences"
import { useBoardZoom } from "./use-board-zoom"
import {
  activateTab,
  adjustDivider,
  closeTab,
  firstTilePath,
  placeTab,
  pruneDeparted,
  splitTileAt,
  TILE_MIN_HEIGHT,
  TILE_MIN_WIDTH,
  tileAtPath,
  tilePathContaining,
  treeTabs,
  unplacedContextIds,
  type SplitEdge,
  type WorkspaceTree,
} from "./workspace-layout"
import {
  columnWidthOf,
  isUnreachable,
  type ColumnWidth,
} from "./board-sizing"
import { useMeasuredHeight } from "./fold"
import {
  AttachmentWindowManager,
  type AttachmentWindowManagerHandle,
} from "./AttachmentWindowManager"
import type {
  TendBoardContext,
  TendBoardMachinePin,
  TendBoardSession,
  TendBoardViewerFace,
  TendClientPort,
  TendReloadReceipt,
  TendSettings,
} from "./client"
import type { DirectorySuggestionsPort } from "./directory-suggestions"
import { openExternalHref } from "./external-links"
import type { MainWindowVisibilityPort } from "./main-window-visibility"
import {
  detachedWindowLabel,
  type BoardRef,
  detachedWindowPort,
  droppedOutsideViewport,
  TAB_DRAG_SLOP_PX,
  type DetachedSubject,
} from "./own-window"
import { FloatingMenu } from "./FloatingMenu"
import { PathField } from "./PathField"
import { PhoneSettings } from "./PhoneSettings"
import { useOwnWindows } from "./use-own-windows"
import { LinkMark, PhoneAppBar, PhoneColumn } from "./PhoneChrome"
import { PhoneHome } from "./PhoneHome"
import { useScreen } from "./screen"
import { usePhoneWalk } from "./use-phone-walk"
import { DeskStage } from "./DeskStage"
import { handFor } from "./boards/hand"
import { startBoard } from "./boards/BoardCanvas"
import { RegionView } from "./RegionView"
import { Stage } from "./Stage"
import { SessionMoveTransitionLayer } from "./SessionMoveTransitionLayer"
import {
  attentionToneOf,
  DefaultContextView,
  isCriticalFrameKind,
  RegionFrame,
  RegionTitle,
  SessionState,
  TendViewProvider,
  titleOf,
  type RegionStage,
  type SessionAffordances,
  type TendViewRuntime,
} from "./tend-ui"
import "./styles.css"

export interface TendAppProps {
  readonly client: TendClientPort
  readonly mainWindowVisibility?: MainWindowVisibilityPort
  readonly nativeAppearance?: NativeAppearancePort
  readonly directorySuggestions?: DirectorySuggestionsPort
  /** This window shows one context carried out of the main window: its
   *  tile alone, no Home, no other tabs, nothing to add. The main window
   *  passes nothing. */
  readonly detached?: Extract<DetachedSubject, { readonly kind: "context" }>
}

/* A live card drag freezes (and rehearses) an explicit order; otherwise
   the daemon's own listing order stands. The one contract is
   applyCardOrder's: named ids first, newcomers follow in draw order. */
const orderBoardContexts = (
  contexts: readonly TendBoardContext[],
  frozenIds: readonly string[] | null,
): readonly TendBoardContext[] =>
  applyCardOrder(
    contexts,
    (context) => context.id,
    frozenIds === null ? undefined : frozenIds,
  )

/* Nothing is a drag until the pointer has moved this far — a click stays a
   click, for a card and for a title bar alike. */
const DRAG_THRESHOLD_PX = TAB_DRAG_SLOP_PX

/* The one easing every flight and glide in this file plays. */
const FLIGHT_EASING = "cubic-bezier(0.2, 0.7, 0.3, 1)"

const movedPastThreshold = (
  event: PointerEvent,
  origin: { readonly startX: number; readonly startY: number },
): boolean =>
  Math.hypot(event.clientX - origin.startX, event.clientY - origin.startY) >=
  DRAG_THRESHOLD_PX

/* Both drags — a card between regions, a region into another's slot — are
   heard from the window, because the pointer leaves whatever it went down on
   the moment it moves. One registration for both, so the two can never drift
   apart on which events they listen to. */
const listenForDrag = (handlers: {
  readonly move: (event: PointerEvent) => void
  readonly finish: (event: PointerEvent) => void
  readonly cancel: (event: PointerEvent) => void
  readonly blur: () => void
}): (() => void) => {
  window.addEventListener("pointermove", handlers.move, { passive: false })
  window.addEventListener("pointerup", handlers.finish)
  window.addEventListener("pointercancel", handlers.cancel)
  window.addEventListener("blur", handlers.blur)
  return () => {
    window.removeEventListener("pointermove", handlers.move)
    window.removeEventListener("pointerup", handlers.finish)
    window.removeEventListener("pointercancel", handlers.cancel)
    window.removeEventListener("blur", handlers.blur)
  }
}

/* Where a carried tab would land: split the tile at an edge, or join a
   tile's bar — `beforeTabId` naming the gap, absent for the end. */
type WorkspaceDropTarget =
  | {
      readonly kind: "edge"
      readonly path: readonly number[]
      readonly edge: SplitEdge
      readonly rect: {
        readonly left: number
        readonly top: number
        readonly width: number
        readonly height: number
      }
    }
  | {
      readonly kind: "center"
      readonly path: readonly number[]
      readonly beforeTabId?: string
      readonly rect: {
        readonly left: number
        readonly top: number
        readonly width: number
        readonly height: number
      }
    }

/* Whether two readings of the pointer say the same thing — the same tile,
   the same edge, the same gap. Rects are geometry, not meaning: they
   breathe every move and must never reconcile the app on their own. */
const sameWorkspaceTarget = (
  a: WorkspaceDropTarget | null,
  b: WorkspaceDropTarget | null,
): boolean => {
  if (a === null || b === null) return a === b
  if (a.kind !== b.kind) return false
  if (a.path.join(".") !== b.path.join(".")) return false
  if (a.kind === "edge" && b.kind === "edge") return a.edge === b.edge
  if (a.kind === "center" && b.kind === "center") {
    return a.beforeTabId === b.beforeTabId
  }
  return true
}

/* A pointer that went down on a card and may become a drag. */
type DragCandidate = {
  readonly pointerId: number
  readonly sessionId: string
  readonly title: string
  readonly sourceContextId: string
  readonly startX: number
  readonly startY: number
  readonly width: number
  dragging: boolean
  /** Whether the rehearsal ever read a real card rect. A world that
   *  measures nothing — a test DOM — cannot rehearse a sort, so the drop
   *  falls back to the card the hand let go over rather than persisting a
   *  picture nobody saw. */
  measured: boolean
}

type DragVisual = {
  readonly sessionId: string
  readonly title: string
  readonly sourceContextId: string
  readonly x: number
  readonly y: number
  readonly width: number
}

/* Session ids are the daemon's own tokens, but a selector must survive
   anything; the test DOM has no CSS.escape, so quotes are enough there. */
const escapeSelector = (value: string): string =>
  typeof CSS !== "undefined" && typeof CSS.escape === "function"
    ? CSS.escape(value)
    : value.replace(/["\\]/g, "\\$&")

/* The containers the kit deals cards into: a region's plain list of cards,
   and the pressed stack a drawn section keeps its own in. A card's
   neighbours for the purpose of sorting are the ones under the nearest of
   these — the shell reads the kit's drawn shapes here the same way the
   morph and the staged mark read its cards. */
const SESSION_GROUP_SELECTOR = ".session-grid, .card-stack__items"

/* A session's card as the Board draws it — the column's miniature, the
   rail's line. The morph flies from it, lands on it, and the staged mark is
   painted on it, so all three ask for it the same way. */
const boardCardSelector = (sessionId: string): string =>
  `.context-board [data-session-id="${escapeSelector(sessionId)}"]`

/* A reload receipt and the merged board use independent revision clocks.
 * For a default view, publication is observable when this exact fingerprint
 * is no longer pending (or its context left the board). Custom views speak
 * more directly by presenting the receipt's immutable fingerprint. */
const reloadTargetIsNoLongerPending = (
  context: TendBoardContext | undefined,
  target: TendReloadReceipt,
): boolean =>
  context === undefined ||
  context.pendingVersion?.fingerprint !== target.fingerprint

/* The archive drawer, as it stands: reading, read, or refused — plus the
   one board or session a Restore is in flight for. */
type ArchiveSurface = {
  readonly phase: "loading" | "ready" | "failed"
  readonly boards: readonly {
    readonly sessionId: string
    readonly boardId: string
    readonly title: string
    readonly owner: string
  }[]
  readonly sessions: readonly {
    readonly id: string
    readonly title: string
  }[]
  readonly restoringBoardKey?: string
  readonly restoringSessionId?: string
  readonly message?: string
}

const archivedBoardKey = (sessionId: string, boardId: string): string =>
  `${sessionId}\u0000${boardId}`

/**
 * Where a context is held, on the one line a closed region keeps. One
 * machine name when the ledger and the definition agree — a fact, so a
 * chip. When they disagree the name becomes a dropdown holding exactly the
 * two places the daemon can honour: the machine the ledger holds it on
 * (current) and the machine the definition declares; choosing the declared
 * one releases the hold and the next pass moves the context there. A
 * machine still running sessions keeps the control shut — the region's own
 * session count is the reason, so nothing here repeats it.
 */
function MachinePin({
  pin,
  title,
  liveSessions,
  unreachable,
  releasing,
  refusal,
  onRelease,
}: {
  readonly pin: TendBoardMachinePin
  readonly title: string
  readonly liveSessions: number
  /** Tend cannot reach the machine holding this context. The held chip
   *  dims and breaks its line — that IS the unreachable line now, and it
   *  is why no region prints the sentence beside it. */
  readonly unreachable: boolean
  readonly releasing: boolean
  readonly refusal?: string
  readonly onRelease: () => void
}) {
  const adrift = pin.declared !== null && pin.declared !== pin.pinned
  const chipTone = `tend-chip machine-pin__machine${
    adrift ? " tend-chip--warning" : " tend-chip--neutral"
  }${unreachable ? " machine-pin__machine--unreachable" : ""}`
  return (
    <span className="machine-pin">
      {adrift ? (
        <span className="relative inline-flex min-w-0 items-center">
          <select
            className={`${chipTone} appearance-none cursor-pointer pe-5`}
            aria-label={`Machine for ${title}`}
            title={`Move ${title} to ${pin.declared}`}
            disabled={releasing || liveSessions > 0}
            value={pin.pinned}
            onChange={(event) => {
              if (event.target.value === pin.declared) onRelease()
            }}
          >
            <option value={pin.pinned}>{pin.pinned}</option>
            <option value={pin.declared ?? ""}>{pin.declared}</option>
          </select>
          <ChevronDown
            className="pointer-events-none absolute end-1 text-muted"
            size={12}
            aria-hidden="true"
          />
        </span>
      ) : (
        <span className={chipTone}>{pin.pinned}</span>
      )}
      {refusal === undefined ? null : (
        <span className="machine-pin__refusal" role="alert">
          {refusal}
        </span>
      )}
    </span>
  )
}

function ContextRegion({
  context,
  addsSessions,
  wholeContext,
  revision,
  index,
  width,
  client,
  affordances,
  cardOrder,
  collapsed,
  onCollapsedChange,
  dragVisual,
  dragTargetId,
  onDragTargetChange,
  reloading,
  reloadTarget,
  onReloadPresented,
  machinePin,
  releasing,
  releaseRefusal,
  onRelease,
  stage,
  rail,
  titleActionsHost,
}: {
  readonly context: TendBoardContext
  /** Search may narrow the shell/default cards; authored views receive the
   *  untouched region from the snapshot (§8). */
  /** Whether the region offers to add a session — the phone lists what
   *  exists and adds nothing, Home's + row having gone by the same ruling. */
  readonly addsSessions: boolean
  readonly wholeContext: TendBoardContext
  readonly revision: number
  readonly index: number
  /** What this context earns of the row (`board-sizing`): a slim stub
   *  when its machine is out of reach with nothing running, wider when
   *  something of it is alive, today's column otherwise. */
  readonly width: ColumnWidth
  readonly client: TendClientPort
  readonly affordances?: SessionAffordances
  /** The order this person dragged these cards into, if they have. */
  readonly cardOrder?: readonly string[]
  /** Closed into its title bar — the user's own preference, remembered by
   *  the renderer and never anything the daemon hears about. */
  readonly collapsed: boolean
  readonly onCollapsedChange: (contextId: string, collapsed: boolean) => void
  readonly dragVisual: DragVisual | null
  readonly dragTargetId: string | null
  readonly onDragTargetChange: (
    pointerId: number,
    contextId: string | null,
  ) => void
  readonly reloading: boolean
  readonly reloadTarget?: TendReloadReceipt
  readonly onReloadPresented: (
    contextId: string,
    fingerprint: string,
  ) => void
  /** Where this context is held, when the board can name one holder. */
  readonly machinePin?: TendBoardMachinePin
  readonly releasing: boolean
  readonly releaseRefusal?: string
  readonly onRelease: (contextId: string) => void
  /** The region's hand on the stage, lent to its authored view (§8). */
  readonly stage: RegionStage
  /** Whether the region stands as the rail beside a stage right now. */
  readonly rail: boolean
  /** On Home the tile's row lends the slot the region's + portals into —
   *  the region renders no title bar of its own there. */
  readonly titleActionsHost?: HTMLElement | null
}) {
  /* The title bar's action slot, held as state so the interior re-renders
     once the header has an element to portal the region's + into. The
     setter is the ref itself — stable, so React never churns attach/detach.
     In the rail the header owns the slot; on Home the tile's row does. */
  const [titleActionsSlot, setTitleActionsSlot] =
    useState<HTMLElement | null>(null)
  const runtime: TendViewRuntime = {
    context,
    titleId: `context-title-${index}`,
    titleActions: rail ? titleActionsSlot : (titleActionsHost ?? null),
    addsSessions,
    /* In the rail the action row stands on its own line under the title
       bar (rendered below), so the kit's in-line slot never reports. */
    onTitleActions: rail ? undefined : setTitleActionsSlot,
    ...(affordances === undefined ? {} : { affordances }),
    ...(cardOrder === undefined ? {} : { cardOrder }),
    /* The board's one door out, installed once by whoever booted the
       renderer. It is on the runtime only because the kit travels as one
       owned file and so cannot import it; nothing is threaded to get here. */
    openExternal: openExternalHref,
    /* The default interior's hand on this context's actions — the same
       dispatcher a custom view receives as props (§8), so a CTA the draw
       asks for needs no authored view behind it. */
    dispatch: (action, input) =>
      client.dispatchAction(context.id, action, input),
  }
  const critical =
    context.frame !== null && isCriticalFrameKind(context.frame.kind)
  const failing = context.frame?.kind === "loop-failing"
  /* Any other region is a place to drop; whether the move is legal there is
     the daemon's call at commit, and its refusal prints on the card. */
  const isDropEligible =
    dragVisual !== null && context.id !== dragVisual.sourceContextId
  const lastSettled = useRef<string | undefined>(undefined)
  const missedPresentation = useRef({ count: 0, revision: -1 })
  const presentationSettled = useCallback(
    (fingerprint: string) => {
      lastSettled.current = fingerprint
      if (
        reloadTarget !== undefined &&
        fingerprint === reloadTarget.fingerprint
      ) {
        onReloadPresented(context.id, fingerprint)
      }
    },
    [context.id, onReloadPresented, reloadTarget],
  )
  /* The presentation fence holds while presenting is still possible — a
     daemon outage republishes without advancing, so the fence test's outage
     never counts here. But a board that keeps delivering NEW revisions while
     this region stands settled on some other fingerprint is a receipt no
     snapshot will honor (a stalled remote stream, live-observed 2026-08-16):
     after two such revisions the lock releases and the pending chip keeps
     telling the truth about the reload. */
  useEffect(() => {
    if (reloadTarget === undefined) {
      lastSettled.current = undefined
      missedPresentation.current = { count: 0, revision: -1 }
      return
    }
    const settled = lastSettled.current
    const missed = missedPresentation.current
    if (
      settled === undefined ||
      settled === reloadTarget.fingerprint ||
      revision === missed.revision
    ) {
      return
    }
    missedPresentation.current = {
      count: missed.count + 1,
      revision,
    }
    if (missedPresentation.current.count >= 2) {
      onReloadPresented(context.id, reloadTarget.fingerprint)
    }
  }, [context.id, onReloadPresented, reloadTarget, revision])
  useEffect(() => {
    if (
      reloadTarget !== undefined &&
      reloadTargetIsNoLongerPending(context, reloadTarget) &&
      context.view === null
    ) {
      onReloadPresented(context.id, reloadTarget.fingerprint)
    }
  }, [
    context.id,
    context.pendingVersion,
    context.view,
    onReloadPresented,
    reloadTarget,
  ])
  /* The fold's one measured number, in the same grammar the card stacks
     fold on: the body's real height in pixels, so a region closing into its
     title bar glides instead of jumping — and one that grows while open
     keeps gliding. */
  const foldBody = useRef<HTMLDivElement | null>(null)
  useMeasuredHeight(foldBody, "--region-height")
  /* The strongest warning or critical inside rides the title bar as a fire,
     open or closed: a column scrolls its own interior now, so a burning card
     may sit below the column's fold — the header is the one line always in
     view, the same reason the plates carry fires. The WHOLE context is
     asked, not the search-narrowed copy — a query matching one calm session
     must not hide another's alarm. */
  const fire = attentionToneOf(wholeContext)
  return (
    <section
      className={`context-region${
        width === "wide" ? " context-region--wide" : ""
      }${width === "stub" ? " context-region--stub" : ""}${
        critical ? " context-region--error" : ""
      }${isDropEligible ? " context-region--drop-eligible" : ""}${
        isDropEligible && dragTargetId === context.id
          ? " context-region--drop-target"
          : ""
      }${collapsed ? " context-region--collapsed" : ""}`}
      aria-labelledby={runtime.titleId}
      data-context-id={context.id}
      onPointerEnter={(event) => {
        if (isDropEligible) onDragTargetChange(event.pointerId, context.id)
      }}
      onPointerLeave={(event) => {
        if (dragTargetId === context.id) {
          onDragTargetChange(event.pointerId, null)
        }
      }}
    >
      <TendViewProvider runtime={runtime}>
        {/* The rail prints the title bar — name, count, pin, fold. On Home
            the workspace tab names and counts the region, the tile's row
            carries the pin and the +, and a tab is closed with ×, never
            stacked: only the heading remains, for assistive tech. */}
        {rail ? (
          <header className="context-region__header">
            <RegionTitle>
              {/* A version waiting to load rides the title bar — state that
                  exists must be visible. */}
              {context.pendingVersion === null ? null : (
                <span className="tend-chip tend-chip--warning context-region__pending">
                  outdated
                </span>
              )}
            </RegionTitle>
            {machinePin === undefined ? null : (
              <MachinePin
                pin={machinePin}
                title={context.title}
                liveSessions={
                  wholeContext.sessions.filter((session) => session.alive).length
                }
                unreachable={isUnreachable(wholeContext)}
                releasing={releasing}
                {...(releaseRefusal === undefined ? {} : { refusal: releaseRefusal })}
                onRelease={() => onRelease(context.id)}
              />
            )}
            {/* The one handle on the region's fold: the title bar is what a
                closed context keeps, so the toggle lives on it. The fire rides
                here too — closed, it is the only thing left to call with. */}
            <button
              className="context-region__fold"
              type="button"
              aria-expanded={!collapsed}
              aria-label={`${collapsed ? "Unstack" : "Stack"} ${context.title}`}
              title={`${collapsed ? "Unstack" : "Stack"} ${context.title}`}
              onClick={() => onCollapsedChange(context.id, !collapsed)}
            >
              {fire === undefined ? null : (
                <span
                  className={`tend-fire tend-fire--${fire}`}
                  data-region-fire={fire}
                />
              )}
              <ChevronDown
                className="context-region__fold-caret"
                size={16}
                aria-hidden="true"
              />
            </button>
          </header>
        ) : (
          <h2 id={runtime.titleId} className="sr-only">
            {context.title}
          </h2>
        )}
        {/* The rail's action row: what a view portals beside the name on
            Home's wide bars takes a line of its own under the title bar
            here — the drawer cannot hold both on one line without crushing
            the name. It stands outside the fold so a stacked context keeps
            its controls, exactly as they kept their title-bar slot. */}
        {rail ? (
          <div
            className="context-region__actions-row"
            ref={setTitleActionsSlot}
          />
        ) : null}
        <div
          className="context-region__fold-slot"
          inert={collapsed}
          aria-hidden={collapsed || undefined}
        >
          <div className="context-region__fold-body" ref={foldBody}>
            <RegionFrame />
            <div
              className={`context-region__interior${
                failing ? " context-region__interior--failing" : ""
              }`}
              inert={reloading}
              aria-busy={reloading || undefined}
              onClickCapture={(event) => {
                if (!reloading) return
                event.preventDefault()
                event.stopPropagation()
              }}
              onPointerDownCapture={(event) => {
                if (!reloading) return
                event.preventDefault()
                event.stopPropagation()
              }}
            >
              {/* A snapshot carrying a view renders the context's own React
                  (§8); absent or broken, the interior stands exactly as it
                  always did. The graying above applies to both — a custom
                  view grays from the chrome outside it too (§6). */}
              {context.view === null ? (
                <DefaultContextView />
              ) : (
                <RegionView
                  context={wholeContext}
                  client={client}
                  revision={revision}
                  titleId={runtime.titleId}
                  affordances={affordances}
                  cardOrder={cardOrder}
                  titleActions={runtime.titleActions ?? null}
                  addsSessions={runtime.addsSessions ?? true}
                  onPresentationSettled={
                    reloadTarget === undefined ? undefined : presentationSettled
                  }
                  stage={stage}
                  rail={rail}
                />
              )}
            </div>
          </div>
        </div>
      </TendViewProvider>
    </section>
  )
}

/* The one thing on the stage: a session, or a context's own key on its desk
   (§8) — the region's module renders its `Desk` export there. Both name the
   context; only one names a session, so the rail's card marking and the
   morph read `sessionId` and stand aside for a desk. */
type Focus =
  | {
      readonly contextId: string
      readonly sessionId: string
      readonly desk?: undefined
    }
  | {
      readonly contextId: string
      readonly desk: string
      readonly sessionId?: undefined
    }

type SettingsSaveState =
  | { readonly phase: "idle" }
  | { readonly phase: "pending" }
  | { readonly phase: "failed"; readonly message: string }

type ReloadBatch = {
  readonly targets: readonly {
    readonly contextId: string
    readonly expectedFingerprint: string
  }[]
  readonly restoreFocus: boolean
}

export function TendApp({
  client,
  mainWindowVisibility,
  nativeAppearance,
  directorySuggestions,
  detached,
}: TendAppProps) {
  const state = useSyncExternalStore(
    client.subscribe,
    client.getState,
    client.getState,
  )
  /* How this person left the board: which regions are closed, and the card
     order they dragged into each one. Renderer-side preference, read like
     any other external store. */
  const preferences = useSyncExternalStore(
    subscribeBoardPreferences,
    readBoardPreferences,
    readBoardPreferences,
  )
  const snapshot = state.snapshot
  const staleSnapshot = state.status !== "ready" && snapshot !== undefined
  const availableSettings = state.settings
  /* Dark is Tend's default face; light is the choice. Until the shell has
     answered with the settings document — the source of truth — the board
     stands in the appearance it last stood in, so a launch opens in the
     person's own ramp instead of flashing dark on the way to it. */
  const appearance =
    availableSettings?.appearance ?? preferences.appearance ?? "dark"
  /* The phone draws the same board as one column, three depths (mobile
     §2): Home's rows, a context, the stage. Nothing here is a fork of the
     tree — it is which of the same elements stands, read off the same
     focus and workspace memory the desktop writes. */
  const screen = useScreen()
  const phone = screen.phone
  /* The tablet: the phone's shell with room for two columns. */
  const tablet = screen.tablet
  /* A preference is about something this person is looking at. When the
     board the daemon serves no longer holds a context, whatever was
     remembered about how it was drawn goes with it — keyed on the id set
     itself, so this runs when the board gains or loses a context and not
     on every tick of the ones it kept. */
  const liveContextIds = snapshot?.contexts.map((context) => context.id)
  const liveSessionIds = snapshot?.contexts.flatMap((context) =>
    context.sessions.map((session) => session.id),
  )
  const livePreferenceKey =
    liveContextIds === undefined
      ? undefined
      : `${liveContextIds.join("\u0000")}\u0001${liveSessionIds?.join("\u0000") ?? ""}`
  useEffect(() => {
    /* The id set is the whole dependency: the ids this effect closes over
       are exactly the ones its key stands for. */
    if (liveContextIds !== undefined) {
      pruneBoardPreferences(liveContextIds, liveSessionIds)
    }
  }, [livePreferenceKey])

  const [boardSearch, setBoardSearch] = useState("")
  const [startingBoardFor, setStartingBoardFor] = useState<string>()
  const [boardStartFailure, setBoardStartFailure] = useState<{
    readonly sessionId: string
    readonly message: string
  }>()
  const [appVisible, setAppVisible] = useState(true)
  const [windowsOpen, setWindowsOpen] = useState(false)
  const [fullScreenTakeOver, setFullScreenTakeOver] = useState(false)
  const [frozenContextOrder, setFrozenContextOrder] = useState<
    readonly string[] | null
  >(null)
  /* The rehearsal a card drag is standing in: the region whose cards are
     being sorted, and the order they stand in on screen this instant. Both
     render paths read it — the shell's own sessions array and the
     `cardOrder` an authored view is lent — so the picture under the hand is
     one picture. */
  const [frozenCardOrder, setFrozenCardOrder] = useState<{
    readonly contextId: string
    readonly ids: readonly string[]
  } | null>(null)
  /* The last refusal a session's affordance met — keyed by session id,
     cleared when the next attempt starts. */
  const [sessionFailures, setSessionFailures] = useState<
    Readonly<Record<string, string>>
  >({})
  /* A release in flight, and the last refusal one met — both keyed by
     context id, the refusal cleared when the next attempt starts. */
  const [releasingContextIds, setReleasingContextIds] = useState<
    ReadonlySet<string>
  >(new Set())
  const [releaseRefusals, setReleaseRefusals] = useState<
    Readonly<Record<string, string>>
  >({})
  /* Stubs this person unstacked by hand. A stub is a context whose machine
     is out of reach with nothing running (F4): it stands closed and slim by
     default, and the fold's own caret is what gives the column back — the
     same handle every stacked context wears, so a stub is never a dead end.
     Held here rather than in the board document on purpose: "the machine is
     unreachable" is a fact about right now, and a preference remembered
     across launches would open a column the next launch has no reason to. */
  const [openedStubIds, setOpenedStubIds] = useState<ReadonlySet<string>>(
    new Set(),
  )
  const changeContextCollapsed = (contextId: string, collapsed: boolean) => {
    setContextCollapsed(contextId, collapsed)
    setOpenedStubIds((current) => {
      if (current.has(contextId) === !collapsed) return current
      const next = new Set(current)
      if (collapsed) next.delete(contextId)
      else next.add(contextId)
      return next
    })
  }
  const attachmentWindows = useRef<AttachmentWindowManagerHandle | null>(null)
  const boardElement = useRef<HTMLElement | null>(null)
  const dragCandidate = useRef<DragCandidate | null>(null)
  /* Found once when the hand takes a card, because the answer must not
     change under a drag: the region the card came from, which is where the
     rehearsal is allowed to happen at all, and the container it shares with
     the cards it may trade places with — a drawn section's pressed stack,
     or the region's own grid. */
  const sessionDragRegion = useRef<HTMLElement | null>(null)
  const sessionDragGroup = useRef<HTMLElement | null>(null)
  /* Every region's standing, mirrored for the window's handlers. */
  const sessionOrders = useRef<ReadonlyMap<string, readonly string[]>>(
    new Map(),
  )
  /* A drag that ends over a region still fires the card's click on release;
     the take-over checks here first so a drop never also opens a window. */
  const suppressedSessionOpen = useRef(new Set<string>())
  /* The drag preview already showed these moves. Their next board update
     consumes the id instead of replaying the same movement as a flight. */
  const draggedSessionMoves = useRef(new Set<string>())
  const [dragVisual, setDragVisual] = useState<DragVisual | null>(null)
  const [dragTargetId, setDragTargetId] = useState<string | null>(null)
  /* Focus: the one thing opened onto the stage, or null for the Board whole.
     Renderer state only — the daemon never hears about views (views.md). The
     session id is the selection; the context id is where it was opened, kept
     so a session that leaves the snapshot still names a place to stand. */
  const [focus, setFocus] = useState<Focus | null>(null)
  /* The phone's hand, as this screen announces it on a board, and its face
     once the daemon has answered with the name it wears. */
  const phoneHand = useMemo(() => handFor(screen), [screen.kind])
  const [phoneFace, setPhoneFace] = useState<TendBoardViewerFace>()
  /* The stage as it was left comes back once, after the first snapshot says
     the place still exists: a context that departed, or a session no longer
     on it, drops the memory instead. From then on the stage writes itself
     through at every opening and closing. */
  const focusRestored = useRef(false)
  useEffect(() => {
    if (snapshot === undefined || focusRestored.current) return
    focusRestored.current = true
    const remembered = readBoardPreferences().focus
    if (remembered === undefined) return
    const context = snapshot.contexts.find(
      (candidate) => candidate.id === remembered.contextId,
    )
    const stands =
      context !== undefined &&
      (remembered.sessionId === undefined ||
        context.sessions.some((session) => session.id === remembered.sessionId))
    if (stands) setFocus(remembered)
    else setBoardFocus(null)
  }, [snapshot])
  const placeFocus = (next: Focus | null) => {
    setFocus(next)
    setBoardFocus(next)
    /* On the phone a stage stands inside its context: closing it lands on
       the context, not on Home, so the opening writes the context current. */
    if (phone && next !== null) setWorkspaceActiveContext(next.contextId)
  }
  /* Overview: the GNOME-style zoom-out — every context on screen at once,
     live and scaled down. Momentary renderer state like the focus fold, not
     a preference: a launch opens on the workspace, not on the wall. */
  const [overviewOpen, setOverviewOpen] = useState(false)
  const [overviewScale, setOverviewScale] = useState(1)
  const [archivedSessionsSurface, setArchivedSessionsSurface] =
    useState<ArchiveSurface | null>(null)
  const archivedSessionsRequest = useRef(0)
  const boardArchiveOwners = (() => {
    const owners = new Map<
      string,
      {
        readonly id: string
        readonly title: string
        readonly activeBoards: readonly string[]
      }
    >()
    for (const context of snapshot?.contexts ?? []) {
      for (const session of context.sessions) {
        if (session.conversation === undefined || owners.has(session.id)) continue
        owners.set(session.id, {
          id: session.id,
          title:
            session.displayName.length > 0 ? session.displayName : session.id,
          activeBoards: Object.keys(session.conversation.boards ?? {}).sort(),
        })
      }
    }
    return [...owners.values()]
  })()
  const archiveSourceKey = JSON.stringify({
    owners: boardArchiveOwners,
    liveSessions:
      snapshot?.contexts.flatMap((context) =>
        context.sessions.map((session) => session.id),
      ) ?? [],
  })
  const readArchive = useCallback(
    async () => {
      const [sessions, boardGroups] = await Promise.all([
        client.sessions.archived(),
        Promise.all(
          boardArchiveOwners.map((owner) =>
            client.boardArchive.archived(owner.id),
          ),
        ),
      ])
      const ownersById = new Map(
        boardArchiveOwners.map((owner) => [owner.id, owner.title]),
      )
      return {
        sessions,
        boards: boardGroups.flatMap((boards) =>
          boards.map((board) => ({
            sessionId: board.sessionId,
            boardId: board.boardId,
            title:
              board.name !== undefined && board.name.length > 0
                ? board.name
                : board.boardId,
            owner: ownersById.get(board.sessionId) ?? board.sessionId,
          })),
        ),
      }
    },
    /* The owners array is rebuilt with each immutable snapshot; its value
       key keeps ordinary board strokes from re-reading the Archive. */
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [archiveSourceKey, client],
  )
  /* The archive's badge counts both closed boards and archived sessions.
     Snapshot changes refresh it because closing and restoring a board also
     change the live conversation's board identities. */
  const [archivedCount, setArchivedCount] = useState(0)
  useEffect(() => {
    if (state.status !== "ready") return
    let current = true
    void readArchive().then(
      ({ boards, sessions }) => {
        if (current) setArchivedCount(boards.length + sessions.length)
      },
      () => {},
    )
    return () => {
      current = false
    }
  }, [state.status, readArchive])
  /* The board's overflow affordance: more columns stand offscreen than fit,
     and nothing said so. A fade at the right edge says it — shown only while
     scrolling right would reveal something. */
  const [boardOverflowsRight, setBoardOverflowsRight] = useState(false)
  const snapshotRevision = snapshot?.revision
  useEffect(() => {
    const element = boardElement.current
    if (element === null) return
    const update = () => {
      setBoardOverflowsRight(
        element.scrollWidth > element.clientWidth + 1 &&
          element.scrollLeft <
            element.scrollWidth - element.clientWidth - 1,
      )
    }
    update()
    element.addEventListener("scroll", update, { passive: true })
    const observer =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(update)
    observer?.observe(element)
    return () => {
      element.removeEventListener("scroll", update)
      observer?.disconnect()
    }
  }, [snapshotRevision])
  useBoardZoom()
  const archivedSessionsRef = useRef<HTMLElement | null>(null)
  const [settingsDraft, setSettingsDraft] = useState<TendSettings | null>(null)
  const [settingsSaveState, setSettingsSaveState] =
    useState<SettingsSaveState>({ phase: "idle" })
  const [reloadBatch, setReloadBatch] = useState<ReloadBatch | null>(null)
  const [reloadTargets, setReloadTargets] = useState<
    ReadonlyMap<string, TendReloadReceipt>
  >(() => new Map())
  const [reloadFailure, setReloadFailure] = useState<string | null>(null)
  const reloadWaiters = useRef(
    new Map<
      string,
      { readonly receipt: TendReloadReceipt; readonly resolve: () => void }
    >(),
  )
  const reloadButtonRef = useRef<HTMLButtonElement | null>(null)
  const archiveButtonRef = useRef<HTMLButtonElement | null>(null)
  const settingsDialogRef = useRef<HTMLElement | null>(null)
  const settingsFormRef = useRef<HTMLFormElement | null>(null)
  const settingsCancelling = useRef(false)
  const settingsBaseline = useRef<TendSettings | null>(null)
  /* Whether any autosave landed since the dialog opened: Cancel only has
     something to undo when one did. */
  const settingsTouched = useRef(false)

  /* The dialog takes focus while it is open and hands it back on close; the
     drawer does the same. */
  useRestoreFocus(settingsDraft !== null)
  useEffect(() => {
    if (settingsDraft !== null) settingsDialogRef.current?.focus()
  }, [settingsDraft])
  const archivedSessionsOpen = archivedSessionsSurface !== null
  useRestoreFocus(archivedSessionsOpen)
  useEffect(() => {
    if (archivedSessionsOpen) archivedSessionsRef.current?.focus()
  }, [archivedSessionsOpen])

  useEffect(() => {
    void client.start()
  }, [client])

  useEffect(() => {
    document.documentElement.dataset.appearance = appearance
    /* What the board is standing in now is what the next launch opens in. */
    rememberAppearance(appearance)
    nativeAppearance?.apply(appearance)
  }, [appearance, nativeAppearance])

  useEffect(() => {
    if (mainWindowVisibility === undefined) return
    const subscription = mainWindowVisibility.subscribe(setAppVisible)
    void mainWindowVisibility.getVisible().then(setAppVisible)
    return () => {
      void subscription.then((unsubscribe) => unsubscribe())
    }
  }, [mainWindowVisibility])

  /* Every region's standing, resolved once per snapshot: what this person
     dragged their cards into, with whatever arrived since placed by tier.
     The board keeps this whether or not anyone has ever dragged anything —
     that is what makes a session going to rest a restyling and never a
     move, since the slot it stands in was written down while it was still
     awake. */
  const rememberedOrders = new Map(
    (snapshot?.contexts ?? []).map((context) => [
      context.id,
      rememberedCardOrder(
        context.sessions,
        preferences.cardOrders.get(context.id),
      ),
    ]),
  )
  /* What the board is drawing right now. A live card drag freezes (and
     rehearses) an explicit order for its own region, exactly the way a
     column drag freezes the Board's — everything else stands as remembered. */
  const cardOrders =
    frozenCardOrder === null
      ? rememberedOrders
      : new Map(rememberedOrders).set(
          frozenCardOrder.contextId,
          frozenCardOrder.ids,
        )
  /* The resolution is written back the moment it says something the
     document does not: a newcomer's tier is decided once, while it is still
     news, and from then on it is just this person's order. The write is
     idempotent — feeding the answer back in answers the same list — so this
     settles after one pass and never chases itself. The rehearsal is
     deliberately not written: a drag is remembered when the hand lets go. */
  const rememberedOrdersKey = [...rememberedOrders]
    .map(([contextId, ids]) => `${contextId}\u0000${ids.join("\u0001")}`)
    .join("\u0002")
  useEffect(() => {
    for (const [contextId, ids] of rememberedOrders) {
      setContextCardOrder(contextId, ids)
    }
  }, [rememberedOrdersKey])
  /* The cards stand in that order — applied once per snapshot, before any
     ordering, filtering or view sees them, so an authored view that maps
     its sessions inherits the order without knowing the preference exists,
     and the region an author receives whole is the very object the shell
     already ordered. Authored views are ordered too: a view is how a
     context draws its sessions, not a claim that the person may not say
     which one sits on top. One that sorts its own rows simply keeps
     sorting them. */
  const contextsInCardOrder = new Map(
    (snapshot?.contexts ?? []).map((context) => {
      const sessions = applyCardOrder(
        context.sessions,
        (session) => session.id,
        cardOrders.get(context.id),
      )
      return [
        context.id,
        sessions === context.sessions ? context : { ...context, sessions },
      ]
    }),
  )
  /* The card order each region stands in, mirrored for the window's session
     drag handlers. */
  sessionOrders.current = cardOrders
  const orderedContexts =
    snapshot === undefined
      ? []
      : orderBoardContexts(
          [...contextsInCardOrder.values()],
          frozenContextOrder,
        )

  /* ————— the workspace: one split tree, placed by hand —————
     The tree holds exactly the contexts the hand put there, each once. A
     fresh workspace is no tree at all — one invite where the board would
     stand — and a context the daemon discovers later waits in the picker
     until it is taken. One renderer-owned tree, no daemon-visible state. */
  const workspace = preferences.workspace ?? DEFAULT_WORKSPACE
  const allContextIds = orderedContexts.map((context) => context.id)
  const contextsById = new Map(
    orderedContexts.map((context) => [context.id, context]),
  )
  const rememberedTree = workspace.tree
  /* Nothing is forgotten before the board has looked: until the first
     snapshot the remembered tree stands as it was left, so a launch never
     prunes every tab against a collection it has not yet been shown. */
  /* A detached window is one tile with one tab, and that is the whole of
     it: the remembered tree belongs to the main window, and nothing here
     writes it back. Everything else is placed elsewhere, so nothing is
     offered to add. */
  const detachedTile = useMemo<WorkspaceTree | null>(
    () =>
      detached === undefined
        ? null
        : { kind: "tile", tabs: [detached.contextId], active: detached.contextId },
    [detached],
  )
  const workspaceTree: WorkspaceTree | null =
    detachedTile !== null
      ? detachedTile
      : rememberedTree === undefined
        ? null
        : snapshot === undefined
          ? rememberedTree
          : pruneDeparted(rememberedTree, allContextIds)
  const detachedWindows = detached === undefined ? preferences.detached ?? [] : []
  const detachedContextIds = new Set(
    detachedWindows.flatMap((memory) =>
      memory.subject.kind === "context" ? [memory.subject.contextId] : [],
    ),
  )
  const unplacedContexts =
    detached !== undefined
      ? []
      : unplacedContextIds(allContextIds, workspaceTree)
          .filter((id) => !detachedContextIds.has(id))
          .map((id) => contextsById.get(id))
          .filter((context) => context !== undefined)
  const workspaceTabs = workspaceTree === null ? [] : treeTabs(workspaceTree)
  const activeContextId =
    workspace.active !== null && workspaceTabs.includes(workspace.active)
      ? workspace.active
      : workspaceTree === null
        ? null
        : tileAtPath(workspaceTree, firstTilePath(workspaceTree))?.active ?? null
  const activeTilePath =
    workspaceTree === null
      ? null
      : (activeContextId === null
          ? null
          : tilePathContaining(workspaceTree, activeContextId)) ??
        firstTilePath(workspaceTree)
  const activeTile =
    workspaceTree === null || activeTilePath === null
      ? null
      : tileAtPath(workspaceTree, activeTilePath)
  const activeTileTabs = activeTile?.tabs ?? []
  const workspaceTreeRef = useRef<WorkspaceTree | null>(null)
  /* The drag's finish is wired once, at mount; the carry-out it may end in
     reads the current detach through this ref. */
  const detachContextRef = useRef<
    (contextId: string, screen: { readonly x: number; readonly y: number }) => void
  >(() => {})
  workspaceTreeRef.current = workspaceTree


  /* A remembered tree that lost every context it held — the collection was
     emptied elsewhere, or the contexts root moved — comes back as the
     empty workspace. A tree merely pruned is written back so the
     preference stops carrying the departed. */
  useEffect(() => {
    if (rememberedTree === undefined || detached !== undefined) return
    if (workspaceTree !== rememberedTree) {
      setWorkspaceTree(workspaceTree)
    }
  }, [rememberedTree, workspaceTree, detached])
  /* The board's machine pins, by context, so a region asks only for its own. */
  const machinePins = new Map(
    (snapshot?.machinePins ?? []).map((pin) => [pin.contextId, pin]),
  )
  /* The focused session is found by its id first — a move mid-focus follows
     the session to its new context — and only then by the remembered
     context, so a session that left entirely still leaves a stage standing
     where it stood. The card-ordered copy is used, the same object the rail
     renders. */
  const focusedContext =
    focus === null
      ? undefined
      : [...contextsInCardOrder.values()].find((context) =>
          context.sessions.some((session) => session.id === focus.sessionId),
        ) ?? contextsInCardOrder.get(focus.contextId)
  const focusedSession = focusedContext?.sessions.find(
    (session) => session.id === focus?.sessionId,
  )
  const pendingContexts =
    snapshot?.contexts.filter((context) => context.pendingVersion !== null) ?? []
  const reloadingContextIds = new Set(
    reloadBatch?.targets.map((target) => target.contextId) ?? [],
  )

  const completeReloadPresentation = useCallback(
    (contextId: string, fingerprint: string) => {
      const waiter = reloadWaiters.current.get(contextId)
      if (
        waiter === undefined ||
        waiter.receipt.fingerprint !== fingerprint
      ) {
        return
      }
      reloadWaiters.current.delete(contextId)
      setReloadTargets((current) => {
        if (!current.has(contextId)) return current
        const next = new Map(current)
        next.delete(contextId)
        return next
      })
      waiter.resolve()
    },
    [],
  )

  const waitForReloadPresentation = useCallback(
    (contextId: string, receipt: TendReloadReceipt) =>
      new Promise<void>((resolve) => {
        reloadWaiters.current.set(contextId, { receipt, resolve })
        setReloadTargets((current) => {
          const next = new Map(current)
          next.set(contextId, receipt)
          return next
        })
      }),
    [],
  )

  useEffect(
    () => () => {
      for (const waiter of reloadWaiters.current.values()) waiter.resolve()
      reloadWaiters.current.clear()
    },
    [],
  )

  /* Presentation acknowledgement rides the snapshot, not a search filter:
     an id-changing reload removes the old region, and a fingerprint that
     is no longer pending is safe to settle wherever the context now
     stands. A context still placed keeps presenting its own reload, so
     its acknowledgement waits for the region it belongs to. An unplaced
     context has no pixels to fence: once the daemon has moved past the
     accepted fingerprint, an exact later view may have been coalesced away
     and must not hold every visible context inert forever. */
  useEffect(() => {
    if (snapshot === undefined) return
    const placedContextIds = new Set(workspaceTabs)
    for (const [contextId, target] of reloadTargets) {
      const context = snapshot.contexts.find(
        (candidate) => candidate.id === contextId,
      )
      if (!reloadTargetIsNoLongerPending(context, target)) continue
      if (context === undefined) {
        completeReloadPresentation(contextId, target.fingerprint)
        continue
      }
      if (placedContextIds.has(contextId)) continue
      completeReloadPresentation(contextId, target.fingerprint)
    }
  }, [completeReloadPresentation, reloadTargets, snapshot, workspaceTabs])

  /* The click only queues the batch. React first commits every affected
     interior as inert; this effect starts RPC work after that commit. */
  useEffect(() => {
    if (reloadBatch === null) return
    let current = true
    const publication = new AbortController()
    void Promise.all(
      reloadBatch.targets.map(async ({ contextId, expectedFingerprint }) => {
        try {
          const receipt = await client.reloadContext(
            contextId,
            expectedFingerprint,
            publication.signal,
          )
          if (current) {
            await waitForReloadPresentation(contextId, receipt)
          }
          return null
        } catch (error) {
          return error
        }
      }),
    ).then((results) => {
      if (!current) return
      const error = results.find((result) => result !== null)
      setReloadFailure(
        error instanceof Error && error.message.length > 0
          ? error.message
          : typeof error === "string" && error.length > 0
            ? error
            : null,
      )
      setReloadBatch(null)
      if (reloadBatch.restoreFocus) {
        queueMicrotask(() => {
          reloadButtonRef.current?.focus()
        })
      }
    })
    return () => {
      current = false
      publication.abort()
    }
  }, [client, reloadBatch, waitForReloadPresentation])

  const releaseContext = (contextId: string) => {
    setReleaseRefusals((current) => {
      if (!Object.hasOwn(current, contextId)) return current
      const { [contextId]: _, ...rest } = current
      return rest
    })
    setReleasingContextIds((current) => new Set(current).add(contextId))
    const settle = () =>
      setReleasingContextIds((current) => {
        const next = new Set(current)
        next.delete(contextId)
        return next
      })
    void client.releaseContext(contextId).then(settle, (error: unknown) => {
      settle()
      setReleaseRefusals((current) => ({
        ...current,
        [contextId]:
          error instanceof Error
            ? error.message
            : "The pin could not be released.",
      }))
    })
  }

  const noteFailure = (sessionId: string, error: unknown) => {
    setSessionFailures((current) => ({
      ...current,
      [sessionId]:
        error instanceof Error ? error.message : "The verb could not complete.",
    }))
  }
  const clearFailure = (sessionId: string) => {
    setSessionFailures((current) => {
      if (!Object.hasOwn(current, sessionId)) return current
      const { [sessionId]: _, ...rest } = current
      return rest
    })
  }

  /* The window owns the drag once a card's pointer goes down: the pointer
     leaves the card immediately, so move/up/cancel have to be heard from
     here. Drops resolve against the release point and the snapshot at
     release — the board may have redrawn mid-drag. */
  useEffect(() => {
    const clearDrag = (removeClickSuppression = false) => {
      const candidate = dragCandidate.current
      dragCandidate.current = null
      /* The rehearsal ends here, so whatever the cards were standing in
         gives way to what is remembered — the kept order, or the one the
         drag never changed. The capture reads the picture still on screen,
         so a cancelled sort glides home and a kept one settles in place
         without moving at all. A candidate that never crossed the threshold
         rehearsed nothing and measures nothing. */
      if (candidate?.dragging === true) captureCardGlide()
      sessionDragRegion.current = null
      sessionDragGroup.current = null
      setFrozenCardOrder(null)
      setFrozenContextOrder(null)
      setDragTargetId(null)
      setDragVisual(null)
      if (removeClickSuppression && candidate?.dragging) {
        suppressedSessionOpen.current.delete(candidate.sessionId)
      }
    }
    /* The crossing that permutes a region's cards, read the way the columns
       read theirs: settled geometry only — a card still in flight is
       ignored until it lands, or the order flip-flops under a held pointer
       — down the one axis cards stack on, and only once the pointer has
       passed the candidate's midpoint in the direction of travel. Unlike
       the columns there is no fallback for an unmeasured world: without
       geometry there is no rehearsal to believe, and the drop reads the
       card the hand let go over instead. */
    const crossedCard = (event: PointerEvent, candidate: DragCandidate) => {
      const ids = sessionOrders.current.get(candidate.sourceContextId) ?? []
      const cards = groupCards()
      /* The list packs tiles across a wide stage, so a neighbour may sit
         beside the dragged card rather than above or below it. Its row is
         read from the dragged card's own drawn box: a neighbour whose top
         edge sits within half a card of it shares the row, and is crossed
         along the reading direction — left to right — instead of downward. */
      const draggedRect = cards
        .find((element) => element.dataset.sessionId === candidate.sessionId)
        ?.getBoundingClientRect()
      for (const element of cards) {
        const id = element.dataset.sessionId
        if (id === undefined || id === candidate.sessionId) continue
        const rect = element.getBoundingClientRect()
        if (rect.width === 0 && rect.height === 0) continue
        candidate.measured = true
        if (event.clientY < rect.top || event.clientY >= rect.bottom) continue
        if (event.clientX < rect.left || event.clientX >= rect.right) continue
        const flight = standingGlides.current.get(element)
        if (flight !== undefined && flight.playState === "running") {
          return undefined
        }
        const draggedIndex = ids.indexOf(candidate.sessionId)
        const targetIndex = ids.indexOf(id)
        if (draggedIndex < 0 || targetIndex < 0) return undefined
        const sameRow =
          draggedRect !== undefined &&
          draggedRect.width > 0 &&
          Math.abs(draggedRect.top - rect.top) < rect.height / 2
        const position = sameRow ? event.clientX : event.clientY
        const midpoint = sameRow
          ? rect.left + rect.width / 2
          : rect.top + rect.height / 2
        const passed =
          targetIndex < draggedIndex ? position < midpoint : position > midpoint
        return passed ? id : undefined
      }
      return undefined
    }
    /* The rehearsal itself: while the hand is still over the region the
       card came from, crossing a neighbour permutes the frozen order on the
       spot and the cards glide to their rehearsed slots. Carry the card out
       of the region and the rehearsal simply stops speaking — the preview
       goes on following the pointer, because out there the gesture is a
       move and the daemon answers for it. */
    const rehearseCardDrag = (event: PointerEvent, candidate: DragCandidate) => {
      const region = sessionDragRegion.current
      if (region === null) return
      const bounds = region.getBoundingClientRect()
      const away =
        (bounds.width > 0 || bounds.height > 0) &&
        (event.clientX < bounds.left ||
          event.clientX >= bounds.right ||
          event.clientY < bounds.top ||
          event.clientY >= bounds.bottom)
      if (away) return
      const over = crossedCard(event, candidate)
      if (over === undefined) return
      const rehearsed = reorderedKeys(
        sessionOrders.current.get(candidate.sourceContextId) ?? [],
        candidate.sessionId,
        over,
      )
      if (rehearsed === null) return
      captureCardGlide()
      setFrozenCardOrder({
        contextId: candidate.sourceContextId,
        ids: rehearsed,
      })
    }
    const moveDrag = (event: PointerEvent) => {
      const candidate = dragCandidate.current
      if (candidate === null || event.pointerId !== candidate.pointerId) return
      if (!candidate.dragging) {
        if (!movedPastThreshold(event, candidate)) return
        candidate.dragging = true
        suppressedSessionOpen.current.add(candidate.sessionId)
      }
      event.preventDefault()
      setDragVisual({
        sessionId: candidate.sessionId,
        title: candidate.title,
        sourceContextId: candidate.sourceContextId,
        x: event.clientX,
        y: event.clientY,
        width: candidate.width,
      })
      rehearseCardDrag(event, candidate)
    }
    const finishDrag = (event: PointerEvent) => {
      const candidate = dragCandidate.current
      if (candidate === null || event.pointerId !== candidate.pointerId) return
      const releaseElement =
        document.elementFromPoint?.(event.clientX, event.clientY) ??
        (event.target instanceof HTMLElement ? event.target : null)
      const destinationContextId = releaseElement
        ?.closest<HTMLElement>("[data-context-id]")
        ?.dataset.contextId
      const releaseSnapshot = client.getState().snapshot
      const sourceContext = releaseSnapshot?.contexts.find(
        (context) => context.id === candidate.sourceContextId,
      )
      const sourceSession = sourceContext?.sessions.find(
        (session) => session.id === candidate.sessionId,
      )
      /* A drop inside the card's own region is not a move — it is this
         person saying where they want the card to sit. Whether the region
         draws the default interior or its own view makes no difference: a
         view is how a context draws its sessions, not a claim that the
         person may not say which one sits on top. */
      if (
        candidate.dragging &&
        sourceSession !== undefined &&
        destinationContextId === candidate.sourceContextId
      ) {
        /* Letting go keeps exactly the picture on screen: the rehearsed
           order becomes the remembered one, the same way a column drag
           keeps its rehearsal. Where nothing could be rehearsed — a world
           with no measured geometry — the card the hand let go over is the
           placement, which is how a drop always read. */
        const standing =
          sessionOrders.current.get(candidate.sourceContextId) ?? []
        const targetSessionId = releaseElement
          ?.closest<HTMLElement>("[data-session-id]")
          ?.dataset.sessionId
        const landed = candidate.measured
          ? standing
          : targetSessionId === undefined
            ? null
            : reorderedKeys(standing, candidate.sessionId, targetSessionId)
        if (landed !== null) {
          setContextCardOrder(candidate.sourceContextId, landed)
        }
      }
      /* Any other region is the move; the same-region drop above already
         answered for its own, and this find excludes it. */
      const destination =
        candidate.dragging && sourceSession !== undefined
          ? releaseSnapshot?.contexts.find(
              (context) =>
                context.id === destinationContextId &&
                context.id !== candidate.sourceContextId,
            ) ?? null
          : null
      clearDrag()
      if (candidate.dragging) {
        window.setTimeout(() => {
          suppressedSessionOpen.current.delete(candidate.sessionId)
        }, 0)
      }
      if (destination === null) return
      clearFailure(candidate.sessionId)
      draggedSessionMoves.current.add(candidate.sessionId)
      void client.sessions
        .move(candidate.sessionId, destination.id)
        .catch((error) => {
          draggedSessionMoves.current.delete(candidate.sessionId)
          noteFailure(candidate.sessionId, error)
        })
    }
    const cancelDrag = (event: PointerEvent) => {
      const candidate = dragCandidate.current
      if (candidate === null || event.pointerId !== candidate.pointerId) return
      clearDrag(true)
    }
    return listenForDrag({
      move: moveDrag,
      finish: finishDrag,
      cancel: cancelDrag,
      blur: () => clearDrag(true),
    })
  }, [client])

  const beginSessionDrag = (
    event: ReactPointerEvent<HTMLElement>,
    session: TendBoardSession,
    contextId: string,
  ) => {
    /* One drag at a time, of either kind: a second pointer starting a card
       drag mid-context-drag would clear the frozen order under it. */
    if (
      event.button !== 0 ||
      dragCandidate.current !== null ||
      contextDragCandidate.current !== null
    ) {
      return
    }
    /* Same as the column drag: no selection may start under the hand. The
       card's selectable corners (mail drawer, rename form) stop propagation
       before reaching here, so they keep their text affordances. */
    event.preventDefault()
    const bounds = event.currentTarget.getBoundingClientRect()
    dragCandidate.current = {
      pointerId: event.pointerId,
      sessionId: session.id,
      title: titleOf(session),
      sourceContextId: contextId,
      startX: event.clientX,
      startY: event.clientY,
      width: Math.min(560, Math.max(240, bounds.width)),
      dragging: false,
      measured: false,
    }
    sessionDragRegion.current = event.currentTarget.closest<HTMLElement>(
      "[data-context-id]",
    )
    /* Who this card may trade places with: the cards it shares a container
       with and no others. A drawn section presses its cards into their own
       stack, so a card lifted out of one sorts inside that section and
       leaves the sections around it alone; in a region drawing the plain
       list there is one container, and it is the whole list. */
    sessionDragGroup.current =
      event.currentTarget.closest<HTMLElement>(SESSION_GROUP_SELECTOR) ??
      sessionDragRegion.current
    setFrozenCardOrder({
      contextId,
      ids: cardOrders.get(contextId) ?? [],
    })
    setFrozenContextOrder(orderedContexts.map((context) => context.id))
  }

  const changeDragTarget = (pointerId: number, contextId: string | null) => {
    if (dragCandidate.current?.pointerId === pointerId) {
      setDragTargetId(contextId)
    }
  }

  /* ————— dragging a context itself —————
     The title bar is the handle, and the column itself rides the pointer —
     still a column, never a chip — while the Board rehearses the drop under
     it: crossing another column permutes the frozen order on the spot, the
     neighbours glide to their rehearsed slots, and letting go keeps exactly
     the picture on screen as the dragged order. Cancel puts everything
     back. One gesture, both modes: columns across the Board, folders down
     the rail. */
  const contextDragCandidate = useRef<{
    readonly pointerId: number
    readonly contextId: string
    readonly startX: number
    readonly startY: number
    /** The chip under the hand. Its clone rides the pointer; the chip
     *  itself stands back as the placeholder. */
    readonly chip: HTMLElement
    /** Where inside the chip the hand took hold, so the ghost stays
     *  under the same knuckle for the whole flight. */
    readonly grabX: number
    readonly grabY: number
    ghost: HTMLElement | null
    dragging: boolean
  } | null>(null)
  const workspaceDropTarget = useRef<WorkspaceDropTarget | null>(null)
  const [workspaceDropIndicator, setWorkspaceDropIndicator] =
    useState<WorkspaceDropTarget | null>(null)
  const changeWorkspaceDropTarget = (target: WorkspaceDropTarget | null) => {
    workspaceDropTarget.current = target
    setWorkspaceDropIndicator(target)
  }
  const [carriedContextId, setCarriedContextId] = useState<string | null>(null)
  /* The ghost moves by direct style writes: pointer moves are not tree
     changes, so they must not reconcile the app. State carries only that
     a drag stands and whose; the coordinates live here. */
  const pointerPoint = useRef({ x: 0, y: 0 })
  /* Nothing above the strip's own scroll clip: the ghost lives on the
     body, so a tab can be carried anywhere without vanishing under an
     edge it crosses. */
  const moveGhost = () => {
    const candidate = contextDragCandidate.current
    const ghost = candidate?.ghost
    if (candidate === null || ghost === undefined || ghost === null) return
    ghost.style.left = `${pointerPoint.current.x - candidate.grabX}px`
    ghost.style.top = `${pointerPoint.current.y - candidate.grabY}px`
  }
  /* The glide's "before": snapshotted by the gesture just ahead of the
     commits it causes, consumed by one layout effect after React lays the
     new order out. Null means no commit owes an animation — the common
     case, and the whole cost of the effect then. */
  const glideCapture = useRef<Map<string, DOMRect> | null>(null)
  const standingGlides = useRef(new WeakMap<HTMLElement, Animation>())
  const boardRegions = (): HTMLElement[] => {
    const board = boardElement.current
    return board === null
      ? []
      : [...board.querySelectorAll<HTMLElement>("[data-context-id]")]
  }
  const captureGlide = () => {
    if (reducedMotionIsRequested()) return
    const rects = new Map<string, DOMRect>()
    for (const element of boardRegions()) {
      const id = element.dataset.contextId
      if (id !== undefined) rects.set(id, element.getBoundingClientRect())
    }
    glideCapture.current = rects
  }
  /* The same "before" for the cards of the group a card drag is sorting.
     Held as the elements themselves rather than by id: a card keeps its
     element across a permute — React deals cards by key, never by slot —
     and the gesture that captures may be the one that lets the group go. */
  const cardGlideCapture = useRef<Map<HTMLElement, DOMRect> | null>(null)
  const groupCards = (): HTMLElement[] => {
    const group = sessionDragGroup.current
    return group === null
      ? []
      : [...group.querySelectorAll<HTMLElement>("[data-session-id]")]
  }
  const captureCardGlide = () => {
    if (reducedMotionIsRequested()) return
    const rects = new Map<HTMLElement, DOMRect>()
    for (const element of groupCards()) {
      rects.set(element, element.getBoundingClientRect())
    }
    cardGlideCapture.current = rects
  }
  /* One flight, whatever moved: from where the thing stood to where the new
     layout put it, played on the element itself. A column crossing another
     and a card crossing another are the same 220ms and the same easing
     because they are the same call. */
  const glideInto = (element: HTMLElement, before: DOMRect) => {
    const rect = element.getBoundingClientRect()
    const dx = before.left - rect.left
    const dy = before.top - rect.top
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return
    standingGlides.current.get(element)?.cancel()
    standingGlides.current.set(
      element,
      element.animate(
        [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }],
        { duration: 220, easing: FLIGHT_EASING },
      ),
    )
  }

  useEffect(() => {
    const clearContextDrag = () => {
      /* The capture reads the board as the hand leaves it, so the drop's
         commit — a split, a move, nothing — glides from where things
         stood under the hand. A candidate that never crossed the
         threshold moved nothing and measures nothing. */
      if (contextDragCandidate.current?.dragging === true) captureGlide()
      contextDragCandidate.current?.ghost?.remove()
      contextDragCandidate.current = null
      setCarriedContextId(null)
      changeWorkspaceDropTarget(null)
    }
    const pathFromTile = (tileElement: HTMLElement): readonly number[] | null => {
      const value = tileElement.dataset.workspaceTilePath
      if (value === undefined || value === "") return value === "" ? [] : null
      const path = value.split(".").map(Number)
      return path.every((part) => Number.isInteger(part) && part >= 0)
        ? path
        : null
    }
    const workspaceTargetAt = (
      event: PointerEvent,
      draggedId: string,
    ): WorkspaceDropTarget | null => {
      const board = boardElement.current
      if (
        board === null ||
        board.classList.contains("board-scroll--focus")
      ) {
        return null
      }
      const underPointer = document.elementFromPoint?.(
        event.clientX,
        event.clientY,
      )
      const touched =
        underPointer instanceof HTMLElement
          ? underPointer
          : event.target instanceof HTMLElement
            ? event.target
            : null
      const tileElement = touched?.closest<HTMLElement>(
        "[data-workspace-tile-path]",
      )
      if (tileElement === undefined || tileElement === null) return null
      const path = pathFromTile(tileElement)
      if (path === null) return null

      const region = tileElement.querySelector<HTMLElement>(
        ".workspace-tile__region--active .context-region, .context-region",
      )
      const tileRect = tileElement.getBoundingClientRect()
      const measured =
        tileRect.width > 0 || tileRect.height > 0
          ? tileRect
          : region?.getBoundingClientRect()
      const rect = {
        left: measured?.left ?? 0,
        top: measured?.top ?? 0,
        width: measured?.width ?? 0,
        height: measured?.height ?? 0,
      }
      const distances = [
        { edge: "left" as const, distance: event.clientX - rect.left },
        {
          edge: "right" as const,
          distance: rect.left + rect.width - event.clientX,
        },
        { edge: "top" as const, distance: event.clientY - rect.top },
        {
          edge: "bottom" as const,
          distance: rect.top + rect.height - event.clientY,
        },
      ].sort((a, b) => a.distance - b.distance)
      const nearest = distances[0]
      const edgeThreshold = Math.min(
        80,
        Math.max(24, Math.min(rect.width, rect.height) * 0.22),
      )
      if (nearest !== undefined && nearest.distance <= edgeThreshold) {
        const across =
          nearest.edge === "left" || nearest.edge === "right"
            ? rect.width
            : rect.height
        const floor =
          nearest.edge === "left" || nearest.edge === "right"
            ? TILE_MIN_WIDTH
            : TILE_MIN_HEIGHT
        const target = workspaceTreeRef.current
        const targetTile =
          target === null ? null : tileAtPath(target, path)
        const isOnlyTab =
          targetTile?.tabs.length === 1 && targetTile.tabs[0] === draggedId
        if (across >= floor * 2 && !isOnlyTab) {
          return { kind: "edge", path, edge: nearest.edge, rect }
        }
      }
      const beforeTabId = touched
        ?.closest<HTMLElement>("[data-workspace-tab-id]")
        ?.dataset.workspaceTabId
      return {
        kind: "center",
        path,
        rect,
        ...(beforeTabId === undefined ? {} : { beforeTabId }),
      }
    }
    const moveContextDrag = (event: PointerEvent) => {
      const candidate = contextDragCandidate.current
      if (candidate === null || event.pointerId !== candidate.pointerId) return
      if (!candidate.dragging) {
        if (!movedPastThreshold(event, candidate)) return
        candidate.dragging = true
        /* The ghost is the chip's twin: same words, same size, riding the
           pointer from wherever the hand took hold. The chip stays behind
           as the placeholder — dimmed by its class, never clipped. */
        const chipRect = candidate.chip.getBoundingClientRect()
        const ghost = candidate.chip.cloneNode(true) as HTMLElement
        ghost.removeAttribute("data-workspace-tab-id")
        ghost.setAttribute("aria-hidden", "true")
        ghost.classList.add("workspace-drag-ghost")
        ghost.classList.remove("workspace-tab--lifting")
        ghost.style.width = `${chipRect.width}px`
        ghost.style.height = `${chipRect.height}px`
        document.body.appendChild(ghost)
        candidate.ghost = ghost
        setCarriedContextId(candidate.contextId)
      }
      event.preventDefault()
      pointerPoint.current = { x: event.clientX, y: event.clientY }
      moveGhost()
      const target = workspaceTargetAt(event, candidate.contextId)
      if (!sameWorkspaceTarget(workspaceDropTarget.current, target)) {
        changeWorkspaceDropTarget(target)
      }
    }
    const finishContextDrag = (event: PointerEvent) => {
      const candidate = contextDragCandidate.current
      if (candidate === null || event.pointerId !== candidate.pointerId) return
      const wasDragging = candidate.dragging
      const target = workspaceDropTarget.current
      const tree = workspaceTreeRef.current
      clearContextDrag()
      /* Let go past the window's edge: the tab becomes a window of its own
         where the hand opened. Inside, the tree takes it as ever. */
      if (
        wasDragging &&
        droppedOutsideViewport(
          { x: event.clientX, y: event.clientY },
          { width: window.innerWidth, height: window.innerHeight },
        )
      ) {
        detachContextRef.current(candidate.contextId, {
          x: event.screenX,
          y: event.screenY,
        })
        return
      }
      if (wasDragging && target !== null && tree !== null) {
        const next =
          target.kind === "edge"
            ? splitTileAt(tree, candidate.contextId, target.path, target.edge, {
                width: target.rect.width,
                height: target.rect.height,
              })
            : placeTab(
                tree,
                candidate.contextId,
                target.path,
                target.beforeTabId,
              )
        if (next !== null && next !== tree) setWorkspaceTree(next)
        if (next !== null) setWorkspaceActiveContext(candidate.contextId)
      }
    }
    const cancelContextDrag = (event: PointerEvent) => {
      const candidate = contextDragCandidate.current
      if (candidate === null || event.pointerId !== candidate.pointerId) return
      clearContextDrag()
    }
    /* Escape lets go without taking: the ghost glides home and the tree
       stands as it stood. */
    const keyCancel = (event: KeyboardEvent) => {
      if (
        event.key === "Escape" &&
        contextDragCandidate.current?.dragging === true
      ) {
        event.preventDefault()
        clearContextDrag()
      }
    }
    window.addEventListener("keydown", keyCancel)
    const stopListening = listenForDrag({
      move: moveContextDrag,
      finish: finishContextDrag,
      cancel: cancelContextDrag,
      blur: clearContextDrag,
    })
    return () => {
      window.removeEventListener("keydown", keyCancel)
      stopListening()
    }
  }, [])

  /* ————— the rehearsal's glide (FLIP) —————
     Consumes the gesture's snapshot after React commits the new shape:
     every region glides from where it stood to where it landed, and every
     card the same, in the one effect and off the one clock. The same
     elements serve the rail, so folders glide down there with the one
     mechanism. A commit with no snapshot — the ordinary case — costs two
     ref checks and nothing else. */
  useLayoutEffect(() => {
    const capturedCards = cardGlideCapture.current
    if (capturedCards !== null) {
      cardGlideCapture.current = null
      /* Every card in the group glides, the dragged one included: the hand
         is carrying the preview, not the card, so the card rides its
         rehearsed slot like any of its neighbours. */
      for (const [element, before] of capturedCards) {
        if (typeof element.animate === "function") glideInto(element, before)
      }
    }
    const captured = glideCapture.current
    if (captured === null) return
    glideCapture.current = null
    for (const element of boardRegions()) {
      const id = element.dataset.contextId
      if (id === undefined || typeof element.animate !== "function") continue
      const before = captured.get(id)
      if (before === undefined) continue
      glideInto(element, before)
    }
  })

  const beginContextDrag = (
    event: ReactPointerEvent<HTMLElement>,
    contextId: string,
  ) => {
    if (
      event.button !== 0 ||
      contextDragCandidate.current !== null ||
      dragCandidate.current !== null
    ) {
      return
    }
    /* Cancelling the pointerdown suppresses the compatibility mouse events,
       so the browser never starts a text selection under the drag — WebKit
       otherwise grows one from the handle into whatever the sweep crosses. */
    event.preventDefault()
    const chip = event.currentTarget.closest<HTMLElement>(
      "[data-workspace-tab-id]",
    )
    if (chip === null) return
    const grabbed = chip.getBoundingClientRect()
    contextDragCandidate.current = {
      pointerId: event.pointerId,
      contextId,
      startX: event.clientX,
      startY: event.clientY,
      chip,
      grabX: event.clientX - grabbed.left,
      grabY: event.clientY - grabbed.top,
      ghost: null,
      dragging: false,
    }
  }

  /* ————— the fold's flight (FLIP) —————
     The morph is the elements themselves moving: on open, every column is
     measured where it stands, the layout folds, and each region plays from
     its column rect to its rail rect while the opened card grows from its
     miniature onto the stage's card; close reverses and lands on the origin
     card. Rects are captured by whoever changes the mode and consumed by one
     layout effect after React commits the other layout — before paint, so
     nothing flashes at its destination first. Reduced motion captures
     nothing and the change is instant. */
  const morphCapture = useRef<{
    readonly regions: ReadonlyMap<string, DOMRect>
    /** Absent when the card itself was not on screen to be measured — the
     *  regions still fly, the card simply has nowhere to fly from. */
    readonly card?: DOMRect
    readonly cardSessionId: string
  } | null>(null)

  const captureMorph = (cardSessionId: string, cardSelector: string) => {
    const board = boardElement.current
    if (
      board === null ||
      reducedMotionIsRequested()
    ) {
      return
    }
    const regions = new Map<string, DOMRect>()
    for (const element of board.querySelectorAll<HTMLElement>(
      ".context-region",
    )) {
      const id = element.dataset.contextId
      if (id !== undefined) regions.set(id, element.getBoundingClientRect())
    }
    const card =
      board.querySelector<HTMLElement>(cardSelector)?.getBoundingClientRect()
    morphCapture.current = {
      regions,
      cardSessionId,
      ...(card === undefined ? {} : { card }),
    }
  }

  const openFocus = (contextId: string, sessionId: string) => {
    /* One attachment key has one owner: a floating window still holding this
       session hands it back before the stage mounts its own panel — the
       window's detach is issued on unmount, ahead of the stage's attach. */
    attachmentWindows.current?.handBack(sessionId)
    if (focus === null) captureMorph(sessionId, boardCardSelector(sessionId))
    placeFocus({ contextId, sessionId })
  }

  /* A region's hand on the stage (§8): its own key opened there — no card
     to fly from, so no morph — and the same fold back everything else uses. */
  const stageFor = (contextId: string): RegionStage => ({
    key:
      focus?.contextId === contextId && focus.desk !== undefined
        ? focus.desk
        : null,
    open: (key) => placeFocus({ contextId, desk: key }),
    close: closeFocus,
  })

  const closeFocus = () => {
    if (focus?.sessionId !== undefined) {
      captureMorph(focus.sessionId, ".stage__terminal")
    }
    placeFocus(null)
  }
  const closeFocusRef = useRef(closeFocus)
  closeFocusRef.current = closeFocus

  /* The phone's walk: where it stands, how back lands one depth up, the
     browser's history mirrored so the hardware back button agrees. */
  const walk = usePhoneWalk({
    phone,
    focusContextId: focus?.contextId ?? null,
    focusSessionId: focus?.sessionId ?? null,
    workspaceActive: workspace.active,
    contextsById,
    focusedContext,
    focusedSession,
    closeFocus,
    openContext: setWorkspaceActiveContext,
  })
  const phoneRoute = walk.route
  const focusedSessionName =
    focusedSession === undefined ? undefined : titleOf(focusedSession)
  /* The staged session's whiteboards, for the bar's press and the screen. */
  const focusedBoards = focusedSession?.conversation?.boards
  const focusedBoardIds = focusedBoards === undefined ? [] : Object.keys(focusedBoards)
  const boardWorkspaceOpen =
    focusedSession?.conversation !== undefined &&
    focusedBoardIds.length > 0 &&
    !preferences.closedBoardSessionIds.has(focusedSession.id)
  const toggleBoardWorkspace = () => {
    if (focusedSession?.conversation === undefined) return
    const sessionId = focusedSession.id
    setBoardStartFailure(undefined)
    if (boardWorkspaceOpen) {
      closeBoardWorkspace(sessionId)
      return
    }
    openBoardWorkspace(sessionId)
    if (focusedBoardIds.length > 0 || startingBoardFor === sessionId) return
    setStartingBoardFor(sessionId)
    startBoard(client, sessionId).done.then(
      () =>
        setStartingBoardFor((standing) =>
          standing === sessionId ? undefined : standing,
        ),
      (error: unknown) => {
        setStartingBoardFor((standing) => (standing === sessionId ? undefined : standing))
        setBoardStartFailure({
          sessionId,
          message:
            error instanceof Error && error.message.length > 0 ? error.message : "refused",
        })
      },
    )
  }

  const focusOpen = focus !== null
  /* Each element's standing flight, so a reversal mid-air cancels it: a
     finished first flight must not clear the inline elevation out from
     under a second still flying. */
  const standingFlights = useRef(new WeakMap<HTMLElement, Animation>())
  /* Every flight in the air, across effect runs: the shell wears
     `board-scroll--flight` while any stand, which is what tells the rail
     and the stage to hold their clipping open (a rail would swallow a
     column flying in from its Board spot; the stage's scroll axis would
     shear the card growing out from under the rail's edge). A Set rather
     than a counter so a flight whose element left the tree — the stage
     card unmounts when a close lands mid-open — can be found and swept. */
  const airborneFlights = useRef(new Set<Animation>())
  useLayoutEffect(() => {
    const pending = morphCapture.current
    morphCapture.current = null
    if (pending === null) return
    const board = boardElement.current
    if (board === null) return
    /* A reversal replaces each element's flight through the WeakMap below,
       but an element that unmounted mid-air (the stage card on close) left
       its flight with no one to land it: sweep those before the new
       flights count. Cancel fires their landing. */
    for (const flight of airborneFlights.current) {
      const target = (flight.effect as KeyframeEffect | null)?.target
      if (!(target instanceof Element) || !target.isConnected) flight.cancel()
    }
    const play = (element: HTMLElement, from: DOMRect, layer: string) => {
      if (typeof element.animate !== "function") return
      standingFlights.current.get(element)?.cancel()
      const to = element.getBoundingClientRect()
      const dx = from.left - to.left
      const dy = from.top - to.top
      if (
        dx === 0 &&
        dy === 0 &&
        from.width === to.width &&
        from.height === to.height
      ) {
        return
      }
      /* Elevated and clipped for the flight only: a region crossing the
         stage must ride above it, and a body mid-resize must not spill. */
      element.style.position = "relative"
      element.style.zIndex = layer
      element.style.overflow = "hidden"
      const flight = element.animate(
        [
          {
            transform: `translate(${dx}px, ${dy}px)`,
            width: `${from.width}px`,
            height: `${from.height}px`,
          },
          {
            transform: "none",
            width: `${to.width}px`,
            height: `${to.height}px`,
          },
        ],
        { duration: 340, easing: FLIGHT_EASING },
      )
      airborneFlights.current.add(flight)
      board.classList.add("board-scroll--flight")
      standingFlights.current.set(element, flight)
      const land = () => {
        /* Every flight lands exactly once (finish or cancel), so it leaves
           the air unconditionally; the inline sweep below stays with the
           element's CURRENT flight only — a cancelled one's landing runs
           after its replacement has already elevated the element. */
        airborneFlights.current.delete(flight)
        if (airborneFlights.current.size === 0) {
          board.classList.remove("board-scroll--flight")
        }
        if (standingFlights.current.get(element) !== flight) return
        standingFlights.current.delete(element)
        element.style.position = ""
        element.style.zIndex = ""
        element.style.overflow = ""
      }
      flight.addEventListener("finish", land)
      flight.addEventListener("cancel", land)
    }
    for (const element of board.querySelectorAll<HTMLElement>(
      ".context-region",
    )) {
      const from = pending.regions.get(element.dataset.contextId ?? "")
      if (from !== undefined) play(element, from, "30")
    }
    if (pending.card !== undefined) {
      /* Open grows the terminal's room out of the miniature — the card you
         open becomes the screen it was standing for; close shrinks it back
         onto the origin card, which is scrolled into reach. */
      const target = board.querySelector<HTMLElement>(
        focusOpen ? ".stage__terminal" : boardCardSelector(pending.cardSessionId),
      )
      if (target !== null) {
        play(target, pending.card, "40")
        if (!focusOpen) target.scrollIntoView({ block: "nearest" })
      }
    }
  }, [focusOpen])

  /* Esc closes the fold — from anywhere except the places Esc already
     belongs: the terminal (a TUI's own key), a dialog or drawer (their own
     close), and the rename form and mail drawer. Those two stop the React
     synthetic event, but React delegates at the root, so the native key
     still reaches this window listener — they are excluded by place, not by
     propagation. */
  useEffect(() => {
    if (!focusOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return
      if (
        event.target instanceof HTMLElement &&
        event.target.closest(
          ".terminal-panel, .dialog-layer, .archived-sessions, " +
            ".session-window, .session-card--editing, " +
            ".session-card__rename-form, .session-card__mail, " +
            /* A streaming chat owns its Esc (abort); at rest the key falls
               through and folds — one press never does both. */
            ".chat-panel[data-running]",
        ) !== null
      ) {
        return
      }
      closeFocusRef.current()
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [focusOpen])

  /* The rail's copy of the staged session wears the selection. The class is
     painted from here because the card is the kit's — the shell knows which
     one is on stage, the kit does not, and a prop for it would put view
     state on the kit's surface. Re-applied every render, before paint, so a
     snapshot redraw rewriting className never flashes the mark off. */
  useLayoutEffect(() => {
    const board = boardElement.current
    if (board === null) return
    for (const marked of board.querySelectorAll(".session-card--staged")) {
      marked.classList.remove("session-card--staged")
    }
    if (focus?.sessionId === undefined) return
    board
      .querySelector(boardCardSelector(focus.sessionId))
      ?.classList.add("session-card--staged")
  })

  /* The overview's scale: small enough that the whole wall — the widest
     Board row included — stands inside the viewport, and the shift that
     centers what is left. scrollWidth/scrollHeight are layout numbers, so a
     scale still standing from the last opening never bends the measure.
     Measured when the wall opens, not continuously: a snapshot redraw
     mid-overview re-running the number would swim under the eye. */
  const [overviewShift, setOverviewShift] = useState(0)
  useLayoutEffect(() => {
    if (!overviewOpen) return
    const board = boardElement.current
    const wall = board?.querySelector<HTMLElement>(".context-board")
    if (board == null || wall == null) return
    const width = wall.scrollWidth || 1
    const height = wall.scrollHeight || 1
    const scale = Math.max(
      0.1,
      Math.min(
        1,
        (board.clientWidth - 48) / width,
        (board.clientHeight - 48) / height,
      ),
    )
    setOverviewScale(scale)
    setOverviewShift(Math.max(0, (board.clientWidth - width * scale) / 2))
  }, [overviewOpen])

  const activateWorkspaceContext = (contextId: string) => {
    const tree = workspaceTreeRef.current
    if (tree === null || !treeTabs(tree).includes(contextId)) return
    const next = activateTab(tree, contextId)
    if (next !== tree) setWorkspaceTree(next)
    setWorkspaceActiveContext(contextId)
  }

  /* The picker stands open for one tile at a time, addressed by path; the
     + it hangs from is kept so the menu can be measured against it. */
  const [picker, setPicker] = useState<{
    path: string
    anchor: HTMLElement
  } | null>(null)
  const pickerTilePath = picker?.path ?? null
  useEffect(() => {
    if (pickerTilePath === null) return
    const dismiss = (event: PointerEvent) => {
      const target =
        event.target instanceof HTMLElement ? event.target : null
      if (
        target?.closest(".workspace-tab-add, .workspace-tab-picker") === null
      ) {
        setPicker(null)
      }
    }
    window.addEventListener("pointerdown", dismiss)
    return () => window.removeEventListener("pointerdown", dismiss)
  }, [pickerTilePath])
  const togglePicker = (path: readonly number[], anchor: HTMLElement) =>
    setPicker((current) =>
      current?.path === path.join(".")
        ? null
        : { path: path.join("."), anchor },
    )
  const addContextToTile = (contextId: string, path: readonly number[]) => {
    setPicker(null)
    const tree = workspaceTreeRef.current
    if (tree === null) return
    const next = placeTab(tree, contextId, path)
    if (next !== null && next !== tree) setWorkspaceTree(next)
    setWorkspaceActiveContext(contextId)
  }
  const closeWorkspaceTab = (contextId: string) => {
    const tree = workspaceTreeRef.current
    if (tree === null) return
    const next = closeTab(tree, contextId)
    setWorkspaceTree(next)
    /* A closed active tab hands the front of its tile to a neighbour; a
       closed inactive tab leaves the standing choice alone. */
    if (workspace.active === contextId) {
      setWorkspaceActiveContext(
        next === null ? null : treeTabs(next)[0] ?? null,
      )
    }
  }

  /* ————— windows of their own —————
     A tab carried past the window's edge (or asked to, from its menu)
     opens as a window showing that context alone; a worker's board the
     same. A context tab leaves the strip while its window stands and
     returns when it closes. Carrying a board out puts its main workspace
     away; the app-bar pen, never a window lifecycle event, opens it again.
     The board remembers every window it carried out, so a quit reopens
     them. The shell's part sits behind the detached-window port; without
     one (a browser tab) nothing is offered. */
  const [tabMenu, setTabMenu] = useState<{
    readonly contextId: string
    readonly anchor: HTMLElement
  } | null>(null)
  const { detachContext, carryBoard } = useOwnWindows({
    active: detached === undefined,
    snapshot,
    allContextIds,
    tabsOf: () => {
      const tree = workspaceTreeRef.current
      return tree === null ? null : treeTabs(tree)
    },
    closeTab: closeWorkspaceTab,
    returnTab: (contextId, held) => {
      const tree = workspaceTreeRef.current
      if (tree === null) {
        setWorkspaceTree({ kind: "tile", tabs: [contextId], active: contextId })
      } else if (!held) {
        const next = placeTab(tree, contextId, firstTilePath(tree))
        if (next !== null) setWorkspaceTree(next)
      }
      setWorkspaceActiveContext(contextId)
    },
  })
  detachContextRef.current = detachContext
  const detachBoard = (
    sessionId: string,
    boardId: string,
    screen: { readonly x: number; readonly y: number },
  ) => {
    void carryBoard({ sessionId, boardId }, screen)
  }
  /* The first placement of an empty workspace: the invite's own picker. */
  const [inviteAnchor, setInviteAnchor] = useState<HTMLElement | null>(null)
  const beginWorkspace = (contextId: string) => {
    setPicker(null)
    setWorkspaceTree({ kind: "tile", tabs: [contextId], active: contextId })
    setWorkspaceActiveContext(contextId)
  }

  /* Search jumps, it never filters: a query lists contexts by name, and
     choosing one brings its tab forward — placing it first when it has
     never been placed. */
  const jumpQuery = boardSearch.trim().toLowerCase()
  const jumpMatches =
    jumpQuery.length === 0
      ? []
      : orderedContexts.filter(
          (context) =>
            context.title.toLowerCase().includes(jumpQuery) ||
            context.id.toLowerCase().includes(jumpQuery),
        )
  const [jumpOpen, setJumpOpen] = useState(false)
  const jumpTo = (contextId: string) => {
    setJumpOpen(false)
    setBoardSearch("")
    const tree = workspaceTreeRef.current
    if (tree === null) {
      beginWorkspace(contextId)
      return
    }
    if (treeTabs(tree).includes(contextId)) {
      activateWorkspaceContext(contextId)
      return
    }
    /* Never placed: land it in the first tile and stand it in front. */
    const next = placeTab(tree, contextId, firstTilePath(tree))
    if (next !== null && next !== tree) setWorkspaceTree(next)
    setWorkspaceActiveContext(contextId)
  }

  /* F9 zooms the one tree out and back. ⌘1..9 and Ctrl+Tab speak only to
     the active tile's own bar — a mux chord never jumps through a sibling
     tile. Surfaces that own keys keep them, exactly like the focus fold. */
  const activeTileTabsKey = activeTileTabs.join("\u0000")
  const activeTileTabId = activeTile?.active ?? null
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      const owned =
        event.target instanceof HTMLElement &&
        event.target.closest(
          ".terminal-panel, input, textarea, select, .dialog-layer, .archived-sessions",
        ) !== null
      if (event.key === "F9") {
        /* The wall reads the whole collection; inside the fold it would be
           a picture of a rail. */
        if (owned || focus !== null) return
        event.preventDefault()
        setOverviewOpen((open) => !open)
        return
      }
      /* ⌘\ folds the rail away and back — only inside the fold, where
         there is a rail to fold. */
      if (
        (event.metaKey || event.ctrlKey) &&
        !event.shiftKey &&
        !event.altKey &&
        event.key === "\\" &&
        focus !== null
      ) {
        event.preventDefault()
        setRailFolded(readBoardPreferences().railFolded !== true)
        return
      }
      if (overviewOpen) {
        if (event.key === "Escape" && !owned) {
          event.preventDefault()
          setOverviewOpen(false)
        }
        return
      }
      if (owned) return
      const ids =
        activeTileTabsKey.length === 0 ? [] : activeTileTabsKey.split("\u0000")
      if (
        (event.metaKey || event.ctrlKey) &&
        !event.shiftKey &&
        !event.altKey &&
        /^[1-9]$/.test(event.key)
      ) {
        const id = ids[Number(event.key) - 1]
        if (id === undefined) return
        event.preventDefault()
        activateWorkspaceContext(id)
        return
      }
      if (event.ctrlKey && event.key === "Tab") {
        if (ids.length === 0) return
        const at = Math.max(0, ids.indexOf(activeTileTabId ?? ""))
        const delta = event.shiftKey ? -1 : 1
        const next = ids[(at + delta + ids.length) % ids.length]
        if (next === undefined) return
        event.preventDefault()
        activateWorkspaceContext(next)
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
    /* activeTileTabsKey stands for the ids it joins. */
  }, [focus, activeTileTabsKey, activeTileTabId, overviewOpen])

  /* A press on the wall closes it and makes that tile current. Capture
     phase with inner pointer-events off means no coordinate remapping is
     needed through the scale. */
  const pressOverviewTile = (event: ReactMouseEvent<HTMLElement>) => {
    event.preventDefault()
    event.stopPropagation()
    const tileElement =
      event.target instanceof HTMLElement
        ? event.target.closest<HTMLElement>("[data-workspace-context-id]")
        : null
    setOverviewOpen(false)
    const contextId = tileElement?.dataset.workspaceContextId
    if (contextId === undefined) return
    activateWorkspaceContext(contextId)
    requestAnimationFrame(() => {
      boardElement.current
        ?.querySelector(
          `.context-region[data-context-id="${escapeSelector(contextId)}"]`,
        )
        ?.scrollIntoView({ block: "nearest" })
    })
  }

  const affordancesFor = (context: TendBoardContext): SessionAffordances => ({
    /* Opening a session is now the fold into focus: the Board becomes the
       rail and the session takes the stage with its live terminal. The
       floating-window machinery remains for the windows that already
       exist, but nothing on the stage opens new ones — collapsing the rail
       is the planned equivalent. */
    takeOver: (session) => {
      if (suppressedSessionOpen.current.delete(session.id)) return
      clearFailure(session.id)
      openFocus(context.id, session.id)
    },
    kill: (session) => {
      clearFailure(session.id)
      void client.sessions
        .kill(session.id)
        .catch((error) => noteFailure(session.id, error))
    },
    revive: (session) => {
      clearFailure(session.id)
      void client.sessions
        .revive(session.id)
        .catch((error) => noteFailure(session.id, error))
    },
    move: (session, contextId) => {
      clearFailure(session.id)
      void client.sessions
        .move(session.id, contextId)
        .catch((error) => noteFailure(session.id, error))
    },
    archive: (session) => {
      clearFailure(session.id)
      void client.sessions
        .archive(session.id)
        .catch((error) => noteFailure(session.id, error))
    },
    /* The rename form prints the refusal inline, so the promise passes
       through untouched rather than landing on the card's failure line. */
    rename: (session, displayName) =>
      client.sessions.rename(session.id, displayName),
    /* Mail's own surfaces print their own refusals inside the drawer, where
       the person is reading and typing, so both promises pass through
       untouched rather than landing on the card's failure line. */
    messages: (session, afterRevision) =>
      client.sessions.messages(session.id, afterRevision),
    send: (session, body) => client.sessions.send(session.id, body),
    onPointerDown: (event, session) =>
      beginSessionDrag(event, session, context.id),
    isDragging: (session) =>
      dragVisual?.sessionId === session.id &&
      dragVisual.sourceContextId === context.id,
    failureFor: (session) => sessionFailures[session.id],
    /* The board companion's way in: the card's boards mark. The desktop
       keeps its boards on the stage beside the chat, so it lends nothing. */
    ...(phone
      ? {
          openBoard: (session: TendBoardSession, boardId: string) => {
            openFocus(context.id, session.id)
            walk.openBoard(boardId, 1)
          },
        }
      : {}),
  })

  const openArchivedSessions = () => {
    const request = ++archivedSessionsRequest.current
    setArchivedSessionsSurface({ phase: "loading", boards: [], sessions: [] })
    void readArchive().then(
      ({ boards, sessions }) => {
        if (archivedSessionsRequest.current !== request) return
        setArchivedCount(boards.length + sessions.length)
        setArchivedSessionsSurface({
          phase: "ready",
          boards,
          sessions: sessions.map((session) => ({
            id: session.id,
            title:
              session.displayName.length > 0
                ? session.displayName
                : session.id,
          })),
        })
      },
      (error) => {
        if (archivedSessionsRequest.current !== request) return
        setArchivedSessionsSurface({
          phase: "failed",
          boards: [],
          sessions: [],
          message:
            error instanceof Error && error.message.length > 0
              ? error.message
              : "Tend could not read the archive. Retry to try again.",
        })
      },
    )
  }

  const restoreArchivedSession = (sessionId: string) => {
    const surface = archivedSessionsSurface
    if (
      surface === null ||
      surface.restoringSessionId !== undefined ||
      surface.restoringBoardKey !== undefined
    ) {
      return
    }
    const request = ++archivedSessionsRequest.current
    setArchivedSessionsSurface({
      ...surface,
      restoringSessionId: sessionId,
    })
    void client.sessions.restore(sessionId).then(
      () => {
        /* The board gains the session only from its later snapshot. This
           drawer is refreshed from the archive, never patched. */
        if (archivedSessionsRequest.current === request) {
          openArchivedSessions()
        }
      },
      (error) => {
        if (archivedSessionsRequest.current !== request) return
        setArchivedSessionsSurface({
          ...surface,
          phase: "failed",
          message:
            error instanceof Error && error.message.length > 0
              ? error.message
              : "Tend could not restore this session. Retry to try again.",
        })
      },
    )
  }

  const restoreArchivedBoard = (sessionId: string, boardId: string) => {
    const surface = archivedSessionsSurface
    if (
      surface === null ||
      surface.restoringSessionId !== undefined ||
      surface.restoringBoardKey !== undefined
    ) {
      return
    }
    const request = ++archivedSessionsRequest.current
    const restoringBoardKey = archivedBoardKey(sessionId, boardId)
    setArchivedSessionsSurface({
      ...surface,
      restoringBoardKey,
    })
    void client.boardArchive.restore(sessionId, boardId).then(
      () => {
        if (archivedSessionsRequest.current === request) {
          openArchivedSessions()
        }
      },
      (error) => {
        if (archivedSessionsRequest.current !== request) return
        setArchivedSessionsSurface({
          ...surface,
          phase: "failed",
          message:
            error instanceof Error && error.message.length > 0
              ? error.message
              : "Tend could not restore this board. Retry to try again.",
        })
      },
    )
  }

  const settingsFromForm = (): TendSettings | null => {
    const form = settingsFormRef.current
    if (form === null || settingsDraft === null) return null
    const data = new FormData(form)
    const appearanceValue = data.get("appearance")
    return {
      appearance: appearanceValue === "dark" ? "dark" : "light",
      contextsDirectory: String(
        data.get("contextsDirectory") ?? settingsDraft.contextsDirectory,
      ),
    }
  }

  const commitSettings = async () => {
    const next = settingsFromForm()
    if (next === null) return
    settingsTouched.current = true
    setSettingsSaveState({ phase: "pending" })
    try {
      await client.updateSettings(next)
      setSettingsSaveState({ phase: "idle" })
    } catch (error) {
      setSettingsSaveState({
        phase: "failed",
        message:
          error instanceof Error
            ? error.message
            : "Tend could not save these settings.",
      })
    }
  }

  const openSettings = () => {
    if (availableSettings === undefined) return
    settingsBaseline.current = availableSettings
    settingsTouched.current = false
    setSettingsSaveState({ phase: "idle" })
    setSettingsDraft(availableSettings)
  }

  const closeSettings = () => {
    settingsBaseline.current = null
    setSettingsSaveState({ phase: "idle" })
    setSettingsDraft(null)
  }

  const cancelSettings = () => {
    const baseline = settingsBaseline.current
    /* Cancel only has something to undo when an autosave landed — an
       untouched dialog closes without a save going out. */
    if (baseline !== null && settingsTouched.current) {
      void client.updateSettings(baseline).finally(() => {
        settingsBaseline.current = null
        setSettingsSaveState({ phase: "idle" })
        setSettingsDraft(null)
      })
      return
    }
    closeSettings()
  }

  const beginWorkspaceDividerDrag = (
    event: ReactPointerEvent<HTMLButtonElement>,
    path: readonly number[],
    index: number,
    direction: "row" | "column",
  ) => {
    if (event.button !== 0) return
    const tree = workspaceTreeRef.current
    if (tree === null) return
    let split: WorkspaceTree = tree
    for (const childIndex of path) {
      if (split.kind !== "split") return
      const child = split.children[childIndex]
      if (child === undefined) return
      split = child.node
    }
    if (
      split.kind !== "split" ||
      split.children[index] === undefined ||
      split.children[index + 1] === undefined
    ) {
      return
    }
    const bounds = event.currentTarget.parentElement?.getBoundingClientRect()
    const across = direction === "row" ? bounds?.width : bounds?.height
    if (across === undefined || across <= 0) return
    const ratios = split.children.reduce((sum, child) => sum + child.ratio, 0)
    const floor = direction === "row" ? TILE_MIN_WIDTH : TILE_MIN_HEIGHT
    const minimumRatio = (floor / across) * ratios
    const start = direction === "row" ? event.clientX : event.clientY
    const pointerId = event.pointerId
    event.preventDefault()
    event.stopPropagation()

    const move = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== pointerId) return
      moveEvent.preventDefault()
      const point = direction === "row" ? moveEvent.clientX : moveEvent.clientY
      const deltaRatio = ((point - start) / across) * ratios
      const next = adjustDivider(
        tree,
        path,
        index,
        deltaRatio,
        minimumRatio,
      )
      if (next !== tree) setWorkspaceTree(next)
    }
    const finish = (finishEvent: PointerEvent) => {
      if (finishEvent.pointerId !== pointerId) return
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", finish)
      window.removeEventListener("pointercancel", finish)
    }
    window.addEventListener("pointermove", move, { passive: false })
    window.addEventListener("pointerup", finish)
    window.addEventListener("pointercancel", finish)
  }

  const renderWorkspaceContext = (
    contextId: string,
    titleActionsHost?: HTMLElement | null,
    /** The phone at depth 1 has no tab row: the region prints its own
     *  title bar, the way it does in the rail. */
    ownHeader?: boolean,
  ): ReactNode => {
    const wholeContext = contextsInCardOrder.get(contextId)
    if (wholeContext === undefined) return null
    const context = contextsById.get(contextId) ?? wholeContext
    /* Width remains earned by the whole context. A stub opened by hand
       stands at ordinary width until its machine returns or it is folded
       again. */
    const earned = columnWidthOf(wholeContext)
    const width =
      earned === "stub" && openedStubIds.has(context.id)
        ? "standard"
        : earned
    return (
      <ContextRegion
        key={context.id}
        context={context}
        addsSessions={!phone}
        wholeContext={wholeContext}
        revision={snapshot?.revision ?? 0}
        index={Math.max(
          0,
          orderedContexts.findIndex((candidate) => candidate.id === context.id),
        )}
        width={width}
        client={client}
        affordances={affordancesFor(context)}
        cardOrder={cardOrders.get(context.id)}
        /* Only the rail folds: a tab holds its region open, whatever the
           person once stacked on the old board. */
        collapsed={
          focus !== null &&
          (width === "stub" || preferences.collapsedContextIds.has(context.id))
        }
        onCollapsedChange={changeContextCollapsed}
        dragVisual={dragVisual}
        dragTargetId={dragTargetId}
        onDragTargetChange={changeDragTarget}
        reloading={reloadingContextIds.has(context.id)}
        reloadTarget={reloadTargets.get(context.id)}
        onReloadPresented={completeReloadPresentation}
        {...(machinePins.get(context.id) === undefined
          ? {}
          : { machinePin: machinePins.get(context.id) })}
        releasing={releasingContextIds.has(context.id)}
        {...(releaseRefusals[context.id] === undefined
          ? {}
          : { releaseRefusal: releaseRefusals[context.id] })}
        onRelease={releaseContext}
        stage={stageFor(context.id)}
        rail={ownHeader ?? focus !== null}
        {...(titleActionsHost === undefined ? {} : { titleActionsHost })}
      />
    )
  }

  /* The slot at the right end of each tile's row that the active region's
     + portals into. One element per tile, kept by the tile's path; the
     callback ref is minted once per path so React never churns it, and a
     changed element re-renders so the portal lands. */
  const titleActionsHosts = useRef(new Map<string, HTMLElement>())
  const titleActionsHostRefs = useRef(
    new Map<string, (element: HTMLElement | null) => void>(),
  )
  const [, hostsChanged] = useState(0)
  const titleActionsHostRef = (pathKey: string) => {
    const known = titleActionsHostRefs.current.get(pathKey)
    if (known !== undefined) return known
    const ref = (element: HTMLElement | null) => {
      const hosts = titleActionsHosts.current
      if ((hosts.get(pathKey) ?? null) === element) return
      if (element === null) hosts.delete(pathKey)
      else hosts.set(pathKey, element)
      hostsChanged((tick) => tick + 1)
    }
    titleActionsHostRefs.current.set(pathKey, ref)
    return ref
  }

  const renderWorkspaceNode = (
    node: WorkspaceTree,
    path: readonly number[] = [],
  ): ReactNode => {
    if (node.kind === "split") {
      return (
        <div
          className={`workspace-split workspace-split--${node.direction}`}
          data-workspace-split-path={path.join(".")}
        >
          {node.children.flatMap((child, index) => [
            <div
              className="workspace-split__child"
              key={`child-${index}`}
              style={{ flexGrow: child.ratio } as CSSProperties}
            >
              {renderWorkspaceNode(child.node, [...path, index])}
            </div>,
            ...(index === node.children.length - 1
              ? []
              : [
                  <button
                    type="button"
                    className="workspace-divider"
                    aria-label={`Resize ${node.direction === "row" ? "columns" : "rows"}`}
                    aria-orientation={
                      node.direction === "row" ? "vertical" : "horizontal"
                    }
                    key={`divider-${index}`}
                    onPointerDown={(event) =>
                      beginWorkspaceDividerDrag(
                        event,
                        path,
                        index,
                        node.direction,
                      )
                    }
                  />,
                ]),
          ])}
        </div>
      )
    }
    const active = node.tabs.includes(node.active) ? node.active : node.tabs[0]!
    const activeContext = contextsInCardOrder.get(active)
    const pathKey = path.join(".")
    const dropHere =
      workspaceDropIndicator !== null &&
      workspaceDropIndicator.path.join(".") === pathKey
        ? workspaceDropIndicator
        : null
    const pickerOpenHere = pickerTilePath === pathKey
    return (
      <section
        className={`workspace-tile${
          path.length === 0 ? " workspace-tile--root" : ""
        }${
          path.every((index) => index === 0)
            ? " workspace-tile--window-origin"
            : ""
        }${dropHere?.kind === "center" ? " workspace-tile--drop-center" : ""}`}
        data-workspace-tile-path={pathKey}
        data-workspace-context-id={active}
      >
        <div
          className="workspace-tile__tabs"
          role="tablist"
          data-tauri-drag-region
        >
          {node.tabs.flatMap((contextId, index) => {
            const context = contextsInCardOrder.get(contextId)
            if (context === undefined) return null
            const fire = attentionToneOf(context)
            return [
              dropHere?.kind === "center" &&
              dropHere.beforeTabId === contextId ? (
                <span
                  className="workspace-drop-caret"
                  aria-hidden="true"
                  key={`caret-${contextId}`}
                />
              ) : null,
              <div
                role="tab"
                aria-selected={contextId === active}
                tabIndex={0}
                className={`workspace-tab${
                  contextId === active ? " workspace-tab--active" : ""
                }${
                  carriedContextId === contextId
                    ? " workspace-tab--lifting"
                    : ""
                }`}
                title={
                  index < 9 ? `${context.title} (⌘${index + 1})` : context.title
                }
                data-workspace-tab-id={contextId}
                key={contextId}
                onClick={() => activateWorkspaceContext(contextId)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault()
                    activateWorkspaceContext(contextId)
                  }
                }}
                onPointerDown={(event) => beginContextDrag(event, contextId)}
                onContextMenu={(event) => {
                  if (detached !== undefined || detachedWindowPort() === null) return
                  event.preventDefault()
                  setTabMenu({ contextId, anchor: event.currentTarget })
                }}
              >
                {fire === undefined ? null : (
                  <span
                    className={`tend-fire tend-fire--${fire}`}
                    aria-hidden="true"
                  />
                )}
                <span className="workspace-tab__title">{context.title}</span>
                <span className="workspace-tab__count">
                  {context.sessions.length}
                </span>
                {detached !== undefined ? null : (
                  <button
                    type="button"
                    className="workspace-tab__close"
                    aria-label={`Close ${context.title}`}
                    title="Close tab"
                    onClick={(event) => {
                      event.stopPropagation()
                      closeWorkspaceTab(contextId)
                    }}
                    onPointerDown={(event) => event.stopPropagation()}
                  >
                    <X size={11} strokeWidth={2.2} aria-hidden="true" />
                  </button>
                )}
              </div>,
            ]
          })}
          {dropHere?.kind === "center" && dropHere.beforeTabId === undefined ? (
            <span className="workspace-drop-caret" aria-hidden="true" />
          ) : null}
          {tabMenu === null || !node.tabs.includes(tabMenu.contextId) ? null : (
            <FloatingMenu
              anchor={tabMenu.anchor}
              className="workspace-tab-picker"
              label={`${contextsInCardOrder.get(tabMenu.contextId)?.title ?? tabMenu.contextId} tab`}
              minWidth={200}
            >
              <button
                type="button"
                role="menuitem"
                className="workspace-tab-picker__item"
                onClick={() => {
                  const { contextId } = tabMenu
                  setTabMenu(null)
                  closeWorkspaceTab(contextId)
                }}
              >
                <X size={13} aria-hidden="true" />
                <span className="workspace-tab-picker__title">Close tab</span>
              </button>
            </FloatingMenu>
          )}
          {/* The windows carried out of this one, marked at the strip's end:
              a press brings each forward. */}
          {path.length === 0
            ? detachedWindows.flatMap((memory) => {
                const { subject } = memory
                /* A context window wears the context's title; a window of
                   boards wears "<board> — <worker>" for one, and counts
                   them beyond that. */
                let title: string | undefined
                if (subject.kind === "context") {
                  title = contextsInCardOrder.get(subject.contextId)?.title
                } else {
                  const sessions = snapshot?.contexts.flatMap((context) => context.sessions) ?? []
                  const first = subject.boards[0]
                  const session = sessions.find((candidate) => candidate.id === first?.sessionId)
                  if (first !== undefined && session !== undefined) {
                    const board = session.conversation?.boards?.[first.boardId]
                    const rest = subject.boards.length - 1
                    title = `${board?.name ?? first.boardId}${rest > 0 ? ` +${rest}` : ""} — ${titleOf(session)}`
                  }
                }
                if (title === undefined) return []
                return [
                  <button
                    type="button"
                    key={`detached-${detachedWindowLabel(subject)}`}
                    className="tend-chip inline-flex h-[30px] cursor-pointer items-center gap-1.5 border-dashed"
                    title={`${title} is in its own window — bring it forward`}
                    aria-label={`${title} in its own window`}
                    onClick={() => {
                      void detachedWindowPort()?.open(subject, memory.frame)
                    }}
                  >
                    <AppWindow size={12} aria-hidden="true" />
                    <span className="workspace-tab__title">{title}</span>
                  </button>,
                ]
              })
            : null}
          {unplacedContexts.length === 0 ? null : (
            <div className="workspace-tab-add">
              {/* A ghost tab: the shape of another tab, drawn dashed — this
                  + makes a tab, and looks like one. */}
              <button
                type="button"
                className="inline-flex h-[30px] w-[34px] flex-none cursor-pointer items-center justify-center rounded-control border border-dashed border-line bg-transparent p-0 text-muted transition-colors hover:text-ink"
                aria-label="Add a context"
                title="Add a context"
                aria-expanded={pickerOpenHere}
                onClick={(event) => togglePicker(path, event.currentTarget)}
              >
                <Plus size={13} strokeWidth={2.2} aria-hidden="true" />
              </button>
              {pickerOpenHere ? null : (
                <span className="workspace-tab-add__badge" aria-hidden="true">
                  {unplacedContexts.length}
                </span>
              )}
            </div>
          )}
          {pickerOpenHere && unplacedContexts.length > 0 ? (
            <FloatingMenu
              anchor={picker!.anchor}
              className="workspace-tab-picker"
              label="Add a context to this tile"
            >
              {unplacedContexts.map((context) => {
                const fire = attentionToneOf(context)
                return (
                  <button
                    type="button"
                    role="menuitem"
                    className="workspace-tab-picker__item"
                    key={context.id}
                    onClick={() => addContextToTile(context.id, path)}
                  >
                    <span className="workspace-tab-picker__title">
                      {fire === undefined ? null : (
                        <span
                          className={`tend-fire tend-fire--${fire}`}
                          aria-hidden="true"
                        />
                      )}
                      {context.title}
                    </span>
                    <span className="workspace-tab__count">
                      {context.sessions.length}
                    </span>
                  </button>
                )
              })}
            </FloatingMenu>
          ) : null}
          {/* The row's right end: what the tab does not say about the active
              region — a version waiting to load, where the context is held,
              and the region's own +, worded. */}
          {activeContext === undefined ? null : (
            <span className="ml-auto inline-flex flex-none items-center gap-2 pl-2">
              {activeContext.pendingVersion === null ? null : (
                <span className="tend-chip tend-chip--warning">outdated</span>
              )}
              {machinePins.get(active) === undefined ? null : (
                <MachinePin
                  pin={machinePins.get(active)!}
                  title={activeContext.title}
                  liveSessions={
                    activeContext.sessions.filter((session) => session.alive)
                      .length
                  }
                  unreachable={isUnreachable(activeContext)}
                  releasing={releasingContextIds.has(active)}
                  {...(releaseRefusals[active] === undefined
                    ? {}
                    : { refusal: releaseRefusals[active] })}
                  onRelease={() => releaseContext(active)}
                />
              )}
              <span
                ref={titleActionsHostRef(pathKey)}
                data-look="worded"
                data-title-actions-for={active}
                className="inline-flex items-center gap-2 empty:hidden"
              />
            </span>
          )}
        </div>
        <div className="workspace-tile__regions">
          {node.tabs.map((contextId) => (
            <div
              className={`workspace-tile__region${
                contextId === active
                  ? " workspace-tile__region--active"
                  : " workspace-tile__region--inactive"
              }`}
              data-workspace-region-id={contextId}
              key={contextId}
            >
              {renderWorkspaceContext(
                contextId,
                contextId === active
                  ? (titleActionsHosts.current.get(pathKey) ?? null)
                  : undefined,
              )}
            </div>
          ))}
        </div>
      </section>
    )
  }

  /* Only an edge split still paints an overlay — the half the tab would
     take. A center drop is spoken by the caret in the bar and the tile's
     own highlight, not a sheet of accent paper over the region. */
  const workspaceDropStyle = (() => {
    const target = workspaceDropIndicator
    if (target === null || target.kind !== "edge") return undefined
    const { left, top, width, height } = target.rect
    return {
      left: target.edge === "right" ? left + width / 2 : left,
      top: target.edge === "bottom" ? top + height / 2 : top,
      width:
        target.edge === "left" || target.edge === "right" ? width / 2 : width,
      height:
        target.edge === "top" || target.edge === "bottom" ? height / 2 : height,
    } as CSSProperties
  })()

  /* The rail's fold is a drawing preference; the fire it would have shown
     is the strongest attention anywhere on the snapshot — a query or a
     fold must not hide an alarm. */
  const railFolded = preferences.railFolded === true
  const railFire = (() => {
    const tones = (snapshot?.contexts ?? []).map(attentionToneOf)
    return tones.includes("critical") ? "critical" : tones.includes("warning") ? "warning" : undefined
  })()

  /* The opened thing at working size, when something is open. One element
     for both readings of a selection — the session still on the snapshot,
     and the one that left it — because the stage prints its own empty
     state. */
  const stage =
    focus === null ? null : focus.desk !== undefined ? (
      focusedContext === undefined ? (
        <section className="stage" aria-label="Stage">
          <p className="stage__empty" role="status">
            This context left Home with its desk. The rail beside is
            still live; Esc returns to Home.
          </p>
        </section>
      ) : (
        <DeskStage
          key={`${focusedContext.id}:${focus.desk}`}
          client={client}
          context={focusedContext}
          contexts={snapshot?.contexts ?? []}
          staged={focus.desk}
          stage={stageFor(focusedContext.id)}
        />
      )
    ) : (
      <Stage
        {...(focusedContext === undefined ? {} : { context: focusedContext })}
        client={client}
        appearance={appearance}
        /* The phone draws a board on a screen of its own; its stage is the
           chat alone. */
        boards={!phone && boardWorkspaceOpen}
        session={focusedSession}
        resolveSession={(id) =>
          snapshot?.contexts
            .flatMap((context) => context.sessions)
            .find((session) => session.id === id)
        }
        contexts={snapshot?.contexts ?? []}
        {...(detachedWindowPort() === null ? {} : { onCarryOutBoard: detachBoard })}
        /* A linked shape's glance opens its session the way the rail does:
           the session's own context is found on the snapshot. */
        onOpenSession={(id) => {
          const home = snapshot?.contexts.find((context) => context.sessions.some((session) => session.id === id))
          if (home !== undefined) openFocus(home.id, id)
        }}
        visible={appVisible}
      />
    )
  /* The stage speaks the same affordances the rail speaks, lent the same
     way a region's interior is lent them. A selection whose context left
     the board keeps the bare stage — there is no region left to lend it
     anything. */
  const stageOnBoard =
    stage === null || focusedContext === undefined ? (
      stage
    ) : (
      <TendViewProvider
        runtime={{
          context: focusedContext,
          titleId: "stage-title",
          affordances: affordancesFor(focusedContext),
          openExternal: openExternalHref,
          dispatch: (action, input) =>
            client.dispatchAction(focusedContext.id, action, input),
        }}
      >
        {stage}
      </TendViewProvider>
    )

  return (
    <div className={`tend-app${windowsOpen ? " tend-app--windows-open" : ""}`}>
      <header
        className="app-bar"
        data-tauri-drag-region
        inert={fullScreenTakeOver ? true : undefined}
      >
        {phone && phoneRoute.depth > 0 ? (
          <Leaf className="brand__mark" aria-hidden="true" />
        ) : (
          <div className="brand" aria-label="Tend" data-tauri-drag-region>
            <Leaf className="brand__mark" aria-hidden="true" />
            <span className="brand__name">Tend</span>
          </div>
        )}
        {/* A window of its own prints what it holds beside the leaf, and the
            one press that folds it back into the board: closing the window
            is what returns the tab. */}
        {detached === undefined ? null : (
          <>
            <span className="app-bar__session" data-tauri-drag-region>
              {contextsById.get(detached.contextId)?.title ?? detached.contextId}
            </span>
            <button
              className="app-bar__back"
              type="button"
              aria-label="Return to the board"
              title="Return to the board"
              onClick={() => void detachedWindowPort()?.closeThis()}
            >
              <AppWindow size={14} aria-hidden="true" />
              <span>Return</span>
            </button>
          </>
        )}
        {phone ? (
          <PhoneAppBar
            route={phoneRoute}
            backLabel={walk.backLabel}
            onBack={walk.back}
            machine={
              phoneRoute.depth === 1 ? machinePins.get(phoneRoute.contextId)?.pinned : undefined
            }
            session={focusedSession}
            sessionName={focusedSessionName}
            desk={focus?.desk}
            boardIds={focusedBoardIds}
            boardName={
              phoneRoute.depth === 3 ? focusedBoards?.[phoneRoute.boardId]?.name : undefined
            }
            hand={phoneFace ?? phoneHand}
            onOpenBoard={(id) => walk.openBoard(id, 2)}
          />
        ) : focus === null ? null : (
          <>
            <button
              className="app-bar__back"
              type="button"
              aria-label="Back to Home"
              title="Back to Home (Esc)"
              onClick={closeFocus}
            >
              <ArrowLeft size={14} aria-hidden="true" />
              <span>Home</span>
            </button>
            {/* The rail folds away so the stage takes the whole width. A
                fire the rail would have shown rides the control while it is
                folded — the fold never hides an alarm (standing law). */}
            <button
              type="button"
              className="icon-button relative"
              aria-label={railFolded ? "Show the rail" : "Hide the rail"}
              title={`${railFolded ? "Show the rail" : "Hide the rail"} (⌘\\)`}
              aria-pressed={railFolded}
              onClick={() => setRailFolded(!railFolded)}
            >
              {railFolded ? (
                <PanelLeftOpen size={14} aria-hidden="true" />
              ) : (
                <PanelLeftClose size={14} aria-hidden="true" />
              )}
              {railFolded && railFire !== undefined ? (
                <span
                  className={`tend-fire tend-fire--${railFire} absolute -top-0.5 -right-0.5`}
                  data-rail-fire={railFire}
                  aria-hidden="true"
                />
              ) : null}
            </button>
            {/* The session's name, small, where a path would print: the
                stage below is all terminal, so the name lives up here
                instead of costing the terminal a line. */}
            {focusedSession === undefined ? null : (
              <span className="app-bar__session" data-tauri-drag-region>
                {focusedSession.displayName.length > 0
                  ? focusedSession.displayName
                  : focusedSession.id}
              </span>
            )}
            {focusedSession?.conversation === undefined ? null : (
              <>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={boardWorkspaceOpen ? "Close board" : "Open board"}
                  title={boardWorkspaceOpen ? "Close board" : "Open board"}
                  aria-pressed={boardWorkspaceOpen}
                  disabled={startingBoardFor === focusedSession.id}
                  onClick={toggleBoardWorkspace}
                >
                  {boardWorkspaceOpen ? (
                    <X size={16} aria-hidden="true" />
                  ) : (
                    <PenTool size={16} aria-hidden="true" />
                  )}
                </button>
                {boardStartFailure?.sessionId !== focusedSession.id ? null : (
                  <span className="app-bar__failure" role="alert">
                    {boardStartFailure.message}
                  </span>
                )}
              </>
            )}
            {/* A desk prints where it is: the context's name, then the key
                it opened — the same small line a session's name takes. */}
            {focus.desk === undefined ? null : (
              <span className="app-bar__session" data-tauri-drag-region>
                {focusedContext?.title ?? focus.contextId} · {focus.desk}
              </span>
            )}
          </>
        )}
        {state.status === "unavailable" ? (
          <div className="connection-issue" role="alert">
            <span className="connection-issue__dot" aria-hidden="true" />
            <span>{state.issue.message}</span>
            {/* Retry re-bootstraps and re-probes, which cannot change which
                binary is on the far end — the same reason the ensure loop
                deliberately stops retrying a skewed daemon. Offering it
                beside a sentence that says to quit and reopen points at the
                one action that will not work. */}
            {state.issue.code === "daemon-build-skew" ? null : (
              <button
                className="quiet-icon-button"
                type="button"
                aria-label="Retry connection"
                title="Retry connection"
                onClick={() => void client.retry()}
              >
                <RotateCcw size={17} aria-hidden="true" />
              </button>
            )}
          </div>
        ) : null}
        {/* Search jumps, it never filters: matches are contexts by name,
            and choosing one stands its tab in front — placing it first if
            it has never been placed. */}
        {phone ? null : (
        <div className="board-search">
          <label className="board-search__field">
            <Search size={16} aria-hidden="true" />
            <input
              type="search"
              aria-label="Search contexts"
              placeholder="Search contexts"
              value={boardSearch}
              onInput={(event) => {
                setBoardSearch(event.currentTarget.value)
                setJumpOpen(true)
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" && jumpMatches[0] !== undefined) {
                  event.preventDefault()
                  jumpTo(jumpMatches[0].id)
                } else if (event.key === "Escape") {
                  setJumpOpen(false)
                  setBoardSearch("")
                  event.currentTarget.blur()
                }
              }}
              onFocus={() => setJumpOpen(true)}
              onBlur={() => setJumpOpen(false)}
            />
          </label>
          {jumpOpen && jumpQuery.length > 0 ? (
            jumpMatches.length === 0 ? null : (
              <div className="board-jump" role="listbox" aria-label="Matching contexts">
                {jumpMatches.slice(0, 8).map((context) => (
                  <button
                    type="button"
                    role="option"
                    aria-selected={false}
                    className="board-jump__item"
                    key={context.id}
                    onPointerDown={(event) => {
                      /* Down, not click: the input's blur would close
                         the menu before a click ever landed. */
                      event.preventDefault()
                      jumpTo(context.id)
                    }}
                  >
                    <span className="board-jump__title">{context.title}</span>
                    <span className="workspace-tab__count">
                      {context.sessions.length}
                    </span>
                  </button>
                ))}
              </div>
            )
          ) : null}
        </div>
        )}
        {/* The phone's bar keeps Home's presses on Home: a context or a
            stage gives the name the room. */}
        {phone && phoneRoute.depth > 0 ? null : (
        <div className="app-bar__actions">
          {/* The phone says which door it came through — the relay, or home. */}
          {phone ? <LinkMark /> : null}
          {phone ? null : (
            <button
              className="icon-button app-bar__action"
              type="button"
              aria-label="Workspace overview"
              aria-pressed={overviewOpen}
              title="Workspace overview (F9)"
              disabled={focus !== null}
              onClick={() => setOverviewOpen((open) => !open)}
            >
              <LayoutGrid size={15} strokeWidth={1.8} aria-hidden="true" />
            </button>
          )}
          {pendingContexts.length === 0 && reloadBatch === null ? null : (
            <button
              ref={reloadButtonRef}
              className="app-bar__reload-action app-bar__action"
              type="button"
              aria-label="Reload all contexts"
              title="Reload all contexts"
              disabled={state.status !== "ready" || reloadBatch !== null}
              onClick={() => {
                if (reloadBatch !== null) return
                setReloadFailure(null)
                setReloadBatch({
                  targets: pendingContexts.map((context) => ({
                    contextId: context.id,
                    expectedFingerprint: context.pendingVersion!.fingerprint,
                  })),
                  restoreFocus: document.activeElement === reloadButtonRef.current,
                })
              }}
            >
              <RotateCcw size={15} strokeWidth={1.8} aria-hidden="true" />
              <span>Reload all contexts</span>
            </button>
          )}
          {reloadFailure === null ? null : (
            <span className="app-bar__failure" role="alert">
              {reloadFailure}
            </span>
          )}
          <button
            ref={archiveButtonRef}
            className="icon-button app-bar__action app-bar__action--badged"
            type="button"
            aria-label="Archive"
            title="Archive"
            disabled={
              state.status !== "ready" ||
              archivedSessionsSurface?.restoringSessionId !== undefined ||
              archivedSessionsSurface?.restoringBoardKey !== undefined
            }
            onClick={openArchivedSessions}
          >
            <Archive size={15} strokeWidth={1.8} aria-hidden="true" />
            {archivedCount === 0 ? null : (
              <span className="app-bar__badge">{archivedCount}</span>
            )}
          </button>
          <button
            className="icon-button app-bar__action"
            type="button"
            aria-label="Settings"
            title="Settings"
            disabled={availableSettings === undefined || settingsDraft !== null}
            onClick={openSettings}
          >
            <Settings size={15} strokeWidth={1.8} aria-hidden="true" />
          </button>
        </div>
        )}
      </header>
      <main
        ref={boardElement}
        className={`board-scroll${
          focus === null ? "" : " board-scroll--focus"
        }${focus === null ? " board-scroll--workspace" : ""}${
          overviewOpen && focus === null ? " board-scroll--overview" : ""
        }`}
        aria-label="Home"
        data-phone-depth={phone ? phoneRoute.depth : undefined}
        inert={fullScreenTakeOver || staleSnapshot ? true : undefined}
        aria-disabled={staleSnapshot || undefined}
        style={
          overviewOpen && focus === null
            ? ({
                "--overview-scale": overviewScale,
                "--overview-shift": `${overviewShift}px`,
              } as CSSProperties)
            : undefined
        }
        onClickCapture={
          staleSnapshot
            ? (event) => {
                event.preventDefault()
                event.stopPropagation()
              }
            : overviewOpen && focus === null
              ? pressOverviewTile
              : undefined
        }
        onPointerDownCapture={
          staleSnapshot
            ? (event) => {
                event.preventDefault()
                event.stopPropagation()
              }
            : undefined
        }
      >
        {snapshot === undefined ? (
          /* The whole-window states stand centered, under the mark, the
             way the empty board does. */
          <div
            className="board-empty"
            role={state.status === "connecting" ? "status" : undefined}
          >
            <Leaf className="brand__mark board-empty__mark" aria-hidden="true" />
            <h2 className="board-empty__title">
              {state.status === "connecting"
                ? "Opening Tend…"
                : "The board could not be loaded."}
            </h2>
          </div>
        ) : focus === null && snapshot.contexts.length === 0 ? (
          <div className="board-empty">
            <h2 className="board-empty__title">No contexts yet.</h2>
            <p className="board-empty__hint">
              A context is a directory in your contexts folder holding a
              tend.context.ts. Write one and it appears here.
            </p>
          </div>
        ) : phone ? (
          <PhoneColumn
            route={phoneRoute}
            tablet={tablet}
            client={client}
            session={focusedSession}
            hand={phoneHand}
            onOwnFace={setPhoneFace}
            contexts={snapshot.contexts}
            orderedContexts={orderedContexts}
            machinePins={machinePins}
            onOpenContext={setWorkspaceActiveContext}
            onOpenSession={openFocus}
            renderContext={(id) => renderWorkspaceContext(id, undefined, true)}
            stage={stageOnBoard}
          />
        ) : focus === null && workspaceTree === null ? (
          /* The empty workspace: nothing placed yet. The invite is the
             picker — take a context and the first tile stands up. */
          <div className="workspace-invite">
            <Leaf className="brand__mark board-empty__mark" aria-hidden="true" />
            <h2 className="board-empty__title">An empty Home.</h2>
            <p className="board-empty__hint">
              Add a context as your first tab, then drag tabs to an edge to
              split the space.
            </p>
            {orderedContexts.length === 0 ? (
              <p className="board-empty__hint">No contexts to add yet.</p>
            ) : (
              <div className="workspace-invite__picker">
                <button
                  type="button"
                  className="workspace-invite__add"
                  aria-expanded={inviteAnchor !== null}
                  onClick={(event) => {
                    const anchor = event.currentTarget
                    setInviteAnchor((open) => (open === null ? anchor : null))
                  }}
                >
                  Add a context
                </button>
                {inviteAnchor === null ? null : (
                  <FloatingMenu
                    anchor={inviteAnchor}
                    className="workspace-tab-picker"
                    label="Add a first context"
                  >
                    {orderedContexts.map((context) => (
                      <button
                        type="button"
                        role="menuitem"
                        className="workspace-tab-picker__item"
                        key={context.id}
                        onClick={() => {
                          setInviteAnchor(null)
                          beginWorkspace(context.id)
                        }}
                      >
                        <span className="workspace-tab-picker__title">
                          {context.title}
                        </span>
                        <span className="workspace-tab__count">
                          {context.sessions.length}
                        </span>
                      </button>
                    ))}
                  </FloatingMenu>
                )}
              </div>
            )}
          </div>
        ) : (
          /* One shell, two states: the workspace whole, or the same region
             elements folded into a rail beside the stage. The regions never
             unmount between the two, which is what the morph flies on. */
          <div className="board-shell" data-rail={focus !== null && railFolded ? "folded" : "shown"}>
            <div
              className="context-board"
              /* Folded, not unmounted: the regions stay so the morph has
                 something to fly on when the rail returns. */
              style={focus !== null && railFolded ? { display: "none" } : undefined}
            >
              {workspaceTree === null ? null : (
                <div className="workspace-tree">
                  {renderWorkspaceNode(workspaceTree)}
                </div>
              )}
            </div>
            {stageOnBoard}
          </div>
        )}
      </main>
      {boardOverflowsRight && focus === null && !overviewOpen ? (
        <div className="board-overflow-edge" aria-hidden="true" />
      ) : null}
      {workspaceDropIndicator?.kind !== "edge" ||
      workspaceDropStyle === undefined ? null : (
        <div
          className="workspace-drop-indicator"
          data-workspace-drop-edge={workspaceDropIndicator.edge}
          style={workspaceDropStyle}
        />
      )}
      <SessionMoveTransitionLayer
        snapshot={snapshot}
        board={boardElement}
        skipSessionIds={draggedSessionMoves}
      />
      <AttachmentWindowManager
        ref={attachmentWindows}
        client={client}
        appearance={appearance}
        appVisible={appVisible}
        snapshot={snapshot}
        onClosed={() => {}}
        onWindowCountChange={(count) => setWindowsOpen(count > 0)}
        onFullScreenChange={setFullScreenTakeOver}
      />
      {archivedSessionsSurface === null ? null : (
        <section
          ref={archivedSessionsRef}
          tabIndex={-1}
          className="archived-sessions"
          role="dialog"
          aria-modal="false"
          aria-label="Archive"
          inert={fullScreenTakeOver ? true : undefined}
        >
          <header className="archived-sessions__header">
            <div>
              <span>History</span>
              <h2>Archive</h2>
            </div>
            <button
              className="quiet-icon-button"
              type="button"
              aria-label="Close archive"
              title="Close archive"
              onClick={() => {
                archivedSessionsRequest.current += 1
                setArchivedSessionsSurface(null)
              }}
            >
              <X size={18} aria-hidden="true" />
            </button>
          </header>
          <div className="archived-sessions__body">
            {archivedSessionsSurface.phase === "loading" ? (
              <p>Reading archive…</p>
            ) : archivedSessionsSurface.phase === "failed" ? (
              <div role="alert">
                <p>{archivedSessionsSurface.message}</p>
                <button
                  className="compact-action"
                  type="button"
                  onClick={openArchivedSessions}
                >
                  <RotateCcw size={14} aria-hidden="true" />
                  Retry
                </button>
              </div>
            ) : archivedSessionsSurface.sessions.length === 0 &&
              archivedSessionsSurface.boards.length === 0 ? (
              <p>Nothing archived.</p>
            ) : (
              <>
                {archivedSessionsSurface.boards.length === 0 ? null : (
                  <div className="archived-sessions__group">
                    <h3>Closed boards</h3>
                    <ul>
                      {archivedSessionsSurface.boards.map((board) => {
                        const boardKey = archivedBoardKey(
                          board.sessionId,
                          board.boardId,
                        )
                        return (
                          <li key={boardKey}>
                            <div>
                              <strong>{board.title}</strong>
                              <small>{board.owner}</small>
                            </div>
                            <button
                              className="compact-action"
                              type="button"
                              aria-label={`Restore board ${board.title}`}
                              disabled={
                                archivedSessionsSurface.restoringSessionId !==
                                  undefined ||
                                archivedSessionsSurface.restoringBoardKey !==
                                  undefined
                              }
                              onClick={() =>
                                restoreArchivedBoard(
                                  board.sessionId,
                                  board.boardId,
                                )
                              }
                            >
                              <RotateCcw size={14} aria-hidden="true" />
                              {archivedSessionsSurface.restoringBoardKey ===
                              boardKey
                                ? "Restoring…"
                                : "Restore"}
                            </button>
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                )}
                {archivedSessionsSurface.sessions.length === 0 ? null : (
                  <div className="archived-sessions__group">
                    <h3>Archived sessions</h3>
                    <ul>
                      {archivedSessionsSurface.sessions.map((session) => (
                        <li key={session.id}>
                          <div>
                            <strong>{session.title}</strong>
                            {session.title === session.id ? null : (
                              <small>{session.id}</small>
                            )}
                          </div>
                          <button
                            className="compact-action"
                            type="button"
                            aria-label={`Restore ${session.title}`}
                            disabled={
                              archivedSessionsSurface.restoringSessionId !==
                                undefined ||
                              archivedSessionsSurface.restoringBoardKey !==
                                undefined
                            }
                            onClick={() =>
                              restoreArchivedSession(session.id)
                            }
                          >
                            <RotateCcw size={14} aria-hidden="true" />
                            {archivedSessionsSurface.restoringSessionId ===
                            session.id
                              ? "Restoring…"
                              : "Restore"}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </>
            )}
          </div>
        </section>
      )}
      {dragVisual === null ? null : (
        <div
          className="session-drag-preview"
          role="status"
          aria-label={`Moving ${dragVisual.title}`}
          style={{
            left: dragVisual.x + 14,
            top: dragVisual.y + 14,
            width: dragVisual.width,
          }}
        >
          {dragVisual.title}
        </div>
      )}
      {/* No separate ghost for a context drag: the tab itself is carried,
          preserving both its visible label and tab semantics. */}
      {settingsDraft === null ? null : (
        <div
          className="dialog-layer dialog-layer--settings"
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              if (settingsSaveState.phase !== "pending") closeSettings()
              return
            }
            if (settingsDialogRef.current !== null) {
              trapTabKey(event, settingsDialogRef.current)
            }
          }}
        >
          <section
            ref={settingsDialogRef}
            tabIndex={-1}
            className="paper-dialog paper-dialog--settings"
            role="dialog"
            aria-modal="true"
            aria-labelledby="settings-title"
          >
            <header className="paper-dialog__header">
              <h2 id="settings-title">Settings</h2>
              <button
                className="quiet-icon-button"
                type="button"
                aria-label="Close Settings"
                title="Close Settings"
                disabled={settingsSaveState.phase === "pending"}
                onClick={closeSettings}
              >
                <X size={20} aria-hidden="true" />
              </button>
            </header>
            {/* Autosave: text fields commit when focus leaves them, everything
                else commits as it is chosen. Nothing here submits. */}
            <form
              ref={settingsFormRef}
              className="settings-form"
              aria-busy={settingsSaveState.phase === "pending"}
              onSubmit={(event) => {
                event.preventDefault()
                void commitSettings()
              }}
              onBlur={() => {
                // One-shot: it only ever suppresses the single blur that
                // Cancel's own pointerdown causes.
                if (settingsCancelling.current) {
                  settingsCancelling.current = false
                  return
                }
                void commitSettings()
              }}
            >
              <div
                className="path-field"
                role="radiogroup"
                aria-label="Appearance"
              >
                <span>Appearance</span>
                <div className="segmented">
                  <label className="segmented__option">
                    <input
                      type="radio"
                      name="appearance"
                      value="light"
                      defaultChecked={settingsDraft.appearance === "light"}
                      onChange={() => void commitSettings()}
                    />
                    <span>Light</span>
                  </label>
                  <label className="segmented__option">
                    <input
                      type="radio"
                      name="appearance"
                      value="dark"
                      defaultChecked={settingsDraft.appearance === "dark"}
                      onChange={() => void commitSettings()}
                    />
                    <span>Dark</span>
                  </label>
                </div>
              </div>
              <div className="settings-column">
                <PathField
                  label="Contexts directory"
                  name="contextsDirectory"
                  defaultValue={settingsDraft.contextsDirectory}
                  disabled={false}
                  suggest={directorySuggestions}
                />
              </div>
              {/* The phone: the daemon's network arm, governed from here
                  (mobile §2). Reads and verbs ride the client's gateway
                  port, never the settings save. */}
              {phone ? null : <PhoneSettings gateway={client.gateway} />}
              {settingsSaveState.phase === "failed" ? (
                <p className="settings-form__error" role="alert">
                  {settingsSaveState.message}
                </p>
              ) : null}
            </form>
            {/* Pinned footer, a sibling of the scrollable form so a tall
                settings body can never push it outside the dialog. */}
            <footer className="paper-dialog__actions">
              <span className="paper-dialog__actions-note" role="status">
                {settingsSaveState.phase === "pending" ? "Saving…" : ""}
              </span>
              <button
                className="paper-button"
                type="button"
                onPointerDown={() => {
                  // Suppress the field blur's autosave: Cancel is about to
                  // restore the values the dialog opened with.
                  settingsCancelling.current = true
                }}
                onClick={() => {
                  settingsCancelling.current = false
                  cancelSettings()
                }}
              >
                Cancel
              </button>
              <button
                className="paper-button paper-button--accent"
                type="button"
                disabled={settingsSaveState.phase === "pending"}
                onClick={closeSettings}
              >
                Done
              </button>
            </footer>
          </section>
        </div>
      )}
    </div>
  )
}
