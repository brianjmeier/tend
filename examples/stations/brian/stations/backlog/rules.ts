
import { createHash } from "node:crypto"

import { memoryRules } from "./lib/lanes/lane"
import { hasGivenUp as hasGivenUpAt, isHandledFor, isMutedAt, isRunning } from "./lib/lanes/memory"
import { rule as laneRule, type Holds as LaneHolds, type Rule as LaneRule } from "./lib/lanes/rules"
import type { LaneName, Memory, Stamp, Subject } from "./memory"
import type { Status, Ticket, TicketComment } from "./sources/contract"

export type Holds = LaneHolds<Subject>
export type Rule = LaneRule<Subject>
const rule = (name: string, reason: string, holds: Holds): Rule => laneRule(name, reason, holds)

export { stops, waits } from "./lib/lanes/rules"
export { isRunning } from "./lib/lanes/memory"

export const stampOf = (subject: Subject) => stampOfText(subject.ticket.text)
export const stampWithComment = (subject: Subject, body: string) => stampOfText([subject.ticket.text, body].join("\n\n"))
const stampOfText = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 12)
export const isMuted = (subject: Subject) => isMutedAt(subject.memory, stampOf(subject))
export const hasGivenUp = (subject: Subject) => hasGivenUpAt(subject.memory, stampOf(subject))
export const isSpeccedFor = (subject: Subject) => isHandledFor(subject.memory, "spec")
export const specStampOf = (subject: Subject): string | undefined => {
  const { handled, actedAt } = subject.memory
  const { comments = [] } = subject.ticket
  const isOwn = (comment: TicketComment, index: number) => Date.parse(comment.at) <= actedAt && stampThrough(subject.ticket, index) === handled.spec
  const own = comments.findIndex(isOwn)
  return own === -1 ? handled.spec : stampThrough(subject.ticket, own + 1)
}
export const stampThrough = ({ title, body, comments = [] }: Pick<Ticket, "title" | "body" | "comments">, count: number): Stamp =>
  stampOfText([title, body, ...comments.slice(0, count).map((comment) => comment.body)].join("\n\n"))

export type PostedSpec = { readonly body: string; readonly at: string }

const NO_COMMENT = -1
const commentNamedBy = (subject: Subject, stamp: Stamp | undefined): number => {
  if (stamp === undefined) return NO_COMMENT
  const { comments = [] } = subject.ticket
  const isOwn = (comment: TicketComment) => Date.parse(comment.at) <= subject.memory.actedAt
  const through = comments.findIndex((comment, index) => isOwn(comment) && stampThrough(subject.ticket, index + 1) === stamp)
  if (through !== NO_COMMENT) return through
  return comments.findIndex((comment, index) => isOwn(comment) && stampThrough(subject.ticket, index) === stamp)
}
const landedSpecStampOf = (memory: Memory): Stamp | undefined => {
  const { landing } = memory
  if (landing === null || landing.by !== "spec" || !landing.land) return undefined
  return landing.stamp
}
export const postedSpecOf = (subject: Subject): PostedSpec | null => {
  const named = [landedSpecStampOf(subject.memory), subject.memory.handled.spec].map((stamp) => commentNamedBy(subject, stamp)).find((index) => index !== NO_COMMENT)
  const comment = named === undefined ? undefined : subject.ticket.comments?.[named]
  return comment === undefined ? null : { body: comment.body, at: comment.at }
}
export const hasChangedSinceSpec = (subject: Subject) => isSpeccedFor(subject) && isCaughtUp.holds(subject, ME) && specStampOf(subject) !== stampOf(subject)
export const hasBuilder = (subject: Subject) => subject.memory.sessions.start !== undefined
export const isSpeccing = (subject: Subject) => isRunning(subject.memory.sessions.spec)

const NOW: readonly Status[] = ["inProgress", "inReview"]
export const isNow = (status: Status) => NOW.includes(status)

export const { isCaughtUp, isNotMuted, isNotStopping, isNotBusy, hasSession, hasNoOpenQuestion, hasNoDraft, isNotHandled, isNotGivenUp, isAllowed } = memoryRules<Subject, LaneName>(stampOf)

export const isListed     = rule("isListed",     "gone from the source", (s) => !s.ticket.isGone)
export const isGone       = rule("isGone",       "still listed",         (s) => s.ticket.isGone)
export const isInNow      = rule("isInNow",      "not in Now",           (s) => isNow(s.ticket.status))
export const ME = "me"
export const isMine       = rule("isMine",       "not yours",            (s) => s.ticket.assignee === ME)
export const isUnblocked  = rule("isUnblocked",  "blocked",              (s) => s.ticket.blockedBy.length === 0)
export const isSpecced    = rule("isSpecced",    "no spec",              (s) => s.memory.pressed || isSpeccedFor(s))
export const isNotSpecced = isNotHandled("spec", { durable: true, reason: "specced" })
export const isNotStarted = isNotHandled("start", { durable: true, reason: "started" })
export const hasNoBuilder = rule("hasNoBuilder", "a builder is on it",   (s) => !hasBuilder(s))
