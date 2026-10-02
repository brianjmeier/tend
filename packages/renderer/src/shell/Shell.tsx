/**
 * The Stage 2 shell (h2): the sidebar beside a tree of panes, ⌘K, the
 * keys, the drag that splits. One component owns the tree's edits and
 * every verb; the pure laws are in `workspace-layout.ts`, `tab-id.ts`,
 * `keys.ts`, `sidebar-model.ts`, `palette-index.ts`, `drag-target.ts`,
 * `menus.ts`; the pieces are the kit's. The tree persists through
 * `board-preferences.ts` like today's, the focused pane being the pane
 * that holds `workspace.active`.
 *
 * What the app lends: how a station page, a desk and a session body are
 * drawn (today's RegionView, DeskStage and Stage — slices 2–4 port them),
 * the reload and release verbs it already runs, and the window ports.
 */

import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type Ref,
  type RefObject,
} from "react"

import {
  closeBoardWorkspace,
  openBoardWorkspace,
  readBoardPreferences,
  setStationCollapsed,
  setHomeLayout,
  setRailFolded,
  setWorkspaceActiveStation,
  setWorkspaceTree,
  setSidebarWidth,
  setStationOrder,
  subscribeBoardPreferences,
} from "../boards/board-preferences"
import { startBoard } from "../boards/board-commands"
import { useViewFailures } from "../stations/view-failures"
import type {
  TendBoardStation,
  TendBoardMachinePin,
  TendBoardSession,
  TendClientPort,
  TendClientState,
  TendStation,
} from "../../../protocol/src/client"
import type { WireSessionRef } from "../../../protocol/src/wire-vocabulary"
import type { DirectorySuggestionsPort } from "../platform/directory-suggestions"
import type { LifeState } from "../../../kit/src/index"
import { TOAST_MS } from "../../../kit/src/overlays"
import { openExternalHref } from "../platform/external-links"
import {
  Banner,
  Confirm,
  cx,
  EmptyState,
  FOCUS_RING,
  Icon,
  IconButton,
  Kbd,
  Menu,
  PageHeader,
  Press,
  StateDot,
  Suggestion,
  Toast,
  type MenuEntry,
  type MenuItem,
  type PaneNav,
  type RefChip,
} from "../../../kit/src/index"
import { useScreen } from "../../../kit/src/screen"
import { useTimers } from "../../../kit/src/clock"
import { Opening } from "./Opening"
import type { BoardShape } from "../../../boards/src/board-geometry"
import { linkChipOf } from "../sheet/link-open"
import type { SheetFacts } from "../boards/Stage"
import type { CommandCenterMode, IntakePrefill, IntakeRequest, RegionOpenRequest, RegionStage, SessionOpening } from "../../../kit/src/index"
import {
  activateTab,
  adjustDivider,
  closeOtherTabs,
  closeTabsRightOf,
  closeTab as closeTreeTab,
  closeTile,
  equalizeSplit,
  firstTilePath,
  neighbourTab,
  placeTab,
  pruneDeparted,
  replaceActiveTab,
  revisitTab,
  samePath,
  splitTileWith,
  tileAtPath,
  tilePathContaining,
  tilePaths,
  treeTabs,
  visitTab,
  withHistory,
  type SplitEdge,
  type WorkspaceTile,
  type WorkspaceTree,
} from "../boards/workspace-layout"
import { ArchivePage } from "./ArchivePage"
import { HomePage } from "./HomePage"
import { CommandPalette } from "./CommandPalette"
import { StationCommandCenter } from "./StationCommandCenter"
import { StationPage, restingSessionsOf } from "./StationPage"
import { splitWord, washRectOf, type DropTarget } from "./drag-target"
import { PEEK_DWELL_MS, PEEK_GRACE_MS, peekMoveAt, peekRestFor, type PeekRests } from "./rail-peek"
import { escapesOwnedSurface, ownsLetters, shellCommandOf, type ShellCommand } from "./keys"
import { closingVerbs, contextMenuItems, runSessionVerb, sessionMenuItems, tabCloseVerbs, type SessionMenuFacts, type SessionMenuVerbs, type TabCloseFacts, type TabCloseVerbId } from "./menus"
import { builderStationIdOn, DOCS_HREF, paletteSections, type PaletteEntry } from "./palette-index"
import { PaneTree, type PaneTreeHandlers, type TabFacts } from "./PaneTree"
import { shortMachine } from "../sessions/names"
import { childrenIndexOf } from "../sessions/subagents"
import type { Archiving } from "../sessions/leaving"
import { listedStations } from "../../../protocol/src/listed-sessions"
import { back as historyBack, backTarget, EMPTY_HISTORY, forward as historyForward, forwardTarget, visit as historyVisit } from "./history"
import { SessionPane } from "./SessionPane"
import { RenameSessionDialog } from "./RenameSessionDialog"
import { SettingsPage, isSettingsSection, machineRows, settingsSectionLabel, type SettingsSection } from "./SettingsPage"
import { Sidebar, SIDEBAR_MAX, SIDEBAR_MIN, SIDEBAR_WIDTH } from "./Sidebar"
import { stationOf } from "./station-of"
import { dismissNotice, INFO_NOTICE_MS, readNoticeMemory, settleNotices, writeNoticeMemory, type NoticeState } from "./station-notices"
import type { StationNotice } from "../../../protocol/src/presentation"
import { railWidthOf, shellKindOf, windowInsetOf } from "./window-chrome"
import { useNow } from "./clock"
import { PHONE_SIDEBAR_ROW_BUDGET, stationIcon, primaryActionOf, sessionState, sidebarSections, type SidebarRowModel } from "./sidebar-model"
import {
  ARCHIVE_TAB,
  decodeTab,
  deskTab,
  emptyTab,
  HOME_TAB,
  pageTab,
  sessionDeskTab,
  sessionOfTab,
  sessionTab,
  SETTINGS_TAB,
  settingsTab,
  tabIsLive,
} from "./tab-id"
import { sessionOfKey } from "../../../kit/src/session-key"
import { useArchive } from "./use-archive"
import { useDismiss } from "./use-dismiss"
import { usePaneDrag } from "./use-pane-drag"

/** The app's hand on the shell: a card's take-over opens a tab here. */
export type ShellHandle = {
  readonly openTab: (tabId: string, how?: "replace" | "tab" | "beside") => void
}

export type ShellProps = {
  readonly ref?: Ref<ShellHandle>
  readonly client: TendClientPort
  readonly state: TendClientState
  /** The snapshot's stations, in the board's order, cards in this person's order. */
  readonly stations: readonly TendBoardStation[]
  readonly machinePins: ReadonlyMap<string, TendBoardMachinePin>
  readonly directorySuggestions?: DirectorySuggestionsPort
  /** Stations whose reload is in flight. */
  readonly reloading: ReadonlySet<string>
  readonly onReload: (stationIds: readonly string[]) => void
  readonly releasing: ReadonlySet<string>
  /** Rejects with the daemon's refusal, which the shell toasts. */
  readonly onRelease: (stationId: string) => Promise<void>
  /** Takes the sessions an archive press names off every surface until the board lets them go. */
  readonly archiving: Archiving
  /** Today's station view, handed the header's action slot and its stage. */
  readonly renderPage: (stationId: string, host: HTMLElement | null, stage: RegionStage) => ReactNode
  /** Today's desk for a station's key.
   *
   *  `session` is the shell's own session surface for a key that names one
   *  (DK-09) — the desk renders it where the station's view has no desk of
   *  its own, and nothing else may draw a session pane. `header` is the
   *  phone's bar with ‹ ›, which stands above a view's desk but not above
   *  that session surface: the session's own header already carries it, and
   *  the phone draws one bar (page 5 G4). */
  readonly renderDesk: (
    stationId: string,
    key: string,
    stage: RegionStage,
    active: boolean,
    furniture: {
      readonly header?: ReactNode
      readonly session?: () => ReactNode
      /** The shell's `⋯ → Open board` for the staged session (DK-09), for
       *  a view's own desk to answer with its board region. */
      readonly boardRequest?: { readonly id: number }
      readonly consumeBoardRequest?: (id: number) => void
    },
  ) => ReactNode
  /** The session body: the chat, the sheet beside it when `boards`, the
   *  sheet's facts (h4). */
  readonly renderSession: (
    session: TendBoardSession,
    station: TendBoardStation,
    facts: {
      /** This tab is the selected leaf in its pane. Split panes can both be active. */
      readonly active: boolean
      readonly boards: boolean
      readonly onOpenSession: (id: string, how: SessionOpening) => void
      /** A subagent card carried to a pane's edge (G22b): the shell's drag. */
      readonly onDragSession: (id: string, event: { readonly button: number; readonly pointerId: number; readonly clientX: number; readonly clientY: number; preventDefault: () => void }, card: { readonly label: string; readonly state: LifeState }) => void
      readonly sheet: SheetFacts
      /** A shell's attachment state (G8, ledger 247): 'failed' turns the
       *  tab's dot and the header's word red 'lost'. */
      readonly onTerminalState: (status: "connecting" | "ready" | "closed" | "failed") => void
    },
  ) => ReactNode
  /** A page tab let go past the window's edge: a window of its own. */
  readonly onDetachStation?: (stationId: string, screen: { readonly x: number; readonly y: number }) => void
  /** A board carried into a window of its own. */
  readonly onCarryOutBoard?: (sessionId: string, boardId: string, screen: { readonly x: number; readonly y: number }) => void
  /** Sessions whose sheet is in a window of its own. */
  readonly detachedSessionIds: ReadonlySet<string>
  /** The sheet comes back to its pane (the dock, the ⋯, a closing tab). */
  readonly onBringBack?: (sessionId: string) => void
  /** The display a session's window stands on, for the dock's tooltip. */
  readonly monitorOf?: (sessionId: string) => string | undefined
  /** A window of its own: one fixed pane, no sidebar, nothing written. */
  readonly fixed?: { readonly tree: WorkspaceTree }
  /** The harness: open ⌘K with a query, paint a drop target, or land the
   *  phone past its Home screen. */
  readonly initial?: {
    readonly palette?: string
    readonly home?: boolean
    readonly drop?: { readonly ghost: { readonly label: string; readonly x: number; readonly y: number }; readonly target: DropTarget }
  }
  readonly rootRef?: RefObject<HTMLDivElement | null>
}


const isPath = (a: readonly number[] | null, b: readonly number[] | null): boolean =>
  a !== null && b !== null && samePath(a, b)

const speakable = (error: unknown): string =>
  error instanceof Error && error.message.length > 0 ? error.message : "Tend refused, and did not say why."

const withoutRequest = <R extends { readonly id: number }>(
  current: Readonly<Record<string, R>>,
  stationId: string,
  id: number,
): Readonly<Record<string, R>> => {
  if (current[stationId]?.id !== id) return current
  const { [stationId]: _consumed, ...rest } = current
  return rest
}

const nonce = (): string =>Math.random().toString(36).slice(2, 8)

/** A link that leaves Tend: the shell's door out when one is installed,
 *  the browser's own window otherwise (the harness). */
const openOutside = (href: string): void => {
  if (!openExternalHref(href)) window.open(href, "_blank", "noopener,noreferrer")
}

const openDocs = (): void => openOutside(DOCS_HREF)

/** The resting stage's 'Open a station ⌄' is a menu button — the kit's quiet
 *  press look (primitives: quiet · md / touch), on a button that carries
 *  what `Press` cannot: the popup semantics and the dismiss hook's trigger
 *  mark, so the press that opens it also closes it. */
const MENU_PRESS = "inline-flex cursor-pointer items-center gap-[6px] whitespace-nowrap border border-line-strong bg-surface font-medium text-ink shadow-card hover:bg-hover"
const MENU_PRESS_SIZE: Readonly<Record<"md" | "touch", string>> = {
  md: "h-7 rounded-press px-[10px] text-ui",
  touch: "h-9 rounded-card px-[14px] text-[14px]",
}

/** ↑ ↓ Home End walk a menu's items by focus; the rest of the keys are the
 *  items' own (↵ / Space press the focused one). */
