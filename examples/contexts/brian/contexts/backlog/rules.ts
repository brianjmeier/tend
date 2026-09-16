// rules.ts — every reason a ticket is or is not picked, as a named question that carries its reason. Imports memory, sources/contract, lib/lanes. The stamp is hashed here with node:crypto: never import this file from a view bundle.

import { createHash } from "node:crypto"

import { memoryRules } from "./lib/lanes/lane"
import { hasGivenUp as hasGivenUpAt, isHandledFor, isMutedAt, isRunning } from "./lib/lanes/memory"
import { rule as laneRule, type Holds as LaneHolds, type Rule as LaneRule } from "./lib/lanes/rules"
import type { LaneName, Subject } from "./memory"
import type { Status, TicketComment } from "./sources/contract"

export type Holds = LaneHolds<Subject>
export type Rule = LaneRule<Subject>
const rule = (name: string, reason: string, holds: Holds): Rule => laneRule(name, reason, holds)

export { leadingRefusal, refusals, stops, waits } from "./lib/lanes/rules"
export { isBusy, isRunning } from "./lib/lanes/memory"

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
  const { title, body, comments = [] } = subject.ticket
  const stampThrough = (count: number) => stampOfText([title, body, ...comments.slice(0, count).map((comment) => comment.body)].join("\n\n"))
  const isOwn = (comment: TicketComment, index: number) => Date.parse(comment.at) <= actedAt && stampThrough(index) === handled.spec
  const own = comments.findIndex(isOwn)
  return own === -1 ? handled.spec : stampThrough(own + 1)
}
/** A read older than Tend's own last act cannot say the ticket changed: the comment a spec landed as is on the ticket before the source shows it. */
export const hasChangedSinceSpec = (subject: Subject) => isSpeccedFor(subject) && isCaughtUp.holds(subject, ME) && specStampOf(subject) !== stampOf(subject)
export const hasBuilder = (subject: Subject) => subject.memory.sessions.start !== undefined
export const isSpeccing = (subject: Subject) => isRunning(subject.memory.sessions.spec)

const NOW: readonly Status[] = ["inProgress", "inReview"]
export const isNow = (status: Status) => NOW.includes(status)

export const { isCaughtUp, isNotMuted, isNotBusy, hasSession, hasNoOpenQuestion, hasNoDraft, isNotHandled, isNotGivenUp, isAllowed } = memoryRules<Subject, LaneName>(stampOf)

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
