import { actsFor, branchRef, decodeWith, defineTool, getTendy, nullable, parseBranch, parseCommitId, parseRefName, refused, stampOf, struct, succeeded, text, valueOf, whole, words, type Answer, type Outcome, type ReadingAt, type Tend, type TendyId, type Trouble } from "tend"

import { client } from "../github/client"
import { handedToChildren } from "../github/sign-in"
import { sameLogin, type PrFacts } from "../github/facts"
import { callerOf, sameRef } from "./holder"
import { short } from "./landing"
import { fresh, repositoryIn, type PrRef } from "./reads"
import { inputRefusal, review, type LineComment, type Verdict } from "./review"
import { invalid, named, wrote, type Wrote } from "./send"
import { PR, refOf, refusing } from "./tools/answers"

const NONE_TO_REVIEW = "has no repository chosen, so a Reviewer has none whose pull requests it reviews"

export const unchosenWords = (home: boolean): string =>
  home
    ? `Home ${NONE_TO_REVIEW}: Home's is the person's to choose, so start a garden inside Home for the reviews, choose its repository with garden.chooseRepository, naming that garden, and start the Reviewer there`
    : `This garden ${NONE_TO_REVIEW}: choose one with garden.chooseRepository, garden "own" and a repository garden.repositories lists as held, then start the Reviewer again`

export const notThisGarden = (asked: string, mine: string): string => `${asked} is not this garden's repository, ${mine}: a Reviewer started here reviews only its pull requests`

export const OWN_PULL = "posted as a comment that says the verdict, because GitHub takes no verdict on one's own pull request and this one was opened by the account Tend signs in with"

export type Briefed = Pick<PrFacts, "title" | "baseRef" | "baseHead" | "head">

export const reviewBrief = (ref: PrRef, facts: Briefed): string =>
  `Review ${named(ref)}, ${facts.title}. Your checkout stands at its head, ${facts.head}, and holds its base, ${facts.baseRef} at ${facts.baseHead}. Read the change with \`git diff ${facts.baseHead}...HEAD\` and \`git log ${facts.baseHead}..HEAD\`, read the code around it, and run its tests. Read its discussion with pr.view and its checks with pr.logs. Post your review with pr.review, naming the commit ${facts.head}.`

export const notYoursWords = (ref: PrRef): string => `nothing was posted on ${named(ref)}: it is not yours to review, as pr.startReviewer did not start you on it`

const standsWords = (at: ReadingAt): string => (at.kind === "commit" ? at.commit : "the tip of the default branch")

export const notTheCommitWords = (asked: string, at: string): string => `nothing was posted: ${short(asked)} is not the commit your checkout stands at, ${short(at)}; review the change there and name that commit`

export const headMovedWords = (ref: PrRef, now: string): string =>
  `nothing was posted: ${named(ref)}'s head moved to ${short(now)}, and your checkout now stands at ${short(now)}; read the change again there, check each of your findings again, and review that commit`

const unmovedWords = (ref: PrRef, now: string, why: string): string => `nothing was posted: ${named(ref)}'s head moved to ${short(now)}, and your checkout could not be put there: ${why}`

const personMovedWords = (ref: PrRef, now: string, read: string): string =>
  `${named(ref)}'s head is ${short(now)} now, not ${short(read)} that you read, so this review is not posted: read it again with pr.view and pr.diff, then review the head you read`

export const REVIEW_OWED = "Your turn ended and the review of the pull request you were started on is not posted. Post it with pr.review, naming the commit your checkout stands at."

const ANSWER_WITHIN_MS = 24 * 60 * 60 * 1000

const NOT_A_TENDY = refused("denied", "a Reviewer is started by a Tendy's call to pr.startReviewer")

type Reminded = "none" | "once" | "asked"

type Job = PrRef & { readonly reminded: Reminded }

const job = struct<Job>({ owner: text, repo: text, number: whole, reminded: words<Reminded>(["none", "once", "asked"]) })

const jobKey = (tendy: TendyId): string => `review/${tendy}`

const postedKey = (tendy: TendyId): string => `posted/${tendy}`

const jobOf = async (tend: Tend, tendy: TendyId): Promise<Job | null> => {
  const kept = decodeWith(job, await tend.store.get(jobKey(tendy)))
  return kept.kind === "decoded" ? kept.value : null
}

const originOf = async (tend: Tend, folder: string): Promise<string | null> => {
  const output = await tend.world.processes.run({ program: "git", args: ["-C", folder, "remote", "get-url", "origin"], cwd: folder, env: handedToChildren(tend.world.env), stdin: new Uint8Array() }, tend.signal)
  return succeeded(output) ? repositoryIn(new TextDecoder().decode(output.stdout)) : null
}

