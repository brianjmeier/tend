import values from "tend/settings"
import { createWorkflowProfile } from "./lib/workflow-profile"
import { workersSettingsOf } from "./settings"
import { createWorkersContext } from "./context"

export default createWorkersContext(createWorkflowProfile(workersSettingsOf(values)))
