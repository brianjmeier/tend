import { createWorkflowProfile } from "./lib/workflow-profile"
import { createRetrospectiveContext } from "./context"

export default createRetrospectiveContext(createWorkflowProfile())
