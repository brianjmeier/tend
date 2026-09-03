/**
 * Home (h2): the default layout — context pages side by side, the first
 * two as panes (Workers | Pull requests in the drawing), the rest as tabs
 * of the first. Clicking Home replaces the tree with it; open sessions
 * stay in the sidebar and nothing is killed. Pure.
 */

import type { WorkspaceTree } from "../workspace-layout"
import { pageTab } from "./tab-id"

export const homeLayout = (
  contextIds: readonly string[],
  /** The stage's width: a second pane only when both clear the floor. */
  width = Number.POSITIVE_INFINITY,
  floor = 480,
): WorkspaceTree | null => {
  if (contextIds.length === 0) return null
  const tabs = contextIds.map(pageTab)
  const [first, second, ...rest] = tabs
  if (second === undefined || width < floor * 2) {
    return { kind: "tile", tabs, active: first! }
  }
  return {
    kind: "split",
    direction: "row",
    children: [
      { node: { kind: "tile", tabs: [first!, ...rest], active: first! }, ratio: 1 },
      { node: { kind: "tile", tabs: [second], active: second }, ratio: 1 },
    ],
  }
}
