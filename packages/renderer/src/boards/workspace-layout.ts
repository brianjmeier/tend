
import { EMPTY_HISTORY, parseHistory, visit, type TabHistory } from "../shell/history"
import { parsePlaceTrail, type PlaceTrail } from "./board-places"

export type WorkspaceTile = {
  readonly kind: "tile"
  readonly tabs: readonly string[]
  readonly active: string
  readonly history?: TabHistory
  readonly places?: PlaceTrail
  readonly preview?: string
}

export type WorkspaceSplitChild = {
  readonly node: WorkspaceTree
  readonly ratio: number
}

export type WorkspaceSplit = {
  readonly kind: "split"
  readonly direction: "row" | "column"
  readonly children: readonly WorkspaceSplitChild[]
}

export type WorkspaceTree = WorkspaceTile | WorkspaceSplit

export type { TabHistory }

export const TILE_MIN_WIDTH = 480
export const TILE_MIN_HEIGHT = 360

export type SplitEdge = "left" | "right" | "top" | "bottom"

const tile = (tabs: readonly string[], active?: string): WorkspaceTile => ({
  kind: "tile",
  tabs,
  active: active ?? tabs[0]!,
})

export const treeTabs = (tree: WorkspaceTree): readonly string[] =>
  tree.kind === "tile"
    ? tree.tabs
    : tree.children.flatMap((child) => treeTabs(child.node))

export const unplacedStationIds = (
  liveIds: readonly string[],
  tree: WorkspaceTree | null,
): readonly string[] => {
  if (tree === null) return liveIds
  const held = new Set(treeTabs(tree))
  return liveIds.filter((id) => !held.has(id))
}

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

export const samePath = (a: readonly number[], b: readonly number[]): boolean =>
  a.length === b.length && a.every((index, depth) => index === b[depth])

const withoutPreview = (tileNode: WorkspaceTile): WorkspaceTile => {
  const { preview: _gone, ...kept } = tileNode
  return kept
}

const settled = (node: WorkspaceTree | null): WorkspaceTree | null =>
  node !== null && node.kind === "tile" && node.preview !== undefined && !node.tabs.includes(node.preview)
    ? withoutPreview(node)
    : node

const rebuild = (
  tree: WorkspaceTree,
  edit: (tile: WorkspaceTile, path: readonly number[]) => WorkspaceTree | null,
  path: readonly number[] = [],
): WorkspaceTree | null => {
  if (tree.kind === "tile") return settled(edit(tree, path))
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
    const base: WorkspaceTile = stripped ?? {
      kind: "tile",
      tabs: [],
      active: tabId,
    }
    const tabs = [...base.tabs]
    const at =
      beforeTabId === undefined ? tabs.length : tabs.indexOf(beforeTabId)
    tabs.splice(at < 0 ? tabs.length : at, 0, tabId)
    const placed = { ...base, tabs, active: tabId }
    return placed.preview === tabId ? withoutPreview(placed) : placed
  })
}

export const closeTab = (
  tree: WorkspaceTree,
  tabId: string,
): WorkspaceTree | null =>
  treeTabs(tree).includes(tabId)
    ? rebuild(tree, (tileNode) => withoutTab(tileNode, tabId))
    : tree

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

export const retargetTabs = (
  tree: WorkspaceTree,
  retarget: (id: string) => string,
): WorkspaceTree =>
  rebuild(tree, (tileNode) => {
    const renamed = tileNode.tabs.map(retarget)
    if (renamed.every((id, index) => id === tileNode.tabs[index])) return tileNode
    return {
      ...tileNode,
      tabs: [...new Set(renamed)],
      active: retarget(tileNode.active),
      ...(tileNode.preview === undefined ? {} : { preview: retarget(tileNode.preview) }),
      ...(tileNode.history === undefined ? {} : { history: { ...tileNode.history, entries: tileNode.history.entries.map(retarget) } }),
    }
  }) ?? tree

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


const isId = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0

