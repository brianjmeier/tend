/** Explicit authored projections for the visual/test stations. Production never imports this file. */
import { presentPullRequests } from "../../../examples/ui/pull-request-presentation"
import { presentWorkers } from "../../../examples/ui/delegated-presentation"
import { presentPlanner } from "../../../examples/ui/planner-presentation"
import type { TendBoardStation } from "../../../packages/protocol/src/client"

/** The fixture presenters print no ages; their stamp is the epoch. */
const FIXTURE_NOW = 0

export const presentFixtureStation = (station: TendBoardStation): TendBoardStation => {
  const icon = ({ workers: "users", prs: "git", planner: "list", shells: "terminal", toolwrights: "wrench" } as const)[station.id as "workers"]
  const title = ({ workers: "New worker…", planner: "New plan…", shells: "Open shell…", toolwrights: "Send a Toolwright…" } as const)[station.id as "workers"]
  const present = ({ workers: presentWorkers, prs: presentPullRequests, planner: presentPlanner } as const)[station.id as "workers"]
  return {
    ...station,
    ...(station.icon === undefined && icon !== undefined ? { icon } : {}),
    ...(station.actions === undefined && title !== undefined ? { actions: [{ name: "create", title, primary: true as const, takesInput: true }] } : {}),
    ...(present === undefined ? {} : { presentation: present({ draw: station.draw, sessions: station.sessions, now: FIXTURE_NOW }) }),
  }
}
