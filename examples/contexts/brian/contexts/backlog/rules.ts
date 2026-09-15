// rules.ts — every reason a ticket is or is not picked, as a named question that carries its reason. Imports memory, lib/lanes.

import { memoryRules } from "./lib/lanes/lane"
import { hasGivenUp as hasGivenUpAt, isHandledBy, isMutedAt } from "./lib/lanes/memory"
import { rule as laneRule, type Holds as LaneHolds, type Rule as LaneRule } from "./lib/lanes/rules"
import type { LaneName, Subject } from "./memory"

export type Holds = LaneHolds<Subject>
export type Rule = LaneRule<Subject>
const rule = (name: string, reason: string, holds: Holds): Rule => laneRule(name, reason, holds)

export { leadingRefusal, refusals } from "./lib/lanes/rules"
export { isRunning } from "./lib/lanes/memory"

export const stampOf = (subject: Subject) => subject.ticket.updatedAt
export const isMuted = (subject: Subject) => isMutedAt(subject.memory, stampOf(subject))
export const hasGivenUp = (subject: Subject) => hasGivenUpAt(subject.memory, stampOf(subject))
export const isGroomedAtStamp = (subject: Subject) => isHandledBy(subject.memory, stampOf(subject), "groom")

export const { isNotMuted, isNotBusy, hasSession, hasNoOpenQuestion, hasNoDraft, isNotHandledBy, isNotGivenUp, isAllowed } = memoryRules<Subject, LaneName>(stampOf)

export const isNew       = rule("isNew",       "already filed",         (s) => s.ticket.rank === null)
export const isInNow     = rule("isInNow",     "not in Now",            (s) => s.ticket.rank === "now")
export const isMine      = rule("isMine",      "not yours",             (s) => s.ticket.assignee === "me")
export const isUnblocked = rule("isUnblocked", "blocked",               (s) => s.ticket.blockedBy.length === 0)
export const isListed    = rule("isListed",    "gone from the source",  (s) => !s.ticket.isGone)
export const isGone      = rule("isGone",      "still listed",          (s) => s.ticket.isGone)
