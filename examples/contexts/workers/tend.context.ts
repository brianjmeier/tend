import { join } from "node:path"
import { defineContext } from "tend"
import { createPiWorkerHarnessAdapter } from "./pi-program-adapter"
import { createWorkersContextDefinition } from "./worker-context"
import { createWorkerWorkspaceProvisioner } from "./worker-workspaces"

export default defineContext((tend) => {
  const stateDirectory = tend.stateDirectory("workers")
  return createWorkersContextDefinition({
    adapter: createPiWorkerHarnessAdapter({
      sessionRoot: join(stateDirectory, "sessions"),
    }),
    provisionWorkspace: createWorkerWorkspaceProvisioner({
      rootDirectory: join(stateDirectory, "workspaces"),
    }),
  })
})
