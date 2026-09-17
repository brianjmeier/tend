import { PiConversationToolBody } from "../../../examples/ui/conversation-pi"
import { useEffect, useState } from "react"
import { DefaultConversationFooter, Press, type ConversationFooterProps, type ConversationPresentation } from "../../../packages/kit/src/index"
import { createFakeTendClient, type TendBoardContext, type TendBoardSession, type TendChatPort } from "../../../packages/protocol/src/client"
import type { RelatedSession } from "../../../packages/protocol/src/presentation"
import { SessionSurface } from "../../../packages/renderer/src/sessions/SessionSurface"

function CustomFooter(props: ConversationFooterProps) {
  return <div className="py-2 text-meta text-muted" data-custom-footer="">
    <p className="m-0">{props.modelIdentity?.provider ?? "Unknown provider"} · {props.modelIdentity?.id ?? "Unknown model"} · {props.stats?.contextTokens ?? "Unknown"} tokens</p>
    <DefaultConversationFooter {...props} />
  </div>
}
const custom: ConversationPresentation = {
  ToolBody: PiConversationToolBody,
  Footer: CustomFooter,
  Activity: ({ status }) => <div role="status" className="py-1 text-meta text-muted">{status === "compacting" ? "Custom compaction status" : "Custom working status"}</div>,
  InitialLoading: () => <div role="status" className="py-3 text-meta">Custom first connection…</div>,
}

const WORKERS: readonly RelatedSession[] = [
  { id: "w-linkage", parent: "configurable-fixture", sessionId: null, title: "Linkage seam — org-mismatch rejection", state: "working", live: true, model: "claude-opus-5" },
  { id: "w-attribution", parent: "configurable-fixture", sessionId: null, title: "PL attribution cutover", state: "needs", live: true, model: "claude-opus-5" },
]

