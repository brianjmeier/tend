// rules.ts — the spec: every reason a PR is or is not picked, as a named question that carries its reason. Imports facts, memory, lib/lanes.

import { threadsAwaitingAuthor } from "./facts"
import { memoryRules } from "./lib/lanes/lane"
import { hasGivenUp as hasGivenUpAt, isMutedAt } from "./lib/lanes/memory"
import { rule as laneRule, type Holds as LaneHolds, type Rule as LaneRule } from "./lib/lanes/rules"
import type { LaneName, PullRequest } from "./memory"

export type Holds = LaneHolds<PullRequest>
export type Rule = LaneRule<PullRequest>
const rule = (name: string, reason: string, holds: Holds): Rule => laneRule(name, reason, holds)

export { doesPass, leadingRefusal, PASSES, refusals } from "./lib/lanes/rules"
export { isBusy, isRunning, isStalled } from "./lib/lanes/memory"

const headOf = (pr: PullRequest) => pr.gh.head
export const isMuted = (pr: PullRequest) => isMutedAt(pr.memory, headOf(pr))
export const hasGivenUp = (pr: PullRequest) => hasGivenUpAt(pr.memory, headOf(pr))
export const isAsked = (pr: PullRequest, me: string) => pr.gh.requestedReviewers.includes(me)
const isOurHeadCommit = (pr: PullRequest, me: string) => pr.gh.lastCommitBy === me
// Fix and Review partition the PRs, so a head any lane handled is handled: the review lane's `nothing` at a head is a fix lane's too.
const isHandledAtHead = (pr: PullRequest) => Object.values(pr.memory.handled).includes(pr.gh.head)
const isReviewedAtHead = (pr: PullRequest) => pr.gh.myLastReviewAt === pr.gh.head
const wasDequeued = (pr: PullRequest) => pr.gh.dequeuedReason !== null

export const { isNotMuted, isNotBusy, hasSession, hasNoOpenQuestion, hasNoDraft, isNotGivenUp, isAllowed } = memoryRules<PullRequest, LaneName>(headOf)

export const isMine              = rule("isMine",              "theirs",                (pr, me) => pr.gh.author === me)
export const isNotMine           = rule("isNotMine",           "yours",                 (pr, me) => pr.gh.author !== me)
export const isOpen              = rule("isOpen",              "draft",                 (pr) => !pr.gh.isDraft && !pr.gh.isMerged)
export const isMerged            = rule("isMerged",            "still open",            (pr) => pr.gh.isMerged)
export const doesOweFix          = rule("doesOweFix",          "nothing owed",          (pr, me) =>
  pr.gh.hasConflicts || pr.gh.isCiFailing || pr.gh.hasChangesRequested || wasDequeued(pr) || threadsAwaitingAuthor(pr.gh, me).length > 0)
export const isCiGreenToReview   = rule("isCiGreenToReview",   "CI not green",          (pr) => pr.gh.isCiGreen || pr.gh.isAdr)
export const isReviewWanted      = rule("isReviewWanted",      "not asked",             (pr, me) => isAsked(pr, me) || pr.gh.approvalsShort > 0)
export const isNotFixedAtHead    = rule("isNotFixedAtHead",    "handled at this head",  (pr) => pr.memory.pressed || wasDequeued(pr) || !isHandledAtHead(pr))
export const isNotReviewedAtHead = rule("isNotReviewedAtHead", "reviewed at this head", (pr) => pr.memory.pressed || (!isReviewedAtHead(pr) && !isHandledAtHead(pr)))
export const isOurHead            = rule("isOurHead",            "not our push",          isOurHeadCommit)
export const isReviewBotBehind    = rule("isReviewBotBehind",    "review bot is current",  (pr) => pr.gh.reviewBotReviewedAt !== pr.gh.head)
export const hasHeadSettled       = rule("hasHeadSettled",       "pushed just now",       (pr) => pr.gh.headAgeMs >= NUDGE_AFTER_MS)
export const isNotNudgedThisHead  = rule("isNotNudgedThisHead",  "already asked",         (pr) => !pr.gh.hasNudgedThisHead)
export const isParentNotOwingFix = rule("isParentNotOwingFix", "waiting for its parent",(pr, me) => pr.parent === null || !doesOweFix.holds(pr.parent, me))

export const NUDGE_AFTER_MS = 30 * 60_000
