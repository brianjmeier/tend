// rules.ts — the spec: every reason a PR is or is not picked, as a named question that carries its reason. Imports facts, memory, lib/lanes.

import { CLAIM_TTL_MS, threadsAwaitingAuthor } from "./facts"
import { memoryRules } from "./lib/lanes/lane"
import { hasGivenUp as hasGivenUpAt, hasLandedAt, isMutedAt } from "./lib/lanes/memory"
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
// Fix and Review partition the PRs, so a head any lane handled is handled: the review lane's `nothing` at a head is a fix lane's too.
export const isHandledAtHead = (pr: PullRequest) => Object.values(pr.memory.handled).includes(pr.gh.head)
/** Who holds a live claim on the review of this head: null once the claim is a day old, by protocol. */
export const liveClaimerOf = (pr: PullRequest): string | null => (pr.gh.reviewClaim !== null && pr.gh.reviewClaim.ageMs < CLAIM_TTL_MS ? pr.gh.reviewClaim.by : null)
export const isClaimedByAnother = (pr: PullRequest, me: string) => {
  const claimer = liveClaimerOf(pr)
  return claimer !== null && claimer !== me
}
export const isClaimedByUs = (pr: PullRequest, me: string) => liveClaimerOf(pr) === me
const isReviewedAtHead = (pr: PullRequest) => pr.gh.myLastReviewAt === pr.gh.head
const wasDequeued = (pr: PullRequest) => pr.gh.dequeuedReason !== null
/** My change request stands on the PR, at this head or an older one: GitHub's decision stays CHANGES_REQUESTED, short of no approval, until I look again — so a push by the author wants my review as much as an ask does. Read off my last verdict, not GitHub's latest review per user: a comment I answer with demotes that one to COMMENTED while the change request stands. */
export const hasMyChangeRequest = (pr: PullRequest) => pr.gh.myLastVerdict !== null && pr.gh.myLastVerdict.state === "CHANGES_REQUESTED"
/** CI turned red at the head the fixer pushed: a fix is owed there once more, until the fixer's next word at that head. */
const isRedAtPushedHead = (pr: PullRequest) => pr.gh.isCiFailing && hasLandedAt(pr.memory, pr.gh.head, "fix")
/** A conflict can appear at an unchanged head when its base branch moves: a fix is owed once more for each base tip. */
const hasConflictAtNewBase = (pr: PullRequest) => pr.gh.hasConflicts && pr.memory.handledSources.fix !== pr.gh.baseHead

export const { isCaughtUp, isNotMuted, isNotStopping, isNotBusy, hasSession, hasNoOpenQuestion, hasNoDraft, isNotGivenUp, isAllowed } = memoryRules<PullRequest, LaneName>(headOf, "GitHub")

export const isMine              = rule("isMine",              "theirs",                (pr, me) => pr.gh.author === me)
export const isNotMine           = rule("isNotMine",           "yours",                 (pr, me) => pr.gh.author !== me)
export const isOpen              = rule("isOpen",              "draft",                 (pr) => !pr.gh.isDraft && !pr.gh.isMerged)
/** A watched direct-stack draft whose parent merged has one fix to do before it becomes ready. */
export const isFixable           = rule("isFixable",           "draft",                 (pr) => !pr.gh.isMerged && (!pr.gh.isDraft || pr.gh.promoteFrom !== null))
export const isDraft             = rule("isDraft",             "not a draft",           (pr) => pr.gh.isDraft && !pr.gh.isMerged)
export const isNotPromoting      = rule("isNotPromoting",      "finishing its stack rebase", (pr) => pr.gh.promoteFrom === null)
export const isMerged            = rule("isMerged",            "still open",            (pr) => pr.gh.isMerged)
export const doesOweFix          = rule("doesOweFix",          "nothing owed",          (pr, me) =>
  pr.gh.promoteFrom !== null || pr.gh.hasConflicts || pr.gh.isCiFailing || pr.gh.hasChangesRequested || wasDequeued(pr) || threadsAwaitingAuthor(pr.gh, me).length > 0)
