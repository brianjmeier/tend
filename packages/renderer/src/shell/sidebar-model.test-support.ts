import { testClock } from "../../../protocol/src/test-clock"
import { SIDEBAR_ROW_BUDGET } from "./sidebar-model"

export const sidebarClock = () => testClock({ startsAt: Date.parse("2026-09-03T12:00:00Z") })
export const SIDEBAR_NOW = sidebarClock().at(0)

export const sidebarInputs = {
  machinePins: new Map(),
  folded: new Set<string>(),
  expanded: new Set<string>(),
  activeTab: null,
  detachedSessionIds: new Set<string>(),
  budget: SIDEBAR_ROW_BUDGET,
  order: [],
  now: SIDEBAR_NOW,
  viewFailures: new Map(),
} as const
