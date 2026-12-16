import type { FileEdit, Json } from "../../../protocol/src/index"
import { listedCommands } from "../commands"
import { unnumbered } from "../edits"
import { contextFact } from "../facts"
import { fieldsOf, isFields, numberOf, parsed, textOf, type Fields } from "../fields"
import {
  givenWords,
  itemRef,
  providerReason,
  readCall,
  usageIn,
  WindowName,
  type ItemKind,
  type ItemOutcome,
  type ItemRef,
  type ModelRefusal,
  type ProgramEvent,
} from "../index"
import { KIND_CALLS, tendToolOf, TOOL_CALLS, type Reading } from "./hook"

export const DECLINED = "Tend's gate declined Antigravity's ask for it"

export const UNNAMED = "unnamed"

const TENDS_ANY = /^mcp_(tend_[0-9a-f]{16})_(.+)$/

const MCP_OTHER = /^mcp_([^_]+(?:_[^_]+)*?)_([^_]+)$/

export const contentText = (content: unknown): string => {
  if (typeof content === "string") return content
  if (Array.isArray(content)) return content.map(contentText).filter((text) => text !== "").join("\n")
  const block = fieldsOf(content)
  if (block.type === "text") return textOf(block.text) ?? ""
  if (block.type === "content") return contentText(block.content)
  if (block.type === "diff") return `${textOf(block.path) ?? ""}\n${textOf(block.newText) ?? ""}`
  return ""
}

const WORDS: Readonly<Record<string, "message" | "thinking">> = {
  agent_message_chunk: "message",
  agent_thought_chunk: "thinking",
}

export const wordsRef = (messageId: string | null, kind: "message" | "thinking"): ItemRef =>
  itemRef(`${messageId ?? UNNAMED}.${kind}`)

const chunk = (update: Fields, kind: "message" | "thinking"): readonly ProgramEvent[] => {
  const content = fieldsOf(update.content)
  if (content.type !== "text") return []
  const item = wordsRef(textOf(update.messageId), kind)
  const text = textOf(content.text) ?? ""
  const opened: ProgramEvent = { kind: "item-opened", item, what: { kind } }
  return text === "" ? [opened] : [opened, { kind: "text-delta", item, text }]
}

const inputFieldsOf = (update: Fields): Fields => {
  if (isFields(update.rawInput) && Object.keys(update.rawInput).length > 0) return update.rawInput
  return fieldsOf(update.args)
}

const readingOf = (name: string | null, kind: string | null): Reading | null => {
  if (name !== null && Object.hasOwn(TOOL_CALLS, name)) return TOOL_CALLS[name]!
  if (kind !== null && Object.hasOwn(KIND_CALLS, kind)) return KIND_CALLS[kind]!
  return null
}

const gistOf = (reading: Reading, input: Fields, locations: unknown): string => {
  const found = reading.shows.map((field) => textOf(input[field])).find((value) => value !== null)
  if (found !== undefined && found !== null) return found
  if (Array.isArray(locations)) {
    const firstPath = locations.map((one) => textOf(fieldsOf(one).path)).find((value) => value !== null)
    if (firstPath !== undefined && firstPath !== null) return firstPath
  }
  return ""
}

const ownToolName = (server: string | null, name: string | null, title: string | null, input: Fields): string | null => {
  if (server !== null) return tendToolOf(server, name, title, input)
  if (name !== null) {
    const match = TENDS_ANY.exec(name)
    if (match !== null) return match[2]!
  }
  if (name === "call_mcp_tool") {
    const srv = textOf(input.ServerName)
    if (srv !== null && /^tend_[0-9a-f]{16}$/.test(srv)) return textOf(input.ToolName)
  }
  return null
}

