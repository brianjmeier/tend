import { decodeWith, list, refusal, struct, text, type Answer, type ListenerDeclaration, type Outcome, type Tend, type TendyId } from "tend"

import { client, type Client } from "../github/client"
import type { PrFacts } from "../github/facts"
import { callerOf, heldByCaller, linkOf, type Held } from "./holder"
import { afterMsOf } from "./nudge"
import { fresh } from "./reads"
import { keyOf } from "./record"
import { listedReviewers, sameReviewer, together, type Listed } from "./reviewers"

export const ASKING_LOOK_MS = 5 * 60_000

export const ASKING_TOLD = "asking:told"

const TOLD_AT_MOST = 200

const SETTLED: Outcome = { kind: "settled" }

type Asked = { readonly head: string; readonly asked: readonly string[] }

const asked = struct<Asked>({ head: text, asked: list(text) })

type Looking = { readonly held: readonly Held[]; readonly listed: Listed }

const askedKey = (pull: Held): string => `asking:${keyOf(pull)}`

const askedAt = async (tend: Tend, pull: Held, head: string): Promise<readonly string[]> => {
  const kept = decodeWith(asked, await tend.store.get(askedKey(pull)))
  return kept.kind === "decoded" && kept.value.head === head ? kept.value.asked : []
}

const among = (logins: readonly string[], login: string): boolean => logins.some((one) => sameReviewer(one, login))

const ofThisOwner = (pull: Held, login: string): boolean => !login.includes("/") || sameReviewer(login.slice(0, login.indexOf("/")), pull.owner)

const dueOf = (pull: Held, facts: PrFacts, listed: readonly string[], already: readonly string[]): readonly string[] => {
  const reviewed = facts.reviews.filter((review) => review.head === facts.head).map((review) => review.by.login)
  const skipped = [facts.author.login, ...facts.requestedReviewers, ...reviewed, ...already]
  return listed.filter((login) => ofThisOwner(pull, login) && !among(skipped, login))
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

const keepAsked = async (tend: Tend, pull: Held, head: string, now: readonly string[]): Promise<string | null> => {
  const kept = await tend.store.update(askedKey(pull), (was) => {
    const read = decodeWith(asked, was)
    const before = read.kind === "decoded" && read.value.head === head ? read.value.asked : []
    return { head, asked: [...before, ...now] }
  })
  return kept.kind === "written" ? null : `${linkOf(pull)}: Tend asked ${together(now)} and could not keep that it did`
}

const askOn = async (tend: Tend, me: TendyId, github: Client, pull: Held, listed: readonly string[]): Promise<string | null> => {
  const found = await fresh(github, pull)
  if (found.kind === "refused" && found.refusing === "gone") return null
  if (found.kind === "refused") return `${linkOf(pull)} could not be read: ${found.why}`
  const facts = found.facts
  if (!ready(tend, facts)) return null
  const due = dueOf(pull, facts, listed, await askedAt(tend, pull, facts.head))
  if (due.length === 0) return null
  const answer = await tend.call("pr.requestReview", { owner: pull.owner, repo: pull.repo, number: pull.number, reviewers: [...due] })
  if (answer.kind === "done") return keepAsked(tend, pull, facts.head, due)
  const why = whyOf(answer)
  return tellOnce(tend, me, `${keyOf(pull)}: ${why}`, `Tend did not ask ${together(due)} to review ${linkOf(pull)} from the person's list of reviewers: ${why}`)
}

const looking = async (tend: Tend): Promise<Looking | null> => {
  const held = await heldByCaller(tend)
  if (held.length === 0) return null
  const listed = listedReviewers(tend)
  return listed.kind === "listed" && listed.logins.length === 0 ? null : { held, listed }
}

const askAll = async (tend: Tend, seen: Looking): Promise<Outcome> => {
  const me = callerOf(tend)
  if (me === null) return SETTLED
  if (seen.listed.kind === "unread") return { kind: "failed", refusal: refusal("invalid", `the person's list of reviewers could not be read, so nobody was asked: ${seen.listed.why}`) }
  const github = client(tend)
  const troubles: string[] = []
  for (const pull of seen.held) {
    const trouble = await askOn(tend, me, github, pull, seen.listed.logins)
    if (trouble !== null) troubles.push(trouble)
  }
  return troubles.length === 0 ? SETTLED : { kind: "failed", refusal: refusal("unreachable", troubles.join("; ")) }
}

export const asking: ListenerDeclaration<Looking> = { id: "askReviewers", every: ASKING_LOOK_MS, when: looking, then: askAll }
