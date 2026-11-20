import { sameLogin, tends, type PrFacts, type Review, type Thread } from "../github/facts"
import { approvedByPerson, byAuthor, byPerson, latestOpinions, mention } from "./hands"
import type { Rulings } from "./rulings"

export type Owing = "fix" | "answer" | "rebase"

export type Debt = { readonly owes: Owing; readonly to: string; readonly id: string; readonly why: string }

export type Owed =
  | { readonly kind: "nothing"; readonly why: string; readonly followUps: readonly Debt[] }
  | { readonly kind: "owed"; readonly debts: readonly Debt[]; readonly followUps: readonly Debt[] }

const BLOCKING_BADGE = /\bP[12](?: Badge|-)/

const hasLaterVerdictAtHead = (facts: PrFacts, review: Review): boolean => {
  const later = facts.reviews.slice(facts.reviews.indexOf(review) + 1)
  return later.some((next) => (next.state === "APPROVED" || next.state === "CHANGES_REQUESTED") && sameLogin(next.by.login, review.by.login) && next.head === review.head)
}

const isReviewComment = (facts: PrFacts, review: Review): boolean =>
  review.state === "COMMENTED" &&
  review.head === facts.head &&
  review.body.trim() !== "" &&
  !byAuthor(facts, review.by) &&
  !tends(facts, review.by) &&
  (!review.by.bot || BLOCKING_BADGE.test(review.body)) &&
  !hasLaterVerdictAtHead(facts, review)

const blocksAsBot = (thread: Thread): boolean => thread.openedIn === "CHANGES_REQUESTED" || thread.severity === "P1" || thread.severity === "P2"

const awaitsAnswer = (facts: PrFacts, thread: Thread): boolean =>
  !thread.resolved &&
  !byAuthor(facts, thread.openedBy) &&
  !tends(facts, thread.openedBy) &&
  !byAuthor(facts, thread.lastBy) &&
  !tends(facts, thread.lastBy) &&
  (!thread.openedBy.bot || blocksAsBot(thread))

const madeSinceHead = (facts: PrFacts, at: string | null): boolean => at !== null && facts.headAt !== null && Date.parse(at) > Date.parse(facts.headAt)

const always = (facts: PrFacts): readonly Debt[] => [
  ...(facts.mergeable === "CONFLICTING" ? [{ owes: "rebase" as const, to: facts.baseRef, id: `conflict:${facts.baseHead}`, why: `it conflicts with ${facts.baseRef}` }] : []),
  ...(facts.ci === "red" ? [{ owes: "fix" as const, to: "CI", id: `ci:${facts.head}`, why: "CI fails at the head" }] : []),
  ...latestOpinions(facts)
    .filter((review) => review.state === "CHANGES_REQUESTED" && review.head === facts.head)
    .map((review) => ({ owes: "fix" as const, to: mention(review.by), id: `change:${review.id}`, why: `${mention(review.by)} requested changes at the head` })),
]

const feedback = (facts: PrFacts): readonly Debt[] => [
  ...facts.reviews.filter((review) => isReviewComment(facts, review)).map((review) => ({ owes: "fix" as const, to: mention(review.by), id: `comment-review:${review.id}`, why: `${mention(review.by)} left review comments at the head` })),
  ...facts.comments
    .filter((comment) => byPerson(facts, comment.by) && madeSinceHead(facts, comment.at))
    .map((comment) => ({ owes: "answer" as const, to: mention(comment.by), id: `comment:${comment.id}`, why: `${mention(comment.by)} commented since the head was pushed` })),
  ...facts.threads
    .filter((thread) => awaitsAnswer(facts, thread))
    .map((thread) => ({ owes: "answer" as const, to: mention(thread.openedBy), id: `thread:${thread.id}`, why: `${mention(thread.openedBy)}'s thread is unresolved` })),
]

const nothingWhy = (facts: PrFacts, followUps: readonly Debt[]): string => {
  if (followUps.length > 0) return `it is approved, so its ${followUps.length} comments and threads are follow-ups`
  if (facts.draft) return "it is a draft, which owes only a conflict with its base, and it has none"
  return "no change request at the head, red CI, conflict, comment or thread waits on it"
}

export const owes = (facts: PrFacts, rulings: Rulings): Owed => {
  if (facts.state !== "open") return { kind: "nothing", why: `it is ${facts.state}`, followUps: [] }
  const owing = always(facts)
  const asked = facts.draft ? [] : feedback(facts)
  const approved = rulings.followUpsOnceApproved && approvedByPerson(facts).length > 0
  const debts = facts.draft ? owing.filter((debt) => debt.owes === "rebase") : [...owing, ...(approved ? [] : asked)]
  const followUps = approved ? asked : []
  return debts.length === 0 ? { kind: "nothing", why: nothingWhy(facts, followUps), followUps } : { kind: "owed", debts, followUps }
}
