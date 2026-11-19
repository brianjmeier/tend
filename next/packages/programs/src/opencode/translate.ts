import type { Json } from "../../../protocol/src/index"
import { commandsOf, UNSAID } from "../commands"
import { fieldsOf, isFields, parsed, type Fields } from "../fields"
import { amountOf, contextFact } from "../facts"
import { itemRef, type ItemKind, type ItemOutcome, type ItemRef, type ProgramEvent } from "../index"

export const DECLINED = "Tend's gate declined OpenCode's ask for it"

export const UNNAMED = "unnamed"

const textOf = (value: unknown): string | null => (typeof value === "string" ? value : null)

const countOf = (value: unknown): number | null => (typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null)

const TENDS = /^tend_[0-9a-f]{16}_(.+)$/

export const tendTool = (name: string): string | null => TENDS.exec(name)?.[1] ?? null

export const contentText = (content: unknown): string => {
  if (typeof content === "string") return content
  if (Array.isArray(content)) return content.map(contentText).filter((text) => text !== "").join("\n")
  const block = fieldsOf(content)
  if (block.type === "text") return textOf(block.text) ?? ""
  if (block.type === "content") return contentText(block.content)
  if (block.type === "diff") return `${textOf(block.path) ?? ""}\n${textOf(block.newText) ?? ""}`
  return ""
}

const WORDS: Readonly<Record<string, "message" | "thinking">> = { agent_message_chunk: "message", agent_thought_chunk: "thinking" }

export const wordsRef = (messageId: string | null, kind: "message" | "thinking"): ItemRef => itemRef(`${messageId ?? UNNAMED}.${kind}`)

const chunk = (update: Fields, kind: "message" | "thinking"): readonly ProgramEvent[] => {
  const content = fieldsOf(update.content)
  if (content.type !== "text") return []
  const item = wordsRef(textOf(update.messageId), kind)
  const text = textOf(content.text) ?? ""
  const opened: ProgramEvent = { kind: "item-opened", item, what: { kind } }
  return text === "" ? [opened] : [opened, { kind: "text-delta", item, text }]
}

const commandOf = (update: Fields): string | null => textOf(fieldsOf(update.rawInput).command)

const whatOf = (update: Fields): ItemKind => {
  const title = textOf(update.title)
  const tends = title === null ? null : tendTool(title)
  if (tends !== null) return { kind: "tool", tool: tends }
  if (update.kind === "execute") return { kind: "command", line: commandOf(update) ?? title ?? "bash" }
  return { kind: "command", line: title ?? textOf(update.kind) ?? "tool" }
}

const lineOf = (what: ItemKind): string => {
  if (what.kind === "command") return what.line
  if (what.kind === "tool") return what.tool
  return what.kind
}

const inputOf = (update: Fields): readonly ProgramEvent[] => {
  const input = update.rawInput
  return isFields(input) && Object.keys(input).length > 0 ? [{ kind: "tool-input", item: itemRef(String(update.toolCallId)), input: input as Json }] : []
}

const outputText = (update: Fields): string | null => {
  if (update.content !== undefined && update.content !== null) return contentText(update.content)
  const raw = fieldsOf(update.rawOutput)
  return textOf(raw.output) ?? textOf(raw.error)
}

const outputOf = (update: Fields): readonly ProgramEvent[] => {
  const text = outputText(update)
  return text === null ? [] : [{ kind: "tool-output", item: itemRef(String(update.toolCallId)), output: { kind: "whole", text } }]
}

const outcomeOf = (update: Fields, line: string): ItemOutcome | null => {
  const raw = fieldsOf(update.rawOutput)
  if (update.status === "failed") {
    if (fieldsOf(raw.metadata).interrupted === true) return { kind: "stopped" }
    return { kind: "failed", why: textOf(raw.error) ?? (outputText(update) || `OpenCode says \`${line}\` failed`) }
  }
  if (update.status !== "completed") return null
  const exit = fieldsOf(raw.metadata).exit
  return typeof exit === "number" && exit !== 0 ? { kind: "failed", why: `\`${line}\` exited ${exit}` } : { kind: "done" }
}

const closed = (update: Fields, line: string): readonly ProgramEvent[] => {
  const outcome = outcomeOf(update, line)
  return outcome === null ? [] : [{ kind: "item-closed", item: itemRef(String(update.toolCallId)), outcome }]
}

const toolCall = (update: Fields): readonly ProgramEvent[] => {
  if (typeof update.toolCallId !== "string" || update.toolCallId === "") return []
  const what = whatOf(update)
  return [{ kind: "item-opened", item: itemRef(update.toolCallId), what }, ...inputOf(update), ...outputOf(update), ...closed(update, lineOf(what))]
}

