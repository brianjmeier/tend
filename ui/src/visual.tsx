import { createRoot } from "react-dom/client"

import { TendApp } from "./App"
import {
  setWorkspaceActiveContext,
  setWorkspaceTree,
} from "./board-preferences"
import { getVisualState, getVisualClientOptions } from "./visual-fixtures"
import { createVisualTendClient } from "./visual-client"
import { gatherToOneTile, type WorkspaceTree } from "./workspace-layout"

const params = new URLSearchParams(window.location.search)
const stateName = params.get("state") ?? "populated"
const state = getVisualState(stateName)
const client = createVisualTendClient(state, getVisualClientOptions(stateName))
const rootElement = document.querySelector("#root")

/* Deterministic workspace screenshots: single is the browser-like default;
   nested is a stable hand-authored split with every remaining context
   tabbed into its first tile. Old mode URLs map onto those two fixtures. */
const oldMode = params.get("mode")
const layoutParam =
  params.get("layout") ??
  (oldMode === "board" || oldMode === "tabs"
      ? "single"
      : oldMode === "grid"
        ? "nested"
        : null)
const contextIds = state.snapshot?.contexts.map((context) => context.id) ?? []
const nestedTree = (ids: readonly string[]): WorkspaceTree | null => {
  if (ids.length < 3) {
    return ids.length === 0
      ? null
      : ids.length === 1
        ? gatherToOneTile(ids, ids[0]!)
        : {
            kind: "split",
            direction: "row",
            children: ids.map((id) => ({
              node: { kind: "tile", tabs: [id], active: id },
              ratio: 1,
            })),
          }
  }
  const first = ids[0]!
  const second = ids[1]!
  const third = ids[2]!
  return {
    kind: "split",
    direction: "row",
    children: [
      {
        node: {
          kind: "tile",
          tabs: [first, ...ids.slice(3)],
          active: first,
        },
        ratio: 1,
      },
      {
        node: {
          kind: "split",
          direction: "column",
          children: [second, third].map((id) => ({
            node: { kind: "tile", tabs: [id], active: id },
            ratio: 1,
          })),
        },
        ratio: 1,
      },
    ],
  }
}
if (layoutParam === "single") {
  setWorkspaceTree(gatherToOneTile(contextIds, contextIds[0] ?? null))
  setWorkspaceActiveContext(contextIds[0] ?? null)
} else if (layoutParam === "nested") {
  setWorkspaceTree(nestedTree(contextIds))
  setWorkspaceActiveContext(contextIds[0] ?? null)
}

if (rootElement === null) throw new Error("Tend visual root is missing")

const visualDirectories = [
  "/Users/brian/.config/tend/contexts",
  "/Users/brian/Documents",
  "/Users/brian/dev",
  "/Users/brian/dev/project",
  "/Users/brian/dev/tend-work",
]

createRoot(rootElement).render(
  <TendApp
    client={client}
    directorySuggestions={{
      suggest: async (prefix) =>
        visualDirectories.filter((directory) => directory.startsWith(prefix)),
    }}
  />,
)
