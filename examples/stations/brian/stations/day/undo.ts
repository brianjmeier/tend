// undo.ts — the edit history ⌘Z walks: one entry per act of Brian's hand, holding every block, every row of Later and every back-burner stamp the act touched as each stood before and after, so an act that moved four blocks, or took a block out of today into Later, goes back as one; a position in it, undo walking back and redo forward, a fresh act dropping everything ahead; 200 entries at most, the oldest falling off, never reset at the day's turn. A step is a unit: its outbound half (the calendar's writes) goes first and the local half follows, and a step whose outbound failed lands nothing and says why. A Take outside the blocks undoes too: a Goal put back as it stood, a thing taken off tonight's list, a spec Backlog is asked to withdraw — which no redo files again —, a blocker Backlog is asked to put back, a retrospective the Retrospective is asked to stop and archive — asked first, and never asked again by redo (Brian, 2026-10-01). Types from block, focus, goal, later, memory, night, time and unblock. Imports log, spec. No Tend import; nothing here reaches node.

import type { Block, BlockName } from "./block"
import type { AfkWindow } from "./afk"
import type { DayProposal } from "./assistant-proposal"
import type { FocusStamp } from "./focus"
import type { Goal } from "./goal"
import type { LaterRow } from "./later"
import { lineOf, NO_REFERENCE, refersTo, type Refers } from "./log"
import type { State } from "./memory"
import type { TonightItem } from "./night"
import { withdrawingSpecs, type SpecAsk } from "./spec"
import type { UnblockAsk } from "./unblock"
import type { Instant, PlanningDay } from "./time"

/** What an act did to one collection: each thing it touched as it stood before and as it stood after — absent from one side, it was added or taken away. */
export type Sides<T> = { before: T[]; after: T[] }
/** A retrospective's Take, by the proposal it took (friction.ts), and the title of the station it is on. */
export type RetrospectTake = { id: string; title: string }
/** One act: the words the corner names it by, every block it touched before and after, every row of Later, every back-burner stamp, and — for a Take — the assistant's proposal it took (ruling 13), and what a Take outside the day's blocks touched (needs-you rulings: every Take undoes): a Goal as it stood, a thing on tonight's list, a spec asked of Backlog. */
export type RuleStamp = { rule: string; day: PlanningDay }
export type Entry = { what: string; before: Block[]; after: Block[]; later: Sides<LaterRow>; focus: Sides<FocusStamp>; rules?: Sides<RuleStamp>; afk?: Sides<AfkWindow>; proposals?: Sides<DayProposal>; goals?: Sides<Goal>; tonight?: Sides<TonightItem>; specs?: Sides<SpecAsk>; unblocks?: Sides<UnblockAsk>; retrospects?: Sides<RetrospectTake> }
/** An act as its author hands it over: the collections it left alone may go unsaid. */
export type Act = { what: string; before: Block[]; after: Block[]; later?: Sides<LaterRow>; focus?: Sides<FocusStamp>; rules?: Sides<RuleStamp>; afk?: Sides<AfkWindow>; goals?: Sides<Goal>; tonight?: Sides<TonightItem>; specs?: Sides<SpecAsk>; unblocks?: Sides<UnblockAsk>; retrospects?: Sides<RetrospectTake> }

export const LATER_UNTOUCHED: Sides<LaterRow> = { before: [], after: [] }
export const FOCUS_UNTOUCHED: Sides<FocusStamp> = { before: [], after: [] }
export type Direction = "undo" | "redo"
/** The last thing the stack saw: an act, or a step either way — refused with its reason when its outbound failed — and the blocks it touched. */
export type Last = { kind: "act" | Direction; isRefused: boolean; what: string; reason: string; ids: string[]; at: Instant }
/** Behind the position, what undo takes back; at it and ahead, what redo puts again. */
export type UndoStack = { entries: Entry[]; position: number; last: Last }

