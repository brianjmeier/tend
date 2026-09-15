// rules.ts — the spec: every reason a PR is or is not picked, as a named question that carries its reason. Imports facts, memory.

import { CLAIM_TTL_MS, threadsAwaitingAuthor } from "./facts"
import type { PullRequest, Session } from "./memory"

export type Holds = (pr: PullRequest, me: string) => boolean
/** `doesWait`: the refusal is one time lifts — a press stands pending behind it instead of failing. */
export type Rule = { name: string; reason: string; holds: Holds; doesWait: boolean }
const rule = (name: string, reason: string, holds: Holds): Rule => ({ name, reason, holds, doesWait: false })
const wait = (name: string, reason: string, holds: Holds): Rule => ({ ...rule(name, reason, holds), doesWait: true })

export const isRunning = (session: Session | null) => session?.running === true
export const isMuted = (pr: PullRequest) => pr.memory.mutedAt === "*" || pr.memory.mutedAt === pr.gh.head
export const isAsked = (pr: PullRequest, me: string) => pr.gh.requestedReviewers.includes(me)
const isOurHeadCommit = (pr: PullRequest, me: string) => pr.gh.lastCommitBy === me
export const isHandledAtHead = (pr: PullRequest) => pr.memory.handledAt === pr.gh.head
const isClaimAlive = (pr: PullRequest) => pr.gh.reviewClaim !== null && pr.gh.reviewClaim.ageMs < CLAIM_TTL_MS
export const isClaimedByAnother = (pr: PullRequest, me: string) => isClaimAlive(pr) && pr.gh.reviewClaim!.by !== me
export const isClaimedByUs = (pr: PullRequest, me: string) => isClaimAlive(pr) && pr.gh.reviewClaim!.by === me
const isReviewedAtHead = (pr: PullRequest) => pr.gh.myLastReviewAt === pr.gh.head
const wasDequeued = (pr: PullRequest) => pr.gh.dequeuedReason !== null
export const hasGivenUp = (pr: PullRequest) => pr.memory.failedAt === pr.gh.head && pr.memory.retriedAt === pr.gh.head

export const isCaughtUp          = wait("isCaughtUp",          "GitHub has not caught up", (pr) => pr.gh.readAt > pr.memory.actedAt)
export const isMine              = rule("isMine",              "theirs",                (pr, me) => pr.gh.author === me)
export const isNotMine           = rule("isNotMine",           "yours",                 (pr, me) => pr.gh.author !== me)
export const isOpen              = rule("isOpen",              "draft",                 (pr) => !pr.gh.isDraft && !pr.gh.isMerged)
export const isMerged            = rule("isMerged",            "still open",            (pr) => pr.gh.isMerged)
export const isNotMuted          = rule("isNotMuted",          "muted",                 (pr) => !isMuted(pr))
export const doesOweFix          = rule("doesOweFix",          "nothing owed",          (pr, me) =>
  pr.gh.hasConflicts || pr.gh.isCiFailing || pr.gh.hasChangesRequested || wasDequeued(pr) || threadsAwaitingAuthor(pr.gh, me).length > 0)
export const isCiGreenToReview   = wait("isCiGreenToReview",   "CI not green",          (pr) => pr.gh.isCiGreen || pr.gh.isAdr)
export const isReviewWanted      = rule("isReviewWanted",      "not asked",             (pr, me) => isAsked(pr, me) || pr.gh.approvalsShort > 0)
export const isNotFixedAtHead    = rule("isNotFixedAtHead",    "handled at this head",  (pr) => pr.memory.pressed || wasDequeued(pr) || !isHandledAtHead(pr))
export const isNotReviewedAtHead = rule("isNotReviewedAtHead", "reviewed at this head", (pr) => pr.memory.pressed || (!isReviewedAtHead(pr) && !isHandledAtHead(pr)))
export const isNotClaimedByAnother = rule("isNotClaimedByAnother", "another agent is on it", (pr, me) => pr.memory.pressed || !isClaimedByAnother(pr, me))
export const isNotBusy           = rule("isNotBusy",           "a worker is on it",     (pr) => !isRunning(pr.memory.session))
export const hasSession          = rule("hasSession",          "no worker",             (pr) => pr.memory.session !== null)
export const isNotGivenUp        = rule("isNotGivenUp",        "failed twice at this head", (pr) => pr.memory.pressed || !hasGivenUp(pr))
export const isAllowed           = rule("isAllowed",           "switch off",            (pr) => pr.memory.pressed || pr.memory.mode !== "off")
export const hasNoOpenQuestion   = rule("hasNoOpenQuestion",   "asks you",              (pr) => pr.memory.question === null)
export const hasNoDraft          = rule("hasNoDraft",          "draft waits for Post",  (pr) => pr.memory.draft === null)
export const isOurHead            = rule("isOurHead",            "not our push",          isOurHeadCommit)
export const isReviewBotBehind    = rule("isReviewBotBehind",    "review bot is current",  (pr) => pr.gh.reviewBotReviewedAt !== pr.gh.head)
export const hasHeadSettled       = rule("hasHeadSettled",       "pushed just now",       (pr) => pr.gh.headAgeMs >= NUDGE_AFTER_MS)
export const isNotNudgedThisHead  = rule("isNotNudgedThisHead",  "already asked",         (pr) => !pr.gh.hasNudgedThisHead && pr.memory.nudgedAt !== pr.gh.head)
export const isParentNotOwingFix = wait("isParentNotOwingFix", "waiting for its parent", (pr, me) => pr.parent === null || !doesOweFix.holds(pr.parent, me))

export const NUDGE_AFTER_MS = 30 * 60_000
export const STALL_MS = 20 * 60_000
export const CEILING_MS = 120 * 60_000
export const isStalled = (session: Session, now: number) =>
  session.running && (now - session.lastActiveAt > STALL_MS || now - session.startedAt > CEILING_MS)

export const PASSES: Rule = rule("passes", "", () => true)

export const doesPass = (rules: Rule[], pr: PullRequest, me: string) => rules.every((rule) => rule.holds(pr, me))
export const refusals = (rules: Rule[], pr: PullRequest, me: string): Rule[] => rules.filter((rule) => !rule.holds(pr, me))
export const stops = (rules: Rule[], pr: PullRequest, me: string): Rule[] => refusals(rules, pr, me).filter((rule) => !rule.doesWait)
export const waits = (rules: Rule[], pr: PullRequest, me: string): Rule[] => refusals(rules, pr, me).filter((rule) => rule.doesWait)
export const leadingRefusal = (rules: Rule[], pr: PullRequest, me: string): Rule => refusals(rules, pr, me)[0] ?? PASSES
