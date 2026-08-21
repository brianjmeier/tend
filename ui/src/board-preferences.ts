/**
 * The board as this person left it.
 *
 * Three facts belong to whoever is looking, not to the state document: which
 * contexts they closed into their title bar, what order they dragged a
 * region's cards into, and the width their hand pinned a column to. None of
 * it is anything the daemon should know — a closed context still receives
 * every snapshot, and an order or a width is a preference about drawing,
 * not about the work — so all of it lives in the renderer's own storage,
 * and nothing about it ever rides the wire.
 *
 * One document under one key, read once and written back whole. The cached
 * snapshot is what the board obeys: a change lands on it first and always,
 * and only then is the document offered to storage — so a webview with no
 * quota, or a browser in private mode, costs this person the next launch and
 * never the click they just made.
 *
 * Nothing here listens to another window. `subscribeBoardPreferences` hears
 * this window's own writes, which is what `useSyncExternalStore` needs;
 * a second window would learn of the first's writes at its next launch.
 * `reloadBoardPreferences` re-reads the document, which is how the tests
 * start from a known one.
 */

import type { WorkspaceMode } from "./workspace-layout"

const BOARD_KEY = "tend.board"

/* The document's key from the canvas era. Read once when the board key holds
   nothing, so a rename does not cost anyone their collapsed contexts or card
   orders; the next write lands under the board key and the old document is
   left behind. */
const LEGACY_CANVAS_KEY = "tend.canvas"

export type BoardPreferences = {
  /** Contexts closed into their title bar. */
  readonly collapsedContextIds: ReadonlySet<string>
  /** Per context: the card keys in the order the user dragged them into. */
  readonly cardOrders: ReadonlyMap<string, readonly string[]>
  /** Per context: the column width (px) the person's hand pinned, standing
   *  above the sizing law until the grip hands the column back. */
  readonly columnWidths: ReadonlyMap<string, number>
  /** The context ids in the order this person dragged the columns into —
   *  absent until they move one. This is the one ordering preference there
   *  is: without it the Board stands in the daemon's own listing order, and
   *  dragging is the one way to change it. */
  readonly contextOrder?: readonly string[]
  /** The appearance this board last stood in. The settings document is the
   *  source of truth; this is the renderer's memory of what it last showed,
   *  so the first paint of the next launch is already the right ramp instead
   *  of a dark flash waiting for the shell to answer. */
  readonly appearance?: "light" | "dark"
  /** The scale this person's hand set the whole canvas to (⌘+/⌘−) —
   *  absent at 1. A drawing preference like a column width, so it lives
   *  here and never rides the wire. */
  readonly zoom?: number
  /** How the collection is drawn: the one row, a tab strip, or a pinned
   *  grid — plus the strip's own facts. A drawing preference like the rest:
   *  the daemon never hears about views (docs/views.md). Absent until the
   *  person first leaves the Board. */
  readonly workspace?: WorkspacePreferences
}

/** The workspace slice: the mode, and the strip's standing within it. */
export type WorkspacePreferences = {
  /** The one row, one context at a time, or the pinned wall. */
  readonly mode: WorkspaceMode
  /** The strip's order, when this person arranged one — absent-minded like
   *  `contextOrder`: empty means the board's own listing order. */
  readonly tabOrder: readonly string[]
  /** The tab that stands open in tabs mode; null while none was chosen. */
  readonly activeTab: string | null
  /** The contexts pinned into the grid, in tile order. */
  readonly grid: readonly string[]
}

/** A workspace that was never touched: the Board, and nothing remembered. */
export const DEFAULT_WORKSPACE: WorkspacePreferences = {
  mode: "board",
  tabOrder: [],
  activeTab: null,
  grid: [],
}

