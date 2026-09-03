/**
 * Where a carried row or tab would land (h2): near a pane's edge = split
 * there; on a pane's tab strip = add as tab (before the tab under the
 * pointer, or at the end); over the body = add as tab at the end. Pure
 * geometry — the shell measures, this decides.
 */

import { TILE_MIN_HEIGHT, TILE_MIN_WIDTH, type SplitEdge } from "../workspace-layout"

export type Rect = {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

export type PaneGeometry = {
  readonly path: readonly number[]
  readonly rect: Rect
  readonly strip: Rect
  readonly tabs: readonly { readonly id: string; readonly rect: Rect }[]
  /** The pane's tabs, so a pane cannot split its own only tab out. */
  readonly tabIds: readonly string[]
}

export type DropTarget =
  | { readonly kind: "edge"; readonly path: readonly number[]; readonly edge: SplitEdge; readonly rect: Rect }
  | { readonly kind: "strip"; readonly path: readonly number[]; readonly beforeTabId?: string; readonly rect: Rect }

const inside = (point: { readonly x: number; readonly y: number }, rect: Rect): boolean =>
  point.x >= rect.left &&
  point.x < rect.left + rect.width &&
  point.y >= rect.top &&
  point.y < rect.top + rect.height

/** The edge band: 22% of the pane's smaller side, between 24 and 80px. */
export const edgeThreshold = (rect: Rect): number =>
  Math.min(80, Math.max(24, Math.min(rect.width, rect.height) * 0.22))

export const dropTargetAt = (
  point: { readonly x: number; readonly y: number },
  panes: readonly PaneGeometry[],
  draggedId: string,
): DropTarget | null => {
  const pane = panes.find((candidate) => inside(point, candidate.rect))
  if (pane === undefined) return null
  const { rect } = pane
  if (inside(point, pane.strip)) {
    const before = pane.tabs.find(
      (tab) => tab.id !== draggedId && point.x < tab.rect.left + tab.rect.width / 2,
    )
    return {
      kind: "strip",
      path: pane.path,
      rect,
      ...(before === undefined ? {} : { beforeTabId: before.id }),
    }
  }
  const nearest = [
    { edge: "left" as SplitEdge, distance: point.x - rect.left },
    { edge: "right" as SplitEdge, distance: rect.left + rect.width - point.x },
    { edge: "top" as SplitEdge, distance: point.y - rect.top },
    { edge: "bottom" as SplitEdge, distance: rect.top + rect.height - point.y },
  ].sort((a, b) => a.distance - b.distance)[0]!
  const onlyTab = pane.tabIds.length === 1 && pane.tabIds[0] === draggedId
  if (nearest.distance <= edgeThreshold(rect) && !onlyTab) {
    const row = nearest.edge === "left" || nearest.edge === "right"
    const across = row ? rect.width : rect.height
    const floor = row ? TILE_MIN_WIDTH : TILE_MIN_HEIGHT
    if (across >= floor * 2) return { kind: "edge", path: pane.path, edge: nearest.edge, rect }
  }
  return { kind: "strip", path: pane.path, rect }
}

/** The wash an edge target paints: the half the tab would take. */
export const washRectOf = (target: Extract<DropTarget, { kind: "edge" }>): Rect => {
  const { left, top, width, height } = target.rect
  const row = target.edge === "left" || target.edge === "right"
  return {
    left: target.edge === "right" ? left + width / 2 : left,
    top: target.edge === "bottom" ? top + height / 2 : top,
    width: row ? width / 2 : width,
    height: row ? height : height / 2,
  }
}

/** The label's one verb (h2): 'Split right' / 'Split left' / 'Split up' / 'Split down'. */
export const splitWord = (edge: SplitEdge): string => {
  switch (edge) {
    case "top":
      return "Split up"
    case "bottom":
      return "Split down"
    default:
      return `Split ${edge}`
  }
}

export const sameDropTarget = (a: DropTarget | null, b: DropTarget | null): boolean => {
  if (a === null || b === null) return a === b
  if (a.path.join(".") !== b.path.join(".")) return false
  if (a.kind === "edge") return b.kind === "edge" && a.edge === b.edge
  return b.kind === "strip" && a.beforeTabId === b.beforeTabId
}
