import { expect, test } from "bun:test"

import { createDayContext } from "./context"
import { EXAMPLE_WORKFLOW_SETTINGS } from "./example-settings"
import { createWorkflowProfile } from "./lib/workflow-profile"
import { DAY_SETTINGS, daySettingsOf } from "./settings"

const SETTINGS = daySettingsOf({ zone: "Europe/Madrid" }, {})

test("Day stands as a station of its own that declares the zone it keeps time in", () => {
  const station = createDayContext(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS), SETTINGS)
  expect(station).toMatchObject({ id: "day", title: "Day", icon: "clock", settings: DAY_SETTINGS })
  expect(DAY_SETTINGS.zone).toMatchObject({ kind: "text", title: "Time zone — an IANA name like Europe/Madrid" })
})

test("Day runs where the profile's workers run, and spawns no agent of its own", () => {
  const station = createDayContext(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS), SETTINGS)
  expect(station.machine).toMatchObject({ transport: "ssh", host: "dev-example" })
  expect(station.machine).not.toHaveProperty("agent")
})
