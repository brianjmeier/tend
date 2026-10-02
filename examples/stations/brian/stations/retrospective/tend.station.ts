import { createWorkflowProfile } from "./lib/workflow-profile"
import { createRetrospectiveStation } from "./station"
import { EXAMPLE_WORKFLOW_SETTINGS } from "./example-settings"
import { settingsOf } from "./settings"

const profile = createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS)

export default createRetrospectiveStation(profile, settingsOf(process.env, profile.repositories.catalog), { now: Date.now, environment: process.env })
