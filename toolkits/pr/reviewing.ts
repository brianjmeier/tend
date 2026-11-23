import { decodeWith, defineTool, doneAll, fill, refused, struct, text, valueOf, whole, type Answer, type Tend, type TendyId } from "tend"

import { client } from "../github/client"
import { post, work, type Verdict } from "../review/index"
import { diff, fresh } from "./reads"
import { review } from "./review"
import { answered, PR, refOf, refusing } from "./tools/answers"
import type { PrRef } from "./reads"

export const REVIEW_BRIEF = "Review the pull request you are handed. Read it with `review.work`, and post your review with `review.post`."

const ON_GITHUB: { readonly [V in Verdict]: "approve" | "request-changes" } = { approve: "approve", "ask for changes": "request-changes" }

const pulled = struct<PrRef>({ owner: text, repo: text, number: whole })

const NOT_A_TENDY = refused("denied", "a review of a pull request is handed by a Tendy's call to pr.startReviewer")

const whoOf = (tend: Tend): TendyId | null => (tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : null)

const keyOf = (head: TendyId, reviewer: TendyId): string => `reviewing/${head}/${reviewer}`

const handedPull = async (tend: Tend, owner: Tend): Promise<PrRef | Answer> => {
  const reviewer = whoOf(tend)
  const head = whoOf(owner)
  if (reviewer === null || head === null) return NOT_A_TENDY
  const kept = decodeWith(pulled, await owner.store.get(keyOf(head, reviewer)))
  return kept.kind === "decoded" ? kept.value : refused("gone", "no pull request is handed to you to review")
}

const isPull = (found: PrRef | Answer): found is PrRef => "number" in found

const workOf = async (tend: Tend, owner: Tend): Promise<Answer> => {
  const ref = await handedPull(tend, owner)
  if (!isPull(ref)) return ref
  const found = await fresh(client(tend), ref)
  if (found.kind !== "found") return refusing(found)
  const read = await diff(tend, ref, 1)
  if (read.kind !== "found") return refusing(read)
  return doneAll({ pull: ref, facts: found.facts, diff: { page: read.page, pages: read.pages, files: read.files, remaining: read.remaining, next: read.next, cut: read.cut } })
}

const postOf = async (tend: Tend, input: { readonly verdict: Verdict; readonly words: string }, owner: Tend): Promise<Answer> => {
  const ref = await handedPull(tend, owner)
  return isPull(ref) ? answered(await review(tend, ref, ON_GITHUB[input.verdict], input.words, [])) : ref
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
    const kept = await tend.store.put(keyOf(head, reviewer.value as TendyId), refOf(input))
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
