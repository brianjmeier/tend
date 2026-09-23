// context.ts — the only file that knows Tend. Declares Day: its id, its title, the zone setting it keeps time in, and the machine its workers run on. It is handed its admitted settings, the zone and the store's path; nothing draws and nothing acts yet.

import { defineStation } from "tend"

import type { WorkflowProfile } from "./lib/workflow-profile"
import { DAY_SETTINGS, type DaySettings } from "./settings"

export const createDayContext = (profile: WorkflowProfile, _settings: DaySettings) =>
  defineStation({
    id: profile.state.contextId("day"),
    title: "Day",
    icon: "clock",
    settings: DAY_SETTINGS,
    machine: profile.execution.machine(false),
  })
