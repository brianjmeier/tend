/**
 * The board as this person left it.
 *
 * Three facts belong to whoever is looking, not to the state document: which
 * stations they closed into their title bar, what order they dragged a
 * region's cards into, and the width their hand pinned a column to. None of
 * it is anything the daemon should know — a closed station still receives
 * every snapshot, and an order or a width is a preference about drawing,
 * not about the work — so all of it lives in the renderer's own storage,
 * and nothing about it ever rides the wire.
 *
 * One document, read once and written back whole. Where it is kept is a
 * PORT: the shell installs a file on disk (`board-store.ts`, the app's own
 * data directory — a document WebKit cannot evict), and with nothing
 * installed — the browser harness, a test — the document sits in
 * localStorage under one key. The cached snapshot is what the board obeys:
 * a change lands on it first and always, and only then is the document
 * offered to storage — so a store that refuses costs this person the next
 * launch and never the click they just made.
 *
 * Nothing here listens to another window. `subscribeBoardPreferences` hears
 * this window's own writes, which is what `useSyncExternalStore` needs;
 * a second window would learn of the first's writes at its next launch.
 * `reloadBoardPreferences` re-reads the document, which is how the tests
 * start from a known one.
 */

import type { BoardRef, DetachedSubject, WindowFrame } from "./own-window"
import { sameDetachedSubject } from "./own-window"
import { tabIsLive } from "../shell/tab-id"
import {
  parseWorkspaceTree,
  pruneDeparted,
  treeTabs,
  type WorkspaceTree,
} from "./workspace-layout"

const BOARD_KEY = "tend.board"

/* The document's key from the canvas era. Read once when the board key holds
   nothing, so a rename does not cost anyone their collapsed stations or card
   orders; the next write lands under the board key and the old document is
   left behind. */
const LEGACY_CANVAS_KEY = "tend.canvas"

export type BoardPreferences = {
  /** Stations closed into their title bar. */
  readonly collapsedStationIds: ReadonlySet<string>
  /** Per station: the card keys in the order the user dragged them into. */
  readonly cardOrders: ReadonlyMap<string, readonly string[]>
  /** The appearance this board last stood in. The settings document is the
   *  source of truth; this is the renderer's memory of what it last showed,
   *  so the first paint of the next launch is already the right ramp instead
   *  of a dark flash waiting for the shell to answer. */
  readonly appearance?: "light" | "dark"
  /** The scale this person's hand set the whole canvas to (⌘+/⌘−) —
   *  absent at 1. A drawing preference like a column width, so it lives
   *  here and never rides the wire. */
  readonly zoom?: number
  /** The rail — the folded collection beside a staged session — put away,
   *  so the stage takes the whole width. Absent is shown. A drawing
   *  preference like the zoom: the daemon never hears about it. */
  readonly railFolded?: true
  /** The workers deck over the composer — the children folded to their one
   *  counted line. Absent is open. A standing drawing preference like the
   *  rail's: it holds across conversations, and the daemon never hears it. */
  readonly workersFolded?: true
  /** The chat's column width, in px, beside a whiteboard — where the hand
   *  left the separator (the phone's split). Absent is the default split. */
  readonly chatColumn?: number
  /** The width the hand pinned the sidebar to, in px — absent at the
   *  drawn 244. A drawing preference like a column's width, so it lives
   *  here and never rides the wire. */
  readonly sidebarWidth?: number
  /** The order this person dragged their stations into — the station
   *  ids, the ones it names first. Absent is the daemon's listing
   *  order. A drawing preference like a column's width, so it lives
   *  here and never rides the wire. */
  readonly stationOrder?: readonly string[]
  /** The sheet's share of its pane along the divider's axis (h4) — where
   *  the hand left the divider, 0–1. Absent is the drawn split. */
  readonly sheetShare?: number
  /** How the collection is drawn: one split tree of tiles and tabs. A fresh
   *  workspace is one derived tab group; everything persisted here is a
   *  shape the hand built by moving tabs. A drawing preference like the
   *  rest: the daemon never hears about views (docs/views.md). */
  readonly workspace?: WorkspacePreferences
  /** The one thing on the stage when the board was left: a session, or a
   *  station's own desk. Absent is the Board whole. Restored only once a
   *  snapshot says the place still exists. */
  readonly focus?: BoardFocus
  /** The windows carried out of the main one — a station tab, a worker's
   *  board — with where each stood. Reopened at boot once a snapshot says
   *  the subject still exists. Absent is none. */
  readonly detached?: readonly DetachedWindowMemory[]
  /** Sessions whose board workspace is put away in the main window. The
   *  drawings and any detached renderer stand untouched; the app-bar pen
   *  opens the same workspace again. */
  readonly closedBoardSessionIds: ReadonlySet<string>
}

