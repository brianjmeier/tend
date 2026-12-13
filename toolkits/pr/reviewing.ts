import { actsFor, branchRef, decodeWith, defineTool, getTendy, nullable, parseBranch, parseCommitId, parseRefName, refused, struct, succeeded, text, valueOf, whole, type Answer, type CallName, type ReadingAt, type Tend, type TendyId } from "tend"

import { client } from "../github/client"
import { handedToChildren } from "../github/sign-in"
import { sameLogin, type PrFacts } from "../github/facts"
import { callerOf, sameRef } from "./tender"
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

export const FORKED_PULL = "this pull request comes from a fork, so a Tendy does not read it in a checkout of its own: the person reviews it by hand"

export type Briefed = Pick<PrFacts, "baseHead" | "head">

export const reviewBrief = (ref: PrRef, facts: Briefed, picks: readonly CallName[], more: string): string => [reviewOf(ref, facts, picks), ...(more.trim() === "" ? [] : [more.trim()])].join("\n\n")

const postsWith = (facts: Briefed, picks: readonly CallName[]): readonly string[] => (picks.includes("pr.review" as CallName) ? [` Post your review with pr.review, naming the commit ${facts.head}.`] : [])

const reviewOf = (ref: PrRef, facts: Briefed, picks: readonly CallName[]): string =>
  [`Review ${named(ref)}. Your checkout stands at its head, ${facts.head}, and holds its base at ${facts.baseHead}. Read the change with \`git diff ${facts.baseHead}...HEAD\` and \`git log ${facts.baseHead}..HEAD\`, read the code around it, and run its tests. Read its title, description and discussion with pr.view and its checks with pr.logs.`, ...postsWith(facts, picks)].join("")

export const notYoursWords = (ref: PrRef): string => `nothing was posted on ${named(ref)}: it is not yours to review, as pr.startReviewer did not start you on it`

const standsWords = (at: ReadingAt): string => (at.kind === "commit" ? at.commit : "the tip of the default branch")

export const notTheCommitWords = (asked: string, at: string): string => `nothing was posted: ${short(asked)} is not the commit your checkout stands at, ${short(at)}; review the change there and name that commit`

export const headMovedWords = (ref: PrRef, now: string): string =>
  `nothing was posted: ${named(ref)}'s head moved to ${short(now)}, and your checkout now stands at ${short(now)}; read the change again there, check each of your findings again, and review that commit`

const unmovedWords = (ref: PrRef, now: string, why: string): string => `nothing was posted: ${named(ref)}'s head moved to ${short(now)}, and your checkout could not be put there: ${why}`

const personMovedWords = (ref: PrRef, now: string, read: string): string =>
  `${named(ref)}'s head is ${short(now)} now, not ${short(read)} that you read, so this review is not posted: read it again with pr.view and pr.diff, then review the head you read`

export const UNKEPT_REVIEWER = "the Reviewer started, but which pull request it reviews could not be kept, so it was ended and no Reviewer was left running: start it again"

const NOT_A_TENDY = refused("denied", "a Reviewer is started by a Tendy's call to pr.startReviewer")

const job = struct<PrRef>({ owner: text, repo: text, number: whole })

const jobKey = (tendy: TendyId): string => `review/${tendy}`

const jobOf = async (tend: Tend, tendy: TendyId): Promise<PrRef | null> => {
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
  says: "Starts a Tendy in role inside your garden to review a pull request of this garden's repository: its checkout stands at the pull request's head with the base beside it, it reads the change there itself, and it posts its review on GitHub with pr.review when role picks it. role must work in a reading. more is said to it after its brief, \"\" for nothing more. once names this start, so a start retried with the same once starts no second Tendy; null starts a new one each time.",
  input: { ...PR, role: "string", more: "string", once: { type: "schema", schema: { anyOf: [{ type: "string" }, { type: "null" }] }, description: "A key naming this start, or null." } },
  onlyReads: false,
  call: async (tend, input) => {
    const lead = callerOf(tend)
    if (lead === null) return NOT_A_TENDY
    const once = decodeWith(nullable(text), input.once)
    if (once.kind !== "decoded") return refused("invalid", `once is a key or null: ${once.why}`)
    const mine = await gardenRepository(tend)
    if (!isMine(mine)) return mine
    const asked = `${input.owner}/${input.repo}`
    if (asked.toLowerCase() !== mine.name.toLowerCase()) return refused("denied", notThisGarden(asked, mine.name))
    const ref = refOf(input)
    const found = await fresh(client(tend), ref)
    if (found.kind !== "found") return refusing(found)
    if (found.facts.state !== "open") return refused("gone", `${named(ref)} is ${found.facts.state}, so there is nothing to review`)
    if (found.facts.fork) return refused("denied", FORKED_PULL)
    const reads = readingAtHead(ref, found.facts)
    if (typeof reads === "string") return refused("invalid", `${named(ref)} cannot be read: ${reads}`)
    const started = await tend.start({ role: input.role, parent: lead, name: null, brief: reviewBrief(ref, found.facts, tend.startable().find((one) => one.role === input.role)?.picks ?? [], input.more), machine: null, route: null, repository: null, once: once.value, reads, tells: "starter" })
    const reviewer = valueOf(started, "started", text)
    if (reviewer.kind !== "value") return started
    const kept = await tend.store.put(jobKey(reviewer.value as TendyId), ref)
    if (kept.kind === "written") return started
    await tend.end(reviewer.value as TendyId, UNKEPT_REVIEWER)
    return refused("unreachable", UNKEPT_REVIEWER)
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
  const pinned = stands.kind === "commit" && stands.commit === commit
  const found = await fresh(client(tend), ref)
  if (found.kind !== "found") return found
  const live = found.facts.head
  if (!pinned && live !== commit) return invalid(notTheCommitWords(commit, standsWords(stands)))
  if (found.facts.fork) return { kind: "refused", refusing: "denied", why: FORKED_PULL }
  if (!pinned || live !== commit) {
    const reads = readingAtHead(ref, found.facts)
    if (typeof reads === "string") return invalid(unmovedWords(ref, live, reads))
    const moved = await tend.moveReading(me, reads)
    return invalid(moved.kind === "refused" ? unmovedWords(ref, live, moved.refusal.why) : headMovedWords(ref, live))
  }
  const posted = await posting(tend, ref, verdict, body, comments, found.facts)
  if (posted.kind === "done") await tend.leaveResult(verdict, String(posted.done["url"]))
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

export const endReviewing = async (tend: Tend, tendy: TendyId): Promise<void> => {
  await tend.store.remove(jobKey(tendy))
}