const whatOf = (update: Fields, server: string | null): ItemKind => {
  const name = textOf(update.name)
  const title = textOf(update.title)
  const kind = textOf(update.kind)
  const input = inputFieldsOf(update)
  const tends = ownToolName(server, name, title, input)
  if (tends !== null) return { kind: "tool", tool: tends }

  if (name === "call_mcp_tool") {
    const srv = textOf(input.ServerName)
    const tool = textOf(input.ToolName)
    const label = srv !== null && tool !== null ? `${srv} · ${tool}` : (tool ?? name)
    return { kind: "call", does: "mcp", name, title: label, gist: givenWords(fieldsOf(input.Arguments) as Json) }
  }
  if (name !== null && name.startsWith("mcp_")) {
    const parts = MCP_OTHER.exec(name)
    const label = parts === null ? name : `${parts[1]} · ${parts[2]}`
    return { kind: "call", does: "mcp", name, title: label, gist: givenWords(input as Json) }
  }

  const label = name ?? title ?? kind ?? "tool"
  const reading = readingOf(name, kind)
  if (reading === null) return { kind: "call", does: "other", name: label, title: title ?? label, gist: givenWords(input as Json) }
  const gist = gistOf(reading, input, update.locations)
  if (reading.does === "read") return readCall(label, gist)
  return { kind: "call", does: reading.does, name: label, title: label, gist }
}

const lineOf = (what: ItemKind): string => {
  if (what.kind === "call") return what.gist === "" ? what.name : what.gist
  if (what.kind === "tool") return what.tool
  return what.kind
}

const inputOf = (update: Fields): readonly ProgramEvent[] => {
  const input = inputFieldsOf(update)
  return Object.keys(input).length > 0 ? [{ kind: "tool-input", item: itemRef(String(update.toolCallId)), input: input as Json }] : []
}

const outputText = (update: Fields): string | null => {
  if (update.content !== undefined && update.content !== null) {
    const text = contentText(update.content)
    if (text !== "") return text
  }
  if (typeof update.rawOutput === "string") return update.rawOutput
  const raw = fieldsOf(update.rawOutput)
  return textOf(raw.output) ?? textOf(raw.combinedOutput) ?? textOf(raw.combined_output) ?? textOf(raw.error)
}

const outputOf = (update: Fields): readonly ProgramEvent[] => {
  const text = outputText(update)
  return text === null ? [] : [{ kind: "tool-output", item: itemRef(String(update.toolCallId)), output: { kind: "whole", text } }]
}

const exitCodeOf = (raw: Fields): number | null => numberOf(raw.exit_code) ?? numberOf(raw.exitCode)

const outcomeOf = (update: Fields, line: string): ItemOutcome | null => {
  const raw = fieldsOf(update.rawOutput)
  if (update.status === "failed") {
    const why = textOf(raw.error) ?? outputText(update) ?? `Antigravity says \`${line}\` failed`
    return { kind: "failed", why }
  }
  if (update.status !== "completed") return null
  const exit = exitCodeOf(raw)
  return exit !== null && exit !== 0 ? { kind: "failed", why: `\`${line}\` exited ${exit}` } : { kind: "done" }
}

const closed = (update: Fields, line: string): readonly ProgramEvent[] => {
  const outcome = outcomeOf(update, line)
  return outcome === null ? [] : [{ kind: "item-closed", item: itemRef(String(update.toolCallId)), outcome }]
}

const diffEdits = (content: unknown): readonly FileEdit[] => {
  if (!Array.isArray(content)) return []
  return content.flatMap((entry) => {
    const block = fieldsOf(entry)
    if (block.type !== "diff") return []
    const path = textOf(block.path)
    if (path === null) return []
    const removed = typeof block.oldText === "string" ? block.oldText : ""
    const added = typeof block.newText === "string" ? block.newText : ""
    return [unnumbered(path, [{ removed, added }])]
  })
}

const editsOf = (update: Fields): readonly ProgramEvent[] => {
  if (update.status !== "completed") return []
  const edits = diffEdits(update.content)
  return edits.length === 0 ? [] : [{ kind: "tool-edits", item: itemRef(String(update.toolCallId)), edits }]
}

const toolCall = (update: Fields, server: string | null): readonly ProgramEvent[] => {
  if (typeof update.toolCallId !== "string" || update.toolCallId === "") return []
  const what = whatOf(update, server)
  return [{ kind: "item-opened", item: itemRef(update.toolCallId), what }, ...inputOf(update), ...outputOf(update), ...editsOf(update), ...closed(update, lineOf(what))]
}

