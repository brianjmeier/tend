import { join } from "node:path"
import { OWN_ACCOUNT } from "tend"

import { managedRepositoryOf, type ManagedRepositories, type ManagedRepository } from "./lib/managed-workspaces"
import { defaultRosterRoot } from "./lib/worker-roster"

export type UplifterAgent =
  | { program: "claude-code"; account: typeof OWN_ACCOUNT; model: "claude-opus-5-5" }
  | { program: "pi"; model: "openai-codex/gpt-6.1-sol" }

export type WatcherAgent = { program: "pi"; model: "openai-codex/gpt-6-luna" }

export type Settings = {
  statePath: string
  workspaceRepo: ManagedRepository
  uplifter: UplifterAgent
  watcher: WatcherAgent
  setupStations: string
}

export const CLAUDE_CODE_UPLIFTER: UplifterAgent = { program: "claude-code", account: OWN_ACCOUNT, model: "claude-opus-5-5" }
export const PI_UPLIFTER: UplifterAgent = { program: "pi", model: "openai-codex/gpt-6.1-sol" }
export const LUNA_WATCHER: WatcherAgent = { program: "pi", model: "openai-codex/gpt-6-luna" }

const uplifterOf = (value: string | undefined): UplifterAgent => {
  if (value === undefined || value === "claude-code") return CLAUDE_CODE_UPLIFTER
  if (value === "pi") return PI_UPLIFTER
  throw new Error(`UPKEEP_PROGRAM must be claude-code or pi, not "${value}".`)
}

export const settingsOf = (environment: Readonly<Record<string, string | undefined>>, catalog: ManagedRepositories): Settings => ({
  statePath: join(defaultRosterRoot(environment, "upkeep"), "upkeep.json"),
  workspaceRepo: managedRepositoryOf(environment.UPKEEP_WORKSPACE_REPO ?? "tend", "UPKEEP_WORKSPACE_REPO", catalog),
  uplifter: uplifterOf(environment.UPKEEP_PROGRAM),
  watcher: LUNA_WATCHER,
  setupStations: environment.UPKEEP_SETUP_STATIONS ?? join(environment.HOME ?? "~", "dev", "ai-sharing", "brian-setup", "tend", "contexts"),
})
