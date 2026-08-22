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

import {
  parseWorkspaceTree,
  pruneDeparted,
  type WorkspaceTree,
} from "./workspace-layout"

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
  /** How the collection is drawn: one split tree of tiles and tabs. A fresh
   *  workspace is one derived tab group; everything persisted here is a
   *  shape the hand built by moving tabs. A drawing preference like the
   *  rest: the daemon never hears about views (docs/views.md). */
  readonly workspace?: WorkspacePreferences
}

/** The workspace slice: the split tree, and which context stands current. */
export type WorkspacePreferences = {
  /** The split tree (`workspace-layout`). Absent is the sentinel for
   *  "derive one tab group" from the live contexts, so a fresh install
   *  stays silent until the hand first splits or reorders a tab. */
  readonly tree?: WorkspaceTree
  /** The context that stands current across the whole workspace — the
   *  active tile is whichever tile holds it. Null until a choice lands. */
  readonly active: string | null
}

/** A workspace that was never touched: one derived tab group, nothing current. */
export const DEFAULT_WORKSPACE: WorkspacePreferences = {
  active: null,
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

/* The v1 workspace slice (the modes prototype): a mode, a strip order, an
   active tab, and a pinned grid. Read once, written back as a tree with
   the next write — and the old keys are gone from the document from then
   on. What v1 never persisted (tabs mode's full tab list, a grid's
   unpinned contexts) cannot be rebuilt here — the renderer's coverage law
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
  const { mode, tree, active } = value as {
    readonly mode?: unknown
    readonly tree?: unknown
    readonly active?: unknown
  }
  if (typeof mode === "string") {
    return migrateWorkspaceV1(value as Parameters<typeof migrateWorkspaceV1>[0])
  }
  const parsed = parseWorkspaceTree(tree)
  const current = typeof active === "string" ? active : null
  if (parsed === undefined && current === null) return undefined
  return { ...(parsed === undefined ? {} : { tree: parsed }), active: current }
}

/* A slice back at every default is no preference at all — it writes as
   nothing, the way an empty order does. */
const workspaceIsDefault = (workspace: WorkspacePreferences): boolean =>
  workspace.tree === undefined && workspace.active === null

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
            ...(preferences.workspace.tree === undefined
              ? {}
              : { tree: preferences.workspace.tree }),
            active: preferences.workspace.active,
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

/** The context that stands current across the workspace; null forgets the
 *  choice. */
export const setWorkspaceActiveContext = (contextId: string | null): void =>
  commitWorkspace((current) =>
    current.active === contextId ? current : { ...current, active: contextId },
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
    const workspaceTree =
      workspace?.tree === undefined
        ? undefined
        : (pruneDeparted(workspace.tree, liveContextIds) ?? undefined)
    const active =
      workspace?.active !== null && workspace?.active !== undefined
        ? live.has(workspace.active)
          ? workspace.active
          : null
        : null
    const workspaceStands =
      workspace === undefined ||
      (workspaceTree === workspace.tree && active === workspace.active)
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