const reshown = (update: Fields, current: ItemKind | null, server: string | null): ItemKind | null => {
  if (current !== null && current.kind !== "call") return null
  const shown = whatOf(update, server)
  const gained = shown.kind === "call" && shown.gist !== "" && (current === null || current.gist !== shown.gist || current.does !== shown.does)
  return gained ? shown : null
}

const labelForUpdate = (shown: ItemKind | null, current: ItemKind | null, update: Fields): string => {
  if (shown !== null) return lineOf(shown)
  if (current !== null) return lineOf(current)
  return textOf(update.title) ?? textOf(update.name) ?? "tool"
}

const toolCallUpdate = (update: Fields, current: ItemKind | null, server: string | null): readonly ProgramEvent[] => {
  if (typeof update.toolCallId !== "string" || update.toolCallId === "") return []
  const shown = reshown(update, current, server)
  const reopened: readonly ProgramEvent[] = shown === null ? [] : [{ kind: "item-opened", item: itemRef(update.toolCallId), what: shown }]
  const label = labelForUpdate(shown, current, update)
  return [...reopened, ...inputOf(update), ...outputOf(update), ...editsOf(update), ...closed(update, label)]
}

const used = (update: Fields): readonly ProgramEvent[] => {
  const tokens = numberOf(update.used)
  const size = numberOf(update.size)
  if (tokens === null || size === null) return []
  return [{ kind: "facts", facts: [contextFact(tokens, size)] }]
}

const compactionOf = (update: Fields): readonly ProgramEvent[] => {
  const status = textOf(update.status)
  if (status === "in_progress") return [{ kind: "compacting" }]
  if (status === "completed") {
    const text = contentText(update.summary).trim()
    return [{ kind: "context-reset", summary: text === "" ? null : text }]
  }
  if (status === "failed" || status === "cancelled") return [{ kind: "compaction-failed" }]
  return []
}

const updated = (update: Fields, current: ItemKind | null, server: string | null): readonly ProgramEvent[] => {
  const kind = textOf(update.sessionUpdate) ?? ""
  if (kind === "usage_update") return used(update)
  if (kind === "compaction_update") return compactionOf(update)
  const words = Object.hasOwn(WORDS, kind) ? WORDS[kind]! : null
  if (words !== null) return chunk(update, words)
  if (kind === "tool_call") return toolCall(update, server)
  if (kind === "tool_call_update") return toolCallUpdate(update, current, server)
  if (kind === "available_commands_update") return listedCommands(update.availableCommands)
  return []
}

const answered = (result: Fields): readonly ProgramEvent[] => {
  if (typeof result.stopReason !== "string") return []
  const usage = usageIn(fieldsOf(result.usage), "inputTokens", "outputTokens")
  const refused: readonly ProgramEvent[] = result.stopReason === "refusal" ? [{ kind: "model-refused", refusal: { kind: "content-refused" } }] : []
  return [...usage, ...refused, { kind: "turn-ended" }]
}

export const refusalOf = (code: number | null, message: string): ModelRefusal | null => {
  if (code === -32000 || /\b(authentication required|not authenticated|sign in|unauthorized|unauthenticated)\b/i.test(message)) {
    return { kind: "signed-out" }
  }
  if (/\b(quota|subscription_required|usage limit|exhausted|credits?)\b/i.test(message)) {
    return { kind: "spent", window: WindowName.spelled("usage"), resets: null, reason: providerReason(message) }
  }
  if (/\b(429|rate limit|too many requests|resource_exhausted)\b/i.test(message)) {
    return { kind: "rate-limited", resets: null }
  }
  if (/\b(529|overloaded)\b/i.test(message)) {
    return { kind: "overloaded" }
  }
  if (/\b(500|502|503|504|internal server error|service unavailable)\b/i.test(message)) {
    return { kind: "server-error" }
  }
  return null
}

