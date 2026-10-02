import { SIDEBAR_ROW_BUDGET } from "./sidebar-model"

export const SIDEBAR_NOW = Date.parse("2026-09-03T12:00:00Z")

/** The column's inputs no test is about, spread first so a test names only what it varies. */
export const sidebarInputs = {
  machinePins: new Map(),
  folded: new Set<string>(),
  expanded: new Set<string>(),
  detachedSessionIds: new Set<string>(),
  budget: SIDEBAR_ROW_BUDGET,
  order: [],
  now: SIDEBAR_NOW,
  viewFailures: new Map(),
} as const
