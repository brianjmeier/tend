import { createRoot } from "react-dom/client"

import { TendApp } from "./App"
import { pinWorkspaceTile, setWorkspaceMode } from "./board-preferences"
import { getVisualState, getVisualClientOptions } from "./visual-fixtures"
import { createVisualTendClient } from "./visual-client"

const params = new URLSearchParams(window.location.search)
const stateName = params.get("state") ?? "populated"
const state = getVisualState(stateName)
const client = createVisualTendClient(state, getVisualClientOptions(stateName))
const rootElement = document.querySelector("#root")

/* Deterministic workspace screenshots: `?mode=tabs|grid` seeds the drawing
   preference before the first render — grid pins the fixture's first four
   contexts, so `?state=dense&mode=grid` is a settled 2×2 wall. The overview
   needs no seed: pressing F9 in the harness speaks the real chord. */
const modeParam = params.get("mode")
if (modeParam === "board" || modeParam === "tabs" || modeParam === "grid") {
  setWorkspaceMode(modeParam)
  if (modeParam === "grid") {
    for (const context of state.snapshot?.contexts.slice(0, 4) ?? []) {
      pinWorkspaceTile(context.id)
    }
  }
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
