import { access } from "node:fs/promises"
import { realStationIo } from "./lib/station-io";
import { createWorkflowProfile } from "./lib/workflow-profile"
import { createBacklogStation } from "./station"
import { EXAMPLE_WORKFLOW_SETTINGS } from "./example-settings"
import { settingsOf } from "./settings"

const io = realStationIo(process.env);

const profile = createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, io)

export default createBacklogStation(profile, settingsOf(process.env, profile.repositories.catalog), { now: io.clock.now, environment: process.env, checkoutExists: (path) => access(path).then(() => true, () => false) })
