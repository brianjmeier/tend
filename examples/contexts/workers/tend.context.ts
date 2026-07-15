import { defineContext } from "tend"
import { piWorkerHarnessAdapter } from "./pi-program-adapter"
import { createWorkersContextDefinition } from "./worker-context"
import { createWorkerWorkspaceProvisioner } from "./worker-workspaces"

const provisionWorkspace = createWorkerWorkspaceProvisioner()

export default defineContext(
  createWorkersContextDefinition({
    adapter: piWorkerHarnessAdapter,
    provisionWorkspace,
  }),
)
