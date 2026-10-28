import { ConversationToolBody } from "../../../examples/stations/brian/stations/workers/conversation-tools"
import { useEffect, useState } from "react"
import { CodeModeTool, DefaultConversationFooter, Press, type ConversationFooterProps, type ConversationPresentation } from "../../../packages/kit/src/index"
import { createFakeTendClient, type TendBoardStation, type TendBoardSession, type TendChatPort } from "../../../packages/protocol/src/client"
import type { RelatedSession } from "../../../packages/protocol/src/presentation"
import { SessionSurface } from "../../../packages/renderer/src/sessions/SessionSurface"
import { piTransport } from "../../../packages/tend/src/pi-transport"

const CODE = [
  'const evidence = await Promise.allSettled([',
  '  tools.read_log({ service: "api" }),',
  '  tools.read_notes({ topic: "retry" })',
  ']);',
  '',
  'const facts = evidence.flatMap(result =>',
  '  result.status === "fulfilled" ? result.value : []',
  ');',
  '',
  'const compared = facts.map(fact => ({',
  '  source: fact.source,',
  '  summary: fact.summary',
  '}));',
  '',
  'text(compared);',
].join("\n")

const LONG_LINE_CODE = [
  'const issues = await tools.linear_search({ query: "retry after failure in the delivery ladder", team: "TEN", states: ["Todo", "In Progress", "In Review"], limit: 25 });',
  'const open = issues.filter(issue => issue.state !== "Done");',
  'text(`Two rows differ:\\n\\`\\`\\`\\n${open.map(issue => issue.id).join(" | ")}\\n\\`\\`\\`\\nThe rest agree.`);',
].join("\n")
const MCP_OUTPUT = JSON.stringify({ content: [{ type: "text", text: JSON.stringify({ id: "TEN-412", title: "Retry after failure in the delivery ladder", state: "In Review", assignee: { name: "Brian Meier" }, labels: ["delivery", "retry"], estimate: 2 }, null, 2) }] })
const LONG_OUTPUT = Array.from({ length: 30 }, (_, index) => `worker-${String(index + 1).padStart(2, "0")}  settled  ${(index * 7) % 60}m ago`).join("\n")
const GALLERY = [
  { id: "cm-one", code: "text(await tools.linear_get_issue({ id: \"TEN-412\" }));", output: `Script completed\nWall time 0.4 seconds\nOutput:\n${MCP_OUTPUT}`, isError: false },
  { id: "cm-fenced", code: LONG_LINE_CODE, output: "Script completed\nWall time 1.2 seconds\nOutput:\nTwo rows differ:\n```\nTEN-412 | TEN-415\n```\nThe rest agree.", isError: false },
  { id: "cm-long", code: "const rows = await tools.workers_inspect({});\ntext(rows.map(row => `${row.id}  ${row.state}  ${row.age}`).join(\"\\n\"));", output: `Script completed\nWall time 0.2 seconds\nOutput:\n${LONG_OUTPUT}`, isError: false },
  { id: "cm-failed", code: "const log = await tools.read_log({ service: \"api\" });\ntext(log.lines.length);", output: "Script failed\nWall time 0.1 seconds\nError: tools.read_log is not a function", isError: true },
] as const

function CustomFooter(props: ConversationFooterProps) {
  return <div className="py-2 text-meta text-muted" data-custom-footer="">
    <p className="m-0">{props.modelValue ?? "Unknown model"} · {props.effort ?? "Unknown effort"} · {props.chips.map((chip) => `${chip.label} ${chip.value}`).join(" · ") || "No chips"}</p>
    <DefaultConversationFooter {...props} />
  </div>
}
const custom: ConversationPresentation = {
  Tool: CodeModeTool,
  ToolBody: ConversationToolBody,
  Footer: CustomFooter,
  Activity: ({ status, word }) => <div role="status" className="py-1 text-meta text-muted">{status === "busy" ? `Custom ${word ?? "busy"} status` : "Custom working status"}</div>,
  InitialLoading: () => <div role="status" className="py-3 text-meta">Custom first connection…</div>,
}

const WORKERS: readonly RelatedSession[] = [
  { id: "w-linkage", parent: "configurable-fixture", sessionId: "w-linkage-session", title: "Linkage seam — org-mismatch rejection", state: "working", live: true, model: "claude-opus-5" },
  { id: "w-attribution", parent: "configurable-fixture", sessionId: null, title: "PL attribution cutover", state: "needs", live: true, model: "claude-opus-5" },
]

