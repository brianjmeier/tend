import { WindowName, itemRef, providerReason, type ItemKind, type ItemOutcome, type ModelRefusal, type ProgramEvent } from "../index"
import { tendTool } from "../claude-code/translate"

export const GATE_SAYS = "Tend's gate"

const BUDGET = WindowName.spelled("budget")

const DROPPED = ["econnreset", "etimedout", "fetch failed", "socket hang up"]

type Fields = { readonly [key: string]: unknown }

const isFields = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value)

const fieldsOf = (value: unknown): Fields => (isFields(value) ? value : {})

const listOf = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : [])

const textOf = (value: unknown): string | null => (typeof value === "string" ? value : null)

const countOf = (value: unknown): number | null => (typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null)

export const parsed = (line: string): Fields | null => {
  try {
    const value: unknown = JSON.parse(line)
    return isFields(value) ? value : null
  } catch {
    return null
  }
}

const startsWithStatus = (error: string, code: string): boolean => error.startsWith(code) && !/^[\p{L}\p{N}_]/u.test(error.slice(code.length))

const statusOf = (error: string): number | null => {
  const digits = error.slice(0, 3)
  return /^\d{3}$/.test(digits) && startsWithStatus(error, digits) ? Number(digits) : null
}

const budgetMessage = (said: string): string | null => {
  const body = parsed(said)
  return body === null ? null : textOf(fieldsOf(body.error).message)
}

export const refusalOf = (error: string): ModelRefusal | null => {
  const lower = error.toLowerCase()
  if (startsWithStatus(error, "401") || lower.startsWith("your authentication token has expired")) return { kind: "signed-out" }
  if (startsWithStatus(error, "429")) {
    if (!error.includes("ExceededBudget") && !error.includes("Budget has been exceeded")) return { kind: "rate-limited", resets: null }
    const said = error.replace(/^(429)+/, "").trimStart()
    return { kind: "spent", window: BUDGET, resets: null, reason: providerReason(budgetMessage(said) ?? said) }
  }
  const status = statusOf(error)
  const modelGroup = lower.includes("no fallback model group") || (status === 404 && lower.includes("model group"))
  const dropped = status === null && DROPPED.some((said) => lower.includes(said))
  if ((status !== null && status >= 500 && status < 600) || modelGroup || dropped) return { kind: "server-error" }
  return error.endsWith("finish_reason: content_filter") ? { kind: "content-refused" } : null
}

const message = (said: Fields): readonly ProgramEvent[] => {
  if (said.role !== "assistant") return []
  const words = listOf(said.content).flatMap((block) => (fieldsOf(block).type === "text" ? (textOf(fieldsOf(block).text) ?? []) : []))
  const at = countOf(said.timestamp)
  const name = textOf(said.responseId) ?? (at === null ? null : String(at))
  const item = name === null ? null : itemRef(name)
  const spoken: readonly ProgramEvent[] = words.length === 0 || item === null
    ? []
    : [
      { kind: "item-opened", item, what: { kind: "message" } },
      { kind: "text-delta", item, text: words.join("") },
      { kind: "item-closed", item, outcome: { kind: "done" } },
    ]
  const usage = fieldsOf(said.usage)
  const inputTokens = countOf(usage.input)
  const outputTokens = countOf(usage.output)
  const counted: readonly ProgramEvent[] = inputTokens === null || outputTokens === null ? [] : [{ kind: "usage", inputTokens, outputTokens }]
  const refusal = said.stopReason === "error" ? refusalOf(textOf(said.errorMessage) ?? "") : null
  return [...spoken, ...counted, ...(refusal === null ? [] : [{ kind: "model-refused", refusal } as const])]
}

const called = (name: string, args: unknown): ItemKind => {
  const tool = tendTool(name)
  if (tool !== null) return { kind: "tool", tool }
  return { kind: "command", line: textOf(fieldsOf(args).command) ?? `${name} ${JSON.stringify(args ?? null)}` }
}

const opened = (frame: Fields): readonly ProgramEvent[] => {
  const id = textOf(frame.toolCallId)
  const name = textOf(frame.toolName)
  if (id === null || name === null) return []
  return [{ kind: "item-opened", item: itemRef(id), what: called(name, frame.args) }]
}

const outcomeOf = (isError: boolean, said: string): ItemOutcome => {
  if (!isError) return { kind: "done" }
  if (said.startsWith(GATE_SAYS)) return { kind: "blocked", why: said }
  return { kind: "failed", why: said }
}

const closed = (frame: Fields): readonly ProgramEvent[] => {
  const id = textOf(frame.toolCallId)
  if (id === null) return []
  const said = listOf(fieldsOf(frame.result).content).flatMap((block) => textOf(fieldsOf(block).text) ?? []).join("\n")
  return [{ kind: "item-closed", item: itemRef(id), outcome: outcomeOf(frame.isError === true, said) }]
}

const nested = (frame: Fields): boolean => Object.hasOwn(frame, "parentToolCallId")

export const translate = (line: string): readonly ProgramEvent[] => {
  const frame = parsed(line)
  if (frame === null) return []
  if (frame.type === "agent_start") return [{ kind: "turn-started" }]
  if (frame.type === "agent_settled") return [{ kind: "turn-ended" }]
  if (frame.type === "compaction_start") return [{ kind: "compacting" }]
  if (frame.type === "compaction_end") return [{ kind: isFields(frame.result) ? "context-reset" : "compaction-failed" }]
  if (frame.type === "message_end") return message(fieldsOf(frame.message))
  if (frame.type === "tool_execution_start" && !nested(frame)) return opened(frame)
  if (frame.type === "tool_execution_end" && !nested(frame)) return closed(frame)
  return []
}

export type Answer = { readonly id: string; readonly success: boolean; readonly error: string }

export const answerOf = (line: string): Answer | null => {
  const frame = parsed(line)
  const id = frame === null ? null : textOf(frame.id)
  if (frame === null || frame.type !== "response" || id === null) return null
  return { id, success: frame.success !== false, error: textOf(frame.error) ?? "no reason given" }
}
