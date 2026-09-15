import { createWorkflowProfile } from "./lib/workflow-profile"
import { createBacklogContext } from "./context"

export default createBacklogContext(createWorkflowProfile())
