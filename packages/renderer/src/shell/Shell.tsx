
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
import { nextBoardName, startBoard } from "../boards/board-commands"
import { useViewFailures } from "../stations/view-failures"
import type {
  TendBoardStation,
  TendBoardMachinePin,
  TendBoardSession,
  TendClientPort,
  TendClientState,
  TendStation,
} from "../../../protocol/src/client"
import { NO_PALETTE_HISTORY, type PaletteHistory } from "../../../protocol/src/palette-history"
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
import { useMintId } from "../platform/ids"
import { Opening } from "./Opening"
import type { BoardShape } from "../../../boards/src/board-geometry"
import { linkChipOf } from "../sheet/link-open"
import type { SheetFacts } from "../boards/Stage"
import { besideThisWindow } from "../boards/own-window"
import type {
  CommandCenterMode,
  PageFilterStore,
  IntakePrefill,
  IntakeRequest,
  RegionOpenRequest,
  RegionStage,
  SessionOpening,
} from "../../../kit/src/index"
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
  retargetTabs,
  keepTab,
  openInPreview,
  revisitTab,
  samePath,
  splitTileWith,
  tileAtPath,
  tilePathContaining,
  tilePaths,
  treeTabs,
  visitTab,
  withHistory,
  withPlaces,
  type SplitEdge,
  type WorkspaceTile,
  type WorkspaceTree,
} from "../boards/workspace-layout"
import { ArchivePage } from "./ArchivePage"
import { QuestionsPage, type QuestionsCommandCenter } from "./QuestionsPage"
import { HomePage } from "./HomePage"
import { CommandPalette } from "./CommandPalette"
import { pageCommandSections, StationCommandCenter, type PageCommandEntry } from "./StationCommandCenter"
import { StationPage, frameRecovery, restingSessionsOf } from "./StationPage"
import { useMachineRecovery } from "./machine-recovery"
import { failureOffersFor, sessionToOpen } from "./failure-offers"
import { splitWord, washRectOf, type DropTarget } from "./drag-target"
import { PEEK_DWELL_MS, PEEK_GRACE_MS, peekMoveAt, peekRestFor, type PeekRests } from "./rail-peek"
import { escapesOwnedSurface, ownsLetters, shellCommandOf, type ShellCommand } from "./keys"
import {
  closingVerbs,
  contextMenuItems,
  runSessionVerb,
  sessionMenuItems,
  tabCloseVerbs,
  type SessionMenuFacts,
  type SessionMenuVerbs,
  type TabCloseFacts,
  type TabCloseVerbId,
} from "./menus"
import { builderStationIdOn, DOCS_HREF, paletteSections, type PaletteEntry, type PaletteWorld } from "./palette-index"
import { PaneTree, type PaneTreeHandlers, type TabFacts } from "./PaneTree"
import { shortMachine } from "../sessions/names"
import { childrenIndexOf } from "../sessions/subagents"
import { MailAimsContext, mailAims } from "../sessions/mail-aim"
import { DownloadsDialog, DownloadsProvider, sessionDownloads, useDownloadsFeed } from "../sessions/downloads"
import type { Archiving } from "../sessions/leaving"
import { listedStations } from "../../../protocol/src/listed-sessions"
import { isTransientFailure } from "../../../protocol/src/connection-state"
import { BoardPlaces } from "../boards/board-places-port"
import type { BoardHolder } from "../../../boards/src/board-holder"
import { useBoardWindows } from "../boards/board-windows"
import { usePanePlaces } from "../boards/use-pane-places"
import {
  back as historyBack,
  backTarget,
  EMPTY_HISTORY,
  EMPTY_TRAIL,
  forward as historyForward,
  forwardTarget,
  visit as historyVisit,
} from "./history"
import { SessionPane } from "./SessionPane"
import { RenameSessionDialog } from "./RenameSessionDialog"
import { getUpdatesPort } from "../platform/updates"
import { UpdateSlot, type DaemonStanding } from "./UpdateSettings"
import { ChecksOffMarker } from "./checks-off"
import { OutOfReachMarker, useOutOfReachNotes } from "./machine-out-of-reach"
import { SettingsPage, isSettingsSection, machineNames, settingsSectionLabel, type SettingsSection } from "./SettingsPage"
import { Sidebar, SIDEBAR_MAX, SIDEBAR_MIN, SIDEBAR_WIDTH } from "./Sidebar"
import { stationOf } from "./station-of"
import { dismissNotice, INFO_NOTICE_MS, readNoticeMemory, settleNotices, writeNoticeMemory, type NoticeState } from "./station-notices"
import type { StationNotice } from "../../../protocol/src/presentation"
import { railWidthOf, shellKindOf, windowInsetOf } from "./window-chrome"
import { useNow } from "./clock"
import {
  PHONE_SIDEBAR_ROW_BUDGET,
  SIDEBAR_ROW_BUDGET,
  stationIcon,
  primaryActionOf,
  sessionState,
  sidebarSections,
  type SidebarRowModel,
} from "./sidebar-model"
import {
  ARCHIVE_TAB,
  QUESTIONS_TAB,
  decodeTab,
  deskTab,
  emptyTab,
  HOME_TAB,
  pageTab,
  rowTargetTab,
  sessionDeskTab,
  sessionOfTab,
  sessionTab,
  SETTINGS_TAB,
  settingsTab,
  followSession,
  tabIsLive,
} from "./tab-id"
import { sessionOfKey } from "../../../kit/src/session-key"
import { useArchive } from "./use-archive"
import { restoreAndOpen } from "./restore-session"
import { asksKeyOf, openAskCountsOf, useOpenAsks } from "./use-open-asks"
import { AskNotices } from "./AskNotices"
import { useSignedOutAccount } from "./signed-out-accounts"
import { browserWindowFocus, getAskNotifierPort } from "../platform/ask-notifier"
import { useDismiss } from "./use-dismiss"
import { usePaneDrag } from "./use-pane-drag"
import { renameAsPerson } from "../client/person-rename"

export type ShellHandle = {
  readonly openTab: (tabId: string, how?: "replace" | "tab" | "beside") => void
}

