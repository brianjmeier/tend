// settings.ts — what the retrospective is told about its world, from `RETROSPECTIVE_*` with the Backlog's words as defaults: the GitHub repository the ledger's pull requests live in, the managed repository the worker clones, the Linear team, the Slack product and alert channels, where the runs are kept. Imports the managed repositories and the profile's roster root.

import { join } from "node:path"

import { REPOSITORIES, type ManagedRepository } from "./lib/managed-workspaces"
import { defaultRosterRoot } from "./lib/worker-roster"

/** `repo` is the repository as GitHub names it (`owner/name`), read off the managed repository's origin; `workspaceRepo` the managed repository the worker clones so `gh` resolves the repo from its checkout. */
export type Settings = { repo: string; workspaceRepo: ManagedRepository; team: string; productChannel: string; alertChannel: string; statePath: string }

export const managedRepositoryOf = (name: string): ManagedRepository => {
  if (!Object.hasOwn(REPOSITORIES, name)) throw new Error(`RETROSPECTIVE_WORKSPACE_REPO must be one of: ${Object.keys(REPOSITORIES).join(", ")}.`)
  return name as ManagedRepository
}

export const repoNameOf = (workspaceRepo: ManagedRepository): string => {
  const match = /^git@github\.com:([^/]+)\/([^/]+)\.git$/.exec(REPOSITORIES[workspaceRepo].origin)
  if (match === null) throw new Error(`The managed repository origin is not a GitHub SSH origin: ${workspaceRepo}.`)
  return `${match[1]}/${match[2]}`
}

export const retrospectiveStatePath = (environment: Readonly<Record<string, string | undefined>> = process.env) => join(defaultRosterRoot(environment, "retrospective"), "retrospective.json")

export const settingsOf = (environment: Readonly<Record<string, string | undefined>> = process.env): Settings => {
  const workspaceRepo = managedRepositoryOf(environment.RETROSPECTIVE_WORKSPACE_REPO ?? environment.BACKLOG_WORKSPACE_REPO ?? "monorepo")
  return {
    repo: environment.RETROSPECTIVE_REPO ?? repoNameOf(workspaceRepo),
    workspaceRepo,
    team: environment.RETROSPECTIVE_TEAM ?? environment.BACKLOG_TEAM ?? "THE",
    productChannel: environment.RETROSPECTIVE_PRODUCT_CHANNEL ?? environment.BACKLOG_PRODUCT_CHANNEL ?? "product",
    alertChannel: environment.RETROSPECTIVE_ALERT_CHANNEL ?? "alerts",
    statePath: retrospectiveStatePath(environment),
  }
}
