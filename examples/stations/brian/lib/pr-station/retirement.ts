import type { RosterEntry } from "../roster-entry"
import { workerAboutOf, type Known } from "../session-retirement"
import type { LaneName, PullRequest } from "./memory"

type Ran = { readonly pr: number; readonly lane: LaneName; readonly head: string }

/** What GitHub last said of a PR the Fixers or Reviewers list may no longer hold: merged or closed, and its last head. */
type Finished = { readonly isFinished: boolean; readonly heads: readonly string[] }

/** What Fixers or Reviewers knows of one of its Workers: settled once its PR merged or
 *  closed, or once the lane it ran landed and the PR's head moved past the
 *  head it ran at; GitHub holds the PR's head for its clone. */
export const knownOfPrWorker = (prs: readonly PullRequest[], ran: Ran | null, entry: RosterEntry, finished: Finished): Known => {
  const pr = ran === null ? undefined : prs.find((each) => each.gh.number === ran.pr)
  if (ran === null || pr === undefined) return { isSettled: finished.isFinished, about: workerAboutOf(entry), heads: finished.heads }
  const hasLanded = pr.memory.handled[ran.lane] !== undefined && pr.gh.head !== ran.head
  return { isSettled: finished.isFinished || pr.gh.isMerged || hasLanded, about: `#${ran.pr}`, heads: [pr.gh.head, ...finished.heads] }
}
