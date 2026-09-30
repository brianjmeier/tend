import { createWorkflowProfile } from "./lib/workflow-profile"
import { createBacklogStation } from "./station"
import { EXAMPLE_WORKFLOW_SETTINGS } from "./example-settings"

export default createBacklogStation(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS))
