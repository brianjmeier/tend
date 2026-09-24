// context.ts — the only file that knows Tend. Declares Day: its id, its title, the zone and working hours it draws by, the machine its workers run on, the half-minute loop that asks the publisher about words that matched nothing and draws the day from the store and the published items, Refresh, ✎ agreeing a north, cutting a block by hand, moving or resizing one, and ⌘Z / ⌘⇧Z walking the edit history — each step telling the calendar first and landing here only once it has. Every write to the store takes its turn, so a step waiting on the calendar loses no act made meanwhile. Imports block, draw, lib/caller, lib/errors, lib/published-items, lib/requests, names, north, resolving, settings, store, time, undo.

import { randomUUID } from "node:crypto"

import { defineStation, type InferActionInput, type Tend } from "tend"

import { arrangeBlock, cutBlock, readName, type Block } from "./block"
import { dayDrawOf, railOf } from "./draw"
import { callerOf } from "./lib/caller"
import { messageOf, quietly } from "./lib/errors"
import { itemsPath, readItems, type Item, type Items } from "./lib/published-items"
import { requests, type Inbox } from "./lib/requests"
import type { WorkflowProfile } from "./lib/workflow-profile"
import { pickedName, textNameOf } from "./names"
import { agreeNorth, SCOPE_KINDS } from "./north"
import type { DayDrawLike } from "./presentation"
import { resolvedState } from "./resolving"
import { DAY_SETTINGS, type DaySettings } from "./settings"
import { createDayStore } from "./store"
import { planningClockOf, type Instant } from "./time"
import { outboundOf, refusedStep, stepOf, steppedState, NO_STEP, type Direction, type Outbound } from "./undo"

export type DayDraw = DayDrawLike

const agreeNorthInput = {
  scope: {
    type: "object",
    description: "The scope the north answers for.",
    properties: { kind: { type: "string", enum: SCOPE_KINDS }, id: "string", name: "string" },
  },
  line: { type: "string", description: "The north: one line." },
  steer: { type: "array", items: "string", optional: true, description: "The sessions to tell of the change; usually none." },
} as const

const ITEM_KINDS: readonly Item["kind"][] = ["ticket", "project"]

const cutInput = {
  start: { type: "number", description: "Where the block starts: an instant, milliseconds since the epoch." },
  end: { type: "number", description: "Where it ends: an instant after the start." },
  name: { type: "string", description: "The words typed in the name field, one line." },
  item: {
    type: "object",
    optional: true,
    description: "The item picked from the matches under the name, by its kind and id as it was published; without one, the words are a line of text.",
    properties: { kind: { type: "string", enum: ITEM_KINDS }, id: "string" },
  },
} as const

const arrangeInput = {
  id: { type: "string", description: "The block carried." },
  start: { type: "number", description: "Where it now starts: an instant, milliseconds since the epoch." },
  end: { type: "number", description: "Where it now ends: an instant after the start." },
} as const

/** Where Day's names come from: the items the publisher last wrote, and its inbox for words that matched none of them. */
export type DayNames = { read: () => Promise<Items>; inbox: Inbox }
/** The calendar Day owns (`Tend · Day`). Until the calendar slice fills it, a cut, a move or a drop is written nowhere else. An undo or a redo goes out through the same three verbs. */
export type DayCalendar = { blockCut: (block: Block) => Promise<void>; blockMoved: (block: Block) => Promise<void>; blockDropped: (block: Block) => Promise<void> }

const NO_CALENDAR: DayCalendar = { blockCut: async () => {}, blockMoved: async () => {}, blockDropped: async () => {} }

/** The seams a test stands in for: the clock, a block's id, where names come from, the calendar. Production takes the machine's clock and ids, the items Backlog publishes and Backlog's inbox, and writes no calendar. */
export type DaySeams = { now?: () => Instant; newId?: () => string; names?: DayNames; calendar?: DayCalendar }

