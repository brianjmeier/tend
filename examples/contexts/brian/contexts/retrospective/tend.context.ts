import { createWorkflowProfile } from "./lib/workflow-profile"
import { createRetrospectiveContext } from "./context"
import { EXAMPLE_WORKFLOW_SETTINGS } from "./example-settings"

export default createRetrospectiveContext(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS))
