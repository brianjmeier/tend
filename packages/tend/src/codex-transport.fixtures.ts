/**
 * Codex app-server frames, WRITTEN FROM THE PROTOCOL'S SOURCES — not
 * recorded. No `codex` binary was on the path of the machine this adapter
 * was written on, so every shape here is taken from the Rust types that
 * define the wire (`codex-rs/app-server-protocol/src/protocol/{common,
 * v2/*}.rs`, the JSON-RPC envelope in `src/rpc.rs`, the rollout line in
 * `codex-rs/history/src/{lib,rollout_payload}.rs`, the file name in
 * `codex-rs/rollout/src/rollout_file_name.rs`, all on `openai/codex` main
 * as of 2026-09-16) and their serde attributes: camelCase fields, `type`-
 * tagged items and user inputs, kebab-case approval policies, snake_case
 * rollout payloads. What a recording would settle that these cannot — the
 * exact `Thread` fields a build fills, how `thread/start` and
 * `thread/started` order against each other, whether `turn/start` queues
 * or refuses mid-turn — is listed in `docs/agents/codex.md` as the first
 * thing AG-02 owes. Where a tape holds a line TEND wrote, it is marked.
 *
 * `CODEX_TAPE` — one session as `codex()` drives it: a describe
 * (initialize, config/read — whose answer's decode sends thread/start —
 * and model/list), a prompt with a reasoning item
 * and a streamed agent message, a command behind an approval that was
 * accepted, an effort configured and a model refused, an interrupted turn,
 * a manual compaction. The ids Tend's requests carry are the driver's
 * (`tend-cmd-<n>#<step>`).
 */

const THREAD = "thr_0196c0a0-1a2b-7c3d-8e4f-000000000001"
const HOME = "/work/state/codex"
const ROLLOUT = `${HOME}/sessions/2026/09/16/rollout-2026-09-16T15-02-11-${THREAD}.jsonl`

const thread = (status: Record<string, unknown>): Record<string, unknown> => ({
  id: THREAD, sessionId: THREAD, forkedFromId: null, parentThreadId: null, preview: "", ephemeral: false, projectId: null, historyMode: "legacy",
  modelProvider: "openai", model: "gpt-5.3-codex", reasoningEffort: "medium", createdAt: 1789570931, updatedAt: 1789570931, recencyAt: null,
  status, path: ROLLOUT, cwd: "/work/app", cliVersion: "0.60.0", originator: null, source: "vscode", canAcceptDirectInput: null, threadSource: null,
  agentNickname: null, agentRole: null, gitInfo: null, name: null, daybreakEnabled: null, turns: [],
})
const threadAnswer = (): Record<string, unknown> => ({
  thread: thread({ type: "idle" }), model: "gpt-5.3-codex", modelProvider: "openai", serviceTier: null, disabledPluginIds: [], cwd: "/work/app",
  runtimeWorkspaceRoots: [], instructionSources: [], approvalPolicy: "on-request", approvalsReviewer: "user", sandbox: { type: "workspaceWrite", writableRoots: [], networkAccess: false },
  activePermissionProfile: null, reasoningEffort: "medium", multiAgentMode: "disabled",
})
const turn = (id: string, status: string, extra: Record<string, unknown> = {}): Record<string, unknown> =>
  ({ id, items: [], itemsView: "complete", status, error: null, startedAt: null, completedAt: null, durationMs: null, ...extra })
const usage = (last: number, window = 258_000): Record<string, unknown> => ({
  threadId: THREAD, turnId: "turn_1", tokenUsage: {
    total: { totalTokens: last * 3, inputTokens: last * 2, cachedInputTokens: 0, cacheWriteInputTokens: 0, outputTokens: last, reasoningOutputTokens: 0 },
    last: { totalTokens: last, inputTokens: last - 100, cachedInputTokens: 0, cacheWriteInputTokens: 0, outputTokens: 100, reasoningOutputTokens: 20 },
    modelContextWindow: window,
  },
})