export const isNotAdr            = rule("isNotAdr",            "ADR gated",             (pr) => pr.memory.pressed || !pr.gh.isAdr)
export const isCiGreenToReview   = wait("isCiGreenToReview",   "CI not green",          (pr) => pr.gh.isCiGreen || pr.gh.isAdr)
export const isReviewWanted      = rule("isReviewWanted",      "not asked",             (pr, me) => isAsked(pr, me) || pr.gh.approvalsShort > 0 || hasMyChangeRequest(pr))
export const isNotFixedAtHead    = rule("isNotFixedAtHead",    "handled at this head",  (pr) => pr.memory.pressed || wasDequeued(pr) || !isHandledAtHead(pr) || isRedAtPushedHead(pr) || hasConflictAtNewBase(pr))
export const isNotReviewedAtHead = rule("isNotReviewedAtHead", "reviewed at this head", (pr) => pr.memory.pressed || (!isReviewedAtHead(pr) && !isHandledAtHead(pr)))
/** The self-review's own stamp, and a review of ours posted at this head (a held self-review was once posted by Post, marking `review`): the author's push — fix's stamp — is what a new head is re-reviewed at, never a reason to skip it. */
export const isNotSelfReviewedAtHead = rule("isNotSelfReviewedAtHead", "self-reviewed at this head", (pr) =>
  pr.memory.pressed || (pr.memory.handled["self-review"] !== pr.gh.head && pr.memory.handled.review !== pr.gh.head))
/** A draft is self-reviewed once handed over — a session stands on it — or when he presses Review on it. */
export const isHandedOverOrPressed = rule("isHandedOverOrPressed", "no worker", (pr) => pr.memory.pressed || Object.keys(pr.memory.sessions).length > 0)
const isDraftAtHead = (pr: PullRequest) => pr.memory.draft !== null && pr.memory.draft.head === pr.gh.head
/** A held review's draft at this head waits on a person; a draft of an older head rides the re-review the moved head restarts. */
export const hasNoDraftAtHead  = rule("hasNoDraftAtHead",  "a draft waits at this head", (pr) => !isDraftAtHead(pr))
export const hasDraftAtHead    = rule("hasDraftAtHead",    "no draft at this head",      isDraftAtHead)
export const isNotClaimedByAnother = rule("isNotClaimedByAnother", "another agent is on it", (pr, me) => pr.memory.pressed || !isClaimedByAnother(pr, me))
export const isOurHead            = rule("isOurHead",            "not our push",          isOurHeadCommit)
export const isReviewBotBehind    = rule("isReviewBotBehind",    "review bot is current",  (pr) => pr.gh.reviewBotReviewedAt !== pr.gh.head)
export const hasHeadSettled       = rule("hasHeadSettled",       "pushed just now",       (pr) => pr.gh.headAgeMs >= NUDGE_AFTER_MS)
export const isNotNudgedThisHead  = rule("isNotNudgedThisHead",  "already asked",         (pr) => !pr.gh.hasNudgedThisHead && pr.memory.acted.nudge !== pr.gh.head)
export const isRereviewAskedSinceHeld = rule("isRereviewAskedSinceHeld", "not asked since held", (pr) => pr.gh.isRereviewAskedSinceHeld)
export const isParentNotOwingFix = wait("isParentNotOwingFix", "waiting for its parent", (pr, me) => pr.parent === null || !doesOweFix.holds(pr.parent, me))

export const NUDGE_AFTER_MS = 30 * 60_000

/** New review claims pause while a provider wall stands: the last failure a worker died of was one waking it cannot fix — a budget cap, broken credentials — so another claim would brick the same way and lock another PR for a day. Set where the failure is given up; time lifts it. */
const PROVIDER_WALL_MS = 60 * 60_000
let providerWallUntil = 0
export const noteProviderWall = (now: number) => { providerWallUntil = now + PROVIDER_WALL_MS }
/** Tests reset it between worlds; the wall itself is process-local on purpose: a restart that forgets it re-detects the next wall one claim later. */
export const resetProviderWall = () => { providerWallUntil = 0 }
export const isProviderUp = wait("isProviderUp", "provider wall — reviews paused", (pr) => providerWallUntil <= (pr.readAt ?? Infinity))
