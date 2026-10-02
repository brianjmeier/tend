import { usePresentedStations } from "../stations/station-presentation"
import { outstandingStationConfiguration } from "./station-configuration"
/**
 * The Tend app: the board, whole.
 *
 * One client port in, regions out. A station that stands on a screen owns
 * a region; the region's chrome — title, session count, the frame — is the
 * shell's, and its interior is the default view until custom views land.
 * A failing loop grays the interior from the chrome outside it (§6), which
 * is why the chrome and the interior are separate elements here rather
 * than one component's children.
 *
 * One screen for every device (h7, ledger 178): the Stage 2 shell
 * (`shell/`) — the sidebar, the pane tree and every page tab are its own,
 * and this file lends it the regions, the desks and the session bodies to
 * draw; the phone and the tablet are the same tree under width rules.
 *
 * The gesture the cards cannot run alone lives here: the drag
 * that moves a session between regions, heard from the window because the
 * pointer leaves the card at once.
 */

import { cx, Toast } from "../../../kit/src/index"
import { TOAST_MS } from "../../../kit/src/overlays"
import { useTimers } from "../../../kit/src/clock"
import { AppWindow, Leaf } from "lucide-react"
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

import { reducedMotionIsRequested } from "../../../kit/src/screen"
import { useResolvedAppearance, type NativeAppearancePort } from "../platform/appearance"
import {
  applyCardOrder,
  rememberedCardOrder,
  reorderedKeys,
} from "../shell/card-order"
import {
  pruneBoardPreferences,
  readBoardPreferences,
  rememberAppearance,
  setStationCardOrder,
  setStationCollapsed,
  setWorkspaceActiveStation,
  setWorkspaceTree,
  subscribeBoardPreferences,
} from "../boards/board-preferences"
import { useBoardZoom } from "../boards/use-board-zoom"
import {
  closeTab,
  firstTilePath,
  placeTab,
  treeTabs,
  type WorkspaceTree,
} from "../boards/workspace-layout"
import { Shell, type ShellHandle, type ShellProps } from "../shell/Shell"
import { pageTab, sessionDeskTab } from "../shell/tab-id"
import {
  columnWidthOf,
  isUnreachable,
  type ColumnWidth,
} from "../boards/board-sizing"
import type {
  TendBoardStation,
  TendBoardMachinePin,
  TendBoardSession,
  TendClientPort,
  TendReloadReceipt,
} from "../../../protocol/src/client"
import type { DirectorySuggestionsPort } from "../platform/directory-suggestions"
import { openExternalHref } from "../platform/external-links"
import { fileLinkHostOf } from "../platform/machine-file-links"
import type { MainWindowVisibilityPort } from "../platform/main-window-visibility"
import {
  detachedWindowPort,
  TAB_DRAG_SLOP_PX,
  type DetachedSubject,
} from "../boards/own-window"
import { selectionBlockOf, sheetSelectionOf } from "../sheet/selection-block"
import { useOwnWindows } from "../shell/use-own-windows"
import { detachedHeadStyle, shellKindOf } from "../shell/window-chrome"
import { DefaultStationView } from "../shell/DefaultStationView"
import { useNow } from "../shell/clock"
import { DeskStage } from "../boards/DeskStage"
import { RegionView, useRegionStart } from "../stations/RegionView"
import { SessionSurface } from "../sessions/SessionSurface"
import { useLeaving } from "../sessions/leaving"
import { Stage } from "../boards/Stage"
import {
  TendViewProvider,
  titleOf,
  type RegionStage,
  type SessionAffordances,
  type TendViewRuntime,
} from "../../../kit/src/index"
import "../../../kit/src/design-system.css"

export interface TendAppProps {
  readonly client: TendClientPort
  readonly mainWindowVisibility?: MainWindowVisibilityPort
  readonly nativeAppearance?: NativeAppearancePort
  readonly directorySuggestions?: DirectorySuggestionsPort
  /** This window shows one station carried out of the main window: its
   *  tile alone, no Home, no other tabs, nothing to add. The main window
   *  passes nothing. */
  readonly detached?: Extract<DetachedSubject, { readonly kind: "station" }>
  /** The harness only: open ⌘K typed, or paint a drop target. */
  readonly shellInitial?: ShellProps["initial"]
}

/* A live card drag freezes (and rehearses) an explicit order; otherwise
   the daemon's own listing order stands. The one contract is
   applyCardOrder's: named ids first, newcomers follow in draw order. */
const orderBoardStations = (
  stations: readonly TendBoardStation[],
  frozenIds: readonly string[] | null,
): readonly TendBoardStation[] =>
  applyCardOrder(
    stations,
    (station) => station.id,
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
  readonly sourceStationId: string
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
  readonly sourceStationId: string
  readonly x: number
  readonly y: number
  readonly width: number
}

/* The containers the kit deals cards into: a region's plain list of cards,
   and the pressed stack a drawn section keeps its own in. A card's
   neighbours for the purpose of sorting are the ones under the nearest of
   these — the shell reads the kit's drawn shapes here the same way the
   morph and the staged mark read its cards. */
const SESSION_GROUP_SELECTOR = ".session-grid, .card-stack__items"

/* A reload receipt and the merged board use independent revision clocks.
 * For a default view, publication is observable when this exact fingerprint
 * is no longer pending (or its station left the board). Custom views speak
 * more directly by presenting the receipt's immutable fingerprint. */
const reloadTargetIsNoLongerPending = (
  station: TendBoardStation | undefined,
  target: TendReloadReceipt,
): boolean =>
  station === undefined ||
  station.pendingVersion?.fingerprint !== target.fingerprint

/**
 * Where a station is held, on the one line a closed region keeps. One
 * machine name when the ledger and the definition agree — a fact, so a
 * chip. When they disagree the name becomes a dropdown holding exactly the
 * two places the daemon can honour: the machine the ledger holds it on
 * (current) and the machine the definition declares; choosing the declared
 * one releases the hold and the next pass moves the station there. A
 * machine still running sessions keeps the control shut — the region's own
 * session count is the reason, so nothing here repeats it.
 */
