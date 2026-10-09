
import { CLAIM_TTL_MS, threadsAwaitingAuthor, type GitHubFacts } from "./facts"
import { memoryRules } from "./lib/lanes/lane"
import { hasGivenUp as hasGivenUpAt, hasLandedAt, isHandledBy, isMutedAt } from "./lib/lanes/memory"
import { rule as laneRule, wait as laneWait, type Holds as LaneHolds, type Rule as LaneRule } from "./lib/lanes/rules"
import type { LaneName, PullRequest } from "./memory"

export type Holds = LaneHolds<PullRequest>
type Rule = LaneRule<PullRequest>
const rule = (name: string, reason: string, holds: Holds): Rule => laneRule(name, reason, holds)
const wait = (name: string, reason: string, holds: Holds): Rule => laneWait(name, reason, holds)

export { leadingRefusal, stops, waits } from "./lib/lanes/rules"
export { isBusy, isRunning, isStopping } from "./lib/lanes/memory"

const headOf = (pr: PullRequest) => pr.gh.head
export const isMuted = (pr: PullRequest) => isMutedAt(pr.memory, headOf(pr))
export const hasGivenUp = (pr: PullRequest) => hasGivenUpAt(pr.memory, headOf(pr))
export const isAsked = (pr: PullRequest, me: string) => pr.gh.requestedReviewers.includes(me) || pr.gh.isRereviewAsked
const isOurHeadCommit = (pr: PullRequest, me: string) => pr.gh.lastCommitBy === me
export const isHandledAtHead = (pr: PullRequest) => Object.values(pr.memory.handled).includes(pr.gh.head)
const isFixHandledAtHead = (pr: PullRequest) => Object.entries(pr.memory.handled).some(([lane, head]) => lane !== "self-review" && head === pr.gh.head)
export const liveClaimerOf = (pr: PullRequest): string | null => (pr.gh.reviewClaim !== null && pr.gh.reviewClaim.ageMs < CLAIM_TTL_MS ? pr.gh.reviewClaim.by : null)
export const isClaimedByAnother = (pr: PullRequest, me: string) => {
  const claimer = liveClaimerOf(pr)
  return claimer !== null && claimer !== me
}
export const isClaimedByUs = (pr: PullRequest, me: string) => liveClaimerOf(pr) === me
const isReviewedAtHead = (pr: PullRequest) => pr.gh.myLastReviewAt === pr.gh.head
const wasDequeued = (pr: PullRequest) => pr.gh.dequeued !== null
export const hasMyChangeRequest = (pr: PullRequest) => pr.gh.myLastVerdict !== null && pr.gh.myLastVerdict.state === "CHANGES_REQUESTED"
const isRedAtPushedHead = (pr: PullRequest) => pr.gh.isCiFailing && hasLandedAt(pr.memory, pr.gh.head, "fix")
type FixSource = { base: string; feedback: string[]; ejectedAt: string | null }
export const fixSourceOf = (gh: GitHubFacts): string => JSON.stringify({ base: gh.baseHead, feedback: gh.reviewFeedback, ejectedAt: gh.dequeued?.at ?? null })
const handledFixSourceOf = (pr: PullRequest): FixSource => {
  const stamp = pr.memory.handledSources.fix ?? ""
  try {
    const source = JSON.parse(stamp) as FixSource
    if (typeof source?.base === "string" && Array.isArray(source.feedback) && source.feedback.every((item) => typeof item === "string")) return { ...source, ejectedAt: typeof source.ejectedAt === "string" ? source.ejectedAt : null }
  } catch {}
  return { base: stamp, feedback: [], ejectedAt: null }
}
const hasNewEjection = (pr: PullRequest) => pr.gh.dequeued !== null && handledFixSourceOf(pr).ejectedAt !== pr.gh.dequeued.at
const hasConflictAtNewBase = (pr: PullRequest) => pr.gh.hasConflicts && handledFixSourceOf(pr).base !== pr.gh.baseHead
export const hasNewReviewFeedback = (pr: PullRequest) => {
  const handled = handledFixSourceOf(pr).feedback
  return pr.gh.reviewFeedback.some((feedback) => !handled.includes(feedback))
}

export const { isCaughtUp, isNotMuted, isNotStopping, isNotBusy, hasSession, hasNoOpenQuestion, hasNoDraft, isNotGivenUp, isAllowed } = memoryRules<PullRequest, LaneName>(headOf, "GitHub")

