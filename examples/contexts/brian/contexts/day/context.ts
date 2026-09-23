// context.ts — the only file that knows Tend. Declares Day: its id, its title, the zone and working hours it draws by, the machine its workers run on, the half-minute loop that draws the day from the store, and Refresh. Imports draw, settings, store, time.

import { defineStation, type Tend } from "tend"

import { dayDrawOf } from "./draw"
import type { WorkflowProfile } from "./lib/workflow-profile"
import type { DayDrawLike } from "./presentation"
import { DAY_SETTINGS, type DaySettings } from "./settings"
import { createDayStore } from "./store"
import { planningClockOf, type Instant } from "./time"

export type DayDraw = DayDrawLike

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
    },
  })
}
