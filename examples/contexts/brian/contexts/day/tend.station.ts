import values from "tend/settings"

import { createDayContext } from "./context"
import { EXAMPLE_WORKFLOW_SETTINGS } from "./example-settings"
import { createWorkflowProfile } from "./lib/workflow-profile"
import { daySettingsOf } from "./settings"

export default createDayContext(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS), daySettingsOf(values))