/** One detached window as the board remembers it. */
export type DetachedWindowMemory = {
  readonly subject: DetachedSubject
  readonly frame: WindowFrame
}

/** What stood on the stage: a session opened from a station, or a desk key
 *  a region opened on its own. Both name the station; only one a session. */
export type BoardFocus =
  | { readonly stationId: string; readonly sessionId: string; readonly desk?: undefined }
  | { readonly stationId: string; readonly desk: string; readonly sessionId?: undefined }

/** The workspace slice: the split tree, and which station stands current. */
export type WorkspacePreferences = {
  /** The split tree (`workspace-layout`). Absent is the empty workspace:
   *  no tiles yet, every station waiting in the picker. */
  readonly tree?: WorkspaceTree
  /** The saved Home (ledger 51 b): the tree the Home item restores, set by
   *  ⌘K 'Save layout as Home'. Absent is none — Home is one empty pane. */
  readonly home?: WorkspaceTree
  /** The station that stands current across the whole workspace — the
   *  active tile is whichever tile holds it. Null until a choice lands. */
  readonly active: string | null
}

/** A workspace that was never touched: no tiles, nothing current. */
export const DEFAULT_WORKSPACE: WorkspacePreferences = {
  active: null,
}

const EMPTY: BoardPreferences = {
  collapsedStationIds: new Set(),
  cardOrders: new Map(),
  closedBoardSessionIds: new Set(),
}

/* Resolved per call: the test DOM installs `window` after this module loads,
   and a webview may refuse storage entirely. */
const storage = (): Storage | null => {
  try {
    const own = (globalThis as { localStorage?: Storage }).localStorage
    if (own !== undefined) return own
    return (
      (globalThis as { window?: { localStorage?: Storage } }).window
        ?.localStorage ?? null
    )
  } catch {
    return null
  }
}

/** Where the document is kept. `read` answers what storage holds — null for
 *  nothing — and `write` offers the whole document; a store that cannot keep
 *  it swallows the refusal, the snapshot already stands. */
export interface BoardStorePort {
  readonly read: () => string | null
  readonly write: (document: string) => void
}

/* The document as the browser keeps it: one key, with the canvas-era key
   read once when the board key holds nothing. */
const localStorageStore = (): BoardStorePort | null => {
  const store = storage()
  if (store === null) return null
  return {
    read: () => store.getItem(BOARD_KEY) ?? store.getItem(LEGACY_CANVAS_KEY),
    write: (document) => store.setItem(BOARD_KEY, document),
  }
}

/** The document the browser's storage holds, for a shell that is about to
 *  keep it elsewhere: null when it holds none. */
export const legacyStoredDocument = (): string | null => {
  try {
    return localStorageStore()?.read() ?? null
  } catch {
    return null
  }
}

let installedStore: BoardStorePort | undefined

/** Installs the shell's store, or clears it back to the browser's when
 *  called with nothing. Either way the document is read again. */
export const installBoardStorePort = (port?: BoardStorePort): void => {
  installedStore = port
  reloadBoardPreferences()
}

const currentStore = (): BoardStorePort | null =>
  installedStore ?? localStorageStore()

/* Whatever was written, read the way a draw is read: take what matches the
   shape, ignore the rest, never crash on it. */
const stringsIn = (value: unknown): readonly string[] =>
  Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : []

/* The v1 workspace slice (the modes prototype): a mode, a strip order, an
   active tab, and a pinned grid. Read once, written back as a tree with
   the next write — and the old keys are gone from the document from then
   on. What v1 never persisted (tabs mode's full tab list, a grid's
   unpinned stations) cannot be rebuilt here — the renderer's coverage law
   admits whatever the tree lacks, which lands the same shapes: tabs mode
   gathers everything into its one tile, a migrated grid's row of pinned
   tiles takes the rest as tabs of the first. */
