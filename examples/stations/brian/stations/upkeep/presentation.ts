import type { CodeFailureFrameKind } from "tend"
import type { DotState, StationPresenter } from "tend/kit"

import type { Phase } from "./memory"
import { clockOf } from "./lib/text"
import type { DrawnSweep, DrawnUnread, DrawnWatcher, StationPhase, UpkeepDraw } from "./view"

export const PHASE_DOT: Readonly<Record<Phase, DotState>> = {
  asking: "needs",
  installing: "working",
  waiting: "working",
  reading: "working",
  queued: "working",
  building: "working",
  done: "settled",
  dismissed: "gone",
  joined: "gone",
}

export { TIER_LABEL as PHASE_WORD } from "./view"

export type StationPress = "fix" | "letGo"

const FAILURE_WORD: Readonly<Record<CodeFailureFrameKind, string>> = {
  "stopped-after-failure": "Stopped after its one restart",
  "restarted-after-failure": "Restarted after a failure",
  "reload-failing": "Its build failed",
  "loop-failing": "Its loop failed",
  "arrival-failing": "Its arrival failed",
}

export const failureWordOf = (kind: string): string => Object.hasOwn(FAILURE_WORD, kind) ? FAILURE_WORD[kind as CodeFailureFrameKind] : kind

export const STATION_PHASE: Readonly<Record<StationPhase, { word: string; dot: DotState; presses: readonly StationPress[] }>> = {
  failing: { word: "Failing", dot: "needs", presses: ["fix"] },
  "needs-you": { word: "Needs you", dot: "needs", presses: ["letGo"] },
  "failed-again": { word: "Failed again · fixer told", dot: "working", presses: ["letGo"] },
  fixing: { word: "Fixing", dot: "working", presses: ["letGo"] },
  waiting: { word: "Landed · waiting for its reload", dot: "working", presses: [] },
  watching: { word: "Landed · watching it run", dot: "working", presses: [] },
  healthy: { word: "Healthy", dot: "settled", presses: [] },
  "let-go": { word: "Let go", dot: "gone", presses: [] },
}

const minutesAgo = (at: string, now: number): string => {
  const minutes = Math.max(0, Math.round((now - Date.parse(at)) / 60_000))
  return minutes === 0 ? "just now" : `${minutes}m ago`
}

export const watcherLineOf = (watcher: DrawnWatcher): string =>
  watcher.on ? "reads both daemons' logs" : "off: no logs are read, nothing is filed on its own"

export const watcherFactsOf = (watcher: DrawnWatcher, now: number): string => {
  if (!watcher.on || watcher.lastPassAt === null) return ""
  return [`last pass ${minutesAgo(watcher.lastPassAt, now)}`, `${watcher.filtered} error lines kept`, `${watcher.sent} sent to Luna`, `${watcher.filed} filed`].join(" · ")
}

const GIGABYTE = 1024 ** 3

export const sweepLineOf = (sweep: DrawnSweep, now: number): string =>
  `Freed ${sweep.freed} ${sweep.freed === 1 ? "clone" : "clones"}, ${(sweep.bytes / GIGABYTE).toFixed(1)} GB · ${minutesAgo(sweep.at, now)}`

export const unreadLineOf = (unread: DrawnUnread): string => `${unread.machine} reports unread since ${clockOf(Date.parse(unread.since))}`

export const needsWordOf = (draw: UpkeepDraw): string =>
  draw.needs === 0 ? "nothing needs you" : `${draw.needs} ${draw.needs === 1 ? "needs" : "need"} you`

export const presentUpkeep: StationPresenter<UpkeepDraw | null> = ({ draw }) =>
  draw === null ? {} : { subtitle: `${needsWordOf(draw)} · ${draw.keeper.open} open · keeper and builders start on ${draw.agents.uplifter.label} · this Mac` }
