
import { CLAIM_TTL_MS, isStacked } from "./facts"
import { hasOutsideApproval, isAskedToFix, isDraftConflicting, isFixerPaused, isRebaseRefused, owesFix, owesRevision } from "./obligations"
import { memoryRules, skipOnPress } from "../lanes/lane"
import { givenUpAt, hasGivenUp as hasGivenUpAt, isMutedAt, isRunning, type Failure, type Session } from "../lanes/memory"
import { rule as laneRule, wait as laneWait, type Holds as LaneHolds, type Rule as LaneRule } from "../rules-engine/rules"
import type { LaneName, PullRequest } from "./memory"
import { holderName } from "../pr-leases"
import { ageOf } from "../text"

export type Holds = LaneHolds<PullRequest>
type Rule = LaneRule<PullRequest>
const rule = (name: string, reason: string, holds: Holds): Rule => laneRule(name, reason, holds)
const wait = (name: string, reason: string, holds: Holds): Rule => laneWait(name, reason, holds)

export { leadingRefusal, stops, waits } from "../rules-engine/rules"
export { isBusy, isRunning, isStopping } from "../lanes/memory"

const headOf = (pr: PullRequest) => pr.gh.head
export const isMuted = (pr: PullRequest) => isMutedAt(pr.memory, headOf(pr))
/** Lanes that only read the PR: their worker giving up holds that lane alone, never the PR's own work. */
const READS_ONLY: readonly LaneName[] = ["followups"]
const givenUpEntryOf = (pr: PullRequest, isReading: boolean): [LaneName, Failure] | null =>
  givenUpAt(pr.memory, headOf(pr)).find(([lane]) => READS_ONLY.includes(lane) === isReading) ?? null
const givenUpOf = (pr: PullRequest, isReading: boolean): Failure | null => givenUpEntryOf(pr, isReading)?.[1] ?? null
export const givenUpLaneOf = (pr: PullRequest, isReading: boolean): LaneName | null => givenUpEntryOf(pr, isReading)?.[0] ?? null
/** The failure of a worker on the PR's own work that gave up at this head. */
export const givenUpWorkOf = (pr: PullRequest) => givenUpOf(pr, false)
export const givenUpReadingOf = (pr: PullRequest) => givenUpOf(pr, true)
export const hasGivenUp = (pr: PullRequest) => givenUpWorkOf(pr) !== null
export const hasGivenUpReading = (pr: PullRequest) => givenUpReadingOf(pr) !== null
export const isAsked = (pr: PullRequest, me: string) => pr.gh.requestedReviewers.includes(me) || pr.gh.reviewAsks.length > 0
const isOurHeadCommit = (pr: PullRequest, me: string) => pr.gh.lastCommitBy === me
export const isHandledAtHead = (pr: PullRequest) => Object.values(pr.memory.handled).includes(pr.gh.head)
export const liveClaimerOf = (pr: PullRequest): string | null => (pr.gh.reviewClaim !== null && pr.gh.reviewClaim.ageMs < CLAIM_TTL_MS ? pr.gh.reviewClaim.by : null)
export const isClaimedByAnother = (pr: PullRequest, me: string) => {
  const claimer = liveClaimerOf(pr)
  return claimer !== null && claimer !== me
}
export const isClaimedByUs = (pr: PullRequest, me: string) => liveClaimerOf(pr) === me
const isReviewedAtHead = (pr: PullRequest) => pr.gh.myLastReviewAt === pr.gh.head
export const hasMyChangeRequest = (pr: PullRequest) => pr.gh.myLastVerdict !== null && pr.gh.myLastVerdict.state === "CHANGES_REQUESTED"

export const { isCaughtUp, isNotMuted, isNotStopping, isNotWaitingOnSubWorker, isNotBusy, hasSession, hasNoOpenQuestion, hasNoDraft, isNotParked, isAllowed } = memoryRules<PullRequest, LaneName>(headOf, "GitHub")
export const isNotGivenUp = skipOnPress(rule("isNotGivenUp", "gave up at this head", (pr) => !hasGivenUp(pr)))
export const isNothingGivenUp = skipOnPress(rule("isNothingGivenUp", "gave up at this head", (pr) => !hasGivenUpAt(pr.memory, headOf(pr))))

export const isAuthor: Holds = (pr, me) => pr.gh.author === me
export { owesFix }
export const isOpenForReview: Holds = (pr) => !pr.gh.isDraft && !pr.gh.isMerged
const isAdrCleared: Holds = (pr) => !pr.gh.isAdr
export const isCiGreenForReview: Holds = (pr) => pr.gh.isCiGreen || pr.gh.isAdr
export const wantsReview: Holds = (pr, me) => isAsked(pr, me) || pr.gh.approvalsShort > 0 || hasMyChangeRequest(pr) || (pr.memory.pressed && pr.memory.pressedFor === "review")
export const isUnreviewedAtHead: Holds = (pr) => pr.memory.pressed || pr.gh.reviewAsks.length > 0 || (!isReviewedAtHead(pr) && !isHandledAtHead(pr))

