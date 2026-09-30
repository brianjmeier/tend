// rules.ts — every reason a ticket is or is not picked, as a named question that carries its reason. Imports memory, sources/contract, lib/lanes. The stamp is hashed here with node:crypto: never import this file from a view bundle.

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

/** The ticket's text, hashed: the stamp a spec was written at, compared to say `changed since spec`; never what decides specced. */
export const stampOf = (subject: Subject) => stampOfText(subject.ticket.text)
/** The stamp the ticket carries once a comment is on it — the source appends every comment to the text, so a spec landed as a comment is written at the text it makes, not the one it read. */
export const stampWithComment = (subject: Subject, body: string) => stampOfText([subject.ticket.text, body].join("\n\n"))
const stampOfText = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 12)
export const isMuted = (subject: Subject) => isMutedAt(subject.memory, stampOf(subject))
export const hasGivenUp = (subject: Subject) => hasGivenUpAt(subject.memory, stampOf(subject))
/** Specced is presence in what the spec lane handled — a Spec press or a builder's `unclear` takes it away; a new comment never does. */
export const isSpeccedFor = (subject: Subject) => isHandledFor(subject.memory, "spec")
/** The stamp the spec stands at: as handled, or — where handled is the text before a comment no later than Tend's last act — the text through that comment: Tend's own, landed before its comment was counted. The source shows no author; the stamp and the clock name the comment. */
export const specStampOf = (subject: Subject): string | undefined => {
  const { handled, actedAt } = subject.memory
  const { comments = [] } = subject.ticket
  const isOwn = (comment: TicketComment, index: number) => Date.parse(comment.at) <= actedAt && stampThrough(subject.ticket, index) === handled.spec
  const own = comments.findIndex(isOwn)
  return own === -1 ? handled.spec : stampThrough(subject.ticket, own + 1)
}
/** The stamp of the ticket's text through its first `count` comments: the text a comment lands on, as the source builds it. */
export const stampThrough = ({ title, body, comments = [] }: Pick<Ticket, "title" | "body" | "comments">, count: number): Stamp =>
  stampOfText([title, body, ...comments.slice(0, count).map((comment) => comment.body)].join("\n\n"))

/** The spec as it stands on the ticket: the comment it was posted as, and when. */
export type PostedSpec = { readonly body: string; readonly at: string }

const NO_COMMENT = -1
/** The comment a stamp of the spec lane's names as Tend's own — no later than Tend's last act on the ticket, and either the one the text is stamped through (`stampWithComment`) or, from before that, the one right after the stamped text. A comment later than Tend's last act is a person's, whatever it hashes to. */
const commentNamedBy = (subject: Subject, stamp: Stamp | undefined): number => {
  if (stamp === undefined) return NO_COMMENT
  const { comments = [] } = subject.ticket
  const isOwn = (comment: TicketComment) => Date.parse(comment.at) <= subject.memory.actedAt
  const through = comments.findIndex((comment, index) => isOwn(comment) && stampThrough(subject.ticket, index + 1) === stamp)
  if (through !== NO_COMMENT) return through
  return comments.findIndex((comment, index) => isOwn(comment) && stampThrough(subject.ticket, index) === stamp)
}
/** The stamp the spec worker landed its spec at; undefined where the lane's last word is not a landed spec. */
const landedSpecStampOf = (memory: Memory): Stamp | undefined => {
  const { landing } = memory
  if (landing === null || landing.by !== "spec" || !landing.land) return undefined
  return landing.stamp
}
/** The spec posted on the ticket, read back from its comments: the memory keeps the stamp the spec landed or was posted at, never its body, so the comment that stamp names is the spec — the worker's landed word first (it outlives Spec stands), then the lane's handled stamp. Null where neither names a comment: nothing posted, or a memory that no longer stamps it. */
export const postedSpecOf = (subject: Subject): PostedSpec | null => {
  const named = [landedSpecStampOf(subject.memory), subject.memory.handled.spec].map((stamp) => commentNamedBy(subject, stamp)).find((index) => index !== NO_COMMENT)
  const comment = named === undefined ? undefined : subject.ticket.comments?.[named]
  return comment === undefined ? null : { body: comment.body, at: comment.at }
}
/** A read older than Tend's own last act cannot say the ticket changed: the comment a spec landed as is on the ticket before the source shows it. */
export const hasChangedSinceSpec = (subject: Subject) => isSpeccedFor(subject) && isCaughtUp.holds(subject, ME) && specStampOf(subject) !== stampOf(subject)
export const hasBuilder = (subject: Subject) => subject.memory.sessions.start !== undefined
export const isSpeccing = (subject: Subject) => isRunning(subject.memory.sessions.spec)

const NOW: readonly Status[] = ["inProgress", "inReview"]
export const isNow = (status: Status) => NOW.includes(status)

export const { isCaughtUp, isNotMuted, isNotStopping, isNotBusy, hasSession, hasNoOpenQuestion, hasNoDraft, isNotHandled, isNotGivenUp, isAllowed } = memoryRules<Subject, LaneName>(stampOf)

export const isListed     = rule("isListed",     "gone from the source", (s) => !s.ticket.isGone)
export const isGone       = rule("isGone",       "still listed",         (s) => s.ticket.isGone)
export const isInNow      = rule("isInNow",      "not in Now",           (s) => isNow(s.ticket.status))
/** The adapter names Brian `me` whoever he is on the source; the rules read the assignee, never a login. */
export const ME = "me"
export const isMine       = rule("isMine",       "not yours",            (s) => s.ticket.assignee === ME)
export const isUnblocked  = rule("isUnblocked",  "blocked",              (s) => s.ticket.blockedBy.length === 0)
export const isSpecced    = rule("isSpecced",    "no spec",              (s) => s.memory.pressed || isSpeccedFor(s))
export const isNotSpecced = isNotHandled("spec", { durable: true, reason: "specced" })
export const isNotStarted = isNotHandled("start", { durable: true, reason: "started" })
/** A builder on the ticket, running or resting, is Workers' — not one to double. No press gets past it. */
export const hasNoBuilder = rule("hasNoBuilder", "a builder is on it",   (s) => !hasBuilder(s))
/** A spec written with Brian is his to start: while its conversation stands, only his press starts the ticket (ruling 6, 2026-09-30). */
export const hasNoSpecConversation = rule("hasNoSpecConversation", "a spec conversation is on it", (s) => s.memory.pressed || s.conversation === undefined)
