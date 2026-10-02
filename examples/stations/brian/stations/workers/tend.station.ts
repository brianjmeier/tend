import values from "tend/settings"
import { createWorkflowProfile } from "./lib/workflow-profile"
import { workersSettingsOf } from "./settings"
import { createWorkersStation } from "./station"

export default createWorkersStation(createWorkflowProfile(workersSettingsOf(values)), {
  clock: {
    now: () => Date.now(),
    setTimeout: (callback, ms) => setTimeout(callback, ms),
    clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  },
  fetch,
  environment: process.env,
})
