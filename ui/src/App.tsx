/**
 * The Tend app: the board, whole.
 *
 * One client port in, regions out. A context that stands on a screen owns
 * a region; the region's chrome — title, session count, the frame — is the
 * shell's, and its interior is the default view until custom views land.
 * A failing loop grays the interior from the chrome outside it (§6), which
 * is why the chrome and the interior are separate elements here rather
 * than one component's children.
 *
 * Two screens meet here. The desktop is the Stage 2 shell (`shell/`): the
 * sidebar, the pane tree and every page tab are its own, and this file
 * lends it the regions, the desks and the session bodies to draw. The
 * phone (and the tablet) still walk today's column — its app bar carries
 * the connection truth, its fold opens a session, its drawer reads the
 * archive — until slice 5 ports them.
 *
 * The gesture the cards cannot run alone lives here for both: the drag
 * that moves a session between regions, heard from the window because the
 * pointer leaves the card at once.
 */

import { cx, Loader } from "./kit"
import {
  Archive,
  ChevronDown,
  Leaf,
  RotateCcw,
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
  pruneBoardPreferences,
  setBoardFocus,
  readBoardPreferences,
  rememberAppearance,
  setContextCardOrder,
  setContextCollapsed,
  setWorkspaceActiveContext,
  setWorkspaceTree,
  subscribeBoardPreferences,
} from "./board-preferences"
import { useBoardZoom } from "./use-board-zoom"
import {
  closeTab,
  firstTilePath,
  placeTab,
  treeTabs,
  type WorkspaceTree,
} from "./workspace-layout"
import { Shell, type ShellHandle, type ShellProps } from "./shell/Shell"
import { decodeTab, pageTab, sessionTab } from "./shell/tab-id"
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
  detachedWindowPort,
  TAB_DRAG_SLOP_PX,
  type DetachedSubject,
} from "./own-window"
import { PathField } from "./PathField"
import { selectionBlockOf, sheetSelectionOf } from "./sheet/selection-block"
import { useOwnWindows } from "./use-own-windows"
import { LinkMark, PhoneAppBar, PhoneColumn } from "./PhoneChrome"
import { useScreen } from "./screen"
import { usePhoneWalk } from "./use-phone-walk"
import { DeskStage } from "./DeskStage"
import { handFor } from "./boards/hand"
import { RegionView } from "./RegionView"
import { SessionSurface } from "./session/SessionSurface"
import { Stage } from "./Stage"
import { SessionMoveTransitionLayer } from "./SessionMoveTransitionLayer"
import {
  attentionToneOf,
  DefaultContextView,
  isCriticalFrameKind,
  RegionFrame,
  RegionTitle,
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
  /** The harness only: open ⌘K typed, or paint a drop target. */
  readonly shellInitial?: ShellProps["initial"]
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

/* Nothing is a drag until the pointer has moved this far — a click on a
   card stays a click. */
const DRAG_THRESHOLD_PX = TAB_DRAG_SLOP_PX

/* The one easing every flight and glide in this file plays. */
const FLIGHT_EASING = "cubic-bezier(0.2, 0.7, 0.3, 1)"

const movedPastThreshold = (
  event: PointerEvent,
  origin: { readonly startX: number; readonly startY: number },
): boolean =>
  Math.hypot(event.clientX - origin.startX, event.clientY - origin.startY) >=
  DRAG_THRESHOLD_PX

/* The card drag is heard from the window, because the pointer leaves
   whatever it went down on the moment it moves. */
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

/* A session's card as the phone's column draws it. The morph flies from
   it, lands on it, and the staged mark is painted on it, so all three ask
   for it the same way. */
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
      /* A Stage 2 page tab (no rail) is flush: the shell's ContextPage
         draws the header and the view lays its own plates and rows; the
         region's legacy chrome (padding, border, fold) is the rail's. */
      className={cx(
        rail ? "context-region" : "relative flex min-w-0 flex-1 flex-col",
        rail && width === "wide" && "context-region--wide",
        rail && width === "stub" && "context-region--stub",
        critical && "context-region--error",
        isDropEligible && "context-region--drop-eligible",
        isDropEligible && dragTargetId === context.id && "context-region--drop-target",
        collapsed && "context-region--collapsed",
      )}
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
          className={rail ? "context-region__fold-slot" : "contents"}
          inert={collapsed}
          aria-hidden={collapsed || undefined}
        >
          <div className={rail ? "context-region__fold-body" : "flex min-h-0 flex-1 flex-col"} ref={foldBody}>
            <RegionFrame />
            <div
              className={cx("context-region__interior", failing && "context-region__interior--failing", !rail && "flex min-h-0 flex-1 flex-col")}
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
}

