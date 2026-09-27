import values from "tend/settings"

import { createDayContext } from "./context"
import { EXAMPLE_WORKFLOW_SETTINGS } from "./example-settings"
import { createWorkflowProfile } from "./lib/workflow-profile"
import { createReportSweep } from "./report-sweep"
import { daySettingsOf } from "./settings"

const profile = createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS)

export default createDayContext(profile, daySettingsOf(values), { sweep: createReportSweep() })
