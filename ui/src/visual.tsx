import { createRoot } from "react-dom/client"

import { TendApp } from "./App"
import { KitSheet } from "./kit/KitSheet"
import {
  closeBoardWorkspace,
  setRailFolded,
  setWorkspaceActiveContext,
  setWorkspaceTree,
} from "./board-preferences"
import type { ShellProps } from "./shell/Shell"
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
/* The Stage 2 drawings' layouts (page 1): Main = two sessions side by side,
   Contexts = Workers | Pull requests. */
const s2Tile = (tabs: readonly string[]) => ({ kind: "tile" as const, tabs: [...tabs], active: tabs[0]! })
/* Extract has a board (the sidebar glyph) but its sheet is closed, as drawn. */
if (layoutParam === "s2main" || layoutParam === "s2contexts" || layoutParam === "s2subagents" || layoutParam === "s2inbox") closeBoardWorkspace("w-extract")
if (layoutParam === "s2inbox") {
  setWorkspaceTree(s2Tile(["p:inbox", "workers"]))
  setWorkspaceActiveContext("p:inbox")
} else if (layoutParam === "s2subagents") {
  setWorkspaceTree(s2Tile(["s:w-extract", "workers"]))
  setWorkspaceActiveContext("s:w-extract")
} else if (layoutParam === "s2main") {
  setWorkspaceTree({
    kind: "split",
    direction: "row",
    children: [
      { node: s2Tile(["s:w-extract", "workers"]), ratio: 1 },
      { node: s2Tile(["s:w-assess", "d:prs/3268"]), ratio: 1 },
    ],
  })
  setWorkspaceActiveContext("s:w-extract")
} else if (layoutParam === "s2contexts") {
  setWorkspaceTree({
    kind: "split",
    direction: "row",
    children: [
      { node: s2Tile(["workers", "s:w-extract"]), ratio: 1.15 },
      { node: s2Tile(["prs", "d:prs/3075"]), ratio: 1 },
    ],
  })
  setWorkspaceActiveContext("workers")
} else if (layoutParam === "home") {
  setWorkspaceTree(null)
  setWorkspaceActiveContext(null)
} else if (layoutParam === "single") {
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

/* `ui=palette:<query>` opens ⌘K typed; `ui=drag` paints the drawn drop
   (page 1 Drag: a row carried to the right pane's edge); `ui=rail` folds
   the sidebar to the icon rail. */
const ui = params.get("ui") ?? ""
if (ui === "rail") setRailFolded(true)
/* `ui=context-menu` opens the focused page's ⋯ (page 1 S2ContextsMenu);
   `ui=intake` presses the page's + (S2NewWorker). Both press the drawn
   control once the shell has painted, so the harness shows the popover. */
if (ui === "context-menu" || ui === "intake") {
  const label = ui === "context-menu" ? "Context menu" : /^(New worker|Open shell|Send a Toolwright|New plan)$/
  const press = (attempt: number) => {
    const buttons = [...document.querySelectorAll<HTMLButtonElement>("button")]
    const button = buttons.find((each) =>
      typeof label === "string" ? each.getAttribute("aria-label") === label : label.test(each.textContent?.trim() ?? ""),
    )
    if (button !== undefined) button.click()
    else if (attempt < 40) window.setTimeout(() => press(attempt + 1), 50)
  }
  window.setTimeout(() => press(0), 100)
}
const shellInitial: ShellProps["initial"] | undefined = ui.startsWith("palette")
  ? { palette: ui.slice("palette".length + 1) }
  : ui === "drag"
    ? {
        drop: {
          ghost: { label: "Assess Deadline Notifications Scope", x: 1110, y: 430 },
          target: { kind: "edge", path: [1], edge: "right", rect: { left: 845, top: 0, width: 595, height: 900 } },
        },
      }
    : undefined

createRoot(rootElement!).render(
  <TendApp
    client={client}
    directorySuggestions={{
      suggest: async (prefix) =>
        visualDirectories.filter((directory) => directory.startsWith(prefix)),
    }}
    {...(shellInitial === undefined ? {} : { shellInitial })}
  />,
)
}