export const isMine              = rule("isMine",              "theirs",                isAuthor)
export const isNotMine           = rule("isNotMine",           "yours",                 (pr, me) => !isAuthor(pr, me))
export const isOpen              = rule("isOpen",              "draft",                 isOpenForReview)
export const isFixable           = rule("isFixable",           "draft",                 (pr) => (!pr.gh.isMerged && (!pr.gh.isDraft || pr.gh.promoteFrom !== null || isAskedToFix(pr))) || isDraftConflicting(pr))
export const isFixSwitchedOn     = rule("isAllowed",           "switch off",            (pr) => pr.memory.mode !== "off" || isRebaseRefused(pr))
export const isFixAllowed        = skipOnPress(isFixSwitchedOn)
export const isDraft             = rule("isDraft",             "not a draft",           (pr) => pr.gh.isDraft && !pr.gh.isMerged)
const leaseAgeOf = (since: string, readAt: number | undefined): string[] => {
  const age = readAt === undefined || readAt < Date.parse(since) ? "" : ageOf(since, readAt)
  return age === "" ? [] : [`· ${age}`]
}
const leaseWordsOf = (pr: PullRequest): string => {
  const held = pr.heldElsewhere
  if (held === null) return isLeasedHere.reason
  const verbs = held.verbs.length === 0 ? [] : [`(${held.verbs.join(", ")})`]
  return [`its lease is with ${holderName(held.holder)}`, ...verbs, ...leaseAgeOf(held.since, pr.readAt)].join(" ")
}
export const isLeasedHere: Rule  = { ...wait("isLeasedHere",   "its lease is with another", (pr) => pr.heldElsewhere === null), says: (pr) => leaseWordsOf(pr) }
export const isUngated           = wait("isUngated",           "a gate holds it",           (pr) => pr.gates.length === 0)
export const isHeldByRules: Holds = (pr) => pr.lease?.rules.some((rule) => !rule.met) ?? false
export const isNotHeldByRules    = wait("isNotHeldByRules",    "a merge rule is unmet",     (pr) => !isHeldByRules(pr, ""))
export const isNotDraft          = rule("isNotDraft",          "a draft",               (pr) => !pr.gh.isDraft)
export const isNotMerged         = rule("isNotMerged",         "merged",                (pr) => !pr.gh.isMerged)
const isFixOnGitHub = (pr: PullRequest): boolean => pr.secondPass?.handoff.kind === "committed" && pr.secondPass.handoff.head === pr.gh.head
export const isSecondPassOwed = (pr: PullRequest): boolean => pr.secondPass !== null && pr.memory.heldBindings.fix?.assignmentId === pr.secondPass.assignmentId && !isFixOnGitHub(pr)
export const hasSecondPassOwed = rule("hasSecondPassOwed", "no second pass owed", isSecondPassOwed)
/** The roster saw the first line's turn end, or saw it leave: its report alone does not stop its session. */
const hasTurnEnded = (session: Session | undefined): boolean => session === undefined || (!isRunning(session) && (session.turnEnd !== undefined || session.offBoard === true))
export const isFirstLineDone      = wait("isFirstLineDone",      "the first line is still finishing its turn", (pr) => hasTurnEnded(pr.memory.sessions.fix))
export const hasNoHeldFix         = wait("hasNoHeldFix",         "fix waits for Push",     (pr) => !(pr.memory.landing?.by === "fix" && pr.memory.landing.land === false && pr.memory.landing.stamp === pr.gh.head))
export const hasNoFixInFlight    = wait("hasNoFixInFlight",    "a fix is on it",         (pr) => pr.memory.bindings.fix?.phase !== "running")
export const isNotPromoting      = rule("isNotPromoting",      "finishing its stack rebase", (pr) => pr.gh.promoteFrom === null)
export const isMerged            = rule("isMerged",            "still open",            (pr) => pr.gh.isMerged)
export const doesOweFix          = rule("doesOweFix",          "nothing owed",          owesFix)
export const isBelowBotRoundLimit = rule("isBelowBotRoundLimit", "the fixer paused at its limit of bot-only rounds", (pr, me) => !isFixerPaused(pr, me))
export const doesOweRevision     = rule("doesOweRevision",     "nothing owed",          owesRevision)
export const isNotAdr            = skipOnPress(rule("isNotAdr", "ADR gated", isAdrCleared))
export const isCiGreenToReview   = wait("isCiGreenToReview",   "CI not green",          isCiGreenForReview)
export const isReviewWanted      = rule("isReviewWanted",      "not asked",             wantsReview)
export const isNotReviewedAtHead = rule("isNotReviewedAtHead", "reviewed at this head", isUnreviewedAtHead)
const isDraftAtHead = (pr: PullRequest) => pr.memory.draft !== null && pr.memory.draft.head === pr.gh.head
export const hasNoDraftAtHead  = rule("hasNoDraftAtHead",  "a draft waits at this head", (pr) => !isDraftAtHead(pr))
export const hasDraftAtHead    = rule("hasDraftAtHead",    "no draft at this head",      isDraftAtHead)
export const isNotClaimedByAnother = skipOnPress(rule("isNotClaimedByAnother", "another agent is on it", (pr, me) => !isClaimedByAnother(pr, me)))
export const isOurHead            = rule("isOurHead",            "not our push",          isOurHeadCommit)
export const isReviewBotBehind    = rule("isReviewBotBehind",    "review bot is current",  (pr) => pr.gh.reviewBotReviewedAt !== pr.gh.head)
export const hasHeadSettled       = rule("hasHeadSettled",       "pushed just now",       (pr) => isResolveDue(pr) || pr.gh.headAgeMs >= NUDGE_AFTER_MS)
export const isCiDoneForReviewBot = wait("isCiDoneAndGreen",     "CI not done and green",  (pr) => isResolveDue(pr) || pr.gh.isCiDoneAndGreen)
export const hasNoConflictsForReviewBot = wait("hasNoConflicts", "has conflicts",          (pr) => isResolveDue(pr) || !pr.gh.hasConflicts)
export const isReviewBotIdle      = wait("isReviewBotIdle",      "review bot is running",  (pr) => isResolveDue(pr) || !pr.gh.isReviewBotRunning)
export const isRereviewOwed       = rule("isRereviewOwed",       "no one to ask again",    (pr) => pr.gh.rereviewOwedBy.length > 0 || pr.gh.offHoursDismissals.length > 0)
export const isNotNudgedThisHead  = rule("isNotNudgedThisHead",  "already asked",         (pr) => isResolveDue(pr) || isNudgeDue(pr))
export const isRereviewAskedSinceHeld = rule("isRereviewAskedSinceHeld", "not asked since held", (pr) => pr.gh.heldReplyAsks.length > 0)
export const isApprovedByOthers   = rule("isApprovedByOthers",   "no outside approval",   hasOutsideApproval)
export const isEjected            = rule("isEjected",            "not ejected from the merge queue", (pr) => pr.gh.dequeued !== null)
export const isNotOnItsWay        = rule("isNotOnItsWay",        "in the merge queue or set to merge", (pr) => !pr.gh.isQueued && !pr.gh.isAutoMergeOn)
export const isCiGreenToQueue     = wait("isCiGreenToQueue",     "CI not green",          (pr) => pr.gh.isCiGreen)
export const isOnMain             = wait("isOnMain",             "stacked on another PR", (pr) => !isStacked(pr.gh))
export const isNotScopeBlocked    = rule("isNotScopeBlocked",    "GitHub needs the workflow scope on the devbox gh login", (pr) => pr.workflowScope === null)
export const isParentNotOwingFix  = wait("isParentNotOwingFix", "waiting for its parent", (pr, me) => pr.parent === null || !owesFix(pr.parent, me))