export const CODEX_MODELS: readonly Record<string, unknown>[] = [
  { id: "gpt-5.3-codex", model: "gpt-5.3-codex", upgrade: null, upgradeInfo: null, availabilityNux: null, displayName: "gpt-5.3-codex", description: "Latest frontier agentic coding model.", modelSpecialty: null, hidden: false,
    supportedReasoningEfforts: [{ reasoningEffort: "low", description: "Fast" }, { reasoningEffort: "medium", description: "Balanced" }, { reasoningEffort: "high", description: "Deep" }, { reasoningEffort: "xhigh", description: "Deepest" }],
    defaultReasoningEffort: "medium", inputModalities: ["text", "image"], supportsPersonality: false, multiAgentVersion: null, additionalSpeedTiers: [], serviceTiers: [], defaultServiceTier: null, availableAccessPrograms: null, isDefault: true },
  { id: "gpt-5.3-codex-spark", model: "gpt-5.3-codex-spark", upgrade: null, upgradeInfo: null, availabilityNux: null, displayName: "gpt-5.3-codex-spark", description: "Fast, for quick edits.", modelSpecialty: null, hidden: false,
    supportedReasoningEfforts: [{ reasoningEffort: "low", description: "Fast" }, { reasoningEffort: "medium", description: "Balanced" }], defaultReasoningEffort: "low", inputModalities: ["text"], supportsPersonality: false, multiAgentVersion: null, additionalSpeedTiers: [], serviceTiers: [], defaultServiceTier: null, availableAccessPrograms: null, isDefault: false },
  { id: "gpt-5.3-codex-hidden", model: "gpt-5.3-codex-hidden", upgrade: null, upgradeInfo: null, availabilityNux: null, displayName: "hidden", description: "", modelSpecialty: null, hidden: true, supportedReasoningEfforts: [], defaultReasoningEffort: "low", inputModalities: ["text"], supportsPersonality: false, multiAgentVersion: null, additionalSpeedTiers: [], serviceTiers: [], defaultServiceTier: null, availableAccessPrograms: null, isDefault: false },
]