export const UNDO_HEIGHT = 200

export const NO_LAST: Last = { kind: "act", isRefused: false, what: "", reason: "", ids: [], at: 0 }
export const EMPTY_UNDO: UndoStack = { entries: [], position: 0, last: NO_LAST }

/** A step either way: the entry it walks over, the side of it the step puts back — its blocks and its rows of Later — and the position it leaves. */
export type Step = { direction: Direction; entry: Entry; to: Block[]; laterTo: LaterRow[]; focusTo: FocusStamp[]; position: number }

export const NO_STEP: Step = { direction: "undo", entry: { what: "", before: [], after: [], later: LATER_UNTOUCHED, focus: FOCUS_UNTOUCHED }, to: [], laterTo: [], focusTo: [], position: 0 }

/** The calls a step's outbound half makes, one per block it touched, by the calendar seam's own verbs. */
export type Outbound = { kind: "blockCut" | "blockMoved" | "blockDropped"; block: Block }

const idsIn = (sides: Sides<{ id: string }>): string[] => [...new Set([...sides.before, ...sides.after].map((each) => each.id))]
const stampedIn = (sides: Sides<FocusStamp>): string[] => [...sides.before, ...sides.after].map((stamp) => stamp.block)
const idsOf = (entry: Entry): string[] => [...new Set([...idsIn(entry), ...idsIn(entry.later), ...stampedIn(entry.focus)])]

const entryOf = (act: Act): Entry => ({
  what: act.what, before: act.before, after: act.after, later: act.later ?? LATER_UNTOUCHED, focus: act.focus ?? FOCUS_UNTOUCHED,
  ...(act.rules === undefined ? {} : { rules: act.rules }), ...(act.afk === undefined ? {} : { afk: act.afk }),
  ...(act.goals === undefined ? {} : { goals: act.goals }), ...(act.tonight === undefined ? {} : { tonight: act.tonight }), ...(act.specs === undefined ? {} : { specs: act.specs }),
  ...(act.unblocks === undefined ? {} : { unblocks: act.unblocks }), ...(act.retrospects === undefined ? {} : { retrospects: act.retrospects }),
})

/** The day after an act, its entry pushed at the position: everything ahead of the position dropped, the oldest entry past the height fallen off. */
export const acted = (before: State, after: State, act: Act, at: Instant): State => {
  const entry = entryOf(act)
  const entries = [...before.undo.entries.slice(0, before.undo.position), entry].slice(-UNDO_HEIGHT)
  return { ...after, undo: { entries, position: entries.length, last: { kind: "act", isRefused: false, what: entry.what, reason: "", ids: idsOf(entry), at } } }
}

export const stepOf = (stack: UndoStack, direction: Direction): Step => {
  if (direction === "undo") {
    const entry = stack.entries[stack.position - 1]
    if (entry === undefined) return NO_STEP
    return { direction, entry, to: entry.before, laterTo: entry.later.before, focusTo: entry.focus.before, position: stack.position - 1 }
  }
  const entry = stack.entries[stack.position]
  if (entry === undefined) return NO_STEP
  return { direction, entry, to: entry.after, laterTo: entry.later.after, focusTo: entry.focus.after, position: stack.position + 1 }
}

