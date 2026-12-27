/// <reference lib="esnext.temporal" />
import { isRecord, type Tend } from "tend";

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
  postedOf,
  type Wrote,
} from "./send";

export const VERDICTS = ["approve", "comment", "request-changes"] as const;

export type Verdict = (typeof VERDICTS)[number];

const EVENT: { readonly [V in Verdict]: string } = {
  approve: "APPROVE",
  comment: "COMMENT",
  "request-changes": "REQUEST_CHANGES",
};

const SUBMITTED: Record<Verdict, string> = {
  approve: "APPROVED",
  comment: "COMMENTED",
  "request-changes": "CHANGES_REQUESTED",
};

// Require a complete, zoned timestamp. Date.parse can silently carry a
// nonexistent day into the next month and accepts local dates.
const SUBMITTED_AT =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:[0-5]\d(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i;
const submittedAt = (value: unknown): boolean => {
  if (typeof value !== "string" || !SUBMITTED_AT.test(value)) return false;
  try {
    Temporal.Instant.from(value);
    return true;
  } catch {
    return false;
  }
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
  // A draft can also have an ID. Require the submitted verdict in the
  // direct response before recording success or retiring progress.
  const receipt = postedOf(sent.value);
  const reply = sent.value;
  if (
    !receipt ||
    receipt.id <= 0 ||
    !Number.isSafeInteger(receipt.id) ||
    !isRecord(reply) ||
    reply.state !== SUBMITTED[verdict] ||
    ("commit_id" in reply && reply.commit_id !== commit) ||
    ("submitted_at" in reply && !submittedAt(reply.submitted_at))
  )
    return {
      kind: "refused",
      missingPull: false,
      refusing: "unreachable",
      why: "GitHub did not confirm the submitted review. Check the pull request before trying again.",
    };
  const progress = await retire(
    tend,
    github,
    ref,
    standing.by,
    standing.progress,
  );
  return wrote({ reviewed: verdict, url: receipt.url, progress });
};