const migrateWorkspaceV1 = (value: {
  readonly mode?: unknown
  readonly tabOrder?: unknown
  readonly activeTab?: unknown
  readonly grid?: unknown
}): WorkspacePreferences | undefined => {
  const activeTab =
    typeof value.activeTab === "string" ? value.activeTab : null
  if (value.mode === "tabs") {
    const order = stringsIn(value.tabOrder)
    const tabs =
      activeTab !== null && !order.includes(activeTab)
        ? [...order, activeTab]
        : order
    if (tabs.length === 0) {
      return activeTab === null ? undefined : { active: activeTab }
    }
    const active = activeTab ?? tabs[0]!
    return { tree: { kind: "tile", tabs, active }, active }
  }
  if (value.mode === "grid") {
    const pinned = stringsIn(value.grid)
    if (pinned.length === 0) {
      return activeTab === null ? undefined : { active: activeTab }
    }
    const tree: WorkspaceTree =
      pinned.length === 1
        ? { kind: "tile", tabs: [pinned[0]!], active: pinned[0]! }
        : {
            kind: "split",
            direction: "row",
            children: pinned.map((id) => ({
              node: { kind: "tile", tabs: [id], active: id },
              ratio: 1,
            })),
          }
    return {
      tree,
      active: activeTab !== null && pinned.includes(activeTab)
        ? activeTab
        : pinned[0]!,
    }
  }
  /* Board mode carried no tree at all. */
  return activeTab === null ? undefined : { active: activeTab }
}

/* The workspace slice, read the same way: a tree only when it parses, and
   a slice at all only when the document holds one. */
const workspaceIn = (value: unknown): WorkspacePreferences | undefined => {
  if (typeof value !== "object" || value === null) return undefined
  const { mode, tree, active, home } = value as {
    readonly mode?: unknown
    readonly tree?: unknown
    readonly active?: unknown
    readonly home?: unknown
  }
  if (typeof mode === "string") {
    return migrateWorkspaceV1(value as Parameters<typeof migrateWorkspaceV1>[0])
  }
  const parsed = parseWorkspaceTree(tree)
  const saved = parseWorkspaceTree(home)
  const current = typeof active === "string" ? active : null
  if (parsed === undefined && current === null && saved === undefined) return undefined
  return { ...(parsed === undefined ? {} : { tree: parsed }), ...(saved === undefined ? {} : { home: saved }), active: current }
}

/* A slice back at every default is no preference at all — it writes as
   nothing, the way an empty order does. */
const workspaceIsDefault = (workspace: WorkspacePreferences): boolean =>
  workspace.tree === undefined && workspace.active === null && workspace.home === undefined

/* A browser that stored its board before the station rename wrote
   `contextId` and the window kind "context"; both still read as the station
   they name, and the next write stores the station spellings. */
const LEGACY_STATION_KIND = "context"
const stationIdIn = (value: object): string | undefined => {
  const { stationId, contextId } = value as { readonly stationId?: unknown; readonly contextId?: unknown }
  const id = stationId ?? contextId
  return typeof id === "string" && id !== "" ? id : undefined
}

/* The stage as it was left, read the same way: a session or a desk, on a
   named station, or nothing at all. */
const focusIn = (value: unknown): BoardFocus | undefined => {
  if (typeof value !== "object" || value === null) return undefined
  const { sessionId, desk } = value as {
    readonly sessionId?: unknown
    readonly desk?: unknown
  }
  const stationId = stationIdIn(value)
  if (stationId === undefined) return undefined
  if (typeof sessionId === "string" && sessionId !== "") {
    return { stationId, sessionId }
  }
  if (typeof desk === "string" && desk !== "") return { stationId, desk }
  return undefined
}

const frameIn = (value: unknown): WindowFrame | undefined => {
  if (typeof value !== "object" || value === null) return undefined
  const { x, y, width, height } = value as Record<string, unknown>
  if (
    typeof x !== "number" ||
    typeof y !== "number" ||
    typeof width !== "number" ||
    typeof height !== "number" ||
    ![x, y, width, height].every(Number.isFinite) ||
    width <= 0 ||
    height <= 0
  ) {
    return undefined
  }
  return { x, y, width, height }
}

const boardRefIn = (value: unknown): BoardRef | undefined => {
  if (typeof value !== "object" || value === null) return undefined
  const { sessionId, boardId } = value as Record<string, unknown>
  return typeof sessionId === "string" &&
    sessionId !== "" &&
    typeof boardId === "string" &&
    boardId !== ""
    ? { sessionId, boardId }
    : undefined
}

