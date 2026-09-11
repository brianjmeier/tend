/**
 * The workspace is one Ghostty-shaped split tree.
 *
 * Each tile holds one or more context tabs; splits divide space between
 * children in a direction with ratios. Placement is explicit: a fresh
 * renderer holds no tree at all, and a context joins the workspace when
 * the hand adds it from the picker or drops it there. The daemon never
 * hears about views (docs/views.md), so everything here is plain data
 * in, plain data out.
 *
 * The laws:
 *
 *   - Coverage: a placed context stands in exactly one tile. Contexts
 *     the board gained are unplaced until taken; contexts it lost are
 *     pruned, and a tile that loses its last tab dissolves, its siblings
 *     absorbing the space.
 *   - The floor: a split is refused when either child would land under a
 *     tile's honest working size (480×360). The tree is exact, so this is
 *     the whole sizing law — there is no auto-arrange to override a hand.
 * Tiles are addressed by path — the child indices from the root — because
 * a tile has no name of its own; its tabs are its identity, and they move.
 */

import { EMPTY_HISTORY, parseHistory, visit, type TabHistory } from "../shell/history"

export type WorkspaceTile = {
  readonly kind: "tile"
  /** The context ids this tile holds, bar order. Never empty. */
  readonly tabs: readonly string[]
  /** The tab standing in front. Always one of `tabs`. */
  readonly active: string
  /** What this pane showed, in order (page 5 G21): ‹ › walk it. Absent
   *  on a tree from before the arrows — the first visit starts it. */
  readonly history?: TabHistory
}

export type WorkspaceSplitChild = {
  readonly node: WorkspaceTree
  /** The child's share of its split, relative to its siblings. */
  readonly ratio: number
}

export type WorkspaceSplit = {
  readonly kind: "split"
  readonly direction: "row" | "column"
  /** Never fewer than two. */
  readonly children: readonly WorkspaceSplitChild[]
}

export type WorkspaceTree = WorkspaceTile | WorkspaceSplit

/** A pane's trail: `history.ts`, carried on the tile so it persists. */
export type { TabHistory }

/** The floor a split may never cross: a tile's honest working size. */
export const TILE_MIN_WIDTH = 480
export const TILE_MIN_HEIGHT = 360

export type SplitEdge = "left" | "right" | "top" | "bottom"

const tile = (tabs: readonly string[], active?: string): WorkspaceTile => ({
  kind: "tile",
  tabs,
  active: active ?? tabs[0]!,
})

/** Every tab in the tree, depth-first — the tree's reading of the board's
 *  order. */
export const treeTabs = (tree: WorkspaceTree): readonly string[] =>
  tree.kind === "tile"
    ? tree.tabs
    : tree.children.flatMap((child) => treeTabs(child.node))

/**
 * Coverage, the picker's reading: the live contexts the tree holds nowhere.
 * Order follows the live ids, so the menu speaks the board's own order.
 */
export const unplacedContextIds = (
  liveIds: readonly string[],
  tree: WorkspaceTree | null,
): readonly string[] => {
  if (tree === null) return liveIds
  const held = new Set(treeTabs(tree))
  return liveIds.filter((id) => !held.has(id))
}

/** The path of the tree's first tile, depth-first. */
export const firstTilePath = (tree: WorkspaceTree): readonly number[] =>
  tree.kind === "tile" ? [] : firstTilePathOf(tree)

const firstTilePathOf = (split: WorkspaceSplit): readonly number[] => [
  0,
  ...firstTilePath(split.children[0]!.node),
]

export const tileAtPath = (
  tree: WorkspaceTree,
  path: readonly number[],
): WorkspaceTile | null => {
  let node: WorkspaceTree = tree
  for (const index of path) {
    if (node.kind !== "split") return null
    const child = node.children[index]
    if (child === undefined) return null
    node = child.node
  }
  return node.kind === "tile" ? node : null
}

/** The path of the tile holding this tab, if any tile does. */
export const tilePathContaining = (
  tree: WorkspaceTree,
  tabId: string,
): readonly number[] | null => {
  if (tree.kind === "tile") return tree.tabs.includes(tabId) ? [] : null
  for (let index = 0; index < tree.children.length; index += 1) {
    const within = tilePathContaining(tree.children[index]!.node, tabId)
    if (within !== null) return [index, ...within]
  }
  return null
}

/** Two tile paths naming the same pane. */
export const samePath = (a: readonly number[], b: readonly number[]): boolean =>
  a.length === b.length && a.every((index, depth) => index === b[depth])