const NUDGE_AFTER_MS = 30 * 60_000
export const REVIEW_BOT_RETRY_MS = 15 * 60_000
export const REVIEW_BOT_TRIES = 3
const nudgeStampOf = (pr: PullRequest) => (pr.gh.reviewBotNudge.failures === 0 ? pr.gh.head : `${pr.gh.head}:retry-${pr.gh.reviewBotNudge.failures}`)
const resolveStampOf = (pr: PullRequest) => `resolve:${pr.gh.head}`
/** The review bot failed REVIEW_BOT_TRIES times or is rate limited at this head, and has not been told to resolve. */
export const isResolveDue = (pr: PullRequest) => {
  const nudge = pr.gh.reviewBotNudge
  return (nudge.isRateLimited || nudge.failures >= REVIEW_BOT_TRIES) && !nudge.isResolved && pr.memory.acted.nudge !== resolveStampOf(pr)
}
/** What the nudge lane owes at this head: one stamp per ask, so each retry and the resolve are owed afresh. */
export const reviewBotAskStampOf = (pr: PullRequest) => (isResolveDue(pr) ? resolveStampOf(pr) : nudgeStampOf(pr))
const isNudgeDue = (pr: PullRequest) => {
  const nudge = pr.gh.reviewBotNudge
  const isRetryDue = nudge.sinceLastFailureMs === null || nudge.sinceLastFailureMs >= REVIEW_BOT_RETRY_MS
  return !pr.gh.hasNudgedThisHead && !nudge.isRateLimited && nudge.failures < REVIEW_BOT_TRIES && isRetryDue && pr.memory.acted.nudge !== nudgeStampOf(pr)
}

export const isProviderUp = wait("isProviderUp", "provider wall — reviews paused", (pr) => pr.providerWallUntil <= (pr.readAt ?? Infinity))
