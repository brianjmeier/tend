import { createWorkflowProfile } from "./lib/workflow-profile"
import { createBacklogContext } from "./context"
import { EXAMPLE_WORKFLOW_SETTINGS } from "./example-settings"

export default createBacklogContext(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS))
