import { itemRef, resumeToken, type Interrupt, type ItemOutcome, type ProgramEvent } from "../index"

type Fields = { readonly [key: string]: unknown }

const isFields = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value)

const fieldsOf = (value: unknown): Fields => (isFields(value) ? value : {})

const listOf = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : [])

const textOf = (value: unknown): string | null => (typeof value === "string" ? value : null)

const countOf = (value: unknown): number | null => (typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null)

const parsed = (line: string): Fields | null => {
  try {
    const value: unknown = JSON.parse(line)
    return isFields(value) ? value : null
  } catch {
    return null
  }
}

const TENDS = /^mcp__tend_[0-9a-f]{16}__(.+)$/

export const tendTool = (name: string): string | null => TENDS.exec(name)?.[1] ?? null

const AGENTS: readonly string[] = ["Task", "Agent"]

const blocksOf = (frame: Fields): readonly Fields[] => listOf(fieldsOf(frame.message).content).filter(isFields)

const said = (content: unknown): string => {
  const plain = textOf(content)
  if (plain !== null) return plain
  return listOf(content).flatMap((block) => textOf(fieldsOf(block).text) ?? []).join("\n")
}

const compaction = (frame: Fields): readonly ProgramEvent[] => {
  if (frame.subtype === "compact_boundary") return [{ kind: "context-reset" }]
  if (frame.subtype !== "status") return []
  if (frame.status === "compacting") return [{ kind: "compacting" }]
  if (frame.compact_result === "failed") return [{ kind: "compaction-failed" }]
  return []
}

const system = (frame: Fields): readonly ProgramEvent[] => {
  const conversation = textOf(frame.session_id)
  if (frame.subtype !== "init" || conversation === null) return compaction(frame)
  return [{ kind: "resumable", token: resumeToken(conversation) }]
}

const rejected = (frame: Fields, id: string): boolean =>
  listOf(frame.tool_result_meta).some((meta) => {
    const fields = fieldsOf(meta)
    return fields.id === id && fieldsOf(fields.permission_decision).decision === "reject"
  })

const outcomeOf = (frame: Fields, id: string, block: Fields): ItemOutcome => {
  if (rejected(frame, id)) return { kind: "blocked", why: said(block.content) }
  if (block.is_error === true) return { kind: "failed", why: said(block.content) }
  return { kind: "done" }
}

const closed = (frame: Fields, block: Fields): readonly ProgramEvent[] => {
  const id = textOf(block.tool_use_id)
  if (block.type !== "tool_result" || id === null) return []
  return [{ kind: "item-closed", item: itemRef(id), outcome: outcomeOf(frame, id, block) }]
}

const user = (frame: Fields): readonly ProgramEvent[] => {
  const results = blocksOf(frame).flatMap((block) => closed(frame, block))
  if (results.length === 0 && frame.isReplay === true) return [{ kind: "turn-started" }]
  return results
}

const opened = (block: Fields): readonly ProgramEvent[] => {
  const id = textOf(block.id)
  const name = textOf(block.name)
  if (block.type !== "tool_use" || id === null || name === null) return []
  const tool = tendTool(name)
  if (tool !== null) return [{ kind: "item-opened", item: itemRef(id), what: { kind: "tool", tool } }]
  const input = fieldsOf(block.input)
  if (AGENTS.includes(name)) return [{ kind: "item-opened", item: itemRef(id), what: { kind: "agent", name: textOf(input.description) ?? textOf(input.subagent_type) ?? name } }]
  const line = textOf(input.command) ?? `${name} ${JSON.stringify(block.input ?? null)}`
  return [{ kind: "item-opened", item: itemRef(id), what: { kind: "command", line } }]
}

const assistant = (frame: Fields): readonly ProgramEvent[] => {
  const blocks = blocksOf(frame)
  const words = blocks.flatMap((block) => (block.type === "text" ? (textOf(block.text) ?? []) : []))
  const uuid = textOf(frame.uuid)
  const message: readonly ProgramEvent[] = words.length === 0 || uuid === null
    ? []
    : [
      { kind: "item-opened", item: itemRef(uuid), what: { kind: "message" } },
      { kind: "text-delta", item: itemRef(uuid), text: words.join("") },
      { kind: "item-closed", item: itemRef(uuid), outcome: { kind: "done" } },
    ]
  return [...message, ...blocks.flatMap(opened)]
}

const result = (frame: Fields): readonly ProgramEvent[] => {
  const usage = fieldsOf(frame.usage)
  const inputTokens = countOf(usage.input_tokens)
  const outputTokens = countOf(usage.output_tokens)
  const counted: readonly ProgramEvent[] = inputTokens === null || outputTokens === null ? [] : [{ kind: "usage", inputTokens, outputTokens }]
  return [...counted, { kind: "turn-ended" }]
}

export const translate = (line: string): readonly ProgramEvent[] => {
  const frame = parsed(line)
  if (frame === null) return []
  if (frame.type === "system") return system(frame)
  if (frame.type === "user") return user(frame)
  if (frame.type === "assistant") return assistant(frame)
  if (frame.type === "result") return result(frame)
  return []
}

export type StopAnswer = { readonly request: string; readonly interrupt: Interrupt }

export const stopAnswer = (line: string): StopAnswer | null => {
  const frame = parsed(line)
  if (frame === null || frame.type !== "control_response") return null
  const response = fieldsOf(frame.response)
  const request = textOf(response.request_id)
  if (request === null) return null
  if (response.subtype === "success") return { request, interrupt: { kind: "accepted" } }
  const why = textOf(response.error) ?? "no reason given"
  return { request, interrupt: { kind: "refused", why: `Claude Code would not interrupt its turn: ${why}` } }
}
