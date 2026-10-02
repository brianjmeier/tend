import values from "tend/settings"
import { createWorkflowProfile } from "./lib/workflow-profile"
import { workersSettingsOf } from "./settings"
import { createWorkersStation } from "./station"

export default createWorkersStation(createWorkflowProfile(workersSettingsOf(values)), { now: Date.now, environment: process.env })
