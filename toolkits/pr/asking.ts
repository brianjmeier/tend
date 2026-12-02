import { decodeWith, list, refusal, struct, text, type Answer, type Json, type Outcome, type Tend, type TendyId } from "tend"

import type { PrFacts } from "../github/facts"
import { callerOf, linkOf, type Held } from "./holder"
import { afterMsOf } from "./nudge"
import { keyOf } from "./record"
import { listedReviewers, sameReviewer, together } from "./reviewers"

export const ASKING_TOLD = "asking:told"

const TOLD_AT_MOST = 200

const SETTLED: Outcome = { kind: "settled" }

type AskedOne = { readonly login: string; readonly reviews: readonly string[] }

type Asked = { readonly asked: readonly AskedOne[] }

const asked = struct<Asked>({ asked: list(struct<AskedOne>({ login: text, reviews: list(text) })) })

const NONE: Asked = { asked: [] }

const askedKey = (pull: Held): string => `asking:${keyOf(pull)}`

const askedOf = (kept: Json | null): Asked => {
  const read = decodeWith(asked, kept)
  return read.kind === "decoded" ? read.value : NONE
}

const among = (logins: readonly string[], login: string): boolean => logins.some((one) => sameReviewer(one, login))

const reviewsBy = (facts: PrFacts, login: string): readonly string[] => facts.reviews.filter((review) => sameReviewer(review.by.login, login)).map((review) => review.id)

const askedAgain = (facts: PrFacts, before: AskedOne): boolean =>
  !before.login.includes("/") && facts.reviews.some((review) => sameReviewer(review.by.login, before.login) && review.head !== facts.head && !before.reviews.includes(review.id))

const dueFor = (facts: PrFacts, record: Asked, login: string): boolean => {
  const before = record.asked.find((one) => sameReviewer(one.login, login)) ?? null
  return before === null || askedAgain(facts, before)
}

const ofThisOwner = (pull: Held, login: string): boolean => !login.includes("/") || sameReviewer(login.slice(0, login.indexOf("/")), pull.owner)

const dueOf = (pull: Held, facts: PrFacts, listed: readonly string[], record: Asked): readonly string[] => {
  const reviewed = facts.reviews.filter((review) => review.head === facts.head).map((review) => review.by.login)
  const skipped = [facts.author.login, ...facts.requestedReviewers, ...reviewed]
  return listed.filter((login) => ofThisOwner(pull, login) && !among(skipped, login) && dueFor(facts, record, login))
}

const checksAllow = (facts: PrFacts, now: number, afterMs: number | null): boolean => {
  if (facts.ci !== null) return facts.ci === "green"
  return afterMs !== null && facts.headAt !== null && now - Date.parse(facts.headAt) >= afterMs
}

const writtenAsTend = (facts: PrFacts): boolean => facts.tend !== null && sameReviewer(facts.tend, facts.author.login)

const ready = (tend: Tend, facts: PrFacts): boolean => writtenAsTend(facts) && facts.state === "open" && !facts.draft && checksAllow(facts, tend.world.clock.now(), afterMsOf(tend))

const toldOf = async (tend: Tend): Promise<readonly string[]> => {
  const kept = decodeWith(list(text), await tend.store.get(ASKING_TOLD))
  return kept.kind === "decoded" ? kept.value : []
}

const tellOnce = async (tend: Tend, me: TendyId, entry: string, words: string): Promise<string | null> => {
  if ((await toldOf(tend)).includes(entry)) return null
  const mailed = await tend.mail(me, words)
  if (mailed.kind !== "done") return `${words} was not said in the conversation: ${mailed.kind === "refused" ? mailed.refusal.why : "the letter waits to be let through"}`
  const kept = await tend.store.update(ASKING_TOLD, (now) => {
    const was = decodeWith(list(text), now)
    return [...(was.kind === "decoded" ? was.value : []), entry].slice(-TOLD_AT_MOST)
  })
  return kept.kind === "written" ? null : `${words} was said, and pr could not keep that it was`
}

const whyOf = (answer: Answer): string => (answer.kind === "refused" ? answer.refusal.why : "the request waits to be let through")

const keepAsked = async (tend: Tend, pull: Held, facts: PrFacts, now: readonly string[]): Promise<string | null> => {
  const kept = await tend.store.update(askedKey(pull), (was) => {
    const before = askedOf(was).asked.filter((one) => !among(now, one.login))
    return { asked: [...before, ...now.map((login) => ({ login, reviews: [...reviewsBy(facts, login)] }))] }
  })
  return kept.kind === "written" ? null : `${linkOf(pull)}: Tend asked ${together(now)} and could not keep that it did`
}

const askOn = async (tend: Tend, me: TendyId, pull: Held, facts: PrFacts, listed: readonly string[]): Promise<string | null> => {
  if (!ready(tend, facts)) return null
  const due = dueOf(pull, facts, listed, askedOf(await tend.store.get(askedKey(pull))))
  if (due.length === 0) return null
  const answer = await tend.call("pr.requestReview", { owner: pull.owner, repo: pull.repo, number: pull.number, reviewers: [...due] })
  if (answer.kind === "done") return keepAsked(tend, pull, facts, due)
  const why = whyOf(answer)
  return tellOnce(tend, me, `${keyOf(pull)}: ${why}`, `Tend did not ask ${together(due)} to review ${linkOf(pull)} from the person's list of reviewers: ${why}`)
}

export const askListed = async (tend: Tend, pull: Held, facts: PrFacts): Promise<Outcome> => {
  const me = callerOf(tend)
  const listed = listedReviewers(tend)
  if (me === null || (listed.kind === "listed" && listed.logins.length === 0)) return SETTLED
  if (listed.kind === "unread") return { kind: "failed", refusal: refusal("invalid", `the person's list of reviewers could not be read, so nobody was asked: ${listed.why}`) }
  const trouble = await askOn(tend, me, pull, facts, listed.logins)
  return trouble === null ? SETTLED : { kind: "failed", refusal: refusal("unreachable", trouble) }
}