const boardRefsIn = (value: unknown): readonly BoardRef[] =>
  Array.isArray(value)
    ? value.flatMap((entry) => {
        const ref = boardRefIn(entry)
        return ref === undefined ? [] : [ref]
      })
    : []

const detachedSubjectIn = (value: unknown): DetachedSubject | undefined => {
  if (typeof value !== "object" || value === null) return undefined
  const { kind, sessionId, boardId, id, boards } = value as Record<string, unknown>
  const stationId = stationIdIn(value)
  if ((kind === "station" || kind === LEGACY_STATION_KIND) && stationId !== undefined) {
    return { kind: "station", stationId }
  }
  if (kind === "boards" && typeof id === "string" && id !== "") {
    const refs = boardRefsIn(boards)
    return refs.length === 0 ? undefined : { kind: "boards", id, boards: refs }
  }
  /* The shape before a window held several boards: one board, its window
     named after it. One that named no board cannot be placed — dropped. */
  if (kind === "board" && typeof sessionId === "string" && sessionId !== "") {
    return typeof boardId === "string" && boardId !== ""
      ? { kind: "boards", id: `${sessionId}.${boardId}`, boards: [{ sessionId, boardId }] }
      : undefined
  }
  return undefined
}

/* Each remembered window must carry a subject and a frame; a malformed
   entry is dropped alone, never the list. */
const detachedIn = (value: unknown): readonly DetachedWindowMemory[] => {
  if (!Array.isArray(value)) return []
  const memories: DetachedWindowMemory[] = []
  for (const entry of value) {
    if (typeof entry !== "object" || entry === null) continue
    const subject = detachedSubjectIn((entry as Record<string, unknown>).subject)
    const frame = frameIn((entry as Record<string, unknown>).frame)
    if (subject !== undefined && frame !== undefined) memories.push({ subject, frame })
  }
  return memories
}

const load = (): BoardPreferences => {
  const store = currentStore()
  if (store === null) return EMPTY
  let document: unknown
  try {
    const raw = store.read()
    if (raw === null) return EMPTY
    document = JSON.parse(raw)
  } catch {
    return EMPTY
  }
  if (typeof document !== "object" || document === null) return EMPTY
  const {
    appearance,
    collapsed,
    orders,
    workspace,
    zoom,
    rail,
    workers,
    chatColumn,
    sidebarWidth,
    stationOrder,
    sheetShare,
    focus,
    detached,
    closedBoardSessions,
    hiddenBoards,
  } = document as {
      readonly appearance?: unknown
      readonly collapsed?: unknown
      readonly orders?: unknown
      readonly workspace?: unknown
      readonly zoom?: unknown
      readonly rail?: unknown
      readonly workers?: unknown
      readonly chatColumn?: unknown
      readonly sidebarWidth?: unknown
      readonly stationOrder?: unknown
      readonly sheetShare?: unknown
      readonly focus?: unknown
      readonly detached?: unknown
      readonly closedBoardSessions?: unknown
      /** The short-lived per-board shape before the app-bar toggle. */
      readonly hiddenBoards?: unknown
    }
  const detachedWindows = detachedIn(detached)
  const closedBoardSessionIds = new Set([
    ...stringsIn(closedBoardSessions),
    ...boardRefsIn(hiddenBoards).map((ref) => ref.sessionId),
  ])
  const cardOrders = new Map<string, readonly string[]>()
  if (typeof orders === "object" && orders !== null) {
    for (const [stationId, value] of Object.entries(orders)) {
      const keys = stringsIn(value)
      if (keys.length > 0) cardOrders.set(stationId, keys)
    }
  }
  const workspaceSlice = workspaceIn(workspace)
  const stationOrderIds = stringsIn(stationOrder)
  return {
    collapsedStationIds: new Set(stringsIn(collapsed)),
    cardOrders,
    ...(stationOrderIds.length === 0 ? {} : { stationOrder: stationOrderIds }),
    ...(appearance === "light" || appearance === "dark" ? { appearance } : {}),
    ...(typeof zoom === "number" && zoomStands(zoom) && zoom !== 1
      ? { zoom }
      : {}),
    ...(rail === "folded" ? { railFolded: true as const } : {}),
    ...(workers === "folded" ? { workersFolded: true as const } : {}),
    ...(typeof chatColumn === "number" && chatColumnStands(chatColumn) ? { chatColumn } : {}),
    ...(typeof sidebarWidth === "number" && sidebarWidthStands(sidebarWidth) ? { sidebarWidth } : {}),
    ...(typeof sheetShare === "number" && sheetShareStands(sheetShare) ? { sheetShare } : {}),
    ...(workspaceSlice === undefined || workspaceIsDefault(workspaceSlice)
      ? {}
      : { workspace: workspaceSlice }),
    ...(focusIn(focus) === undefined ? {} : { focus: focusIn(focus) }),
    ...(detachedWindows.length === 0 ? {} : { detached: detachedWindows }),
    closedBoardSessionIds,
  }
}