export const CODEX_TAPE: readonly Record<string, unknown>[] = [
  /* describe: tend-cmd-1 — initialize, config/read (TEND WROTE, on its answer: tend-cmd-1#thread, thread/start), model/list */
  { id: "tend-cmd-1#initialize", result: { userAgent: "codex_cli_rs/0.60.0 (Ubuntu 24.04.0; x86_64) tend", codexHome: HOME, platformFamily: "unix", platformOs: "linux" } },
  { id: "tend-cmd-1#config", result: { config: { model: null, developer_instructions: null }, origins: {} } },
  { method: "thread/started", params: { thread: thread({ type: "idle" }) } },
  { id: "tend-cmd-1#thread", result: threadAnswer() },
  { id: "tend-cmd-1#describe", result: { data: CODEX_MODELS, nextCursor: null } },
  /* prompt: tend-cmd-2 — "What is the secret word?" */
  { id: "tend-cmd-2#prompt", result: { turn: turn("turn_1", "inProgress") } },
  { method: "turn/started", params: { threadId: THREAD, turn: turn("turn_1", "inProgress") } },
  { method: "item/started", params: { item: { type: "userMessage", id: "item_1", clientId: null, content: [{ type: "text", text: "What is the secret word?", textElements: [] }] }, threadId: THREAD, turnId: "turn_1", startedAtMs: 1789570940000 } },
  { method: "item/completed", params: { item: { type: "userMessage", id: "item_1", clientId: null, content: [{ type: "text", text: "What is the secret word?", textElements: [] }] }, threadId: THREAD, turnId: "turn_1", completedAtMs: 1789570940000 } },
  { method: "item/started", params: { item: { type: "reasoning", id: "item_2", summary: [], content: [] }, threadId: THREAD, turnId: "turn_1", startedAtMs: 1789570941000 } },
  { method: "item/reasoning/summaryPartAdded", params: { threadId: THREAD, turnId: "turn_1", itemId: "item_2", summaryIndex: 0 } },
  { method: "item/reasoning/summaryTextDelta", params: { threadId: THREAD, turnId: "turn_1", itemId: "item_2", delta: "**Recalling", summaryIndex: 0 } },
  { method: "item/reasoning/summaryTextDelta", params: { threadId: THREAD, turnId: "turn_1", itemId: "item_2", delta: " the word**", summaryIndex: 0 } },
  { method: "item/completed", params: { item: { type: "reasoning", id: "item_2", summary: ["**Recalling the word**"], content: [] }, threadId: THREAD, turnId: "turn_1", completedAtMs: 1789570942000 } },
  { method: "item/started", params: { item: { type: "agentMessage", id: "item_3", text: "", phase: null, memoryCitation: null, delivery: null, questions: null }, threadId: THREAD, turnId: "turn_1", startedAtMs: 1789570943000 } },
  { method: "item/agentMessage/delta", params: { threadId: THREAD, turnId: "turn_1", itemId: "item_3", delta: "mar" } },
  { method: "item/agentMessage/delta", params: { threadId: THREAD, turnId: "turn_1", itemId: "item_3", delta: "malade" } },
  { method: "item/completed", params: { item: { type: "agentMessage", id: "item_3", text: "marmalade", phase: "final_answer", memoryCitation: null, delivery: null, questions: null }, threadId: THREAD, turnId: "turn_1", completedAtMs: 1789570944000 } },
  { method: "thread/tokenUsage/updated", params: usage(5_200) },
  { method: "turn/completed", params: { threadId: THREAD, turn: turn("turn_1", "completed") } },
  /* describe at the settle: tend-cmd-3 — only the model list now */
  { id: "tend-cmd-3#describe", result: { data: CODEX_MODELS, nextCursor: null } },
  /* prompt: tend-cmd-4 — a command behind an approval, accepted */
  { id: "tend-cmd-4#prompt", result: { turn: turn("turn_2", "inProgress") } },
  { method: "turn/started", params: { threadId: THREAD, turn: turn("turn_2", "inProgress") } },
  { method: "item/started", params: { item: { type: "userMessage", id: "item_4", clientId: null, content: [{ type: "text", text: "print hello", textElements: [] }] }, threadId: THREAD, turnId: "turn_2", startedAtMs: 1789570950000 } },
  { method: "item/completed", params: { item: { type: "userMessage", id: "item_4", clientId: null, content: [{ type: "text", text: "print hello", textElements: [] }] }, threadId: THREAD, turnId: "turn_2", completedAtMs: 1789570950000 } },
  { method: "item/started", params: { item: { type: "commandExecution", id: "item_5", pluginId: null, scriptPath: null, command: "printf hello", cwd: "/work/app", processId: null, source: "agent", status: "inProgress", commandActions: [], aggregatedOutput: null, exitCode: null, durationMs: null }, threadId: THREAD, turnId: "turn_2", startedAtMs: 1789570951000 } },
  { id: 7, method: "item/commandExecution/requestApproval", params: { kind: "command", threadId: THREAD, turnId: "turn_2", itemId: "item_5", startedAtMs: 1789570951000, approvalId: null, environmentId: null, reason: "The sandbox does not allow this write.", networkApprovalContext: null, command: "printf hello", cwd: "/work/app", commandActions: [], additionalPermissions: null, proposedExecpolicyAmendment: null, proposedNetworkPolicyAmendments: null, availableDecisions: ["accept", "acceptForSession", "decline", "cancel"] } },
  /* TEND WROTE: { id: 7, result: { decision: "accept" } } and its proof, tend-cmd-5#respond */
  { id: "tend-cmd-5#respond", result: { thread: thread({ type: "active", activeFlags: [] }) } },
  { method: "serverRequest/resolved", params: { threadId: THREAD, requestId: 7 } },
  { method: "item/commandExecution/outputDelta", params: { threadId: THREAD, turnId: "turn_2", itemId: "item_5", delta: "hello" } },
  { method: "item/completed", params: { item: { type: "commandExecution", id: "item_5", pluginId: null, scriptPath: null, command: "printf hello", cwd: "/work/app", processId: null, source: "agent", status: "completed", commandActions: [], aggregatedOutput: "hello", exitCode: 0, durationMs: 12 }, threadId: THREAD, turnId: "turn_2", completedAtMs: 1789570953000 } },
  { method: "item/started", params: { item: { type: "agentMessage", id: "item_6", text: "", phase: null, memoryCitation: null, delivery: null, questions: null }, threadId: THREAD, turnId: "turn_2", startedAtMs: 1789570954000 } },
  { method: "item/agentMessage/delta", params: { threadId: THREAD, turnId: "turn_2", itemId: "item_6", delta: "Printed hello." } },
  { method: "item/completed", params: { item: { type: "agentMessage", id: "item_6", text: "Printed hello.", phase: "final_answer", memoryCitation: null, delivery: null, questions: null }, threadId: THREAD, turnId: "turn_2", completedAtMs: 1789570955000 } },
  { method: "thread/tokenUsage/updated", params: { ...usage(6_100), turnId: "turn_2" } },
  { method: "turn/completed", params: { threadId: THREAD, turn: turn("turn_2", "completed") } },
  /* configure: tend-cmd-6 sets effort high (proven by the thread read), tend-cmd-7 asked for a model the list lacks (refused by the adapter, nothing written) */
  { id: "tend-cmd-6#configure#effort=high", result: { thread: thread({ type: "idle" }) } },
  /* prompt: tend-cmd-8 — a turn that is interrupted (tend-cmd-9#abort) */
  { id: "tend-cmd-8#prompt", result: { turn: turn("turn_3", "inProgress") } },
  { method: "turn/started", params: { threadId: THREAD, turn: turn("turn_3", "inProgress") } },
  { method: "item/started", params: { item: { type: "userMessage", id: "item_7", clientId: null, content: [{ type: "text", text: "count forever", textElements: [] }] }, threadId: THREAD, turnId: "turn_3", startedAtMs: 1789570960000 } },
  { method: "item/completed", params: { item: { type: "userMessage", id: "item_7", clientId: null, content: [{ type: "text", text: "count forever", textElements: [] }] }, threadId: THREAD, turnId: "turn_3", completedAtMs: 1789570960000 } },
  { method: "item/started", params: { item: { type: "agentMessage", id: "item_8", text: "", phase: null, memoryCitation: null, delivery: null, questions: null }, threadId: THREAD, turnId: "turn_3", startedAtMs: 1789570961000 } },
  { method: "item/agentMessage/delta", params: { threadId: THREAD, turnId: "turn_3", itemId: "item_8", delta: "one, " } },
  { id: "tend-cmd-9#abort", result: {} },
  { method: "turn/completed", params: { threadId: THREAD, turn: turn("turn_3", "interrupted") } },
  /* compact: tend-cmd-10 — a compaction turn */
  { id: "tend-cmd-10#compact", result: {} },
  { method: "turn/started", params: { threadId: THREAD, turn: turn("turn_4", "inProgress") } },
  { method: "item/started", params: { item: { type: "contextCompaction", id: "item_9" }, threadId: THREAD, turnId: "turn_4", startedAtMs: 1789570970000 } },
  { method: "item/completed", params: { item: { type: "contextCompaction", id: "item_9" }, threadId: THREAD, turnId: "turn_4", completedAtMs: 1789570971000 } },
  { method: "thread/tokenUsage/updated", params: { ...usage(900), turnId: "turn_4" } },
  { method: "turn/completed", params: { threadId: THREAD, turn: turn("turn_4", "completed") } },
  /* strangers the server volunteers */
  { method: "thread/status/changed", params: { threadId: THREAD, status: { type: "idle" } } },
  { method: "turn/diff/updated", params: { threadId: THREAD, turnId: "turn_2", diff: "" } },
  { method: "account/rateLimits/updated", params: { rateLimits: {} } },
  { method: "deprecationNotice", params: { summary: "thread/rollback is gone", details: null } },
]

