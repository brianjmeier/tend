/**
 * Wire shapes for the chat prototype: pi's RPC events as the bridge relays
 * them, and the bridge's own NDJSON lines. Deliberately tolerant — every
 * field the renderer does not read stays `unknown`.
 */

export type Json = Record<string, unknown>

/* ————— pi message shapes (subset the renderer reads) ————— */

export type TextBlock = { type: "text"; text: string }
export type ThinkingBlock = { type: "thinking"; thinking: string }
export type ToolCallBlock = {
  type: "toolCall"
  id: string
  name: string
  arguments: Json
}
export type AssistantBlock = TextBlock | ThinkingBlock | ToolCallBlock

export type ImageContent = { type: "image"; data: string; mimeType: string }
export type UserContent = string | ({ type: "text"; text: string } | ImageContent)[]

export type PiMessage = {
  role: string
  content?: unknown
  timestamp?: number
  /* assistant */
  stopReason?: string
  model?: string
  usage?: Json
  errorMessage?: string
  /* toolResult */
  toolCallId?: string
  toolName?: string
  isError?: boolean
  details?: unknown
  /* bashExecution */
  command?: string
  output?: string
  exitCode?: number | null
  /* custom (extension-authored) */
  customType?: string
  display?: boolean
}

/* ————— commands (extension commands, prompt templates, skills) ————— */

export type PiCommandInfo = {
  name: string
  description?: string
  source: "extension" | "prompt" | "skill"
  location?: string
}

/* ————— bridge snapshot ————— */

export type PendingRequest = Json & { id: string; method: string }

export type BridgeState = {
  revision: number
  status: "starting" | "idle" | "running" | "exited"
  model: Json | null
  thinkingLevel: string | null
  messages: PiMessage[]
  queue: { steering: unknown[]; followUp: unknown[] }
  pendingRequests: PendingRequest[]
  statusLines: Record<string, string>
  widgets: Record<string, { lines: string[]; placement: string }>
  /* pi's get_session_stats data: tokens, cost, contextUsage */
  stats: Json | null
  sessionFile: string
  exit: { code: number | null; stderrTail: string } | null
}

export type BridgeLine =
  | { type: "hello"; port?: number }
  | { type: "snapshot"; state: BridgeState }
  | { type: "event"; revision: number; event: Json }

/* ————— transport: the real bridge or the fixture tape ————— */

export type ChatTransport = {
  subscribe: (
    onLine: (line: BridgeLine) => void,
    onClosed: () => void,
  ) => () => void
  command: (command: Json) => Promise<Json>
}
