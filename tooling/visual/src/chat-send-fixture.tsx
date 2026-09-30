import { useState } from "react"
import { Press } from "../../../packages/kit/src/index"
import { createFakeTendClient, type TendBoardSession, type TendChatPort } from "../../../packages/protocol/src/client"
import { SessionSurface } from "../../../packages/renderer/src/sessions/SessionSurface"
import { presentFixtureStation } from "./presentation-fixtures"

/** An entirely local timing fixture. No live socket, agent, or credentials.
 * The controls let a reviewer deliver draft echoes, transcript confirmation,
 * and request responses independently, including the reported bad order. */
function scenario(changed: () => void) {
  type Handlers = Parameters<TendChatPort["subscribe"]>[1]
  const listeners = new Set<Handlers>()
  const drafts: Array<{ text: string; resolve: () => void }> = []
  const prompts: Array<{ text: string; resolve: () => void; reject: (error: Error) => void; confirmed: boolean; settled: boolean }> = []
  const items: Array<{ item: { role: string; parts: unknown[] }; cursor?: string }> = [{ item: { role: "agent", parts: [{ kind: "text", text: "Ready when you are." }] } }]
  let revision = 1
  let savedDraft = ""
  const program = { settings: [{ id: "model", label: "Model", kind: "choice", value: "fixture/agent", options: [{ value: "fixture/agent", label: "Fixture agent" }] }], commands: [], chips: [] }
  const snapshot = () => ({
    epoch: 1, revision, status: "idle", busy: null, draft: savedDraft, items: [...items], pendingRequests: [], statusLine: null,
    chips: [], widgets: [], queue: [], modes: [], program, exit: null,
  })
  const broadcast = () => {
    revision += 1
    for (const listener of listeners) listener.onLine({ kind: "snapshot", state: snapshot() })
    changed()
  }
  const chat: TendChatPort = {
    subscribe: (_id, handlers) => {
      listeners.add(handlers)
      queueMicrotask(() => {
        if (!listeners.has(handlers)) return
        handlers.onLine({ kind: "hello", epoch: 1 })
        handlers.onLine({ kind: "snapshot", state: snapshot() })
      })
      return () => { listeners.delete(handlers) }
    },
    draft: (_id, text) => new Promise(resolve => { drafts.push({ text, resolve }); changed() }),
    prompt: (_id, { message }) => new Promise((resolve, reject) => { prompts.push({ text: message, resolve, reject, confirmed: false, settled: false }); changed() }),
    transcript: async () => ({ ...snapshot(), held: true }),
    fork: async () => ({ cancelled: true, text: "" }),
    abort: async () => {}, respond: async () => {}, configure: async () => {}, programs: async () => ({ currentProgram: "", programs: [] }),
  }
  const session: TendBoardSession = {
    id: "send-fixture", displayName: "Message delivery", alive: true, machine: "local", terminal: "pi",
    mail: { revision: 0, count: 0 }, card: { station: null, agent: null },
    conversation: { program: "pi", status: "idle", revision: 1, epoch: 1, pendingRequests: 0 },
  }
  const station = presentFixtureStation({ id: "send-fixture", title: "Send feedback", updatedRevision: 0, draw: null, view: null, pendingVersion: null, frame: null, sessions: [session] })
  const client = createFakeTendClient({ status: "ready", settings: { appearance: "light", stationsDirectory: "/tmp" }, snapshot: { revision: 1, stations: [station] } }, { chat })
  return {
    client, session, station, prompts, drafts,
    echoDraft() {
      const draft = drafts.shift()
      if (draft === undefined) return
      savedDraft = draft.text
      broadcast()
      draft.resolve()
    },
    confirm(silent: boolean) {
      const prompt = prompts.find(prompt => !prompt.confirmed)
      if (prompt === undefined) return
      prompt.confirmed = true
      items.push({ item: { role: "user", parts: [{ kind: "text", text: prompt.text }] }, cursor: `entry-${items.length}` })
      if (silent) { revision += 1; changed() }
      else broadcast()
    },
    respond(lost: boolean) {
      const prompt = prompts.find(prompt => !prompt.settled)
      if (prompt === undefined) return
      prompt.settled = true
      if (lost) prompt.reject(new Error("The response was lost. The message may have arrived."))
      else prompt.resolve()
      changed()
    },
  }
}

export function ChatSendFixture() {
  const [, refresh] = useState(0)
  const [held] = useState(() => scenario(() => refresh(count => count + 1)))
  return (
    <div className="mx-auto flex h-dvh max-w-[900px] flex-col bg-paper text-ink">
      <div className="flex flex-wrap items-center gap-2 border-b border-line p-3 text-meta">
        <span className="w-full font-medium">Send timing fixture · {held.prompts.length} requests</span>
        <Press kind="ghost" size="sm" disabled={held.drafts.length === 0} onClick={held.echoDraft}>Echo oldest draft</Press>
        <Press kind="ghost" size="sm" onClick={() => held.confirm(false)}>Confirm message</Press>
        <Press kind="ghost" size="sm" onClick={() => held.confirm(true)}>Record silently</Press>
        <Press kind="ghost" size="sm" onClick={() => held.respond(false)}>Acknowledge request</Press>
        <Press kind="ghost" size="sm" onClick={() => held.respond(true)}>Lose response</Press>
      </div>
      <SessionSurface client={held.client} session={held.session} station={held.station} sessions={new Map([[held.session.id, held.session]])} />
    </div>
  )
}
