import { join } from "node:path"

import { managedRepositoryOf, type ManagedRepositories, type ManagedRepository } from "./lib/managed-workspaces"
import { defaultRosterRoot } from "./lib/worker-roster"

export type Settings = {
  statePath: string
  workspaceRepo: ManagedRepository
  setupStations: string
}

export const settingsOf = (environment: Readonly<Record<string, string | undefined>>, catalog: ManagedRepositories): Settings => ({
  statePath: join(defaultRosterRoot(environment, "upkeep"), "upkeep.json"),
  workspaceRepo: managedRepositoryOf(environment.UPKEEP_WORKSPACE_REPO ?? "tend", "UPKEEP_WORKSPACE_REPO", catalog),
  setupStations: environment.UPKEEP_SETUP_STATIONS ?? join(environment.HOME ?? "~", "dev", "ai-sharing", "brian-setup", "tend", "contexts"),
})
