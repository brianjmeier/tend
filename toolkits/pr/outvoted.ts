import { dismissalOf, sameIdentity, sameLogin, type PrFacts, type Review } from "../github/facts"
import { approvedByPerson, byAuthor, latestOpinions, mention, type Voted } from "./hands"

export const OUTVOTING = 2

export const wasChangeRequest = (facts: PrFacts, review: Review): boolean =>
  review.state === "CHANGES_REQUESTED" || (review.state === "DISMISSED" && dismissalOf(facts, review.id)?.was === "CHANGES_REQUESTED")

export const approvedLater = (facts: PrFacts, review: Review): boolean => {
  const by = review.by
  return by !== null && facts.reviews.slice(facts.reviews.indexOf(review) + 1).some((later) => later.state === "APPROVED" && later.by !== null && sameIdentity(later.by, by))
}

const submitted = (review: Review): number | null => {
  const at = Date.parse(review.submittedAt ?? "")
  return Number.isFinite(at) ? at : null
}

const submittedAfter = (later: Review, earlier: Review): boolean => {
  const one = submitted(later)
  const other = submitted(earlier)
  return one !== null && other !== null && one > other
}

const byReviewBot = (facts: PrFacts, reviewBot: string | null, review: Voted): boolean =>
  reviewBot !== null && facts.tend !== null && review.by.bot && !byAuthor(facts, review.by) && !sameLogin(review.by.login, facts.tend) && sameLogin(review.by.login, reviewBot)

export const approvalsAtHead = (facts: PrFacts, reviewBot: string | null): readonly Voted[] => {
  const people = approvedByPerson(facts)
  const bot = latestOpinions(facts).filter((review) => review.state === "APPROVED" && byReviewBot(facts, reviewBot, review))
  return [...people, ...bot].filter((review) => review.head === facts.head)
}

const outvotes = (facts: PrFacts, reviewBot: string | null, review: Review): boolean =>
  review.by !== null &&
  review.head !== null &&
  review.head !== facts.head &&
  !approvedLater(facts, review) &&
  approvalsAtHead(facts, reviewBot).filter((approval) => submittedAfter(approval, review)).length >= OUTVOTING

export const outvotedChangeRequests = (facts: PrFacts, reviewBot: string | null): readonly Review[] =>
  facts.reviews.filter((review) => wasChangeRequest(facts, review) && outvotes(facts, reviewBot, review))

export const outvotedWords = (facts: PrFacts, reviewBot: string | null): string => {
  const approvals = approvalsAtHead(facts, reviewBot)
  return `${approvals.length} approvals stand on ${facts.head.slice(0, 7)}, by ${approvals.map((review) => mention(review.by)).join(", ")}`
}
