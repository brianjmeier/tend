import { loginKey, sameLogin, tends, type Author, type PrFacts, type Review } from "../github/facts"

export const byAuthor = (facts: PrFacts, who: Author): boolean => sameLogin(who.login, facts.author.login)

export const byPerson = (facts: PrFacts, who: Author): boolean => !who.bot && !tends(facts, who) && !byAuthor(facts, who)

const OPINIONS: readonly Review["state"][] = ["APPROVED", "CHANGES_REQUESTED", "DISMISSED"]

export const latestOpinions = (facts: PrFacts): readonly Review[] => {
  const latest = new Map<string, Review>()
  facts.reviews.filter((review) => OPINIONS.includes(review.state)).forEach((review) => latest.set(loginKey(review.by.login), review))
  return [...latest.values()]
}

const approvals = (facts: PrFacts): readonly Review[] => latestOpinions(facts).filter((review) => review.state === "APPROVED" && byPerson(facts, review.by))

export const approvedByPerson = (facts: PrFacts): readonly Review[] => approvals(facts).filter((review) => review.association !== "OTHER")

export const approvedFromOutside = (facts: PrFacts): readonly Review[] => approvals(facts).filter((review) => review.association === "OTHER")

export const mention = (who: Author): string => `@${who.login}`
