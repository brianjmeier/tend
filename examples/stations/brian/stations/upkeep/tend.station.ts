import values from "tend/settings"

import { realStationIo } from "./lib/station-io"
import { createWorkflowProfile } from "./lib/workflow-profile"
import { EXAMPLE_WORKFLOW_SETTINGS } from "./example-settings"
import { createUpkeepStation } from "./station"
import { settingsOf } from "./settings"

const io = realStationIo(process.env)

const profile = createWorkflowProfile({ ...EXAMPLE_WORKFLOW_SETTINGS, machine: "local", namingModel: "", guidedModel: "", agentShell: "" }, io)

export default createUpkeepStation(profile, settingsOf(process.env, profile.repositories.catalog, values), { now: io.clock.now, wait: io.wait, environment: process.env, commands: profile.execution.commands })
