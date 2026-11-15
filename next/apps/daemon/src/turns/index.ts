import type { TendyId, ToolOutcome, TranscriptRow, WorkState } from "../../../../packages/protocol/src/index"
import type { ItemKind, ItemRef, ProgramEvent } from "../../../../packages/programs/src/index"

export type CallOf = (programTool: string) => string

export type Turns = {
  said(tendy: TendyId, words: string): void
  heard(tendy: TendyId, event: ProgramEvent): void
  running(tendy: TendyId): boolean
  transcript(tendy: TendyId): readonly TranscriptRow[]
  state(tendy: TendyId): WorkState
  line(tendy: TendyId): string
}

type Slot =
  | { readonly kind: "person"; readonly words: string }
  | { readonly kind: "agent"; readonly item: ItemRef; words: string; open: boolean }
  | { readonly kind: "tool"; readonly item: ItemRef; readonly tool: string; outcome: ToolOutcome | null }

type Conversation = { readonly slots: Slot[]; readonly seen: Set<ItemRef>; running: boolean }

const toolNamed = (what: ItemKind, callOf: CallOf): string => {
  if (what.kind === "tool") return callOf(what.tool)
  if (what.kind === "command") return "command"
  if (what.kind === "agent") return what.name
  return "message"
}

const opened = (item: ItemRef, what: ItemKind, callOf: CallOf): Slot =>
  what.kind === "message" ? { kind: "agent", item, words: "", open: true } : { kind: "tool", item, tool: toolNamed(what, callOf), outcome: null }

const isOpen = (slot: Slot): boolean => (slot.kind === "agent" && slot.open) || (slot.kind === "tool" && slot.outcome === null)

const shown = (slot: Slot): TranscriptRow | null => {
  if (isOpen(slot)) return null
  if (slot.kind === "person") return { kind: "person", words: slot.words }
  if (slot.kind === "agent") return { kind: "agent", words: slot.words }
  return { kind: "tool", tool: slot.tool, outcome: slot.outcome ?? "blocked" }
}

const rest = (conversation: Conversation): void => {
  conversation.running = false
  for (const slot of conversation.slots) {
    if (slot.kind === "agent") slot.open = false
    if (slot.kind === "tool" && slot.outcome === null) slot.outcome = "blocked"
  }
}

const slotOf = (conversation: Conversation, item: ItemRef): Slot | null =>
  conversation.slots.find((slot) => slot.kind !== "person" && slot.item === item) ?? null

export const turns = (callOf: CallOf, touched: () => void): Turns => {
  const conversations = new Map<TendyId, Conversation>()
  const of = (tendy: TendyId): Conversation => {
    const found = conversations.get(tendy)
    if (found !== undefined) return found
    const made: Conversation = { slots: [], seen: new Set(), running: false }
    conversations.set(tendy, made)
    return made
  }

  const read = (conversation: Conversation, event: ProgramEvent): void => {
    if (event.kind === "turn-started") conversation.running = true
    if (event.kind === "turn-ended" || event.kind === "exited") rest(conversation)
    if (event.kind === "item-opened" && !conversation.seen.has(event.item)) {
      conversation.seen.add(event.item)
      conversation.slots.push(opened(event.item, event.what, callOf))
    }
    const slot = event.kind === "text-delta" || event.kind === "item-closed" ? slotOf(conversation, event.item) : null
    if (slot?.kind === "agent" && slot.open && event.kind === "text-delta") slot.words += event.text
    if (slot?.kind === "agent" && event.kind === "item-closed") slot.open = false
    if (slot?.kind === "tool" && slot.outcome === null && event.kind === "item-closed") slot.outcome = event.outcome.kind
  }

  return {
    said: (tendy, words) => {
      of(tendy).slots.push({ kind: "person", words })
      touched()
    },
    heard: (tendy, event) => {
      read(of(tendy), event)
      touched()
    },
    running: (tendy) => of(tendy).running,
    transcript: (tendy) => of(tendy).slots.flatMap((slot) => {
      const row = shown(slot)
      return row === null ? [] : [row]
    }),
    state: (tendy) => (of(tendy).running ? { kind: "working", verb: "working" } : { kind: "idle" }),
    line: (tendy) => {
      const said = of(tendy).slots.filter((slot): slot is Extract<Slot, { readonly kind: "agent" }> => slot.kind === "agent" && !slot.open)
      return said.at(-1)?.words ?? ""
    },
  }
}