const stepMenuFocus = (event: ReactKeyboardEvent<HTMLElement>): void => {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp" && event.key !== "Home" && event.key !== "End") return
  const items = [...event.currentTarget.querySelectorAll<HTMLElement>("[role='menuitem']")]
  if (items.length === 0) return
  event.preventDefault()
  const at = items.indexOf(document.activeElement as HTMLElement)
  const next =
    event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : (at + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length
  items[next]?.focus()
}

/** A page stays beside what opens from it; a session, desk or empty pane
 *  gives its place up (h2, ledger 26). */
const keepsPlace = (activeId: string): boolean => {
  const kind = decodeTab(activeId).kind
  return kind === "page" || kind === "home" || kind === "archive" || kind === "settings"
}

/** The tab in front of the first pane — where focus lands with nothing else
 *  to go on. */
const firstActive = (tree: WorkspaceTree | null): string | null =>
  tree === null ? null : (tileAtPath(tree, firstTilePath(tree))?.active ?? null)

/** The wash an edge drop paints, starting under the pane's 40px strip. */
const washStyle = (target: Extract<DropTarget, { readonly kind: "edge" }>) => {
  const wash = washRectOf(target)
  return { ...wash, top: wash.top + 40, height: wash.height - 40 }
}

function ArchiveTab({
  client,
  state,
  stations,
  bar,
}: {
  readonly client: TendClientPort
  readonly state: TendClientState
  readonly stations: readonly TendBoardStation[]
  readonly bar: { readonly phone?: boolean; readonly nav?: PaneNav; readonly inset?: boolean }
}) {
  const archive = useArchive(client, state.snapshot)
  return (
    <ArchivePage
      surface={archive.surface}
      stations={stations}
      onRestore={archive.restore}
      onRemove={archive.remove}
      onClear={archive.clear}
      onRetry={() => void archive.read()}
      {...bar}
    />
  )
}

export function Shell({
  ref,
  client,
  state,
  stations,
  machinePins,
  directorySuggestions,
  reloading,
  onReload,
  releasing,
  onRelease,
  archiving,
  renderPage,
  renderDesk,
  renderSession,
  onDetachStation,
  onCarryOutBoard,
  detachedSessionIds,
  onBringBack,
  monitorOf,
  fixed,
  initial,
  rootRef,
}: ShellProps) {
  const preferences = useSyncExternalStore(subscribeBoardPreferences, readBoardPreferences, readBoardPreferences)
  const snapshot = state.snapshot
  const ownRoot = useRef<HTMLDivElement | null>(null)
  const root = rootRef ?? ownRoot
  const shellKind = shellKindOf()
  /* The macOS traffic lights ride a top inset of the sidebar / rail
     (ledger 128): only under the Tauri shell, never in the harness, and
     in physical px under ⌘ zoom (window-chrome.ts). */
  const zoom = preferences.zoom ?? 1
  const inset = windowInsetOf(shellKind, zoom)
  const railWidth = railWidthOf(shellKind, zoom)
  /* The column a peek draws over the rail: the width this person pinned,
     else the drawn 244 — bounded the way the column itself bounds it, so
     the edge the peek closes at is the edge that was drawn. */
  const columnWidth = Math.max(SIDEBAR_MIN, Math.min(SIDEBAR_MAX, preferences.sidebarWidth ?? SIDEBAR_WIDTH))
  /* Key hints on the tool strip only with a hardware keyboard (h4): a
     coarse pointer (touch) says none. */
  const hardwareKeys = typeof window === "undefined" || typeof window.matchMedia !== "function" ? true : !window.matchMedia("(pointer: coarse)").matches
  /* A finger gets the 36px press (page 5 ppress); a pointer the 28px. */
  const pressSize = hardwareKeys ? "md" : "touch"
  /* ONE code path (h7, ledger 178): the phone shows one screen at a time —
     the sidebar IS Home, a pane's header IS the bar with ‹ ›; the tablet's
     portrait shows one pane with the sidebar as a slide-over; a compact
     desktop folds the sidebar to the rail while a session pane is open. */
  const screen = useScreen()
  const phone = screen.kind === "phone"
  /* The shell's ticking clock (ledger 210 #11, 11): every age the sidebar
     prints is read against it, so an idle board's '2m' becomes '3m'. */
  const now = useNow()
  const mobileSafeArea = shellKind === "mobile" && !phone
  const slideOver = screen.kind === "tablet" && fixed === undefined
  const onePane = phone || (slideOver && !screen.canSplit)
  const [atHome, setAtHome] = useState(initial?.home ?? phone)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  /* The peek is the shell's own state (⌘B): the pointer on the folded rail
     draws the column over it, and closing the window forgets it. */
  const [peeking, setPeeking] = useState(false)

  /* ————— the world ————— */
  const stationsById = useMemo(() => new Map(stations.map((station) => [station.id, station])), [stations])
  /* Every list the shell draws — sidebar, palette, menus — reads the listed
     stations; opening by key reads them whole. */
  const listed = useMemo(() => listedStations(stations), [stations])
  const sessionsById = useMemo(
    () =>
      new Map(
        stations.flatMap((station) => station.sessions.map((session) => [session.id, { session, station }] as const)),
      ),
    [stations],
  )
  /* A request's other party, named off the board (SDK-08). */
  const requestNames = useMemo(
    () => ({
      station: (id: string) => stationsById.get(id)?.title,
      session: (id: string) => sessionsById.get(id)?.session.displayName,
    }),
    [stationsById, sessionsById],
  )
  const live = {
    stationIds: new Set(stationsById.keys()),
    sessionIds: new Set(sessionsById.keys()),
  }
  /**
   * A session's place (DK-09): the desk of the station that holds it, keyed
   * by the session. Every way in — a row, the sidebar, ⌘K, a subagent card,
   * a card carried in from a board window — asks this one
   * question and lands on this one tab. Null for a session no station on
   * the board holds: there is nowhere to take anybody, so nothing opens.
   */
  const sessionPlace = (sessionId: string): string | null => {
    const found = sessionsById.get(sessionId)
    return found === undefined ? null : sessionDeskTab(found.station.id, sessionId)
  }
  /* The board as it stands now, for a callback a surface holds across an
     await — "Fork from here" asks to open the branch from the render its
     button was pressed in, and the snapshot listing the branch may have
     landed meanwhile. */
  const sessionsByIdRef = useRef(sessionsById)
  sessionsByIdRef.current = sessionsById

  /* ————— the tree and the focused pane ————— */
  /* A window of its own is handed its tree; ours is the remembered one,
     minus whatever left the board. */
  function standingTree(): WorkspaceTree | null {
    if (fixed !== undefined) return fixed.tree
    const remembered = preferences.workspace?.tree
    if (remembered === undefined) return null
    if (snapshot === undefined) return remembered
    return pruneDeparted(remembered, treeTabs(remembered).filter((id) => tabIsLive(id, live)))
  }
  const tree = standingTree()
  useEffect(() => {
    if (phone && tree === null) setAtHome(true)
  }, [phone, tree])
  const tabs = tree === null ? [] : treeTabs(tree)
  const [fixedActive, setFixedActive] = useState<string | null>(null)
  function activeTab(): string | null {
    if (fixed !== undefined) return fixedActive ?? firstActive(fixed.tree)
    const remembered = preferences.workspace?.active ?? null
    if (remembered !== null && tabs.includes(remembered)) return remembered
    return firstActive(tree)
  }
  const active = activeTab()
  const focusedPath =
    tree === null ? null : ((active === null ? null : tilePathContaining(tree, active)) ?? firstTilePath(tree))
  const focusedTile = tree === null || focusedPath === null ? null : tileAtPath(tree, focusedPath)
  /* A session pane stands open somewhere: the compact screen folds the rail (T1). */
  const sessionPaneOpen = tree !== null && tilePaths(tree).some((path) => {
    const kind = decodeTab(tileAtPath(tree, path)?.active ?? "").kind
    return kind === "session" || kind === "terminal" || kind === "desk"
  })
  /* Folded to the rail (⌘B, or a compact screen with a session pane open —
     T1): one answer for the prop and the peek alike. */
  const railFolded = !onePane && (preferences.railFolded === true || (screen.compact && sessionPaneOpen))
  const treeRef = useRef(tree)
  treeRef.current = tree
  const focusedPathRef = useRef(focusedPath)
  focusedPathRef.current = focusedPath

  /* Every road that removes a session's tab — close, replace, close
     others, close pane — brings a detached sheet back (h4; codex). */
  const detachedRef = useRef(detachedSessionIds)
  detachedRef.current = detachedSessionIds
  const bringBackRef = useRef(onBringBack)
  bringBackRef.current = onBringBack
  const writeTree = useCallback(
    (next: WorkspaceTree | null) => {
      if (fixed !== undefined) return
      const before = treeRef.current === null ? [] : treeTabs(treeRef.current)
      const after = new Set(next === null ? [] : treeTabs(next))
      for (const tabId of before) {
        if (after.has(tabId)) continue
        const gone = sessionOfTab(tabId)
        if (gone !== null && detachedRef.current.has(gone)) bringBackRef.current?.(gone)
      }
      setWorkspaceTree(next)
    },
    [fixed],
  )
  const focusTab = useCallback(
    (tabId: string | null) => {
      if (fixed === undefined) setWorkspaceActiveStation(tabId)
      else setFixedActive(tabId)
    },
    [fixed],
  )
  /* The phone mirrors every step into the browser's history, so the
     hardware back lands where ‹ would: a visit pushes, a pop walks back. */
  const pushed = useRef(0)
  /* This shell's own entries: one from before its life reads as index 0. */
  const stamp = useRef(nonce())
  const leaveHome = useCallback(() => {
    setAtHome(false)
    setSidebarOpen(false)
  }, [])
  /** A pane showed `tabId`: its trail records the visit (G21). */
  const show = useCallback(
    (next: WorkspaceTree, tabId: string) => {
      /* A pane from before the trails (or a remembered tree without one)
         starts its trail with what it was showing, so ‹ has somewhere to go. */
      const standing = treeRef.current
      const path = tilePathContaining(next, tabId)
      const tile = path === null ? null : tileAtPath(next, path)
      /* The old tree's pane at the same path — only while no pane came or
         went between the two trees (codex #2: a dissolved pane shifts paths). */
      const same = standing !== null && tilePaths(standing).length === tilePaths(next).length
      const was = !same || path === null ? undefined : tileAtPath(standing!, path)?.active
      const seeded =
        /* The phone's Home is the stack's base (h7): a page opened from
           Home starts the pane's trail afresh, so ‹ lands on Home. */
        phone && atHome && path !== null
          ? withHistory(next, path, EMPTY_HISTORY)
          : path !== null && tile !== null && tile.history === undefined && was !== undefined && was !== tabId
            ? withHistory(next, path, historyVisit(EMPTY_HISTORY, was))
            : next
      writeTree(visitTab(seeded, tabId))
      focusTab(tabId)
      leaveHome()
      if (phone && typeof window !== "undefined") {
        pushed.current += 1
        window.history.pushState({ tend: pushed.current, shell: stamp.current }, "")
      }
    },
    [writeTree, focusTab, leaveHome, phone, atHome],
  )

  /* ————— toasts, confirms, menus ————— */
  /* The toasts' stays, the peek's dwell and its grace run on the kit's
     timers (clock.ts). */
  const timers = useTimers()
  const [toasts, setToasts] = useState<readonly { readonly id: number; readonly text: string }[]>([])
  const lastToast = useRef(0)
  const toast = useCallback((text: string) => {
    const id = ++lastToast.current
    setToasts((current) => [...current, { id, text }])
    timers.setTimeout(() => setToasts((current) => current.filter((entry) => entry.id !== id)), TOAST_MS)
  }, [timers])
  const refuse = useCallback((error: unknown) => toast(speakable(error)), [toast])
  const [confirm, setConfirm] = useState<{
    readonly title: string
    /** A fact about the thing, never a tour of the UI (h1). */
    readonly body?: string
    readonly verb: string
    readonly run: () => void
  } | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const commandCenterOpening = useRef(0)
  const stationCommandModes = useRef(new Map<string, () => CommandCenterMode>())
  /* `session`: the board row the ring was on as ⌘K opened (CK-04) — the
     input takes focus next, so the row is read at the keystroke, not at
     render. Absent, Verbs act on the focused pane's session. */
  const [palette, setPalette] = useState<{ readonly query: string; readonly here?: readonly number[]; readonly mode?: CommandCenterMode; readonly opening?: number; readonly session?: string | null } | null>(
    initial?.palette === undefined ? null : { query: initial.palette },
  )
  const [sectionMenu, setSectionMenu] = useState<{
    readonly stationId: string
    readonly at: { readonly x: number; readonly y: number }
  } | null>(null)
  const [rowMenu, setRowMenu] = useState<{
    readonly row: SidebarRowModel
    readonly at: { readonly x: number; readonly y: number }
    /** Move to… opened: the menu lists the other stations. */
    readonly move?: boolean
  } | null>(null)
  /* The session row the keyboard is on (WK-03): a page's or a desk's row
     reports itself through `stage.focusRow` as focus arrives and leaves. A
     ref, not state — nothing draws from it, and a Tab press must not
     re-render the shell. A row that left the DOM under focus (archived,
     swept) fires no blur, so the entry is trusted only while something
     still holds focus. */
  const focusedRow = useRef<string | null>(null)
  const focusedRowSession = (): string | null => {
    const active = document.activeElement
    return active === null || active === document.body ? null : focusedRow.current
  }
  const [paneMenuPath, setPaneMenuPath] = useState<readonly number[] | null>(null)
  const [tabMenu, setTabMenu] = useState<{
    readonly tabId: string
    readonly at: { readonly x: number; readonly y: number }
  } | null>(null)
  /* The resting stage's 'Open a station ⌄' (TDA-04): the existing stations. */
  const [openMenu, setOpenMenu] = useState(false)
  /* The section Settings opens on (the sidebar's machines press; ⌘K's
     'Add a station…' lands on Stations). */
  const [settingsSection, setSettingsSection] = useState<SettingsSection | null>(null)
  /* The stations the daemon lists: one read for Settings and every page's
     stage, refreshed on demand and after a verb — never polled. */
  const [catalog, setCatalog] = useState<readonly TendStation[]>([])
  const [stationsDirectory, setStationsDirectory] = useState<string | undefined>(undefined)
  /* Why the last read failed (ST-27): kept for Settings to say, never
     dropped — a list that will not decode is otherwise an empty Shipped
     with the shipped station standing under Yours. Cleared by a read that
     lands. */
  const [stationsRefusal, setStationsRefusal] = useState<string | null>(null)
  const [stationsRevision, setStationsRevision] = useState(0)
  const refreshStations = useCallback(() => setStationsRevision((revision) => revision + 1), [])
  /* Read once the board has arrived: a verb sent before the phone's session
     stands is answered "unpaired", and the page client takes that word for
     the device — the stream is what proves the door is open. */
  const hasBoard = snapshot !== undefined
  /* A chosen directory relaunches the daemon on it: read where it reads now. */
  const chosenStationsDirectory = state.settings?.stationsDirectory
  useEffect(() => {
    if (!hasBoard) return
    let reading = true
    client.listStations().then(
      (listed) => {
        if (!reading) return
        setCatalog(listed.stations)
        setStationsDirectory(listed.directory)
        setStationsRefusal(null)
      },
      (error: unknown) => {
        if (reading) setStationsRefusal(speakable(error))
      },
    )
    return () => {
      reading = false
    }
  }, [client, stationsRevision, hasBoard, chosenStationsDirectory])
  /* Shells whose attachment failed (G8, ledger 247). */
  const [lostTerminals, setLostTerminals] = useState<ReadonlySet<string>>(new Set())
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const [renameRequests, setRenameRequests] = useState<Readonly<Record<string, number>>>({})
  /* `⋯ → Open board` from outside a session's pane — a row, a tab, ⌘K
     (DK-09): one standing request per session, answered by whichever
     surface draws that session's desk — the session pane with its sheet,
     or a view's own desk with its board region — and consumed by id once
     it has been handed over, so a request that lands before the desk mounts
     still opens it and a delivered one is never repeated on the next mount.
     The ids only ever climb, so a consumption can never take a newer
     request with it. A request for a session that leaves the board before
     any surface drew it goes with the session: the press was for a desk
     that is gone, not for whatever draws the session after a restore. */
  const [boardRequests, setBoardRequests] = useState<Readonly<Record<string, { readonly id: number }>>>({})
  const boardRequestSerial = useRef(0)
  const requestBoard = useCallback((sessionId: string) => {
    const id = ++boardRequestSerial.current
    setBoardRequests((current) => ({ ...current, [sessionId]: { id } }))
  }, [])
  const consumeBoardRequest = useCallback((sessionId: string, id: number) => {
    setBoardRequests((current) => {
      if (current[sessionId]?.id !== id) return current
      const { [sessionId]: _consumed, ...rest } = current
      return rest
    })
  }, [])
  useEffect(() => {
    setBoardRequests((current) => {
      const standing = Object.keys(current).filter((sessionId) => sessionsById.has(sessionId))
      if (standing.length === Object.keys(current).length) return current
      return Object.fromEntries(standing.map((sessionId) => [sessionId, current[sessionId]!]))
    })
  }, [sessionsById])
  /* ⌘K 'New worker…' and Delegate… from a shape open the page's intake
     (ledger 33, h4): one standing request per station, which the view's
     RegionIntake consumes once it has opened (ledger 142). */
  const [intakeRequests, setIntakeRequests] = useState<Readonly<Record<string, IntakeRequest>>>({})
  const requestIntake = useCallback((stationId: string, prefill?: IntakePrefill) => {
    setIntakeRequests((current) => ({ ...current, [stationId]: { id: (current[stationId]?.id ?? 0) + 1, ...(prefill === undefined ? {} : { prefill }) } }))
  }, [])
  /* Consumed by id: a request that arrived after the one the view saw
     stands (codex). */
  /* A station's + (the sidebar's, ⌘K's primary row): its page opens and
     its primary action starts. A view's own RegionIntake takes the request
     and asks what it needs. A station with no view of its own has no form
     of its own, so a primary action that needs one says why nothing can
     ask for it; one that needs no input starts through the default
     interior's start intake — the provider picker alone — where the
     station declares an agent (AG-03), and runs bare where it declares
     none, as ⌘K runs any such verb. A refusal is always shown (CH-09). */
  const startPrimary = (stationId: string): void => {
    const station = stations.find((candidate) => candidate.id === stationId)
    const primary = station === undefined ? undefined : primaryActionOf(station)
    if (station === undefined || primary === undefined || station.view !== null) {
      requestIntake(stationId)
      return
    }
    if (primary.takesInput) {
      toast(`"${primary.title}" needs input, and ${station.title} has no view of its own to ask for it.`)
      return
    }
    if (station.agent !== undefined) {
      requestIntake(stationId)
      return
    }
    void client.dispatchAction(stationId, primary.name, {}).catch(refuse)
  }
  /* A station's ⋯ entry that opens something its view owns (q41): one
     standing request per station, consumed by id like the intake's. */
  const [openRequests, setOpenRequests] = useState<Readonly<Record<string, RegionOpenRequest>>>({})
  const requestOpen = useCallback((stationId: string, key: string) => {
    setOpenRequests((current) => ({ ...current, [stationId]: { id: (current[stationId]?.id ?? 0) + 1, key } }))
  }, [])
  const consumeOpenRequest = useCallback((stationId: string, id: number) => {
    setOpenRequests((current) => withoutRequest(current, stationId, id))
  }, [])
  const consumeIntake = useCallback((stationId: string, id: number) => {
    setIntakeRequests((current) => withoutRequest(current, stationId, id))
  }, [])
  const [startingBoardFor, setStartingBoardFor] = useState<string>()
  const floating = useRef<HTMLDivElement | null>(null)
  /* What a press may land on without closing the menus: the floating menu
     itself, or a pane's ⋯ menu, which PaneTree renders inside its pane. */
  const insideFloating = useCallback(
    (target: EventTarget | null) =>
      target instanceof Node &&
      ((floating.current?.contains(target) ?? false) ||
        (target instanceof Element && target.closest("[data-pane-menu]") !== null)),
    [],
  )
  const closeMenus = useCallback(() => {
    setSectionMenu(null)
    setRowMenu(null)
    setPaneMenuPath(null)
    setTabMenu(null)
    setOpenMenu(false)
  }, [])
  useDismiss(
    sectionMenu !== null || rowMenu !== null || paneMenuPath !== null || tabMenu !== null || openMenu,
    insideFloating,
    closeMenus,
  )
  /** Picking a verb closes the menu it was picked from, then runs it. */
  const closing = (run: () => void) => () => {
    closeMenus()
    run()
  }

  /* ————— the tree's edits ————— */
  const paneSize = (path: readonly number[]): { readonly width: number; readonly height: number } => {
    const element = root.current?.querySelector<HTMLElement>(`[data-pane-path="${path.join(".")}"]`)
    const rect = element?.getBoundingClientRect()
    return rect === undefined || rect.width === 0
      ? { width: Number.POSITIVE_INFINITY, height: Number.POSITIVE_INFINITY }
      : { width: rect.width, height: rect.height }
  }

  const split = useCallback(
    (edge: SplitEdge, at?: readonly number[]) => {
      const standing = treeRef.current
      const path = at ?? focusedPathRef.current
      if (standing === null || path === null) return
      /* One pane on this screen (h7): no splits, no detach. */
      if (onePane) {
        toast("One pane on this screen")
        return
      }
      const fresh = emptyTab(nonce())
      const next = splitTileWith(standing, path, edge, fresh, paneSize(path))
      if (next === null) {
        toast("Too narrow to split")
        return
      }
      writeTree(next)
      focusTab(fresh)
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [writeTree, focusTab, toast, onePane],
  )

  type OpenHow = "replace" | "tab" | "beside"
  const openTab = useCallback(
    (tabId: string, wanted: OpenHow = "replace", at?: readonly number[]) => {
      /* One pane: every open is an open in place (h7). */
      const how: OpenHow = onePane ? "replace" : wanted
      let standing = treeRef.current
      const path = at ?? focusedPathRef.current
      if (standing === null || path === null) {
        show({ kind: "tile", tabs: [tabId], active: tabId }, tabId)
        return
      }
      let next: WorkspaceTree | null = null
      /* 'Beside' for a tab waiting behind this very pane's front: it leaves
         the pane and opens beside it, never over the sheet (codex). */
      const home = tilePathContaining(standing, tabId)
      if (how === "beside" && home !== null && samePath(home, path) && tileAtPath(standing, path)?.active !== tabId) {
        standing = closeTreeTab(standing, tabId) ?? standing
      }
      if (treeTabs(standing).includes(tabId)) {
        /* 'Beside' on the tab already in front here is the split press
           (ledger 146): the pane splits, the tab stays. */
        if (how === "beside" && tileAtPath(standing, path)?.active === tabId) {
          split("right", path)
          return
        }
        next = activateTab(standing, tabId)
      } else if (how === "beside") {
        const beside = splitTileWith(standing, path, "right", tabId, paneSize(path))
        if (beside !== null) {
          next = beside
        } else {
          /* Under the floor the pane cannot split (two 595px panes at
             1440): 'beside' means the next pane in reading order when one
             exists — the drawn Main stays reachable — and only with no
             neighbour does the tab join this pane, the toast saying why
             (ledger 41, 44). */
          const paths = tilePaths(standing)
          const here = paths.findIndex((candidate) => samePath(candidate, path))
          const neighbour = paths[(here + 1) % paths.length]
          if (neighbour !== undefined && !samePath(neighbour, path)) {
            next = replaceActiveTab(standing, neighbour, tabId, keepsPlace)
          } else {
            toast("Too narrow to open beside")
            next = placeTab(standing, tabId, path)
          }
        }
      } else if (how === "tab") {
        next = placeTab(standing, tabId, path)
      } else {
        next = replaceActiveTab(standing, path, tabId, keepsPlace)
      }
      if (next === null) return
      show(next, tabId)
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [writeTree, focusTab, split, show, onePane],
  )
  useImperativeHandle(ref, () => ({ openTab }), [openTab])

  /* ————— a station's notices (Needs you, 2026-09-30) —————
     A window of its own raises none: the main window already does. */
  const inViewKey = visibleTabs()
    .flatMap((tabId) => {
      const tabRef = decodeTab(tabId)
      return tabRef.kind === "page" ? [tabRef.stationId] : []
    })
    .sort()
    .join("\n")
  function visibleTabs(): readonly string[] {
    if (tree === null || (phone && atHome)) return []
    if (onePane) return active === null ? [] : [active]
    return tilePaths(tree).flatMap((path) => {
      const shown = tileAtPath(tree, path)?.active
      return shown === undefined ? [] : [shown]
    })
  }
  const [noticeState, setNoticeState] = useState<NoticeState>(() => ({ memory: readNoticeMemory(), raised: [] }))
  useEffect(() => {
    if (fixed !== undefined) return
    const inView = new Set(inViewKey.split("\n"))
    setNoticeState((held) => settleNotices(held, stations, (stationId) => inView.has(stationId)))
  }, [stations, inViewKey, fixed])
  useEffect(() => {
    if (fixed === undefined) writeNoticeMemory(noticeState.memory)
  }, [noticeState.memory, fixed])
  const openNotice = (stationId: string, notice: StationNotice) => {
    const place = notice.opens === undefined ? null : sessionPlace(notice.opens.sessionId)
    if (place === null) openTab(pageTab(stationId))
    else openTab(place, "beside")
  }
  /* A conversation a surface names before the board holds it — the branch
     "Fork from here" just made, answered before the snapshot that lists it
     — opens on its own desk once it arrives (DK-09): the same tab a row, ⌘K
     or a new conversation lands on, on the phone and the desktop alike. A
     tab named ahead of the board would be pruned as departed until then. */
  const wantedOpen = useRef<{ readonly id: string; readonly how: OpenHow; readonly at: readonly number[] | undefined } | null>(null)
  useEffect(() => {
    const wanted = wantedOpen.current
    if (wanted === null) return
    const found = sessionsById.get(wanted.id)
    if (found === undefined) return
    wantedOpen.current = null
    openTab(sessionDeskTab(found.station.id, wanted.id), wanted.how, wanted.at)
  }, [sessionsById, openTab])
  /** A surface's ask to open a session, from whichever render it holds: the
   *  session's place on the board as it stands now — the snapshot may have
   *  listed it after the render whose callback asks — or, not held yet,
   *  the open wanted once it is. */
  const openSessionNow = useCallback(
    (id: string, how: OpenHow, at: readonly number[] | undefined) => {
      const found = sessionsByIdRef.current.get(id)
      if (found !== undefined) openTab(sessionDeskTab(found.station.id, id), how, at)
      else wantedOpen.current = { id, how, at }
    },
    [openTab],
  )
  /** A repair answer can precede the board stream's new session. Show the
   *  station's page now, then open the session's actual desk once the board
   *  names its owner; a guessed session tab is pruned while it is absent. */
  const openRepairSession = (sessionId: string, stationId: string, at?: readonly number[]) => {
    if (!sessionsByIdRef.current.has(sessionId)) openTab(pageTab(stationId), "replace", at)
    openSessionNow(sessionId, "replace", at)
  }
  const closeTab = useCallback(
    (tabId: string) => {
      const standing = treeRef.current
      if (standing === null) return
      const path = tilePathContaining(standing, tabId)
      const next = closeTreeTab(standing, tabId)
      writeTree(next)
      if (next === null) {
        focusTab(null)
        /* Nothing left on the phone: Home (codex #6). */
        if (phone) setAtHome(true)
        return
      }
      const nextActive = (path === null ? null : (tileAtPath(next, path)?.active ?? null)) ?? firstActive(next)
      focusTab(nextActive)
    },
    [writeTree, focusTab, phone],
  )
  const focusPane = (index: number) => {
    const standing = treeRef.current
    if (standing === null) return
    const path = tilePaths(standing)[index]
    const tile = path === undefined ? null : tileAtPath(standing, path)
    if (tile !== null) focusTab(tile.active)
  }
  const stepTab = (delta: 1 | -1) => {
    const standing = treeRef.current
    if (standing === null || focusedTile === null) return
    const nextId = neighbourTab(focusedTile, delta)
    show(activateTab(standing, nextId), nextId)
  }
  /* ————— ‹ › (page 5 G21 A): each pane walks its own trail; ⌘[ ⌘] act on
     the focused one; the phone's bar chevron is the same walk, and at the
     trail's start it lands on Home. ————— */
  const standingTab = (tabId: string): boolean => tabIsLive(tabId, live)
  /* The one walk behind every ‹ ›: the strip's arrows, ⌘[ ⌘], and the
     phone's popstate. The cursor moves; the trail is never written. */
  const walkPane = (path: readonly number[], delta: -1 | 1): void => {
    const standing = treeRef.current
    const held = standing === null ? EMPTY_HISTORY : (tileAtPath(standing, path)?.history ?? EMPTY_HISTORY)
    const target = delta < 0 ? backTarget(held, standingTab) : forwardTarget(held, standingTab)
    if (standing === null || target === null) {
      /* Past the trail's start the phone lands on Home. */
      if (delta < 0 && phone) setAtHome(true)
      return
    }
    const next = revisitTab(standing, path, target, keepsPlace)
    if (next === null) return
    /* The pane the target landed in — a pane taken whole may have
       dissolved and shifted the paths (codex #1). */
    const landed = tilePathContaining(next, target) ?? path
    writeTree(withHistory(next, landed, delta < 0 ? historyBack(held, standingTab) : historyForward(held, standingTab)))
    focusTab(target)
  }
  const navOf = (path: readonly number[]): PaneNav => {
    const history = (tree === null ? null : tileAtPath(tree, path))?.history ?? EMPTY_HISTORY
    const backId = backTarget(history, standingTab)
    const forwardId = forwardTarget(history, standingTab)
    return {
      back: backId === null ? (phone && !atHome ? "Home" : null) : tabFacts(backId).label,
      forward: forwardId === null ? null : tabFacts(forwardId).label,
      onBack: () => {
        /* The phone's own step goes through the browser (popstate walks). */
        if (phone && pushed.current > 0 && typeof window !== "undefined") window.history.back()
        else walkPane(path, -1)
      },
      onForward: () => walkPane(path, 1),
    }
  }
  /* ⌘[ ⌘] and the popstate act on the focused pane, whatever it is now. */
  const walkRef = useRef<(delta: -1 | 1) => void>(() => {})
  walkRef.current = (delta) => {
    const path = focusedPathRef.current
    if (path !== null) walkPane(path, delta)
  }
  useEffect(() => {
    if (!phone || typeof window === "undefined") return
    const onPop = (event: PopStateEvent) => {
      /* The entry's index says which way the browser went (codex #7). */
      const state = event.state as { readonly tend?: unknown; readonly shell?: unknown } | null
      const to = state?.shell === stamp.current && typeof state.tend === "number" ? state.tend : 0
      const delta = to - pushed.current
      pushed.current = to
      for (let step = 0; step < Math.abs(delta); step += 1) walkRef.current(delta < 0 ? -1 : 1)
    }
    window.addEventListener("popstate", onPop)
    return () => window.removeEventListener("popstate", onPop)
  }, [phone])
  /* Home restores the SAVED layout (ledger 25 c / 51 b: never derived from
     the stations' order); with none saved, one empty pane. */
  const homeSaved = preferences.workspace?.home !== undefined
  const goHome = () => {
    const saved = preferences.workspace?.home
    const next: WorkspaceTree = saved === undefined ? { kind: "tile", tabs: [emptyTab(nonce())], active: emptyTab(nonce()) } : saved
    const tree = next.kind === "tile" && next.tabs.length === 1 && next.tabs[0] !== next.active ? { ...next, active: next.tabs[0]! } : next
    writeTree(tree)
    focusTab(firstActive(tree))
  }

  /* ————— verbs on sessions and stations ————— */
  const sheetOpen = (session: TendBoardSession): boolean =>
    session.conversation !== undefined &&
    Object.keys(session.conversation.boards ?? {}).length > 0 &&
    !preferences.closedBoardSessionIds.has(session.id)
  const toggleSheet = (sessionId: string) => {
    const found = sessionsById.get(sessionId)
    if (found === undefined) return
    if (found.session.conversation === undefined) {
      /* h8: a refusal is a toast, never silence. */
      toast(found.session.alive ? "This session has no conversation to draw on" : "Revive the session to open its board")
      return
    }
    if (detachedSessionIds.has(sessionId)) {
      onBringBack?.(sessionId)
      return
    }
    if (sheetOpen(found.session)) {
      closeBoardWorkspace(sessionId)
      return
    }
    openBoardWorkspace(sessionId)
    if (Object.keys(found.session.conversation.boards ?? {}).length > 0 || startingBoardFor === sessionId) return
    setStartingBoardFor(sessionId)
    startBoard(client, sessionId).done.then(
      () => setStartingBoardFor((standing) => (standing === sessionId ? undefined : standing)),
      (error: unknown) => {
        setStartingBoardFor((standing) => (standing === sessionId ? undefined : standing))
        refuse(error)
      },
    )
  }
  const archiveSession = (session: TendBoardSession) => {
    /* Whichever tab held it goes at the press, with the session: its desk
       (DK-09), or the session tab a tree saved before this still holds. */
    const standing = treeRef.current
    const open = new Set(standing === null ? [] : treeTabs(standing))
    const place = sessionPlace(session.id)
    const held = place !== null && open.has(place) ? place : open.has(sessionTab(session.id)) ? sessionTab(session.id) : null
    if (held !== null) closeTab(held)
    const answer = client.sessions.archive(session.id)
    archiving([session.id], answer)
    void answer.catch(refuse)
  }
  const copyId = (id: string) => {
    void navigator.clipboard?.writeText(id).catch(() => toast("The clipboard refused"))
  }
  const openInWindow = (session: TendBoardSession) => {
    const boardId = Object.keys(session.conversation?.boards ?? {})[0]
    if (boardId === undefined || onCarryOutBoard === undefined) return
    onCarryOutBoard(session.id, boardId, { x: window.screenX + 120, y: window.screenY + 120 })
  }
  const archiveResting = (station: TendBoardStation) => {
    const resting = restingSessionsOf(station)
    setConfirm({
      title: `Archive ${resting.length} resting in ${station.title}?`,
      verb: "Archive",
      run: () => {
        for (const session of resting) {
          const answer = client.sessions.archive(session.id)
          archiving([session.id], answer)
          void answer.catch(refuse)
        }
      },
    })
  }
  /* Delegate… from a box (h4/h5): the session's own station page opens
     beside the sheet's pane with its intake — Goal = the box's words, the
     shape linked at spawn. */
  const delegateFromShape = (session: TendBoardSession, station: TendBoardStation, shape: BoardShape, boardId: string, at: readonly number[]) => {
    openTab(pageTab(station.id), "beside", at)
    const input = station.presentation?.boardIntake?.({ session: session.id, board: boardId, shape })
    if (input !== undefined) requestIntake(station.id, input)
  }
  /* The header chip on a linked session jumps back to its shape (page 4):
     the owner's pane comes to the front — beside when it is not open —
     its sheet opens and the shape is the selection. */
  const jumpToShape = (chip: { readonly owner: string; readonly boardId: string; readonly shape: string }) => {
    const owner = sessionsById.get(chip.owner)?.session
    const place = sessionPlace(chip.owner)
    if (owner === undefined || place === null) return
    openTab(place, "beside")
    /* A sheet out in a window comes back first, so the shape is on screen.
       The owner's place is a desk now, which draws the board itself where
       its view has one: nothing here toggles a session pane's sheet. */
    if (detachedSessionIds.has(chip.owner)) onBringBack?.(chip.owner)
    void client.patchBoard({ session: chip.owner, board: chip.boardId, ops: [{ op: "select", ids: [chip.shape] }] }).catch(refuse)
  }
  const stationVerbs = (station: TendBoardStation) => ({
    defaultModel: () => openTab(pageTab(station.id)),
    release: () => void onRelease(station.id).catch(refuse),
    reload: () => onReload([station.id]),
    history: () => openTab(pageTab(station.id)),
    archiveResting: () => archiveResting(station),
    openPage: () => openTab(pageTab(station.id)),
    closeTab: () => closeTab(pageTab(station.id)),
  })
  const machineNames = machineRows(snapshot?.machinePins ?? [], stations).map((machine) => machine.machine)
  /** The station behind a page, and the two hands its stage lends: save the
   *  file, or hand the refusal to an agent. Absent when the station declares
   *  nothing to configure. */
  /** Hand a station to an agent (ST-19): the repair conversation opens on
   *  the station's own page — the session may not be on the board yet when
   *  the daemon answers, so the tab is named from the station in hand rather
   *  than resolved from the roster. Every station has one, running or not,
   *  configurable or not; a station that is no station has none. */
  const stationFixFor = (stationId: string): (() => Promise<void>) | undefined => {
    const station = stationOf(catalog, stationId)
    if (station === undefined) return undefined
    return () =>
      client
        .repairStation(station.name)
        .then(({ sessionId }) => {
          openRepairSession(sessionId, stationId)
        })
        .catch(refuse)
  }
  const stageSettingsFor = (stationId: string): NonNullable<RegionStage["settings"]> | undefined => {
    const station = stationOf(catalog, stationId)
    const fix = stationFixFor(stationId)
    if (station === undefined || station.settings === undefined || fix === undefined) return undefined
    return {
      schema: station.settings.schema,
      values: station.settings.values,
      file: station.settings.file,
      machines: machineNames,
      ...(station.needsSetup === undefined ? {} : { needsSetup: station.needsSetup }),
      configure: (values) => client.configureStation(station.name, values).then(() => refreshStations()),
      fix,
    }
  }
  const stageFor = (stationId: string): RegionStage => {
    const standing = treeRef.current
    const desks = standing === null ? [] : treeTabs(standing).filter((id) => {
      const tabRef = decodeTab(id)
      return tabRef.kind === "desk" && tabRef.stationId === stationId
    })
    const focusedActive = focusedTile?.active ?? null
    const staged = desks.includes(focusedActive ?? "") ? focusedActive : (desks[0] ?? null)
    const tabRef = staged === null ? null : decodeTab(staged)
    const settings = stageSettingsFor(stationId)
    return {
      key: tabRef !== null && tabRef.kind === "desk" ? tabRef.key : null,
      open: (key, how) => openTab(deskTab(stationId, key), how),
      openCommandCenter: (mode) => {
        const opening = ++commandCenterOpening.current
        setPalette({ query: "", mode, opening })
        return () => setPalette((held) => held?.opening === opening ? null : held)
      },
      registerCommandCenter: (mode) => {
        stationCommandModes.current.set(stationId, mode)
        return () => {
          if (stationCommandModes.current.get(stationId) === mode) stationCommandModes.current.delete(stationId)
        }
      },
      close: () => {
        if (staged !== null) closeTab(staged)
      },
      /* Take me to this session's place (DK-09): its own station's desk,
         in whichever placement was asked for. A PR's lane worker, a shell,
         a subagent card and the default interior's rows all land where the
         Workers row lands — the desk — and no row chooses any more. */
      openSession: (sessionId, how, options) => {
        const place = sessionPlace(sessionId)
        if (place === null) return
        if (options !== undefined) void client.chat.draft(sessionId, options.compose).catch(refuse)
        openTab(place, how)
      },
      openDesk: (target, how = "replace") => openTab(deskTab(target.station, target.desk), how),
      openStation: (stationId, how = "replace") => {
        if (!stations.some((station) => station.id === stationId)) {
          refuse(new Error(`No station "${stationId}" is on the board.`))
          return
        }
        openTab(pageTab(stationId), how)
      },
      dispatchStation: (stationId, action, input) => client.dispatchAction(stationId, action, input),
      ...(settings === undefined ? {} : { settings }),
      menuFor: rowMenu?.row.sessionId ?? null,
      focusRow: (sessionId) => {
        focusedRow.current = sessionId
      },
      sessionMenu: (sessionId, at) => {
        const session = sessionsById.get(sessionId)?.session
        const place = sessionPlace(sessionId)
        if (session === undefined || place === null) return
        const opening = rowMenu?.row.sessionId !== sessionId
        closeMenus()
        if (!opening) return
        setRowMenu({
          row: {
            /* The tab the row itself opens (DK-09): every row opens the
               session's desk, so its ⋯ splits and renames that desk. The
               `opens` this took under DK-05 is gone with the second
               destination it chose between. */
            tab: place,
            name: session.displayName,
            state: sessionState(session),
            sessionId,
          },
          at,
        })
      },
      ...(openRequests[stationId] === undefined ? {} : { openRequest: openRequests[stationId] }),
      consumeOpenRequest: (id) => consumeOpenRequest(stationId, id),
      ...(intakeRequests[stationId] === undefined ? {} : { intakeRequest: intakeRequests[stationId] }),
      consumeIntake: () => {
        const standing = intakeRequests[stationId]
        if (standing !== undefined) consumeIntake(stationId, standing.id)
      },
    }
  }

  /* Settings, opened on one section: a pane remounts the page there; the
     phone's section is a tab of its own (ledger 252). */
  const openSettingsAt = (section: SettingsSection, at?: readonly number[]) => {
    setSettingsSection(section)
    openTab(phone ? settingsTab(section) : SETTINGS_TAB, "replace", at)
  }
  /* The one 'New station…' affordance (CB-01): the shipped Station
     builder's page once it is discovered; else Settings › Stations, where
     installing it is offered. ⌘K's row, the empty stage's verb and the
     phone's empty Home all land here. */
  const newStation = (at?: readonly number[]) => {
    const builder = builderStationIdOn(stations)
    if (builder !== undefined) openTab(pageTab(builder), "replace", at)
    else openSettingsAt("stations", at)
  }

  /* ————— ⌘K ————— */
  const panes = tree === null ? [] : tilePaths(tree).map((path) => ({ path, label: tabFacts(tileAtPath(tree, path)?.active ?? "").label }))
  const paletteAt = palette?.here ?? focusedPath
  const focusedIndex = paletteAt === null ? 0 : Math.max(0, panes.findIndex((pane) => isPath(pane.path, paletteAt)))
  const pendingIds = stations.filter((station) => station.pendingVersion !== null).map((station) => station.id)
  /* The facts a session's menu reads — the ⋯, the row's right-click and
     ⌘K's Verbs all read the same ones (CK-04). */
  const sessionMenuFacts = (session: TendBoardSession): SessionMenuFacts => ({
    resting: !session.alive,
    hasSheet: Object.keys(session.conversation?.boards ?? {}).length > 0,
    detached: detachedSessionIds.has(session.id),
    phone,
  })
  /* `paletteWorld` stands below, after the tab menus it reads. */
  const runPalette = (entry: PaletteEntry, beside: boolean) => {
    /* A pane's + scopes the palette to that pane: every verb acts there. */
    const here = palette?.here
    const at = here ?? focusedPathRef.current
    setPalette(null)
    switch (entry.run.kind) {
      case "split":
        split(entry.run.edge, at ?? undefined)
        return
      case "move-to-pane": {
        const standing = treeRef.current
        const activeId = standing === null || at === null ? undefined : tileAtPath(standing, at)?.active
        if (standing === null || activeId === undefined) return
        const next = placeTab(standing, activeId, entry.run.path)
        if (next !== null) show(next, activeId)
        return
      }
      case "open":
        openTab(entry.run.tab, beside ? "beside" : "replace", here)
        return
      case "new-session": {
        const stationId = entry.run.stationId
        openTab(pageTab(stationId), beside ? "beside" : "replace", here)
        startPrimary(stationId)
        return
      }
      case "action": {
        /* A bare verb runs — with the row's input when it is a row's press
           (CK-04); one that needs a form opens the page, where its intake
           is (ledger 177 — per-action forms are not built). */
        const { stationId, action, bare, input } = entry.run
        if (bare) void client.dispatchAction(stationId, action, input ?? {}).catch(refuse)
        else openTab(pageTab(stationId), beside ? "beside" : "replace", here)
        return
      }
      case "session-verb": {
        /* The same functions the ⋯ menu runs (CK-04): archive from ⌘K is
           archive from the row. */
        const verbs = sessionVerbsFor(entry.run.sessionId)
        if (verbs !== null) runSessionVerb(verbs, entry.run.verb)
        return
      }
      case "tab-verb": {
        /* The tab menu's own close block (CK-04), on the tab in front of the
           pane ⌘K acts in — one list, one set of handlers. */
        const standing = treeRef.current
        const tile = standing === null || at === null ? null : tileAtPath(standing, at)
        if (tile !== null) runTabCloseVerb(tile.active, entry.run.verb)
        return
      }
      case "add-station":
        /* The builder's page, or where installing it is offered (TDA-04 /
           TDA-18, CB-01). */
        newStation(here)
        return
      case "docs":
        openDocs()
        return
      case "reload":
        onReload(pendingIds)
        return
      case "home-layout":
        goHome()
        return
      case "save-home": {
        const standing = treeRef.current
        if (standing !== null) {
          setHomeLayout(standing)
          toast("Saved as Home")
        }
        return
      }
    }
  }

  /* ————— the keys ————— */
  /* The focused pane's sheet, open beside its chat: its tool letters win
     over the header's bare R (h4). */
  /** The session in front of the focused pane, whichever tab holds it. */
  const focusedSession = (): string | null => (focusedTile === null ? null : sessionOfTab(focusedTile.active))
  const focusedSheetOpen = (() => {
    const of = focusedSession()
    const found = of === null ? undefined : sessionsById.get(of)
    return found !== undefined && sheetOpen(found.session) && !detachedSessionIds.has(found.session.id)
  })()
  const sheetOpenRef = useRef(focusedSheetOpen)
  sheetOpenRef.current = focusedSheetOpen
  const commands = useRef<(command: ShellCommand) => void>(() => {})
  commands.current = (command) => {
    switch (command.kind) {
      case "palette": {
        const active = focusedTile?.active
        const ref = active === undefined ? null : decodeTab(active)
        const stationMode = ref?.kind === "page" ? stationCommandModes.current.get(ref.stationId) : undefined
        if (stationMode !== undefined) {
          if (palette !== null) setPalette(null)
          else {
            try {
              setPalette({ query: "", mode: stationMode(), opening: ++commandCenterOpening.current })
            } catch (error) {
              refuse(error)
            }
          }
          return
        }
        /* The row under the ring is read now (CK-04): the palette's input
           takes focus next and the row is forgotten (WK-03). */
        const session = focusedRowSession()
        setPalette((open) => (open === null ? { query: "", session } : null))
        return
      }
      case "sidebar":
        if (fixed === undefined) setRailFolded(preferences.railFolded !== true)
        return
      case "split":
        split(command.edge)
        return
      case "close-tab":
        if (focusedTile !== null) closeTab(focusedTile.active)
        return
      case "focus-pane":
        focusPane(command.index)
        return
      case "tab":
        stepTab(command.delta)
        return
      case "sheet": {
        const of = focusedSession()
        if (of !== null) toggleSheet(of)
        return
      }
      case "archive": {
        /* The focused row wins over the pane's tab (WK-03): the ring is on
           the row, so ⌘E / ⌫ archive what the ring is on. Only archive reads
           the row — rename and the sheet act on a desk's own furniture (its
           name field, its board), which a row does not show. */
        const of = focusedRowSession() ?? focusedSession()
        const found = of === null ? undefined : sessionsById.get(of)
        if (found !== undefined) archiveSession(found.session)
        return
      }
      case "rename": {
        const of = focusedSession()
        if (of !== null) {
          setRenameRequests((current) => ({ ...current, [of]: (current[of] ?? 0) + 1 }))
        }
        return
      }
      case "settings":
        openTab(SETTINGS_TAB)
        return
      case "history":
        walkRef.current(command.delta)
        return
      case "reload":
        if (pendingIds.length > 0) onReload(pendingIds)
        else toast("Every station is current")
        return
    }
  }
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      const target = event.target instanceof HTMLElement ? event.target : null
      /* Surfaces that own their keys keep them: the terminal, a dialog. */
      const owned =
        target !== null && target.closest("[data-terminal], [role='dialog'], [role='alertdialog']") !== null
      const command = shellCommandOf(event, ownsLetters(event.target), sheetOpenRef.current, focusedRowSession() !== null)
      if (command === null) return
      if (owned && !escapesOwnedSurface(event)) return
      event.preventDefault()
      commands.current(command)
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [])

  /* ————— the peek (⌘B, rail-peek.ts) ————— */
  /* The two rests one pointer keeps as it crosses the rail, held together
     so the bookkeeping never scatters: the dwell before the column comes
     out, and the grace after it goes back. */
  const peekTimers = useRef<PeekRests>({ open: null, close: null })
  useEffect(() => {
    /* A finger has no hover: the tablet's slide-over and its edge swipe
       already stand, so the peek arms for a pointer only. */
    if (!railFolded || screen.touch || phone || slideOver) {
      setPeeking(false)
      return
    }
    const clear = () => {
      if (peekTimers.current.open !== null) timers.clearTimeout(peekTimers.current.open)
      if (peekTimers.current.close !== null) timers.clearTimeout(peekTimers.current.close)
      peekTimers.current = { open: null, close: null }
    }
    const onMove = (event: globalThis.PointerEvent) => {
      if (event.pointerType === "touch" || event.pointerType === "pen") return
      const move = peekMoveAt(event.clientX, { columnWidth, peeking })
      const rest = peekRestFor(move, peekTimers.current)
      if (rest === "keep") return
      if (rest === "clear") {
        clear()
        return
      }
      clear()
      if (rest === "open") {
        peekTimers.current = { open: timers.setTimeout(() => setPeeking(true), PEEK_DWELL_MS), close: null }
        return
      }
      peekTimers.current = { open: null, close: timers.setTimeout(() => setPeeking(false), PEEK_GRACE_MS) }
    }
    /* A pointer out the window's own edge fires no further moves, and a
       blur takes the hand clean away: either way there is nothing left to
       read, so the column goes back at once — carry's drag listens for the
       same blur for the same reason. */
    const onLeave = () => {
      clear()
      setPeeking(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      onLeave()
    }
    window.addEventListener("pointermove", onMove)
    window.addEventListener("blur", onLeave)
    document.documentElement.addEventListener("pointerleave", onLeave)
    window.addEventListener("keydown", onKey)
    return () => {
      clear()
      window.removeEventListener("pointermove", onMove)
      window.removeEventListener("blur", onLeave)
      document.documentElement.removeEventListener("pointerleave", onLeave)
      window.removeEventListener("keydown", onKey)
    }
  }, [railFolded, screen.touch, phone, slideOver, railWidth, columnWidth, peeking, timers])

  /* ————— the drag ————— */
  const drag = usePaneDrag(root, ({ tabId, target, outside }) => {
    const standing = treeRef.current
    if (onePane) return
    if (outside !== null) {
      const tabRef = decodeTab(tabId)
      if (tabRef.kind === "page" && onDetachStation !== undefined) onDetachStation(tabRef.stationId, outside)
      return
    }
    if (target === null) return
    if (standing === null) {
      writeTree({ kind: "tile", tabs: [tabId], active: tabId })
      focusTab(tabId)
      return
    }
    const next =
      target.kind === "edge"
        ? splitTileWith(standing, target.path, target.edge, tabId, target.rect)
        : placeTab(standing, tabId, target.path, target.beforeTabId)
    if (next === null) {
      if (target.kind === "edge") toast("Too narrow to split")
      return
    }
    show(next, tabId)
  })
  const dropTarget = initial?.drop?.target ?? drag.target
  const ghost = initial?.drop === undefined ? drag.ghost : { ...initial.drop.ghost, tabId: "", state: "needs" as const }

  /* ————— what a tab is ————— */
  function tabFacts(tabId: string): TabFacts {
    const tabRef = decodeTab(tabId)
    switch (tabRef.kind) {
      case "session":
      case "terminal": {
        const found = sessionsById.get(tabRef.sessionId)
        if (found === undefined) return { label: tabRef.sessionId, kind: tabRef.kind === "terminal" ? "term" : "session", state: "gone" }
        const { session } = found
        return {
          /* The session's literal display name (h6, h11). */
          label: session.displayName.length > 0 ? session.displayName : session.id,
          ...(session.subtitle === undefined ? {} : { subtitle: session.subtitle }),
          /* A shell (no conversation) is a terminal tab (page 5 G7). */
          kind: tabRef.kind === "terminal" || session.conversation === undefined ? "term" : "session",
          state: lostTerminals.has(session.id) ? "lost" : sessionState(session),
        }
      }
      case "page": {
        const station = stationsById.get(tabRef.stationId)
        return {
          label: station?.title ?? tabRef.stationId,
          kind: "station",
          ...(station === undefined ? {} : { icon: stationIcon(station) }),
        }
      }
      case "desk": {
        /* Search-only destinations are not required to occupy the sidebar. */
        const presentation = stationsById.get(tabRef.stationId)?.presentation
        const row = [...(presentation?.navigation?.rows ?? []), ...(presentation?.search?.flatMap((section) => section.rows) ?? [])].find(
          (row) => "desk" in row.target && row.target.desk === tabRef.key,
        )
        /* A desk keyed by a session and named by no row is that session's
           own desk (DK-09): the tab wears the worker's name and dot rather
           than the key nobody wrote. */
        /* `session:<id>` is the key (DK-09); a tree saved before that
           spelling holds the bare id, and that tab keeps its name too. */
        const of = sessionOfKey(tabRef.key) ?? tabRef.key
        const session = sessionsById.get(of)?.session
        /* Only Tend's canonical session route, verified in this context,
           supplies metadata. The legacy bare-key name fallback above
           cannot turn an arbitrary authored desk into a session. */
        const canonicalId = sessionOfKey(tabRef.key)
        const verifiedSession = canonicalId === null ? undefined : stationsById.get(tabRef.stationId)?.sessions.find((candidate) => candidate.id === canonicalId)
        const sessionRow = verifiedSession === undefined ? undefined : [...(presentation?.navigation?.rows ?? []), ...(presentation?.search?.flatMap((section) => section.rows) ?? [])].find((candidate) => "session" in candidate.target && candidate.target.session === verifiedSession.id)
        const subtitle = row?.subtitle ?? sessionRow?.subtitle ?? verifiedSession?.subtitle
        const state = row?.state ?? (session === undefined ? undefined : lostTerminals.has(session.id) ? "lost" : sessionState(session))
        return {
          label: row?.title ?? (session === undefined ? (presentation?.search === undefined ? undefined : stationsById.get(tabRef.stationId)?.title) ?? tabRef.key : session.displayName.length > 0 ? session.displayName : session.id),
          kind: "desk",
          ...(subtitle === undefined ? {} : { subtitle }),
          ...(state === undefined ? {} : { state }),
        }
      }
      case "home":
        return { label: "Home", kind: "home" }
      case "archive":
        return { label: "Archive", kind: "archive" }
      case "settings":
        return { label: tabRef.section === undefined ? "Settings" : settingsSectionLabel(tabRef.section), kind: "settings" }
      case "empty":
        return { label: "New tab", kind: "empty" }
    }
  }

  /* Sessions open in a pane right now: their board cards wear the ring. */
  const openSessionIds = useMemo(
    /* A desk keyed by a session is that session, open (DK-09). */
    () => new Set(tabs.flatMap((id) => sessionOfTab(id) ?? [])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tabs.join("\u0000")],
  )
  /* The bar's facts every page tab takes on the phone (h7) and the tablet's
     slide-over (T3: the handle's inset). */
  const barOf = (nav: PaneNav) => ({ phone, nav: phone ? nav : undefined })
  /**
   * A ref the session carries, as the chip in its header (L1): the id as
   * the text, the url as the tooltip, and the glyph of where a press goes —
   * the target station's own icon when the ref names a desk on the board,
   * the door out when only a url is carried. A press opens the desk (beside
   * on ⌘) or the url — a url ref is a link, so ⌘-click and copy-link work
   * too; a ref with neither is a chip that says its id.
   */
  const refChipOf = (ref: WireSessionRef, path: readonly number[]): RefChip => {
    const label = ref.id
    const title = ref.url === undefined ? {} : { title: ref.url }
    const targetStation = ref.target === undefined ? undefined : stationsById.get(ref.target.station)
    if (ref.target !== undefined && targetStation !== undefined) {
      const { station, desk } = ref.target
      return { label, ...title, icon: stationIcon(targetStation), onJump: (how) => openTab(deskTab(station, desk), how, path) }
    }
    if (ref.url !== undefined) {
      const url = ref.url
      return { label, ...title, icon: "external", href: url, onJump: () => openOutside(url) }
    }
    return { label, icon: "external" }
  }
  /**
   * A session, whole: the header with every verb over the chat, its sheet
   * and a shell's terminal. It is what a session tab holds, and — where a
   * station's view has no desk of its own — what that session's desk holds
   * too (DK-09), so nothing a session tab carried is lost by opening a desk
   * instead: the deletion is of the second destination, not of the surface.
   */
  const sessionBody = (
    session: TendBoardSession,
    station: TendBoardStation,
    path: readonly number[],
    active: boolean,
    nav: PaneNav,
  ): ReactNode => {
    const detached = detachedSessionIds.has(session.id)
    const chip = linkChipOf(session.id, stations)
    /* A child's parent (G22b): the jump-back chip — the wire's tether,
       the roster for older sessions. */
    const parentId = childrenIndexOf(station.presentation, station.sessions).get(session.id)?.parent
    const parent = parentId === undefined || parentId === session.id ? undefined : sessionsById.get(parentId)?.session
    const refs = (session.refs ?? []).map((ref) => refChipOf(ref, path))
    return (
      <SessionPane
        key={session.id}
        session={session}
        station={station}
        stations={stations}
        detached={detached}
        lost={lostTerminals.has(session.id)}
        sheetOpen={sheetOpen(session)}
        {...(chip === undefined ? {} : { link: { board: chip.board, box: chip.box, title: `${chip.board} › ${chip.words}`, onJump: () => jumpToShape(chip) } })}
        {...(parent === undefined || sessionPlace(parent.id) === null ? {} : { parent: { name: parent.displayName.length > 0 ? parent.displayName : parent.id, onJump: () => openTab(sessionPlace(parent.id)!, "replace", path) } })}
        {...(refs.length === 0 ? {} : { refs })}
        {...barOf(nav)}
        renameRequest={renameRequests[session.id] ?? 0}
        {...(boardRequests[session.id] === undefined ? {} : { boardRequest: boardRequests[session.id] })}
        consumeBoardRequest={(id) => consumeBoardRequest(session.id, id)}
        verbs={{
          rename: (name) => void client.sessions.rename(session.id, { displayName: name }).catch(refuse),
          split: (edge) => split(edge, path),
          board: () => toggleSheet(session.id),
          move: (stationId) => void client.sessions.move(session.id, stationId).catch(refuse),
          copyId: () => copyId(session.id),
          archive: () => archiveSession(session),
          revive: () => void client.sessions.revive(session.id).catch(refuse),
          openInWindow: () => openInWindow(session),
        }}
      >
        <div className="flex min-h-0 min-w-0 flex-1 flex-col [&>.stage]:h-auto! [&>.stage]:min-h-0 [&>.stage]:flex-1 [&>.stage]:gap-0 [&>.stage]:p-0!">
          {renderSession(session, station, {
            active,
            boards: sheetOpen(session) && !detached,
            onOpenSession: (id, how) => openSessionNow(id, how, path),
            onDragSession: (id, event, card) => {
              const place = sessionPlace(id)
              if (fixed !== undefined || onePane || place === null) return
              drag.begin(event, { tabId: place, label: card.label, state: card.state })
            },
            onTerminalState: (status) =>
              setLostTerminals((held) => {
                if ((status === "failed") === held.has(session.id)) return held
                const next = new Set(held)
                if (status === "failed") next.add(session.id)
                else next.delete(session.id)
                return next
              }),
            sheet: {
              ...(detached
                ? {
                    detached: {
                      ...(monitorOf?.(session.id) === undefined ? {} : { monitor: monitorOf(session.id)! }),
                      onBringBack: () => onBringBack?.(session.id),
                    },
                  }
                : {}),
              focused: isPath(focusedPath, path),
              openSessionIds,
              ...(station.presentation?.boardIntake === undefined ? {} : { onDelegate: (shape: BoardShape, boardId: string) => delegateFromShape(session, station, shape, boardId, path) }),
              keys: hardwareKeys,
            },
          })}
        </div>
      </SessionPane>
    )
  }

  const renderBody = (tabId: string, path: readonly number[], active: boolean, nav: PaneNav): ReactNode => {
    const tabRef = decodeTab(tabId)
    switch (tabRef.kind) {
      case "session":
      case "terminal": {
        const found = sessionsById.get(tabRef.sessionId)
        if (found === undefined) {
          return <Banner tone="lost">This session left the board</Banner>
        }
        return sessionBody(found.session, found.station, path, active, nav)
      }
      case "page": {
        const station = stationsById.get(tabRef.stationId)
        if (station === undefined) return <Banner tone="lost">This station left the board</Banner>
        const stage = stageFor(station.id)
        const fix = stationFixFor(station.id)
        return (
          <StationPage
            now={now}
            station={station}
            pin={machinePins.get(station.id)}
            client={client}
            verbs={stationVerbs(station)}
            onRefuse={refuse}
            onRetry={() => sidebarHandlers.onRetryFrame(station.id)}
            names={requestNames}
            {...(fix === undefined ? {} : { onFix: () => void fix() })}
            renderBody={(host) => renderPage(station.id, host, stage)}
            onOpen={(key) => requestOpen(station.id, key)}
            {...barOf(nav)}
          />
        )
      }
      case "desk": {
        if (!stationsById.has(tabRef.stationId)) return <Banner tone="lost">This station left the board</Banner>
        /* A desk key naming a session (DK-09) carries the session itself,
           for a view with no desk to put it on. The shell renders it — a
           desk is furniture, and this one is the session view. */
        const of = sessionOfKey(tabRef.key)
        const held = of === null ? undefined : sessionsById.get(of)
        /* The desk's header is the view's own (the prs station); the phone's
           bar with ‹ › stands above it (page 5 G4 draws one bar — ledger). */
        return renderDesk(tabRef.stationId, tabRef.key, stageFor(tabRef.stationId), active, {
          ...(phone ? { header: <PageHeader title={tabFacts(tabId).label} sub={stationsById.get(tabRef.stationId)?.title} {...barOf(nav)} /> } : {}),
          ...(held === undefined ? {} : { session: () => sessionBody(held.session, held.station, path, active, nav) }),
          /* The shell's Open board for this session, for a view's own desk
             to answer (DK-09); the session surface above answers its own. */
          ...(of === null || boardRequests[of] === undefined ? {} : { boardRequest: boardRequests[of] }),
          ...(of === null ? {} : { consumeBoardRequest: (id: number) => consumeBoardRequest(of, id) }),
        })
      }
      case "home":
        return (
          <HomePage
            /* One pane on this screen: no split or move-to-pane rows. */
            sectionsOf={(query) =>
              paletteSections(query, paletteWorld).map((section) =>
                onePane ? { ...section, rows: section.rows.filter((row) => row.run.kind !== "split" && row.run.kind !== "move-to-pane") } : section,
              )
            }
            onRun={runPalette}
            {...barOf(nav)}
          />
        )
      case "archive":
        return <ArchiveTab client={client} state={state} stations={stations} bar={barOf(nav)} />
      case "settings": {
        /* The section the page opens on: the one a press chose, else the one
           the tab itself names (a desktop tab restored on a section, the
           harness's Settings › Stations). */
        const openingSection = settingsSection ?? (isSettingsSection(tabRef.section) ? tabRef.section : undefined)
        return (
          <SettingsPage
            key={openingSection ?? "settings"}
            /* The phone: a section is a tab of its own (ledger 252), so ‹ walks
               back to the index like every other page. */
            {...(phone ? { section: tabRef.section ?? null, onSection: (section) => openTab(section === null ? SETTINGS_TAB : settingsTab(section), "replace", path) } : {})}
            client={client}
            settings={state.settings}
            {...(state.initialSources === undefined ? {} : { initialSources: state.initialSources })}
            boardStations={stations}
            stations={catalog}
            stationsDirectory={stationsDirectory}
            {...(stationsRefusal === null ? {} : { stationsRefusal })}
            pins={snapshot?.machinePins ?? []}
            reloading={reloading}
            releasing={releasing}
            onReload={(stationId) => onReload([stationId])}
            onRelease={(stationId) => void onRelease(stationId).catch(refuse)}
            onOpenStation={(stationId) => openTab(pageTab(stationId), "replace", path)}
            ownSettingsOf={(stationId) => {
              const opens = stationsById.get(stationId)?.presentation?.configure?.opens
              if (opens === undefined) return null
              return () => {
                openTab(pageTab(stationId), "replace", path)
                requestOpen(stationId, opens)
              }
            }}
            onOpenSession={(sessionId, stationId) => {
              openRepairSession(sessionId, stationId, path)
            }}
            onRefreshStations={refreshStations}
            {...(directorySuggestions === undefined ? {} : { directorySuggestions })}
            {...barOf(nav)}
            {...(openingSection === undefined ? {} : { initialSection: openingSection })}
          />
        )
      }
      case "empty":
        return (
          <div className="flex flex-1 items-center justify-center">
            <Press kind="quiet" icon="search" onClick={() => setPalette({ query: "", here: path })}>
              Jump to… <Kbd>⌘K</Kbd>
            </Press>
          </div>
        )
    }
  }

  /* ————— the panes' handlers ————— */
  const sidebarToggle = slideOver ? <IconButton name="panel_left" label="Sidebar" size={16} box={28} onClick={() => setSidebarOpen(true)} /> : undefined
  const paneHandlers: PaneTreeHandlers = {
    ...(sidebarToggle === undefined ? {} : { firstStripLeading: sidebarToggle }),
    tabOf: tabFacts,
    renderBody,
    closable: fixed === undefined,
    onFocus: (path) => {
      const tile = tree === null ? null : tileAtPath(tree, path)
      if (tile !== null) focusTab(tile.active)
    },
    onSelectTab: (tabId) => {
      const standing = treeRef.current
      if (standing === null) return
      show(activateTab(standing, tabId), tabId)
    },
    navOf,
    onePane,
    bare: phone,
    onCloseTab: closeTab,
    onAdd: (path) => setPalette({ query: "", here: path }),
    onSplit: (path) => split("right", path),
    onMore: (path) => {
      closeMenus()
      setPaneMenuPath((open) => (isPath(open, path) ? null : path))
    },
    paneMenu: (path): readonly MenuItem[] => {
      const tile = tree === null ? null : tileAtPath(tree, path)
      const activeRef = tile === null ? null : decodeTab(tile.active)
      return [
        {
          label: "Close others",
          disabled: tile === null || tile.tabs.length < 2,
          onSelect: closing(() => {
            const standing = treeRef.current
            if (standing === null || tile === null) return
            const next = closeOtherTabs(standing, path, tile.active)
            if (next !== standing) writeTree(next)
          }),
        },
        {
          label: "Close pane",
          disabled: fixed !== undefined,
          onSelect: closing(() => {
            const standing = treeRef.current
            if (standing === null) return
            const next = closeTile(standing, path)
            writeTree(next)
            focusTab(firstActive(next))
          }),
        },
        {
          label: "Move to new window",
          disabled: activeRef?.kind !== "page" || onDetachStation === undefined,
          title:
            onDetachStation === undefined
              ? "No window shell here"
              : activeRef?.kind === "page"
                ? undefined
                : "Only a station page can move yet",
          onSelect: closing(() => {
            if (activeRef?.kind === "page" && onDetachStation !== undefined) {
              onDetachStation(activeRef.stationId, { x: window.screenX + 80, y: window.screenY + 80 })
            }
          }),
        },
      ]
    },
    onTabPointerDown: (tabId, event) => {
      if (fixed !== undefined || onePane) return
      const facts = tabFacts(tabId)
      drag.begin(event, { tabId, label: facts.label, ...(facts.state === undefined ? {} : { state: facts.state }) })
    },
    onTabContextMenu: (tabId, event) => {
      /* Every tab has a menu — at least the close verbs (Brian's freebies
         2026-09-11; DK-09 left a session's desk tab with none). Only the
         empty pane's placeholder tab has nothing to say. */
      if (decodeTab(tabId).kind === "empty") return
      event.preventDefault()
      closeMenus()
      setTabMenu({ tabId, at: { x: event.clientX, y: event.clientY } })
    },
    onAdjust: (path, index, deltaRatio, minRatio) => {
      const standing = treeRef.current
      if (standing === null) return
      const next = adjustDivider(standing, path, index, deltaRatio, minRatio)
      if (next !== standing) writeTree(next)
    },
    onEqualize: (path) => {
      const standing = treeRef.current
      if (standing === null) return
      const next = equalizeSplit(standing, path)
      if (next !== standing) writeTree(next)
    },
  }

  /* ————— the sidebar ————— */
  /* UX-09 (TDA-01): a view that failed in the renderer is the section's
     cue — the dot beside its count — never a word shouting from the rail. */
  const viewFailures = useViewFailures()
  const sections = sidebarSections({
    stations: listed,
    machinePins,
    folded: preferences.collapsedStationIds,
    expanded,
    detachedSessionIds,
    /* The rows' ages move on an idle board (ledger 210 #11): one tick a
       minute for the whole shell, not a timer per row. */
    now,
    viewFailures,
    ...(preferences.stationOrder === undefined ? {} : { order: preferences.stationOrder }),
    ...(phone ? { budget: PHONE_SIDEBAR_ROW_BUDGET } : {}),
  })
  const machines = new Set([...machinePins.values()].map((pin) => pin.pinned)).size
  const openRow = (row: SidebarRowModel, event: MouseEvent<HTMLElement>) => {
    if (drag.consumedClick()) return
    openTab(row.tab, event.metaKey || event.ctrlKey ? "tab" : "replace")
  }
  const sidebarHandlers = {
    onCollapse: () => setRailFolded(preferences.railFolded !== true),
    /* The phone's bar keeps a search press: the same Home page (rulings 4). */
    onJump: () => (phone ? openTab(HOME_TAB) : setPalette({ query: "" })),
    /* The mark's click = the Home page (rulings 4, G19-C). */
    onHome: () => openTab(HOME_TAB),
    onArchive: () => openTab(ARCHIVE_TAB),
    onSettings: () => {
      setSettingsSection(null)
      openTab(SETTINGS_TAB)
    },
    onMachines: () => openSettingsAt("machines"),
    /* The phone's empty Home (TDA-04, CB-01): the one New station… hand. */
    onAddStation: () => newStation(),
    onRow: openRow,
    onRowMenu: (row: SidebarRowModel, event: MouseEvent<HTMLElement>) => {
      event.preventDefault()
      closeMenus()
      setRowMenu({ row, at: { x: event.clientX, y: event.clientY } })
    },
    onRowPointerDown: (row: SidebarRowModel, event: Parameters<typeof drag.begin>[0]) => {
      if (!onePane) drag.begin(event, { tabId: row.tab, label: row.name, state: row.state })
    },
    onRowLongPress: (row: SidebarRowModel, event: { readonly clientX: number; readonly clientY: number }) => {
      closeMenus()
      setRowMenu({ row, at: { x: event.clientX, y: event.clientY } })
    },
    onToggleSection: (stationId: string) =>
      setStationCollapsed(stationId, !preferences.collapsedStationIds.has(stationId)),
    onExpandSection: (stationId: string, open: boolean) =>
      setExpanded((current) => {
        const next = new Set(current)
        if (open) next.add(stationId)
        else next.delete(stationId)
        return next
      }),
    /* The section's + says 'Add to <station>' (ledger 177): the page opens
       WITH its intake, the same road ⌘K's primary action takes — a press
       that only opened the page said add and did open (TDA-04's family). */
    onAdd: (stationId: string) => {
      openTab(pageTab(stationId))
      startPrimary(stationId)
    },
    onOpenPage: (stationId: string) => openTab(pageTab(stationId)),
    onSectionMore: (stationId: string, anchor: HTMLElement) => {
      const opening = sectionMenu?.stationId !== stationId
      closeMenus()
      if (!opening) return
      const rect = anchor.getBoundingClientRect()
      setSectionMenu({ stationId, at: { x: rect.left, y: rect.bottom + 2 } })
    },
    onSectionMenu: (stationId: string, event: MouseEvent<HTMLElement>) => {
      event.preventDefault()
      closeMenus()
      setSectionMenu({ stationId, at: { x: event.clientX, y: event.clientY } })
    },
    onRetryFrame: (stationId: string) => {
      const station = stationsById.get(stationId)
      if (station !== undefined && station.pendingVersion !== null) onReload([stationId])
      else void client.retry().catch(refuse)
    },
  }

  /* ————— menus as data ————— */
  const sectionMenuItems = (stationId: string): readonly MenuEntry[] => {
    const station = stationsById.get(stationId)
    if (station === undefined) return []
    const pin = machinePins.get(stationId)
    const adrift = pin !== undefined && pin.declared !== null && pin.declared !== pin.pinned
    return contextMenuItems(
      {
        from: "sidebar",
        ...(station.defaults?.model === undefined ? {} : { defaultModel: station.defaults.model.modelId }),
        ...(pin === undefined ? {} : { machine: pin.pinned }),
        ...(adrift
          ? { adrift: { declared: pin.declared!, liveSessions: station.sessions.filter((session) => session.alive).length } }
          : {}),
        pending: station.pendingVersion !== null && !reloading.has(stationId),
        resting: restingSessionsOf(station).length,
      },
      closingVerbs(stationVerbs(station), closeMenus),
    )
  }
  /* A session's verbs from outside its pane — the row's right-click, the
     tab's, ⌘K's Verbs (CK-04): one set of functions, each opening the
     session where the header would already be. Move to… is the row menu's
     submenu; ⌘K never runs it (menus.ts marks it). */
  const sessionVerbsFor = (sessionId: string): SessionMenuVerbs | null => {
    const found = sessionsById.get(sessionId)
    if (found === undefined) return null
    const { session } = found
    const tabId = sessionDeskTab(found.station.id, sessionId)
    const openSplit = (edge: SplitEdge) => {
      const standing = treeRef.current
      const path = focusedPathRef.current
      if (standing === null || path === null) {
        openTab(tabId)
        return
      }
      const next = splitTileWith(standing, path, edge, tabId, paneSize(path))
      if (next === null) {
        toast("Too narrow to split")
        return
      }
      writeTree(next)
      focusTab(tabId)
    }
    return {
      rename: () => {
        setRenaming(sessionId)
      },
      split: openSplit,
      /* The desk this lands on decides what its board is: the pane's sheet
         or a view's region (DK-09). The shell asks rather than toggling the
         sheet itself, which a view's desk never reads. */
      board: () => {
        openTab(tabId)
        requestBoard(sessionId)
      },
      move: () => setRowMenu((current) => (current === null ? null : { ...current, move: true })),
      copyId: () => copyId(sessionId),
      archive: () => archiveSession(session),
      revive: () => void client.sessions.revive(sessionId).catch(refuse),
      openInWindow: () => openInWindow(session),
    }
  }
  /* A session row's right-click is the session header's ⋯ (h2): the same
     verbs, opening the session where the header would already be. */
  const sessionRowMenuItems = (sessionId: string): readonly MenuEntry[] => {
    const found = sessionsById.get(sessionId)
    const verbs = sessionVerbsFor(sessionId)
    if (found === undefined || verbs === null) return []
    /* Every pick closes the menu but Move to…, which opens its list in it. */
    return sessionMenuItems(sessionMenuFacts(found.session), { ...closingVerbs(verbs, closeMenus), move: verbs.move })
  }
  const moveMenuItems = (sessionId: string): readonly MenuItem[] => {
    const own = sessionsById.get(sessionId)?.station.id
    const others = stations.filter((candidate) => candidate.id !== own)
    return others.length === 0
      ? [{ label: "No other station", disabled: true }]
      : others.map((candidate) => ({
          label: candidate.title,
          onSelect: closing(() => void client.sessions.move(sessionId, candidate.id).catch(refuse)),
        }))
  }
  /** What a tab's close block can do (menus.ts `tabCloseVerbs`), read off
   *  the pane the tab stands in; a tab in no pane, or in a window of its
   *  own, holds every verb. */
  const tabCloseFacts = (tile: WorkspaceTile | null, tabId: string): TabCloseFacts => ({
    held: fixed !== undefined || tile === null,
    alone: tile === null || tile.tabs.length < 2,
    last: tile === null || tile.tabs[tile.tabs.length - 1] === tabId,
  })
  /** Run one close verb on a tab: the menu item and ⌘K's row both come
   *  through here. Each verb edits the pane the tab is in as it stands when
   *  picked, then hands focus to whatever that pane shows — the clicked tab
   *  when the active one was among the closed, else the pane's own front. */
  const runTabCloseVerb = (tabId: string, verb: TabCloseVerbId): void => {
    const inPane = (edit: (tree: WorkspaceTree, path: readonly number[]) => WorkspaceTree | null) =>
      closing(() => {
        const now = treeRef.current
        const at = now === null ? null : tilePathContaining(now, tabId)
        if (now === null || at === null) return
        const next = edit(now, at)
        if (next === now) return
        writeTree(next)
        focusTab((next === null ? null : (tileAtPath(next, at)?.active ?? null)) ?? firstActive(next))
      })
    switch (verb) {
      case "close-tab":
        return closing(() => closeTab(tabId))()
      case "close-others":
        return inPane((now, at) => closeOtherTabs(now, at, tabId))()
      case "close-right":
        return inPane((now, at) => closeTabsRightOf(now, at, tabId))()
      case "close-all":
        return inPane((now, at) => closeTile(now, at))()
    }
  }
  /** The close block every tab's menu ends on, drawn from the same list ⌘K
   *  lists (CK-04). */
  const tabCloseItems = (tabId: string): readonly MenuItem[] => {
    const path = tree === null ? null : tilePathContaining(tree, tabId)
    const tile = tree === null || path === null ? null : tileAtPath(tree, path)
    return tabCloseVerbs(tabCloseFacts(tile, tabId)).map(({ verb, label, kbd, title, disabled }) => ({
      label,
      ...(kbd === undefined ? {} : { kbd }),
      ...(title === undefined ? {} : { title }),
      disabled,
      onSelect: () => runTabCloseVerb(tabId, verb),
    }))
  }
  const tabMenuItems = (tabId: string): readonly MenuEntry[] => {
    const tabRef = decodeTab(tabId)
    const of = sessionOfTab(tabId)
    /* A session's tab — legacy `s:` or its desk — keeps the row's verbs,
       then the close block (DK-09 had left the desk tab with no menu). */
    if (of !== null) return [...sessionRowMenuItems(of), ...tabCloseItems(tabId)]
    if (tabRef.kind === "page") {
      const station = stationsById.get(tabRef.stationId)
      /* The sidebar's last slot is Open page; a tab's is the close block —
         the drawn menu (S2StationsMenu) plus Brian's verbs; 'Move to new
         window' is the pane's ⋯ alone (ledger 50). */
      return [...(station === undefined ? [] : sectionMenuItems(tabRef.stationId).slice(0, -1)), ...tabCloseItems(tabId)]
    }
    /* Home · Archive · Settings · a terminal · a desk that is no
       session's: the close block alone. */
    return tabCloseItems(tabId)
  }

  /* ————— ⌘K's world (CK-04) ————— */
  /* Verbs' subject: the row ⌘K opened over, else the session in front of
     the focused pane; the pane's tab, for an authored row's own presses;
     and what that tab's close block can do, so ⌘K's 'Close to the right'
     is the tab menu's. */
  const paletteSessionId = palette?.session ?? (focusedTile === null ? null : sessionOfTab(focusedTile.active))
  const paletteSession = paletteSessionId === null ? undefined : sessionsById.get(paletteSessionId)?.session
  const paletteWorld = {
    stations: listed,
    panes,
    focused: focusedIndex,
    pending: pendingIds.length,
    homeSaved,
    session: paletteSession === undefined ? null : { id: paletteSession.id, menu: sessionMenuFacts(paletteSession) },
    tab: focusedTile?.active ?? null,
    tabClose: focusedTile === null ? null : tabCloseFacts(focusedTile, focusedTile.active),
  }

  /* ————— the stage's states (h8) ————— */
  const lost = state.status === "unavailable"
  const skew = lost && state.issue.code === "daemon-build-skew"
  /* h8: the last board stays, dimmed and inert, under one banner with Retry;
     build skew is the same banner without it (retrying cannot change the
     binary on the far end). The word, never the daemon's sentence (h1;
     the sentence is the banner's tooltip). */
  /* A daemon the shell started again after it stopped on its own: the word
     while the board reconnects, gone with the next ready. */
  const restarted = state.status === "connecting" && state.recovery === "daemon-restarted"
  const banner = lost ? (
    <Banner tone="lost" title={state.issue.message} {...(skew ? {} : { onRetry: () => void client.retry().catch(refuse) })}>
      {skew ? "build skew" : "daemon lost"}
    </Banner>
  ) : restarted ? (
    <Banner tone="warn" busy title="Tend’s local service stopped unexpectedly and was started again; its log is daemon.log in the state directory.">
      daemon restarted
    </Banner>
  ) : null
  /* An inert stage takes no press; the capture handlers hold where a DOM
     without `inert` would not. */
  const swallow = lost
    ? (event: { preventDefault: () => void; stopPropagation: () => void }) => {
        event.preventDefault()
        event.stopPropagation()
      }
    : undefined
  /* One menu floats at a time: a section's ⋯, a sidebar row's, a tab's.
     A PR row has no session behind it, so it offers Open alone. */
  function floatingMenuOf(): ReactNode {
    if (sectionMenu !== null) {
      const station = stationsById.get(sectionMenu.stationId)
      const pin = machinePins.get(sectionMenu.stationId)
      return (
        <Menu
          items={sectionMenuItems(sectionMenu.stationId)}
          width={236}
          {...(station === undefined ? {} : { title: { icon: sidebarSections({ stations: [station], machinePins, folded: new Set(), expanded: new Set() })[0]!.icon, label: station.title, ...(pin === undefined ? {} : { fact: shortMachine(pin.pinned) }) } })}
        />
      )
    }
    if (rowMenu !== null) {
      const { row, move } = rowMenu
      const sessionId = row.sessionId ?? ""
      /* Whether a row is a session's is the row's own fact, not its tab's:
         every session row opens a desk now (DK-09). */
      const items =
        row.sessionId === undefined
          ? [{ label: "Open", onSelect: closing(() => openTab(row.tab)) }]
          : move
            ? moveMenuItems(sessionId)
            : sessionRowMenuItems(sessionId)
      return <Menu items={items} title={{ label: row.name }} />
    }
    if (tabMenu !== null) return <Menu items={tabMenuItems(tabMenu.tabId)} width={236} title={{ label: tabFacts(tabMenu.tabId).label }} />
    return null
  }
  /* The slide-over's edge swipe (T3): a finger down in the left 16px that
     travels 24px to the right opens the sidebar; the mouse has the handle. */
  const onStageEdgeSwipe = !slideOver
    ? undefined
    : (event: ReactPointerEvent<HTMLElement>) => {
        if (event.clientX > 16 || event.pointerType === "mouse") return
        const start = event.clientX
        const pointerId = event.pointerId
        const finish = () => {
          window.removeEventListener("pointermove", move)
          window.removeEventListener("pointerup", finish)
          window.removeEventListener("pointercancel", finish)
        }
        const move = (moveEvent: globalThis.PointerEvent) => {
          if (moveEvent.pointerId !== pointerId || moveEvent.clientX - start <= 24) return
          setSidebarOpen(true)
          finish()
        }
        window.addEventListener("pointermove", move)
        window.addEventListener("pointerup", finish)
        window.addEventListener("pointercancel", finish)
      }

  const floatingMenu = floatingMenuOf()
  const floatingAt = sectionMenu?.at ?? rowMenu?.at ?? tabMenu?.at ?? null
  /* No board yet and still connecting: the full-page wait (UX-10, TDA-27).
     On the phone's Home it stands in for the sidebar-as-Home, so the first
     connect is never an empty Home. */
  const opening = snapshot === undefined && state.status === "connecting"
  const phoneOpening = phone && atHome && opening

  return (
    <div
      ref={root}
      /* The artboards' body: 13px, 1.4 (lib.py head()). */
      className={cx(
        "relative flex h-full min-h-0 w-full flex-1 overflow-hidden bg-paper text-[13px] leading-[1.4] text-ink",
        mobileSafeArea && "pt-[max(env(safe-area-inset-top),var(--system-inset-top,0px))] pr-[max(env(safe-area-inset-right),var(--system-inset-right,0px))] pb-[max(env(safe-area-inset-bottom),var(--system-inset-bottom,0px))] pl-[max(env(safe-area-inset-left),var(--system-inset-left,0px))]",
      )}
      data-shell=""
      data-reloading={reloading.size > 0 ? "" : undefined}
    >
      {fixed !== undefined || (phone && !atHome) || (slideOver && !sidebarOpen) ? null : (
        <Sidebar
          sections={sections}
          activeTab={active}
          inset={inset}
          railWidth={railWidth}
          folded={railFolded}
          phone={phone}
          slideOver={slideOver}
          peeking={peeking}
          /* The phone's first connect: the Home's bar with the wait under
             it (Loaders row 02), never an empty Home and never a second bar. */
          opening={phoneOpening}
          machines={machines}
          openMenu={sectionMenu?.stationId ?? null}
          /* The column's width is this person's hand (folders, decided):
             kept beside the other widths, never on the wire. The phone's
             Home and a slide-over drawer have no edge to pull. */
          {...(preferences.sidebarWidth === undefined ? {} : { width: preferences.sidebarWidth })}
          {...(phone || slideOver ? {} : { touch: screen.kind === "tablet", onWidth: setSidebarWidth })}
          /* The phone's Home is stack navigation, not a column: it has no
             stations to drag into an order, so it gets no sort. */
          {...(phone ? {} : { onSortStations: setStationOrder })}
          handlers={sidebarHandlers}
        />
      )}
      {slideOver && sidebarOpen ? (
        <div data-scrim="" aria-hidden="true" className="fixed inset-0 z-[calc(var(--z-menu)-1)] bg-scrim" onPointerDown={() => setSidebarOpen(false)} />
      ) : null}
      {phone && atHome ? null : (
      <main
        data-stage=""
        aria-label="Stage"
        className={cx("relative flex min-h-0 min-w-0 flex-1 flex-col bg-paper", lost && "opacity-60")}
        aria-disabled={lost || undefined}
        onPointerDown={onStageEdgeSwipe}
      >
        {slideOver && (snapshot === undefined || tree === null) ? <div className="flex h-10 flex-none items-center border-b border-line px-2">{sidebarToggle}</div> : null}
        {banner}
        <div
          className="contents"
          inert={lost ? true : undefined}
          onClickCapture={swallow}
          onPointerDownCapture={swallow}
        >
        {snapshot === undefined ? (
          /* The banner alone once the daemon is lost (h8 — never a centred
             sentence). */
          opening ? <Opening /> : <div className="flex-1" />
        ) : tree === null ? (
          /* The resting stage (TDA-04, FixEmptyStage): verbs that are true.
             No stations: nothing here opens, so the one press is New
             station… (CB-01) — Settings › Stations, where installing the
             shipped builder is offered; the press itself adds nothing.
             Otherwise 'Home layout' restores the saved panes and 'Open …'
             opens an existing station — the one directly, many from a menu.
             One mono line: the ⌘K hint, or that no Home is saved yet. The
             docs left for Settings and ⌘K, so nothing is underlined at rest. */
          stations.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center" data-resting-stage="empty">
              <EmptyState
                icon="leaf"
                verb={
                  <Press kind="primary" size={pressSize} icon="plus" onClick={() => newStation()}>
                    New station…
                  </Press>
                }
              >
                No stations yet
              </EmptyState>
            </div>
          ) : (
            <div className="relative flex flex-1 flex-col items-center justify-center gap-3" data-resting-stage="stations">
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Press kind="primary" size={pressSize} icon="home" onClick={goHome}>
                  Home layout
                </Press>
                {/* The open press is the menu's anchor: the list hangs from its
                    bottom-left edge, the way a section's ⋯ menu does. */}
                <div className="relative flex">
                  {stations.length === 1 ? (
                    <Press kind="quiet" size={pressSize} onClick={() => openTab(pageTab(stations[0]!.id))}>
                      Open {stations[0]!.title}
                    </Press>
                  ) : (
                    <button
                      type="button"
                      data-menu-trigger=""
                      aria-haspopup="menu"
                      aria-expanded={openMenu}
                      className={cx(MENU_PRESS, MENU_PRESS_SIZE[pressSize], FOCUS_RING)}
                      onClick={() => setOpenMenu((open) => !open)}
                      onKeyDown={(event) => {
                        /* ↓ opens straight into the list; ↵ / Space are the click. */
                        if (event.key === "ArrowDown") {
                          event.preventDefault()
                          setOpenMenu(true)
                        }
                      }}
                    >
                      Open a station
                      <Icon name="chevron_d" size={12} />
                    </button>
                  )}
                  {openMenu ? (
                    <div ref={floating} className="absolute left-0 top-full z-[var(--z-menu)] mt-0.5" onKeyDown={stepMenuFocus}>
                      <Menu
                        label="Open a station"
                        items={listed.map((station) => ({
                          label: station.title,
                          fact: String(station.sessions.length),
                          onSelect: closing(() => openTab(pageTab(station.id))),
                        }))}
                      />
                    </div>
                  ) : null}
                </div>
              </div>
              <span className="font-mono text-fact text-muted" data-resting-hint="">
                {homeSaved
                  ? hardwareKeys ? "⌘K jumps anywhere" : "Jump to… reaches everything"
                  : `No Home saved yet · ${hardwareKeys ? "⌘K" : "Jump to…"} › Save layout as Home`}
              </span>
            </div>
          )
        ) : (
          <div className="flex min-h-0 min-w-0 flex-1">
            {/* One pane at a time (h7): the focused tile alone, at its own
                path, so every verb still addresses the tree. */}
            {onePane && focusedPath !== null && focusedTile !== null ? (
              <PaneTree tree={focusedTile} path={focusedPath} focusedPath={focusedPath} menuPath={paneMenuPath} handlers={paneHandlers} />
            ) : (
              <PaneTree tree={tree} focusedPath={focusedPath} menuPath={paneMenuPath} handlers={paneHandlers} />
            )}
          </div>
        )}
        </div>
      </main>
      )}
      {/* The drop wash and its one-verb label (h2; gen_s2.py drag). */}
      {dropTarget?.kind === "edge" ? (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none fixed z-[25] bg-[color-mix(in_srgb,var(--color-accent)_18%,transparent)] shadow-[inset_3px_0_0_var(--color-accent)]"
            style={washStyle(dropTarget)}
            data-drop-edge={dropTarget.edge}
          />
          {ghost === null ? null : (
            <div
              aria-hidden="true"
              className="pointer-events-none fixed z-[31] rounded-press bg-ink px-2 py-1 text-meta text-paper"
              style={{ left: ghost.x + 40, top: ghost.y + 40 }}
            >
              {splitWord(dropTarget.edge)}
            </div>
          )}
        </>
      ) : dropTarget?.kind === "strip" ? (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed z-[25] shadow-[inset_0_0_0_2px_var(--color-accent)]"
          style={{ left: dropTarget.rect.left, top: dropTarget.rect.top, width: dropTarget.rect.width, height: 40 }}
          data-drop-strip=""
        />
      ) : null}
      {ghost === null ? null : (
        <div
          aria-hidden="true"
          role="status"
          className="pointer-events-none fixed z-[30] flex h-[30px] -rotate-2 items-center gap-2 whitespace-nowrap rounded-tab bg-surface px-3 text-ui text-ink shadow-pop"
          style={{ left: ghost.x, top: ghost.y }}
          data-drag-ghost=""
        >
          {ghost.state === undefined ? null : <StateDot state={ghost.state} size={6} />}
          {ghost.label}
        </div>
      )}
      {floatingMenu !== null && floatingAt !== null ? (
        <div ref={floating} className="fixed z-[var(--z-menu)]" style={{ left: floatingAt.x, top: floatingAt.y }}>
          {floatingMenu}
        </div>
      ) : null}
      {palette === null ? null : palette.mode !== undefined ? (
        <StationCommandCenter key={palette.opening} initial={palette.mode} onClose={() => setPalette(null)} onError={refuse} />
      ) : (
        <CommandPalette
          query={palette.query}
          sections={paletteSections(palette.query, paletteWorld)}
          onQuery={(query) => setPalette({ ...palette, query })}
          onRun={runPalette}
          onClose={() => setPalette(null)}
        />
      )}
      {confirm === null ? null : (
        <Confirm
          title={confirm.title}
          verb={confirm.verb}
          onConfirm={() => {
            const { run } = confirm
            setConfirm(null)
            run()
          }}
          onCancel={() => setConfirm(null)}
        >
          {confirm.body === undefined ? null : confirm.body}
        </Confirm>
      )}
      {renaming === null || sessionsById.get(renaming) === undefined ? null : (
        <RenameSessionDialog
          key={renaming}
          name={sessionsById.get(renaming)!.session.displayName || renaming}
          onSave={(displayName) => client.sessions.rename(renaming, { displayName })}
          onCancel={() => setRenaming(null)}
        />
      )}
      {toasts.map((entry) => (
        <Toast key={entry.id} standsMs={TOAST_MS}>{entry.text}</Toast>
      ))}
      {noticeState.raised.length === 0 ? null : (
        <div className="fixed bottom-4 right-4 z-[var(--z-drag)] flex max-w-[min(480px,calc(100vw-32px))] flex-col items-end gap-2 phone:bottom-[calc(16px+env(safe-area-inset-bottom))]">
          {noticeState.raised.map(({ stationId, notice }) => (
            <div key={`${stationId}\n${notice.id}`} data-station-notice={notice.severity} className="max-w-full">
              <Suggestion
                rest
                ttl={notice.severity === "needs" ? null : INFO_NOTICE_MS}
                staysOnPress={notice.severity === "needs"}
                dismissLabel="Clear"
                action={{ label: "Open", icon: "arrow_ur", onPress: () => openNotice(stationId, notice) }}
                onDismiss={() => setNoticeState((held) => dismissNotice(held, stationId, notice.id))}
              >
                <span className="mr-2 inline-flex align-[-2px] text-muted">
                  <Icon name={stationIcon(stationsById.get(stationId) ?? { id: stationId, title: stationId })} size={13} />
                </span>
                {notice.headline}
              </Suggestion>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