/** A collection with a step's side put back: each thing it touched as that side had it, keeping the name the publisher gave it since; one that side lacks gone, one only that side has added. */
const putBack = <T extends { id: string; name: BlockName }>(standing: readonly T[], sides: Sides<T>, to: readonly T[]): T[] => {
  const touched = new Set(idsIn(sides))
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

/** The back-burner stamps with a step's side put back: each block's stamp as that side had it, none where it had none. */
const stampsPutBack = (standing: readonly FocusStamp[], sides: Sides<FocusStamp>, to: readonly FocusStamp[]): FocusStamp[] => {
  const touched = new Set(stampedIn(sides))
  return [...standing.filter((stamp) => !touched.has(stamp.block)), ...to]
}

const rulesPutBack = (standing: Readonly<Record<string, PlanningDay>>, sides: Sides<RuleStamp>, to: readonly RuleStamp[]): Record<string, PlanningDay> => {
  const next = { ...standing }
  for (const { rule } of [...sides.before, ...sides.after]) delete next[rule]
  for (const { rule, day } of to) next[rule] = day
  return next
}

const afkPutBack = (standing: readonly AfkWindow[], sides: Sides<AfkWindow>, to: readonly AfkWindow[], newId: () => string): AfkWindow[] => {
  const touched = new Set([...sides.before, ...sides.after].map((window) => window.id))
  const current = new Map(standing.map((window) => [window.id, window]))
  const putBack = to.map((window) => window.to === undefined
    ? { ...window, epoch: newId() }
    : { ...window, epoch: current.get(window.id)?.epoch ?? window.epoch })
  return [...standing.filter((window) => !touched.has(window.id)), ...putBack]
}

/** Ruling 13: undoing a Take puts the proposal back on the plate; redoing it takes it off again. */
const proposalsPutBack = (standing: readonly DayProposal[], sides: Sides<DayProposal>, to: readonly DayProposal[]): DayProposal[] => {
  const touched = new Set(idsIn(sides))
  return [...standing.filter((proposal) => !touched.has(proposal.id)), ...to]
}

/** A Goal a step takes away leaves the blocks and rows of Later attached to it unattached; one an approved suggestion names stays. */
const goalsPutBack = (state: State, sides: Sides<Goal>, to: readonly Goal[]): Pick<State, "goals" | "blocks" | "later"> => {
  const touched = new Set(idsIn(sides))
  const named = new Set(state.goalProposals.flatMap((proposal) => (proposal.status === "approved" ? [proposal.approvedGoalId] : [])))
  const wanted = new Set(to.map((goal) => goal.id))
  const kept = state.goals.filter((goal) => !touched.has(goal.id) || (named.has(goal.id) && !wanted.has(goal.id)))
  const goals = [...kept.filter((goal) => !wanted.has(goal.id)), ...to]
  const standing = new Set(goals.map((goal) => goal.id))
  const unattached = <T extends { goalId?: string }>(each: T): T => {
    if (each.goalId === undefined || standing.has(each.goalId)) return each
    const { goalId: _gone, ...rest } = each
    return rest as T
  }
  return { goals, blocks: state.blocks.map(unattached), later: state.later.map(unattached) }
}

const tonightKeyOf = (item: TonightItem): string => `${item.ref.kind}:${item.ref.id}`

const tonightPutBack = (standing: readonly TonightItem[], sides: Sides<TonightItem>, to: readonly TonightItem[]): TonightItem[] => {
  const touched = new Set([...sides.before, ...sides.after].map(tonightKeyOf))
  return [...standing.filter((item) => !touched.has(tonightKeyOf(item))), ...to]
}

const sideOf = <T>(sides: Sides<T>, direction: Direction): T[] => (direction === "undo" ? sides.before : sides.after)

/** Undo: each unblock the step took back asked of Backlog to put back (unblock.ts); one Backlog refused changed nothing, and is forgotten at once. */
const reblockingUnblocks = (unblocks: readonly UnblockAsk[], ids: readonly string[]): UnblockAsk[] =>
  unblocks.flatMap((ask) => {
    if (!ids.includes(ask.id)) return [ask]
    if (ask.state === "refused") return []
    return [{ ...ask, state: "reblocking" as const, reason: "" }]
  })

/** What a step does outside the blocks: Goals and tonight's list put back; a spec it takes back asked of Backlog to withdraw (spec.ts), a blocker it took away asked to be put back (unblock.ts). */
const outsideStepped = (state: State, step: Step): State => {
  const entry = step.entry
  const goals = entry.goals === undefined ? {} : goalsPutBack(state, entry.goals, sideOf(entry.goals, step.direction))
  const night = entry.tonight === undefined ? {} : { night: { ...state.night, list: tonightPutBack(state.night.list, entry.tonight, sideOf(entry.tonight, step.direction)) } }
  const specs = entry.specs === undefined || step.direction === "redo" ? {} : { specs: withdrawingSpecs(state.specs, idsIn(entry.specs)) }
  const unblocks = entry.unblocks === undefined || step.direction === "redo" ? {} : { unblocks: reblockingUnblocks(state.unblocks, idsIn(entry.unblocks)) }
  return { ...state, ...goals, ...night, ...specs, ...unblocks }
}

const blocksAfter = (blocks: readonly Block[], step: Step): Block[] => putBack(blocks, step.entry, step.to)

export const PAST: Record<Direction, string> = { undo: "undone", redo: "redone" }

/** What a step's log line refers to: the one thing its entry touched, or nothing when it touched several. */
const refersOfEntry = (entry: Entry): Refers => {
  const ids = idsOf(entry)
  return ids.length === 1 ? refersTo(ids[0]!) : NO_REFERENCE
}

export const steppedState = (state: State, step: Step, at: Instant, newId: () => string): State => {
  if (step === NO_STEP) return state
  const outside = outsideStepped(state, step)
  return {
    ...outside,
    blocks: blocksAfter(outside.blocks, step),
    later: putBack(outside.later, step.entry.later, step.laterTo),
    focus: stampsPutBack(state.focus, step.entry.focus, step.focusTo),
    ...(step.entry.rules === undefined ? {} : { ran: rulesPutBack(state.ran, step.entry.rules, step.direction === "undo" ? step.entry.rules.before : step.entry.rules.after) }),
    ...(step.entry.afk === undefined ? {} : { afk: afkPutBack(state.afk, step.entry.afk, step.direction === "undo" ? step.entry.afk.before : step.entry.afk.after, newId) }),
    ...(step.entry.proposals === undefined ? {} : { assistantProposals: proposalsPutBack(state.assistantProposals, step.entry.proposals, sideOf(step.entry.proposals, step.direction)) }),
    log: [...state.log, lineOf(at, `${PAST[step.direction]} · ${step.entry.what}`, refersOfEntry(step.entry))],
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
  const touched = new Set(idsIn(step.entry))
  const standing = new Set(blocks.map((block) => block.id))
  const next = blocksAfter(blocks, step).filter((block) => touched.has(block.id))
  const staying = new Set(next.map((block) => block.id))
  const puts = next.map((block): Outbound => ({ kind: standing.has(block.id) ? "blockMoved" : "blockCut", block }))
  const drops = blocks.filter((block) => touched.has(block.id) && !staying.has(block.id)).map((block): Outbound => ({ kind: "blockDropped", block }))
  return [...puts, ...drops]
}

/** Many entries' sides as one: each thing as the first entry that touched it found it, and as the last one left it. */
const mergedSides = <T>(sides: readonly Sides<T>[], idOf: (each: T) => string): Sides<T> => {
  const firstBefore = new Map<string, T | null>()
  const lastAfter = new Map<string, T | null>()
  for (const side of sides) {
    const touched = new Set([...side.before, ...side.after].map(idOf))
    const was = new Map(side.before.map((each) => [idOf(each), each]))
    const is = new Map(side.after.map((each) => [idOf(each), each]))
    for (const id of touched) {
      if (!firstBefore.has(id)) firstBefore.set(id, was.get(id) ?? null)
      lastAfter.set(id, is.get(id) ?? null)
    }
  }
  const standing = (values: Map<string, T | null>): T[] => [...values.values()].filter((each): each is T => each !== null)
  return { before: standing(firstBefore), after: standing(lastAfter) }
}

const byId = (each: { id: string }): string => each.id

/** The last `count` acts, taken in one press, as one entry ⌘Z walks back whole. */
export const squashedLast = (state: State, count: number, what: string): State => {
  if (count < 2) return state
  const end = state.undo.position
  const taken = state.undo.entries.slice(Math.max(0, end - count), end)
  const blocks = mergedSides(taken.map((entry) => ({ before: entry.before, after: entry.after })), byId)
  const entry: Entry = {
    what,
    before: blocks.before,
    after: blocks.after,
    later: mergedSides(taken.map((each) => each.later), byId),
    focus: mergedSides(taken.map((each) => each.focus), (stamp) => stamp.block),
    ...(taken.some((each) => each.rules !== undefined) ? { rules: mergedSides(taken.map((each) => each.rules ?? { before: [], after: [] }), (stamp) => stamp.rule) } : {}),
    ...(taken.some((each) => each.afk !== undefined) ? { afk: mergedSides(taken.map((each) => each.afk ?? { before: [], after: [] }), byId) } : {}),
    ...(taken.some((each) => each.proposals !== undefined) ? { proposals: mergedSides(taken.map((each) => each.proposals ?? { before: [], after: [] }), byId) } : {}),
    ...(taken.some((each) => each.goals !== undefined) ? { goals: mergedSides(taken.map((each) => each.goals ?? { before: [], after: [] }), byId) } : {}),
    ...(taken.some((each) => each.tonight !== undefined) ? { tonight: mergedSides(taken.map((each) => each.tonight ?? { before: [], after: [] }), tonightKeyOf) } : {}),
    ...(taken.some((each) => each.specs !== undefined) ? { specs: mergedSides(taken.map((each) => each.specs ?? { before: [], after: [] }), byId) } : {}),
    ...(taken.some((each) => each.unblocks !== undefined) ? { unblocks: mergedSides(taken.map((each) => each.unblocks ?? { before: [], after: [] }), byId) } : {}),
    ...(taken.some((each) => each.retrospects !== undefined) ? { retrospects: mergedSides(taken.map((each) => each.retrospects ?? { before: [], after: [] }), byId) } : {}),
  }
  const entries = [...state.undo.entries.slice(0, end - taken.length), entry]
  return { ...state, undo: { entries, position: entries.length, last: { ...state.undo.last, what, ids: idsOf(entry) } } }
}

/** The last act's entry holding the assistant's proposal it took, so undo puts it back on the plate (ruling 13). */
export const withTakenProposal = (state: State, proposal: DayProposal): State => {
  const last = state.undo.position - 1
  const entry = state.undo.entries[last]
  if (entry === undefined) return state
  const taken: Entry = { ...entry, proposals: { before: [proposal], after: [] } }
  return { ...state, undo: { ...state.undo, entries: state.undo.entries.map((each, index) => (index === last ? taken : each)) } }
}

const NO_TAKES: Sides<RetrospectTake> = { before: [], after: [] }
const takesOf = (entry: Entry): Sides<RetrospectTake> => entry.retrospects ?? NO_TAKES

/** The retrospectives a step takes back: undoing a Take asks the Retrospective to stop the run and archive it (Brian, 2026-10-01). */
export const retrospectsUndoneBy = (step: Step): RetrospectTake[] => (step.direction === "undo" ? takesOf(step.entry).after : [])

/** Whether a step would ask a retrospective again: no redo does (Brian, 2026-10-01). */
export const isRetrospectRedone = (step: Step): boolean => step.direction === "redo" && takesOf(step.entry).after.length > 0

const questionOf = (take: RetrospectTake): string => `Undo the retrospective on ${take.title}? The Retrospective stops its worker and archives the run.`

/** What the page asks before the next undo, when it would stop a retrospective's run; empty when undo asks nothing. */
export const undoQuestionOf = (stack: UndoStack): string => retrospectsUndoneBy(stepOf(stack, "undo")).map(questionOf).join(" ")
