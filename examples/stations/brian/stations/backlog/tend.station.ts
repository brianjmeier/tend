import { createWorkflowProfile } from "./lib/workflow-profile"
import { createBacklogStation } from "./station"
import { EXAMPLE_WORKFLOW_SETTINGS } from "./example-settings"
import { settingsOf } from "./settings"

const profile = createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS)

export default createBacklogStation(profile, settingsOf(process.env, profile.repositories.catalog), { now: Date.now, environment: process.env })
