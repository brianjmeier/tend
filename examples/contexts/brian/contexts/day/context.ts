// context.ts — the only file that knows Tend. Declares Day: its id, its title, the zone and working hours it draws by, the machine its workers run on, the half-minute loop that draws the day from the store, Refresh, ✎ agreeing a north, and cutting a block by hand. Imports block, draw, lib/caller, north, settings, store, time.

import { randomUUID } from "node:crypto"

import { defineStation, type InferActionInput, type Tend } from "tend"

import { cutBlock, nameOf, readName, type Block, type BlockName } from "./block"
import { dayDrawOf } from "./draw"
import { callerOf } from "./lib/caller"
import type { WorkflowProfile } from "./lib/workflow-profile"
import { agreeNorth, SCOPE_KINDS } from "./north"
import type { DayDrawLike } from "./presentation"
import { DAY_SETTINGS, type DaySettings } from "./settings"
import { createDayStore } from "./store"
import { planningClockOf, type Instant } from "./time"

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

const cutInput = {
  start: { type: "number", description: "Where the block starts: an instant, milliseconds since the epoch." },
  end: { type: "number", description: "Where it ends: an instant after the start." },
  name: { type: "string", description: "Its name, one line: a Linear ticket's id, a Linear project, or a line of text." },
} as const

/** What a name is. Until Day can ask Linear, a ticket's id is a ticket and anything else a line of text. */
export type NameReader = (name: string) => Promise<BlockName>
/** The calendar Day owns (`Tend · Day`). Until the calendar slice fills it, a cut is written nowhere else. */
export type DayCalendar = { blockCut: (block: Block) => Promise<void> }

const NO_CALENDAR: DayCalendar = { blockCut: async () => {} }

/** The seams a test stands in for: the clock, a block's id, how a name is read, the calendar. Production takes the machine's clock and ids, reads names without Linear, and writes no calendar. */
export type DaySeams = { now?: () => Instant; newId?: () => string; names?: NameReader; calendar?: DayCalendar }

export const createDayContext = (profile: WorkflowProfile, settings: DaySettings, seams: DaySeams = {}) => {
  const clock = planningClockOf(settings)
  const store = createDayStore(settings.statePath)
  const now = seams.now ?? Date.now
  const newId = seams.newId ?? (() => `b-${randomUUID()}`)
  const names = seams.names ?? (async (name: string) => nameOf(name))
  const calendar = seams.calendar ?? NO_CALENDAR
  const drawn = async (tend: Tend<DayDraw>): Promise<void> => {
    await tend.draw(dayDrawOf(await store.load(), clock, settings.hours, now()))
  }
  return defineStation<DayDraw>({
    id: profile.state.contextId("day"),
    title: "Day",
    icon: "clock",
    settings: DAY_SETTINGS,
    machine: profile.execution.machine(false),
    loop: { every: "30s", run: drawn },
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
        run: async (tend, input: InferActionInput<typeof agreeNorthInput>, ctx) => {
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
        },
      },
      cut: {
        description: "Cut a block in Brian's lane where he dropped it, named by a Linear ticket, a Linear project or a line of text.",
        input: cutInput, title: "Cut a block", access: "user",
        run: async (tend, input: InferActionInput<typeof cutInput>) => {
          const name = await names(readName(input.name))
          const state = await store.load()
          const cut = { id: newId(), name, start: input.start, end: input.end }
          const next = await store.save(cutBlock(state, cut, clock, now()))
          await calendar.blockCut(next.blocks.at(-1)!)
          await drawn(tend)
          return { id: cut.id }
        },
      },
    },
  })
}