/** A thread resumed by id: `thread/resume` answers with the same thread,
 *  its rollout, and a `thread/started` of its own. */
export const CODEX_RESUME_TAPE: readonly Record<string, unknown>[] = [
  { id: "tend-cmd-1#initialize", result: { userAgent: "codex_cli_rs/0.60.0 (Ubuntu 24.04.0; x86_64) tend", codexHome: HOME, platformFamily: "unix", platformOs: "linux" } },
  { id: `tend-cmd-1#config#resume=${encodeURIComponent(THREAD)}`, result: { config: { model: null, developer_instructions: null }, origins: {} } },
  { method: "thread/started", params: { thread: thread({ type: "idle" }) } },
  { id: `tend-cmd-1#thread#resume=${encodeURIComponent(THREAD)}`, result: { ...threadAnswer(), collaborationMode: null, initialTurnsPage: null, turnsBackwardsCursor: null, itemsBackwardsCursor: null } },
  { id: "tend-cmd-1#describe", result: { data: CODEX_MODELS, nextCursor: null } },
]

/** A `thread/read` with turns: what a standing child's history re-read
 *  answers, shaped from `Thread.turns[].items`. */
export const CODEX_HISTORY_ANSWER: Record<string, unknown> = {
  id: "tend-cmd-11#history",
  result: { thread: { ...thread({ type: "idle" }), turns: [
    turn("turn_1", "completed", { items: [
      { type: "userMessage", id: "item_1", clientId: null, content: [{ type: "text", text: "What is the secret word?", textElements: [] }] },
      { type: "reasoning", id: "item_2", summary: ["**Recalling the word**"], content: [] },
      { type: "agentMessage", id: "item_3", text: "marmalade", phase: "final_answer", memoryCitation: null, delivery: null, questions: null },
    ] }),
    turn("turn_2", "completed", { items: [
      { type: "userMessage", id: "item_4", clientId: null, content: [{ type: "text", text: "print hello", textElements: [] }] },
      { type: "commandExecution", id: "item_5", pluginId: null, scriptPath: null, command: "printf hello", cwd: "/work/app", processId: null, source: "agent", status: "completed", commandActions: [], aggregatedOutput: "hello", exitCode: 0, durationMs: 12 },
      { type: "agentMessage", id: "item_6", text: "Printed hello.", phase: "final_answer", memoryCitation: null, delivery: null, questions: null },
    ] }),
    turn("turn_3", "interrupted", { items: [
      { type: "userMessage", id: "item_7", clientId: null, content: [{ type: "text", text: "count forever", textElements: [] }] },
    ] }),
    turn("turn_4", "completed", { items: [{ type: "contextCompaction", id: "item_9" }] }),
  ] } },
}