/**
 * One recursive pass for every structural edit: map each tile, dissolve
 * the ones that come back empty, and let a split with one child left hand
 * the child its place. Returns null when the whole tree dissolved.
 */
const rebuild = (
  tree: WorkspaceTree,
  edit: (tile: WorkspaceTile, path: readonly number[]) => WorkspaceTree | null,
  path: readonly number[] = [],
): WorkspaceTree | null => {
  if (tree.kind === "tile") return edit(tree, path)
  const children = tree.children.flatMap((child, index) => {
    const node = rebuild(child.node, edit, [...path, index])
    return node === null ? [] : [{ node, ratio: child.ratio }]
  })
  if (children.length === 0) return null
  if (children.length === 1) return children[0]!.node
  if (
    children.length === tree.children.length &&
    children.every((child, index) => child.node === tree.children[index]!.node)
  ) {
    return tree
  }
  return { ...tree, children }
}

/* A tile that lost everything dissolves — the rebuild's null is the
   dissolve, and the split above absorbs it. */
const withoutTab = (tileNode: WorkspaceTile, tabId: string): WorkspaceTile | null => {
  if (!tileNode.tabs.includes(tabId)) return tileNode
  const tabs = tileNode.tabs.filter((id) => id !== tabId)
  if (tabs.length === 0) return null
  const active =
    tileNode.active === tabId ? tabs[0]! : tileNode.active
  return active === tileNode.active && tabs.length === tileNode.tabs.length
    ? tileNode
    : { ...tileNode, tabs, active }
}

/**
 * The hand lets a tab go over a tile's edge: the tile splits that way, the
 * tab takes the new half. Refused — null — when the target would come out
 * under the floor, or when the tab is the target tile's only one (a tile
 * cannot split itself out of its own contents). The source tile keeps its
 * other tabs; if it kept none, it dissolves. `splitTileWith` is the same
 * law for a tab the tree need not already hold.
 */
export const splitTileAt = (
  tree: WorkspaceTree,
  tabId: string,
  targetPath: readonly number[],
  edge: SplitEdge,
  targetSize: { readonly width: number; readonly height: number },
): WorkspaceTree | null =>
  treeTabs(tree).includes(tabId)
    ? splitTileWith(tree, targetPath, edge, tabId, targetSize)
    : null

/**
 * The hand puts a tab in a tile's bar: dropped over the middle from
 * anywhere, or taken from the picker. `beforeTabId` places it in the bar;
 * the same call aimed at the tile it already lives in is the bar's
 * reorder. A context held elsewhere leaves that tile, which dissolves if
 * it kept nothing; a context held nowhere simply joins.
 */
export const placeTab = (
  tree: WorkspaceTree,
  tabId: string,
  targetPath: readonly number[],
  beforeTabId?: string,
): WorkspaceTree | null => {
  const target = tileAtPath(tree, targetPath)
  if (target === null) return null
  if (
    beforeTabId !== undefined &&
    !target.tabs.includes(beforeTabId)
  ) {
    return null
  }
  /* A reorder that changes nothing is no edit. */
  if (target.tabs.includes(tabId)) {
    const from = target.tabs.indexOf(tabId)
    const to =
      beforeTabId === undefined
        ? target.tabs.length - 1
        : target.tabs.indexOf(beforeTabId)
    if (from === to && target.active === tabId) return tree
  }
  return rebuild(tree, (tileNode, path) => {
    const stripped = withoutTab(tileNode, tabId)
    if (!samePath(path, targetPath)) return stripped
    /* The tab's own tile is the target: stripping left it empty, so the
       tile re-forms around the tab. */
    const base: WorkspaceTile = stripped ?? {
      kind: "tile",
      tabs: [],
      active: tabId,
    }
    const tabs = [...base.tabs]
    const at =
      beforeTabId === undefined ? tabs.length : tabs.indexOf(beforeTabId)
    tabs.splice(at < 0 ? tabs.length : at, 0, tabId)
    return { ...base, tabs, active: tabId }
  })
}

/**
 * The hand closes a tab: the context leaves the workspace and waits,
 * unplaced, for the picker or a search to bring it back. The tile it
 * empties dissolves; a tree that kept nothing is no tree at all.
 */
export const closeTab = (
  tree: WorkspaceTree,
  tabId: string,
): WorkspaceTree | null =>
  treeTabs(tree).includes(tabId)
    ? rebuild(tree, (tileNode) => withoutTab(tileNode, tabId))
    : tree

