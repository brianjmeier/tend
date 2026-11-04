import { UNSPLIT } from "./testing/side"
import { stationIoFixture } from "../../testing/station-io"
import { expect, test } from "bun:test"
import { EXAMPLE_WORKFLOW_SETTINGS } from "../../example-settings"
import { settingsOf } from "../prs-settings"
import { createWorkflowProfile } from "../workflow-profile"
import { createPrsStation } from "./station"

const PRS_READS = ["inspect", "logs", "leases", "overview", "inspectPr", "find", "view", "diff", "checkLogs"]

const prsOn = (actionFields?: readonly string[]) => {
  const profile = createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io)
  const environment = { XDG_STATE_HOME: "/nowhere", PRS_REPOSITORY: "a/b" }
  const settings = { ...settingsOf(UNSPLIT.name, environment, profile.identity.login, profile.repositories.catalog, null, null), leadLadder: "workers", firstLine: null }
  return createPrsStation(UNSPLIT, profile, settings, { now: () => 0, environment, sleep: async () => {}, random: () => 0, checkoutExists: async () => true, ...(actionFields === undefined ? {} : { actionFields }) })
}

const readsOf = (actions: Readonly<Record<string, { readOnly?: true }>>): string[] =>
  Object.entries(actions).filter(([, action]) => action.readOnly === true).map(([name]) => name).sort()

test("on a Tend that hears readOnly, Pull Requests marks its reads and only them", () => {
  expect(readsOf(prsOn().actions ?? {})).toEqual([...PRS_READS].sort())
})

test("on a Tend that does not hear readOnly, Pull Requests sets no readOnly at all", () => {
  expect(readsOf(prsOn([]).actions ?? {})).toEqual([])
})
