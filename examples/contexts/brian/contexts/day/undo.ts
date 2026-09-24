// undo.ts — the edit history ⌘Z walks: one entry per act of Brian's hand, holding every block and every row of Later the act touched as each stood before and after, so an act that moved four blocks, or took a block out of today into Later, goes back as one; a position in it, undo walking back and redo forward, a fresh act dropping everything ahead; 200 entries at most, the oldest falling off, never reset at the day's turn. A step is a unit: its outbound half (the calendar's writes) goes first and the local half follows, and a step whose outbound failed lands nothing and says why. Types from block, later, memory and time. No Tend import; nothing here reaches node.

import type { Block, BlockName } from "./block"
import type { LaterRow } from "./later"
import type { State } from "./memory"
import type { Instant } from "./time"

/** What an act did to one collection: each thing it touched as it stood before and as it stood after — absent from one side, it was added or taken away. */
export type Sides<T> = { before: T[]; after: T[] }
/** One act: the words the corner names it by, every block it touched before and after, and every row of Later. */
export type Entry = { what: string; before: Block[]; after: Block[]; later: Sides<LaterRow> }

export const LATER_UNTOUCHED: Sides<LaterRow> = { before: [], after: [] }
export type Direction = "undo" | "redo"
/** The last thing the stack saw: an act, or a step either way — refused with its reason when its outbound failed — and the blocks it touched. */
export type Last = { kind: "act" | Direction; isRefused: boolean; what: string; reason: string; ids: string[]; at: Instant }
/** Behind the position, what undo takes back; at it and ahead, what redo puts again. */
export type UndoStack = { entries: Entry[]; position: number; last: Last }

export const UNDO_HEIGHT = 200

export const NO_LAST: Last = { kind: "act", isRefused: false, what: "", reason: "", ids: [], at: 0 }
export const EMPTY_UNDO: UndoStack = { entries: [], position: 0, last: NO_LAST }

/** A step either way: the entry it walks over, the side of it the step puts back — its blocks and its rows of Later — and the position it leaves. */
export type Step = { direction: Direction; entry: Entry; to: Block[]; laterTo: LaterRow[]; position: number }

export const NO_STEP: Step = { direction: "undo", entry: { what: "", before: [], after: [], later: LATER_UNTOUCHED }, to: [], laterTo: [], position: 0 }

/** The calls a step's outbound half makes, one per block it touched, by the calendar seam's own verbs. */
export type Outbound = { kind: "blockCut" | "blockMoved" | "blockDropped"; block: Block }

const idsIn = (sides: Sides<{ id: string }>): string[] => [...new Set([...sides.before, ...sides.after].map((each) => each.id))]
const blockIdsOf = (entry: Entry): Set<string> => new Set(idsIn(entry))
const idsOf = (entry: Entry): string[] => [...new Set([...idsIn(entry), ...idsIn(entry.later)])]

/** The day after an act, its entry pushed at the position: everything ahead of the position dropped, the oldest entry past the height fallen off. */
export const acted = (before: State, after: State, entry: Entry, at: Instant): State => {
  const entries = [...before.undo.entries.slice(0, before.undo.position), entry].slice(-UNDO_HEIGHT)
  return { ...after, undo: { entries, position: entries.length, last: { kind: "act", isRefused: false, what: entry.what, reason: "", ids: idsOf(entry), at } } }
}

export const stepOf = (stack: UndoStack, direction: Direction): Step => {
  if (direction === "undo") {
    const entry = stack.entries[stack.position - 1]
    if (entry === undefined) return NO_STEP
    return { direction, entry, to: entry.before, laterTo: entry.later.before, position: stack.position - 1 }
  }
  const entry = stack.entries[stack.position]
  if (entry === undefined) return NO_STEP
  return { direction, entry, to: entry.after, laterTo: entry.later.after, position: stack.position + 1 }
}

/** A collection with a step's side put back: each thing it touched as that side had it, keeping the name the publisher gave it since; one that side lacks gone, one only that side has added. */
const putBack = <T extends { id: string; name: BlockName }>(standing: readonly T[], touched: ReadonlySet<string>, to: readonly T[]): T[] => {
  const wanted = new Map(to.map((each) => [each.id, each]))
  const present = new Set(standing.map((each) => each.id))
  const kept = standing.flatMap((each) => {
    const target = wanted.get(each.id)
    if (!touched.has(each.id)) return [each]
    if (target === undefined) return []
    return [{ ...target, name: each.name }]
  })
  return [...kept, ...to.filter((each) => !present.has(each.id))]
}

const blocksAfter = (blocks: readonly Block[], step: Step): Block[] => putBack(blocks, blockIdsOf(step.entry), step.to)

export const PAST: Record<Direction, string> = { undo: "undone", redo: "redone" }

export const steppedState = (state: State, step: Step, at: Instant): State => {
  if (step === NO_STEP) return state
  return {
    ...state,
    blocks: blocksAfter(state.blocks, step),
    later: putBack(state.later, new Set(idsIn(step.entry.later)), step.laterTo),
    log: [...state.log, { at, what: `${PAST[step.direction]} · ${step.entry.what}` }],
    undo: { ...state.undo, position: step.position, last: { kind: step.direction, isRefused: false, what: step.entry.what, reason: "", ids: idsOf(step.entry), at } },
  }
}

/** A step whose outbound half failed: nothing of it lands, the position stays, and the reason stands on the rows it touched. */
export const refusedStep = (state: State, step: Step, reason: string, at: Instant): State => ({
  ...state,
  undo: { ...state.undo, last: { kind: step.direction, isRefused: true, what: step.entry.what, reason, ids: idsOf(step.entry), at } },
})

/** What the calendar is told for a step, before anything lands here: each block the step touched as it will stand — moved where it stands now, cut where it does not — and dropped where the step takes it away. */
export const outboundOf = (blocks: readonly Block[], step: Step): Outbound[] => {
  const touched = blockIdsOf(step.entry)
  const standing = new Set(blocks.map((block) => block.id))
  const next = blocksAfter(blocks, step).filter((block) => touched.has(block.id))
  const staying = new Set(next.map((block) => block.id))
  const puts = next.map((block): Outbound => ({ kind: standing.has(block.id) ? "blockMoved" : "blockCut", block }))
  const drops = blocks.filter((block) => touched.has(block.id) && !staying.has(block.id)).map((block): Outbound => ({ kind: "blockDropped", block }))
  return [...puts, ...drops]
}
