import { composedHarness } from "./daemon"
import type { Harness } from "./harness"
import type { ModuleId } from "./modules"

export const WIRED: readonly ModuleId[] = [
  "state/state",
  "state/boot",
  "link/serve",
  "link/link",
  "link/machines",
  "runtime/runtime",
  "runtime/registry",
  "runtime/loader",
  "runtime/admission",
  "runtime/gate",
  "tendies/tendies",
  "tendies/runs",
  "tendies/worktrees",
  "conversations/turns",
  "conversations/mail",
  "conversations/asks",
  "gardens/gardens",
  "gardens/settings",
  "gardens/templates",
  "gardens/boards",
  "runtime/listeners",
  "runtime/isolate",
]

export const harness = (): Harness | null => composedHarness