/** The tab stands in front of its tile. Already front is no edit. */
export const activateTab = (
  tree: WorkspaceTree,
  tabId: string,
): WorkspaceTree =>
  rebuild(tree, (tileNode) => {
    if (!tileNode.tabs.includes(tabId) || tileNode.active === tabId) {
      return tileNode
    }
    return { ...tileNode, active: tabId }
  }) ?? tree

/**
 * A divider drag moves share between two siblings: `deltaRatio` from the
 * child after the divider to the one before it, neither falling below
 * `minRatio`. Out of room is no edit.
 */
export const adjustDivider = (
  tree: WorkspaceTree,
  path: readonly number[],
  index: number,
  deltaRatio: number,
  minRatio: number,
): WorkspaceTree => {
  let node: WorkspaceTree = tree
  for (const depth of path) {
    if (node.kind !== "split") return tree
    const child = node.children[depth]
    if (child === undefined) return tree
    node = child.node
  }
  if (node.kind !== "split") return tree
  const before = node.children[index]
  const after = node.children[index + 1]
  if (before === undefined || after === undefined) return tree
  const delta = Math.min(
    Math.max(deltaRatio, minRatio - before.ratio),
    after.ratio - minRatio,
  )
  if (delta === 0) return tree
  const children = node.children.map((child, childIndex) =>
    childIndex === index
      ? { ...child, ratio: before.ratio + delta }
      : childIndex === index + 1
        ? { ...child, ratio: after.ratio - delta }
        : child,
  )
  const replacement: WorkspaceTree = { ...node, children }
  if (path.length === 0) return replacement
  const setIn = (current: WorkspaceTree, depth: number): WorkspaceTree => {
    if (current.kind !== "split") return current
    if (depth === path.length - 1) {
      return {
        ...current,
        children: current.children.map((child, childIndex) =>
          childIndex === path[depth] ? { ...child, node: replacement } : child,
        ),
      }
    }
    return {
      ...current,
      children: current.children.map((child, childIndex) =>
        childIndex === path[depth]
          ? { ...child, node: setIn(child.node, depth + 1) }
          : child,
      ),
    }
  }
  return setIn(tree, 0)
}

/**
 * Coverage, the other way: contexts the board lost leave the tree. A tile
 * that kept nothing dissolves and its siblings absorb the space; a tree
 * that kept nothing is no tree at all.
 */
export const pruneDeparted = (
  tree: WorkspaceTree,
  liveIds: readonly string[],
): WorkspaceTree | null => {
  const live = new Set(liveIds)
  return rebuild(tree, (tileNode) => {
    const tabs = tileNode.tabs.filter((id) => live.has(id))
    if (tabs.length === 0) return null
    if (tabs.length === tileNode.tabs.length) return tileNode
    return {
      ...tileNode,
      tabs,
      active: live.has(tileNode.active) ? tileNode.active : tabs[0]!,
    }
  })
}

/* ————— the document on the wire to localStorage —————
   The tree is already plain JSON; parsing is shape-checking, the way the
   board document is read: take what matches, refuse the rest, never crash
   on it. */

const isId = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0

const parseTile = (value: unknown): WorkspaceTile | undefined => {
  if (typeof value !== "object" || value === null) return undefined
  const { kind, tabs, active, history } = value as {
    readonly kind?: unknown
    readonly tabs?: unknown
    readonly active?: unknown
    readonly history?: unknown
  }
  if (kind !== "tile" || !Array.isArray(tabs)) return undefined
  const ids = tabs.filter(isId)
  if (ids.length === 0 || ids.length !== tabs.length) return undefined
  if (!isId(active) || !ids.includes(active)) return undefined
  const trail = parseHistory(history)
  return { kind: "tile", tabs: ids, active, ...(trail === undefined ? {} : { history: trail }) }
}

const parseNode = (value: unknown): WorkspaceTree | undefined => {
  if (typeof value !== "object" || value === null) return undefined
  const { kind, direction, children } = value as {
    readonly kind?: unknown
    readonly direction?: unknown
    readonly children?: unknown
  }
  if (kind === "tile") return parseTile(value)
  if (kind !== "split") return undefined
  if (direction !== "row" && direction !== "column") return undefined
  if (!Array.isArray(children) || children.length < 2) return undefined
  const parsed: WorkspaceSplitChild[] = []
  for (const child of children) {
    if (typeof child !== "object" || child === null) return undefined
    const { node, ratio } = child as {
      readonly node?: unknown
      readonly ratio?: unknown
    }
    const parsedNode = parseNode(node)
    if (
      parsedNode === undefined ||
      typeof ratio !== "number" ||
      !Number.isFinite(ratio) ||
      ratio <= 0
    ) {
      return undefined
    }
    parsed.push({ node: parsedNode, ratio })
  }
  return { kind: "split", direction, children: parsed }
}

