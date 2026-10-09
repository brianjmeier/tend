
import { storedBoardRefIn, sameDetachedSubject, type DetachedSubject, type WindowFrame } from "./own-window"
import { type BoardRef } from "../../../boards/src/board-holder"
import { tabIsLive } from "../shell/tab-id"
import {
  parseWorkspaceTree,
  pruneDeparted,
  treeTabs,
  type WorkspaceTree,
} from "./workspace-layout"

const BOARD_KEY = "tend.board"

const LEGACY_CANVAS_KEY = "tend.canvas"

export type BoardPreferences = {
  readonly collapsedStationIds: ReadonlySet<string>
  readonly cardOrders: ReadonlyMap<string, readonly string[]>
  readonly appearance?: "light" | "dark"
  readonly zoom?: number
  readonly railFolded?: true
  readonly workersFolded?: true
  readonly chatColumn?: number
  readonly sidebarWidth?: number
  readonly stationOrder?: readonly string[]
  readonly sheetShare?: number
  readonly workspace?: WorkspacePreferences
  readonly focus?: BoardFocus
  readonly detached?: readonly DetachedWindowMemory[]
  readonly closedBoardSessionIds: ReadonlySet<string>
}

export type DetachedWindowMemory = {
  readonly subject: DetachedSubject
  readonly frame: WindowFrame
}

export type BoardFocus =
  | { readonly stationId: string; readonly sessionId: string; readonly desk?: undefined }
  | { readonly stationId: string; readonly desk: string; readonly sessionId?: undefined }

export type WorkspacePreferences = {
  readonly tree?: WorkspaceTree
  readonly home?: WorkspaceTree
  readonly active: string | null
}

export const DEFAULT_WORKSPACE: WorkspacePreferences = {
  active: null,
}

const EMPTY: BoardPreferences = {
  collapsedStationIds: new Set(),
  cardOrders: new Map(),
  closedBoardSessionIds: new Set(),
}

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

export interface BoardStorePort {
  readonly read: () => string | null
  readonly write: (document: string) => void
}

const localStorageStore = (): BoardStorePort | null => {
  const store = storage()
  if (store === null) return null
  return {
    read: () => store.getItem(BOARD_KEY) ?? store.getItem(LEGACY_CANVAS_KEY),
    write: (document) => store.setItem(BOARD_KEY, document),
  }
}

export const legacyStoredDocument = (): string | null => {
  try {
    return localStorageStore()?.read() ?? null
  } catch {
    return null
  }
}

let installedStore: BoardStorePort | undefined

export const installBoardStorePort = (port?: BoardStorePort): void => {
  installedStore = port
  reloadBoardPreferences()
}

const currentStore = (): BoardStorePort | null =>
  installedStore ?? localStorageStore()

const stringsIn = (value: unknown): readonly string[] =>
  Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : []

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
  return activeTab === null ? undefined : { active: activeTab }
}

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

const workspaceIsDefault = (workspace: WorkspacePreferences): boolean =>
  workspace.tree === undefined && workspace.active === null && workspace.home === undefined

const stationIdIn = (value: object): string | undefined => {
  const { stationId, contextId } = value as { readonly stationId?: unknown; readonly contextId?: unknown }
  const id = stationId ?? contextId
  return typeof id === "string" && id !== "" ? id : undefined
}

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

const boardRefsIn = (value: unknown): readonly BoardRef[] =>
  Array.isArray(value)
    ? value.flatMap((entry) => {
        const ref = storedBoardRefIn(entry)
        return ref === undefined ? [] : [ref]
      })
    : []

const detachedSubjectIn = (value: unknown): DetachedSubject | undefined => {
  if (typeof value !== "object" || value === null) return undefined
  const { kind, sessionId, boardId, id, boards } = value as Record<string, unknown>
  const stationId = stationIdIn(value)
  if ((kind === "station" || kind === "context") && stationId !== undefined) {
    return { kind: "station", stationId }
  }
  if (kind === "boards" && typeof id === "string" && id !== "") {
    const refs = boardRefsIn(boards)
    return refs.length === 0 ? undefined : { kind: "boards", id, boards: refs }
  }
  if (kind === "board" && typeof sessionId === "string" && sessionId !== "") {
    return typeof boardId === "string" && boardId !== ""
      ? { kind: "boards", id: `${sessionId}.${boardId}`, boards: [{ holder: { session: sessionId }, board: boardId }] }
      : undefined
  }
  return undefined
}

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
      readonly hiddenBoards?: unknown
    }
  const detachedWindows = detachedIn(detached)
  const sessionsInWindows = new Set(
    detachedWindows.flatMap((memory) =>
      memory.subject.kind === "boards" ? memory.subject.boards.flatMap((ref) => ("session" in ref.holder ? [ref.holder.session] : [])) : [],
    ),
  )
  const closedBoardSessionIds = new Set(
    [...stringsIn(closedBoardSessions), ...boardRefsIn(hiddenBoards).flatMap((ref) => ("session" in ref.holder ? [ref.holder.session] : []))].filter(
      (sessionId) => !sessionsInWindows.has(sessionId),
    ),
  )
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

