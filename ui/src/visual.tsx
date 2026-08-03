import { createRoot } from "react-dom/client"

import { TendApp } from "./App"
import { getVisualState, getVisualClientOptions } from "./visual-fixtures"
import { createVisualTendClient } from "./visual-client"

const stateName =
  new URLSearchParams(window.location.search).get("state") ?? "populated"
const state = getVisualState(stateName)
const client = createVisualTendClient(state, getVisualClientOptions(stateName))
const rootElement = document.querySelector("#root")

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