/** codex-cli 0.157.1, RECORDED 2026-10-02 against `codex app-server` (ids
 *  renamed to Tend's, paths to the fixtures' home, the thread's extra
 *  fields trimmed): a fresh thread is `paginated` and holds no turns until
 *  its first starts, and until then the build refuses to list them — a
 *  `thread/read` with `includeTurns` answers `-32601 list_turns is not
 *  supported yet`. A read without turns answers the thread itself, and a
 *  resume answers the thread with every turn it holds. */
const thread157 = (turns: readonly Record<string, unknown>[]): Record<string, unknown> =>
  ({ ...thread({ type: "idle" }), historyMode: "paginated", cliVersion: "0.157.1", model: "gpt-5.6-luna", reasoningEffort: "high", turns })
const answer157 = (turns: readonly Record<string, unknown>[]): Record<string, unknown> => ({
  ...threadAnswer(), thread: thread157(turns), model: "gpt-5.6-luna", serviceTier: "default", approvalsReviewer: "auto_review", reasoningEffort: "high", multiAgentMode: "explicitRequestOnly",
})
const TURN_157 = turn("turn_1", "completed", { itemsView: "full", items: [
  { type: "userMessage", id: "item_1", clientId: null, content: [{ type: "text", text: "Say only: hello", text_elements: [] }] },
  { type: "agentMessage", id: "item_2", text: "hello", phase: "final_answer", memoryCitation: null, delivery: null, questions: null },
] })
const INITIALIZE_157 = { userAgent: "codex_cli_rs/0.157.1 (Mac OS 26.0.0; arm64) tend", codexHome: HOME, platformFamily: "unix", platformOs: "macos" }

