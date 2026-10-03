
import { join } from "node:path"

import { managedRepositoryOf, type ManagedRepositories, type ManagedRepository } from "./lib/managed-workspaces"
import { defaultRosterRoot } from "./lib/worker-roster"

export type Settings = { me: string; capacity: number; statePath: string; branch: string; team: string; workspaceRepo: ManagedRepository; productChannel: string }

const backlogStatePath = (environment: Readonly<Record<string, string | undefined>>) => join(defaultRosterRoot(environment, "backlog"), "backlog.json")

export const settingsOf = (environment: Readonly<Record<string, string | undefined>>, catalog: ManagedRepositories): Settings => ({
  me: "me",
  capacity: Number(environment.BACKLOG_CAPACITY ?? 5),
  statePath: backlogStatePath(environment),
  branch: environment.BACKLOG_BRANCH_PREFIX ?? "brian",
  team: environment.BACKLOG_TEAM ?? "THE",
  workspaceRepo: managedRepositoryOf(environment.BACKLOG_WORKSPACE_REPO ?? "monorepo", "BACKLOG_WORKSPACE_REPO", catalog),
  productChannel: environment.BACKLOG_PRODUCT_CHANNEL ?? "product",
})