const serialize = (preferences: BoardPreferences): string =>
  JSON.stringify({
    ...(preferences.appearance === undefined
      ? {}
      : { appearance: preferences.appearance }),
    collapsed: [...preferences.collapsedStationIds],
    orders: Object.fromEntries(preferences.cardOrders),
    ...(preferences.stationOrder === undefined
      ? {}
      : { stationOrder: preferences.stationOrder }),
    ...(preferences.zoom === undefined ? {} : { zoom: preferences.zoom }),
    ...(preferences.railFolded === true ? { rail: "folded" } : {}),
    ...(preferences.workersFolded === true ? { workers: "folded" } : {}),
    ...(preferences.chatColumn === undefined ? {} : { chatColumn: preferences.chatColumn }),
    ...(preferences.sidebarWidth === undefined ? {} : { sidebarWidth: preferences.sidebarWidth }),
    ...(preferences.sheetShare === undefined ? {} : { sheetShare: preferences.sheetShare }),
    ...(preferences.workspace === undefined ||
    workspaceIsDefault(preferences.workspace)
      ? {}
      : {
          workspace: {
            ...(preferences.workspace.tree === undefined
              ? {}
              : { tree: preferences.workspace.tree }),
            ...(preferences.workspace.home === undefined ? {} : { home: preferences.workspace.home }),
            active: preferences.workspace.active,
          },
        }),
    ...(preferences.focus === undefined
      ? {}
      : {
          focus:
            preferences.focus.sessionId === undefined
              ? { stationId: preferences.focus.stationId, desk: preferences.focus.desk }
              : { stationId: preferences.focus.stationId, sessionId: preferences.focus.sessionId },
        }),
    ...(preferences.detached === undefined || preferences.detached.length === 0
      ? {}
      : { detached: preferences.detached }),
    ...(preferences.closedBoardSessionIds.size === 0
      ? {}
      : { closedBoardSessions: [...preferences.closedBoardSessionIds] }),
  })

let snapshot: BoardPreferences | null = null
const listeners = new Set<() => void>()

/** The board preferences as they stand. Stable between writes. */
export const readBoardPreferences = (): BoardPreferences =>
  (snapshot ??= load())

/** Re-reads the document — how a test starts from a known one. */
export const reloadBoardPreferences = (): void => {
  snapshot = load()
  for (const listener of listeners) listener()
}

