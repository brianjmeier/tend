import values from "tend/settings"

import { createDayContext } from "./context"
import { createGogDayCalendar } from "./calendar/gog-station"
import { EXAMPLE_WORKFLOW_SETTINGS } from "./example-settings"
import { createWorkflowProfile } from "./lib/workflow-profile"
import { createReportSweep } from "./report-sweep"
import { DAY_SETTINGS, daySettingsOf } from "./settings"

const profile = createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS)
const settings = daySettingsOf(values)

export default createDayContext(profile, settings, {
  settingsSchema: DAY_SETTINGS,
  calendarFactory: settings.googleAccount.trim() === "" ? undefined : (tend) =>
    createGogDayCalendar({ account: settings.googleAccount, calendarId: settings.calendarId, now: Date.now }, tend),
  sweep: createReportSweep(),
})
