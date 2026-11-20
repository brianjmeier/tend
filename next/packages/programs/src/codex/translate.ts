import type { At, Fact, FileEdit, Json } from "../../../protocol/src/index"
import { stampOf } from "../../../world/src/index"
import { contextFact } from "../facts"
import { fieldsOf, parsed, type Fields } from "../fields"
import { WindowName, itemRef, providerReason, resumeToken, type ItemKind, type ItemOutcome, type ItemRef, type ProgramEvent } from "../index"
import { tendTool } from "../server"
import { PATCH } from "./hook"

export const DECLINED = "Tend's gate declined Codex's ask for it"

export const TURN_FAILED = "Codex's turn failed."

const UNNAMED = WindowName.spelled("usage")

const SLOTS = ["primary", "secondary"] as const

const MINUTES_A_DAY = 1440

const MINUTES_AN_HOUR = 60

const USAGE_LIMIT_EXCEEDED = "usageLimitExceeded"

const textOf = (value: unknown): string | null => (typeof value === "string" ? value : null)

const countOf = (value: unknown): number | null => (typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null)

const jsonOf = (value: unknown): Json => (value === undefined ? null : (value as Json))

export type Standing = { readonly window: WindowName; readonly resets: At | null }

const resumable = (thread: unknown): readonly ProgramEvent[] => {
  const id = textOf(fieldsOf(thread).id)
  return id === null || id === "" ? [] : [{ kind: "resumable", token: resumeToken(id) }]
}

const windowName = (minutes: number | null, slot: string): WindowName => {
  if (minutes === null || minutes === 0) return WindowName.spelled(slot)
  if (minutes % MINUTES_A_DAY === 0) return WindowName.spelled(`${minutes / MINUTES_A_DAY}_day`)
  if (minutes % MINUTES_AN_HOUR === 0) return WindowName.spelled(`${minutes / MINUTES_AN_HOUR}_hour`)
  return WindowName.spelled(`${minutes}_minute`)
}

type Fullest = { readonly window: WindowName; readonly used: number; readonly resets: At | null }

const fullestOf = (params: Fields): Fullest | null => {
  const limits = fieldsOf(params.rateLimits)
  const windows = SLOTS.flatMap((slot) => {
    const window = fieldsOf(limits[slot])
    return typeof window.usedPercent === "number" ? [{ slot, used: window.usedPercent, window }] : []
  })
  const fullest = windows.reduce<(typeof windows)[number] | null>((most, window) => (most === null || window.used > most.used ? window : most), null)
  if (fullest === null) return null
  const seconds = countOf(fullest.window.resetsAt)
  return { window: windowName(countOf(fullest.window.windowDurationMins), fullest.slot), used: fullest.used, resets: seconds === null ? null : stampOf(seconds * 1000) }
}

export const standingOf = (params: Fields): Standing | null => {
  const fullest = fullestOf(params)
  return fullest === null ? null : { window: fullest.window, resets: fullest.resets }
}

const SPENT_PERCENT = 100

const warned = (params: Fields): readonly ProgramEvent[] => {
  const fullest = fullestOf(params)
  return fullest === null || fullest.used >= SPENT_PERCENT ? [] : [{ kind: "limit-warning", window: fullest.window, utilization: fullest.used / 100 }]
}

const sandboxOf = (answer: Fields): string | null => textOf(fieldsOf(answer.sandbox).type) ?? textOf(answer.sandbox)

const turnCompleted = (params: Fields, standing: Standing | null): readonly ProgramEvent[] => {
  const turn = fieldsOf(params.turn)
  const error = fieldsOf(turn.error)
  const said = textOf(error.message)
  const ended: ProgramEvent = { kind: "turn-ended" }
  if (error.codexErrorInfo === USAGE_LIMIT_EXCEEDED) {
    const window = standing ?? { window: UNNAMED, resets: null }
    return [{ kind: "model-refused", refusal: { kind: "spent", window: window.window, resets: window.resets, reason: providerReason(said ?? "") } }, ended]
  }
  const id = textOf(turn.id)
  if (id === null || (turn.status !== "failed" && said === null)) return [ended]
  const item = itemRef(id)
  const why = said ?? TURN_FAILED
  return [
    { kind: "item-opened", item, what: { kind: "message" } },
    { kind: "text-delta", item, text: why },
    { kind: "item-closed", item, outcome: { kind: "failed", why } },
    ended,
  ]
}

const pathsOf = (changes: unknown): readonly string[] => (Array.isArray(changes) ? changes.map((change) => textOf(fieldsOf(change).path) ?? "?") : [])

const changeKindOf = (change: Fields): string => textOf(change.kind) ?? textOf(fieldsOf(change.kind).type) ?? "update"

const changesSaid = (changes: unknown): string =>
  (Array.isArray(changes) ? changes : []).map(fieldsOf).map((change) => `${changeKindOf(change)} ${textOf(change.path) ?? "?"}\n${textOf(change.diff) ?? ""}`).join("\n")