export const createDayContext = (profile: WorkflowProfile, settings: DaySettings, seams: DaySeams = {}) => {
  const clock = planningClockOf(settings)
  const store = createDayStore(settings.statePath)
  const now = seams.now ?? Date.now
  const newId = seams.newId ?? (() => `b-${randomUUID()}`)
  const dayId = profile.state.contextId("day")
  const backlogId = profile.state.contextId("backlog")
  const names = seams.names ?? { read: () => readItems(itemsPath(process.env, backlogId)), inbox: requests(backlogId) }
  const calendar = seams.calendar ?? NO_CALENDAR
  let turn: Promise<unknown> = Promise.resolve()
  const inTurn = <T>(run: () => Promise<T>): Promise<T> => {
    const next = turn.then(run, run)
    turn = quietly(next)
    return next
  }
  const drawn = async (tend: Tend<DayDraw>): Promise<void> => {
    await tend.draw(dayDrawOf(await store.load(), clock, settings.hours, now(), await names.read()))
  }
  const resolveNames = (): Promise<void> => inTurn(async () => {
    const resolved = resolvedState(await store.load(), names.inbox, dayId)
    if (resolved.answered.length === 0) return
    await store.save(resolved.state)
    for (const id of resolved.answered) names.inbox.forget(id)
  })
  const refusalOf = async (calls: readonly Outbound[]): Promise<string> => {
    try {
      for (const call of calls) await calendar[call.kind](call.block)
      return ""
    } catch (error) {
      return messageOf(error)
    }
  }
  const step = (tend: Tend<DayDraw>, direction: Direction): Promise<Record<string, never>> => inTurn(async () => {
    const state = await store.load()
    const walked = stepOf(state.undo, direction)
    if (walked === NO_STEP) return {}
    const refusal = await refusalOf(outboundOf(state.blocks, walked))
    const at = now()
    await store.save(refusal === "" ? steppedState(state, walked, at) : refusedStep(state, walked, refusal, at))
    await drawn(tend)
    return {}
  })
  return defineStation<DayDraw>({
    id: dayId,
    title: "Day",
    icon: "clock",
    settings: DAY_SETTINGS,
    machine: profile.execution.machine(false),
    loop: {
      every: "30s",
      run: async (tend) => {
        await resolveNames()
        await drawn(tend)
      },
    },
    actions: {
      refresh: {
        description: "Draw the day again now.",
        input: {}, title: "Refresh day", access: "user",
        run: async (tend) => {
          await drawn(tend)
          return {}
        },
      },
      agreeNorth: {
        description: "Agree a scope's north: its one line, a new revision when it changed.",
        input: agreeNorthInput, title: "Agree the north", access: "user",
        run: (tend, input: InferActionInput<typeof agreeNorthInput>, ctx) => inTurn(async () => {
          const at = now()
          const state = await store.load()
          const agreed = agreeNorth(state.norths, { scope: input.scope, line: input.line, steer: input.steer ?? [], approver: callerOf(ctx.caller), at })
          if (agreed.approval === null) return {}
          await store.save({
            ...state,
            norths: agreed.norths,
            approvals: [...state.approvals, agreed.approval],
            log: [...state.log, { at, what: `north agreed · ${input.scope.name} · ${input.line}` }],
          })
          await drawn(tend)
          return { revision: agreed.approval.revision }
        }),
      },
      cut: {
        description: "Cut a block in Brian's lane where he dropped it, named by an item he picked from what was published, or by his own words as a line of text.",
        input: cutInput, title: "Cut a block", access: "user",
        run: (tend, input: InferActionInput<typeof cutInput>) => inTurn(async () => {
          const words = readName(input.name)
          const items = await names.read()
          const name = input.item === undefined ? textNameOf(words, items.items) : pickedName(items, input.item)
          const state = await store.load()
          const block: Block = { id: newId(), name, start: input.start, end: input.end, reason: "" }
          await store.save(cutBlock(state, block, clock, now()))
          await calendar.blockCut(block)
          await drawn(tend)
          return { id: block.id }
        }),
      },
      arrange: {
        description: "Move a block Brian carried, or one of its edges, to its two new instants.",
        input: arrangeInput, title: "Move a block", access: "user",
        run: (tend, input: InferActionInput<typeof arrangeInput>) => inTurn(async () => {
          const at = now()
          const rail = railOf(clock, clock.dayOf(at), settings.hours)
          const arranged = arrangeBlock(await store.load(), input.id, { start: input.start, end: input.end }, rail, clock, at)
          if (arranged.moved.length === 0) return {}
          await store.save(arranged.state)
          for (const block of arranged.moved) await calendar.blockMoved(block)
          await drawn(tend)
          return {}
        }),
      },
      undo: {
        description: "Walk the edit history back one act: every block it touched as it stood before, told to the calendar first and landing here only once the calendar has it.",
        input: {}, title: "Undo", access: "user",
        run: (tend) => step(tend, "undo"),
      },
      redo: {
        description: "Walk the edit history forward one act again, told to the calendar first like any other change.",
        input: {}, title: "Redo", access: "user",
        run: (tend) => step(tend, "redo"),
      },
    },
  })
}
