type Frame = Readonly<Record<string, unknown>>

const THREAD = "thr_0196c0a0-1a2b-7c3d-8e4f-000000000001"
const HOME = "/work/state/codex"
const ROLLOUT = `${HOME}/sessions/2026/09/16/rollout-2026-09-16T15-02-11-${THREAD}.jsonl`

const thread = (status: Frame): Frame => ({
  id: THREAD, sessionId: THREAD, forkedFromId: null, parentThreadId: null, preview: "", ephemeral: false, projectId: null, historyMode: "legacy",
  modelProvider: "openai", model: "gpt-5.3-codex", reasoningEffort: "medium", createdAt: 1789570931, updatedAt: 1789570931, recencyAt: null,
  status, path: ROLLOUT, cwd: "/work/app", cliVersion: "0.60.0", originator: null, source: "vscode", canAcceptDirectInput: null, threadSource: null,
  agentNickname: null, agentRole: null, gitInfo: null, name: null, daybreakEnabled: null, turns: [],
})
const threadAnswer = (): Frame => ({
  thread: thread({ type: "idle" }), model: "gpt-5.3-codex", modelProvider: "openai", serviceTier: null, disabledPluginIds: [], cwd: "/work/app",
  runtimeWorkspaceRoots: [], instructionSources: [], approvalPolicy: "on-request", approvalsReviewer: "user", sandbox: { type: "workspaceWrite", writableRoots: [], networkAccess: false },
  activePermissionProfile: null, reasoningEffort: "medium", multiAgentMode: "disabled",
})
const turn = (id: string, status: string, extra: Frame = {}): Frame =>
  ({ id, items: [], itemsView: "complete", status, error: null, startedAt: null, completedAt: null, durationMs: null, ...extra })
const usage = (last: number, window = 258_000): Frame => ({
  threadId: THREAD, turnId: "turn_1", tokenUsage: {
    total: { totalTokens: last * 3, inputTokens: last * 2, cachedInputTokens: 0, cacheWriteInputTokens: 0, outputTokens: last, reasoningOutputTokens: 0 },
    last: { totalTokens: last, inputTokens: last - 100, cachedInputTokens: 0, cacheWriteInputTokens: 0, outputTokens: 100, reasoningOutputTokens: 20 },
    modelContextWindow: window,
  },
})