type Mine = { readonly kind: "mine"; readonly name: string }

const gardenRepository = async (tend: Tend): Promise<Mine | Answer> => {
  const works = valueOf(await tend.repositories(), "works", nullable(text))
  if (works.kind !== "value") return works
  const chosen = works.value?.trim() ?? ""
  if (chosen === "") return refused("invalid", unchosenWords(getTendy(tend.roster(), actsFor(tend.caller))?.parent === null))
  const name = repositoryIn(chosen) ?? (await originOf(tend, chosen))
  return name === null ? refused("invalid", `The repository this garden works in is ${chosen}, which names no repository on GitHub, nor a checkout whose origin is one: choose another on the garden's board`) : { kind: "mine", name }
}

const isMine = (found: Mine | Answer): found is Mine => found.kind === "mine"

const readingAtHead = (ref: PrRef, facts: PrFacts): ReadingAt | string => {
  const commit = parseCommitId(facts.head)
  const pulled = parseRefName(`refs/pull/${ref.number}/head`)
  const base = parseBranch(facts.baseRef)
  if (typeof commit !== "string") return `its head ${facts.head} is not a ${commit.name}`
  if (typeof pulled !== "string") return `refs/pull/${ref.number}/head is not a ${pulled.name}`
  if (typeof base !== "string") return `its base ${facts.baseRef} is not a ${base.name}`
  return { kind: "commit", commit, from: { kind: "remote", refs: [pulled, branchRef(base)] } }
}

export const startReviewer = defineTool({
  says: "Starts a Tendy in role inside your garden to review a pull request of this garden's repository: its checkout stands at the pull request's head with the base beside it, it reads the change there itself, and it posts its review on GitHub with pr.review. role must work in a reading and pick pr.review.",
  input: { ...PR, role: "string" },
  onlyReads: false,
  call: async (tend, input) => {
    const lead = callerOf(tend)
    if (lead === null) return NOT_A_TENDY
    const mine = await gardenRepository(tend)
    if (!isMine(mine)) return mine
    const asked = `${input.owner}/${input.repo}`
    if (asked.toLowerCase() !== mine.name.toLowerCase()) return refused("denied", notThisGarden(asked, mine.name))
    const ref = refOf(input)
    const found = await fresh(client(tend), ref)
    if (found.kind !== "found") return refusing(found)
    if (found.facts.state !== "open") return refused("gone", `${named(ref)} is ${found.facts.state}, so there is nothing to review`)
    const reads = readingAtHead(ref, found.facts)
    if (typeof reads === "string") return refused("invalid", `${named(ref)} cannot be read: ${reads}`)
    const started = await tend.start({ role: input.role, parent: lead, name: null, brief: reviewBrief(ref, found.facts), machine: null, route: null, once: null, reads })
    const reviewer = valueOf(started, "started", text)
    if (reviewer.kind !== "value") return started
    const kept = await tend.store.put(jobKey(reviewer.value as TendyId), { ...ref, reminded: "none" })
    return kept.kind === "written" ? started : refused("unreachable", `the Reviewer ${reviewer.value} started, but which pull request it reviews was not kept: end it and start it again`)
  },
})

const openedBySignedIn = (facts: PrFacts): boolean => facts.tend !== null && sameLogin(facts.tend, facts.author.login)

const posting = async (tend: Tend, ref: PrRef, verdict: Verdict, body: string, comments: readonly LineComment[], facts: PrFacts): Promise<Wrote> => {
  if (!openedBySignedIn(facts)) return review(tend, ref, verdict, verdict, body, comments, facts.head)
  const posted = await review(tend, ref, "comment", verdict, body, comments, facts.head)
  return posted.kind === "done" ? wrote({ ...posted.done, why: OWN_PULL }) : posted
}

const byThePerson = async (tend: Tend, ref: PrRef, verdict: Verdict, body: string, comments: readonly LineComment[], commit: string): Promise<Wrote> => {
  const found = await fresh(client(tend), ref)
  if (found.kind !== "found") return found
  if (found.facts.head !== commit) return invalid(personMovedWords(ref, found.facts.head, commit))
  return posting(tend, ref, verdict, body, comments, found.facts)
}

