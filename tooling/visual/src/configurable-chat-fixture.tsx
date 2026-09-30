import { PiConversationToolBody } from "../../../examples/ui/conversation-pi"
import { useEffect, useState } from "react"
import { DefaultConversationFooter, Press, type ConversationFooterProps, type ConversationPresentation } from "../../../packages/kit/src/index"
import { createFakeTendClient, type TendBoardStation, type TendBoardSession, type TendChatPort } from "../../../packages/protocol/src/client"
import type { RelatedSession } from "../../../packages/protocol/src/presentation"
import { SessionSurface } from "../../../packages/renderer/src/sessions/SessionSurface"

function CustomFooter(props: ConversationFooterProps) {
  return <div className="py-2 text-meta text-muted" data-custom-footer="">
    <p className="m-0">{props.modelValue ?? "Unknown model"} · {props.effort ?? "Unknown effort"} · {props.chips.map((chip) => `${chip.label} ${chip.value}`).join(" · ") || "No chips"}</p>
    <DefaultConversationFooter {...props} />
  </div>
}
const custom: ConversationPresentation = {
  ToolBody: PiConversationToolBody,
  Footer: CustomFooter,
  Activity: ({ status, word }) => <div role="status" className="py-1 text-meta text-muted">{status === "busy" ? `Custom ${word ?? "busy"} status` : "Custom working status"}</div>,
  InitialLoading: () => <div role="status" className="py-3 text-meta">Custom first connection…</div>,
}

const WORKERS: readonly RelatedSession[] = [
  { id: "w-linkage", parent: "configurable-fixture", sessionId: "w-linkage-session", title: "Linkage seam — org-mismatch rejection", state: "working", live: true, model: "claude-opus-5" },
  { id: "w-attribution", parent: "configurable-fixture", sessionId: null, title: "PL attribution cutover", state: "needs", live: true, model: "claude-opus-5" },
]

type FixtureItem = { role: string; parts: unknown[] }

/** The programs the fixture cycles through (`?program=<id>` picks one):
 *  every shipped mark, one custom program with its own and one without
 *  (`house-agent`, which wears the neutral glyph with its initial) — the
 *  faces Brian asked to see (2026-09-23). The model and effort are the
 *  glance's kept labels, as a resting conversation carries them, and the
 *  live program describes itself with the same ones. Two labels are the
 *  hard ones: pi's is Brian's own — a Kimi model on a regional endpoint,
 *  spelled the way pi spells a litellm route — and OpenCode's is a long
 *  model id, so the phone's line is seen to hold it. */
const FACES = [
  { program: "pi", programLabel: "Pi", model: "Kimi K3 US Modal (litellm)", thinkingLevel: "xhigh" },
  { program: "claude-code", programLabel: "Claude Code", model: "anthropic/Opus 5", thinkingLevel: "high" },
  { program: "codex", programLabel: "Codex", model: "openai/GPT-5.5", thinkingLevel: "medium" },
  { program: "opencode", programLabel: "OpenCode", model: "qwen/Qwen3-Coder-480B-A35B-Instruct-FP8", thinkingLevel: "high" },
  { program: "fake-agent", model: "fake/echo", thinkingLevel: "low" },
  { program: "acme-agent", programLabel: "Acme agent", programIcon: "M12 2 22 20H2z", model: "acme/relay-1", thinkingLevel: "max" },
  { program: "house-agent", programLabel: "House agent", model: "house/local-7b", thinkingLevel: "medium" },
] as const
const modelNameOf = (model: string) => model.slice(model.indexOf("/") + 1)
const FACE_QUERY = new URLSearchParams(window.location.search).get("program")
const FIRST_FACE = Math.max(0, FACES.findIndex((face) => face.program === FACE_QUERY))