export function TendApp({
  client,
  mainWindowVisibility,
  nativeAppearance,
  directorySuggestions,
  detached,
  shellInitial,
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
  const boardElement = useRef<HTMLDivElement | null>(null)
  /* The shell's hand: the cards' take-over opens a session tab there. */
  const shell = useRef<ShellHandle | null>(null)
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
    /* The desktop's panes remember their own tabs; a stage is the phone's. */
    if (!phone) return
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
    if (state.status !== "ready" || !phone) return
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
  }, [state.status, readArchive, phone])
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
     rehearses) an explicit order for its own region — everything else
     stands as remembered. */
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
  /* Every session by id: a session surface reads its children's facts here. */
  const sessionsById = useMemo(
    () => new Map((snapshot?.contexts ?? []).flatMap((context) => context.sessions.map((session) => [session.id, session] as const))),
    [snapshot],
  )
  const orderedContexts =
    snapshot === undefined
      ? []
      : orderBoardContexts(
          [...contextsInCardOrder.values()],
          frozenContextOrder,
        )

  /* ————— the workspace —————
     The pane tree is the shell's (shell/Shell.tsx); it persists through the
     same preferences slice as before. The app keeps what the phone and the
     windows still read: which context stands current, and which page tabs
     the tree holds. */
  const workspace = preferences.workspace ?? DEFAULT_WORKSPACE
  /* The desktop remembers the focused TAB in `workspace.active`; the phone
     walks contexts, so a typed tab resolves to the context it belongs to. */
  const phoneContextOf = (active: string | null): string | null => {
    if (active === null) return null
    const tabRef = decodeTab(active)
    switch (tabRef.kind) {
      case "page":
      case "desk":
        return tabRef.contextId
      case "session":
      case "terminal":
        return (
          snapshot?.contexts.find((context) =>
            context.sessions.some((session) => session.id === tabRef.sessionId),
          )?.id ?? null
        )
      default:
        return null
    }
  }
  const allContextIds = orderedContexts.map((context) => context.id)
  const contextsById = new Map(
    orderedContexts.map((context) => [context.id, context]),
  )
  const workspaceTabs =
    preferences.workspace?.tree === undefined ? [] : treeTabs(preferences.workspace.tree)
  const detachedWindows = detached === undefined ? preferences.detached ?? [] : []
  const detachedSessionIds = new Set(
    detachedWindows.flatMap((memory) =>
      memory.subject.kind === "boards" ? memory.subject.boards.map((ref) => ref.sessionId) : [],
    ),
  )
  /* A window of its own shows one context's page, and that is the whole
     of it: the remembered tree belongs to the main window. */
  const detachedTile = useMemo<WorkspaceTree | null>(
    () =>
      detached === undefined
        ? null
        : { kind: "tile", tabs: [pageTab(detached.contextId)], active: pageTab(detached.contextId) },
    [detached],
  )
  /* The board's machine pins, by context, so a region asks only for its own. */
  const machinePins = new Map(
    (snapshot?.machinePins ?? []).map((pin) => [pin.contextId, pin]),
  )
  /* The focused session is found by its id first — a move mid-focus follows
     the session to its new context — and only then by the remembered
     context, so a session that left entirely still leaves a stage standing
     where it stood. The card-ordered copy is used, the same object the
     phone's column renders. */
  const focusedContext =
    focus === null
      ? undefined
      : [...contextsInCardOrder.values()].find((context) =>
          context.sessions.some((session) => session.id === focus.sessionId),
        ) ?? contextsInCardOrder.get(focus.contextId)
  const focusedSession = focusedContext?.sessions.find(
    (session) => session.id === focus?.sessionId,
  )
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
    return client.releaseContext(contextId).then(settle, (error: unknown) => {
      settle()
      setReleaseRefusals((current) => ({
        ...current,
        [contextId]:
          error instanceof Error
            ? error.message
            : "The pin could not be released.",
      }))
      throw error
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
    /* The crossing that permutes a region's cards: settled geometry only —
       a card still in flight is ignored until it lands, or the order
       flip-flops under a held pointer — down the one axis cards stack on,
       and only once the pointer has passed the candidate's midpoint in the
       direction of travel. There is no fallback for an unmeasured world:
       without geometry there is no rehearsal to believe, and the drop reads
       the card the hand let go over instead. */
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
    /* One drag at a time: a second pointer would clear the frozen order
       under the first. */
    if (event.button !== 0 || dragCandidate.current !== null) return
    /* No selection may start under the hand. The card's selectable corners
       (mail drawer, rename form) stop propagation before reaching here, so
       they keep their text affordances. */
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

  /* The glide's "before": snapshotted by the gesture just ahead of the
     commits it causes, consumed by one layout effect after React lays the
     new order out. Null means no commit owes an animation — the common
     case, and the whole cost of the effect then. */
  const standingGlides = useRef(new WeakMap<HTMLElement, Animation>())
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
  /* One flight, whatever moved: from where the card stood to where the new
     layout put it, played on the element itself. */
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

  /* ————— the rehearsal's glide (FLIP) —————
     Consumes the gesture's snapshot after React commits the new shape:
     every card glides from where it stood to where it landed, in the one
     effect and off the one clock. A commit with no snapshot — the ordinary
     case — costs two ref checks and nothing else. */
  useLayoutEffect(() => {
    const capturedCards = cardGlideCapture.current
    if (capturedCards === null) return
    cardGlideCapture.current = null
    /* Every card in the group glides, the dragged one included: the hand
       is carrying the preview, not the card, so the card rides its
       rehearsed slot like any of its neighbours. */
    for (const [element, before] of capturedCards) {
      if (typeof element.animate === "function") glideInto(element, before)
    }
  })

  const openFocus = (contextId: string, sessionId: string) => {
    /* One attachment key has one owner: a floating window still holding this
       session hands it back before the stage mounts its own panel — the
       window's detach is issued on unmount, ahead of the stage's attach. */
    attachmentWindows.current?.handBack(sessionId)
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
    workspaceActive: phoneContextOf(workspace.active),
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
  const focusOpen = focus !== null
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

  /* The phone's copy of the staged session wears the selection. The class
     is painted from here because the card is the kit's — the shell knows
     which one is on stage, the kit does not, and a prop for it would put
     view state on the kit's surface. Re-applied every render, before paint,
     so a snapshot redraw rewriting className never flashes the mark off. */
  useLayoutEffect(() => {
    const board = boardElement.current
    if (board === null || !phone) return
    for (const marked of board.querySelectorAll(".session-card--staged")) {
      marked.classList.remove("session-card--staged")
    }
    if (focus?.sessionId === undefined) return
    board
      .querySelector(boardCardSelector(focus.sessionId))
      ?.classList.add("session-card--staged")
  })

  /* ————— windows of their own —————
     A tab carried past the window's edge (or asked to, from its menu)
     opens as a window showing that context alone; a worker's board the
     same. A context tab leaves the strip while its window stands and
     returns when it closes. Carrying a board out puts its main workspace
     away; the session's own board verb, never a window lifecycle event,
     opens it again.
     The board remembers every window it carried out, so a quit reopens
     them. The shell's part sits behind the detached-window port; without
     one (a browser tab) nothing is offered. */
  const closeWorkspaceTab = (contextId: string) => {
    const tree = readBoardPreferences().workspace?.tree
    if (tree === undefined) return
    const next = closeTab(tree, pageTab(contextId))
    setWorkspaceTree(next)
    if (readBoardPreferences().workspace?.active === pageTab(contextId)) {
      setWorkspaceActiveContext(next === null ? null : treeTabs(next)[0] ?? null)
    }
  }
  const { detachContext, carryBoard, bringBack, monitorOf } = useOwnWindows({
    active: detached === undefined,
    snapshot,
    allContextIds,
    /* A board window's linked card opens here, in the focused pane (h4). */
    openSession: (sessionId, how) => shell.current?.openTab(sessionTab(sessionId), how),
    tabsOf: () => {
      const tree = readBoardPreferences().workspace?.tree
      return tree === undefined ? null : treeTabs(tree)
    },
    closeTab: closeWorkspaceTab,
    returnTab: (contextId, held) => {
      const tree = readBoardPreferences().workspace?.tree
      const tab = pageTab(contextId)
      if (tree === undefined) {
        setWorkspaceTree({ kind: "tile", tabs: [tab], active: tab })
      } else if (!held) {
        const next = placeTab(tree, tab, firstTilePath(tree))
        if (next !== null) setWorkspaceTree(next)
      }
      setWorkspaceActiveContext(tab)
    },
  })
  const detachBoard = (
    sessionId: string,
    boardId: string,
    screen: { readonly x: number; readonly y: number },
  ) => {
    void carryBoard({ sessionId, boardId }, screen)
  }
  const affordancesFor = (context: TendBoardContext): SessionAffordances => ({
    /* Opening a session is the desktop's tab in the focused pane, and the
       phone's fold into focus. The floating-window machinery remains for
       the windows that already exist; neither screen opens new ones. */
    takeOver: (session) => {
      if (suppressedSessionOpen.current.delete(session.id)) return
      clearFailure(session.id)
      if (phone) openFocus(context.id, session.id)
      else shell.current?.openTab(sessionTab(session.id))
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

  const renderWorkspaceContext = (
    contextId: string,
    titleActionsHost?: HTMLElement | null,
    /** The phone at depth 1 has no tab row: the region prints its own
     *  title bar, the way it does in the rail. */
    ownHeader?: boolean,
    /** The shell's stage for this page; the phone lends its own. */
    stage?: RegionStage,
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
          phone &&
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
        stage={stage ?? stageFor(context.id)}
        rail={ownHeader ?? false}
        {...(titleActionsHost === undefined ? {} : { titleActionsHost })}
      />
    )
  }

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
        boards={false}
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

  /* The runtime the stage and a desk are lent: the session verbs the
     cards speak, the context's own dispatcher. */
  const runtimeFor = (context: TendBoardContext): TendViewRuntime => ({
    context,
    titleId: "stage-title",
    affordances: affordancesFor(context),
    openExternal: openExternalHref,
    dispatch: (action, input) => client.dispatchAction(context.id, action, input),
  })

  /* ————— desktop: the Stage 2 shell ————— */
  if (!phone) {
    return (
      <div className={`tend-app flex${windowsOpen ? " tend-app--windows-open" : ""}`}>
        {detached === undefined ? null : (
          <div className="flex h-11 flex-none items-center gap-2 border-b border-line bg-paper-deep pl-[10px] pr-1" data-tauri-drag-region>
            <Leaf className="brand__mark" aria-hidden="true" />
            <span className="text-ui font-semibold text-ink" data-tauri-drag-region>
              {contextsById.get(detached.contextId)?.title ?? detached.contextId}
            </span>
            <span className="flex-1" />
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
          </div>
        )}
        <div className="flex min-h-0 min-w-0 flex-1" inert={fullScreenTakeOver ? true : undefined}>
          <Shell
            ref={shell}
            rootRef={boardElement}
            client={client}
            state={state}
            contexts={orderedContexts}
            machinePins={machinePins}
            {...(directorySuggestions === undefined ? {} : { directorySuggestions })}
            reloading={reloadingContextIds}
            onReload={(contextIds) => {
              if (reloadBatch !== null || state.status !== "ready") return
              setReloadFailure(null)
              setReloadBatch({
                targets: contextIds.flatMap((contextId) => {
                  const context = snapshot?.contexts.find((candidate) => candidate.id === contextId)
                  return context?.pendingVersion == null
                    ? []
                    : [{ contextId, expectedFingerprint: context.pendingVersion.fingerprint }]
                }),
              })
            }}
            releasing={releasingContextIds}
            onRelease={releaseContext}
            renderPage={(contextId, host, stage) => renderWorkspaceContext(contextId, host, false, stage)}
            renderDesk={(contextId, key, stage) => {
              const context = contextsInCardOrder.get(contextId)
              return context === undefined ? null : (
                <TendViewProvider runtime={runtimeFor(context)}>
                  <DeskStage
                    key={`${contextId}:${key}`}
                    client={client}
                    context={context}
                    contexts={snapshot?.contexts ?? []}
                    staged={key}
                    stage={stage}
                  />
                </TendViewProvider>
              )
            }}
            renderSession={(session, context, facts) => (
              <TendViewProvider runtime={runtimeFor(context)}>
                <Stage
                  client={client}
                  appearance={appearance}
                  session={session}
                  context={context}
                  boards={facts.boards}
                  sheet={facts.sheet}
                  resolveSession={(id) =>
                    snapshot?.contexts
                      .flatMap((candidate) => candidate.sessions)
                      .find((candidate) => candidate.id === id)
                  }
                  contexts={snapshot?.contexts ?? []}
                  onOpenSession={facts.onOpenSession}
                  {...(detachedWindowPort() === null ? {} : { onCarryOutBoard: detachBoard })}
                  visible={appVisible}
                  renderChat={(chatClassName) => (
                    <SessionSurface
                      key={session.id}
                      client={client}
                      session={session}
                      context={context}
                      sessions={sessionsById}
                      onOpenSession={(id) => facts.onOpenSession(id, "beside")}
                      /* The sheet's selection rides the words (h3, ledger 67). */
                      attach={() => selectionBlockOf(sheetSelectionOf(session.conversation?.boards))}
                      {...(snapshot?.composer === undefined ? {} : { recents: snapshot.composer.recents })}
                      {...(chatClassName === undefined ? {} : { className: chatClassName })}
                    />
                  )}
                />
              </TendViewProvider>
            )}
            {...(detached === undefined && detachedWindowPort() !== null ? { onDetachContext: detachContext } : {})}
            {...(detachedWindowPort() === null ? {} : { onCarryOutBoard: detachBoard })}
            detachedSessionIds={detachedSessionIds}
            onBringBack={bringBack}
            monitorOf={monitorOf}
            {...(detachedTile === null ? {} : { fixed: { tree: detachedTile } })}
            {...(shellInitial === undefined ? {} : { initial: shellInitial })}
          />
        </div>
        {reloadFailure === null ? null : (
          <span className="sr-only" role="alert">
            {reloadFailure}
          </span>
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
      </div>
    )
  }

  /* ————— the phone: today's column, until slice 5 ————— */
  return (
    <div className={`tend-app${windowsOpen ? " tend-app--windows-open" : ""}`}>
      <header
        className="app-bar"
        data-tauri-drag-region
        inert={fullScreenTakeOver ? true : undefined}
      >
        {phoneRoute.depth > 0 ? (
          <Leaf className="brand__mark" aria-hidden="true" />
        ) : (
          <div className="brand" aria-label="Tend" data-tauri-drag-region>
            <Leaf className="brand__mark" aria-hidden="true" />
            <span className="brand__name">Tend</span>
          </div>
        )}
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
        {state.status === "unavailable" ? (
          <div className="connection-issue" role="alert">
            <span className="connection-issue__dot" aria-hidden="true" />
            <span>{state.issue.message}</span>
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
        {phoneRoute.depth > 0 ? null : (
        <div className="app-bar__actions">
          <LinkMark />
          <button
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
        className={`board-scroll${focus === null ? "" : " board-scroll--focus"}`}
        aria-label="Home"
        data-phone-depth={phoneRoute.depth}
        inert={fullScreenTakeOver || staleSnapshot ? true : undefined}
        aria-disabled={staleSnapshot || undefined}
        onClickCapture={
          staleSnapshot
            ? (event) => {
                event.preventDefault()
                event.stopPropagation()
              }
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
          <div
            className="board-empty"
            role={state.status === "connecting" ? "status" : undefined}
          >
            {state.status === "connecting" ? (
              <Loader size="lg" label="Opening Tend…" />
            ) : (
              <Leaf className="brand__mark board-empty__mark" aria-hidden="true" />
            )}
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
        ) : (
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
        )}
      </main>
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
