import { createRoot } from "react-dom/client"

import { TendApp } from "./App"
import { TendMutationError } from "./client"
import { getVisualArtifacts, getVisualState } from "./visual-fixtures"
import { createVisualTendClient } from "./visual-client"

const stateName = new URLSearchParams(window.location.search).get("state") ?? "populated"
const state = getVisualState(stateName)
const client = createVisualTendClient(
  state,
  stateName === "archive-error"
    ? {
        archiveSession: async () => {
          throw new TendMutationError(
            "program-close-failed",
            "Tend could not close the session program. Retry to try again.",
          )
        },
      }
    : stateName.startsWith("artifacts")
      ? {
          inspectArtifacts: async (sessionId: string) =>
            getVisualArtifacts(stateName, sessionId),
          dispatchArtifactInteraction: async () =>
            new Promise<void>((resolve) => setTimeout(resolve, 2_000)),
        }
      : {},
)
const rootElement = document.querySelector("#root")

if (rootElement === null) throw new Error("Tend visual root is missing")

createRoot(rootElement).render(
  <TendApp client={client} />,
)
