/**
 * The board as this person left it.
 *
 * Two facts belong to whoever is looking, not to the state document: which
 * contexts they closed into their title bar, and what order they dragged a
 * region's cards into. Neither is anything the daemon should know — a
 * closed context still receives every snapshot, and a card order is a
 * preference about drawing, not about the work — so both live in the
 * renderer's own storage, and nothing about them ever rides the wire.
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
  /** The context ids in the order this person dragged the columns into —
   *  absent until they move one. Like the modes themselves, this is the
   *  renderer's own furniture: the settings document keeps its recency and
   *  directory policies, and a dragged order stands over either until the
   *  person chooses a policy again. */
  readonly contextOrder?: readonly string[]
  /** The appearance this board last stood in. The settings document is the
   *  source of truth; this is the renderer's memory of what it last showed,
   *  so the first paint of the next launch is already the right ramp instead
   *  of a dark flash waiting for the shell to answer. */
  readonly appearance?: "light" | "dark"
}

const EMPTY: BoardPreferences = {
  collapsedContextIds: new Set(),
  cardOrders: new Map(),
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
  const { appearance, collapsed, orders, contextOrder } = document as {
    readonly appearance?: unknown
    readonly collapsed?: unknown
    readonly orders?: unknown
    readonly contextOrder?: unknown
  }
  const cardOrders = new Map<string, readonly string[]>()
  if (typeof orders === "object" && orders !== null) {
    for (const [contextId, value] of Object.entries(orders)) {
      const keys = stringsIn(value)
      if (keys.length > 0) cardOrders.set(contextId, keys)
    }
  }
  const contextIds = stringsIn(contextOrder)
  return {
    collapsedContextIds: new Set(stringsIn(collapsed)),
    cardOrders,
    ...(contextIds.length === 0 ? {} : { contextOrder: contextIds }),
    ...(appearance === "light" || appearance === "dark" ? { appearance } : {}),
  }
}

const serialize = (preferences: BoardPreferences): string =>
  JSON.stringify({
    ...(preferences.appearance === undefined
      ? {}
      : { appearance: preferences.appearance }),
    collapsed: [...preferences.collapsedContextIds],
    orders: Object.fromEntries(preferences.cardOrders),
    ...(preferences.contextOrder === undefined
      ? {}
      : { contextOrder: preferences.contextOrder }),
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
    const contextOrder = current.contextOrder?.filter((id) => live.has(id))
    if (
      collapsed.length === current.collapsedContextIds.size &&
      orders.length === current.cardOrders.size &&
      (contextOrder?.length ?? 0) === (current.contextOrder?.length ?? 0)
    ) {
      return current
    }
    const { contextOrder: _, ...rest } = current
    return {
      ...rest,
      collapsedContextIds: new Set(collapsed),
      cardOrders: new Map(orders),
      ...(contextOrder === undefined || contextOrder.length === 0
        ? {}
        : { contextOrder }),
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