export const CODEX_MODELS: readonly Frame[] = [
  { id: "gpt-5.3-codex", model: "gpt-5.3-codex", upgrade: null, upgradeInfo: null, availabilityNux: null, displayName: "gpt-5.3-codex", description: "Latest frontier agentic coding model.", modelSpecialty: null, hidden: false,
    supportedReasoningEfforts: [{ reasoningEffort: "low", description: "Fast" }, { reasoningEffort: "medium", description: "Balanced" }, { reasoningEffort: "high", description: "Deep" }, { reasoningEffort: "xhigh", description: "Deepest" }],
    defaultReasoningEffort: "medium", inputModalities: ["text", "image"], supportsPersonality: false, multiAgentVersion: null, additionalSpeedTiers: [], serviceTiers: [], defaultServiceTier: null, availableAccessPrograms: null, isDefault: true },
  { id: "gpt-5.3-codex-spark", model: "gpt-5.3-codex-spark", upgrade: null, upgradeInfo: null, availabilityNux: null, displayName: "gpt-5.3-codex-spark", description: "Fast, for quick edits.", modelSpecialty: null, hidden: false,
    supportedReasoningEfforts: [{ reasoningEffort: "low", description: "Fast" }, { reasoningEffort: "medium", description: "Balanced" }], defaultReasoningEffort: "low", inputModalities: ["text"], supportsPersonality: false, multiAgentVersion: null, additionalSpeedTiers: [], serviceTiers: [], defaultServiceTier: null, availableAccessPrograms: null, isDefault: false },
  { id: "gpt-5.3-codex-hidden", model: "gpt-5.3-codex-hidden", upgrade: null, upgradeInfo: null, availabilityNux: null, displayName: "hidden", description: "", modelSpecialty: null, hidden: true, supportedReasoningEfforts: [], defaultReasoningEffort: "low", inputModalities: ["text"], supportsPersonality: false, multiAgentVersion: null, additionalSpeedTiers: [], serviceTiers: [], defaultServiceTier: null, availableAccessPrograms: null, isDefault: false },
]
export const CODEX_TAPE: readonly Frame[] = [
  { id: "tend-cmd-1#initialize", result: { userAgent: "codex_cli_rs/0.60.0 (Ubuntu 24.04.0; x86_64) tend", codexHome: HOME, platformFamily: "unix", platformOs: "linux" } },
  { id: "tend-cmd-1#config", result: { config: { model: null, developer_instructions: null }, origins: {} } },
  { method: "thread/started", params: { thread: thread({ type: "idle" }) } },
  { id: "tend-cmd-1#thread", result: threadAnswer() },
  { id: "tend-cmd-1#describe", result: { data: CODEX_MODELS, nextCursor: null } },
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
  { id: "tend-cmd-3#describe", result: { data: CODEX_MODELS, nextCursor: null } },
  { id: "tend-cmd-4#prompt", result: { turn: turn("turn_2", "inProgress") } },
  { method: "turn/started", params: { threadId: THREAD, turn: turn("turn_2", "inProgress") } },
  { method: "item/started", params: { item: { type: "userMessage", id: "item_4", clientId: null, content: [{ type: "text", text: "print hello", textElements: [] }] }, threadId: THREAD, turnId: "turn_2", startedAtMs: 1789570950000 } },
  { method: "item/completed", params: { item: { type: "userMessage", id: "item_4", clientId: null, content: [{ type: "text", text: "print hello", textElements: [] }] }, threadId: THREAD, turnId: "turn_2", completedAtMs: 1789570950000 } },
  { method: "item/started", params: { item: { type: "commandExecution", id: "item_5", pluginId: null, scriptPath: null, command: "printf hello", cwd: "/work/app", processId: null, source: "agent", status: "inProgress", commandActions: [], aggregatedOutput: null, exitCode: null, durationMs: null }, threadId: THREAD, turnId: "turn_2", startedAtMs: 1789570951000 } },
  { id: 7, method: "item/commandExecution/requestApproval", params: { kind: "command", threadId: THREAD, turnId: "turn_2", itemId: "item_5", startedAtMs: 1789570951000, approvalId: null, environmentId: null, reason: "The sandbox does not allow this write.", networkApprovalContext: null, command: "printf hello", cwd: "/work/app", commandActions: [], additionalPermissions: null, proposedExecpolicyAmendment: null, proposedNetworkPolicyAmendments: null, availableDecisions: ["accept", "acceptForSession", "decline", "cancel"] } },
  { id: "tend-cmd-5#respond", result: { thread: thread({ type: "active", activeFlags: [] }) } },
  { method: "serverRequest/resolved", params: { threadId: THREAD, requestId: 7 } },
  { method: "item/commandExecution/outputDelta", params: { threadId: THREAD, turnId: "turn_2", itemId: "item_5", delta: "hello" } },
  { method: "item/completed", params: { item: { type: "commandExecution", id: "item_5", pluginId: null, scriptPath: null, command: "printf hello", cwd: "/work/app", processId: null, source: "agent", status: "completed", commandActions: [], aggregatedOutput: "hello", exitCode: 0, durationMs: 12 }, threadId: THREAD, turnId: "turn_2", completedAtMs: 1789570953000 } },
  { method: "item/started", params: { item: { type: "agentMessage", id: "item_6", text: "", phase: null, memoryCitation: null, delivery: null, questions: null }, threadId: THREAD, turnId: "turn_2", startedAtMs: 1789570954000 } },
  { method: "item/agentMessage/delta", params: { threadId: THREAD, turnId: "turn_2", itemId: "item_6", delta: "Printed hello." } },
  { method: "item/completed", params: { item: { type: "agentMessage", id: "item_6", text: "Printed hello.", phase: "final_answer", memoryCitation: null, delivery: null, questions: null }, threadId: THREAD, turnId: "turn_2", completedAtMs: 1789570955000 } },
  { method: "thread/tokenUsage/updated", params: { ...usage(6_100), turnId: "turn_2" } },
  { method: "turn/completed", params: { threadId: THREAD, turn: turn("turn_2", "completed") } },
  { id: "tend-cmd-6#configure#effort=high", result: { thread: thread({ type: "idle" }) } },
  { id: "tend-cmd-8#prompt", result: { turn: turn("turn_3", "inProgress") } },
  { method: "turn/started", params: { threadId: THREAD, turn: turn("turn_3", "inProgress") } },
  { method: "item/started", params: { item: { type: "userMessage", id: "item_7", clientId: null, content: [{ type: "text", text: "count forever", textElements: [] }] }, threadId: THREAD, turnId: "turn_3", startedAtMs: 1789570960000 } },
  { method: "item/completed", params: { item: { type: "userMessage", id: "item_7", clientId: null, content: [{ type: "text", text: "count forever", textElements: [] }] }, threadId: THREAD, turnId: "turn_3", completedAtMs: 1789570960000 } },
  { method: "item/started", params: { item: { type: "agentMessage", id: "item_8", text: "", phase: null, memoryCitation: null, delivery: null, questions: null }, threadId: THREAD, turnId: "turn_3", startedAtMs: 1789570961000 } },
  { method: "item/agentMessage/delta", params: { threadId: THREAD, turnId: "turn_3", itemId: "item_8", delta: "one, " } },
  { id: "tend-cmd-9#abort#turn=turn_3", result: {} },
  { method: "turn/completed", params: { threadId: THREAD, turn: turn("turn_3", "interrupted") } },
  { id: "tend-cmd-10#compact", result: {} },
  { method: "turn/started", params: { threadId: THREAD, turn: turn("turn_4", "inProgress") } },
  { method: "item/started", params: { item: { type: "contextCompaction", id: "item_9" }, threadId: THREAD, turnId: "turn_4", startedAtMs: 1789570970000 } },
  { method: "item/completed", params: { item: { type: "contextCompaction", id: "item_9" }, threadId: THREAD, turnId: "turn_4", completedAtMs: 1789570971000 } },
  { method: "thread/tokenUsage/updated", params: { ...usage(900), turnId: "turn_4" } },
  { method: "turn/completed", params: { threadId: THREAD, turn: turn("turn_4", "completed") } },
  { method: "thread/status/changed", params: { threadId: THREAD, status: { type: "idle" } } },
  { method: "turn/diff/updated", params: { threadId: THREAD, turnId: "turn_2", diff: "" } },
  { method: "account/rateLimits/updated", params: { rateLimits: {} } },
  { method: "deprecationNotice", params: { summary: "thread/rollback is gone", details: null } },
]
export const CODEX_USAGE_EXHAUSTED_TAPE: readonly Frame[] = [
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
export const CODEX_RATE_LIMITS_WARNING: Frame = { method: "account/rateLimits/updated", params: { rateLimits: {
  limitId: "codex", limitName: null, normalModelSlug: null,
  primary: { usedPercent: 87, windowDurationMins: 300, resetsAt: 1789450000 },
  secondary: { usedPercent: 42, windowDurationMins: 10080, resetsAt: 1789467500 },
  credits: null, individualLimit: null, spendControlReached: null, planType: null, rateLimitReachedType: null,
} } }

export const CODEX_THREAD_ID = THREAD
