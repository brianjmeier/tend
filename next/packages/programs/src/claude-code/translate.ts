import { tendTool } from "../server"
import type { Json } from "../../../protocol/src/index"
import { itemOf, itemRef, resumeToken, type Interrupt, type ItemKind, type ItemOutcome, type ItemRef, type ProgramEvent } from "../index"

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
  const item = itemRef(id)
  return [
    { kind: "tool-output", item, output: { kind: "whole", text: said(block.content) } },
    { kind: "item-closed", item, outcome: outcomeOf(frame, id, block) },
  ]
}

const user = (frame: Fields): readonly ProgramEvent[] => {
  const results = blocksOf(frame).flatMap((block) => closed(frame, block))
  if (results.length === 0 && frame.isReplay === true) return [{ kind: "turn-started" }]
  return results
}

const what = (name: string, input: Fields, given: unknown): ItemKind => {
  const tool = tendTool(name)
  if (tool !== null) return { kind: "tool", tool }
  if (AGENTS.includes(name)) return { kind: "agent", name: textOf(input.description) ?? textOf(input.subagent_type) ?? name }
  return { kind: "command", line: textOf(input.command) ?? `${name} ${JSON.stringify(given ?? null)}` }
}

const opened = (block: Fields): readonly ProgramEvent[] => {
  const id = textOf(block.id)
  const name = textOf(block.name)
  if (block.type !== "tool_use" || id === null || name === null) return []
  const item = itemRef(id)
  const asked: readonly ProgramEvent[] = block.input === undefined ? [] : [{ kind: "tool-input", item, input: block.input as Json }]
  return [{ kind: "item-opened", item, what: what(name, fieldsOf(block.input), block.input) }, ...asked]
}

const spoken = (item: ItemRef, kind: "message" | "thinking", text: string): readonly ProgramEvent[] => [
  { kind: "item-opened", item, what: { kind } },
  { kind: "text-delta", item, text },
  { kind: "item-closed", item, outcome: { kind: "done" } },
]

const joined = (blocks: readonly Fields[], type: string, field: string): string =>
  blocks.flatMap((block) => (block.type === type ? (textOf(block[field]) ?? []) : [])).join("")

const assistant = (frame: Fields): readonly ProgramEvent[] => {
  const blocks = blocksOf(frame)
  const words = joined(blocks, "text", "text")
  const thought = joined(blocks, "thinking", "thinking")
  const uuid = textOf(frame.uuid)
  const message = textOf(fieldsOf(frame.message).id)
  const thinkingRef = words === "" ? uuid : message
  const thinking = thought === "" || thinkingRef === null ? [] : spoken(itemRef(thinkingRef), "thinking", thought)
  const said = words === "" || uuid === null ? [] : spoken(itemRef(uuid), "message", words)
  return [...thinking, ...said, ...blocks.flatMap(opened)]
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

const PART_KINDS: Readonly<Record<string, "message" | "thinking">> = { text: "message", thinking: "thinking" }

const DELTA_FIELDS: Readonly<Record<string, string>> = { text_delta: "text", thinking_delta: "thinking" }

const isWords = (event: ProgramEvent): boolean => event.kind === "item-opened" && (event.what.kind === "message" || event.what.kind === "thinking")

export type Follow = (line: string) => readonly ProgramEvent[]

export const following = (): Follow => {
  let message: string | null = null
  const streamed = new Set<string>()
  const parts = new Map<number, ItemRef>()

  const started = (index: number, block: Fields): readonly ProgramEvent[] => {
    const kind = PART_KINDS[textOf(block.type) ?? ""]
    if (kind === undefined || message === null) return []
    const item = itemRef(`${message}.${index}`)
    parts.set(index, item)
    const first = textOf(block.text) ?? textOf(block.thinking) ?? ""
    return [{ kind: "item-opened", item, what: { kind } }, ...(first === "" ? [] : [{ kind: "text-delta", item, text: first } as const])]
  }

  const grown = (index: number, delta: Fields): readonly ProgramEvent[] => {
    const item = parts.get(index)
    const field = DELTA_FIELDS[textOf(delta.type) ?? ""]
    const text = field === undefined ? null : textOf(delta[field])
    return item === undefined || text === null || text === "" ? [] : [{ kind: "text-delta", item, text }]
  }

  const stopped = (index: number): readonly ProgramEvent[] => {
    const item = parts.get(index)
    if (item === undefined) return []
    parts.delete(index)
    return [{ kind: "item-closed", item, outcome: { kind: "done" } }]
  }

  const stream = (event: Fields): readonly ProgramEvent[] => {
    const index = countOf(event.index)
    if (event.type === "message_start") {
      message = textOf(fieldsOf(event.message).id)
      if (message !== null) streamed.add(message)
      parts.clear()
      return []
    }
    if (index === null) return []
    if (event.type === "content_block_start") return started(index, fieldsOf(event.content_block))
    if (event.type === "content_block_delta") return grown(index, fieldsOf(event.delta))
    if (event.type === "content_block_stop") return stopped(index)
    return []
  }

  return (line) => {
    const frame = parsed(line)
    if (frame === null) return []
    if (frame.type === "stream_event") return typeof frame.parent_tool_use_id === "string" ? [] : stream(fieldsOf(frame.event))
    const read = translate(line)
    const id = textOf(fieldsOf(frame.message).id)
    if (frame.type !== "assistant" || id === null || !streamed.has(id)) return read
    const said = new Set(read.filter(isWords).flatMap((event) => itemOf(event) ?? []))
    return read.filter((event) => !said.has(itemOf(event) ?? itemRef("")))
  }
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