const EMPTY: BoardPreferences = {
  collapsedContextIds: new Set(),
  cardOrders: new Map(),
  columnWidths: new Map(),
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

/* Whatever was written, read the way a draw is read: take what matches the
   shape, ignore the rest, never crash on it. */
const stringsIn = (value: unknown): readonly string[] =>
  Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : []

/* The workspace slice, read the same way: a mode only when it names one of
   the three, and a slice at all only when the document holds one. */
const workspaceIn = (value: unknown): WorkspacePreferences | undefined => {
  if (typeof value !== "object" || value === null) return undefined
  const { mode, tabOrder, activeTab, grid } = value as {
    readonly mode?: unknown
    readonly tabOrder?: unknown
    readonly activeTab?: unknown
    readonly grid?: unknown
  }
  return {
    mode:
      mode === "tabs" || mode === "grid" || mode === "board"
        ? mode
        : DEFAULT_WORKSPACE.mode,
    tabOrder: stringsIn(tabOrder),
    activeTab: typeof activeTab === "string" ? activeTab : null,
    grid: stringsIn(grid),
  }
}

/* A slice back at every default is no preference at all — it writes as
   nothing, the way an empty order does. */
const workspaceIsDefault = (workspace: WorkspacePreferences): boolean =>
  workspace.mode === DEFAULT_WORKSPACE.mode &&
  workspace.tabOrder.length === 0 &&
  workspace.activeTab === null &&
  workspace.grid.length === 0

const load = (): BoardPreferences => {
  const store = storage()
  if (store === null) return EMPTY
  let document: unknown
  try {
    const raw =
      store.getItem(BOARD_KEY) ?? store.getItem(LEGACY_CANVAS_KEY)
    if (raw === null) return EMPTY
    document = JSON.parse(raw)
  } catch {
    return EMPTY
  }
  if (typeof document !== "object" || document === null) return EMPTY
  const { appearance, collapsed, orders, contextOrder, widths, workspace, zoom } =
    document as {
      readonly appearance?: unknown
      readonly collapsed?: unknown
      readonly orders?: unknown
      readonly contextOrder?: unknown
      readonly widths?: unknown
      readonly workspace?: unknown
      readonly zoom?: unknown
    }
  const cardOrders = new Map<string, readonly string[]>()
  if (typeof orders === "object" && orders !== null) {
    for (const [contextId, value] of Object.entries(orders)) {
      const keys = stringsIn(value)
      if (keys.length > 0) cardOrders.set(contextId, keys)
    }
  }
  const columnWidths = new Map<string, number>()
  if (typeof widths === "object" && widths !== null) {
    for (const [contextId, value] of Object.entries(widths)) {
      if (typeof value === "number" && Number.isFinite(value) && value > 0) {
        columnWidths.set(contextId, Math.round(value))
      }
    }
  }
  const contextIds = stringsIn(contextOrder)
  const workspaceSlice = workspaceIn(workspace)
  return {
    collapsedContextIds: new Set(stringsIn(collapsed)),
    cardOrders,
    columnWidths,
    ...(contextIds.length === 0 ? {} : { contextOrder: contextIds }),
    ...(appearance === "light" || appearance === "dark" ? { appearance } : {}),
    ...(typeof zoom === "number" && zoomStands(zoom) && zoom !== 1
      ? { zoom }
      : {}),
    ...(workspaceSlice === undefined || workspaceIsDefault(workspaceSlice)
      ? {}
      : { workspace: workspaceSlice }),
  }
}

const serialize = (preferences: BoardPreferences): string =>
  JSON.stringify({
    ...(preferences.appearance === undefined
      ? {}
      : { appearance: preferences.appearance }),
    collapsed: [...preferences.collapsedContextIds],
    orders: Object.fromEntries(preferences.cardOrders),
    ...(preferences.columnWidths.size === 0
      ? {}
      : { widths: Object.fromEntries(preferences.columnWidths) }),
    ...(preferences.contextOrder === undefined
      ? {}
      : { contextOrder: preferences.contextOrder }),
    ...(preferences.zoom === undefined ? {} : { zoom: preferences.zoom }),
    ...(preferences.workspace === undefined ||
    workspaceIsDefault(preferences.workspace)
      ? {}
      : {
          workspace: {
            mode: preferences.workspace.mode,
            tabOrder: preferences.workspace.tabOrder,
            activeTab: preferences.workspace.activeTab,
            grid: preferences.workspace.grid,
          },
        }),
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
  const store = storage()
  if (store !== null) {
    try {
      store.setItem(BOARD_KEY, serialize(next))
    } catch {
      /* Remembered for this run, forgotten by the next one. */
    }
  }
  for (const listener of listeners) listener()
}

/* Whether a remembered order already stands the way this one asks for, key
   for key. An empty order means "no order at all", so it matches only a
   document that remembered none — the same rule for a region's cards and for
   the contexts themselves. */
const orderStands = (
  standing: readonly string[] | undefined,
  keys: readonly string[],
): boolean =>
  keys.length === 0
    ? standing === undefined
    : standing !== undefined &&
      standing.length === keys.length &&
      standing.every((key, index) => key === keys[index])

export const setContextCollapsed = (
  contextId: string,
  collapsed: boolean,
): void =>
  commit((current) => {
    if (current.collapsedContextIds.has(contextId) === collapsed) return current
    const collapsedContextIds = new Set(current.collapsedContextIds)
    if (collapsed) collapsedContextIds.add(contextId)
    else collapsedContextIds.delete(contextId)
    return { ...current, collapsedContextIds }
  })

export const setContextCardOrder = (
  contextId: string,
  keys: readonly string[],
): void =>
  commit((current) => {
    if (orderStands(current.cardOrders.get(contextId), keys)) return current
    const cardOrders = new Map(current.cardOrders)
    if (keys.length === 0) cardOrders.delete(contextId)
    else cardOrders.set(contextId, [...keys])
    return { ...current, cardOrders }
  })

/** The width this person's hand pinned a column to; null forgets it and
 *  hands the column back to the sizing law. */
export const setContextColumnWidth = (
  contextId: string,
  width: number | null,
): void =>
  commit((current) => {
    const standing = current.columnWidths.get(contextId)
    if (width === null) {
      if (standing === undefined) return current
      const columnWidths = new Map(current.columnWidths)
      columnWidths.delete(contextId)
      return { ...current, columnWidths }
    }
    const rounded = Math.round(width)
    if (!Number.isFinite(rounded) || rounded <= 0 || standing === rounded) {
      return current
    }
    const columnWidths = new Map(current.columnWidths)
    columnWidths.set(contextId, rounded)
    return { ...current, columnWidths }
  })

/** The order this person dragged the contexts into; empty forgets it and
 *  hands ordering back to the settings policy. */
export const setBoardContextOrder = (ids: readonly string[]): void =>
  commit((current) => {
    if (orderStands(current.contextOrder, ids)) return current
    if (ids.length === 0) {
      const { contextOrder: _, ...rest } = current
      return rest
    }
    return { ...current, contextOrder: [...ids] }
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

/* The workspace writers all speak through one change to the slice, so the
   slice's own no-op rule — nothing changed, nothing written — lives once. */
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

/** The mode the collection is drawn in — the one row, tabs, or the grid. */
export const setWorkspaceMode = (mode: WorkspaceMode): void =>
  commitWorkspace((current) =>
    current.mode === mode ? current : { ...current, mode },
  )

/** The tab that stands open in tabs mode; null forgets the choice. */
export const setWorkspaceActiveTab = (contextId: string | null): void =>
  commitWorkspace((current) =>
    current.activeTab === contextId
      ? current
      : { ...current, activeTab: contextId },
  )

/** The strip's order as this person arranged it; empty forgets it. */
export const setWorkspaceTabOrder = (ids: readonly string[]): void =>
  commitWorkspace((current) =>
    orderStands(current.tabOrder, ids) ? current : { ...current, tabOrder: [...ids] },
  )

/** Pins a context into the grid, at the wall's end; pinning twice stands. */
export const pinWorkspaceTile = (contextId: string): void =>
  commitWorkspace((current) =>
    current.grid.includes(contextId)
      ? current
      : { ...current, grid: [...current.grid, contextId] },
  )

/** Lifts a context out of the grid; one that was never pinned stands. */
export const unpinWorkspaceTile = (contextId: string): void =>
  commitWorkspace((current) =>
    current.grid.includes(contextId)
      ? { ...current, grid: current.grid.filter((id) => id !== contextId) }
      : current,
  )

/**
 * Forgets the contexts that are no longer on the board. A preference is
 * about something the person is looking at; a context they deleted last
 * month should not keep a slot in the document forever.
 */
export const pruneBoardPreferences = (
  liveContextIds: readonly string[],
): void =>
  commit((current) => {
    const live = new Set(liveContextIds)
    const collapsed = [...current.collapsedContextIds].filter((id) =>
      live.has(id),
    )
    const orders = [...current.cardOrders].filter(([id]) => live.has(id))
    const widths = [...current.columnWidths].filter(([id]) => live.has(id))
    const contextOrder = current.contextOrder?.filter((id) => live.has(id))
    const workspace = current.workspace
    const tabOrder = workspace?.tabOrder.filter((id) => live.has(id))
    const grid = workspace?.grid.filter((id) => live.has(id))
    const activeTab =
      workspace?.activeTab !== null && workspace?.activeTab !== undefined
        ? live.has(workspace.activeTab)
          ? workspace.activeTab
          : null
        : null
    const workspaceStands =
      workspace === undefined ||
      (tabOrder?.length === workspace.tabOrder.length &&
        grid?.length === workspace.grid.length &&
        activeTab === workspace.activeTab)
    if (
      collapsed.length === current.collapsedContextIds.size &&
      orders.length === current.cardOrders.size &&
      widths.length === current.columnWidths.size &&
      (contextOrder?.length ?? 0) === (current.contextOrder?.length ?? 0) &&
      workspaceStands
    ) {
      return current
    }
    const { contextOrder: _, ...rest } = current
    return {
      ...rest,
      collapsedContextIds: new Set(collapsed),
      cardOrders: new Map(orders),
      columnWidths: new Map(widths),
      ...(contextOrder === undefined || contextOrder.length === 0
        ? {}
        : { contextOrder }),
      ...(workspace === undefined || tabOrder === undefined || grid === undefined
        ? {}
        : {
            workspace: {
              ...workspace,
              tabOrder,
              grid,
              activeTab,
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
