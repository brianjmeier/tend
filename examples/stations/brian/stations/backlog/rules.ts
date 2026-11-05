
import { createHash } from "node:crypto"

import { hasCaughtUp, memoryRules, skipOnPress } from "./lib/lanes/lane"
import { hasGivenUp as hasGivenUpAt, isMutedAt, isRunning } from "./lib/lanes/memory"
import { rule as laneRule, type Holds as LaneHolds, type Rule as LaneRule } from "./lib/rules-engine/rules"
import type { Facts, LaneName, Memory, Stamp, Subject } from "./memory"
import { buildShapeOf } from "./batching"
import { candidateOf, isCollectable } from "./follow-up-queue"
import type { Status, Ticket, TicketComment } from "./sources/contract"

export type Holds = LaneHolds<Subject>
export type Rule = LaneRule<Subject>
const rule = (name: string, reason: string, holds: Holds): Rule => laneRule(name, reason, holds)

export { stops, waits } from "./lib/rules-engine/rules"
export { isRunning } from "./lib/lanes/memory"

export const stampOf = (subject: Subject) => stampOfText(subject.ticket.text)
export const stampWithComment = (subject: Subject, body: string) => stampOfText([subject.ticket.text, body].join("\n\n"))
const SPEC_MARKER = /\n\n<!-- tend-backlog-spec:([a-f0-9]{64}):([a-f0-9]{12}) -->$/
const specIdentityOf = (effectId: string) => createHash("sha256").update(effectId).digest("hex")
export const specCommentOf = (body: string, effectId: string, before: string): string =>
  `${body}\n\n<!-- tend-backlog-spec:${specIdentityOf(effectId)}:${before} -->`
export const specBodyOf = (body: string): string => body.replace(SPEC_MARKER, "")
export const specBeforeOf = (body: string): string | null => SPEC_MARKER.exec(body)?.[2] ?? null
export const matchingSpecCommentOf = (ticket: Ticket, effectId: string): TicketComment | null => {
  const identity = specIdentityOf(effectId)
  const matched = (ticket.comments ?? []).filter((comment, index) => {
    const marker = SPEC_MARKER.exec(comment.body)
    return comment.id !== "" && marker?.[1] === identity && marker?.[2] === stampThrough(ticket, index)
  })
  return matched.length === 1 ? matched[0]! : null
}
const stampOfText = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 12)
export const isMuted = (subject: Subject) => isMutedAt(subject.memory, stampOf(subject))
export const hasGivenUp = (subject: Subject) => hasGivenUpAt(subject.memory, stampOf(subject))
const NO_COMMENT = -1
const lastSpecCommentOf = ({ comments = [] }: Pick<Ticket, "comments">): number => comments.map((comment) => SPEC_MARKER.test(comment.body)).lastIndexOf(true)
export const hasSpecOnTicket = (ticket: Pick<Ticket, "comments">): boolean => lastSpecCommentOf(ticket) !== NO_COMMENT
const isRespecAsked = (memory: Memory): boolean => memory.pressedFor === "spec" || memory.sessions.spec !== undefined
export const isSpeccedOnSource = (subject: Subject) => !isRespecAsked(subject.memory) && hasSpecOnTicket(subject.ticket)
export const specStampOf = (subject: Subject): string | undefined => {
  const { handled, handledSources, actedAt } = subject.memory
  const { comments = [] } = subject.ticket
  if (handled.spec === undefined) return hasSpecOnTicket(subject.ticket) ? stampThrough(subject.ticket, lastSpecCommentOf(subject.ticket) + 1) : undefined
  const named = comments.findIndex((comment) => comment.id === handledSources.spec)
  if (named !== -1) {
    const before = stampThrough(subject.ticket, named)
    const through = stampThrough(subject.ticket, named + 1)
    return handled.spec === before || handled.spec === through ? through : handled.spec
  }
  const isOwn = (comment: TicketComment, index: number) => Date.parse(comment.at) <= actedAt && stampThrough(subject.ticket, index) === handled.spec
  const own = comments.findIndex(isOwn)
  return own === -1 ? handled.spec : stampThrough(subject.ticket, own + 1)
}
export const stampThrough = ({ title, body, comments = [] }: Pick<Ticket, "title" | "body" | "comments">, count: number): Stamp =>
  stampOfText([title, body, ...comments.slice(0, count).map((comment) => comment.body)].join("\n\n"))

export type PostedSpec = { readonly body: string; readonly at: string }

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
  const byId = subject.ticket.comments?.find((comment) => comment.id === subject.memory.handledSources.spec)
  if (byId !== undefined) return { body: specBodyOf(byId.body), at: byId.at }
  const named = [landedSpecStampOf(subject.memory), subject.memory.handled.spec].map((stamp) => commentNamedBy(subject, stamp)).find((index) => index !== NO_COMMENT)
  const comment = named === undefined ? undefined : subject.ticket.comments?.[named]
  return comment === undefined ? null : { body: specBodyOf(comment.body), at: comment.at }
}
export const hasChangedSinceSpec = (facts: Facts) => facts.isSpecced && hasCaughtUp(facts) && specStampOf(facts) !== stampOf(facts)
export const hasBuilder = (subject: Subject) => isRunning(subject.memory.sessions.start)
export const isSpeccing = (subject: Subject) => isRunning(subject.memory.sessions.spec)

const NOW: readonly Status[] = ["inProgress", "inReview"]
export const isNow = (status: Status) => NOW.includes(status)

export const { isCaughtUp, isNotMuted, isNotStopping, isNotBusy, hasSession, hasNoOpenQuestion, hasNoDraft, isNotGivenUp, isNotParked, isAllowed } = memoryRules<Subject, LaneName>(stampOf)
/** A collecting ticket's description is its plan, and a follow-up the queue will collect is built there: neither is specced unless pressed. */
export const isNotQueued = skipOnPress(rule("isNotQueued", "the follow-up queue builds it", (s) => {
  const route = buildShapeOf(s.ticket).value
  return route !== "queue" && !(route === "collect" && isCollectable(candidateOf(s)))
}))
export const isAllowedOrBuilding = skipOnPress(rule("isAllowed", "switch off", (s) => s.memory.mode !== "off" || s.buildsOnceSpecced === true))

export const isListed     = rule("isListed",     "gone from the source", (s) => !s.ticket.isGone)
export const isGone       = rule("isGone",       "still listed",         (s) => s.ticket.isGone)
export const isInNow      = rule("isInNow",      "not in Now",           (s) => isNow(s.ticket.status))
export const ME = "me"
export const isMine       = rule("isMine",       "not yours",            (s) => s.ticket.assignee === ME)
export const isUnblocked  = rule("isUnblocked",  "blocked",              (s) => s.ticket.blockedBy.length === 0)
export const hasNoBuilder = rule("hasNoBuilder", "a builder is on it",   (s) => !hasBuilder(s))
