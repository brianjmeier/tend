import { doneAll, refused, type Answer, type Tend } from "tend"

import { client } from "../../github/client"
import { readRecord, type PrRecord } from "../record"
import { fresh, type Found, type PrRef, type Refused } from "../reads"
import { rulingsOf, type Rulings } from "../rulings"
import type { Wrote } from "../send"

export const PR = { owner: "string", repo: "string", number: "number" } as const

export const refusing = (answer: Refused): Answer => refused(answer.refusing, answer.why)

export const answered = (wrote: Wrote): Answer => (wrote.kind === "done" ? doneAll(wrote.done) : refusing(wrote))

export const refOf = (input: PrRef): PrRef => ({ owner: input.owner, repo: input.repo, number: input.number })

export const judged = async (tend: Tend, ref: { readonly owner: string; readonly repo: string; readonly number: number }, judge: (found: Extract<Found, { readonly kind: "found" }>, rulings: Rulings, record: PrRecord) => Answer): Promise<Answer> => {
  const read = rulingsOf(tend)
  if (read.kind === "refused") return { kind: "refused", refusal: read.refusal }
  const kept = await readRecord(tend, ref)
  if (kept.kind === "refused") return refusing(kept)
  const found = await fresh(client(tend), ref)
  return found.kind === "found" ? judge(found, read.rulings, kept.record) : refusing(found)
}