/** A document's tree, or undefined when it is not one. */
export const parseWorkspaceTree = (value: unknown): WorkspaceTree | undefined =>
  parseNode(value)

/* ————— the panes (slice 1): reading order, opening into a pane, splitting
   with something new, closing a pane whole ————— */

/** Every tile's path in reading order — left→right, top→bottom, which is
 *  depth-first over a row/column tree. ⌘1…9 and the palette count panes
 *  by this. */
export const tilePaths = (
  tree: WorkspaceTree,
  path: readonly number[] = [],
): readonly (readonly number[])[] =>
  tree.kind === "tile"
    ? [path]
    : tree.children.flatMap((child, index) =>
        tilePaths(child.node, [...path, index]),
      )

/**
 * A row's click: the tab opens in the pane at `path`, in the place of the
 * pane's active tab, which closes (h2). A tab the tree already holds is
 * only brought to the front where it stands. `keep` names active tabs
 * that are not closed but stay beside the newcomer.
 */
export const replaceActiveTab = (
  tree: WorkspaceTree,
  path: readonly number[],
  tabId: string,
  keep: (activeTabId: string) => boolean = () => false,
): WorkspaceTree | null => {
  if (treeTabs(tree).includes(tabId)) return activateTab(tree, tabId)
  const target = tileAtPath(tree, path)
  if (target === null) return null
  return rebuild(tree, (tileNode, at) => {
    if (!samePath(at, path)) return tileNode
    /* The newcomer stands in front of a kept page (page 1: the session tab
       before the Workers tab it opened from). */
    const tabs = tileNode.tabs.flatMap((id) =>
      id === tileNode.active ? (keep(id) ? [tabId, id] : [tabId]) : [id],
    )
    return { ...tileNode, tabs, active: tabId }
  })
}

/**
 * ⌘\ / ⌘⇧\ and 'open beside': the pane at `path` splits on `edge` and the
 * new half holds `tabId` — taken from wherever it stood, or brand new.
 * Refused (null) under the floor, or when the tab is the pane's only one.
 */
export const splitTileWith = (
  tree: WorkspaceTree,
  path: readonly number[],
  edge: SplitEdge,
  tabId: string,
  targetSize: { readonly width: number; readonly height: number },
): WorkspaceTree | null => {
  const target = tileAtPath(tree, path)
  if (target === null) return null
  if (target.tabs.length === 1 && target.tabs[0] === tabId) return null
  const direction = edge === "left" || edge === "right" ? "row" : "column"
  const across = direction === "row" ? targetSize.width : targetSize.height
  const floor = direction === "row" ? TILE_MIN_WIDTH : TILE_MIN_HEIGHT
  if (across < floor * 2) return null
  /* The new pane's trail starts with what it shows: a split never writes
     into the pane it came from (G21). */
  const arrival: WorkspaceTile = { ...tile([tabId]), history: visit(EMPTY_HISTORY, tabId) }
  const first = edge === "left" || edge === "top"
  return rebuild(tree, (tileNode, at) => {
    const stripped = withoutTab(tileNode, tabId)
    if (!samePath(at, path)) return stripped
    const remaining = stripped ?? tileNode
    return {
      kind: "split",
      direction,
      children: first
        ? [
            { node: arrival, ratio: 1 },
            { node: remaining, ratio: 1 },
          ]
        : [
            { node: remaining, ratio: 1 },
            { node: arrival, ratio: 1 },
          ],
    }
  })
}

/** The pane's ⋯ → Close pane: every tab of the tile at `path` goes; the
 *  siblings absorb the space. A tree that kept nothing is no tree. */
export const closeTile = (
  tree: WorkspaceTree,
  path: readonly number[],
): WorkspaceTree | null =>
  rebuild(tree, (tileNode, at) => (samePath(at, path) ? null : tileNode))

