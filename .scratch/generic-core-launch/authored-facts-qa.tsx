import React from "react"
import { createRoot } from "react-dom/client"
import { TendApp } from "../../packages/renderer/src/app/App"
import { createFakeTendClient, type TendClientState, type TendBoardSession } from "../../packages/protocol/src/client"
import { installScreenMark } from "../../packages/kit/src/screen"

installScreenMark()
localStorage.clear()
const session = (id: string, displayName: string, alive = true, parentId?: string): TendBoardSession => ({
  id, displayName, alive, machine: "local", terminal: "fixture",
  mail: { revision: 0, count: 0 }, card: { context: null, agent: null },
  conversation: { program: "fixture", status: alive ? "idle" : "exited", revision: 1, epoch: 1, pendingRequests: 0 },
  ...(parentId === undefined ? {} : { parentId }),
})
const navigation = [
  { id: "first", title: "First: resting", state: "resting", target: { session: "first" } },
  { id: "second", title: "Second: needs", state: "needs", target: { session: "second" } },
  { id: "third", title: "Third: settled", state: "settled", target: { session: "third" } },
  { id: "fourth", title: "Fourth: parent", state: "settled", target: { session: "parent" } },
  { id: "fifth", title: "Fifth: queued", state: "queued", target: { session: "fifth" } },
  { id: "sixth", title: "Sixth: resting", state: "resting", target: { session: "sixth" } },
  { id: "seventh", title: "Seventh: needs", state: "needs", target: { session: "seventh" } },
]
const presentation = {
  navigation: { label: "Authored order", rows: navigation },
  relatedSessions: [{ id: "explicit", parent: "parent", sessionId: "explicit", title: "Authored result", live: false, state: "returned", summary: "Author supplied result" }],
}
const state: TendClientState = { status: "ready", settings: { appearance: "light", contextsDirectory: "/tmp/authored-facts-qa/contexts" }, snapshot: {
  revision: 1, machinePins: [], contexts: [{
    id: "authored", title: "Authored facts", updatedRevision: 0, draw: null,
    view: { href: "/qa/authored-facts", fingerprint: "qa" }, pendingVersion: null, frame: null,
    sessions: [session("first", "First", false), session("second", "Second"), session("third", "Third"), session("parent", "Parent"), session("fifth", "Fifth"), session("sixth", "Sixth", false), session("seventh", "Seventh"), session("wire", "Generic dead child", false, "parent"), session("explicit", "Authored returned child", false, "parent")],
  }],
} }
const client = createFakeTendClient(state, {
  fetchViewBundle: async () => `export default function View(){return null} export function present(){return ${JSON.stringify(presentation)}}`,
})
createRoot(document.getElementById("root")!).render(<TendApp client={client} />)