type FixtureItem = { role: string; parts: unknown[] }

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

export function ConfigurableChatFixture() {
  const [appearance, setAppearance] = useState("light")
  const [authored, setAuthored] = useState(false)
  const [workers, setWorkers] = useState(false)
  const [lent, setLent] = useState(false)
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
    const transport = piTransport()
    let memo: unknown = transport.memo0
    let sourceLength = 0
    const codeCall = (code: string) => ({ type: "toolCall", id: "codemode-fixture", name: "codemode", arguments: { code } })
    const piFrame = (frame: unknown) => {
      const decoded = transport.decode(frame, memo)
      memo = decoded.memo
      for (const event of decoded.events) {
        if (event.kind !== "delta" && event.kind !== "item" && event.kind !== "status") continue
        if (event.kind === "item") items.push({ item: { role: event.item.role, parts: [...event.item.parts] } })
        revision++
        for (const listener of listeners) listener.onLine({ kind: "progress", revision, event })
      }
    }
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
      queue: [], deliveries: ["queue", "steer"], program: program(), exit: null })
    const publish = () => { revision++; for (const listener of listeners) listener.onLine({ kind: "snapshot", state: state() }); paint(value => value + 1) }
    const chat: TendChatPort = {
      subscribe: (_id, listener) => {
        listeners.add(listener); subscriptions++
        queueMicrotask(() => { if (!listeners.has(listener)) return; listener.onLine({ kind: "hello", epoch }); if (ready) listener.onLine({ kind: "snapshot", state: state() }); paint(value => value + 1) })
        return () => { listeners.delete(listener) }
      },
      draft: async (_id, value) => { draft = value; publish() },
      prompt: async (_id, input) => { items.push({ item: { role: "user", parts: [{ kind: "text", text: input.message }] }, cursor: `entry-${items.length}` }); publish(); return { turn: "started" } },
      transcript: async () => ({ ...state(), held: true }),
      configure: async () => {}, abort: async () => { status = "idle"; publish() }, withdraw: async () => ({ withdrawn: [] }), recall: async () => { status = "idle"; publish(); return { stopping: true, withdrawn: [] } }, steer: async () => {},
      respond: async (_id, requestId, answer) => { responses.push({ requestId, answer }); pendingRequests = pendingRequests.filter(request => request.requestId !== requestId); publish() }, fork: async () => { throw new Error("Fork is unavailable in this fixture.") },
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
    const session: TendBoardSession = { id: "configurable-fixture", callsign: "called-configurable-fixture", identityRevision: 0, displayName: "Configurable conversation", alive: true, machine: "local", terminal: "pi", mail: { revision: 0, count: 0 }, card: { station: null, agent: null }, conversation: { ...FACES[FIRST_FACE]!, status: "idle", revision: 1, epoch: 1, pendingRequests: 0, asks: { waiting: 0, open: 0 } } }
    const station: TendBoardStation = { id: "fixture-owner", title: "Fixture owner", updatedRevision: 1, view: null, draw: null, frame: null, sessions: [session] }
    const client = createFakeTendClient({ status: "ready", settings: { appearance: "light", stationsDirectory: "/tmp" }, snapshot: { revision: 1, stations: [station] } }, { chat })
    return { client, session, station, faceRef, subscriptions: () => subscriptions, responses: () => responses.length,
      connect() { ready = true; publish() },
      run() { ready = true; status = "running"; items.push({ item: { role: "agent", parts: [{ kind: "text", text: "The same conversation keeps its draft while its presentation changes." }] } }); publish() },
      freeform() { ready = true; pendingRequests = [{ requestId: `choice-${revision}`, kind: "select", title: "Choose scope", options: [{ value: "one", label: "One file" }], allowFreeform: true }]; publish() },
      input() { pendingRequests = [{ requestId: `input-${revision}`, kind: "text", title: "Review this input" }]; publish() },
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
      groupAsk() { ready = true; pendingRequests = [
        { requestId: `group-${revision}`, kind: "questions", title: "Before I start", questions: [
          { id: "scope", kind: "select", title: "Which scope?", options: [{ value: "dashboard", label: "Dashboard only" }, { value: "shared", label: "Shared with the notifications worker" }] },
          { id: "lanes", kind: "select", title: "Which lanes?", multiple: true, options: [{ value: "ui", label: "UI" }, { value: "daemon", label: "Daemon" }] },
          { id: "code", kind: "secret", title: "Paste the sign-in code", open: "https://auth.example.test/device?code=ABCD" },
        ] },
      ]; publish() },
      switched() {
        ready = true
        const from = FACES[(faceRef.current + FACES.length - 1) % FACES.length]!
        const to = FACES[faceRef.current]!
        const name = (of: typeof from) => ("programLabel" in of ? of.programLabel : of.program)
        const caveats = "The earlier history is long: the most recent part rides inline and all of it is in /state/conversations/fixture/tend-history.md. 1 image is carried as a description only."
        items.push({ item: { role: "note", parts: [{ kind: "note", note: "system", text: `Switched from ${name(from)} to ${name(to)}. ${name(to)} gets this conversation's earlier history with your next message. ${caveats}`, switched: {
          from: { program: from.program, label: name(from), ...("programIcon" in from ? { icon: from.programIcon } : {}),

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
      skills() { ready = true; items.push(
        { item: { role: "agent", parts: [{ kind: "text", text: "I'll read the review skill before checking this change." }, { kind: "tool", callId: "skill-fixture", name: "read", input: { path: "/work/skills/review/SKILL.md" }, state: "running" }] } },
        { item: { role: "tool", parts: [{ kind: "tool", callId: "skill-fixture", name: "read", state: "done", output: "Review instructions: inspect the change and verify its behavior." }] } },
        { item: { role: "agent", parts: [{ kind: "tool", callId: "skill-running", name: "read", input: { path: "/work/skills/verify-tend/SKILL.md" }, state: "running" }] } },
        { item: { role: "agent", parts: [{ kind: "tool", callId: "skill-failed", name: "Read", input: { file_path: "/work/skills/unavailable/SKILL.md" }, state: "running" }] } },
        { item: { role: "tool", parts: [{ kind: "tool", callId: "skill-failed", name: "Read", state: "failed", output: "The skill file could not be read." }] } },
      ); publish() },
      stream() { revision++; for (const listener of listeners) listener.onLine({ kind: "progress", revision, event: { kind: "delta", delta: { part: 0, op: "append", text: "Live text through the selected presentation. " } } }) },
      codemode() {
        ready = true; status = "running"; items.length = 0; sourceLength = 80; memo = transport.memo0
        items.push({ item: { role: "user", parts: [{ kind: "text", text: "Compare the two sources and check where they disagree." }] } })
        publish()
        piFrame({ type: "message_start", message: { role: "assistant" } })
        piFrame({ type: "message_update", assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "I’m gathering both sources before comparing them." } })
        piFrame({ type: "message_update", assistantMessageEvent: { type: "toolcall_start", contentIndex: 1, partial: { content: [{ type: "text", text: "I’m gathering both sources before comparing them." }, codeCall(CODE.slice(0, sourceLength))] } } })
      },
      nextCode() {
        sourceLength = Math.min(CODE.length, sourceLength + 100)
        piFrame({ type: "message_update", assistantMessageEvent: { type: "toolcall_delta", contentIndex: 1, delta: "", partial: { content: [{ type: "text", text: "I’m gathering both sources before comparing them." }, codeCall(CODE.slice(0, sourceLength))] } } })
      },
      runCode() {
        piFrame({ type: "message_update", assistantMessageEvent: { type: "toolcall_end", contentIndex: 1, toolCall: codeCall(CODE) } })
        piFrame({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "I’m gathering both sources before comparing them." }, codeCall(CODE)] } })
        piFrame({ type: "tool_execution_start", toolCallId: "codemode-fixture", toolName: "codemode", args: { code: CODE } })
        piFrame({ type: "tool_execution_update", toolCallId: "codemode-fixture", partialResult: { content: [{ type: "text", text: "Reading both sources…" }] } })
      },
      finishCode() {
        const result = { content: [{ type: "text", text: "Both sources agree: the retry was recorded after the failure." }], details: { calls: [{ name: "read_log", status: "ok" }, { name: "read_notes", status: "ok" }] } }
        piFrame({ type: "tool_execution_end", toolCallId: "codemode-fixture", toolName: "codemode", result, isError: false })
        piFrame({ type: "message_end", message: { role: "toolResult", toolCallId: "codemode-fixture", toolName: "codemode", ...result, isError: false } })
        status = "idle"; publish()
      },
      gallery() {
        ready = true; status = "running"; items.length = 0; memo = transport.memo0
        items.push({ item: { role: "user", parts: [{ kind: "text", text: "Show every codemode shape." }] } })
        publish()
        const calls = [...GALLERY.map(call => ({ type: "toolCall", id: call.id, name: "codemode", arguments: { code: call.code } })), { type: "toolCall", id: "cm-running", name: "codemode", arguments: { code: CODE } }]
        piFrame({ type: "message_start", message: { role: "assistant" } })
        piFrame({ type: "message_end", message: { role: "assistant", content: calls } })
        for (const call of GALLERY) {
          const result = { content: [{ type: "text", text: call.output }], details: { calls: 1 } }
          piFrame({ type: "tool_execution_start", toolCallId: call.id, toolName: "codemode", args: { code: call.code } })
          piFrame({ type: "tool_execution_end", toolCallId: call.id, toolName: "codemode", result, isError: call.isError })
          piFrame({ type: "message_end", message: { role: "toolResult", toolCallId: call.id, toolName: "codemode", ...result, isError: call.isError } })
        }
        piFrame({ type: "tool_execution_start", toolCallId: "cm-running", toolName: "codemode", args: { code: CODE } })
        piFrame({ type: "tool_execution_update", toolCallId: "cm-running", partialResult: { content: [{ type: "text", text: "Reading both sources…" }] } })
        publish()
      },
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
  const session: TendBoardSession = { ...held.session, conversation: { ...held.session.conversation!, ...face } }
  const next = FACES[(faceIndex + 1) % FACES.length]!
  const child: TendBoardSession = { id: "w-linkage-session", callsign: "called-w-linkage-session", identityRevision: 0, displayName: "Linkage seam — org-mismatch rejection", subtitle: "Ranked separately", alive: true, machine: "local", terminal: "pi", parentId: session.id, createdAt: new Date(Date.now() - 14 * 60_000).toISOString(), mail: { revision: 0, count: 0 }, card: { station: null, agent: null }, conversation: { ...next, status: "running", revision: 1, epoch: 1, pendingRequests: 0, asks: { waiting: 0, open: 0 }, statusLine: "ranking by project now" } }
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
      <Press size="sm" onClick={held.skills}>Read skills</Press>
      <Press size="sm" onClick={held.stream}>Stream text</Press>
      <Press size="sm" onClick={() => { setAuthored(true); held.codemode() }}>Write codemode</Press>
      <Press size="sm" onClick={held.nextCode}>Next code chunk</Press>
      <Press size="sm" onClick={held.runCode}>Run codemode</Press>
      <Press size="sm" onClick={held.finishCode}>Finish codemode</Press>
      <Press size="sm" onClick={() => { setAuthored(true); held.gallery() }}>Codemode gallery</Press>
      <Press size="sm" onClick={held.reconnect}>Reconnect</Press>
      <Press size="sm" onClick={held.compact}>Compact</Press>
      <Press size="sm" onClick={held.widgets}>Show widgets</Press>
      <Press size="sm" onClick={held.piTasks}>Show pi tasks</Press>
      <Press size="sm" onClick={held.clearWidgets}>Clear widgets</Press>
      <Press size="sm" onClick={() => setWorkers(value => !value)}>{workers ? "Hide workers" : "Show workers"}</Press>
      <Press size="sm" onClick={() => setLent(value => !value)}>{lent ? "Take the head back" : "Lend a head"}</Press>
      <Press size="sm" onClick={held.epoch}>New epoch</Press>
      <Press size="sm" onClick={() => { const index = (faceIndex + 1) % FACES.length; setFaceIndex(index); held.choose(index) }}>Next program</Press>
    </div>
    <SessionSurface client={held.client} session={session} station={workers ? { ...held.station, presentation: { ...held.station.presentation, relatedSessions: WORKERS } } : held.station} sessions={new Map([[session.id, session], [child.id, child]])} presentation={authored ? custom : {}} {...(lent ? { head: <div data-fixture-head="" className="grid gap-2 px-[18px] py-4 text-note"><strong>Next · answer 1 thread</strong><span className="border-b border-line pb-3 text-muted">CI green · Review changes requested · Merge auto merge off</span></div> } : {})} />
  </main>
}