/** The pane's ⋯ → Close others: only `tabId` stays in the tile at `path`. */
export const closeOtherTabs = (
  tree: WorkspaceTree,
  path: readonly number[],
  tabId: string,
): WorkspaceTree =>
  rebuild(tree, (tileNode, at) =>
    samePath(at, path) && tileNode.tabs.includes(tabId) && tileNode.tabs.length > 1
      ? { ...tileNode, tabs: [tabId], active: tabId }
      : tileNode,
  ) ?? tree

/** A tab's right-click → Close to the right: the tabs after `tabId` in the
 *  tile at `path` go; `tabId` and those before it stay. The active tab
 *  stays active when it survives, else the clicked tab takes the front.
 *  A last tab has nothing to its right — no edit (Brian's freebies,
 *  2026-09-11). */
export const closeTabsRightOf = (
  tree: WorkspaceTree,
  path: readonly number[],
  tabId: string,
): WorkspaceTree =>
  rebuild(tree, (tileNode, at) => {
    if (!samePath(at, path)) return tileNode
    const index = tileNode.tabs.indexOf(tabId)
    if (index === -1 || index === tileNode.tabs.length - 1) return tileNode
    const tabs = tileNode.tabs.slice(0, index + 1)
    return { ...tileNode, tabs, active: tabs.includes(tileNode.active) ? tileNode.active : tabId }
  }) ?? tree

/** A divider's double-click: every child of the split at `path` takes an
 *  equal share. */
export const equalizeSplit = (
  tree: WorkspaceTree,
  path: readonly number[],
): WorkspaceTree => {
  const visit = (node: WorkspaceTree, depth: number): WorkspaceTree => {
    if (node.kind !== "split") return node
    if (depth === path.length) {
      return node.children.every((child) => child.ratio === 1)
        ? node
        : { ...node, children: node.children.map((child) => ({ ...child, ratio: 1 })) }
    }
    const index = path[depth]!
    const child = node.children[index]
    if (child === undefined) return node
    const next = visit(child.node, depth + 1)
    if (next === child.node) return node
    return {
      ...node,
      children: node.children.map((entry, at) =>
        at === index ? { ...entry, node: next } : entry,
      ),
    }
  }
  return visit(tree, 0)
}

/** ⌘⇧] / ⌘⇧[: the tab `delta` steps from the active one, wrapping. */
export const neighbourTab = (tileNode: WorkspaceTile, delta: number): string => {
  const at = Math.max(0, tileNode.tabs.indexOf(tileNode.active))
  const length = tileNode.tabs.length
  return tileNode.tabs[(at + delta + length * Math.abs(delta)) % length]!
}

/* ————— the panes' trails (page 5 G21) ————— */

/** The pane holding `tabId` showed it: its trail records the visit. A tab
 *  the tree does not hold writes nothing. */
export const visitTab = (tree: WorkspaceTree, tabId: string): WorkspaceTree =>
  rebuild(tree, (tileNode) => {
    if (!tileNode.tabs.includes(tabId)) return tileNode
    const history = visit(tileNode.history ?? EMPTY_HISTORY, tabId)
    return history === tileNode.history ? tileNode : { ...tileNode, history }
  }) ?? tree

/**
 * ‹ › land the pane at `path` on `tabId` without writing its trail: the tab
 * comes to the front when the pane still holds it, and is opened in place
 * otherwise (taken from any other pane it stands in — the trail is this
 * pane's), the active tab giving way as a row click makes it (`keep` names
 * the tabs that stay). The caller moves the cursor.
 */
export const revisitTab = (
  tree: WorkspaceTree,
  path: readonly number[],
  tabId: string,
  keep: (activeTabId: string) => boolean = () => false,
): WorkspaceTree | null => {
  const target = tileAtPath(tree, path)
  if (target === null) return null
  if (target.tabs.includes(tabId)) return activateTab(tree, tabId)
  return rebuild(tree, (tileNode, at) => {
    const stripped = withoutTab(tileNode, tabId)
    if (!samePath(at, path)) return stripped
    const base = stripped ?? tileNode
    const tabs = base.tabs.flatMap((id) =>
      id === base.active ? (keep(id) ? [tabId, id] : [tabId]) : [id],
    )
    return { ...base, tabs, active: tabId }
  })
}

/** The trail's cursor moved: the tile at `path` carries the new trail. */
export const withHistory = (tree: WorkspaceTree, path: readonly number[], history: TabHistory): WorkspaceTree =>
  rebuild(tree, (tileNode, at) => (samePath(at, path) ? { ...tileNode, history } : tileNode)) ?? tree
