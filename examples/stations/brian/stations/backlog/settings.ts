
import { join } from "node:path"

import { managedRepositoryOf, type ManagedRepositories, type ManagedRepository } from "./lib/managed-workspaces"
import { defaultRosterRoot } from "./lib/worker-roster"
import { DUE_DATES, type DueDateSettings } from "./due-dates"
import { FOLLOW_UP_QUEUE, type FollowUpQueueSettings } from "./follow-up-queue"

export type Settings = { me: string; capacity: number; statePath: string; branch: string; team: string; workspaceRepo: ManagedRepository; productChannel: string; dueDates: DueDateSettings; followUpQueue: FollowUpQueueSettings }

const countOf = (text: string | undefined, fallback: number): number => {
  const count = Number(text)
  return text !== undefined && Number.isInteger(count) && count > 0 ? count : fallback
}

const followUpQueueOf = (environment: Readonly<Record<string, string | undefined>>): FollowUpQueueSettings => ({
  startAt: countOf(environment.BACKLOG_FOLLOW_UPS_START_AT, FOLLOW_UP_QUEUE.startAt),
  quietHours: countOf(environment.BACKLOG_FOLLOW_UPS_QUIET_HOURS, FOLLOW_UP_QUEUE.quietHours),
  cap: countOf(environment.BACKLOG_FOLLOW_UPS_CAP, FOLLOW_UP_QUEUE.cap),
})

const backlogStatePath = (environment: Readonly<Record<string, string | undefined>>) => join(defaultRosterRoot(environment, "backlog"), "backlog.json")

export const settingsOf = (environment: Readonly<Record<string, string | undefined>>, catalog: ManagedRepositories): Settings => ({
  me: "me",
  capacity: Number(environment.BACKLOG_CAPACITY ?? 5),
  statePath: backlogStatePath(environment),
  branch: environment.BACKLOG_BRANCH_PREFIX ?? "brian",
  team: environment.BACKLOG_TEAM ?? "THE",
  workspaceRepo: managedRepositoryOf(environment.BACKLOG_WORKSPACE_REPO ?? "monorepo", "BACKLOG_WORKSPACE_REPO", catalog),
  productChannel: environment.BACKLOG_PRODUCT_CHANNEL ?? "product",
  dueDates: DUE_DATES,
  followUpQueue: followUpQueueOf(environment),
})
