import type { RosterEntry } from "./lib/roster-entry"
import { workerAboutOf, type Known } from "./lib/session-retirement"
import type { LaneName, PullRequest } from "./memory"

type Ran = { readonly pr: number; readonly lane: LaneName; readonly head: string }

/** What PRs knows of one of its Workers: settled once its PR merged or
 *  closed, or once the lane it ran landed and the PR's head moved past the
 *  head it ran at; GitHub holds the PR's head for its clone. */
export const knownOfPrWorker = (prs: readonly PullRequest[], ran: Ran | null, entry: RosterEntry): Known => {
  const pr = ran === null ? undefined : prs.find((each) => each.gh.number === ran.pr)
  if (ran === null || pr === undefined) return { isSettled: false, about: workerAboutOf(entry), heads: [] }
  const hasLanded = pr.memory.handled[ran.lane] !== undefined && pr.gh.head !== ran.head
  return { isSettled: pr.gh.isMerged || hasLanded, about: `#${ran.pr}`, heads: [pr.gh.head] }
}
