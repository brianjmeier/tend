import { createRoot } from "react-dom/client"

import { TendApp } from "./App"
import { KitSheet } from "./kit/KitSheet"
import {
  setWorkspaceActiveContext,
  setWorkspaceTree,
} from "./board-preferences"
import { getVisualState, getVisualClientOptions, wireVisualWhiteboard } from "./visual-fixtures"
import { createVisualTendClient } from "./visual-client"
import type { WorkspaceTree } from "./workspace-layout"
import { installScreenMark } from "./screen"

installScreenMark()

const params = new URLSearchParams(window.location.search)
const stateName = params.get("state") ?? "populated"
const rootElement = document.querySelector("#root")
if (rootElement === null) throw new Error("Tend visual root is missing")

/* The design-system sheet stands on its own: no board, no client. */
if (stateName === "kit" || stateName === "kit-dark") {
  const appearance = stateName === "kit" ? "light" : "dark"
  document.documentElement.dataset.appearance = appearance
  document.documentElement.dataset.sheet = "kit"
  createRoot(rootElement).render(<KitSheet appearance={appearance} />)
} else {
  renderApp()
}

function renderApp() {
const state = getVisualState(stateName)
const client = createVisualTendClient(state, getVisualClientOptions(stateName))
wireVisualWhiteboard(client)

/* Deterministic workspace screenshots: single gathers everything into one
   tile's tabs; nested is a stable hand-authored split with the remaining
   contexts tabbed into its first tile. */
const layoutParam = params.get("layout")
const contextIds = state.snapshot?.contexts.map((context) => context.id) ?? []
const nestedTree = (ids: readonly string[]): WorkspaceTree | null => {
  if (ids.length === 0) return null
  if (ids.length === 1 || ids.length === 2) {
    return {
      kind: "tile",
      tabs: [...ids],
      active: ids[0]!,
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
  setWorkspaceTree(
    contextIds.length === 0
      ? null
      : { kind: "tile", tabs: [...contextIds], active: contextIds[0]! },
  )
  setWorkspaceActiveContext(contextIds[0] ?? null)
} else if (layoutParam === "nested") {
  setWorkspaceTree(nestedTree(contextIds))
  setWorkspaceActiveContext(contextIds[0] ?? null)
}

const visualDirectories = [
  "/Users/brian/.config/tend/contexts",
  "/Users/brian/Documents",
  "/Users/brian/dev",
  "/Users/brian/dev/project",
  "/Users/brian/dev/tend-work",
]

createRoot(rootElement!).render(
  <TendApp
    client={client}
    directorySuggestions={{
      suggest: async (prefix) =>
        visualDirectories.filter((directory) => directory.startsWith(prefix)),
    }}
  />,
)
}
