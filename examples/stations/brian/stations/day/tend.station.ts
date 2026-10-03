import { realStationIo } from "./lib/station-io";
import values from "tend/settings"

import { createDayStation } from "./station"
import { createGogDayCalendar } from "./calendar/gog-station"
import { EXAMPLE_WORKFLOW_SETTINGS } from "./example-settings"
import { createWorkflowProfile } from "./lib/workflow-profile"
import { createReportSweep } from "./report-sweep"
import { DAY_SETTINGS, daySettingsOf } from "./settings"

const io = realStationIo(process.env);

const profile = createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, io)
const settings = daySettingsOf(values, process.env)

export default createDayStation(profile, settings, {
  now: io.clock.now,
  newId: () => `b-${io.newId()}`,
  newGoalId: () => `g-${io.newId()}`,
  ids: io.newId,
  environment: process.env,
  sleep: (ms) => {
    const controller = new AbortController();
    return { result: io.wait(ms, controller.signal), teardown: () => controller.abort() };
  },
  settingsSchema: DAY_SETTINGS,
  calendarMode: "read-only",
  calendarFor: settings.googleAccount.trim() === "" ? undefined : (tend) =>
    createGogDayCalendar({ account: settings.googleAccount, now: io.clock.now,
      client: io.environment.GOG_CLIENT, home: io.environment.GOG_HOME }, tend, io.commands(tend)),
  sweep: createReportSweep(),
  assistant: true,
})