function StationRegion({
  station,
  addsSessions,
  wholeStation,
  revision,
  index,
  client,
  affordances,
  cardOrder,
  reloading,
  reloadTarget,
  onReloadPresented,
  stage,
  titleActionsHost,
  reloadStations,
  applyStationConfiguration,
}: {
  readonly station: TendBoardStation
  /** Whether the region offers to add a session — the phone lists what
   *  exists and adds nothing, Home's + row having gone by the same ruling. */
  readonly addsSessions: boolean
  readonly wholeStation: TendBoardStation
  readonly revision: number
  readonly index: number
  readonly client: TendClientPort
  readonly affordances?: SessionAffordances
  /** The order this person dragged these cards into, if they have. */
  readonly cardOrder?: readonly string[]
  readonly reloading: boolean
  readonly reloadTarget?: TendReloadReceipt
  readonly onReloadPresented: (stationId: string, fingerprint: string) => void
  /** The region's hand on the stage, lent to its authored view (§8). */
  readonly stage: RegionStage
  /** The page's header lends the slot the region's + and actions portal
   *  into (the StationPage's `data-title-actions-for`). */
  readonly titleActionsHost?: HTMLElement | null
  readonly reloadStations?: (stationIds: readonly string[]) => Promise<void>
  readonly applyStationConfiguration?: (targets: readonly { readonly stationId: string; readonly key: string }[]) => Promise<void>
}) {
  const now = useNow()
  /* The default interior's hand on this station's actions — the same
     dispatcher a custom view receives as props (§8) — with the start
     picker's hands beside it (AG-03), and the stage's hands on its rows. */
  const { dispatch, start } = useRegionStart(station, client)
  const runtime: TendViewRuntime = {
    station,
    titleId: `station-title-${index}`,
    titleActions: titleActionsHost ?? null,
    addsSessions,
    ...(affordances === undefined ? {} : { affordances }),
    ...(cardOrder === undefined ? {} : { cardOrder }),
    /* The board's one door out, installed once by whoever booted the
       renderer. */
    openExternal: openExternalHref,
    dispatch,
    ...(start === undefined ? {} : { start }),
    /* The shell's standing request for this station's intake (⌘K, the
       sidebar's +): the default interior's own start intake takes it
       where the station has no view of its own (AG-03). */
    ...(stage.intakeRequest === undefined ? {} : { intakeRequest: stage.intakeRequest }),
    ...(stage.consumeIntake === undefined ? {} : { consumeIntake: stage.consumeIntake }),
    ...(reloadStations === undefined ? {} : { reloadStations }),
    ...(applyStationConfiguration === undefined ? {} : { applyStationConfiguration }),
    stage,
    /* The shell's one minute clock, so the default interior's ages move on
       an idle board (ledger 210 #11). */
    now,
  }
  /* h8: a failing loop grays the interior; the shell's banner over it says why. */
  const failing = station.frame?.kind === "loop-failing"
  const lastSettled = useRef<string | undefined>(undefined)
  const missedPresentation = useRef({ count: 0, revision: -1 })
  const presentationSettled = useCallback(
    (fingerprint: string) => {
      lastSettled.current = fingerprint
      if (reloadTarget !== undefined && fingerprint === reloadTarget.fingerprint) {
        onReloadPresented(station.id, fingerprint)
      }
    },
    [station.id, onReloadPresented, reloadTarget],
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
    if (settled === undefined || settled === reloadTarget.fingerprint || revision === missed.revision) return
    missedPresentation.current = { count: missed.count + 1, revision }
    if (missedPresentation.current.count >= 2) onReloadPresented(station.id, reloadTarget.fingerprint)
  }, [station.id, onReloadPresented, reloadTarget, revision])
  useEffect(() => {
    if (reloadTarget !== undefined && reloadTargetIsNoLongerPending(station, reloadTarget) && station.view === null) {
      onReloadPresented(station.id, reloadTarget.fingerprint)
    }
  }, [station.id, station.pendingVersion, station.view, onReloadPresented, reloadTarget])
  return (
    <section
      /* A page tab is flush: the shell's StationPage draws the header and
         the view lays its own plates and rows. */
      className="relative flex min-w-0 flex-1 flex-col"
      aria-labelledby={runtime.titleId}
      data-station-id={station.id}
    >
      <TendViewProvider runtime={runtime}>
        {/* The workspace tab names the region; the heading remains for
            assistive tech. */}
        <h2 id={runtime.titleId} className="sr-only">
          {station.title}
        </h2>
        <div
          className={cx("flex min-h-0 flex-1 flex-col", failing && "opacity-[0.55] grayscale")}
          data-region-interior=""
          data-failing={failing || undefined}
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
          {/* A snapshot carrying a view renders the station's own React
              (§8); absent or broken, the kit's default interior stands. */}
          {station.view === null ? (
            <DefaultStationView />
          ) : (
            <RegionView
              station={wholeStation}
              client={client}
              revision={revision}
              titleId={runtime.titleId}
              affordances={affordances}
              cardOrder={cardOrder}
              titleActions={runtime.titleActions ?? null}
              addsSessions={runtime.addsSessions ?? true}
              onPresentationSettled={reloadTarget === undefined ? undefined : presentationSettled}
              stage={stage}
              reloadStations={reloadStations}
              applyStationConfiguration={applyStationConfiguration}
            />
          )}
        </div>
      </TendViewProvider>
    </section>
  )
}

type ReloadBatch = {
  readonly targets: readonly {
    readonly stationId: string
    readonly expectedFingerprint: string
  }[]
  readonly settled?: (error?: unknown) => void
  readonly requestKey?: string
}

