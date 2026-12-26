import type { Tend } from "tend";

import type { Client } from "../github/client";
import type { PrRef, Refused } from "./reads";
import {
  goodbyeOf,
  ownWords,
  reviewOpening,
  type Stance,
} from "../garden/voice";
import { drawSeed, retire, standingOf } from "./progress";
import { invalid } from "./reads";
import {
  blank,
  BODY_LIMIT,
  clipped,
  pullPath,
  sentOnce,
  wrote,
  answeredRefusal,
  denied,
  wroteRefusal,
  urlOf,
  type Wrote,
} from "./send";

export const VERDICTS = ["approve", "comment", "request-changes"] as const;

export type Verdict = (typeof VERDICTS)[number];

const EVENT: { readonly [V in Verdict]: string } = {
  approve: "APPROVE",
  comment: "COMMENT",
  "request-changes": "REQUEST_CHANGES",
};

export type LineComment = {
  readonly path: string;
  readonly line: number;
  readonly body: string;
};

const said = (
  opening: string,
  body: string | null,
  goodbye: string,
): string => {
  const room = BODY_LIMIT - [...opening].length - [...goodbye].length - 4;
  const own = body === null ? "" : ownWords(body);
  const words = blank(own) ? [] : [clipped(own, room)];
  return [opening, ...words, goodbye].join("\n\n");
};

export const inputRefusal = (
  verdict: Verdict,
  body: string | null,
  comments: readonly LineComment[],
): Wrote | null => {
  if (comments.some((one) => !Number.isInteger(one.line) || one.line < 1))
    return invalid(
      "each line comment's line is a whole number from 1, on the new side of the diff",
    );
  if (comments.some((one) => blank(one.path) || blank(one.body)))
    return invalid("each line comment needs its file's path and a body");
  if (
    verdict !== "approve" &&
    (body === null || blank(ownWords(body))) &&
    comments.length === 0
  )
    return invalid(
      `a ${verdict} review needs a body or line comments saying what to change`,
    );
  return null;
};

// A failed prerequisite positively rules out dispatch. A timeout from
// the write itself has no such guarantee.
export const REVIEW_UNCHECKED =
  "Review not submitted. A required check failed. ";

export const beforeReview = (failure: Refused): Refused =>
  failure.refusing === "unreachable"
    ? denied(REVIEW_UNCHECKED + failure.why)
    : failure;

export const review = async (
  tend: Tend,
  github: Client,
  ref: PrRef,
  verdict: Verdict,
  stance: Stance,
  body: string | null,
  comments: readonly LineComment[],
  commit: string,
): Promise<Wrote> => {
  const unfit = inputRefusal(verdict, body, comments);
  if (unfit !== null) return unfit;
  const standing = await standingOf(tend, ref);
  if (standing.kind === "refused") return beforeReview(standing);
  const posted = {
    event: EVENT[verdict],
    body: said(
      reviewOpening(stance, commit),
      body,
      goodbyeOf(standing.progress?.seed ?? drawSeed(tend.world)),
    ),
    comments: comments.map((one) => ({
      path: one.path,
      line: one.line,
      body: clipped(one.body, BODY_LIMIT),
    })),
    commit_id: commit,
  };
  const sent = await sentOnce(tend, github, (within) =>
    within.rest("POST", `${pullPath(ref)}/reviews`, posted),
  );
  if (sent.kind === "fault")
    return sent.fault.kind === "status" && sent.fault.status === 422
      ? answeredRefusal(sent.fault, ref, "the review")
      : wroteRefusal(sent.fault, ref, "the review");
  const progress = await retire(
    tend,
    github,
    ref,
    standing.by,
    standing.progress,
  );
  return wrote({ reviewed: verdict, url: urlOf(sent.value), progress });
};
