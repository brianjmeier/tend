/** Explicit authored projections for the visual/test contexts. Production never imports this file. */
import { presentPullRequests } from "../../../examples/ui/pull-request-presentation"
import { presentWorkers } from "../../../examples/ui/delegated-presentation"
import { presentPlanner } from "../../../examples/ui/planner-presentation"
import type { TendBoardStation } from "../../../packages/protocol/src/client"

export const presentFixtureContext = (context: TendBoardStation): TendBoardStation => {
  const icon = ({ workers: "users", prs: "git", planner: "list", shells: "terminal", toolwrights: "wrench" } as const)[context.id as "workers"]
  const title = ({ workers: "New worker…", planner: "New plan…", shells: "Open shell…", toolwrights: "Send a Toolwright…" } as const)[context.id as "workers"]
  const present = ({ workers: presentWorkers, prs: presentPullRequests, planner: presentPlanner } as const)[context.id as "workers"]
  return {
    ...context,
    ...(context.icon === undefined && icon !== undefined ? { icon } : {}),
    ...(context.actions === undefined && title !== undefined ? { actions: [{ name: "create", title, primary: true as const, takesInput: true }] } : {}),
    ...(present === undefined ? {} : { presentation: present(context) }),
  }
}
