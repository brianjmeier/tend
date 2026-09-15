// settings.ts — what the context is told about its world, from `BACKLOG_*` with defaults: who Brian is on the source, how many spec workers at once, where the memories live, the builders' branch prefix and repository, the team, the product channel. Imports the profile's roster root and the managed repositories.

import { join } from "node:path"

import { REPOSITORIES, type ManagedRepository } from "./lib/managed-workspaces"
import { defaultRosterRoot } from "./lib/worker-roster"

/** `me` is the adapter's word for Brian whoever he is on the source (the rules read it, never a login); `branch` is the prefix a builder's branch takes; `workspaceRepo` the managed repository builders clone; `productChannel` the Slack channel a spec worker asks product questions in. */
export type Settings = { me: string; capacity: number; statePath: string; branch: string; team: string; workspaceRepo: ManagedRepository; productChannel: string }

export const managedRepositoryOf = (name: string): ManagedRepository => {
  if (!Object.hasOwn(REPOSITORIES, name)) throw new Error(`BACKLOG_WORKSPACE_REPO must be one of: ${Object.keys(REPOSITORIES).join(", ")}.`)
  return name as ManagedRepository
}

export const backlogStatePath = (environment: Readonly<Record<string, string | undefined>> = process.env) => join(defaultRosterRoot(environment, "backlog"), "backlog.json")

export const settingsOf = (environment: Readonly<Record<string, string | undefined>> = process.env): Settings => ({
  me: "me",
  capacity: Number(environment.BACKLOG_CAPACITY ?? 5),
  statePath: backlogStatePath(environment),
  branch: environment.BACKLOG_BRANCH_PREFIX ?? "brian",
  team: environment.BACKLOG_TEAM ?? "THE",
  workspaceRepo: managedRepositoryOf(environment.BACKLOG_WORKSPACE_REPO ?? "monorepo"),
  productChannel: environment.BACKLOG_PRODUCT_CHANNEL ?? "product",
})