const editsOf = (changes: unknown): readonly FileEdit[] =>
  (Array.isArray(changes) ? changes : []).map(fieldsOf).flatMap((change) => {
    const path = textOf(change.path)
    const diff = textOf(change.diff)
    return path === null || diff === null ? [] : [{ kind: "numbered", path, diff } as const]
  })

const called = (name: string, args: unknown): string => `${name} ${JSON.stringify(args ?? null)}`

type Tool = { readonly what: ItemKind; readonly input: Json }

const toolOf = (item: Fields): Tool | null => {
  if (item.type === "commandExecution") {
    const line = textOf(item.command)
    if (line === null) return null
    return { what: { kind: "command", line }, input: typeof item.cwd === "string" ? { command: line, cwd: item.cwd } : { command: line } }
  }
  if (item.type === "fileChange") {
    const paths = pathsOf(item.changes)
    return { what: { kind: "command", line: [PATCH, ...paths].join(" ") }, input: { paths: [...paths] } }
  }
  if (item.type === "mcpToolCall") {
    const server = textOf(item.server) ?? "mcp"
    const tool = textOf(item.tool) ?? "tool"
    const tends = tendTool(`mcp__${server}__${tool}`)
    return { what: tends === null ? { kind: "command", line: called(`${server}/${tool}`, item.arguments) } : { kind: "tool", tool: tends }, input: jsonOf(item.arguments) }
  }
  if (item.type === "dynamicToolCall") return { what: { kind: "command", line: called(textOf(item.tool) ?? "tool", item.arguments) }, input: jsonOf(item.arguments) }
  if (item.type === "webSearch") return { what: { kind: "command", line: `web_search ${textOf(item.query) ?? ""}` }, input: { query: jsonOf(item.query) } }
  if (item.type === "imageView") return { what: { kind: "command", line: `view_image ${textOf(item.path) ?? ""}` }, input: { path: jsonOf(item.path) } }
  return null
}

const named = (what: ItemKind): string => {
  if (what.kind === "command") return what.line
  if (what.kind === "tool") return what.tool
  return what.kind
}

const outcomeOf = (item: Fields, what: ItemKind): ItemOutcome => {
  if (item.status === "declined") return { kind: "blocked", why: DECLINED }
  const code = typeof item.exitCode === "number" ? item.exitCode : null
  if (item.type === "commandExecution" && code !== null && code !== 0) return { kind: "failed", why: `\`${named(what)}\` exited ${code}` }
  const failed = item.status === "failed" || (item.type === "dynamicToolCall" && item.success === false)
  if (!failed) return { kind: "done" }
  return { kind: "failed", why: textOf(fieldsOf(item.error).message) ?? `Codex says \`${named(what)}\` failed` }
}

const outputOf = (item: Fields): string | null => {
  if (item.type === "commandExecution") return textOf(item.aggregatedOutput) ?? ""
  if (item.type === "fileChange") return changesSaid(item.changes)
  if (item.type !== "mcpToolCall") return null
  const error = textOf(fieldsOf(item.error).message)
  if (error !== null) return error
  return item.result === undefined || item.result === null ? "" : JSON.stringify(item.result)
}

const WORDS: Readonly<Record<string, "message" | "thinking">> = { agentMessage: "message", reasoning: "thinking" }

const started = (item: Fields): readonly ProgramEvent[] => {
  if (item.type === "contextCompaction") return [{ kind: "compacting" }]
  const id = textOf(item.id)
  if (id === null) return []
  const ref = itemRef(id)
  const words = WORDS[textOf(item.type) ?? ""]
  if (words !== undefined) {
    const text = words === "message" ? (textOf(item.text) ?? "") : ""
    const opened: ProgramEvent = { kind: "item-opened", item: ref, what: { kind: words } }
    return text === "" ? [opened] : [opened, { kind: "text-delta", item: ref, text }]
  }
  const tool = toolOf(item)
  if (tool === null) return []
  return [{ kind: "item-opened", item: ref, what: tool.what }, { kind: "tool-input", item: ref, input: tool.input }]
}

const completed = (item: Fields): readonly ProgramEvent[] => {
  if (item.type === "contextCompaction") return [item.status === "failed" ? { kind: "compaction-failed" } : { kind: "context-reset", summary: null }]
  const id = textOf(item.id)
  if (id === null) return []
  const ref = itemRef(id)
  if (WORDS[textOf(item.type) ?? ""] !== undefined) return [{ kind: "item-closed", item: ref, outcome: { kind: "done" } }]
  const tool = toolOf(item)
  if (tool === null) return []
  const output = outputOf(item)
  const told: readonly ProgramEvent[] = output === null ? [] : [{ kind: "tool-output", item: ref, output: { kind: "whole", text: output } }]
  const outcome = outcomeOf(item, tool.what)
  const edits = item.type === "fileChange" && outcome.kind === "done" ? editsOf(item.changes) : []
  const edited: readonly ProgramEvent[] = edits.length === 0 ? [] : [{ kind: "tool-edits", item: ref, edits }]
  return [...told, ...edited, { kind: "item-closed", item: ref, outcome }]
}

const delta = (params: Fields): readonly ProgramEvent[] => {
  const id = textOf(params.itemId)
  const said = textOf(params.delta)
  return id === null || said === null || said === "" ? [] : [{ kind: "text-delta", item: itemRef(id), text: said }]
}

