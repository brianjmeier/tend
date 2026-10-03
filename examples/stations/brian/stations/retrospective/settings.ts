
import { join } from "node:path"

import { githubNameOf, managedRepositoryOf, type ManagedRepositories, type ManagedRepository } from "./lib/managed-workspaces"
import { defaultRosterRoot } from "./lib/worker-roster"

export type Settings = { repo: string; workspaceRepo: ManagedRepository; team: string; productChannel: string; alertChannel: string; statePath: string }

const retrospectiveStatePath = (environment: Readonly<Record<string, string | undefined>>) => join(defaultRosterRoot(environment, "retrospective"), "retrospective.json")

export const settingsOf = (environment: Readonly<Record<string, string | undefined>>, catalog: ManagedRepositories): Settings => {
  const workspaceRepo = managedRepositoryOf(environment.RETROSPECTIVE_WORKSPACE_REPO ?? environment.BACKLOG_WORKSPACE_REPO ?? "monorepo", "RETROSPECTIVE_WORKSPACE_REPO", catalog)
  return {
    repo: environment.RETROSPECTIVE_REPO ?? githubNameOf(workspaceRepo, catalog),
    workspaceRepo,
    team: environment.RETROSPECTIVE_TEAM ?? environment.BACKLOG_TEAM ?? "THE",
    productChannel: environment.RETROSPECTIVE_PRODUCT_CHANNEL ?? environment.BACKLOG_PRODUCT_CHANNEL ?? "product",
    alertChannel: environment.RETROSPECTIVE_ALERT_CHANNEL ?? "alerts",
    statePath: retrospectiveStatePath(environment),
  }
}
