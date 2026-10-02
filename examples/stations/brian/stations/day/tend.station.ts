import values from "tend/settings"

import { createDayStation } from "./station"
import { createGogDayCalendar } from "./calendar/gog-station"
import { EXAMPLE_WORKFLOW_SETTINGS } from "./example-settings"
import { createWorkflowProfile } from "./lib/workflow-profile"
import { createReportSweep } from "./report-sweep"
import { DAY_SETTINGS, daySettingsOf } from "./settings"

const profile = createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS)
const settings = daySettingsOf(values, process.env)

export default createDayStation(profile, settings, {
  now: Date.now,
  environment: process.env,
  sleep: (ms) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const result = new Promise<void>((resolve) => { timer = setTimeout(resolve, ms) })
    return { result, teardown: () => clearTimeout(timer) }
  },
  settingsSchema: DAY_SETTINGS,
  calendarMode: "read-only",
  calendarFor: settings.googleAccount.trim() === "" ? undefined : (tend) =>
    createGogDayCalendar({ account: settings.googleAccount, now: Date.now,
      client: process.env.GOG_CLIENT, home: process.env.GOG_HOME }, tend),
  sweep: createReportSweep(),
  assistant: true,
})