export function TendApp({
  client,
  mainWindowVisibility,
  nativeAppearance,
  directorySuggestions,
  detached,
  shellInitial,
}: TendAppProps) {
  const timers = useTimers()
  const now = useNow()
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
  const presentedStations = usePresentedStations(state.snapshot?.stations, client.fetchViewBundle)
  const { stations: shownStations, archiving } = useLeaving(presentedStations)
  const snapshot = useMemo(() => state.snapshot === undefined ? undefined : { ...state.snapshot, stations: shownStations }, [state.snapshot, shownStations])
  /* View presenters load independently of the client stream. Configuration
     application therefore observes this committed presentation reading, not
     only daemon publications. */
  const presentedStationsRef = useRef(presentedStations)
  const presentationSubscribers = useRef(new Set<() => void>())
  presentedStationsRef.current = presentedStations
  useEffect(() => {
    for (const notify of presentationSubscribers.current) notify()
  }, [presentedStations])
  const availableSettings = state.settings
  /* Dark is Tend's default face; light is the choice; System follows the
     OS (resolved to a concrete face by `useResolvedAppearance`). Until the
     shell has answered with the settings document — the source of truth —
     the board stands in the face it last stood in, so a launch opens in
     the person's own ramp instead of flashing dark on the way to it. */
  const appearancePreference =
    availableSettings?.appearance ?? preferences.appearance ?? "dark"
  const appearance = useResolvedAppearance(appearancePreference)
  /* A preference is about something this person is looking at. When the
     board the daemon serves no longer holds a station, whatever was
     remembered about how it was drawn goes with it — keyed on the id set
     itself, so this runs when the board gains or loses a station and not
     on every tick of the ones it kept. */
  const liveStationIds = snapshot?.stations.map((station) => station.id)
  const liveSessionIds = snapshot?.stations.flatMap((station) =>
    station.sessions.map((session) => session.id),
  )
  const livePreferenceKey =
    liveStationIds === undefined
      ? undefined
      : `${liveStationIds.join("\u0000")}\u0001${liveSessionIds?.join("\u0000") ?? ""}`
  useEffect(() => {
    /* The id set is the whole dependency: the ids this effect closes over
       are exactly the ones its key stands for. */
    if (liveStationIds !== undefined) {
      pruneBoardPreferences(liveStationIds, liveSessionIds)
    }
  }, [livePreferenceKey])

  const [appVisible, setAppVisible] = useState(true)
  const [frozenStationOrder, setFrozenStationOrder] = useState<
    readonly string[] | null
  >(null)
  /* The rehearsal a card drag is standing in: the region whose cards are
     being sorted, and the order they stand in on screen this instant. Both
     render paths read it — the shell's own sessions array and the
     `cardOrder` an authored view is lent — so the picture under the hand is
     one picture. */
  const [frozenCardOrder, setFrozenCardOrder] = useState<{
    readonly stationId: string
    readonly ids: readonly string[]
  } | null>(null)
  /* The last refusal a session's affordance met — keyed by session id,
     cleared when the next attempt starts. */
  const [sessionFailures, setSessionFailures] = useState<
    Readonly<Record<string, string>>
  >({})
  /* A release in flight, and the last refusal one met — both keyed by
     station id, the refusal cleared when the next attempt starts. */
  const [releasingStationIds, setReleasingStationIds] = useState<
    ReadonlySet<string>
  >(new Set())
  const [releaseRefusals, setReleaseRefusals] = useState<
    Readonly<Record<string, string>>
  >({})
  /* Stubs this person unstacked by hand. A stub is a station whose machine
     is out of reach with nothing running (F4): it stands closed and slim by
     default, and the fold's own caret is what gives the column back — the
     same handle every stacked station wears, so a stub is never a dead end.
     Held here rather than in the board document on purpose: "the machine is
     unreachable" is a fact about right now, and a preference remembered
     across launches would open a column the next launch has no reason to. */
  const [openedStubIds, setOpenedStubIds] = useState<ReadonlySet<string>>(
    new Set(),
  )
  const changeStationCollapsed = (stationId: string, collapsed: boolean) => {
    setStationCollapsed(stationId, collapsed)
    setOpenedStubIds((current) => {
      if (current.has(stationId) === !collapsed) return current
      const next = new Set(current)
      if (collapsed) next.delete(stationId)
      else next.add(stationId)
      return next
    })
  }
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
  useBoardZoom()
  const [reloadBatch, setReloadBatch] = useState<ReloadBatch | null>(null)
  const [reloadTargets, setReloadTargets] = useState<
    ReadonlyMap<string, TendReloadReceipt>
  >(() => new Map())
  const [reloadFailure, setReloadFailure] = useState<string | null>(null)
  /* h8: a refused verb is a toast with the reason, 4s. A reload the machine
     could not answer (live-observed 2026-09-10: a remote channel drop) used
     to fail into a screen-reader-only line, so the chip stayed "outdated"
     with nothing said. Each new attempt clears the failure first, so the
     same sentence twice is spoken twice. */
  useEffect(() => {
    if (reloadFailure === null) return
    const timer = timers.setTimeout(() => setReloadFailure(null), TOAST_MS)
    return () => timers.clearTimeout(timer)
  }, [reloadFailure, timers])
  const reloadRequesting = useRef(false)
  const configurationRequesting = useRef(false)
  const reloadCancels = useRef(new Set<() => void>())
  const reloadRetries = useRef(new Map<string, ReloadBatch["targets"]>())
  const reloadWaiters = useRef(
    new Map<
      string,
      { readonly receipt: TendReloadReceipt; readonly resolve: () => void }
    >(),
  )

  useEffect(() => {
    void client.start()
  }, [client])

  useEffect(() => {
    document.documentElement.dataset.appearance = appearance
    /* What the board is standing in now is what the next launch opens in. */
    rememberAppearance(appearance)
  }, [appearance])

  /* Keyed on the preference, not the resolved face: leaving an explicit
     face for System must reach the native window even while the face
     System resolves to is, for now, the same one. */
  useEffect(() => {
    nativeAppearance?.apply(appearancePreference)
  }, [appearancePreference, nativeAppearance])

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
    (snapshot?.stations ?? []).map((station) => [
      station.id,
      rememberedCardOrder(
        station.sessions,
        preferences.cardOrders.get(station.id),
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
          frozenCardOrder.stationId,
          frozenCardOrder.ids,
        )
  /* The resolution is written back the moment it says something the
     document does not: a newcomer's tier is decided once, while it is still
     news, and from then on it is just this person's order. The write is
     idempotent — feeding the answer back in answers the same list — so this
     settles after one pass and never chases itself. The rehearsal is
     deliberately not written: a drag is remembered when the hand lets go. */
  const rememberedOrdersKey = [...rememberedOrders]
    .map(([stationId, ids]) => `${stationId}\u0000${ids.join("\u0001")}`)
    .join("\u0002")
  useEffect(() => {
    for (const [stationId, ids] of rememberedOrders) {
      setStationCardOrder(stationId, ids)
    }
  }, [rememberedOrdersKey])
  /* The cards stand in that order — applied once per snapshot, before any
     ordering, filtering or view sees them, so an authored view that maps
     its sessions inherits the order without knowing the preference exists,
     and the region an author receives whole is the very object the shell
     already ordered. Authored views are ordered too: a view is how a
     station draws its sessions, not a claim that the person may not say
     which one sits on top. One that sorts its own rows simply keeps
     sorting them. */
  const stationsInCardOrder = new Map(
    (snapshot?.stations ?? []).map((station) => {
      const sessions = applyCardOrder(
        station.sessions,
        (session) => session.id,
        cardOrders.get(station.id),
      )
      return [
        station.id,
        sessions === station.sessions ? station : { ...station, sessions },
      ]
    }),
  )
  /* The card order each region stands in, mirrored for the window's session
     drag handlers. */
  sessionOrders.current = cardOrders
  /* Every session by id: a session surface reads its children's facts here. */
  const sessionsById = useMemo(
    () => new Map((snapshot?.stations ?? []).flatMap((station) => station.sessions.map((session) => [session.id, session] as const))),
    [snapshot],
  )
  const orderedStations =
    snapshot === undefined
      ? []
      : orderBoardStations(
          [...stationsInCardOrder.values()],
          frozenStationOrder,
        )

  /* ————— the workspace —————
     The pane tree is the shell's (shell/Shell.tsx); it persists through the
     same preferences slice as before. The app keeps what the phone and the
     windows still read: which station stands current, and which page tabs
     the tree holds. */
  const allStationIds = orderedStations.map((station) => station.id)
  const stationsById = new Map(
    orderedStations.map((station) => [station.id, station]),
  )
  const workspaceTabs =
    preferences.workspace?.tree === undefined ? [] : treeTabs(preferences.workspace.tree)
  const detachedWindows = detached === undefined ? preferences.detached ?? [] : []
  const detachedSessionIds = new Set(
    detachedWindows.flatMap((memory) =>
      memory.subject.kind === "boards" ? memory.subject.boards.map((ref) => ref.sessionId) : [],
    ),
  )
  /* A window of its own shows one station's page, and that is the whole
     of it: the remembered tree belongs to the main window. */
  const detachedTile = useMemo<WorkspaceTree | null>(
    () =>
      detached === undefined
        ? null
        : { kind: "tile", tabs: [pageTab(detached.stationId)], active: pageTab(detached.stationId) },
    [detached],
  )
  /* The board's machine pins, by station, so a region asks only for its own. */
  const machinePins = new Map(
    (snapshot?.machinePins ?? []).map((pin) => [pin.stationId, pin]),
  )
  /* The machine a station's file links open on, kept apart from the
     session's canonical machine id: the holder it is pinned to, never the
     machine its definition declares (ledger 298/299). */
  const sshHostOf = (stationId: string): { readonly sshHost?: string } => {
    const host = fileLinkHostOf(machinePins.get(stationId))
    return host === undefined ? {} : { sshHost: host }
  }
  const reloadingStationIds = new Set(
    reloadBatch?.targets.map((target) => target.stationId) ?? [],
  )

  const completeReloadPresentation = useCallback(
    (stationId: string, fingerprint: string) => {
      const waiter = reloadWaiters.current.get(stationId)
      if (
        waiter === undefined ||
        waiter.receipt.fingerprint !== fingerprint
      ) {
        return
      }
      reloadWaiters.current.delete(stationId)
      setReloadTargets((current) => {
        if (!current.has(stationId)) return current
        const next = new Map(current)
        next.delete(stationId)
        return next
      })
      waiter.resolve()
    },
    [],
  )

  const waitForReloadPresentation = useCallback(
    (stationId: string, receipt: TendReloadReceipt) =>
      new Promise<void>((resolve) => {
        reloadWaiters.current.set(stationId, { receipt, resolve })
        setReloadTargets((current) => {
          const next = new Map(current)
          next.set(stationId, receipt)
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
     is no longer pending is safe to settle wherever the station now
     stands. A station still placed keeps presenting its own reload, so
     its acknowledgement waits for the region it belongs to. An unplaced
     station has no pixels to fence: once the daemon has moved past the
     accepted fingerprint, an exact later view may have been coalesced away
     and must not hold every visible station inert forever. */
  useEffect(() => {
    if (snapshot === undefined) return
    const placedStationIds = new Set(workspaceTabs)
    for (const [stationId, target] of reloadTargets) {
      const station = snapshot.stations.find(
        (candidate) => candidate.id === stationId,
      )
      if (!reloadTargetIsNoLongerPending(station, target)) continue
      if (station === undefined) {
        completeReloadPresentation(stationId, target.fingerprint)
        continue
      }
      if (placedStationIds.has(stationId)) continue
      completeReloadPresentation(stationId, target.fingerprint)
    }
  }, [completeReloadPresentation, reloadTargets, snapshot, workspaceTabs])

  /* The click only queues the batch. React first commits every affected
     interior as inert; this effect starts RPC work after that commit. */
  useEffect(() => {
    if (reloadBatch === null) return
    let current = true
    const publication = new AbortController()
    void Promise.all(
      reloadBatch.targets.map(async ({ stationId, expectedFingerprint }) => {
        try {
          const receipt = await client.reloadStation(
            stationId,
            expectedFingerprint,
            publication.signal,
          )
          if (current) {
            await waitForReloadPresentation(stationId, receipt)
          }
          return { stationId, expectedFingerprint, error: null as unknown }
        } catch (error) {
          return { stationId, expectedFingerprint, error }
        }
      }),
    ).then((results) => {
      if (!current) return
      const failures = results.filter((result) => result.error !== null)
      if (reloadBatch.requestKey !== undefined) {
        if (failures.length === 0) reloadRetries.current.delete(reloadBatch.requestKey)
        else reloadRetries.current.set(reloadBatch.requestKey, failures.map(({ stationId, expectedFingerprint }) => ({ stationId, expectedFingerprint })))
      }
      const error = failures[0]?.error ?? null
      setReloadFailure(
        error instanceof Error && error.message.length > 0
          ? error.message
          : typeof error === "string" && error.length > 0
            ? error
            : null,
      )
      reloadBatch.settled?.(error === null ? undefined : error)
      reloadRequesting.current = false
      setReloadBatch(null)
    })
    return () => {
      current = false
      publication.abort()
      // Runs on unmount or when `client` swaps; `reloadBatch` itself only changes when the batch settles
      // (setReloadBatch(null) above), by which point `settled` has already been invoked and this is a no-op.
      reloadBatch.settled?.(new Error("The app closed before the station reload completed."))
    }
  }, [client, reloadBatch, waitForReloadPresentation])

  const requestReload = useCallback((stationIds: readonly string[]): Promise<void> => {
    if (stationIds.length === 0) return Promise.resolve()
    if (reloadRequesting.current) return Promise.reject(new Error("A station reload is already in progress."))
    reloadRequesting.current = true
    const requestKey = [...new Set(stationIds)].sort().join("\u0000")
    return new Promise<void>((resolve, reject) => {
      let done = false
      let unsubscribe: (() => void) | undefined
      let timeout: unknown
      const finish = (error?: unknown) => {
        if (done) return
        done = true
        unsubscribe?.()
        timers.clearTimeout(timeout)
        reloadCancels.current.delete(cancel)
        reloadRequesting.current = false
        if (error === undefined) resolve(); else reject(error)
      }
      const cancel = () => finish(new Error("The app closed before the station reload completed."))
      reloadCancels.current.add(cancel)
      const retry = reloadRetries.current.get(requestKey)
      if (retry !== undefined) {
        const current = client.getState()
        if (current.status !== "ready" || current.snapshot === undefined) return finish(new Error("Tend is disconnected."))
        const targets = retry.map((target) => {
          const station = current.snapshot?.stations.find((candidate) => candidate.id === target.stationId)
          return station?.pendingVersion === null || station === undefined ? target : { stationId: target.stationId, expectedFingerprint: station.pendingVersion.fingerprint }
        })
        setReloadBatch({ targets, settled: finish, requestKey })
        return
      }
      const collect = () => {
        const next = client.getState()
        if (next.status !== "ready" || next.snapshot === undefined) return finish(new Error("Tend is disconnected."))
        const targets = [...new Set(stationIds)].map((stationId) => {
          const station = next.snapshot?.stations.find((candidate) => candidate.id === stationId)
          if (station === undefined) return null
          if (station.frame?.kind === "reload-failing") return null
          return station.pendingVersion === null ? undefined : { stationId, expectedFingerprint: station.pendingVersion.fingerprint }
        })
        if (targets.some((target) => target === null)) return finish(new Error("A requested station is missing or failed to reload."))
        if (targets.some((target) => target === undefined)) return
        /* Discovery owns only the pending-version wait. Once it has one
           target per id, stop it before scheduling the existing batch; a
           later snapshot must not enqueue a competing batch. */
        unsubscribe?.()
        timers.clearTimeout(timeout)
        setReloadFailure(null)
        const accepted = targets as ReloadBatch["targets"]
        reloadRetries.current.set(requestKey, accepted)
        setReloadBatch({ targets: accepted, settled: finish, requestKey })
      }
      timeout = timers.setTimeout(() => finish(new Error("Timed out waiting for stations to be ready to reload.")), 30_000)
      unsubscribe = client.subscribe(collect)
      collect()
    })
  }, [client, timers])

  const reloadStations = useCallback((stationIds: readonly string[]): Promise<void> => {
    if (configurationRequesting.current) {
      return Promise.reject(new Error("A station configuration is already being applied."))
    }
    return requestReload(stationIds)
  }, [requestReload])

  const applyStationConfiguration = useCallback((requested: readonly { readonly stationId: string; readonly key: string }[]): Promise<void> => {
    const targets = new Map<string, string>()
    for (const target of requested) {
      if (typeof target.stationId !== "string" || target.stationId.length === 0 || typeof target.key !== "string" || target.key.length === 0) {
        return Promise.reject(new Error("Each station configuration target needs a station id and a nonempty key."))
      }
      const previous = targets.get(target.stationId)
      if (previous !== undefined && previous !== target.key) {
        return Promise.reject(new Error(`Station ${target.stationId} was requested with conflicting configuration keys.`))
      }
      targets.set(target.stationId, target.key)
    }
    if (targets.size === 0) return Promise.resolve()
    if (configurationRequesting.current || reloadRequesting.current) {
      return Promise.reject(new Error("A station reload is already in progress."))
    }
    configurationRequesting.current = true
    return new Promise<void>((resolve, reject) => {
      let done = false
      let reloading = false
      let unsubscribeClient: (() => void) | undefined
      let timeout: unknown
      const finish = (error?: unknown) => {
        if (done) return
        done = true
        unsubscribeClient?.()
        presentationSubscribers.current.delete(advance)
        timers.clearTimeout(timeout)
        reloadCancels.current.delete(cancel)
        configurationRequesting.current = false
        if (error === undefined) resolve()
        else reject(error)
      }
      const cancel = () => finish(new Error("The app closed before the station configuration completed."))
      const advance = () => {
        if (done || reloading) return
        const current = client.getState()
        if (current.status !== "ready" || current.snapshot === undefined) {
          return finish(new Error("Tend is disconnected while applying station configuration."))
        }
        const outstanding = outstandingStationConfiguration(targets, presentedStationsRef.current)
        const outstandingIds = new Set(outstanding.map(({ stationId }) => stationId))
        for (const stationId of targets.keys()) {
          const station = current.snapshot.stations.find((candidate) => candidate.id === stationId)
          const isOutstanding = outstandingIds.has(stationId)
          if (station === undefined) {
            /* An unmatched target can arrive through normal discovery or
               machine handoff. A matching cached presentation cannot be
               called active without its ready client declaration. */
            if (!isOutstanding) return finish(new Error(`Station ${stationId} is unavailable while applying configuration.`))
            continue
          }
          if (["duplicate-id", "reload-failing"].includes(station.frame?.kind ?? "")) {
            return finish(new Error(`Station ${stationId} failed to load its pending configuration.`))
          }
          if (["station-unavailable", "provisioning", "reconnecting"].includes(station.frame?.kind ?? "")) {
            if (!isOutstanding) return finish(new Error(`Station ${stationId} is unavailable while applying configuration.`))
          }
        }
        if (outstanding.length === 0) return finish()
        const pending: string[] = []
        for (const { stationId } of outstanding) {
          const station = current.snapshot.stations.find((candidate) => candidate.id === stationId)
          if (station === undefined || ["station-unavailable", "provisioning", "reconnecting"].includes(station.frame?.kind ?? "")) continue
          if (station.frame?.kind === "reload-failing" || station.frame?.kind === "duplicate-id") return finish(new Error(`Station ${stationId} failed to load its pending configuration.`))
          if (station.pendingVersion !== null) pending.push(stationId)
        }
        if (pending.length === 0) return
        reloading = true
        void requestReload(pending).then(
          () => {
            reloading = false
            advance()
          },
          (error) => finish(error),
        )
      }
      reloadCancels.current.add(cancel)
      timeout = timers.setTimeout(() => finish(new Error("Timed out waiting for the requested station configuration to become active.")), 30_000)
      presentationSubscribers.current.add(advance)
      unsubscribeClient = client.subscribe(advance)
      advance()
    })
  }, [client, requestReload, timers])

  useEffect(() => () => {
    for (const cancel of reloadCancels.current) cancel()
    reloadCancels.current.clear()
  }, [])

  const releaseStation = (stationId: string) => {
    setReleaseRefusals((current) => {
      if (!Object.hasOwn(current, stationId)) return current
      const { [stationId]: _, ...rest } = current
      return rest
    })
    setReleasingStationIds((current) => new Set(current).add(stationId))
    const settle = () =>
      setReleasingStationIds((current) => {
        const next = new Set(current)
        next.delete(stationId)
        return next
      })
    return client.releaseStation(stationId).then(settle, (error: unknown) => {
      settle()
      setReleaseRefusals((current) => ({
        ...current,
        [stationId]:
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
      setFrozenStationOrder(null)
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
      const ids = sessionOrders.current.get(candidate.sourceStationId) ?? []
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
        sessionOrders.current.get(candidate.sourceStationId) ?? [],
        candidate.sessionId,
        over,
      )
      if (rehearsed === null) return
      captureCardGlide()
      setFrozenCardOrder({
        stationId: candidate.sourceStationId,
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
        sourceStationId: candidate.sourceStationId,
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
      const destinationStationId = releaseElement
        ?.closest<HTMLElement>("[data-station-id]")
        ?.dataset.stationId
      const releaseSnapshot = client.getState().snapshot
      const sourceStation = releaseSnapshot?.stations.find(
        (station) => station.id === candidate.sourceStationId,
      )
      const sourceSession = sourceStation?.sessions.find(
        (session) => session.id === candidate.sessionId,
      )
      /* A drop inside the card's own region is not a move — it is this
         person saying where they want the card to sit. Whether the region
         draws the default interior or its own view makes no difference: a
         view is how a station draws its sessions, not a claim that the
         person may not say which one sits on top. */
      if (
        candidate.dragging &&
        sourceSession !== undefined &&
        destinationStationId === candidate.sourceStationId
      ) {
        /* Letting go keeps exactly the picture on screen: the rehearsed
           order becomes the remembered one, the same way a column drag
           keeps its rehearsal. Where nothing could be rehearsed — a world
           with no measured geometry — the card the hand let go over is the
           placement, which is how a drop always read. */
        const standing =
          sessionOrders.current.get(candidate.sourceStationId) ?? []
        const targetSessionId = releaseElement
          ?.closest<HTMLElement>("[data-session-id]")
          ?.dataset.sessionId
        const landed = candidate.measured
          ? standing
          : targetSessionId === undefined
            ? null
            : reorderedKeys(standing, candidate.sessionId, targetSessionId)
        if (landed !== null) {
          setStationCardOrder(candidate.sourceStationId, landed)
        }
      }
      /* Any other region is the move; the same-region drop above already
         answered for its own, and this find excludes it. */
      const destination =
        candidate.dragging && sourceSession !== undefined
          ? releaseSnapshot?.stations.find(
              (station) =>
                station.id === destinationStationId &&
                station.id !== candidate.sourceStationId,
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
    stationId: string,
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
      sourceStationId: stationId,
      startX: event.clientX,
      startY: event.clientY,
      width: Math.min(560, Math.max(240, bounds.width)),
      dragging: false,
      measured: false,
    }
    sessionDragRegion.current = event.currentTarget.closest<HTMLElement>(
      "[data-station-id]",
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
      stationId,
      ids: cardOrders.get(stationId) ?? [],
    })
    setFrozenStationOrder(orderedStations.map((station) => station.id))
  }

  const changeDragTarget = (pointerId: number, stationId: string | null) => {
    if (dragCandidate.current?.pointerId === pointerId) {
      setDragTargetId(stationId)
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

  /* ————— windows of their own —————
     A tab carried past the window's edge (or asked to, from its menu)
     opens as a window showing that station alone; a worker's board the
     same. A station tab leaves the strip while its window stands and
     returns when it closes. Carrying a board out puts its main workspace
     away; the session's own board verb, never a window lifecycle event,
     opens it again.
     The board remembers every window it carried out, so a quit reopens
     them. The shell's part sits behind the detached-window port; without
     one (a browser tab) nothing is offered. */
  const closeWorkspaceTab = (stationId: string) => {
    const tree = readBoardPreferences().workspace?.tree
    if (tree === undefined) return
    const next = closeTab(tree, pageTab(stationId))
    setWorkspaceTree(next)
    if (readBoardPreferences().workspace?.active === pageTab(stationId)) {
      setWorkspaceActiveStation(next === null ? null : treeTabs(next)[0] ?? null)
    }
  }
  const { detachStation, carryBoard, bringBack, monitorOf } = useOwnWindows({
    active: detached === undefined,
    snapshot,
    allStationIds,
    /* A board window's linked card opens here, in the focused pane (h4) —
       on the session's own desk, like every other way in (DK-09). */
    openSession: (sessionId, how) => {
      const owner = snapshot?.stations.find((station) => station.sessions.some((session) => session.id === sessionId))
      if (owner !== undefined) shell.current?.openTab(sessionDeskTab(owner.id, sessionId), how)
    },
    tabsOf: () => {
      const tree = readBoardPreferences().workspace?.tree
      return tree === undefined ? null : treeTabs(tree)
    },
    closeTab: closeWorkspaceTab,
    returnTab: (stationId, held) => {
      const tree = readBoardPreferences().workspace?.tree
      const tab = pageTab(stationId)
      if (tree === undefined) {
        setWorkspaceTree({ kind: "tile", tabs: [tab], active: tab })
      } else if (!held) {
        const next = placeTab(tree, tab, firstTilePath(tree))
        if (next !== null) setWorkspaceTree(next)
      }
      setWorkspaceActiveStation(tab)
    },
  })
  const detachBoard = (
    sessionId: string,
    boardId: string,
    screen: { readonly x: number; readonly y: number },
  ) => {
    void carryBoard({ sessionId, boardId }, screen)
  }
  const affordancesFor = (station: TendBoardStation): SessionAffordances => ({
    /* Opening a session is the desktop's tab in the focused pane, and the
       phone's fold into focus. The floating-window machinery remains for
       the windows that already exist; neither screen opens new ones. */
    takeOver: (session) => {
      if (suppressedSessionOpen.current.delete(session.id)) return
      clearFailure(session.id)
      shell.current?.openTab(sessionDeskTab(station.id, session.id))
    },
    revive: (session) => {
      clearFailure(session.id)
      void client.sessions
        .revive(session.id)
        .catch((error) => noteFailure(session.id, error))
    },
    move: (session, stationId) => {
      clearFailure(session.id)
      void client.sessions
        .move(session.id, stationId)
        .catch((error) => noteFailure(session.id, error))
    },
    archive: (session) => {
      clearFailure(session.id)
      const answer = client.sessions.archive(session.id)
      archiving([session.id], answer)
      void answer.catch((error) => noteFailure(session.id, error))
    },
    archiving,
    /* The rename form prints the refusal inline, so the promise passes
       through untouched rather than landing on the card's failure line. */
    rename: (session, displayName) =>
      client.sessions.rename(session.id, { displayName }),
    /* Mail's own surfaces print their own refusals inside the drawer, where
       the person is reading and typing, so both promises pass through
       untouched rather than landing on the card's failure line. */
    messages: (session, afterRevision) =>
      client.sessions.messages(session.id, afterRevision),
    send: (session, body, delivery) => client.sessions.send(session.id, body, delivery),
    onPointerDown: (event, session) =>
      beginSessionDrag(event, session, station.id),
    isDragging: (session) =>
      dragVisual?.sessionId === session.id &&
      dragVisual.sourceStationId === station.id,
    failureFor: (session) => sessionFailures[session.id],
  })

  const renderWorkspaceStation = (
    stationId: string,
    titleActionsHost: HTMLElement | null,
    /** The shell's stage for this page. */
    stage: RegionStage,
  ): ReactNode => {
    const wholeStation = stationsInCardOrder.get(stationId)
    if (wholeStation === undefined) return null
    const station = stationsById.get(stationId) ?? wholeStation
    /* Width remains earned by the whole station. A stub opened by hand
       stands at ordinary width until its machine returns or it is folded
       again. */
    const earned = columnWidthOf(wholeStation)
    const width =
      earned === "stub" && openedStubIds.has(station.id)
        ? "standard"
        : earned
    return (
      <StationRegion
        key={station.id}
        station={station}
        addsSessions
        wholeStation={wholeStation}
        revision={snapshot?.revision ?? 0}
        index={Math.max(
          0,
          orderedStations.findIndex((candidate) => candidate.id === station.id),
        )}
        client={client}
        affordances={affordancesFor(station)}
        cardOrder={cardOrders.get(station.id)}
        reloading={reloadingStationIds.has(station.id)}
        reloadTarget={reloadTargets.get(station.id)}
        onReloadPresented={completeReloadPresentation}
        stage={stage}
        titleActionsHost={titleActionsHost}
        reloadStations={reloadStations}
        applyStationConfiguration={applyStationConfiguration}
      />
    )
  }

  /* The runtime the stage and a desk are lent: the session verbs the
     cards speak, the station's own dispatcher. */
  const runtimeFor = (station: TendBoardStation): TendViewRuntime => ({
    station,
    titleId: "stage-title",
    affordances: affordancesFor(station),
    openExternal: openExternalHref,
    dispatch: (action, input) => client.dispatchAction(station.id, action, input),
    reloadStations,
    applyStationConfiguration,
    now,
  })

  return (
    <div className="flex h-[var(--phone-layout-height,100vh)] min-h-[var(--phone-layout-min-height,0px)] overflow-hidden" data-app="">
      {detached === undefined ? null : (
        <div
          className="flex flex-none items-center gap-2 border-b border-line bg-paper-deep pr-1"
          style={detachedHeadStyle(shellKindOf(), preferences.zoom ?? 1, 10)}
          data-tauri-drag-region
        >
          <Leaf className="size-[27px] flex-none stroke-[1.7]" aria-hidden="true" />
          <span className="text-ui font-semibold text-ink" data-tauri-drag-region>
            {stationsById.get(detached.stationId)?.title ?? detached.stationId}
          </span>
          <span className="flex-1" />
          <button
            className="inline-flex cursor-pointer items-center gap-[6px] rounded-press border border-line bg-transparent px-3 py-1 font-mono text-fact text-accent"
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
      <div className="flex min-h-0 min-w-0 flex-1">
        <Shell
          ref={shell}
          rootRef={boardElement}
          client={client}
          state={state}
          stations={orderedStations}
          machinePins={machinePins}
          {...(directorySuggestions === undefined ? {} : { directorySuggestions })}
          reloading={reloadingStationIds}
          onReload={(stationIds) => {
            if (reloadRequesting.current || configurationRequesting.current || state.status !== "ready") return
            reloadRequesting.current = true
            setReloadFailure(null)
            setReloadBatch({
              targets: stationIds.flatMap((stationId) => {
                const station = snapshot?.stations.find((candidate) => candidate.id === stationId)
                return station?.pendingVersion == null
                  ? []
                  : [{ stationId, expectedFingerprint: station.pendingVersion.fingerprint }]
              }),
            })
          }}
          releasing={releasingStationIds}
          onRelease={releaseStation}
          archiving={archiving}
          renderPage={renderWorkspaceStation}
          renderDesk={(stationId, key, stage, active, furniture) => {
            const station = stationsInCardOrder.get(stationId)
            return station === undefined ? null : (
              <TendViewProvider runtime={runtimeFor(station)}>
                <DeskStage
                  key={`${stationId}:${key}`}
                  client={client}
                  station={station}
                  stations={snapshot?.stations ?? []}
                  machinePins={machinePins}
                  staged={key}
                  stage={stage}
                  active={active}
                  {...furniture}
                  {...(snapshot?.composer === undefined ? {} : { recents: snapshot.composer.recents })}
                />
              </TendViewProvider>
            )
          }}
          renderSession={(session, station, facts) => (
            <TendViewProvider runtime={runtimeFor(station)}>
              <Stage
                client={client}
                appearance={appearance}
                session={session}
                station={station}
                boards={facts.boards}
                sheet={facts.sheet}
                resolveSession={(id) =>
                  snapshot?.stations
                    .flatMap((candidate) => candidate.sessions)
                    .find((candidate) => candidate.id === id)
                }
                stations={snapshot?.stations ?? []}
                onOpenSession={facts.onOpenSession}
                onTerminalState={facts.onTerminalState}
                {...(detachedWindowPort() === null ? {} : { onCarryOutBoard: detachBoard })}
                visible={appVisible}
                renderChat={(chatClassName, drawer) => (
                  <SessionSurface
                    key={session.id}
                    client={client}
                    session={session}
                    station={station}
                    active={facts.active}
                    {...sshHostOf(station.id)}
                    sessions={sessionsById}
                    onOpenSession={facts.onOpenSession}
                    onDragSession={facts.onDragSession}
                    {...(facts.sheet.openSessionIds === undefined ? {} : { openSessionIds: facts.sheet.openSessionIds })}
                    {...(drawer === undefined ? {} : { drawer })}
                    /* The sheet's selection rides the words (h3, ledger 67). */
                    attach={() => selectionBlockOf(sheetSelectionOf(session.conversation?.boards))}
                    {...(snapshot?.composer === undefined ? {} : { recents: snapshot.composer.recents })}
                    {...(chatClassName === undefined ? {} : { className: chatClassName })}
                  />
                )}
              />
            </TendViewProvider>
          )}
          {...(detached === undefined && detachedWindowPort() !== null ? { onDetachStation: detachStation } : {})}
          {...(detachedWindowPort() === null ? {} : { onCarryOutBoard: detachBoard })}
          detachedSessionIds={detachedSessionIds}
          onBringBack={bringBack}
          monitorOf={monitorOf}
          {...(detachedTile === null ? {} : { fixed: { tree: detachedTile } })}
          {...(shellInitial === undefined ? {} : { initial: shellInitial })}
        />
      </div>
      {reloadFailure === null ? null : <Toast key={reloadFailure} standsMs={TOAST_MS}>{reloadFailure}</Toast>}
      {dragVisual === null ? null : (
        <div
          className="pointer-events-none fixed z-[var(--z-drag)] flex min-h-16 max-w-[min(560px,calc(100vw-32px))] -rotate-[0.35deg] select-none items-center rounded-card border border-accent bg-surface px-[18px] py-3 font-mono text-touch text-ink shadow-pop"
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
