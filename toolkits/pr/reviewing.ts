import { decodeWith, defineTool, doneAll, fill, nullable, refused, REPOSITORY, struct, succeeded, text, valueOf, whole, type Answer, type Tend, type TendyId } from "tend"

import { client } from "../github/client"
import { post, work, type Verdict } from "../review/index"
import { sameRef, sourceOf } from "./holder"
import { short } from "./landing"
import { diff, fresh } from "./reads"
import { inputRefusal, review, type LineComment, type Verdict as GitHubVerdict } from "./review"
import { invalid, named, type Wrote } from "./send"
import { passedEnv } from "./writes"
import { answered, PR, refOf as refOfInput, refusing } from "./tools/answers"
import type { PrRef } from "./reads"

export const REVIEW_BRIEF = "Review the pull request you are handed. Read it with `review.work`, and post your review with `review.post`."

export const HEAD_MOVED = "the pull request's head moved since you read it, or you have not read it, so this review is not posted: read it with `review.work`, then post your review of it with `review.post`"

export const UNCHOSEN = "This garden has no repository chosen, so a Reviewer has none whose pull requests it reviews: choose the repository on the garden's board, then start the Reviewer again"

export const notThisGarden = (asked: string, mine: string): string => `${asked} is not this garden's repository, ${mine}: a Reviewer started here reviews only its pull requests`

const VERDICT_LINE: { readonly [V in Verdict]: string } = { approve: "Verdict: approve", "ask for changes": "Verdict: changes asked" }