const parseTile = (value: unknown): WorkspaceTile | undefined => {
  if (typeof value !== "object" || value === null) return undefined
  const { kind, tabs, active, history, places, preview } = value as {
    readonly kind?: unknown
    readonly tabs?: unknown
    readonly active?: unknown
    readonly history?: unknown
    readonly places?: unknown
    readonly preview?: unknown
  }
  if (kind !== "tile" || !Array.isArray(tabs)) return undefined
  const ids = tabs.filter(isId)
  if (ids.length === 0 || ids.length !== tabs.length) return undefined
  if (!isId(active) || !ids.includes(active)) return undefined
  const trail = parseHistory(history)
  const boardTrail = parsePlaceTrail(places)
  return {
    kind: "tile",
    tabs: ids,
    active,
    ...(trail === undefined ? {} : { history: trail }),
    ...(boardTrail === undefined ? {} : { places: boardTrail }),
    ...(isId(preview) && ids.includes(preview) ? { preview } : {}),
  }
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

export const parseWorkspaceTree = (value: unknown): WorkspaceTree | undefined =>
  parseNode(value)


export const tilePaths = (
  tree: WorkspaceTree,
  path: readonly number[] = [],
): readonly (readonly number[])[] =>
  tree.kind === "tile"
    ? [path]
    : tree.children.flatMap((child, index) =>
        tilePaths(child.node, [...path, index]),
      )

const intoPreview = (tileNode: WorkspaceTile, tabId: string, placeholder: (tabId: string) => boolean): WorkspaceTile => {
  const held = placeholder(tileNode.active) ? tileNode.active : tileNode.preview
  const tabs =
    held === undefined
      ? tileNode.tabs.flatMap((id) => (id === tileNode.active ? [id, tabId] : [id]))
      : tileNode.tabs.map((id) => (id === held ? tabId : id))
  return { ...tileNode, tabs, active: tabId, preview: tabId }
}

export const openInPreview = (
  tree: WorkspaceTree,
  path: readonly number[],
  tabId: string,
  placeholder: (tabId: string) => boolean,
): WorkspaceTree | null =>
  treeTabs(tree).includes(tabId) ? activateTab(tree, tabId) : revisitTab(tree, path, tabId, placeholder)

export const keepTab = (tree: WorkspaceTree, tabId: string): WorkspaceTree =>
  rebuild(tree, (tileNode) => (tileNode.preview === tabId ? withoutPreview(tileNode) : tileNode)) ?? tree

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
  const arrival: WorkspaceTile = { ...tile([tabId]), history: visit(EMPTY_HISTORY, tabId) }
  const first = edge === "left" || edge === "top"
  return rebuild(tree, (tileNode, at) => {
    const stripped = withoutTab(tileNode, tabId)
    if (!samePath(at, path)) return stripped
    const remaining = settled(stripped ?? tileNode)!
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

export const closeTile = (
  tree: WorkspaceTree,
  path: readonly number[],
): WorkspaceTree | null =>
  rebuild(tree, (tileNode, at) => (samePath(at, path) ? null : tileNode))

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

export const neighbourTab = (tileNode: WorkspaceTile, delta: number): string => {
  const at = Math.max(0, tileNode.tabs.indexOf(tileNode.active))
  const length = tileNode.tabs.length
  return tileNode.tabs[(at + delta + length * Math.abs(delta)) % length]!
}


export const visitTab = (tree: WorkspaceTree, tabId: string): WorkspaceTree =>
  rebuild(tree, (tileNode) => {
    if (!tileNode.tabs.includes(tabId)) return tileNode
    const history = visit(tileNode.history ?? EMPTY_HISTORY, tabId)
    return history === tileNode.history ? tileNode : { ...tileNode, history }
  }) ?? tree

export const revisitTab = (
  tree: WorkspaceTree,
  path: readonly number[],
  tabId: string,
  placeholder: (tabId: string) => boolean,
): WorkspaceTree | null => {
  const target = tileAtPath(tree, path)
  if (target === null) return null
  if (target.tabs.includes(tabId)) return activateTab(tree, tabId)
  return rebuild(tree, (tileNode, at) => {
    const stripped = withoutTab(tileNode, tabId)
    if (!samePath(at, path)) return stripped
    return intoPreview(stripped ?? tileNode, tabId, placeholder)
  })
}

export const withHistory = (tree: WorkspaceTree, path: readonly number[], history: TabHistory): WorkspaceTree =>
  rebuild(tree, (tileNode, at) => (samePath(at, path) ? { ...tileNode, history } : tileNode)) ?? tree

export const withPlaces = (tree: WorkspaceTree, path: readonly number[], places: PlaceTrail): WorkspaceTree =>
  rebuild(tree, (tileNode, at) => (samePath(at, path) ? { ...tileNode, places } : tileNode)) ?? tree
