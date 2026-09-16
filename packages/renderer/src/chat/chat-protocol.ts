import type { ConversationPage, ConversationWidget } from "../../../protocol/src/conversation-pages"
/**
 * The pi shapes the chat renderer reads — deliberately tolerant. Every
 * field the renderer does not read stays `unknown`; pi may grow fields and
 * this surface must survive strangers. (The exact-decoded half of the wire
 * is the envelope, in `chat-stream.ts`.)
 */

export type Json = Record<string, unknown>

export type TextBlock = { type: "text"; text: string }
export type ThinkingBlock = { type: "thinking"; thinking: string }
export type ToolCallBlock = {
  type: "toolCall"
  id: string
  name: string
  arguments: Json
}
export type AssistantBlock = TextBlock | ThinkingBlock | ToolCallBlock

export type PiMessage = {
  role: string
  deferred?: boolean
  /** On a deferred entry: what its preview left behind, so the row can say
   *  how much is waiting instead of standing in for the whole entry. */
  omitted?: { bytes?: number; lines?: number }
  /** The daemon's bounded witness for the entry's WHOLE text, so a pending
   *  send is still matched exactly when only its head is on the page — and,
   *  when Tend appended an attachment manifest to a prompt, for the words
   *  the hand actually submitted. */
  fingerprint?: string
  submittedFingerprint?: string
  content?: unknown
  /* assistant */
  stopReason?: string
  model?: string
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
  /* compactionSummary */
  summary?: string
  tokensBefore?: number
  /* custom (extension-authored) */
  customType?: string
  display?: boolean
}

export type PiCommandInfo = {
  name: string
  description?: string
  source: "extension" | "prompt" | "skill"
  location?: string
  /** Pi's per-command source detail (paths and the like) — kept whole, read
   *  only by `sessions/guidance-facts`. */
  sourceInfo?: unknown
}

export type PendingRequest = Json & { id: string; method: string }

/** The conversation snapshot as the stream carries it — the daemon's
 *  ConversationState, read tolerantly. */
export type ConversationSnapshot = {
  page?: ConversationPage
  progressInterrupted?: boolean
  epoch?: number
  revision?: number
  draft?: string
  status?: string
  messages?: unknown[]
  messageEntryIds?: unknown[]
  forkMessages?: unknown[]
  queue?: { steering?: unknown[]; followUp?: unknown[] }
  pendingRequests?: PendingRequest[]
  statusLines?: Record<string, string>
  widgets?: ConversationWidget[]
  model?: unknown
  thinkingLevel?: string | null
  stats?: unknown
  lastReply?: unknown
  exit?: { code: number | null; stderrTail: string } | null
}
