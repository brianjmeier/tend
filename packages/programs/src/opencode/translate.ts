import type { Json } from "../../../protocol/src/index"
import { listedCommands } from "../commands"
import { pairOf, unnumbered } from "../edits"
import { fieldsOf, isFields, numberOf, parsed, textOf, type Fields } from "../fields"
import { amountOf, contextFact } from "../facts"
import { callsInCode, codeCalls, givenWords, itemRef, readCall, usageIn, type ItemKind, type ItemOutcome, type ItemRef, type MadeCall, type ProgramEvent } from "../index"
import { CALLS, type Reading } from "./hook"

export const DECLINED = "Tend's gate declined OpenCode's ask for it"

export const UNNAMED = "unnamed"

const TENDS = /^tend_[0-9a-f]{16}[._](.+)$/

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

const commandOf = (update: Fields): string | null => {
  const input = fieldsOf(update.rawInput)
  return textOf(input.command) ?? textOf(input.cmd)
}

const readingOf = (update: Fields): Reading | null => {
  const kind = textOf(update.kind) ?? ""
  return Object.hasOwn(CALLS, kind) ? CALLS[kind]! : null
}

const gistOf = (reading: Reading, update: Fields): string | null => reading.shows.map((field) => textOf(fieldsOf(update.rawInput)[field])).find((value) => value !== null) ?? null

const SKILL = "skill"

const WRITE = "write"

const shownBy = (update: Fields, name: string): ItemKind => {
  if (name === SKILL) return { kind: "call", does: "skill", name, title: name, gist: textOf(fieldsOf(update.rawInput).name) ?? "" }
  const reading = readingOf(update)
  if (reading !== null && reading.does === "read") return readCall(name, gistOf(reading, update) ?? "")
  if (reading === null) return { kind: "call", does: "other", name, title: name, gist: givenWords(fieldsOf(update.rawInput) as Json) }
  return { kind: "call", does: name === WRITE ? "write" : reading.does, name, title: name, gist: gistOf(reading, update) ?? "" }
}

const reshown = (update: Fields, title: string | null, current: ItemKind | null): ItemKind | null => {
  if (current !== null && (current.kind !== "call" || current.does === "codemode")) return null
  const shown = shownBy(update, title ?? current?.name ?? textOf(update.kind) ?? "tool")
  const gained = shown.kind === "call" && shown.gist !== "" && (current === null || current.gist !== shown.gist || current.does !== shown.does)
  return gained ? shown : null
}

const singleCodeCall = (update: Fields): { readonly tool: string; readonly input: Json | null } | null => {
  const calls = fieldsOf(fieldsOf(update.rawOutput).metadata).toolCalls
  if (Array.isArray(calls) && calls.length === 1) {
    const first = fieldsOf(calls[0])
    const named = textOf(first.tool)
    const tool = named === null ? null : tendTool(named)
    if (tool !== null) return { tool, input: isFields(first.input) ? (first.input as Json) : null }
  }
  const code = textOf(fieldsOf(update.rawInput).code)
  if (code === null) return null
  const found = [...new Set(callsInCode(code).map((call) => tendTool(call.tool)).filter((one): one is string => one !== null))]
  return found.length === 1 ? { tool: found[0]!, input: null } : null
}

const ranTool = (call: MadeCall): MadeCall => ({ ...call, tool: tendTool(call.tool) ?? call.tool })

const reportedCall = (one: unknown): readonly MadeCall[] => {
  const call = fieldsOf(one)
  const tool = textOf(call.tool)
  return tool === null ? [] : [{ tool, given: isFields(call.input) ? (call.input as Json) : null }]
}

const ranCalls = (item: ItemRef, what: ItemKind, update: Fields): readonly ProgramEvent[] => {
  if (what.kind !== "call" || what.does !== "codemode") return []
  const reported = fieldsOf(fieldsOf(update.rawOutput).metadata).toolCalls
  if (Array.isArray(reported)) return [{ kind: "inner-calls", item, calls: reported.flatMap(reportedCall).map(ranTool), from: "ran" }]
  return codeCalls(item, what, update.rawInput).map((event) => (event.kind === "inner-calls" ? { ...event, calls: event.calls.map(ranTool) } : event))
}

