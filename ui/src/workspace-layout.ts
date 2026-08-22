/**
 * The workspace is one Ghostty-shaped split tree.
 *
 * Each tile holds one or more context tabs; splits divide space between
 * children in a direction with ratios. A fresh renderer derives one tile
 * containing every context, and the hand creates every other shape by
 * moving tabs to tile edges or strips. The daemon never hears about views
 * (docs/views.md), so everything here is plain data in, plain data out.
 *
 * The laws:
 *
 *   - Coverage: the tree's tabs are the board's contexts, each exactly
 *     once. Newcomers are admitted by shape — a pure board (root row, one
 *     tab per tile) grows a new column; any other shape takes them as
 *     inactive tabs of the active tile. Departed contexts are pruned, and
 *     a tile that loses its last tab dissolves, its siblings absorbing
 *     the space.
 *   - The floor: a split is refused when either child would land under a
 *     tile's honest working size (480×360). The tree is exact, so this is
 *     the whole sizing law — there is no auto-arrange to override a hand.
 * Tiles are addressed by path — the child indices from the root — because
 * a tile has no name of its own; its tabs are its identity, and they move.
 */

export type WorkspaceTile = {
  readonly kind: "tile"
  /** The context ids this tile holds, bar order. Never empty. */
  readonly tabs: readonly string[]
  /** The tab standing in front. Always one of `tabs`. */
  readonly active: string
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

type PureBoardTree = WorkspaceSplit & {
  readonly direction: "row"
  readonly children: readonly (WorkspaceSplitChild & {
    readonly node: WorkspaceTile
  })[]
}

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
 * The board reading: a root row of one-tab tiles. Only that shape admits
 * newcomers as new columns; anything a hand has joined takes them as tabs.
 */
export const isPureBoardShape = (tree: WorkspaceTree): tree is PureBoardTree =>
  tree.kind === "split" &&
  tree.direction === "row" &&
  tree.children.every(
    (child) => child.node.kind === "tile" && child.node.tabs.length === 1,
  )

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

/**
 * The Board, as a tree: one tile per context across a root row, ratios
 * seeded from what each context earns (`board-sizing` — a wide column is a
 * ratio and a half, a stub a half). The renderer's own width law, spoken
 * in ratios. Empty is no tree at all.
 */
export const flattenToColumns = (
  ids: readonly string[],
  weightFor: (id: string) => number,
): WorkspaceTree | null => {
  if (ids.length === 0) return null
  if (ids.length === 1) return tile([ids[0]!])
  return {
    kind: "split",
    direction: "row",
    children: ids.map((id) => ({ node: tile([id]), ratio: weightFor(id) })),
  }
}

/** The tabs reading: every context in one tile, `active` in front. */
export const gatherToOneTile = (
  ids: readonly string[],
  active: string | null,
): WorkspaceTree | null =>
  ids.length === 0
    ? null
    : tile(ids, active !== null && ids.includes(active) ? active : ids[0]!)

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
 * other tabs; if it kept none, it dissolves.
 */
export const splitTileAt = (
  tree: WorkspaceTree,
  tabId: string,
  targetPath: readonly number[],
  edge: SplitEdge,
  targetSize: { readonly width: number; readonly height: number },
): WorkspaceTree | null => {
  const target = tileAtPath(tree, targetPath)
  if (target === null || !treeTabs(tree).includes(tabId)) return null
  if (target.tabs.length === 1 && target.tabs[0] === tabId) return null
  const direction = edge === "left" || edge === "right" ? "row" : "column"
  const across = direction === "row" ? targetSize.width : targetSize.height
  const floor = direction === "row" ? TILE_MIN_WIDTH : TILE_MIN_HEIGHT
  if (across < floor * 2) return null
  const arrival = tile([tabId])
  return rebuild(tree, (tileNode, path) => {
    const isTarget =
      path.length === targetPath.length &&
      path.every((index, depth) => index === targetPath[depth])
    if (isTarget) {
      const remaining = withoutTab(tileNode, tabId) ?? tileNode
      const first = edge === "left" || edge === "top"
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
    }
    return withoutTab(tileNode, tabId)
  })
}

/**
 * The hand lets a tab go over a tile's middle: the tab joins the tile and
 * stands in front. `beforeTabId` places it in the bar — the same call,
 * aimed at the tile it already lives in, is the bar's reorder. The tile
 * it left dissolves if it kept nothing.
 */
export const moveTab = (
  tree: WorkspaceTree,
  tabId: string,
  targetPath: readonly number[],
  beforeTabId?: string,
): WorkspaceTree | null => {
  const target = tileAtPath(tree, targetPath)
  if (target === null || !treeTabs(tree).includes(tabId)) return null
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
    const isTarget =
      path.length === targetPath.length &&
      path.every((index, depth) => index === targetPath[depth])
    const stripped = withoutTab(tileNode, tabId)
    if (!isTarget) return stripped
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
 * A flat Board's columns, reordered by the hand. Only a pure board shape
 * takes the permutation — anything a hand has joined is edited by moving
 * tabs, not by renumbering the row.
 */
export const reorderFlatTree = (
  tree: WorkspaceTree,
  orderedIds: readonly string[],
): WorkspaceTree => {
  if (!isPureBoardShape(tree)) return tree
  const rank = new Map(orderedIds.map((id, index) => [id, index]))
  const children = [...tree.children].sort(
    (a, b) =>
      (rank.get((a.node as WorkspaceTile).tabs[0]!) ?? 0) -
      (rank.get((b.node as WorkspaceTile).tabs[0]!) ?? 0),
  )
  return children.every((child, index) => child === tree.children[index])
    ? tree
    : { ...tree, children }
}

/**
 * Coverage: contexts the board gained join the tree. A pure board grows a
 * column apiece; any other shape takes them as inactive tabs of the active
 * tile (the one holding `activeId`, the tree's first when there is none).
 * No newcomers is the same tree, reference-identical.
 */
export const admitNewcomers = (
  tree: WorkspaceTree,
  liveIds: readonly string[],
  activeId: string | null,
  weightFor: (id: string) => number,
): WorkspaceTree => {
  const held = new Set(treeTabs(tree))
  const newcomers = liveIds.filter((id) => !held.has(id))
  if (newcomers.length === 0) return tree
  if (isPureBoardShape(tree)) {
    return {
      ...tree,
      children: [
        ...tree.children,
        ...newcomers.map((id) => ({ node: tile([id]), ratio: weightFor(id) })),
      ],
    }
  }
  const home =
    (activeId !== null ? tilePathContaining(tree, activeId) : null) ??
    firstTilePath(tree)
  return (
    rebuild(tree, (tileNode, path) => {
      const isHome =
        path.length === home.length &&
        path.every((index, depth) => index === home[depth])
      return isHome
        ? { ...tileNode, tabs: [...tileNode.tabs, ...newcomers] }
        : tileNode
    }) ?? tree
  )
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
  const { kind, tabs, active } = value as {
    readonly kind?: unknown
    readonly tabs?: unknown
    readonly active?: unknown
  }
  if (kind !== "tile" || !Array.isArray(tabs)) return undefined
  const ids = tabs.filter(isId)
  if (ids.length === 0 || ids.length !== tabs.length) return undefined
  if (!isId(active) || !ids.includes(active)) return undefined
  return { kind: "tile", tabs: ids, active }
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