export type ShellProps = {
  readonly ref?: Ref<ShellHandle>
  readonly client: TendClientPort
  readonly state: TendClientState
  readonly stations: readonly TendBoardStation[]
  readonly machinePins: ReadonlyMap<string, TendBoardMachinePin>
  readonly directorySuggestions?: DirectorySuggestionsPort
  readonly reloading: ReadonlySet<string>
  readonly onReload: (stationIds: readonly string[]) => void
  readonly releasing: ReadonlySet<string>
  readonly onRelease: (stationId: string) => Promise<void>
  readonly archiving: Archiving
  readonly renderPage: (stationId: string, host: HTMLElement | null, stage: RegionStage) => ReactNode
  readonly renderDesk: (
    stationId: string,
    key: string,
    stage: RegionStage,
    active: boolean,
    furniture: {
      readonly header?: ReactNode
      readonly session?: () => ReactNode
      readonly boardRequest?: { readonly id: number }
      readonly consumeBoardRequest?: (id: number) => void
    },
  ) => ReactNode
  readonly renderSession: (
    session: TendBoardSession,
    station: TendBoardStation,
    facts: {
      readonly active: boolean
      readonly boards: boolean
      readonly onBoardsChange: (open: boolean) => void
      readonly boardRequest?: { readonly id: number }
      readonly onOpenSession: (id: string, how: SessionOpening) => void
      readonly onDragSession: (id: string, event: { readonly button: number; readonly pointerId: number; readonly clientX: number; readonly clientY: number; preventDefault: () => void }, card: { readonly label: string; readonly state: LifeState }) => void
      readonly sheet: SheetFacts
      readonly onTerminalState: (status: "connecting" | "ready" | "closed" | "failed") => void
    },
  ) => ReactNode
  readonly onDetachStation?: (stationId: string, screen: { readonly x: number; readonly y: number }) => void
  readonly fixed?: { readonly tree: WorkspaceTree }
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

const openOutside = (href: string): void => {
  if (!openExternalHref(href)) window.open(href, "_blank", "noopener,noreferrer")
}

const openDocs = (): void => openOutside(DOCS_HREF)

const isSameTarget = (a: WireSessionRef["target"], b: WireSessionRef["target"]): boolean =>
  a !== undefined && b !== undefined && a.station === b.station && a.desk === b.desk

const onePerTarget = (refs: readonly WireSessionRef[]): WireSessionRef[] =>
  refs.filter((ref, at) => ref.target === undefined || refs.findIndex((other) => isSameTarget(other.target, ref.target)) === at)

const openedSessionOf = (answer: object): string | null => {
  const open = (answer as { readonly open?: unknown }).open
  if (typeof open !== "object" || open === null) return null
  const session = (open as { readonly session?: unknown }).session
  return typeof session === "string" ? session : null
}

const MENU_PRESS = "inline-flex cursor-pointer items-center gap-[6px] whitespace-nowrap border border-line-strong bg-surface font-medium text-ink shadow-card hover:bg-hover"
const MENU_PRESS_SIZE: Readonly<Record<"md" | "touch", string>> = {
  md: "h-7 rounded-press px-[10px] text-ui",
  touch: "h-9 rounded-card px-[14px] text-[14px]",
}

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

const isPlaceholder = (tabId: string): boolean => decodeTab(tabId).kind === "empty"

const firstActive = (tree: WorkspaceTree | null): string | null =>
  tree === null ? null : (tileAtPath(tree, firstTilePath(tree))?.active ?? null)

const washStyle = (target: Extract<DropTarget, { readonly kind: "edge" }>) => {
  const wash = washRectOf(target)
  return { ...wash, top: wash.top + 40, height: wash.height - 40 }
}

function ArchiveTab({
  client,
  state,
  stations,
  bar,
  onOpenSession,
}: {
  readonly client: TendClientPort
  readonly state: TendClientState
  readonly stations: readonly TendBoardStation[]
  readonly bar: { readonly phone?: boolean; readonly nav?: PaneNav; readonly inset?: boolean }
  readonly onOpenSession: (sessionId: string) => void
}) {
  const archive = useArchive(client, state.snapshot, onOpenSession)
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

function QuestionsTab({
  client,
  state,
  stations,
  bar,
  commandCenter,
  onOpenSession,
  onOpenBoard,
}: {
  readonly client: TendClientPort
  readonly state: TendClientState
  readonly stations: readonly TendBoardStation[]
  readonly commandCenter: QuestionsCommandCenter
  readonly onOpenSession: (sessionId: string) => void
  readonly onOpenBoard: (sessionId: string) => void
  readonly bar: { readonly phone?: boolean; readonly nav?: PaneNav; readonly inset?: boolean }
}) {
  const questions = useOpenAsks(client, state.snapshot)
  return (
    <QuestionsPage
      surface={questions.surface}
      board={stations}
      refusals={questions.refusals}
      onAnswer={questions.answer}
      onRefuse={questions.refuse}
      onOpenPage={(row) => questions.openPage(row, openOutside)}
      onOpenText={questions.openText}
      onOpenSession={onOpenSession}
      onOpenBoard={onOpenBoard}
      onRetry={() => void questions.read()}
      draftOf={questions.draftOf}
      onDraft={questions.setDraft}
      commandCenter={commandCenter}
      filters={client.pageFilters}
      {...bar}
    />
  )
}

const daemonStandingOf = (state: TendClientState): DaemonStanding => {
  if (state.status === "ready") return "connected"
  return state.status === "unavailable" && state.issue.code === "daemon-crashed" ? "crashed" : "away"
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
  fixed,
  initial,
  rootRef,
}: ShellProps) {
  const preferences = useSyncExternalStore(subscribeBoardPreferences, readBoardPreferences, readBoardPreferences)
  const snapshot = state.snapshot
  const machinesOutOfReach = snapshot === undefined ? null : snapshot.machinesOutOfReach ?? []
  useOutOfReachNotes(machinesOutOfReach, getAskNotifierPort())
  const ownRoot = useRef<HTMLDivElement | null>(null)
  const root = rootRef ?? ownRoot
  const shellKind = shellKindOf()
  const zoom = preferences.zoom ?? 1
  const inset = windowInsetOf(shellKind, zoom)
  const railWidth = railWidthOf(shellKind, zoom)
  const columnWidth = Math.max(SIDEBAR_MIN, Math.min(SIDEBAR_MAX, preferences.sidebarWidth ?? SIDEBAR_WIDTH))
  const hardwareKeys = typeof window === "undefined" || typeof window.matchMedia !== "function" ? true : !window.matchMedia("(pointer: coarse)").matches
  const pressSize = hardwareKeys ? "md" : "touch"
  const screen = useScreen()
  const phone = screen.kind === "phone"
  const now = useNow()
  const mobileSafeArea = shellKind === "mobile" && !phone
  const slideOver = screen.kind === "tablet" && fixed === undefined
  const onePane = phone || (slideOver && !screen.canSplit)
  const [atHome, setAtHome] = useState(initial?.home ?? phone)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [peeking, setPeeking] = useState(false)
  const [aims] = useState(mailAims)

  const stationsById = useMemo(() => new Map(stations.map((station) => [station.id, station])), [stations])
  const machineRecovery = useMachineRecovery()
  const listed = useMemo(() => listedStations(stations), [stations])
  const sessionsById = useMemo(
    () =>
      new Map(
        stations.flatMap((station) => station.sessions.map((session) => [session.id, { session, station }] as const)),
      ),
    [stations],
  )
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
  const sessionPlace = (sessionId: string): string | null => {
    const found = sessionsById.get(sessionId)
    return found === undefined ? null : sessionDeskTab(found.station.id, sessionId)
  }
  const sessionsByIdRef = useRef(sessionsById)
  sessionsByIdRef.current = sessionsById

  const following = (id: string): string => followSession(id, (sessionId) => sessionsById.get(sessionId)?.station.id)
  function standingTree(): WorkspaceTree | null {
    if (fixed !== undefined) return fixed.tree
    const remembered = preferences.workspace?.tree
    if (remembered === undefined) return null
    if (snapshot === undefined) return remembered
    const followed = retargetTabs(remembered, following)
    return pruneDeparted(followed, treeTabs(followed).filter((id) => tabIsLive(id, live)))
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
    const followed = remembered === null ? null : following(remembered)
    if (followed !== null && tabs.includes(followed)) return followed
    return firstActive(tree)
  }
  const active = activeTab()
  const focusedPath =
    tree === null ? null : ((active === null ? null : tilePathContaining(tree, active)) ?? firstTilePath(tree))
  const focusedTile = tree === null || focusedPath === null ? null : tileAtPath(tree, focusedPath)
  const sessionPaneOpen = tree !== null && tilePaths(tree).some((path) => {
    const kind = decodeTab(tileAtPath(tree, path)?.active ?? "").kind
    return kind === "session" || kind === "terminal" || kind === "desk"
  })
  const railFolded = !onePane && (preferences.railFolded === true || (screen.compact && sessionPaneOpen))
  const treeRef = useRef(tree)
  treeRef.current = tree
  const focusedPathRef = useRef(focusedPath)
  focusedPathRef.current = focusedPath

  const windows = useBoardWindows()
  const { windowOf: inWindow, bringBack: onBringBack, carryOut } = windows
  const sessionInWindow = (sessionId: string): boolean => inWindow({ session: sessionId }) !== null
  const windowsRef = useRef(windows)
  windowsRef.current = windows
  const writeTree = useCallback(
    (next: WorkspaceTree | null) => {
      if (fixed !== undefined) return
      const before = treeRef.current === null ? [] : treeTabs(treeRef.current)
      const after = new Set(next === null ? [] : treeTabs(next))
      for (const tabId of before) {
        if (after.has(tabId)) continue
        const gone = sessionOfTab(tabId)
        if (gone !== null && windowsRef.current.windowOf({ session: gone }) !== null) windowsRef.current.bringBack({ session: gone })
      }
      treeRef.current = next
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
  const pushed = useRef(0)
  const mint = useMintId()
  const [stamp] = useState(mint)
  const leaveHome = useCallback(() => {
    setAtHome(false)
    setSidebarOpen(false)
  }, [])
  const show = useCallback(
    (next: WorkspaceTree, tabId: string) => {
      const standing = treeRef.current
      const path = tilePathContaining(next, tabId)
      const tile = path === null ? null : tileAtPath(next, path)
      const same = standing !== null && tilePaths(standing).length === tilePaths(next).length
      const was = !same || path === null ? undefined : tileAtPath(standing!, path)?.active
      const seeded =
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
        window.history.pushState({ tend: pushed.current, shell: stamp }, "")
      }
    },
    [writeTree, focusTab, leaveHome, phone, atHome],
  )

  const timers = useTimers()
  const [toasts, setToasts] = useState<readonly { readonly id: number; readonly text: string }[]>([])
  const lastToast = useRef(0)
  const toast = useCallback((text: string) => {
    const id = ++lastToast.current
    setToasts((current) => [...current, { id, text }])
    timers.setTimeout(() => setToasts((current) => current.filter((entry) => entry.id !== id)), TOAST_MS)
  }, [timers])
  const refuse = useCallback((error: unknown) => { if (!isTransientFailure(error)) toast(speakable(error)) }, [toast])
  const [confirm, setConfirm] = useState<{
    readonly title: string
    readonly body?: string
    readonly verb: string
    readonly run: () => void
  } | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [downloadsOf, setDownloadsOf] = useState<string | null>(null)
  const downloads = useDownloadsFeed(client.downloads, { canAct: !phone, changes: client.subscribe, onRefusal: refuse })
  const commandCenterOpening = useRef(0)
  const stationCommandModes = useRef(new Map<string, () => CommandCenterMode>())
  const stationFilterStores = useRef(new Map<string, PageFilterStore>())
  const filterStoreOf = (stationId: string): PageFilterStore => {
    const held = stationFilterStores.current.get(stationId)
    if (held !== undefined) return held
    const store: PageFilterStore = {
      read: (page) => client.pageFilters.read(`${stationId}/${page}`),
      write: (page, stored) => client.pageFilters.write(`${stationId}/${page}`, stored),
    }
    stationFilterStores.current.set(stationId, store)
    return store
  }
  const [palette, setPalette] = useState<{ readonly query: string; readonly here?: readonly number[]; readonly opens?: "tab"; readonly mode?: CommandCenterMode; readonly page?: CommandCenterMode; readonly opening?: number; readonly session?: string | null } | null>(
    initial?.palette === undefined ? null : { query: initial.palette },
  )
  const [paletteHistory, setPaletteHistory] = useState<PaletteHistory>(NO_PALETTE_HISTORY)
  const readPaletteHistory = useCallback(() => {
    client.paletteHistory.read().then(setPaletteHistory, refuse)
  }, [client, refuse])
  const paletteOpen = palette !== null && palette.mode === undefined
  useEffect(() => {
    if (paletteOpen) readPaletteHistory()
  }, [paletteOpen, readPaletteHistory])
  const [paletteArchived, setPaletteArchived] = useState<PaletteWorld["archived"]>([])
  useEffect(() => {
    if (!paletteOpen) {
      setPaletteArchived([])
      return
    }
    let live = true
    const listing = client.sessions.archiveListing?.().then((answer) => answer.sessions) ?? client.sessions.archived()
    void listing.then((sessions) => { if (live) setPaletteArchived(sessions) }, () => {})
    return () => { live = false }
  }, [paletteOpen, client])
  const openCommandCenter = useCallback((mode: CommandCenterMode) => {
    const opening = ++commandCenterOpening.current
    setPalette({ query: "", mode, opening })
    return () => setPalette((held) => held?.opening === opening ? null : held)
  }, [])
  const questionsCommandCenter = useMemo(() => ({
    register: (mode: () => CommandCenterMode) => {
      stationCommandModes.current.set(QUESTIONS_TAB, mode)
      return () => {
        if (stationCommandModes.current.get(QUESTIONS_TAB) === mode) stationCommandModes.current.delete(QUESTIONS_TAB)
      }
    },
    open: openCommandCenter,
  }), [openCommandCenter])
  const [sectionMenu, setSectionMenu] = useState<{
    readonly stationId: string
    readonly at: { readonly x: number; readonly y: number }
  } | null>(null)
  const [rowMenu, setRowMenu] = useState<{
    readonly row: SidebarRowModel
    readonly at: { readonly x: number; readonly y: number }
    readonly move?: boolean
  } | null>(null)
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
  const [openMenu, setOpenMenu] = useState(false)
  const [settingsSection, setSettingsSection] = useState<SettingsSection | null>(null)
  const [catalog, setCatalog] = useState<readonly TendStation[]>([])
  const [stationsDirectory, setStationsDirectory] = useState<string | undefined>(undefined)
  const [stationsRefusal, setStationsRefusal] = useState<string | null>(null)
  const [stationsRevision, setStationsRevision] = useState(0)
  const refreshStations = useCallback(() => setStationsRevision((revision) => revision + 1), [])
  const hasBoard = snapshot !== undefined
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
        if (reading && !isTransientFailure(error)) setStationsRefusal(speakable(error))
      },
    )
    return () => {
      reading = false
    }
  }, [client, stationsRevision, hasBoard, chosenStationsDirectory])
  const [lostTerminals, setLostTerminals] = useState<ReadonlySet<string>>(new Set())
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const [renameRequests, setRenameRequests] = useState<Readonly<Record<string, number>>>({})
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
  const [intakeRequests, setIntakeRequests] = useState<Readonly<Record<string, IntakeRequest>>>({})
  const requestIntake = useCallback((stationId: string, prefill?: IntakePrefill) => {
    setIntakeRequests((current) => ({ ...current, [stationId]: { id: (current[stationId]?.id ?? 0) + 1, ...(prefill === undefined ? {} : { prefill }) } }))
  }, [])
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
  const closing = (run: () => void) => () => {
    closeMenus()
    run()
  }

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
      if (onePane) {
        toast("One pane on this screen")
        return
      }
      const fresh = emptyTab(mint())
      const next = splitTileWith(standing, path, edge, fresh, paneSize(path))
      if (next === null) {
        toast("Too narrow to split")
        return
      }
      writeTree(next)
      focusTab(fresh)
    },
    [writeTree, focusTab, toast, onePane],
  )

  type OpenHow = "replace" | "tab" | "beside"
  const openTab = useCallback(
    (tabId: string, wanted: OpenHow = "replace", at?: readonly number[]) => {
      const how: OpenHow = onePane ? "replace" : wanted
      let standing = treeRef.current
      const path = at ?? focusedPathRef.current
      if (standing === null || path === null) {
        show({ kind: "tile", tabs: [tabId], active: tabId }, tabId)
        return
      }
      let next: WorkspaceTree | null = null
      const home = tilePathContaining(standing, tabId)
      if (how === "beside" && home !== null && samePath(home, path) && tileAtPath(standing, path)?.active !== tabId) {
        standing = closeTreeTab(standing, tabId) ?? standing
      }
      if (treeTabs(standing).includes(tabId)) {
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
          const paths = tilePaths(standing)
          const here = paths.findIndex((candidate) => samePath(candidate, path))
          const neighbour = paths[(here + 1) % paths.length]
          if (neighbour !== undefined && !samePath(neighbour, path)) {
            next = openInPreview(standing, neighbour, tabId, isPlaceholder)
          } else {
            toast("Too narrow to open beside")
            next = placeTab(standing, tabId, path)
          }
        }
      } else if (how === "tab") {
        next = placeTab(standing, tabId, path)
      } else {
        next = openInPreview(standing, path, tabId, isPlaceholder)
      }
      if (next === null) return
      show(next, tabId)
    },
    [writeTree, focusTab, split, show, onePane],
  )
  useImperativeHandle(ref, () => ({ openTab }), [openTab])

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
  const readAsks = useCallback(() => client.sessions.openAsks(), [client])
  const readAgentPolicy = useCallback(() => client.agents.policy(), [client])
  const isAccountSignedOut = useSignedOutAccount(readAgentPolicy, asksKeyOf(snapshot), state.status === "ready")
  const asksInView = new Set([
    ...visibleTabs().flatMap((tabId) => sessionOfTab(tabId) ?? []),
    ...[...sessionsById.keys()].filter(sessionInWindow),
  ])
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
  const wantedOpen = useRef<{ readonly id: string; readonly how: OpenHow; readonly at: readonly number[] | undefined; readonly compose?: string } | null>(null)
  const openSessionNow = useCallback(
    (id: string, how: OpenHow, at: readonly number[] | undefined, compose?: string) => {
      const found = sessionsByIdRef.current.get(id)
      if (found === undefined) {
        wantedOpen.current = { id, how, at, ...(compose === undefined ? {} : { compose }) }
        return
      }
      wantedOpen.current = null
      if (compose !== undefined) void client.chat.draft(id, compose).catch(refuse)
      openTab(sessionDeskTab(found.station.id, id), how, at)
    },
    [openTab, client, refuse],
  )
  useEffect(() => {
    const wanted = wantedOpen.current
    if (wanted === null || !sessionsById.has(wanted.id)) return
    openSessionNow(wanted.id, wanted.how, wanted.at, wanted.compose)
  }, [sessionsById, openSessionNow])
  const openSessionIn = (sessionId: string, stationId: string) => {
    if (!sessionsByIdRef.current.has(sessionId)) openTab(pageTab(stationId), "replace")
    openSessionNow(sessionId, "replace", undefined)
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
        if (phone) setAtHome(true)
        return
      }
      const nextActive = (path === null ? null : (tileAtPath(next, path)?.active ?? null)) ?? firstActive(next)
      focusTab(nextActive)
    },
    [writeTree, focusTab, phone],
  )
  const keep = useCallback(
    (tabId: string) => {
      const standing = treeRef.current
      if (standing === null) return
      const next = keepTab(standing, tabId)
      if (next !== standing) writeTree(next)
    },
    [writeTree],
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
  const standingTab = (tabId: string): boolean => tabIsLive(tabId, live)
  const walkPane = (path: readonly number[], delta: -1 | 1): void => {
    const standing = treeRef.current
    const held = standing === null ? EMPTY_HISTORY : (tileAtPath(standing, path)?.history ?? EMPTY_HISTORY)
    const target = delta < 0 ? backTarget(held, standingTab) : forwardTarget(held, standingTab)
    if (standing === null || target === null) {
      if (delta < 0 && phone) setAtHome(true)
      return
    }
    const next = revisitTab(standing, path, target, isPlaceholder)
    if (next === null) return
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
        if (phone && pushed.current > 0 && typeof window !== "undefined") window.history.back()
        else walkPane(path, -1)
      },
      onForward: () => walkPane(path, 1),
    }
  }
  const walkRef = useRef<(delta: -1 | 1) => void>(() => {})
  walkRef.current = (delta) => {
    const path = focusedPathRef.current
    if (path !== null) walkPane(path, delta)
  }
  useEffect(() => {
    if (!phone || typeof window === "undefined") return
    const onPop = (event: PopStateEvent) => {
      const state = event.state as { readonly tend?: unknown; readonly shell?: unknown } | null
      const to = state?.shell === stamp && typeof state.tend === "number" ? state.tend : 0
      const delta = to - pushed.current
      pushed.current = to
      for (let step = 0; step < Math.abs(delta); step += 1) walkRef.current(delta < 0 ? -1 : 1)
    }
    window.addEventListener("popstate", onPop)
    return () => window.removeEventListener("popstate", onPop)
  }, [phone])
  const homeSaved = preferences.workspace?.home !== undefined
  const goHome = () => {
    const saved = preferences.workspace?.home
    const fresh = emptyTab(mint())
    const next: WorkspaceTree = saved === undefined ? { kind: "tile", tabs: [fresh], active: fresh } : saved
    writeTree(next)
    focusTab(firstActive(next))
  }

  const sheetOpen = (session: TendBoardSession): boolean =>
    session.conversation !== undefined &&
    !preferences.closedBoardSessionIds.has(session.id)
  const toggleSheet = (sessionId: string) => {
    const found = sessionsById.get(sessionId)
    if (found === undefined) return
    if (found.session.conversation === undefined) {
      toast(found.session.alive ? "This session has no conversation to draw on" : "Revive the session to open its board")
      return
    }
    if (sessionInWindow(sessionId)) {
      onBringBack({ session: sessionId })
      return
    }
    if (sheetOpen(found.session)) {
      closeBoardWorkspace(sessionId)
      return
    }
    openBoardWorkspace(sessionId)
    if (Object.keys(found.session.conversation.boards ?? {}).length > 0 || startingBoardFor === sessionId) return
    setStartingBoardFor(sessionId)
    startBoard(client, sessionId, mint, nextBoardName([])).done.then(
      () => setStartingBoardFor((standing) => (standing === sessionId ? undefined : standing)),
      (error: unknown) => {
        setStartingBoardFor((standing) => (standing === sessionId ? undefined : standing))
        refuse(error)
      },
    )
  }
  const panePlaces = usePanePlaces({
    trailAt: (path) => (treeRef.current === null ? null : tileAtPath(treeRef.current, path))?.places ?? EMPTY_TRAIL,
    keepTrail: (path, trail) => {
      if (treeRef.current !== null) writeTree(withPlaces(treeRef.current, path, trail))
    },
    stations,
    show: (path, place) => {
      if (!("session" in place.holder)) return { kind: "shown-here" }
      const sessionId = place.holder.session
      const tab = sessionPlace(sessionId)
      if (tab === null) return { kind: "nowhere" }
      if (preferences.closedBoardSessionIds.has(sessionId)) openBoardWorkspace(sessionId)
      const standing = treeRef.current
      const home = standing === null ? null : tilePathContaining(standing, tab)
      if (standing !== null && home !== null && !samePath(home, path)) {
        const moved = placeTab(standing, tab, path)
        if (moved !== null) show(moved, tab)
      } else if ((standing === null ? null : tileAtPath(standing, path))?.active !== tab) {
        openTab(tab, "replace", path)
      }
      const landed = treeRef.current === null ? null : tilePathContaining(treeRef.current, tab)
      return landed === null ? { kind: "nowhere" } : { kind: "moved", tab, path: landed }
    },
    openWindow: (ref) => {
      if (carryOut !== null) carryOut(ref, besideThisWindow(window))
    },
  })
  const archiveSession = (session: TendBoardSession) => {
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
    if (boardId === undefined || carryOut === null) return
    carryOut({ holder: { session: session.id }, board: boardId }, besideThisWindow(window))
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
  const delegateFromShape = (session: TendBoardSession, station: TendBoardStation, shape: BoardShape, boardId: string, at: readonly number[]) => {
    openTab(pageTab(station.id), "beside", at)
    const input = station.presentation?.boardIntake?.({ session: session.id, board: boardId, shape })
    if (input !== undefined) requestIntake(station.id, input)
  }
  const jumpToShape = (chip: { readonly owner: string; readonly boardId: string; readonly shape: string }) => {
    const owner = sessionsById.get(chip.owner)?.session
    const place = sessionPlace(chip.owner)
    if (owner === undefined || place === null) return
    openTab(place, "beside")
    if (sessionInWindow(chip.owner)) onBringBack({ session: chip.owner })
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
  const machineChoices = machineNames(snapshot?.machinePins ?? [])
  const offersFor = (failing: TendBoardStation) =>
    failureOffersFor(failing, stations, ({ offerer, action }) => {
      void client
        .dispatchAction(offerer, action, { stationId: failing.id, machine: machinePins.get(failing.id)?.pinned ?? "local" })
        .then((answer) => {
          const session = sessionToOpen(answer)
          if (session !== null) openSessionIn(session, offerer)
        })
        .catch(refuse)
    })
  const stageSettingsFor = (stationId: string): NonNullable<RegionStage["settings"]> | undefined => {
    const station = stationOf(catalog, stationId)
    if (station === undefined || station.settings === undefined) return undefined
    return {
      schema: station.settings.schema,
      values: station.settings.values,
      file: station.settings.file,
      machines: machineChoices,
      ...(station.needsSetup === undefined ? {} : { needsSetup: station.needsSetup }),
      configure: (values) => client.configureStation(station.name, values).then(() => refreshStations()),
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
      openCommandCenter,
      filters: filterStoreOf(stationId),
      registerCommandCenter: (mode) => {
        stationCommandModes.current.set(stationId, mode)
        return () => {
          if (stationCommandModes.current.get(stationId) === mode) stationCommandModes.current.delete(stationId)
        }
      },
      close: () => {
        if (staged !== null) closeTab(staged)
      },
      openSession: (sessionId, how, options) => {
        if (sessionsById.has(sessionId) && !sessionsByIdRef.current.has(sessionId)) return
        if (options !== undefined && "atMail" in options) aims.aimAt(sessionId, options.atMail)
        if (options !== undefined && "atShape" in options) {
          const shape = options.atShape
          const board = Object.entries(sessionsById.get(sessionId)?.session.conversation?.boards ?? {}).find(([, held]) => held.shapes.some((candidate) => candidate.id === shape))
          if (board !== undefined) void client.sessions.reveal(sessionId, { board: board[0], shape }).catch(refuse)
        }
        openSessionNow(sessionId, how, undefined, options !== undefined && "compose" in options ? options.compose : undefined)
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

  const openSettingsAt = (section: SettingsSection, at?: readonly number[]) => {
    setSettingsSection(section)
    openTab(phone ? settingsTab(section) : SETTINGS_TAB, "replace", at)
  }
  const newStation = (at?: readonly number[]) => {
    const builder = builderStationIdOn(stations)
    if (builder !== undefined) openTab(pageTab(builder), "replace", at)
    else openSettingsAt("stations", at)
  }

  const panes = tree === null ? [] : tilePaths(tree).map((path) => ({ path, label: tabFacts(tileAtPath(tree, path)?.active ?? "").label }))
  const paletteAt = palette?.here ?? focusedPath
  const focusedIndex = paletteAt === null ? 0 : Math.max(0, panes.findIndex((pane) => isPath(pane.path, paletteAt)))
  const reloadFailingIds = stations.filter((station) => station.frame?.kind === "reload-failing").map((station) => station.id)
  const sessionMenuFacts = (session: TendBoardSession): SessionMenuFacts => ({
    resting: !session.alive,
    conversation: session.conversation !== undefined,
    hasSheet: Object.keys(session.conversation?.boards ?? {}).length > 0,
    detached: sessionInWindow(session.id),
    downloads: sessionDownloads(downloads, session.id).length,
    phone,
  })
  const runPalette = (entry: PaletteEntry, beside: boolean) => {
    const here = palette?.here
    const at = here ?? focusedPathRef.current
    const how: OpenHow = beside ? "beside" : (palette?.opens ?? "replace")
    setPalette(null)
    client.paletteHistory.record(entry.id, palette?.query ?? "").then(readPaletteHistory, refuse)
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
        openTab(entry.run.tab, how, here)
        return
      case "new-session": {
        const stationId = entry.run.stationId
        openTab(pageTab(stationId), how, here)
        startPrimary(stationId)
        return
      }
      case "action": {
        const { stationId, action, bare, input } = entry.run
        if (!bare) {
          openTab(pageTab(stationId), how, here)
          return
        }
        const page = at === null || treeRef.current === null ? "Home" : tabFacts(tileAtPath(treeRef.current, at)?.active ?? "").label
        void client.pressAction(stationId, action, input ?? {}, page).then((answer) => {
          const opened = openedSessionOf(answer)
          if (opened !== null) openSessionNow(opened, how, here ?? undefined)
        }, refuse)
        return
      }
      case "session-verb": {
        const verbs = sessionVerbsFor(entry.run.sessionId)
        if (verbs !== null) runSessionVerb(verbs, entry.run.verb)
        return
      }
      case "tab-verb": {
        const standing = treeRef.current
        const tile = standing === null || at === null ? null : tileAtPath(standing, at)
        if (tile !== null) runTabCloseVerb(tile.active, entry.run.verb)
        return
      }
      case "add-station":
        newStation(here)
        return
      case "docs":
        openDocs()
        return
      case "reload":
        onReload(reloadFailingIds)
        return
      case "home-layout":
        goHome()
        return
      case "restore-session":
        void restoreAndOpen(client.sessions, entry.run.sessionId, (id) => openSessionNow(id, how, here ?? undefined)).catch(refuse)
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

  const focusedSession = (): string | null => (focusedTile === null ? null : sessionOfTab(focusedTile.active))
  const focusedSheetOpen = (() => {
    const of = focusedSession()
    const found = of === null ? undefined : sessionsById.get(of)
    return found !== undefined && sheetOpen(found.session) && !sessionInWindow(found.session.id)
  })()
  const sheetOpenRef = useRef(focusedSheetOpen)
  sheetOpenRef.current = focusedSheetOpen
  const commands = useRef<(command: ShellCommand) => void>(() => {})
  commands.current = (command) => {
    switch (command.kind) {
      case "palette": {
        const active = focusedTile?.active
        const ref = active === undefined ? null : decodeTab(active)
        const stationMode = ref?.kind === "page" || ref?.kind === "questions" ? stationCommandModes.current.get(active!) : undefined
        if (stationMode !== undefined) {
          if (palette !== null) setPalette(null)
          else {
            try {
              setPalette({ query: "", page: stationMode(), opening: ++commandCenterOpening.current, session: focusedRowSession() })
            } catch (error) {
              refuse(error)
            }
          }
          return
        }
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
      case "place":
        if (focusedPath !== null && focusedTile !== null) panePlaces.walk(focusedPath, focusedTile.active, command.delta)
        return
      case "reload":
        if (reloadFailingIds.length > 0) onReload(reloadFailingIds)
        else toast("Every station runs its latest build")
        return
    }
  }
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      const target = event.target instanceof HTMLElement ? event.target : null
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

  const peekTimers = useRef<PeekRests>({ open: null, close: null })
  useEffect(() => {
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

  function tabFacts(tabId: string): TabFacts {
    const tabRef = decodeTab(tabId)
    switch (tabRef.kind) {
      case "session":
      case "terminal": {
        const found = sessionsById.get(tabRef.sessionId)
        if (found === undefined) return { label: tabRef.sessionId, kind: tabRef.kind === "terminal" ? "term" : "session", state: "gone" }
        const { session } = found
        return {
          label: session.displayName.length > 0 ? session.displayName : session.id,
          ...(session.subtitle === undefined ? {} : { subtitle: session.subtitle }),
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
        const presentation = stationsById.get(tabRef.stationId)?.presentation
        const row = [...(presentation?.navigation?.rows ?? []), ...(presentation?.search?.flatMap((section) => section.rows) ?? [])].find(
          (row) => rowTargetTab(tabRef.stationId, row.target) === deskTab(tabRef.stationId, tabRef.key),
        )
        const of = sessionOfKey(tabRef.key) ?? tabRef.key
        const session = sessionsById.get(of)?.session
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
      case "questions":
        return { label: "Questions", kind: "questions" }
      case "settings":
        return { label: tabRef.section === undefined ? "Settings" : settingsSectionLabel(tabRef.section), kind: "settings" }
      case "empty":
        return { label: "New tab", kind: "empty" }
    }
  }

  const openSessionIds = useMemo(
    () => new Set(tabs.flatMap((id) => sessionOfTab(id) ?? [])),
    [tabs.join("\u0000")],
  )
  const barOf = (nav: PaneNav) => ({ phone, nav: phone ? nav : undefined })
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
  const sessionBody = (
    session: TendBoardSession,
    station: TendBoardStation,
    path: readonly number[],
    active: boolean,
    nav: PaneNav,
  ): ReactNode => {
    const detached = sessionInWindow(session.id)
    const chip = linkChipOf(session.id, stations)
    const parentId = childrenIndexOf(station.presentation, station.sessions).get(session.id)?.parent
    const parent = parentId === undefined || parentId === session.id ? undefined : sessionsById.get(parentId)?.session
    const refs = onePerTarget(session.refs ?? []).map((ref) => refChipOf(ref, path))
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
          rename: (name) => void renameAsPerson(client.sessions.rename, session, name).catch(refuse),
          split: (edge) => split(edge, path),
          board: () => toggleSheet(session.id),
          move: (stationId) => void client.sessions.move(session.id, stationId).catch(refuse),
          copyId: () => copyId(session.id),
          archive: () => archiveSession(session),
          revive: () => void client.sessions.revive(session.id, "continue").catch(refuse),
          restart: () => void client.sessions.restart(session.id).catch(refuse),
          openInWindow: () => openInWindow(session),
          downloads: () => setDownloadsOf(session.id),
        }}
      >
        <div className="flex min-h-0 min-w-0 flex-1 flex-col [&>.stage]:h-auto! [&>.stage]:min-h-0 [&>.stage]:flex-1 [&>.stage]:gap-0 [&>.stage]:p-0!">
          {renderSession(session, station, {
            active,
            boards: sheetOpen(session),
            onBoardsChange: (open) => open ? openBoardWorkspace(session.id) : closeBoardWorkspace(session.id),
            ...(boardRequests[session.id] === undefined ? {} : { boardRequest: boardRequests[session.id] }),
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

  const renderBody = (tabId: string, path: readonly number[], active: boolean, nav: PaneNav): ReactNode => (
    <BoardPlaces.Provider value={active ? panePlaces.portOf(path, tabId) : null}>{renderTabBody(tabId, path, active, nav)}</BoardPlaces.Provider>
  )
  const renderTabBody = (tabId: string, path: readonly number[], active: boolean, nav: PaneNav): ReactNode => {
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
            offers={offersFor(station)}
            renderBody={(host) => renderPage(station.id, host, stage)}
            onOpen={(key) => requestOpen(station.id, key)}
            {...barOf(nav)}
          />
        )
      }
      case "desk": {
        if (!stationsById.has(tabRef.stationId)) return <Banner tone="lost">This station left the board</Banner>
        const of = sessionOfKey(tabRef.key) ?? (sessionsById.has(tabRef.key) ? tabRef.key : null)
        const held = of === null ? undefined : sessionsById.get(of)
        return renderDesk(tabRef.stationId, tabRef.key, stageFor(tabRef.stationId), active, {
          ...(phone ? { header: <PageHeader title={tabFacts(tabId).label} sub={stationsById.get(tabRef.stationId)?.title} {...barOf(nav)} /> } : {}),
          ...(held === undefined ? {} : { session: () => sessionBody(held.session, held.station, path, active, nav) }),
          ...(of === null || boardRequests[of] === undefined ? {} : { boardRequest: boardRequests[of] }),
          ...(of === null ? {} : { consumeBoardRequest: (id: number) => consumeBoardRequest(of, id) }),
        })
      }
      case "home":
        return (
          <HomePage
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
        return <ArchiveTab client={client} state={state} stations={stations} bar={barOf(nav)} onOpenSession={(id) => openSessionNow(id, "replace", path)} />
      case "questions":
        return (
          <QuestionsTab
            client={client}
            state={state}
            stations={stations}
            bar={barOf(nav)}
            commandCenter={questionsCommandCenter}
            onOpenSession={(id) => openSessionNow(id, "replace", path)}
            onOpenBoard={(id) => {
              openSessionNow(id, "replace", path)
              requestBoard(id)
            }}
          />
        )
      case "settings": {
        const openingSection = settingsSection ?? (isSettingsSection(tabRef.section) ? tabRef.section : undefined)
        return (
          <SettingsPage
            key={openingSection ?? "settings"}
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
    onKeepTab: keep,
    onCloseTab: closeTab,
    onAdd: (path) => setPalette({ query: "", here: path, opens: "tab" }),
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

  const viewFailures = useViewFailures()
  const sections = sidebarSections({
    stations,
    machinePins,
    folded: preferences.collapsedStationIds,
    expanded,
    activeTab: active,
    isInWindow: (holder: BoardHolder) => inWindow(holder) !== null,
    now,
    viewFailures,
    order: preferences.stationOrder ?? [],
    budget: phone ? PHONE_SIDEBAR_ROW_BUDGET : SIDEBAR_ROW_BUDGET,
  })
  const machines = new Set([...machinePins.values()].map((pin) => pin.machineId)).size
  const openRow = (row: SidebarRowModel, event: MouseEvent<HTMLElement>) => {
    if (drag.consumedClick()) return
    openTab(row.tab, event.metaKey || event.ctrlKey ? "tab" : "replace")
  }
  const sidebarHandlers = {
    onCollapse: () => setRailFolded(preferences.railFolded !== true),
    onJump: () => (phone ? openTab(HOME_TAB) : setPalette({ query: "" })),
    onHome: () => openTab(HOME_TAB),
    onArchive: () => openTab(ARCHIVE_TAB),
    onQuestions: () => openTab(QUESTIONS_TAB),
    onSettings: () => {
      setSettingsSection(null)
      openTab(SETTINGS_TAB)
    },
    onMachines: () => openSettingsAt("machines"),
    onAddStation: () => newStation(),
    onRow: openRow,
    onKeepRow: (row: SidebarRowModel) => keep(row.tab),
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
      const kind = stationsById.get(stationId)?.frame?.kind
      const verb = kind === undefined ? "retry" : frameRecovery(kind, machineRecovery)?.verb
      if (verb === "reload") onReload([stationId])
      else if (verb === "restart") void client.restartStation(stationId).catch(refuse)
      else if (verb === "retry") void client.retry().catch(refuse)
      else if (verb === "redial") void machineRecovery.retry?.().catch(refuse)
      else if (verb === "sign-in") void machineRecovery.signIn?.().catch(refuse)
      else if (verb === "configure") openSettingsAt("stations")
      else if (verb === "send-home") void client.sendStationHome(stationId).catch(refuse)
    },
  }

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
        reloadFailing: station.frame?.kind === "reload-failing" && !reloading.has(stationId),
        resting: restingSessionsOf(station).length,
      },
      closingVerbs(stationVerbs(station), closeMenus),
    )
  }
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
      board: () => {
        openTab(tabId)
        requestBoard(sessionId)
      },
      move: () => setRowMenu((current) => (current === null ? null : { ...current, move: true })),
      copyId: () => copyId(sessionId),
      archive: () => archiveSession(session),
      revive: () => void client.sessions.revive(sessionId, "continue").catch(refuse),
      restart: () => void client.sessions.restart(sessionId).catch(refuse),
      openInWindow: () => openInWindow(session),
      downloads: () => setDownloadsOf(sessionId),
    }
  }
  const sessionRowMenuItems = (sessionId: string): readonly MenuEntry[] => {
    const found = sessionsById.get(sessionId)
    const verbs = sessionVerbsFor(sessionId)
    if (found === undefined || verbs === null) return []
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
  const tabCloseFacts = (tile: WorkspaceTile | null, tabId: string): TabCloseFacts => ({
    held: fixed !== undefined || tile === null,
    alone: tile === null || tile.tabs.length < 2,
    last: tile === null || tile.tabs[tile.tabs.length - 1] === tabId,
  })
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
  const tabKeepItems = (tabId: string): readonly MenuItem[] => {
    const previewed = tree !== null && keepTab(tree, tabId) !== tree
    return previewed ? [{ label: "Keep open", onSelect: closing(() => keep(tabId)) }] : []
  }
  const tabMenuItems = (tabId: string): readonly MenuEntry[] => {
    const tabRef = decodeTab(tabId)
    const of = sessionOfTab(tabId)
    const tabItems = [...tabKeepItems(tabId), ...tabCloseItems(tabId)]
    if (of !== null) return [...sessionRowMenuItems(of), ...tabItems]
    if (tabRef.kind === "page") {
      const station = stationsById.get(tabRef.stationId)
      return [...(station === undefined ? [] : sectionMenuItems(tabRef.stationId).slice(0, -1)), ...tabItems]
    }
    return tabItems
  }

  const paletteSessionId = palette?.session ?? (focusedTile === null ? null : sessionOfTab(focusedTile.active))
  const paletteSession = paletteSessionId === null ? undefined : sessionsById.get(paletteSessionId)?.session
  const paletteWorld = {
    stations: listed,
    panes,
    focused: focusedIndex,
    reloadFailing: reloadFailingIds.length,
    homeSaved,
    now,
    history: paletteHistory,
    session: paletteSession === undefined ? null : { id: paletteSession.id, menu: sessionMenuFacts(paletteSession) },
    tab: focusedTile?.active ?? null,
    tabClose: focusedTile === null ? null : tabCloseFacts(focusedTile, focusedTile.active),
    archived: paletteArchived,
  }

  const lost = state.status === "unavailable"
  const skew = lost && state.issue.code === "daemon-build-skew"
  const restarted = state.status === "connecting" && state.recovery === "daemon-restarted"
  const updates = getUpdatesPort()
  const banner = lost ? (
    <Banner tone="lost" title={state.issue.message} {...(skew ? {} : { onRetry: () => void client.retry().catch(refuse) })}>
      {skew ? "build skew" : "daemon lost"}
    </Banner>
  ) : restarted ? (
    <Banner tone="warn" busy title="Tend’s local service stopped unexpectedly and was started again; its log is daemon.log in the state directory.">
      daemon restarted
    </Banner>
  ) : null
  const swallow = lost
    ? (event: { preventDefault: () => void; stopPropagation: () => void }) => {
        event.preventDefault()
        event.stopPropagation()
      }
    : undefined
  function floatingMenuOf(): ReactNode {
    if (sectionMenu !== null) {
      const station = stationsById.get(sectionMenu.stationId)
      const pin = machinePins.get(sectionMenu.stationId)
      return (
        <Menu
          items={sectionMenuItems(sectionMenu.stationId)}
          width={236}
          {...(station === undefined ? {} : { title: { icon: stationIcon(station), label: station.title, ...(pin === undefined ? {} : { fact: shortMachine(pin.pinned) }) } })}
        />
      )
    }
    if (rowMenu !== null) {
      const { row, move } = rowMenu
      const sessionId = row.sessionId ?? ""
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
  const opening = snapshot === undefined && state.status === "connecting"
  const phoneOpening = phone && atHome && opening

  return (
    <MailAimsContext.Provider value={aims}>
    <DownloadsProvider view={downloads}>
    <div
      ref={root}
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
          opening={phoneOpening}
          machines={machines}
          signIn={isAccountSignedOut ? () => openSettingsAt("credentials") : null}
          questions={openAskCountsOf(snapshot)}
          openMenu={sectionMenu?.stationId ?? null}
          {...(preferences.sidebarWidth === undefined ? {} : { width: preferences.sidebarWidth })}
          {...(phone || slideOver ? {} : { touch: screen.kind === "tablet", onWidth: setSidebarWidth })}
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
        {updates === undefined ? null : <UpdateSlot port={updates} daemon={daemonStandingOf(state)} />}
        <ChecksOffMarker stations={stations} pins={[...machinePins.values()]} client={client} onRefuse={refuse} />
        <OutOfReachMarker machines={machinesOutOfReach ?? []} client={client} onRefuse={refuse} />
        <div
          className="contents"
          inert={lost ? true : undefined}
          onClickCapture={swallow}
          onPointerDownCapture={swallow}
        >
        {snapshot === undefined ? (
          opening ? <Opening /> : <div className="flex-1" />
        ) : tree === null ? (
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
                {
}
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
            {
}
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
      { }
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
        <CommandPalette<PaletteEntry | PageCommandEntry>
          {...(palette.page === undefined ? {} : { title: palette.page.title, placeholder: palette.page.placeholder })}
          query={palette.query}
          sections={[...(palette.page === undefined ? [] : pageCommandSections(palette.page, palette.query)), ...paletteSections(palette.query, paletteWorld)]}
          onQuery={(query) => setPalette({ ...palette, query })}
          onRun={(entry, beside) => {
            if (!("item" in entry)) {
              runPalette(entry, beside)
              return
            }
            try {
              const next = entry.item.onSelect()
              setPalette(next === undefined ? null : { query: next.query ?? "", mode: next, opening: ++commandCenterOpening.current })
            } catch (error) {
              setPalette(null)
              refuse(error)
            }
          }}
          onClose={() => setPalette(null)}
          onBack={palette.page === undefined ? null : () => setPalette({ query: "", ...(palette.session === undefined ? {} : { session: palette.session }) })}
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
      {downloadsOf === null || sessionsById.get(downloadsOf) === undefined ? null : (
        <DownloadsDialog
          sessionId={downloadsOf}
          title={`Downloads from ${sessionsById.get(downloadsOf)!.session.displayName || sessionsById.get(downloadsOf)!.session.callsign}`}
          view={downloads}
          onClose={() => setDownloadsOf(null)}
        />
      )}
      {renaming === null || sessionsById.get(renaming) === undefined ? null : (
        <RenameSessionDialog
          key={renaming}
          name={sessionsById.get(renaming)!.session.displayName || renaming}
          onSave={(displayName) => renameAsPerson(client.sessions.rename, sessionsById.get(renaming)!.session, displayName)}
          onCancel={() => setRenaming(null)}
        />
      )}
      {toasts.map((entry) => (
        <Toast key={entry.id} standsMs={TOAST_MS}>{entry.text}</Toast>
      ))}
      {fixed !== undefined ? null : (
        <div className="fixed bottom-4 right-4 z-[var(--z-drag)] flex max-w-[min(480px,calc(100vw-32px))] flex-col items-end gap-2 phone:bottom-[calc(16px+env(safe-area-inset-bottom))]">
          <AskNotices
            readAsks={readAsks}
            refreshKey={asksKeyOf(snapshot)}
            connected={state.status === "ready"}
            inView={asksInView}
            notifier={getAskNotifierPort()}
            focus={browserWindowFocus}
            onOpenSession={(id) => openSessionNow(id, "replace", undefined)}
            onOpenQuestions={() => openTab(QUESTIONS_TAB)}
          />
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
    </DownloadsProvider>
    </MailAimsContext.Provider>
  )
}