const translated = (frame: Fields, current: ItemKind | null, server: string | null): readonly ProgramEvent[] => {
  if (frame.method === "session/update" && !Object.hasOwn(frame, "id")) return updated(fieldsOf(fieldsOf(frame.params).update), current, server)
  if (frame.method === undefined && Object.hasOwn(frame, "id") && isFields(frame.result)) return answered(frame.result)
  return []
}

export const translate = (line: string): readonly ProgramEvent[] => {
  const frame = parsed(line)
  return frame === null ? [] : translated(frame, null, null)
}

export type Follow = {
  heard(line: string): readonly ProgramEvent[]
  turnStarted(): void
  declined(toolCall: string): void
  failedTurn(code: number | null, why: string): readonly ProgramEvent[]
}

const isWords = (what: ItemKind): boolean => what.kind === "message" || what.kind === "thinking"

export const following = (server: string): Follow => {
  const open = new Map<ItemRef, ItemKind>()
  const declined = new Set<string>()
  let turn = 0

  const named = (item: ItemRef): ItemRef => (item.startsWith(`${UNNAMED}.`) ? itemRef(`turn-${turn}${item.slice(UNNAMED.length)}`) : item)

  const renamed = (event: ProgramEvent): ProgramEvent => {
    if (event.kind === "item-opened" || event.kind === "text-delta" || event.kind === "tool-input" || event.kind === "tool-output" || event.kind === "tool-edits") {
      return { ...event, item: named(event.item) }
    }
    if (event.kind !== "item-closed") return event
    const blocked = (event.outcome.kind === "failed" || event.outcome.kind === "done") && declined.has(event.item)
    return { ...event, item: named(event.item), outcome: blocked ? { kind: "blocked", why: DECLINED } : event.outcome }
  }

  const closing = (stopped: boolean): readonly ProgramEvent[] =>
    [...open.entries()].flatMap(([item, what]): ProgramEvent[] => {
      if (stopped) return [{ kind: "item-closed", item, outcome: { kind: "stopped" } }]
      return isWords(what) ? [{ kind: "item-closed", item, outcome: { kind: "done" } }] : []
    })

  const kept = (event: ProgramEvent): readonly ProgramEvent[] => {
    const fresh = event.kind === "item-opened" && !open.has(event.item)
    const spoken = fresh ? closing(false) : []
    for (const one of [...spoken, event]) {
      if (one.kind === "item-opened") open.set(one.item, one.what)
      if (one.kind === "item-closed") open.delete(one.item)
    }
    return [...spoken, event]
  }

  const ended = (read: readonly ProgramEvent[]): readonly ProgramEvent[] => {
    const events = read.flatMap(kept)
    if (events.some((event) => event.kind === "turn-ended")) {
      open.clear()
      declined.clear()
    }
    return events
  }

  return {
    heard: (line) => {
      const frame = parsed(line)
      if (frame === null) return []
      const update = frame.method === "session/update" && !Object.hasOwn(frame, "id") ? fieldsOf(fieldsOf(frame.params).update) : null
      const current = update !== null && typeof update.toolCallId === "string" ? (open.get(itemRef(update.toolCallId)) ?? null) : null
      const raw = translated(frame, current, server)
      const read = raw.map(renamed)
      const ends = read.some((event) => event.kind === "turn-ended")
      const left = ends ? closing(fieldsOf(frame.result).stopReason === "cancelled") : []
      return ended([...left, ...read])
    },
    turnStarted: () => {
      turn += 1
    },
    declined: (toolCallId) => {
      declined.add(toolCallId)
    },
    failedTurn: (code, why) => {
      const refusal = refusalOf(code, why)
      const item = itemRef(`turn-${turn}.failed`)
      return ended([
        ...closing(false),
        ...(refusal === null ? [] : [{ kind: "model-refused", refusal } as const]),
        { kind: "item-opened", item, what: { kind: "message" } },
        { kind: "text-delta", item, text: why },
        { kind: "item-closed", item, outcome: { kind: "failed", why } },
        { kind: "turn-ended" },
      ])
    },
  }
}
