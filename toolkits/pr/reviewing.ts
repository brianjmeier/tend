import { decodeWith, defineTool, doneAll, fill, nullable, refused, struct, text, valueOf, whole, type Answer, type Tend, type TendyId } from "tend"

import { client } from "../github/client"
import { post, work, type Verdict } from "../review/index"
import { diff, fresh } from "./reads"
import { review } from "./review"
import { answered, PR, refOf as refOfInput, refusing } from "./tools/answers"
import type { PrRef } from "./reads"

export const REVIEW_BRIEF = "Review the pull request you are handed. Read it with `review.work`, and post your review with `review.post`."

export const HEAD_MOVED = "the pull request's head moved since you read it, or you have not read it, so this review is not posted: read it with `review.work`, then post your review of it with `review.post`"

const ON_GITHUB: { readonly [V in Verdict]: "approve" | "request-changes" } = { approve: "approve", "ask for changes": "request-changes" }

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
  return answered(await review(tend, ref, ON_GITHUB[input.verdict], input.words, []))
}

export const startReviewer = defineTool({
  says: "Starts a Reviewer in your garden on a pull request: it reads the pull request as the work it reviews, and its review is posted on GitHub as its own.",
  input: PR,
  onlyReads: false,
  call: async (tend, input) => {
    const head = whoOf(tend)
    if (head === null) return NOT_A_TENDY
    const started = await tend.startHanded("reviewer", REVIEW_BRIEF, ["reviewer"])
    const reviewer = valueOf(started, "started", text)
    if (reviewer.kind !== "value") return started
    const kept = await tend.store.put(keyOf(head, reviewer.value as TendyId), { ...refOfInput(input), shown: null })
    return kept.kind === "written" ? started : refused("unreachable", `the Reviewer ${reviewer.value} started, but which pull request it reviews was not kept: end it and start it again`)
  },
})

export const reviewerPart = {
  tools: {},
  fills: { "review.work": fill(work, async (tend, _input, owner) => workOf(tend, owner)), "review.post": fill(post, postOf) },
  listens: [],
  skills: [],
  owes: "review.post",
}