export const CODEX_157_START_TAPE: readonly Record<string, unknown>[] = [
  { id: "tend-cmd-1#initialize", result: INITIALIZE_157 },
  { id: "tend-cmd-1#config", result: { config: { model: null, developer_instructions: null }, origins: {} } },
  { id: "tend-cmd-1#thread", result: answer157([]) },
  { id: "tend-cmd-1#describe", result: { data: CODEX_MODELS, nextCursor: null } },
]
export const CODEX_157_EMPTY_HISTORY_ANSWER: Record<string, unknown> = { id: "tend-cmd-2#history", result: { thread: thread157([]) } }
export const CODEX_157_TURN_STARTED: Record<string, unknown> = { method: "turn/started", params: { threadId: THREAD, turn: turn("turn_1", "inProgress", { itemsView: "full" }) } }
export const CODEX_157_RESUME_TAPE: readonly Record<string, unknown>[] = [
  { id: "tend-cmd-1#initialize", result: INITIALIZE_157 },
  { id: `tend-cmd-1#config#resume=${encodeURIComponent(THREAD)}`, result: { config: { model: null, developer_instructions: null }, origins: {} } },
  { id: `tend-cmd-1#thread#resume=${encodeURIComponent(THREAD)}`, result: { ...answer157([TURN_157]), collaborationMode: null, initialTurnsPage: null, turnsBackwardsCursor: null, itemsBackwardsCursor: null } },
  { id: "tend-cmd-1#describe", result: { data: CODEX_MODELS, nextCursor: null } },
]
export const CODEX_157_HISTORY_ANSWER: Record<string, unknown> = { id: "tend-cmd-3#history", result: { thread: thread157([TURN_157]) } }

/** The rollout file the session above keeps: `{timestamp, type, payload}`
 *  lines, the payloads in the Responses API's snake_case. Includes the
 *  context lines the program writes for itself (a developer message, a
 *  user message wrapping `<environment_context>`), which do not print. */
export const CODEX_ROLLOUT_LINES: readonly Record<string, unknown>[] = [
  { timestamp: "2026-09-16T15:02:11.000Z", type: "session_meta", payload: { id: THREAD, timestamp: "2026-09-16T15:02:11.000Z", cwd: "/work/app", originator: "tend", cli_version: "0.60.0", source: "vscode", git: null } },
  { timestamp: "2026-09-16T15:02:11.000Z", type: "turn_context", payload: { turn_id: "turn_1", cwd: "/work/app", approval_policy: "on-request", sandbox_policy: { type: "workspace-write" }, model: "gpt-5.3-codex", effort: "medium", summary: "auto" } },
  { timestamp: "2026-09-16T15:02:20.000Z", type: "response_item", payload: { type: "message", role: "developer", content: [{ type: "input_text", text: "# Tend\n\nYou are running inside a Tend conversation." }] } },
  { timestamp: "2026-09-16T15:02:20.000Z", type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text: "<environment_context>\n  <cwd>/work/app</cwd>\n</environment_context>" }] } },
  { timestamp: "2026-09-16T15:02:20.000Z", type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text: "What is the secret word?" }] } },
  { timestamp: "2026-09-16T15:02:22.000Z", type: "response_item", payload: { type: "reasoning", summary: [{ type: "summary_text", text: "**Recalling the word**" }], content: null, encrypted_content: "gAAAA…" } },
  { timestamp: "2026-09-16T15:02:24.000Z", type: "response_item", payload: { type: "message", role: "assistant", content: [{ type: "output_text", text: "marmalade" }], phase: "final_answer" } },
  { timestamp: "2026-09-16T15:02:24.000Z", type: "event_msg", payload: { type: "token_count", info: { total_token_usage: { input_tokens: 5100, cached_input_tokens: 0, output_tokens: 100, reasoning_output_tokens: 20, total_tokens: 5200 }, last_token_usage: { input_tokens: 5100, cached_input_tokens: 0, output_tokens: 100, reasoning_output_tokens: 20, total_tokens: 5200 }, model_context_window: 258000 }, rate_limits: null } },
  { timestamp: "2026-09-16T15:02:30.000Z", type: "turn_context", payload: { turn_id: "turn_2", cwd: "/work/app", approval_policy: "on-request", sandbox_policy: { type: "workspace-write" }, model: "gpt-5.3-codex", effort: "medium", summary: "auto" } },
  { timestamp: "2026-09-16T15:02:30.000Z", type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text: "print hello" }] } },
  { timestamp: "2026-09-16T15:02:31.000Z", type: "response_item", payload: { type: "function_call", name: "shell", arguments: "{\"command\":[\"bash\",\"-lc\",\"printf hello\"]}", call_id: "call_1" } },
  { timestamp: "2026-09-16T15:02:33.000Z", type: "response_item", payload: { type: "function_call_output", call_id: "call_1", output: "hello" } },
  { timestamp: "2026-09-16T15:02:35.000Z", type: "response_item", payload: { type: "message", role: "assistant", content: [{ type: "output_text", text: "Printed hello." }], phase: "final_answer" } },
  { timestamp: "2026-09-16T15:02:40.000Z", type: "turn_context", payload: { turn_id: "turn_3", cwd: "/work/app", approval_policy: "on-request", sandbox_policy: { type: "workspace-write" }, model: "gpt-5.3-codex", effort: "high", summary: "auto" } },
  { timestamp: "2026-09-16T15:02:40.000Z", type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text: "count forever" }] } },
  { timestamp: "2026-09-16T15:02:41.000Z", type: "event_msg", payload: { type: "turn_aborted", turn_id: "turn_3", reason: "interrupted" } },
  { timestamp: "2026-09-16T15:02:50.000Z", type: "compacted", payload: { message: "The person asked for the secret word and had hello printed.", replacement_history: null } },
]