export const subscribeBoardPreferences = (
  listener: () => void,
): (() => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/* The one write path. The change reaches the snapshot before storage is even
   asked, so a refusal to remember is never a refusal to act; a change that
   changes nothing touches neither. */
const commit = (
  change: (current: BoardPreferences) => BoardPreferences,
): void => {
  const current = readBoardPreferences()
  const next = change(current)
  if (next === current) return
  snapshot = next
  const store = currentStore()
  if (store !== null) {
    try {
      store.write(serialize(next))
    } catch {
      /* Remembered for this run, forgotten by the next one. */
    }
  }
  for (const listener of listeners) listener()
}

/* Whether a remembered order already stands the way this one asks for, key
   for key. An empty order means "no order at all", so it matches only a
   document that remembered none — the same rule for a region's cards and for
   the stations themselves. */
const orderStands = (
  standing: readonly string[] | undefined,
  keys: readonly string[],
): boolean =>
  keys.length === 0
    ? standing === undefined
    : standing !== undefined &&
      standing.length === keys.length &&
      standing.every((key, index) => key === keys[index])

export const setStationCollapsed = (
  stationId: string,
  collapsed: boolean,
): void =>
  commit((current) => {
    if (current.collapsedStationIds.has(stationId) === collapsed) return current
    const collapsedStationIds = new Set(current.collapsedStationIds)
    if (collapsed) collapsedStationIds.add(stationId)
    else collapsedStationIds.delete(stationId)
    return { ...current, collapsedStationIds }
  })

export const setStationCardOrder = (
  stationId: string,
  keys: readonly string[],
): void =>
  commit((current) => {
    if (orderStands(current.cardOrders.get(stationId), keys)) return current
    const cardOrders = new Map(current.cardOrders)
    if (keys.length === 0) cardOrders.delete(stationId)
    else cardOrders.set(stationId, [...keys])
    return { ...current, cardOrders }
  })

/** The order the hand put the stations in; an empty list forgets it. */
export const setStationOrder = (ids: readonly string[]): void =>
  commit((current) => {
    if (orderStands(current.stationOrder, ids)) return current
    if (ids.length === 0) {
      const { stationOrder: _, ...rest } = current
      return rest
    }
    return { ...current, stationOrder: [...ids] }
  })

/** Remembers the appearance the board is standing in. */
export const rememberAppearance = (appearance: "light" | "dark"): void =>
  commit((current) =>
    current.appearance === appearance ? current : { ...current, appearance },
  )

/** The bounds a canvas scale must stand inside to be remembered. */
export const BOARD_ZOOM_BOUNDS = { minimum: 0.5, maximum: 2 } as const

const zoomStands = (zoom: number): boolean =>
  Number.isFinite(zoom) &&
  zoom >= BOARD_ZOOM_BOUNDS.minimum &&
  zoom <= BOARD_ZOOM_BOUNDS.maximum

/** The scale the person set the canvas to; 1 forgets it. */
export const setBoardZoom = (zoom: number): void =>
  commit((current) => {
    if (!zoomStands(zoom)) return current
    if (zoom === 1) {
      if (current.zoom === undefined) return current
      const { zoom: _, ...rest } = current
      return rest
    }
    return current.zoom === zoom ? current : { ...current, zoom }
  })

/** The chat column's bounds beside a whiteboard, in px. */
export const CHAT_COLUMN_BOUNDS = { minimum: 360, maximum: 1600 } as const
const chatColumnStands = (width: number): boolean =>
  Number.isFinite(width) && width >= CHAT_COLUMN_BOUNDS.minimum && width <= CHAT_COLUMN_BOUNDS.maximum

/** Where the hand left the separator; `null` returns to the default split. */
export const setChatColumn = (width: number | null): void =>
  commit((current) => {
    if (width === null) {
      if (current.chatColumn === undefined) return current
      const { chatColumn: _, ...rest } = current
      return rest
    }
    const rounded = Math.round(width)
    if (!chatColumnStands(rounded)) return current
    return current.chatColumn === rounded ? current : { ...current, chatColumn: rounded }
  })

/** The sidebar's bounds, in px: narrower than this is the rail's job (the
 *  divider snaps to it), wider is a column nobody asked for. */
export const SIDEBAR_BOUNDS = { minimum: 180, maximum: 420 } as const
const sidebarWidthStands = (width: number): boolean =>
  Number.isFinite(width) && width >= SIDEBAR_BOUNDS.minimum && width <= SIDEBAR_BOUNDS.maximum

/** Where the hand left the sidebar's edge; `null` returns to the drawn 244. */
export const setSidebarWidth = (width: number | null): void =>
  commit((current) => {
    if (width === null) {
      if (current.sidebarWidth === undefined) return current
      const { sidebarWidth: _, ...rest } = current
      return rest
    }
    const rounded = Math.round(width)
    if (!sidebarWidthStands(rounded)) return current
    return current.sidebarWidth === rounded ? current : { ...current, sidebarWidth: rounded }
  })

const sheetShareStands = (share: number): boolean => Number.isFinite(share) && share > 0 && share <= 1

/** Where the hand left the sheet's divider, as the sheet's share of the
 *  pane; `null` returns to the drawn split. */
export const setSheetShare = (share: number | null): void =>
  commit((current) => {
    if (share === null) {
      if (current.sheetShare === undefined) return current
      const { sheetShare: _, ...rest } = current
      return rest
    }
    const rounded = Math.round(share * 1000) / 1000
    if (!sheetShareStands(rounded)) return current
    return current.sheetShare === rounded ? current : { ...current, sheetShare: rounded }
  })

/** Fold the rail away or bring it back. Shown is absence, never `false`. */
export const setRailFolded = (folded: boolean): void =>
  commit((current) => {
    if (folded) {
      return current.railFolded === true ? current : { ...current, railFolded: true }
    }
    if (current.railFolded === undefined) return current
    const { railFolded: _, ...rest } = current
    return rest
  })

/** Fold the workers deck away or bring it back. Shown is absence, never
 *  `false` — the rail's rule, and every open pane hears the change through
 *  `subscribeBoardPreferences` rather than waiting for its next mount. */
export const setWorkersFolded = (folded: boolean): void =>
  commit((current) => {
    if (folded) {
      return current.workersFolded === true ? current : { ...current, workersFolded: true }
    }
    if (current.workersFolded === undefined) return current
    const { workersFolded: _, ...rest } = current
    return rest
  })

/* The workspace writers all speak through one change to the slice, so the
   slice's own no-op rule — nothing changed, nothing written — lives once.
   The tree's laws return their input reference when an edit changes
   nothing, so reference identity is the whole no-op check. */
const commitWorkspace = (
  change: (current: WorkspacePreferences) => WorkspacePreferences,
): void =>
  commit((current) => {
    const standing = current.workspace ?? DEFAULT_WORKSPACE
    const next = change(standing)
    if (next === standing) return current
    if (workspaceIsDefault(next)) {
      if (current.workspace === undefined) return current
      const { workspace: _, ...rest } = current
      return rest
    }
    return { ...current, workspace: next }
  })

/** The saved Home: the tree ⌘K 'Save layout as Home' keeps for the Home
 *  item; null forgets it. */
export const setHomeLayout = (home: WorkspaceTree | null): void =>
  commitWorkspace((current) => {
    if (home === null) {
      if (current.home === undefined) return current
      const { home: _, ...rest } = current
      return rest
    }
    return { ...current, home }
  })

/** The split tree the workspace stands in; null hands it back to the
 *  derived tab group. */
export const setWorkspaceTree = (tree: WorkspaceTree | null): void =>
  commitWorkspace((current) => {
    if (tree === null) {
      if (current.tree === undefined) return current
      const { tree: _, ...rest } = current
      return rest
    }
    return current.tree === tree ? current : { ...current, tree }
  })

/** The station that stands current across the workspace; null forgets the
 *  choice. */
export const setWorkspaceActiveStation = (stationId: string | null): void =>
  commitWorkspace((current) =>
    current.active === stationId ? current : { ...current, active: stationId },
  )

const focusStands = (
  standing: BoardFocus | undefined,
  next: BoardFocus | null,
): boolean =>
  next === null
    ? standing === undefined
    : standing !== undefined &&
      standing.stationId === next.stationId &&
      standing.sessionId === next.sessionId &&
      standing.desk === next.desk

/** What stands on the stage; null is the Board whole. */
export const setBoardFocus = (focus: BoardFocus | null): void =>
  commit((current) => {
    if (focusStands(current.focus, focus)) return current
    if (focus === null) {
      const { focus: _, ...rest } = current
      return rest
    }
    return {
      ...current,
      focus:
        focus.sessionId === undefined
          ? { stationId: focus.stationId, desk: focus.desk }
          : { stationId: focus.stationId, sessionId: focus.sessionId },
    }
  })

/** A window carried out: remembered with its frame, one entry per subject. */
export const rememberDetachedWindow = (memory: DetachedWindowMemory): void =>
  commit((current) => ({
    ...current,
    detached: [
      ...(current.detached ?? []).filter(
        (entry) => !sameDetachedSubject(entry.subject, memory.subject),
      ),
      memory,
    ],
  }))

/** A window of boards told what it holds now — its frame stays. */
export const updateDetachedBoards = (id: string, boards: readonly BoardRef[]): void =>
  commit((current) => ({
    ...current,
    detached: (current.detached ?? []).map((entry) =>
      entry.subject.kind === "boards" && entry.subject.id === id
        ? { ...entry, subject: { ...entry.subject, boards } }
        : entry,
    ),
  }))

/** Puts one session's board workspace away in the main window. */
export const closeBoardWorkspace = (sessionId: string): void =>
  commit((current) => {
    if (current.closedBoardSessionIds.has(sessionId)) return current
    const closedBoardSessionIds = new Set(current.closedBoardSessionIds)
    closedBoardSessionIds.add(sessionId)
    return { ...current, closedBoardSessionIds }
  })

/** Opens one session's board workspace in the main window. */
export const openBoardWorkspace = (sessionId: string): void =>
  commit((current) => {
    if (!current.closedBoardSessionIds.has(sessionId)) return current
    const closedBoardSessionIds = new Set(current.closedBoardSessionIds)
    closedBoardSessionIds.delete(sessionId)
    return { ...current, closedBoardSessionIds }
  })

/** A window closed, or its subject gone: forgotten. A window of boards is
 *  named by its handle alone. */
export const forgetDetachedWindow = (subject: DetachedSubject): void =>
  commit((current) => {
    const kept = (current.detached ?? []).filter(
      (entry) => !sameDetachedSubject(entry.subject, subject),
    )
    if (kept.length === (current.detached ?? []).length) return current
    const { detached: _, ...rest } = current
    return kept.length === 0 ? rest : { ...rest, detached: kept }
  })

/* Without a session list, every session tab the tree holds counts as live. */
const sessionIdsIn = (tree: WorkspaceTree | undefined, id: string): readonly string[] =>
  [...(tree === undefined ? [] : treeTabs(tree)), id].flatMap((tab) =>
    tab.startsWith("s:") || tab.startsWith("t:") ? [tab.slice(2)] : [],
  )

/**
 * Forgets the stations that are no longer on the board. A preference is
 * about something the person is looking at; a station they deleted last
 * month should not keep a slot in the document forever.
 */
export const pruneBoardPreferences = (
  liveStationIds: readonly string[],
  liveSessionIds?: readonly string[],
): void =>
  commit((current) => {
    const live = new Set(liveStationIds)
    const liveSessions =
      liveSessionIds === undefined ? undefined : new Set(liveSessionIds)
    const focus =
      current.focus !== undefined && live.has(current.focus.stationId)
        ? current.focus
        : undefined
    const collapsed = [...current.collapsedStationIds].filter((id) =>
      live.has(id),
    )
    const orders = [...current.cardOrders].filter(([id]) => live.has(id))
    const standingStations =
      current.stationOrder === undefined ? [] : current.stationOrder
    const stationOrder = standingStations.filter((id) => live.has(id))
    const closedBoardSessionIds =
      liveSessions === undefined
        ? current.closedBoardSessionIds
        : new Set(
            [...current.closedBoardSessionIds].filter((id) =>
              liveSessions.has(id),
            ),
          )
    /* A tab stays while the board holds what it names (shell/tab-id):
       a session or a station; the fixed pages always. Sessions are pruned
       only once the caller has named the live ones. */
    const tabLive = (id: string): boolean =>
      tabIsLive(id, {
        stationIds: live,
        sessionIds: liveSessions ?? new Set(sessionIdsIn(current.workspace?.tree, id)),
      })
    const workspace = current.workspace
    const workspaceTree =
      workspace?.tree === undefined
        ? undefined
        : (pruneDeparted(workspace.tree, treeTabs(workspace.tree).filter(tabLive)) ?? undefined)
    const active =
      workspace?.active !== null && workspace?.active !== undefined
        ? tabLive(workspace.active)
          ? workspace.active
          : null
        : null
    const workspaceStands =
      workspace === undefined ||
      (workspaceTree === workspace.tree && active === workspace.active)
    if (
      collapsed.length === current.collapsedStationIds.size &&
      orders.length === current.cardOrders.size &&
      stationOrder.length === standingStations.length &&
      closedBoardSessionIds.size === current.closedBoardSessionIds.size &&
      workspaceStands &&
      focus === current.focus
    ) {
      return current
    }
    const { focus: _, stationOrder: _standing, ...kept } = current
    return {
      ...kept,
      ...(focus === undefined ? {} : { focus }),
      collapsedStationIds: new Set(collapsed),
      cardOrders: new Map(orders),
      ...(stationOrder.length === 0 ? {} : { stationOrder }),
      closedBoardSessionIds,
      ...(workspace === undefined ||
      workspaceIsDefault({
        ...(workspaceTree === undefined ? {} : { tree: workspaceTree }),
        active,
      })
        ? {}
        : {
            workspace: {
              ...(workspaceTree === undefined ? {} : { tree: workspaceTree }),
              active,
            },
          }),
    }
  })

/**
 * Paints the remembered appearance onto the document before anything else
 * renders. The settings the shell serves still decide — this only stops the
 * first frame of a launch from being the wrong ramp while the shell is asked.
 */
export const applyRememberedAppearance = (): void => {
  const remembered = readBoardPreferences().appearance
  if (remembered !== undefined) {
    document.documentElement.dataset.appearance = remembered
  }
}