const isPendingExecute = (update: Fields): boolean =>
  update.status === "pending"
  && update.kind === "other"
  && textOf(update.title) === "execute"
  && (!isFields(update.rawInput) || Object.keys(update.rawInput).length === 0)

const whatOf = (update: Fields): ItemKind => {
  const title = textOf(update.title)
  const tends = title === null ? null : tendTool(title)
  if (tends !== null) return { kind: "tool", tool: tends }
  return shownBy(update, title ?? textOf(update.kind) ?? "tool")
}

const lineOf = (what: ItemKind): string => {
  if (what.kind === "call") return what.gist === "" ? what.name : what.gist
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
  const meta = fieldsOf(raw.metadata)
  if (update.status === "failed") {
    if (meta.interrupted === true) return { kind: "stopped" }
    return { kind: "failed", why: textOf(raw.error) ?? (outputText(update) || `OpenCode says \`${line}\` failed`) }
  }
  if (update.status !== "completed") return null
  if (meta.interrupted === true || (meta.exit === null && (outputText(update) ?? "").includes("User aborted the command"))) return { kind: "stopped" }
  const exit = numberOf(meta.exit) ?? numberOf(meta.exitCode)
  return exit !== null && exit !== 0 ? { kind: "failed", why: `\`${line}\` exited ${exit}` } : { kind: "done" }
}

const closed = (update: Fields, line: string): readonly ProgramEvent[] => {
  const outcome = outcomeOf(update, line)
  return outcome === null ? [] : [{ kind: "item-closed", item: itemRef(String(update.toolCallId)), outcome }]
}

const editsOf = (update: Fields): readonly ProgramEvent[] => {
  if (update.status !== "completed") return []
  const input = fieldsOf(update.rawInput)
  const meta = fieldsOf(fieldsOf(update.rawOutput).metadata)
  const path = textOf(input.filePath) ?? textOf(meta.filepath)
  if (path === null) return []
  const item = itemRef(String(update.toolCallId))
  const diff = textOf(meta.diff)
  if (diff !== null) return [{ kind: "tool-edits", item, edits: [{ kind: "numbered", path, diff }] }]
  const pair = pairOf(input, "", "content")
  return pair === null ? [] : [{ kind: "tool-edits", item, edits: [unnumbered(path, [pair])] }]
}

const toolCall = (update: Fields): readonly ProgramEvent[] => {
  if (typeof update.toolCallId !== "string" || update.toolCallId === "") return []
  const what = whatOf(update)
  return [{ kind: "item-opened", item: itemRef(update.toolCallId), what }, ...inputOf(update), ...outputOf(update), ...editsOf(update), ...closed(update, lineOf(what))]
}

const toolCallUpdate = (update: Fields, current: ItemKind | null): readonly ProgramEvent[] => {
  if (typeof update.toolCallId !== "string" || update.toolCallId === "") return []
  const command = update.kind === "execute" ? commandOf(update) : null
  const title = textOf(update.title)
  const shown = reshown(update, title, current)
  const reopened: readonly ProgramEvent[] = shown === null ? [] : [{ kind: "item-opened", item: itemRef(update.toolCallId), what: shown }]
  return [...reopened, ...inputOf(update), ...outputOf(update), ...editsOf(update), ...closed(update, command ?? title ?? (current === null ? null : lineOf(current)) ?? "tool")]
}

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

const updated = (update: Fields, current: ItemKind | null): readonly ProgramEvent[] => {
  const kind = textOf(update.sessionUpdate) ?? ""
  if (kind === "usage_update") return used(update)
  if (kind === "compaction_update") return compactionOf(update)
  const words = Object.hasOwn(WORDS, kind) ? WORDS[kind]! : null
  if (words !== null) return chunk(update, words)
  if (kind === "tool_call") return toolCall(update)
  if (kind === "tool_call_update") return toolCallUpdate(update, current)
  if (kind === "available_commands_update") return listedCommands(update.availableCommands)
  return []
}

const answered = (result: Fields): readonly ProgramEvent[] => {
  if (typeof result.stopReason !== "string") return []
  const used = usageIn(fieldsOf(result.usage), "inputTokens", "outputTokens")
  const refused: readonly ProgramEvent[] = result.stopReason === "refusal" ? [{ kind: "model-refused", refusal: { kind: "content-refused" } }] : []
  return [...used, ...refused, { kind: "turn-ended" }]
}