export const isMine              = rule("isMine",              "theirs",                (pr, me) => pr.gh.author === me)
export const isNotMine           = rule("isNotMine",           "yours",                 (pr, me) => pr.gh.author !== me)
export const isOpen              = rule("isOpen",              "draft",                 (pr) => !pr.gh.isDraft && !pr.gh.isMerged)
export const isFixable           = rule("isFixable",           "draft",                 (pr) => !pr.gh.isMerged && (!pr.gh.isDraft || pr.gh.promoteFrom !== null))
export const isDraft             = rule("isDraft",             "not a draft",           (pr) => pr.gh.isDraft && !pr.gh.isMerged)
export const isNotMerged         = rule("isNotMerged",         "merged",                (pr) => !pr.gh.isMerged)
export const hasNoHeldFix         = wait("hasNoHeldFix",         "fix waits for Push",     (pr) => !(pr.memory.landing?.by === "fix" && pr.memory.landing.land === false && pr.memory.landing.stamp === pr.gh.head))
export const isNotPromoting      = rule("isNotPromoting",      "finishing its stack rebase", (pr) => pr.gh.promoteFrom === null)
export const isMerged            = rule("isMerged",            "still open",            (pr) => pr.gh.isMerged)
export const doesOweFix          = rule("doesOweFix",          "nothing owed",          (pr, me) =>
  pr.gh.promoteFrom !== null || pr.gh.hasConflicts || pr.gh.isCiFailing || pr.gh.hasChangesRequested || wasDequeued(pr) || threadsAwaitingAuthor(pr.gh, me).length > 0)
export const isNotAdr            = rule("isNotAdr",            "ADR gated",             (pr) => pr.memory.pressed || !pr.gh.isAdr)
export const isCiGreenToReview   = wait("isCiGreenToReview",   "CI not green",          (pr) => pr.gh.isCiGreen || pr.gh.isAdr)
export const isReviewWanted      = rule("isReviewWanted",      "not asked",             (pr, me) => isAsked(pr, me) || pr.gh.approvalsShort > 0 || hasMyChangeRequest(pr))
export const isNotFixedAtHead    = rule("isNotFixedAtHead",    "handled at this head",  (pr) => pr.memory.pressed || hasNewEjection(pr) || !isFixHandledAtHead(pr) || isRedAtPushedHead(pr) || hasConflictAtNewBase(pr) || hasNewReviewFeedback(pr))
export const isNotReviewedAtHead = rule("isNotReviewedAtHead", "reviewed at this head", (pr) => pr.memory.pressed || (!isReviewedAtHead(pr) && !isHandledAtHead(pr)))
export const isNotSelfReviewed = rule("isNotSelfReviewed", "self-reviewed", (pr) => pr.memory.pressed || !pr.memory.handled["self-review"])
export const isHandedOverOrPressed = rule("isHandedOverOrPressed", "no worker", (pr) => pr.memory.pressed || Object.keys(pr.memory.sessions).length > 0)
const isDraftAtHead = (pr: PullRequest) => pr.memory.draft !== null && pr.memory.draft.head === pr.gh.head
export const hasNoDraftAtHead  = rule("hasNoDraftAtHead",  "a draft waits at this head", (pr) => !isDraftAtHead(pr))
export const hasDraftAtHead    = rule("hasDraftAtHead",    "no draft at this head",      isDraftAtHead)
export const isNotClaimedByAnother = rule("isNotClaimedByAnother", "another agent is on it", (pr, me) => pr.memory.pressed || !isClaimedByAnother(pr, me))
export const isOurHead            = rule("isOurHead",            "not our push",          isOurHeadCommit)
export const isReviewBotBehind    = rule("isReviewBotBehind",    "review bot is current",  (pr) => pr.gh.reviewBotReviewedAt !== pr.gh.head)
export const hasHeadSettled       = rule("hasHeadSettled",       "pushed just now",       (pr) => pr.gh.headAgeMs >= NUDGE_AFTER_MS)
export const isFixedAtHead        = rule("isFixedAtHead",        "not fixed at this head", (pr) => isHandledBy(pr.memory, pr.gh.head, "fix"))
export const isRereviewOwed       = rule("isRereviewOwed",       "no one to ask again",    (pr) => pr.gh.rereviewOwedBy.length > 0)
export const isNotRerequestedThisHead = rule("isNotRerequestedThisHead", "already asked again", (pr) => pr.memory.acted.rerequest !== pr.gh.head)
export const isNotNudgedThisHead  = rule("isNotNudgedThisHead",  "already asked",         (pr) => !pr.gh.hasNudgedThisHead && pr.memory.acted.nudge !== pr.gh.head)
export const isRereviewAskedSinceHeld = rule("isRereviewAskedSinceHeld", "not asked since held", (pr) => pr.gh.isRereviewAskedSinceHeld)
export const hasNoFixPending = wait("hasNoFixPending", "a fix comes first", (pr, me) => !(isFixable.holds(pr, me) && doesOweFix.holds(pr, me) && isNotFixedAtHead.holds(pr, me)))
export const isParentNotOwingFix = wait("isParentNotOwingFix", "waiting for its parent", (pr, me) => pr.parent === null || !doesOweFix.holds(pr.parent, me))

export const NUDGE_AFTER_MS = 30 * 60_000

const PROVIDER_WALL_MS = 60 * 60_000
let providerWallUntil = 0
export const noteProviderWall = (now: number) => { providerWallUntil = now + PROVIDER_WALL_MS }
export const resetProviderWall = () => { providerWallUntil = 0 }
export const isProviderUp = wait("isProviderUp", "provider wall — reviews paused", (pr) => providerWallUntil <= (pr.readAt ?? Infinity))
