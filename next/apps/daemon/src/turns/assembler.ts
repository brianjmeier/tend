import type { ToolOutcome, TranscriptRow } from "../../../../packages/protocol/src/index"
import type { ItemKind, ItemRef, ProgramEvent } from "../../../../packages/programs/src/index"

type Slot =
  | { readonly kind: "agent"; words: string }
  | { readonly kind: "tool"; readonly tool: string; readonly background: boolean }

export type Assembler = {
  read(event: ProgramEvent): readonly TranscriptRow[]
  rest(): readonly TranscriptRow[]
  holding(): boolean
  programIdle(): boolean
  resting(): boolean
}

const toolNamed = (what: ItemKind, callOf: (programTool: string) => string): string => {
  if (what.kind === "tool") return callOf(what.tool)
  if (what.kind === "command") return "command"
  if (what.kind === "agent") return what.name
  return "message"
}

const opened = (what: ItemKind, callOf: (programTool: string) => string): Slot =>
  what.kind === "message" ? { kind: "agent", words: "" } : { kind: "tool", tool: toolNamed(what, callOf), background: what.kind === "agent" }

const shown = (slot: Slot, outcome: ToolOutcome): TranscriptRow =>
  slot.kind === "agent" ? { kind: "agent", words: slot.words } : { kind: "tool", tool: slot.tool, outcome }

export const assembler = (callOf: (programTool: string) => string): Assembler => {
  const open = new Map<ItemRef, Slot>()
  const closed = new Set<ItemRef>()
  let over = false

  const agents = (): number => [...open.values()].filter((slot) => slot.kind === "tool" && slot.background).length

  const read = (event: ProgramEvent): readonly TranscriptRow[] => {
    if (event.kind === "turn-started") over = false
    if (event.kind === "turn-ended") over = true
    if (event.kind === "exited") {
      const left = rest()
      over = true
      return left
    }
    if (event.kind === "item-opened" && !open.has(event.item) && !closed.has(event.item)) open.set(event.item, opened(event.what, callOf))
    const slot = event.kind === "text-delta" || event.kind === "item-closed" ? (open.get(event.item) ?? null) : null
    if (slot?.kind === "agent" && event.kind === "text-delta") slot.words += event.text
    if (slot === null || event.kind !== "item-closed") return []
    open.delete(event.item)
    closed.add(event.item)
    return [shown(slot, event.outcome.kind)]
  }

  const rest = (): readonly TranscriptRow[] => {
    const left = [...open.entries()]
    open.clear()
    over = false
    for (const [item] of left) closed.add(item)
    return left.map(([, slot]) => shown(slot, "blocked"))
  }

  return {
    read,
    rest,
    holding: () => agents() > 0,
    programIdle: () => over && agents() > 0,
    resting: () => over && agents() === 0,
  }
}