const translated = (frame: Fields, current: ItemKind | null): readonly ProgramEvent[] => {
  if (frame.method === "session/update" && !Object.hasOwn(frame, "id")) return updated(fieldsOf(fieldsOf(frame.params).update), current)
  if (frame.method === undefined && Object.hasOwn(frame, "id") && isFields(frame.result)) return answered(frame.result)
  return []
}

export const translate = (line: string): readonly ProgramEvent[] => {
  const frame = parsed(line)
  return frame === null ? [] : translated(frame, null)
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
  const deferred = new Map<ItemRef, Fields>()
  const declined = new Set<string>()
  let turn = 0
  let compactionSummary = ""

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

  const flushedDeferred = (): readonly ProgramEvent[] => {
    const events = [...deferred.values()].flatMap(toolCall)
    deferred.clear()
    return events
  }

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
      deferred.clear()
      declined.clear()
    }
    return events
  }

  const resolveDeferred = (item: ItemRef, update: Fields): readonly ProgramEvent[] => {
    deferred.delete(item)
    const code = singleCodeCall(update)
    const what: ItemKind = code === null ? { kind: "call", does: "codemode", name: "execute", title: "execute", gist: textOf(fieldsOf(update.rawInput).code) ?? "" } : { kind: "tool", tool: code.tool }
    const input: readonly ProgramEvent[] = code !== null && code.input !== null ? [{ kind: "tool-input", item, input: code.input }] : inputOf(update)
    return [{ kind: "item-opened", item, what }, ...input, ...ranCalls(item, what, update), ...outputOf(update), ...closed(update, lineOf(what))]
  }

  const readUpdate = (frame: Fields): readonly ProgramEvent[] => {
    const update = fieldsOf(fieldsOf(frame.params).update)
    const kind = textOf(update.sessionUpdate) ?? ""
    if (kind === "compaction_summary_chunk") {
      compactionSummary += textOf(fieldsOf(update.content).text) ?? ""
      return []
    }
    if (kind === "compaction_update") {
      const status = textOf(update.status)
      if (status === "in_progress") compactionSummary = ""
      if (status === "completed") {
        const text = contentText(update.summary).trim() || compactionSummary.trim()
        compactionSummary = ""
        return [{ kind: "context-reset", summary: text === "" ? null : text }]
      }
      if (status === "failed" || status === "cancelled") {
        compactionSummary = ""
        return [{ kind: "compaction-failed" }]
      }
    }
    if (kind === "tool_call" && typeof update.toolCallId === "string" && update.toolCallId !== "" && isPendingExecute(update)) {
      deferred.set(itemRef(update.toolCallId), update)
      return []
    }
    if (kind === "tool_call_update" && typeof update.toolCallId === "string" && update.toolCallId !== "") {
      const item = itemRef(update.toolCallId)
      if (deferred.has(item)) return resolveDeferred(item, update)
      const current = open.get(item) ?? null
      const code = current?.kind === "tool" ? singleCodeCall(update) : null
      const base = [...(current === null ? [] : ranCalls(item, current, update)), ...toolCallUpdate(update, current)]
      if (code === null || code.input === null) return base
      return [{ kind: "tool-input", item, input: code.input }, ...base]
    }
    return translated(frame, null)
  }

  return {
    heard: (line) => {
      const frame = parsed(line)
      if (frame === null) return []
      const raw = frame.method === "session/update" && !Object.hasOwn(frame, "id") ? readUpdate(frame) : translated(frame, null)
      const read = raw.map(renamed)
      const ends = read.some((event) => event.kind === "turn-ended")
      const flushed = ends ? flushedDeferred() : []
      const left = ends ? closing(fieldsOf(frame.result).stopReason === "cancelled") : []
      return ended([...flushed, ...left, ...read])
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
        ...flushedDeferred(),
        ...closing(false),
        { kind: "item-opened", item, what: { kind: "message" } },
        { kind: "text-delta", item, text: why },
        { kind: "item-closed", item, outcome: { kind: "failed", why } },
        { kind: "turn-ended" },
      ])
    },
  }
}