const partAdded = (params: Fields): readonly ProgramEvent[] => {
  const id = textOf(params.itemId)
  const index = countOf(params.summaryIndex)
  return id === null || index === null || index === 0 ? [] : [{ kind: "text-delta", item: itemRef(id), text: "\n\n" }]
}

const outputGrew = (params: Fields): readonly ProgramEvent[] => {
  const id = textOf(params.itemId)
  const said = textOf(params.delta)
  return id === null || said === null || said === "" ? [] : [{ kind: "tool-output", item: itemRef(id), output: { kind: "grew", text: said } }]
}

const usage = (params: Fields): readonly ProgramEvent[] => {
  const last = fieldsOf(fieldsOf(params.tokenUsage).last)
  const inputTokens = countOf(last.inputTokens)
  const outputTokens = countOf(last.outputTokens)
  return inputTokens === null || outputTokens === null ? [] : [{ kind: "usage", inputTokens, outputTokens }]
}

const NOTICES: Readonly<Record<string, (params: Fields, standing: Standing | null) => readonly ProgramEvent[]>> = {
  "thread/started": (params) => resumable(params.thread),
  "turn/started": () => [{ kind: "turn-started" }],
  "turn/completed": turnCompleted,
  "item/started": (params) => started(fieldsOf(params.item)),
  "item/completed": (params) => completed(fieldsOf(params.item)),
  "item/agentMessage/delta": delta,
  "item/reasoning/textDelta": delta,
  "item/reasoning/summaryTextDelta": delta,
  "item/reasoning/summaryPartAdded": partAdded,
  "item/commandExecution/outputDelta": outputGrew,
  "thread/tokenUsage/updated": usage,
  "thread/compacted": () => [{ kind: "context-reset", summary: null }],
}

const translated = (frame: Fields, standing: Standing | null): readonly ProgramEvent[] => {
  const method = textOf(frame.method)
  if (Object.hasOwn(frame, "id")) return method === null ? resumable(fieldsOf(frame.result).thread) : []
  const read = method === null || !Object.hasOwn(NOTICES, method) ? null : NOTICES[method]!
  return read === null ? [] : read(fieldsOf(frame.params), standing)
}

export const translate = (line: string): readonly ProgramEvent[] => {
  const frame = parsed(line)
  return frame === null ? [] : translated(frame, null)
}

export type Follow = (line: string) => readonly ProgramEvent[]

export const following = (): Follow => {
  const open = new Set<ItemRef>()
  let standing: Standing | null = null
  let tokens: number | null = null
  let window: number | null = null
  let sandbox: string | null = null
  let reset = false

  const factsOf = (): readonly ProgramEvent[] => {
    const facts: readonly Fact[] = [...(tokens === null ? [] : [contextFact(tokens, window)]), ...(sandbox === null ? [] : [{ id: "sandbox", label: "sandbox", value: sandbox }])]
    return facts.length === 0 ? [] : [{ kind: "facts", facts }]
  }

  const used = (params: Fields): readonly ProgramEvent[] => {
    const usage = fieldsOf(params.tokenUsage)
    const last = fieldsOf(usage.last)
    const total = countOf(last.totalTokens)
    if (total === null) return []
    tokens = Math.max(0, total - (countOf(last.reasoningOutputTokens) ?? 0))
    window = countOf(usage.modelContextWindow) ?? window
    return factsOf()
  }

  const once = (event: ProgramEvent): boolean => {
    if (event.kind === "turn-started") reset = false
    if (event.kind !== "context-reset") return true
    const first = !reset
    reset = true
    return first
  }

  const kept = (event: ProgramEvent): void => {
    if (event.kind === "item-opened") open.add(event.item)
    if (event.kind === "item-closed") open.delete(event.item)
  }

  return (line) => {
    const frame = parsed(line)
    if (frame === null) return []
    if (frame.method === "account/rateLimits/updated") standing = standingOf(fieldsOf(frame.params)) ?? standing
    if (Object.hasOwn(frame, "id") && frame.method === undefined) sandbox = sandboxOf(fieldsOf(frame.result)) ?? sandbox
    const read = translated(frame, standing).filter(once)
    const interrupted = frame.method === "turn/completed" && fieldsOf(fieldsOf(frame.params).turn).status === "interrupted"
    const left = interrupted ? [...open].map((item): ProgramEvent => ({ kind: "item-closed", item, outcome: { kind: "stopped" } })) : []
    const told = frame.method === "account/rateLimits/updated" ? warned(fieldsOf(frame.params)) : []
    const counted = frame.method === "thread/tokenUsage/updated" ? used(fieldsOf(frame.params)) : []
    const ended = frame.method === "turn/completed" ? factsOf() : []
    const said = read.filter((event) => event.kind !== "turn-ended")
    const ends = read.filter((event) => event.kind === "turn-ended")
    const events = [...left, ...told, ...said, ...counted, ...ended, ...ends]
    for (const event of events) kept(event)
    if (frame.method === "turn/completed") open.clear()
    return events
  }
}
