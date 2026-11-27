import type { LimitKind } from "../../protocol/src/index"
import type { AdapterKind } from "./index"

export const LIMITS_REPORTED: Readonly<Record<AdapterKind, readonly LimitKind[]>> = {
  "claude-code": ["five-hour", "weekly", "usage"],
  codex: ["five-hour", "weekly", "usage"],
  pi: ["budget", "usage"],
  opencode: [],
}
