import type { DotState, StationPresenter } from "tend/kit"

import type { Phase } from "./memory"
import type { DrawnWatcher, UpkeepDraw } from "./view"

export const PHASE_DOT: Readonly<Record<Phase, DotState>> = {
  ready: "needs",
  installing: "needs",
  speccing: "working",
  building: "working",
  done: "settled",
  dismissed: "gone",
}

export const PHASE_WORD: Readonly<Record<Phase, string>> = {
  ready: "Needs your go-ahead",
  installing: "Needs your install",
  speccing: "Writing the spec",
  building: "Building",
  done: "Done",
  dismissed: "Not a Tend problem",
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

export const needsWordOf = (draw: UpkeepDraw): string =>
  draw.needs === 0 ? "nothing needs you" : `${draw.needs} ${draw.needs === 1 ? "needs" : "need"} you`

export const presentUpkeep: StationPresenter<UpkeepDraw | null> = ({ draw }) =>
  draw === null ? {} : { subtitle: `${needsWordOf(draw)} · uplifters on ${draw.agents.uplifters.map((pick) => pick.label).join(", then ")} · this Mac` }
