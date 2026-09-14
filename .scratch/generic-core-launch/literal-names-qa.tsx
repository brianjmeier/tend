import React from "react"
import { createRoot } from "react-dom/client"
import { TendApp } from "../../packages/renderer/src/app/App"
import { createFakeTendClient, type TendClientState } from "../../packages/protocol/src/client"
import { installScreenMark } from "../../packages/kit/src/screen"
import { setWorkspaceTree } from "../../packages/renderer/src/boards/board-preferences"

installScreenMark()
localStorage.clear()
const name = "worker:kept · Fix layout"
const state: TendClientState = {
  status: "ready",
  settings: { appearance: "light", contextsDirectory: "/tmp/literal-name-qa/contexts" },
  snapshot: {
    revision: 1, machinePins: [],
    contexts: [{
      id: "work", title: "Literal names", updatedRevision: 0,
      draw: null, view: null, pendingVersion: null, frame: null,
      sessions: [{
        id: "qa-session", displayName: name, alive: false,
        machine: "local", terminal: "fixture", mail: { revision: 0, count: 0 },
        card: { context: null, agent: null },
      }],
    }],
  },
}
const client = createFakeTendClient(state)
if (new URLSearchParams(location.search).has("session")) {
  setWorkspaceTree({ kind: "tile", tabs: ["s:qa-session"], active: "s:qa-session" })
}
Object.assign(window, { literalNamesQA: {
  rename() {
    client.publish({ ...state, snapshot: { ...state.snapshot!, revision: 2, contexts: [
      { ...state.snapshot!.contexts[0]!, sessions: [
        { ...state.snapshot!.contexts[0]!.sessions[0]!, displayName: "tend:renamed · Review layout" },
      ] },
    ] } })
  },
} })
createRoot(document.getElementById("root")!).render(<TendApp client={client} />)
