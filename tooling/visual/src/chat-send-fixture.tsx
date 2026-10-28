import { useState } from "react"
import { Press } from "../../../packages/kit/src/index"
import { createFakeTendClient, type TendBoardSession, type TendChatPort, type TendMachineFileUpload, type TendUploadedFile } from "../../../packages/protocol/src/client"
import type { ConversationPromptAnswer } from "../../../packages/tend/src/index"
import { SessionSurface } from "../../../packages/renderer/src/sessions/SessionSurface"
import { presentFixtureStation } from "./presentation-fixtures"

function scenario(changed: () => void, resting: boolean) {
  type Handlers = Parameters<TendChatPort["subscribe"]>[1]
  const listeners = new Set<Handlers>()
  const drafts: Array<{ text: string; resolve: () => void }> = []
  const prompts: Array<{ text: string; input: Parameters<TendChatPort["prompt"]>[1]; resolve: (answer: ConversationPromptAnswer) => void; reject: (error: Error) => void; confirmed: boolean; settled: boolean }> = []
  const uploads: Array<{ machine: string; input: TendMachineFileUpload }> = []
  const items: Array<{ item: { role: string; parts: unknown[] }; cursor?: string }> = [{ item: { role: "agent", parts: [{ kind: "text", text: "Ready when you are." }] } }]
  let revision = 1
  let epoch = 1
  let savedDraft = ""
  let alive = !resting
  const program = { settings: [{ id: "model", label: "Model", kind: "choice", value: "fixture/agent", options: [{ value: "fixture/agent", label: "Fixture agent" }] }], commands: [], chips: [] }
  const snapshot = () => ({
    epoch, revision, status: "idle", busy: null, draft: savedDraft, items: [...items], pendingRequests: [], statusLine: null,
    chips: [], widgets: [], queue: [], deliveries: [], program, exit: null,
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
        handlers.onLine({ kind: "hello", epoch })
        if (alive) handlers.onLine({ kind: "snapshot", state: snapshot() })
      })
      return () => { listeners.delete(handlers) }
    },
    draft: (_id, text) => new Promise(resolve => { drafts.push({ text, resolve }); changed() }),
    prompt: (_id, input) => new Promise((resolve, reject) => { prompts.push({ text: input.message, input, resolve, reject, confirmed: false, settled: false }); changed() }),
    transcript: async () => ({ ...snapshot(), held: alive }),
    fork: async () => { throw new Error("Fork is unavailable in this fixture.") },
    abort: async () => {}, withdraw: async () => ({ withdrawn: [] }), recall: async () => ({ stopping: false, withdrawn: [] }), steer: async () => {}, respond: async () => {}, configure: async () => {}, programs: async () => ({ currentProgram: "", programs: [] }),
  }
  const session: TendBoardSession = {
    id: "send-fixture", callsign: "called-send-fixture", identityRevision: 0, displayName: "Message delivery", alive: true, machine: "local", terminal: "pi",
    mail: { revision: 0, count: 0 }, card: { station: null, agent: null },
    conversation: { program: "pi", status: "idle", revision: 1, epoch: 1, pendingRequests: 0, asks: { waiting: 0, open: 0 } },
  }
  const station = presentFixtureStation({ id: "send-fixture", title: "Send feedback", updatedRevision: 0, draw: null, view: null, frame: null, sessions: [session] })
  const client = createFakeTendClient({ status: "ready", settings: { appearance: "light", stationsDirectory: "/tmp" }, snapshot: { revision: 1, stations: [station] } }, { chat, machineFiles: {
    upload: async (machine, input) => {
      uploads.push({ machine, input }); changed()
      return { type: "file", machine, id: `upload-${uploads.length}`, name: input.name, mimeType: input.mimeType, sizeBytes: input.content.size } satisfies TendUploadedFile
    },
    discard: async () => {},
  } })
  return {
    client, station, prompts, drafts, uploads,
    session: () => (alive ? session : { ...session, alive: false }),
    isResting: () => !alive,
    wake() {
      epoch += 1
      alive = true
      for (const listener of listeners) listener.onLine({ kind: "hello", epoch })
      broadcast()
    },
    reply() {
      const item = { role: "agent", parts: [{ kind: "text", text: `Reply ${items.length}` }] }
      items.push({ item, cursor: `entry-${items.length}` })
      revision += 1
      for (const listener of listeners) listener.onLine({ kind: "progress", revision, event: { kind: "item", item, cursor: `entry-${items.length - 1}` } } as never)
      changed()
    },
    restart() {
      epoch += 1
      for (const listener of listeners) listener.onLine({ kind: "hello", epoch })
      broadcast()
    },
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
      else prompt.resolve({ turn: "started" })
      changed()
    },
  }
}

export function ChatSendFixture({ resting }: { readonly resting: boolean }) {
  const [, refresh] = useState(0)
  const [held] = useState(() => scenario(() => refresh(count => count + 1), resting))
  const session = held.session()
  return (
    <div className="mx-auto flex h-dvh max-w-[900px] flex-col bg-paper text-ink">
      <div className="flex flex-wrap items-center gap-2 border-b border-line p-3 text-meta">
        <span className="w-full font-medium">Send timing fixture · {held.prompts.length} requests</span>
        <Press kind="ghost" size="sm" disabled={held.drafts.length === 0} onClick={held.echoDraft}>Echo oldest draft</Press>
        <Press kind="ghost" size="sm" onClick={() => held.confirm(false)}>Confirm message</Press>
        <Press kind="ghost" size="sm" onClick={() => held.confirm(true)}>Record silently</Press>
        <Press kind="ghost" size="sm" onClick={() => held.respond(false)}>Acknowledge request</Press>
        <Press kind="ghost" size="sm" onClick={() => held.respond(true)}>Lose response</Press>
        <Press kind="ghost" size="sm" onClick={held.restart}>Restart session</Press>
        <Press kind="ghost" size="sm" disabled={!held.isResting()} onClick={held.wake}>Finish revive</Press>
        <Press kind="ghost" size="sm" onClick={held.reply}>Agent replies</Press>
      </div>
      <details className="px-3 text-meta"><summary>Delivery evidence</summary><pre className="max-h-32 overflow-auto text-fact" data-send-evidence="">{JSON.stringify({ prompts: held.prompts.map(prompt => prompt.input), uploads: held.uploads })}</pre></details>
      <SessionSurface client={held.client} session={session} station={held.station} sessions={new Map([[session.id, session]])} />
    </div>
  )
}
