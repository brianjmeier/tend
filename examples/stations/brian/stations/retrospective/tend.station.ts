import { createWorkflowProfile } from "./lib/workflow-profile"
import { createRetrospectiveStation } from "./station"
import { EXAMPLE_WORKFLOW_SETTINGS } from "./example-settings"

export default createRetrospectiveStation(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS))
