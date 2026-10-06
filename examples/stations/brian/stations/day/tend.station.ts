import { realStationIo } from "./lib/station-io";
import values from "tend/settings"
import type { Tend } from "tend"

import { createDayStation } from "./station"
import { createGogDayCalendar } from "./calendar/gog-station"
import { createZapierCalendarClient, DAY_ZAPIER_CLIENT_ID, DAY_ZAPIER_CLIENT_SECRET } from "./calendar/zapier-sdk"
import { createZapierDayCalendar } from "./calendar/zapier-station"
import type { DayCalendar } from "./calendar/port"
import { EXAMPLE_WORKFLOW_SETTINGS } from "./example-settings"
import { createWorkflowProfile } from "./lib/workflow-profile"
import { createReportSweep } from "./report-sweep"
import { daySettingsOf, daySettingsSchemaOf } from "./settings"

const io = realStationIo(process.env);

const profile = createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, io)
const settings = daySettingsOf(values, io.environment)
let currentTend: Tend<unknown> | undefined
const manageZapierWork = <T>(run: (signal: AbortSignal) => Promise<T>): Promise<T> => {
  const owner = currentTend
  if (owner === undefined) throw new Error("Day's calendar activation is unavailable.")
  return owner.manage(() => {
    const controller = new AbortController()
    const timer = io.clock.setTimeout(() => controller.abort(new Error("Day's calendar request exceeded its time limit.")), 120_000)
    const result = Promise.resolve().then(() => run(controller.signal))
    return { result, teardown: async () => {
      io.clock.clearTimeout(timer)
      controller.abort(new Error("Day's calendar activation ended."))
      await result.catch(() => undefined)
    } }
  })
}
const zapierCalendar = createZapierDayCalendar({
  createClient: async (signal) => {
    const owner = currentTend
    if (owner === undefined) throw new Error("Day's calendar activation is unavailable.")
    const [clientId, clientSecret] = await Promise.all([
      owner.credentials.read(DAY_ZAPIER_CLIENT_ID),
      owner.credentials.read(DAY_ZAPIER_CLIENT_SECRET),
    ])
    return createZapierCalendarClient(signal, { clientId, clientSecret }, io)
  },
  now: io.clock.now,
  newId: io.newId,
  manage: manageZapierWork,
})
const calendarFor = (tend: Tend<unknown>): DayCalendar => {
  currentTend = tend
  return settings.calendarProvider === "gog"
    ? createGogDayCalendar({ account: settings.googleAccount, now: io.clock.now,
      client: io.environment.GOG_CLIENT, home: io.environment.GOG_HOME }, tend, io.commands(tend))
    : zapierCalendar
}

export default createDayStation(profile, settings, {
  now: io.clock.now,
  newId: () => `b-${io.newId()}`,
  newGoalId: () => `g-${io.newId()}`,
  ids: io.newId,
  environment: io.environment,
  sleep: (ms) => {
    const controller = new AbortController();
    return { result: io.wait(ms, controller.signal), teardown: () => controller.abort() };
  },
  settingsSchema: daySettingsSchemaOf(values),
  ...(settings.calendarProvider === "zapier" ? { credentials: [DAY_ZAPIER_CLIENT_ID, DAY_ZAPIER_CLIENT_SECRET] } : {}),
  calendarMode: "read-only",
  calendarFor,
  sweep: createReportSweep(),
  assistant: true,
})