/** Interactive, credential-free QA using the real controller and session host. */
export function ConfigurableChatFixture() {
  const [appearance, setAppearance] = useState("light")
  const [authored, setAuthored] = useState(false)
  const [workers, setWorkers] = useState(false)
  const [faceIndex, setFaceIndex] = useState(FIRST_FACE)
  const face = FACES[faceIndex]!
  const [, paint] = useState(0)
  useEffect(() => { document.documentElement.dataset.appearance = appearance }, [appearance])
  const [held] = useState(() => {
    const listeners = new Set<Parameters<TendChatPort["subscribe"]>[1]>()
    let subscriptions = 0, revision = 0, epoch = 1, draft = ""
    let status: "idle" | "running" = "idle"
    let busy: string | null = null
    let ready = false
    let pendingRequests: Array<Record<string, unknown>> = []
    const responses: Array<{ requestId: string; answer: unknown }> = []
    let widgets: Array<{ key: string; placement: "aboveEditor" | "belowEditor"; lines: string[] }> = []
    const items: Array<{ item: FixtureItem; cursor?: string }> = []
    /* The live program describes itself as the current face: the model and
       effort beside the trigger agree with the glance and with the switch
       note's destination. */
    const program = () => {
      const face = FACES[faceRef.current]!
      return {
        settings: [
          { id: "model", label: "Model", kind: "choice", value: face.model, options: [{ value: face.model, label: modelNameOf(face.model) }] },
          { id: "effort", label: "Thinking", kind: "choice", value: face.thinkingLevel, options: [...new Set(["low", "high", face.thinkingLevel])].map((value) => ({ value, label: value })) },
          { id: "compact", label: "Compact the context", kind: "action" },
        ],
        commands: [],
        chips: [],
      }
    }
    const state = () => ({ epoch, revision, status, busy, draft, items: [...items], widgets, pendingRequests, statusLine: "Extension status",
      chips: [{ id: "context", label: "context", value: "41.2k / 1m (4%)" }, { label: "cost", value: "$0.12" }],
      queue: [], modes: [{ id: "steer", label: "Steer" }, { id: "followUp", label: "After this turn", queued: true }], program: program(), exit: null })
    const publish = () => { revision++; for (const listener of listeners) listener.onLine({ kind: "snapshot", state: state() }); paint(value => value + 1) }
    const chat: TendChatPort = {
      subscribe: (_id, listener) => {
        listeners.add(listener); subscriptions++
        queueMicrotask(() => { if (!listeners.has(listener)) return; listener.onLine({ kind: "hello", epoch }); if (ready) listener.onLine({ kind: "snapshot", state: state() }); paint(value => value + 1) })
        return () => { listeners.delete(listener) }
      },
      draft: async (_id, value) => { draft = value; publish() },
      prompt: async (_id, input) => { items.push({ item: { role: "user", parts: [{ kind: "text", text: input.message }] }, cursor: `entry-${items.length}` }); publish() },
      transcript: async () => ({ ...state(), held: true }),
      configure: async () => {}, abort: async () => { status = "idle"; publish() },
      respond: async (_id, requestId, answer) => { responses.push({ requestId, answer }); pendingRequests = pendingRequests.filter(request => request.requestId !== requestId); publish() }, fork: async () => ({ cancelled: true, text: "" }),
      /* Every availability state the Provider menu draws (C8): the rows'
         sentences are the daemon's shape, invented here. */
      programs: async () => ({ currentProgram: FACES[faceRef.current]!.program, programs: [
        { id: "pi", label: "Pi", state: "ready", available: true },
        { id: "claude-code", label: "Claude Code", state: "installed", available: true },
        { id: "codex", label: "Codex", state: "signed-out", available: false, reason: "Codex is not signed in: run `codex login` in a terminal." },
        { id: "opencode", label: "OpenCode", state: "installed", available: true },
        { id: "fake-agent", label: "fake-agent", state: "ready", available: true },
        { id: "acme-agent", label: "Acme agent", icon: "M12 2 22 20H2z", state: "ready", available: true },
        { id: "house-agent", label: "House agent", state: "ready", available: true },
        { id: "custom", label: "Custom agent", state: "missing", available: false, reason: 'Custom agent is not installed: "custom-agent" is not on the launch PATH — install it where your shell finds it.' },
      ] }),
    }
    const faceRef = { current: FIRST_FACE }
    const session: TendBoardSession = { id: "configurable-fixture", displayName: "Configurable conversation", alive: true, machine: "local", terminal: "pi", mail: { revision: 0, count: 0 }, card: { station: null, agent: null }, conversation: { ...FACES[FIRST_FACE]!, status: "idle", revision: 1, epoch: 1, pendingRequests: 0 } }
    const station: TendBoardStation = { id: "fixture-owner", title: "Fixture owner", updatedRevision: 1, view: null, pendingVersion: null, draw: null, frame: null, sessions: [session] }
    const client = createFakeTendClient({ status: "ready", settings: { appearance: "light", stationsDirectory: "/tmp" }, snapshot: { revision: 1, stations: [station] } }, { chat })
    return { client, session, station, faceRef, subscriptions: () => subscriptions, responses: () => responses.length,
      connect() { ready = true; publish() },
      run() { ready = true; status = "running"; items.push({ item: { role: "agent", parts: [{ kind: "text", text: "The same conversation keeps its draft while its presentation changes." }] } }); publish() },
      freeform() { ready = true; pendingRequests = [{ requestId: `choice-${revision}`, kind: "select", title: "Choose scope", options: [{ value: "one", label: "One file" }], allowFreeform: true }]; publish() },
      input() { pendingRequests = [{ requestId: `input-${revision}`, kind: "text", title: "Review this input" }]; publish() },
      /* A provider's own requests (C7): a permissions request with its
         grants, and a URL elicitation whose address opens on the press. */
      permissions() { ready = true; pendingRequests = [
        { requestId: `grant-${revision}`, kind: "permission", title: "Grant more permissions", message: "Network access on\nWrite: /home/brian/work\n\nTo fetch the dependency index.\n\nIn /home/brian/work", options: [
          { value: "turn", label: "Allow for this turn" },
          { value: "session", label: "Allow for this session", description: "The program keeps these permissions for the rest of the session." },
          { value: "deny", label: "Deny" },
        ] },
        { requestId: `elicit-${revision}`, kind: "permission", title: "auth-server asks", message: "Sign in to continue.\n\nhttps://auth.example.test/device?code=ABCD", open: "https://auth.example.test/device?code=ABCD", options: [
          { value: "accept", label: "I've completed it", description: "Tell the server the page is done." },
          { value: "decline", label: "Decline" },
        ] },
      ]; publish() },
      /* A group of questions answered each on its own: a choice, a pick of
         several, and a masked secret whose sign-in page opens on the press —
         the rows and presses a finger answers on the phone (375 px). */
      groupAsk() { ready = true; pendingRequests = [
        { requestId: `group-${revision}`, kind: "questions", title: "Before I start", questions: [
          { id: "scope", kind: "select", title: "Which scope?", options: [{ value: "dashboard", label: "Dashboard only" }, { value: "shared", label: "Shared with the notifications worker" }] },
          { id: "lanes", kind: "select", title: "Which lanes?", multiple: true, options: [{ value: "ui", label: "UI" }, { value: "daemon", label: "Daemon" }] },
          { id: "code", kind: "secret", title: "Paste the sign-in code", open: "https://auth.example.test/device?code=ABCD" },
        ] },
      ]; publish() },
      /* What a program switch leaves on the transcript (C1): Tend's own line.
         The conversation has already switched: the note runs from the
         program before the current one to the current one, so its
         destination is what the trigger wears. */
      switched() {
        ready = true
        const from = FACES[(faceRef.current + FACES.length - 1) % FACES.length]!
        const to = FACES[faceRef.current]!
        const name = (of: typeof from) => ("programLabel" in of ? of.programLabel : of.program)
        const caveats = "The earlier history is long: the most recent part rides inline and all of it is in /state/conversations/fixture/tend-history.md. 1 image is carried as a description only."
        items.push({ item: { role: "note", parts: [{ kind: "note", note: "system", text: `Switched from ${name(from)} to ${name(to)}. ${name(to)} gets this conversation's earlier history with your next message. ${caveats}`, switched: {
          from: { program: from.program, label: name(from), ...("programIcon" in from ? { icon: from.programIcon } : {}), /* The label as the daemon keeps it — the route stays on the wire;
             the renderer shortens it. */
          model: from.model, effort: from.thinkingLevel },
          to: { program: to.program, label: name(to), ...("programIcon" in to ? { icon: to.programIcon } : {}) },
          caveats,
        } }] } })
        publish()
      },
      tools() { ready = true; status = "running"; items.push(
        { item: { role: "agent", parts: [{ kind: "tool", callId: "edit-fixture", name: "edit", input: { path: "example.ts", oldText: "const value = 1", newText: "const value = 2" }, state: "running" }] } },
        { item: { role: "tool", parts: [{ kind: "tool", callId: "edit-fixture", name: "edit", state: "done", output: "Edited example.ts" }] } },
        { item: { role: "agent", parts: [{ kind: "tool", callId: "unknown-fixture", name: "thread_read", input: { path: "/skills/example/SKILL.md", nested: { count: 4 } }, state: "running" }] } },
        { item: { role: "tool", parts: [{ kind: "tool", callId: "unknown-fixture", name: "thread_read", state: "failed", output: "Literal failed result" }] } },
      ); publish() },
      stream() { revision++; for (const listener of listeners) listener.onLine({ kind: "progress", revision, event: { kind: "delta", delta: { part: 0, op: "append", text: "Live text through the selected presentation. " } } }) },
      reconnect() { for (const listener of listeners) listener.onClosed() },
      compact() { busy = "compacting"; publish() },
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
      choose(index: number) { faceRef.current = index; if (ready) publish() },
      epoch() { epoch++; widgets = []; for (const listener of listeners) listener.onLine({ kind: "hello", epoch }); publish() },
    }
  })
  /* The conversation's glance wears the chosen program; a worker child on
     the snapshot wears the next one, so a card shows the mark too. */
  const session: TendBoardSession = { ...held.session, conversation: { ...held.session.conversation!, ...face } }
  const next = FACES[(faceIndex + 1) % FACES.length]!
  const child: TendBoardSession = { id: "w-linkage-session", displayName: "Linkage seam — org-mismatch rejection", subtitle: "Ranked separately", alive: true, machine: "local", terminal: "pi", parentId: session.id, createdAt: new Date(Date.now() - 14 * 60_000).toISOString(), mail: { revision: 0, count: 0 }, card: { station: null, agent: null }, conversation: { ...next, status: "running", revision: 1, epoch: 1, pendingRequests: 0, statusLine: "ranking by project now" } }
  return <main className="mx-auto flex h-dvh max-w-[960px] flex-col bg-paper text-ink">
    <div className="flex flex-wrap gap-2 border-b border-line p-3 text-meta">
      <span className="w-full">Composition QA · subscriptions {held.subscriptions()} · responses {held.responses()}</span>
      <Press size="sm" onClick={() => setAuthored(value => !value)}>{authored ? "Use default parts" : "Use custom parts"}</Press>
      <Press size="sm" onClick={() => setAppearance(value => value === "light" ? "dark" : "light")}>Toggle appearance</Press>
      <Press size="sm" onClick={held.connect}>Connect empty</Press>
      <Press size="sm" onClick={held.run}>Start work</Press>
      <Press size="sm" onClick={held.freeform}>Ask custom</Press>
      <Press size="sm" onClick={held.input}>Next input</Press>
      <Press size="sm" onClick={held.permissions}>Provider requests</Press>
      <Press size="sm" onClick={held.groupAsk}>Group ask</Press>
      <Press size="sm" onClick={held.switched}>Switch note</Press>
      <Press size="sm" onClick={held.tools}>Show tools</Press>
      <Press size="sm" onClick={held.stream}>Stream text</Press>
      <Press size="sm" onClick={held.reconnect}>Reconnect</Press>
      <Press size="sm" onClick={held.compact}>Compact</Press>
      <Press size="sm" onClick={held.widgets}>Show widgets</Press>
      <Press size="sm" onClick={held.piTasks}>Show pi tasks</Press>
      <Press size="sm" onClick={held.clearWidgets}>Clear widgets</Press>
      <Press size="sm" onClick={() => setWorkers(value => !value)}>{workers ? "Hide workers" : "Show workers"}</Press>
      <Press size="sm" onClick={held.epoch}>New epoch</Press>
      <Press size="sm" onClick={() => { const index = (faceIndex + 1) % FACES.length; setFaceIndex(index); held.choose(index) }}>Next program</Press>
    </div>
    <SessionSurface client={held.client} session={session} station={workers ? { ...held.station, presentation: { ...held.station.presentation, relatedSessions: WORKERS } } : held.station} sessions={new Map([[session.id, session], [child.id, child]])} presentation={authored ? custom : {}} />
  </main>
}