/** Interactive, credential-free QA using the real controller and session host. */
export function ConfigurableChatFixture() {
  const [appearance, setAppearance] = useState("light")
  const [authored, setAuthored] = useState(false)
  const [workers, setWorkers] = useState(false)
  const [, paint] = useState(0)
  useEffect(() => { document.documentElement.dataset.appearance = appearance }, [appearance])
  const [held] = useState(() => {
    const listeners = new Set<Parameters<TendChatPort["subscribe"]>[1]>()
    let subscriptions = 0, revision = 0, epoch = 1, draft = ""
    let status: "idle" | "running" | "compacting" = "idle"
    let ready = false
    let pendingRequests: Array<Record<string, unknown>> = []
    const responses: Array<{ requestId: string; response: unknown }> = []
    let widgets: Array<{ key: string; placement: "aboveEditor" | "belowEditor"; lines: string[] }> = []
    const messages: Array<Record<string, unknown>> = []
    const state = () => ({ epoch, revision, status, draft, messages: [...messages], widgets, pendingRequests,
      model: { id: "fixture-model-complete-identity", provider: "fixture", name: "Fixture model" }, thinkingLevel: "high",
      stats: { contextUsage: { tokens: 41200, contextWindow: 1000000, percent: 4.12 }, tokens: { input: 50, cacheRead: 50 }, cost: 0.12 }, statusLines: { sample: "Extension status" } })
    const publish = () => { revision++; for (const listener of listeners) listener.onLine({ kind: "snapshot", state: state() }); paint(value => value + 1) }
    const chat: TendChatPort = {
      subscribe: (_id, listener) => {
        listeners.add(listener); subscriptions++
        queueMicrotask(() => { if (!listeners.has(listener)) return; listener.onLine({ kind: "hello", epoch }); if (ready) listener.onLine({ kind: "snapshot", state: state() }); paint(value => value + 1) })
        return () => { listeners.delete(listener) }
      },
      draft: async (_id, value) => { draft = value; publish() },
      prompt: async (_id, input) => { messages.push({ role: "user", content: input.message }); publish() },
      transcript: async () => ({ ...state(), items: [...messages] }),
      configure: async () => {}, abort: async () => { status = "idle"; publish() },
      respond: async (_id, requestId, response) => { responses.push({ requestId, response }); pendingRequests = pendingRequests.filter(request => request.id !== requestId); publish() }, fork: async () => ({ cancelled: true, text: "" }),
      agentInfo: async () => ({}),
    }
    const session: TendBoardSession = { id: "configurable-fixture", displayName: "Configurable conversation", alive: true, machine: "local", terminal: "pi", mail: { revision: 0, count: 0 }, card: { context: null, agent: null }, conversation: { program: "pi", status: "idle", revision: 1, epoch: 1, pendingRequests: 0 } }
    const context: TendBoardContext = { id: "fixture-owner", title: "Fixture owner", updatedRevision: 1, view: null, pendingVersion: null, draw: null, frame: null, sessions: [session] }
    const client = createFakeTendClient({ status: "ready", settings: { appearance: "light", contextsDirectory: "/tmp" }, snapshot: { revision: 1, contexts: [context] } }, { chat })
    return { client, session, context, subscriptions: () => subscriptions, responses: () => responses.length,
      connect() { ready = true; publish() },
      run() { ready = true; status = "running"; messages.push({ role: "assistant", content: [{ type: "text", text: "The same conversation keeps its draft while its presentation changes." }] }); publish() },
      freeform() { ready = true; pendingRequests = [{ id: `choice-${revision}`, method: "select", title: "Choose scope", options: ["One file", "✏️ Type custom response..."] }]; publish() },
      input() { pendingRequests = [{ id: `input-${revision}`, method: "input", title: "Review this input" }]; publish() },
      tools() { ready = true; status = "running"; messages.push(
        { role: "assistant", content: [{ type: "toolCall", id: "edit-fixture", name: "edit", arguments: { path: "example.ts", oldText: "const value = 1", newText: "const value = 2" } }] },
        { role: "toolResult", toolCallId: "edit-fixture", toolName: "edit", content: [{ type: "text", text: "Edited example.ts" }], isError: false },
        { role: "assistant", content: [{ type: "toolCall", id: "unknown-fixture", name: "thread_read", arguments: { path: "/skills/example/SKILL.md", nested: { count: 4 } } }] },
        { role: "toolResult", toolCallId: "unknown-fixture", toolName: "thread_read", content: [{ type: "text", text: "Literal failed result" }], isError: true },
      ); publish() },
      stream() { revision++; for (const listener of listeners) listener.onLine({ kind: "progress", revision, event: { type: "message_update", assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "Live text through the selected presentation. " } } }) },
      reconnect() { for (const listener of listeners) listener.onClosed() },
      compact() { status = "compacting"; publish() },
      widgets() { widgets = [{ key: "above", placement: "aboveEditor", lines: ["Extension text above the composer"] }, { key: "below", placement: "belowEditor", lines: Array.from({ length: 15 }, (_, i) => `Complete widget line ${i + 1}`) }]; publish() },
      piTasks() { ready = true; widgets = [
        { key: "tasks", placement: "aboveEditor", lines: [
          "Tasks (5 pending)",
          "◉ active Slice 3: processing_unit_documents linkage seam (org-mismatch rejection) + pipeline linkage tests",
          "◉ active Slice 4 (as fits): PL attribution document-ID cutover in write-field-attribution flattening",
          "○ queued Final: glossary check, full gates (tests/check-types/lint), push branch, open DRAFT PR",
          "… +2 more (/session-tasks)",
        ] },
        { key: "event-bus", placement: "aboveEditor", lines: [
          "12:14:01 task:task-fba85881-1ca8-4394-850e-7d4025c8197d:added",
          "12:14:01 task:task-d04e0854-8fe7-4e6b-bf2d-8e4370a79079:delivered",
          "12:31:40 task:task-3fa21bb3-a367-44a1-92c3-b6e540bf17e4:completed",
          "13:12:30 job:job-9c899ce0:running",
        ] },
      ]; publish() },
      clearWidgets() { widgets = []; publish() },
      epoch() { epoch++; widgets = []; for (const listener of listeners) listener.onLine({ kind: "hello", epoch }); publish() },
    }
  })
  return <main className="mx-auto flex h-dvh max-w-[960px] flex-col bg-paper text-ink">
    <div className="flex flex-wrap gap-2 border-b border-line p-3 text-meta">
      <span className="w-full">Composition QA · subscriptions {held.subscriptions()} · responses {held.responses()}</span>
      <Press size="sm" onClick={() => setAuthored(value => !value)}>{authored ? "Use default parts" : "Use custom parts"}</Press>
      <Press size="sm" onClick={() => setAppearance(value => value === "light" ? "dark" : "light")}>Toggle appearance</Press>
      <Press size="sm" onClick={held.connect}>Connect empty</Press>
      <Press size="sm" onClick={held.run}>Start work</Press>
      <Press size="sm" onClick={held.freeform}>Ask custom</Press>
      <Press size="sm" onClick={held.input}>Next input</Press>
      <Press size="sm" onClick={held.tools}>Show tools</Press>
      <Press size="sm" onClick={held.stream}>Stream text</Press>
      <Press size="sm" onClick={held.reconnect}>Reconnect</Press>
      <Press size="sm" onClick={held.compact}>Compact</Press>
      <Press size="sm" onClick={held.widgets}>Show widgets</Press>
      <Press size="sm" onClick={held.piTasks}>Show pi tasks</Press>
      <Press size="sm" onClick={held.clearWidgets}>Clear widgets</Press>
      <Press size="sm" onClick={() => setWorkers(value => !value)}>{workers ? "Hide workers" : "Show workers"}</Press>
      <Press size="sm" onClick={held.epoch}>New epoch</Press>
    </div>
    <SessionSurface client={held.client} session={held.session} context={workers ? { ...held.context, presentation: { ...held.context.presentation, relatedSessions: WORKERS } } : held.context} sessions={new Map([[held.session.id, held.session]])} presentation={authored ? custom : {}} />
  </main>
}