const GITHUB_REPOSITORY = /github\.com[:/]([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i

const repositoryIn = (address: string): string | null => {
  const found = GITHUB_REPOSITORY.exec(address.trim())
  return found === null ? null : `${found[1]}/${found[2]}`
}

const chosenRepository = (tend: Tend): string => {
  const read = tend.setting(REPOSITORY, text)
  return read.kind === "value" ? read.value.trim() : ""
}

const originOf = async (tend: Tend, folder: string): Promise<string | null> => {
  const output = await tend.world.processes.run({ program: "git", args: ["-C", folder, "remote", "get-url", "origin"], cwd: folder, env: passedEnv(tend), stdin: new Uint8Array() }, tend.signal)
  return succeeded(output) ? repositoryIn(new TextDecoder().decode(output.stdout)) : null
}

const gardenRepository = async (tend: Tend): Promise<{ readonly kind: "mine"; readonly name: string } | Answer> => {
  const chosen = chosenRepository(tend)
  if (chosen === "") return refused("invalid", UNCHOSEN)
  const name = repositoryIn(chosen) ?? (await originOf(tend, chosen))
  return name === null ? refused("invalid", `The repository this garden works in is ${chosen}, which names no repository on GitHub, nor a checkout whose origin is one: choose another on the garden's board`) : { kind: "mine", name }
}

const isMine = (found: { readonly kind: "mine"; readonly name: string } | Answer): found is { readonly kind: "mine"; readonly name: string } => found.kind === "mine"

type Handed = PrRef & { readonly shown: string | null }

const pulled = struct<Handed>({ owner: text, repo: text, number: whole, shown: nullable(text) })

const NOT_A_TENDY = refused("denied", "a review of a pull request is handed by a Tendy's call to pr.startReviewer")

const whoOf = (tend: Tend): TendyId | null => (tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : null)

const keyOf = (head: TendyId, reviewer: TendyId): string => `reviewing/${head}/${reviewer}`

type Kept = { readonly key: string; readonly pull: Handed }

const handedPull = async (tend: Tend, owner: Tend): Promise<Kept | Answer> => {
  const reviewer = whoOf(tend)
  const head = whoOf(owner)
  if (reviewer === null || head === null) return NOT_A_TENDY
  const key = keyOf(head, reviewer)
  const kept = decodeWith(pulled, await owner.store.get(key))
  return kept.kind === "decoded" ? { key, pull: kept.value } : refused("gone", "no pull request is handed to you to review")
}

const isKept = (found: Kept | Answer): found is Kept => "pull" in found

const refOf = (pull: Handed): PrRef => ({ owner: pull.owner, repo: pull.repo, number: pull.number })

const workOf = async (tend: Tend, owner: Tend): Promise<Answer> => {
  const kept = await handedPull(tend, owner)
  if (!isKept(kept)) return kept
  const ref = refOf(kept.pull)
  const found = await fresh(client(tend), ref)
  if (found.kind !== "found") return refusing(found)
  const read = await diff(tend, ref, 1)
  if (read.kind !== "found") return refusing(read)
  const shown = await owner.store.put(kept.key, { ...kept.pull, shown: found.facts.head })
  if (shown.kind !== "written") return refused("unreachable", "the head you are shown could not be kept, so a review of it could not be posted: read it again")
  return doneAll({ pull: ref, facts: found.facts, diff: { page: read.page, pages: read.pages, files: read.files, remaining: read.remaining, next: read.next, cut: read.cut } })
}

const postOf = async (tend: Tend, input: { readonly verdict: Verdict; readonly words: string }, owner: Tend): Promise<Answer> => {
  const kept = await handedPull(tend, owner)
  if (!isKept(kept)) return kept
  if (kept.pull.shown === null) return refused("invalid", HEAD_MOVED)
  const ref = refOf(kept.pull)
  const found = await fresh(client(tend), ref)
  if (found.kind !== "found") return refusing(found)
  if (kept.pull.shown !== found.facts.head) return refused("invalid", HEAD_MOVED)
  return answered(await review(tend, ref, "comment", `${VERDICT_LINE[input.verdict]}\n\n${input.words}`, [], kept.pull.shown))
}

export const startReviewer = defineTool({
  says: "Starts a Reviewer in your garden on a pull request: it reads the pull request as the work it reviews, and its review is posted on GitHub as its own.",
  input: PR,
  onlyReads: false,
  call: async (tend, input) => {
    const head = whoOf(tend)
    if (head === null) return NOT_A_TENDY
    const mine = await gardenRepository(tend)
    if (!isMine(mine)) return mine
    const asked = `${input.owner}/${input.repo}`
    if (asked.toLowerCase() !== mine.name.toLowerCase()) return refused("denied", notThisGarden(asked, mine.name))
    const started = await tend.startHanded("reviewer", REVIEW_BRIEF, ["reviewer"])
    const reviewer = valueOf(started, "started", text)
    if (reviewer.kind !== "value") return started
    const kept = await tend.store.put(keyOf(head, reviewer.value as TendyId), { ...refOfInput(input), shown: null })
    return kept.kind === "written" ? started : refused("unreachable", `the Reviewer ${reviewer.value} started, but which pull request it reviews was not kept: end it and start it again`)
  },
})

const notHanded = (ref: PrRef): string =>
  `nobody handed you ${named(ref)} to review on GitHub and no words of the person's came with this call, so nothing is posted: answer work handed to you to review with review.post; pr.review writes on GitHub for everyone, on a pull request pr.startReviewer handed you or one the person asked you to review there`

const handedHere = async (tend: Tend, ref: PrRef): Promise<boolean> => {
  const me = whoOf(tend)
  if (me === null) return false
  const keys = (await tend.store.keys()).filter((key) => key.startsWith("reviewing/") && key.endsWith(`/${me}`))
  const kept = await Promise.all(keys.map(async (key) => decodeWith(pulled, await tend.store.get(key))))
  return kept.some((one) => one.kind === "decoded" && sameRef(refOf(one.value), ref))
}

const mayReview = async (tend: Tend, ref: PrRef): Promise<boolean> => sourceOf(tend) !== null || tend.madeBy.kind === "handed" || (await handedHere(tend, ref))

export const reviewOnGitHub = async (tend: Tend, ref: PrRef, verdict: GitHubVerdict, body: string | null, comments: readonly LineComment[], commit: string): Promise<Wrote> => {
  const unfit = inputRefusal(verdict, body, comments)
  if (unfit !== null) return unfit
  if (!(await mayReview(tend, ref))) return { kind: "refused", refusing: "denied", why: notHanded(ref) }
  const found = await fresh(client(tend), ref)
  if (found.kind !== "found") return found
  if (found.facts.head !== commit) return invalid(`${named(ref)}'s head is ${short(found.facts.head)} now, not ${short(commit)} that you read, so this review is not posted: read it again with pr.view and pr.diff, then review the head you read`)
  return review(tend, ref, verdict, body, comments, commit)
}

export const endReviewing = async (tend: Tend, tendy: TendyId): Promise<void> => {
  const spent = (await tend.store.keys()).filter((key) => {
    const [kind, head, reviewer] = key.split("/")
    return kind === "reviewing" && (head === tendy || reviewer === tendy)
  })
  await Promise.all(spent.map((key) => tend.store.remove(key)))
}

export const reviewerPart = {
  tools: {},
  fills: { "review.work": fill(work, async (tend, _input, owner) => workOf(tend, owner)), "review.post": fill(post, postOf) },
  listens: [],
  skills: [],
  owes: "review.post",
}