export const readBoardPreferences = (): BoardPreferences =>
  (snapshot ??= load())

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
    }
  }
  for (const listener of listeners) listener()
}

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

export const setStationOrder = (ids: readonly string[]): void =>
  commit((current) => {
    if (orderStands(current.stationOrder, ids)) return current
    if (ids.length === 0) {
      const { stationOrder: _, ...rest } = current
      return rest
    }
    return { ...current, stationOrder: [...ids] }
  })

export const rememberAppearance = (appearance: "light" | "dark"): void =>
  commit((current) =>
    current.appearance === appearance ? current : { ...current, appearance },
  )

export const BOARD_ZOOM_BOUNDS = { minimum: 0.5, maximum: 2 } as const

const zoomStands = (zoom: number): boolean =>
  Number.isFinite(zoom) &&
  zoom >= BOARD_ZOOM_BOUNDS.minimum &&
  zoom <= BOARD_ZOOM_BOUNDS.maximum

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

export const CHAT_COLUMN_BOUNDS = { minimum: 360, maximum: 1600 } as const
const chatColumnStands = (width: number): boolean =>
  Number.isFinite(width) && width >= CHAT_COLUMN_BOUNDS.minimum && width <= CHAT_COLUMN_BOUNDS.maximum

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

export const SIDEBAR_BOUNDS = { minimum: 180, maximum: 420 } as const
const sidebarWidthStands = (width: number): boolean =>
  Number.isFinite(width) && width >= SIDEBAR_BOUNDS.minimum && width <= SIDEBAR_BOUNDS.maximum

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

export const setRailFolded = (folded: boolean): void =>
  commit((current) => {
    if (folded) {
      return current.railFolded === true ? current : { ...current, railFolded: true }
    }
    if (current.railFolded === undefined) return current
    const { railFolded: _, ...rest } = current
    return rest
  })

export const setWorkersFolded = (folded: boolean): void =>
  commit((current) => {
    if (folded) {
      return current.workersFolded === true ? current : { ...current, workersFolded: true }
    }
    if (current.workersFolded === undefined) return current
    const { workersFolded: _, ...rest } = current
    return rest
  })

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

export const setHomeLayout = (home: WorkspaceTree | null): void =>
  commitWorkspace((current) => {
    if (home === null) {
      if (current.home === undefined) return current
      const { home: _, ...rest } = current
      return rest
    }
    return { ...current, home }
  })

export const setWorkspaceTree = (tree: WorkspaceTree | null): void =>
  commitWorkspace((current) => {
    if (tree === null) {
      if (current.tree === undefined) return current
      const { tree: _, ...rest } = current
      return rest
    }
    return current.tree === tree ? current : { ...current, tree }
  })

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

export const updateDetachedBoards = (id: string, boards: readonly BoardRef[]): void =>
  commit((current) => ({
    ...current,
    detached: (current.detached ?? []).map((entry) =>
      entry.subject.kind === "boards" && entry.subject.id === id
        ? { ...entry, subject: { ...entry.subject, boards } }
        : entry,
    ),
  }))

export const closeBoardWorkspace = (sessionId: string): void =>
  commit((current) => {
    if (current.closedBoardSessionIds.has(sessionId)) return current
    const closedBoardSessionIds = new Set(current.closedBoardSessionIds)
    closedBoardSessionIds.add(sessionId)
    return { ...current, closedBoardSessionIds }
  })

export const openBoardWorkspace = (sessionId: string): void =>
  commit((current) => {
    if (!current.closedBoardSessionIds.has(sessionId)) return current
    const closedBoardSessionIds = new Set(current.closedBoardSessionIds)
    closedBoardSessionIds.delete(sessionId)
    return { ...current, closedBoardSessionIds }
  })

export const forgetDetachedWindow = (subject: DetachedSubject): void =>
  commit((current) => {
    const kept = (current.detached ?? []).filter(
      (entry) => !sameDetachedSubject(entry.subject, subject),
    )
    if (kept.length === (current.detached ?? []).length) return current
    const { detached: _, ...rest } = current
    return kept.length === 0 ? rest : { ...rest, detached: kept }
  })

const sessionIdsIn = (tree: WorkspaceTree | undefined, id: string): readonly string[] =>
  [...(tree === undefined ? [] : treeTabs(tree)), id].flatMap((tab) =>
    tab.startsWith("s:") || tab.startsWith("t:") ? [tab.slice(2)] : [],
  )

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

export const applyRememberedAppearance = (): void => {
  const remembered = readBoardPreferences().appearance
  if (remembered !== undefined) {
    document.documentElement.dataset.appearance = remembered
  }
}