/** A usage limit running out, in the app server's camelCase shapes as
 *  `codex app-server generate-ts` (codex-cli 0.157.1) states them, carrying
 *  the facts of a REAL rollout recorded 2026-09-10: its
 *  `token_count.rate_limits` (`limit_id: "codex"`, `primary.used_percent:
 *  100`, `window_minutes: 10080`, `resets_at: 1789467500`, no secondary)
 *  and its `task_complete` error (`codex_error_info: "usage_limit_exceeded"`,
 *  which the app server speaks as `usageLimitExceeded`). The rollout's own
 *  snake_case lines are the recording; these app-server lines are derived. */
export const CODEX_USAGE_EXHAUSTED_TAPE: readonly Record<string, unknown>[] = [
  { method: "account/rateLimits/updated", params: { rateLimits: {
    limitId: "codex", limitName: null, normalModelSlug: null,
    primary: { usedPercent: 100, windowDurationMins: 10080, resetsAt: 1789467500 }, secondary: null,
    credits: null, individualLimit: null, spendControlReached: null, planType: null, rateLimitReachedType: null,
  } } },
  { method: "turn/completed", params: { threadId: THREAD, turn: turn("turn_5", "failed", { error: {
    message: "You've hit your usage limit. ... try again at Sep 15th, 2026 7:18 AM.",
    codexErrorInfo: "usageLimitExceeded", additionalDetails: null, misalignment: null,
  } }) } },
]

/** A rolling update with both windows in use and neither spent: derived
 *  from the same protocol reading, not recorded. */
export const CODEX_RATE_LIMITS_WARNING: Record<string, unknown> = { method: "account/rateLimits/updated", params: { rateLimits: {
  limitId: "codex", limitName: null, normalModelSlug: null,
  primary: { usedPercent: 87, windowDurationMins: 300, resetsAt: 1789450000 },
  secondary: { usedPercent: 42, windowDurationMins: 10080, resetsAt: 1789467500 },
  credits: null, individualLimit: null, spendControlReached: null, planType: null, rateLimitReachedType: null,
} } }

export const CODEX_THREAD_ID = THREAD
export const CODEX_ROLLOUT_RELATIVE = `sessions/2026/09/16/rollout-2026-09-16T15-02-11-${THREAD}.jsonl`
