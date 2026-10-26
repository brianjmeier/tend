import { join } from "node:path"
import { setting, settingsOf as admittedSettingsOf } from "tend"

import { managedRepositoryOf, type ManagedRepositories, type ManagedRepository } from "./lib/managed-workspaces"
import { defaultRosterRoot } from "./lib/worker-roster"

export type Setup = {
  repository: ManagedRepository
  checkout: string
  root: string
  stations: string
}

export type Settings = {
  statePath: string
  fixesPath: string
  workspaceRepo: ManagedRepository
  setup: Setup
  tendCheckout: string
  buildersAtOnce: number
}

export const UPKEEP_SETTINGS = {
  buildersAtOnce: setting.text({ title: "How many builders Upkeep runs at once", default: "6" }),
}

const WHOLE = /^[1-9]\d*$/

const buildersAtOnceOf = (values: unknown): number => {
  const { buildersAtOnce } = admittedSettingsOf(UPKEEP_SETTINGS, values, "upkeep")
  if (!WHOLE.test(buildersAtOnce)) throw new Error(`Upkeep's buildersAtOnce must be a whole number above zero, not "${buildersAtOnce}".`)
  return Number(buildersAtOnce)
}

export const setupStationsOf = (setup: Setup): string => join(setup.checkout, setup.root, setup.stations)

export const settingsOf = (environment: Readonly<Record<string, string | undefined>>, catalog: ManagedRepositories, values: unknown): Settings => ({
  statePath: join(defaultRosterRoot(environment, "upkeep"), "upkeep.json"),
  fixesPath: join(defaultRosterRoot(environment, "upkeep"), "fixes.json"),
  workspaceRepo: managedRepositoryOf(environment.UPKEEP_WORKSPACE_REPO ?? "tend", "UPKEEP_WORKSPACE_REPO", catalog),
  setup: {
    repository: managedRepositoryOf(environment.UPKEEP_SETUP_REPO ?? "ai-sharing", "UPKEEP_SETUP_REPO", catalog),
    checkout: environment.UPKEEP_SETUP_CHECKOUT ?? join(environment.HOME ?? "~", "dev", "ai-sharing"),
    root: join("brian-setup", "tend"),
    stations: "contexts",
  },
  tendCheckout: environment.UPKEEP_TEND_CHECKOUT ?? join(environment.HOME ?? "~", "dev", "tend"),
  buildersAtOnce: buildersAtOnceOf(values),
})
