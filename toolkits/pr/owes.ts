import { sameLogin, tends, type PrFacts, type Review, type Thread } from "../github/facts"
import { approvedByPerson, byAuthor, byPerson, latestOpinions, mention } from "./hands"
import type { FindingVerdict, Judged, Wait } from "./record"
import type { Rulings } from "./rulings"

export type Owing = "fix" | "answer" | "rebase"

export type Debt = { readonly owes: Owing; readonly to: string; readonly id: string; readonly why: string }

export type Finding = { readonly id: string; readonly to: string; readonly why: string }

export type Lapsed = { readonly finding: string; readonly why: string | null }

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

export const madeSinceHead = (facts: PrFacts, at: string | null): boolean => at !== null && facts.headAt !== null && Date.parse(at) > Date.parse(facts.headAt)

const stacked = (facts: PrFacts): boolean => facts.defaultBranch !== null && facts.baseRef !== facts.defaultBranch

const rebase = (facts: PrFacts): readonly Debt[] => {
  if (facts.mergeable === "CONFLICTING") return [{ owes: "rebase", to: facts.baseRef, id: `conflict:${facts.baseHead}`, why: `it conflicts with ${facts.baseRef}` }]
  if (stacked(facts) && facts.behindBase !== null && facts.behindBase > 0) return [{ owes: "rebase", to: facts.baseRef, id: `behind:${facts.baseHead}`, why: `its base ${facts.baseRef} moved ${facts.behindBase} commits ahead of it` }]
  return []
}

const always = (facts: PrFacts): readonly Debt[] => [
  ...rebase(facts),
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

export const READ_WITHIN_MS = 10 * 60_000

export const lapsedOf = (waits: readonly Wait[], head: string, now: number): readonly Lapsed[] => waits.filter((one) => one.head === head && now >= one.owedAt).map((one) => ({ finding: one.finding, why: one.why }))

export const readKey = (_facts: PrFacts, _finding: string): string | null => null

type Owning = Exclude<FindingVerdict, "nothing">

const VERDICT_OWES: { readonly [V in Owning]: Owing } = { "needs-change": "fix", "needs-answer": "answer" }

const VERDICT_WORDS: { readonly [V in Owning]: string } = { "needs-change": "read as needing a change", "needs-answer": "read as needing an answer" }

const verdictOn = (verdicts: readonly Judged[], head: string, finding: string): Judged | null => verdicts.find((one) => one.finding === finding && one.read === head) ?? null

const judgedDebt = (debt: Debt, judged: Judged | null, lapsed: readonly Lapsed[]): readonly Debt[] => {
  if (judged === null) return lapsed.some((one) => one.finding === debt.id) ? [{ ...debt, why: `${debt.why}; not read in time` }] : []
  if (judged.verdict === "nothing") return []
  return [{ ...debt, owes: VERDICT_OWES[judged.verdict], why: `${debt.why}; ${VERDICT_WORDS[judged.verdict]}:\n> ${judged.why}` }]
}

const readNothing = (debt: Debt, judged: Judged | null): readonly Finding[] =>
  judged !== null && judged.verdict === "nothing" ? [{ id: debt.id, to: debt.to, why: `${debt.why}; read as needing nothing:\n> ${judged.why}` }] : []

const findingOf = (debt: Debt): Finding => ({ id: debt.id, to: debt.to, why: debt.why })

const nothingWhy = (facts: PrFacts, followUps: readonly Debt[], unread: readonly Finding[]): string => {
  if (followUps.length > 0) return `it is approved, so its ${followUps.length} comments and threads are follow-ups`
  if (facts.draft) return "it is a draft, which owes only a conflict with its base, and it has none"
  if (unread.length > 0) return `its ${unread.length} comments and threads wait to be read before they are owed`
  return "no change request at the head, red CI, conflict, comment or thread waits on it"
}

type Sorted = { readonly owed: Owed; readonly unread: readonly Finding[]; readonly readAsNothing: readonly Finding[] }

const sorted = (facts: PrFacts, rulings: Rulings, verdicts: readonly Judged[], lapsed: readonly Lapsed[]): Sorted => {
  if (facts.state !== "open") return { owed: { kind: "nothing", why: `it is ${facts.state}`, followUps: [] }, unread: [], readAsNothing: [] }
  const owing = always(facts)
  const asked = facts.draft ? [] : feedback(facts)
  const approved = rulings.followUpsOnceApproved && approvedByPerson(facts).length > 0
  const reading = rulings.readFirst && !approved
  const owedAsked = reading ? asked.flatMap((debt) => judgedDebt(debt, verdictOn(verdicts, facts.head, debt.id), lapsed)) : asked
  const unread = reading ? asked.filter((debt) => verdictOn(verdicts, facts.head, debt.id) === null && !lapsed.some((one) => one.finding === debt.id)).map(findingOf) : []
  const readAsNothing = reading ? asked.flatMap((debt) => readNothing(debt, verdictOn(verdicts, facts.head, debt.id))) : []
  const debts = facts.draft ? owing.filter((debt) => debt.owes === "rebase") : [...owing, ...(approved ? [] : owedAsked)]
  const followUps = approved ? asked : []
  return { owed: debts.length === 0 ? { kind: "nothing", why: nothingWhy(facts, followUps, unread), followUps } : { kind: "owed", debts, followUps }, unread, readAsNothing }
}

export const findings = sorted

export const owes = (facts: PrFacts, rulings: Rulings, verdicts: readonly Judged[], lapsed: readonly Lapsed[]): Owed => sorted(facts, rulings, verdicts, lapsed).owed

export const unread = (facts: PrFacts, rulings: Rulings, verdicts: readonly Judged[], lapsed: readonly Lapsed[]): readonly Finding[] => sorted(facts, rulings, verdicts, lapsed).unread

export const readAsNothing = (facts: PrFacts, rulings: Rulings, verdicts: readonly Judged[], lapsed: readonly Lapsed[]): readonly Finding[] => sorted(facts, rulings, verdicts, lapsed).readAsNothing
