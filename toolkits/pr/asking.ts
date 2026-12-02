import { decodeWith, list, refusal, struct, text, type Answer, type Json, type Outcome, type Tend, type TendyId } from "tend"

import type { PrFacts } from "../github/facts"
import { callerOf, linkOf, type Held } from "./holder"
import { afterMsOf } from "./nudge"
import { keyOf } from "./record"
import { listedReviewers, sameReviewer, together } from "./reviewers"
import { REFUSED_BY_GITHUB } from "./writes"

export const ASKING_TOLD = "asking:told"

const TOLD_AT_MOST = 200

const SETTLED: Outcome = { kind: "settled" }

type AskedOne = { readonly login: string; readonly reviews: readonly string[] }

type Asked = { readonly asked: readonly AskedOne[]; readonly refused: readonly string[]; readonly refusedUnder: readonly string[] }

const asked = struct<Asked>({ asked: list(struct<AskedOne>({ login: text, reviews: list(text) })), refused: list(text), refusedUnder: list(text) })

const NONE: Asked = { asked: [], refused: [], refusedUnder: [] }

const askedKey = (pull: Held): string => `asking:${keyOf(pull)}`

const askedOf = (kept: Json | null): Asked => {
  const read = decodeWith(asked, kept)
  return read.kind === "decoded" ? read.value : NONE
}

const among = (logins: readonly string[], login: string): boolean => logins.some((one) => sameReviewer(one, login))

const reviewsBy = (facts: PrFacts, login: string): readonly string[] => facts.reviews.filter((review) => sameReviewer(review.by.login, login)).map((review) => review.id)

const askedAgain = (facts: PrFacts, before: AskedOne): boolean =>
  !before.login.includes("/") && facts.reviews.some((review) => sameReviewer(review.by.login, before.login) && review.head !== facts.head && !before.reviews.includes(review.id))

const sameList = (one: readonly string[], other: readonly string[]): boolean => one.length === other.length && one.every((login) => among(other, login))

const refusedUnder = (record: Asked, listed: readonly string[]): readonly string[] => (sameList(record.refusedUnder, listed) ? record.refused : [])

const dueFor = (facts: PrFacts, record: Asked, login: string): boolean => {
  const before = record.asked.find((one) => sameReviewer(one.login, login)) ?? null
  return before === null || askedAgain(facts, before)
}

const ofThisOwner = (pull: Held, login: string): boolean => !login.includes("/") || sameReviewer(login.slice(0, login.indexOf("/")), pull.owner)

const dueOf = (pull: Held, facts: PrFacts, listed: readonly string[], record: Asked): readonly string[] => {
  const reviewed = facts.reviews.filter((review) => review.head === facts.head).map((review) => review.by.login)
  const skipped = [facts.author.login, ...facts.requestedReviewers, ...reviewed, ...refusedUnder(record, listed)]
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

const keepAsked = async (tend: Tend, pull: Held, facts: PrFacts, listed: readonly string[], now: readonly string[], refused: readonly string[]): Promise<string | null> => {
  const kept = await tend.store.update(askedKey(pull), (was) => {
    const before = askedOf(was)
    const asking = before.asked.filter((one) => !among(now, one.login))
    return { asked: [...asking, ...now.map((login) => ({ login, reviews: [...reviewsBy(facts, login)] }))], refused: [...refusedUnder(before, listed), ...refused], refusedUnder: [...listed] }
  })
  return kept.kind === "written" ? null : `${linkOf(pull)}: Tend asked ${together([...now, ...refused])} and could not keep that it did`
}

const requestOf = (tend: Tend, pull: Held, reviewers: readonly string[]): Promise<Answer> =>
  tend.call("pr.requestReview", { owner: pull.owner, repo: pull.repo, number: pull.number, reviewers: [...reviewers] })

const refusedByGitHub = (answer: Answer): boolean => answer.kind === "refused" && answer.refusal.kind.kind === "invalid" && answer.refusal.why.startsWith(REFUSED_BY_GITHUB)

const eachAlone = async (tend: Tend, pull: Held, due: readonly string[], first: Answer): Promise<readonly Answer[]> => {
  if (due.length === 1) return [first]
  const answers: Answer[] = []
  for (const login of due) answers.push(await requestOf(tend, pull, [login]))
  return answers
}

const refusedWords = (pull: Held, login: string): string =>
  `GitHub refused to ask ${login} to review ${linkOf(pull)}, so Tend will not ask ${login} there again. ${login} is on the person's list of reviewers, and there is nothing for you to do.`

const reasonOf = (answer: Answer): string => (answer.kind === "refused" && answer.refusal.kind.kind === "unreachable" ? "GitHub did not take the request" : "the request was not let through")

const notAskedWords = (pull: Held, due: readonly string[], answer: Answer): string =>
  `Tend could not ask ${together(due)} to review ${linkOf(pull)} from the person's list of reviewers this time: ${reasonOf(answer)}. Tend tries again on its next look, and there is nothing for you to do.`

const notAsked = async (tend: Tend, me: TendyId, pull: Held, due: readonly string[], answer: Answer): Promise<string | null> => {
  if (answer.kind === "refused" && answer.refusal.kind.kind === "unreachable") return notAskedWords(pull, due, answer)
  return tellOnce(tend, me, `${keyOf(pull)}: ${whyOf(answer)}`, notAskedWords(pull, due, answer))
}

const askOn = async (tend: Tend, me: TendyId, pull: Held, facts: PrFacts, listed: readonly string[]): Promise<string | null> => {
  if (!ready(tend, facts)) return null
  const due = dueOf(pull, facts, listed, askedOf(await tend.store.get(askedKey(pull))))
  if (due.length === 0) return null
  const first = await requestOf(tend, pull, due)
  if (first.kind === "done") return keepAsked(tend, pull, facts, listed, due, [])
  if (!refusedByGitHub(first)) return notAsked(tend, me, pull, due, first)
  const answers = await eachAlone(tend, pull, due, first)
  const done = due.filter((_, at) => answers[at]?.kind === "done")
  const refused = due.filter((_, at) => refusedByGitHub(answers[at] ?? first))
  const left = due.filter((login) => !among([...done, ...refused], login))
  const troubles = [await keepAsked(tend, pull, facts, listed, done, refused)]
  for (const login of refused) troubles.push(await tellOnce(tend, me, `${keyOf(pull)}: refused ${login}`, refusedWords(pull, login)))
  const other = answers.find((answer) => answer.kind !== "done" && !refusedByGitHub(answer)) ?? first
  if (left.length > 0) troubles.push(await notAsked(tend, me, pull, left, other))
  return troubles.find((trouble) => trouble !== null) ?? null
}

export const askListed = async (tend: Tend, pull: Held, facts: PrFacts): Promise<Outcome> => {
  const me = callerOf(tend)
  const listed = listedReviewers(tend)
  if (me === null || (listed.kind === "listed" && listed.logins.length === 0)) return SETTLED
  if (listed.kind === "unread") return { kind: "failed", refusal: refusal("invalid", `the person's list of reviewers could not be read, so nobody was asked: ${listed.why}`) }
  const trouble = await askOn(tend, me, pull, facts, listed.logins)
  return trouble === null ? SETTLED : { kind: "failed", refusal: refusal("unreachable", trouble) }
}