const byItsReviewer = async (tend: Tend, me: TendyId, ref: PrRef, verdict: Verdict, body: string, comments: readonly LineComment[], commit: string): Promise<Wrote> => {
  const mine = await jobOf(tend, me)
  if (mine === null || !sameRef(refOf(mine), ref)) return { kind: "refused", refusing: "denied", why: notYoursWords(ref) }
  const stands = tend.readingOf(me)
  if (stands.kind === "refused") return invalid(stands.why)
  if (stands.kind !== "commit" || stands.commit !== commit) return invalid(notTheCommitWords(commit, standsWords(stands)))
  const found = await fresh(client(tend), ref)
  if (found.kind !== "found") return found
  if (found.facts.head !== commit) {
    const reads = readingAtHead(ref, found.facts)
    if (typeof reads === "string") return invalid(unmovedWords(ref, found.facts.head, reads))
    const moved = await tend.moveReading(me, reads)
    return invalid(moved.kind === "refused" ? unmovedWords(ref, found.facts.head, moved.refusal.why) : headMovedWords(ref, found.facts.head))
  }
  const posted = await posting(tend, ref, verdict, body, comments, found.facts)
  if (posted.kind === "done") await tend.store.put(postedKey(me), commit)
  return posted
}

export const reviewOnGitHub = async (tend: Tend, ref: PrRef, verdict: Verdict, body: string, comments: readonly LineComment[], commit: string): Promise<Wrote> => {
  const unfit = inputRefusal(verdict, body, comments)
  if (unfit !== null) return unfit
  if (tend.caller.kind === "person") return byThePerson(tend, ref, verdict, body, comments, commit)
  const me = callerOf(tend)
  if (me === null) return { kind: "refused", refusing: "denied", why: notYoursWords(ref) }
  return byItsReviewer(tend, me, ref, verdict, body, comments, commit)
}

export type OwedReview = { readonly reviewer: TendyId; readonly name: string; readonly pull: PrRef; readonly reminded: Reminded }

export const owedReviews = async (tend: Tend): Promise<readonly OwedReview[]> => {
  const lead = callerOf(tend)
  if (lead === null) return []
  const keys = (await tend.store.keys()).filter((key) => key.startsWith("review/"))
  const owed = await Promise.all(
    keys.map(async (key): Promise<readonly OwedReview[]> => {
      const reviewer = key.slice("review/".length) as TendyId
      const entry = getTendy(tend.roster(), reviewer)
      if (entry === null || entry.parent !== lead || entry.turns === 0 || entry.state.kind !== "idle") return []
      const kept = await jobOf(tend, reviewer)
      if (kept === null || kept.reminded === "asked" || (await tend.store.get(postedKey(reviewer))) !== null) return []
      return [{ reviewer, name: entry.name, pull: refOf(kept), reminded: kept.reminded }]
    }),
  )
  return owed.flat()
}

const owedTrouble = (owed: OwedReview, now: number): Trouble => ({
  key: `review-owed-${owed.reviewer}`,
  holdsUp: `the review of ${named(owed.pull)} that ${owed.name} owes`,
  context: `${owed.name} was started to review ${named(owed.pull)}, was reminded once, and its turns still end with no review posted.`,
  questions: [
    {
      question: `What should ${owed.name} do?`,
      options: [
        { label: "Post the review", consequence: `${owed.name} finishes reading ${named(owed.pull)} and posts its review with pr.review.`, lean: true, whole: null },
        { label: "Say what is in the way", consequence: `${owed.name} tells you what keeps it from posting its review.`, lean: false, whole: null },
      ],
      several: false,
    },
  ],
  wait: { kind: "blocks" },
  answerBy: stampOf(now + ANSWER_WITHIN_MS),
  field: { kind: "choice" },
})

const SETTLED: Outcome = { kind: "settled" }

const remindOne = async (tend: Tend, owed: OwedReview): Promise<Outcome> => {
  const sent = owed.reminded === "none" ? await tend.mail(owed.reviewer, REVIEW_OWED) : await tend.trouble(owedTrouble(owed, tend.world.clock.now()))
  if (sent.kind === "refused") return { kind: "failed", refusal: sent.refusal }
  await tend.store.put(jobKey(owed.reviewer), { ...owed.pull, reminded: owed.reminded === "none" ? "once" : "asked" })
  return SETTLED
}

export const remindOwed = async (tend: Tend, owed: readonly OwedReview[]): Promise<Outcome> => {
  const outcomes: Outcome[] = []
  for (const one of owed) outcomes.push(await remindOne(tend, one))
  return outcomes.find((outcome) => outcome.kind !== "settled") ?? SETTLED
}

export const endReviewing = async (tend: Tend, tendy: TendyId): Promise<void> => {
  await Promise.all([tend.store.remove(jobKey(tendy)), tend.store.remove(postedKey(tendy))])
}