const toolCallUpdate = (update: Fields): readonly ProgramEvent[] => {
  if (typeof update.toolCallId !== "string" || update.toolCallId === "") return []
  const command = update.kind === "execute" ? commandOf(update) : null
  const reopened: readonly ProgramEvent[] = command === null ? [] : [{ kind: "item-opened", item: itemRef(update.toolCallId), what: { kind: "command", line: command } }]
  return [...reopened, ...inputOf(update), ...outputOf(update), ...closed(update, command ?? textOf(update.title) ?? "tool")]
}

const numberOf = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null)

const DOLLARS = "USD"

const used = (update: Fields): readonly ProgramEvent[] => {
  const tokens = numberOf(update.used)
  const size = numberOf(update.size)
  if (tokens === null || size === null) return []
  const cost = fieldsOf(update.cost)
  const amount = numberOf(cost.amount)
  const currency = textOf(cost.currency)
  const sign = currency === null || currency === DOLLARS ? "$" : `${currency} `
  const costs = amount === null || amount <= 0 ? [] : [{ id: "cost", label: "cost", value: `${sign}${amountOf(amount)}` }]
  return [{ kind: "facts", facts: [contextFact(tokens, size), ...costs] }]
}

const listed = (value: unknown): readonly ProgramEvent[] => {
  const commands = commandsOf(value, UNSAID)
  return commands === null ? [] : [{ kind: "commands", commands }]
}

const updated = (update: Fields): readonly ProgramEvent[] => {
  const kind = textOf(update.sessionUpdate) ?? ""
  if (kind === "usage_update") return used(update)
  const words = Object.hasOwn(WORDS, kind) ? WORDS[kind]! : null
  if (words !== null) return chunk(update, words)
  if (kind === "tool_call") return toolCall(update)
  if (kind === "tool_call_update") return toolCallUpdate(update)
  if (kind === "available_commands_update") return listed(update.availableCommands)
  return []
}

const answered = (result: Fields): readonly ProgramEvent[] => {
  if (typeof result.stopReason !== "string") return []
  const usage = fieldsOf(result.usage)
  const inputTokens = countOf(usage.inputTokens)
  const outputTokens = countOf(usage.outputTokens)
  const used: readonly ProgramEvent[] = inputTokens === null || outputTokens === null ? [] : [{ kind: "usage", inputTokens, outputTokens }]
  const refused: readonly ProgramEvent[] = result.stopReason === "refusal" ? [{ kind: "model-refused", refusal: { kind: "content-refused" } }] : []
  return [...used, ...refused, { kind: "turn-ended" }]
}

const translated = (frame: Fields): readonly ProgramEvent[] => {
  if (frame.method === "session/update" && !Object.hasOwn(frame, "id")) return updated(fieldsOf(fieldsOf(frame.params).update))
  if (frame.method === undefined && Object.hasOwn(frame, "id") && isFields(frame.result)) return answered(frame.result)
  return []
}

export const translate = (line: string): readonly ProgramEvent[] => {
  const frame = parsed(line)
  return frame === null ? [] : translated(frame)
}

export type Follow = {
  heard(line: string): readonly ProgramEvent[]
  turnStarted(): void
  declined(toolCall: string): void
  failedTurn(why: string): readonly ProgramEvent[]
}

const isWords = (what: ItemKind): boolean => what.kind === "message" || what.kind === "thinking"

export const following = (): Follow => {
  const open = new Map<ItemRef, ItemKind>()
  const declined = new Set<string>()
  let turn = 0

  const named = (item: ItemRef): ItemRef => (item.startsWith(`${UNNAMED}.`) ? itemRef(`turn-${turn}${item.slice(UNNAMED.length)}`) : item)

  const renamed = (event: ProgramEvent): ProgramEvent => {
    if (event.kind === "item-opened" || event.kind === "text-delta" || event.kind === "tool-input" || event.kind === "tool-output") return { ...event, item: named(event.item) }
    if (event.kind !== "item-closed") return event
    const blocked = event.outcome.kind === "failed" && declined.has(event.item)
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
      const read = translated(frame).map(renamed)
      const ends = read.some((event) => event.kind === "turn-ended")
      const left = ends ? closing(fieldsOf(frame.result).stopReason === "cancelled") : []
      return ended([...left, ...read])
    },
    turnStarted: () => {
      turn += 1
    },
    declined: (toolCall) => {
      declined.add(toolCall)
    },
    failedTurn: (why) => {
      const item = itemRef(`turn-${turn}.failed`)
      return ended([
        ...closing(false),
        { kind: "item-opened", item, what: { kind: "message" } },
        { kind: "text-delta", item, text: why },
        { kind: "item-closed", item, outcome: { kind: "failed", why } },
        { kind: "turn-ended" },
      ])
    },
  }
}
