import type { Tend } from "tend"

import { client } from "../github/client"
import type { PrRef } from "./reads"
import { drawSeed, goodbyeOf, retire, standingOf } from "./progress"
import { blank, BODY_LIMIT, clipped, invalid, pullPath, sentOnce, wrote, wroteRefusal, urlOf, type Wrote } from "./send"

export const VERDICTS = ["approve", "comment", "request-changes"] as const

export type Verdict = (typeof VERDICTS)[number]

const EVENT: { readonly [V in Verdict]: string } = { approve: "APPROVE", comment: "COMMENT", "request-changes": "REQUEST_CHANGES" }

export type LineComment = { readonly path: string; readonly line: number; readonly body: string }

const said = (body: string | null, goodbye: string): string => {
  const room = BODY_LIMIT - [...goodbye].length - 2
  return body === null || blank(body) ? goodbye : `${clipped(body, room)}\n\n${goodbye}`
}

export const inputRefusal = (verdict: Verdict, body: string | null, comments: readonly LineComment[]): Wrote | null => {
  if (comments.some((one) => !Number.isInteger(one.line) || one.line < 1)) return invalid("each line comment's line is a whole number from 1, on the new side of the diff")
  if (comments.some((one) => blank(one.path) || blank(one.body))) return invalid("each line comment needs its file's path and a body")
  if (verdict !== "approve" && (body === null || blank(body)) && comments.length === 0) return invalid(`a ${verdict} review needs a body or line comments saying what to change`)
  return null
}

export const review = async (tend: Tend, ref: PrRef, verdict: Verdict, body: string | null, comments: readonly LineComment[], commit: string | null): Promise<Wrote> => {
  const unfit = inputRefusal(verdict, body, comments)
  if (unfit !== null) return unfit
  const standing = await standingOf(tend, ref)
  if (standing.kind === "refused") return standing
  const github = client(tend)
  const posted = {
    event: EVENT[verdict],
    body: said(body, goodbyeOf(standing.progress?.seed ?? drawSeed(tend.world))),
    comments: comments.map((one) => ({ path: one.path, line: one.line, body: clipped(one.body, BODY_LIMIT) })),
    ...(commit === null ? {} : { commit_id: commit }),
  }
  const sent = await sentOnce(tend, github, (within) => within.rest("POST", `${pullPath(ref)}/reviews`, posted))
  if (sent.kind === "fault") return wroteRefusal(sent.fault, ref, "the review")
  const progress = await retire(tend, github, ref, standing.by, standing.progress)
  return wrote({ reviewed: verdict, url: urlOf(sent.value), progress })
}
