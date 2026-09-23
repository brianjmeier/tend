// context.ts — the only file that knows Tend. Declares Day: its id, its title, the zone and working hours it draws by, the machine its workers run on, the half-minute loop that draws the day from the store, Refresh, and ✎ agreeing a north. Imports draw, lib/caller, north, settings, store, time.

import { defineStation, type InferActionInput, type Tend } from "tend"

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

/** The seams a test stands in for: the clock. Production takes the machine's. */
export type DaySeams = { now?: () => Instant }

export const createDayContext = (profile: WorkflowProfile, settings: DaySettings, seams: DaySeams = {}) => {
  const clock = planningClockOf(settings)
  const store = createDayStore(settings.statePath)
  const now = seams.now ?? Date.now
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
    },
  })
}
