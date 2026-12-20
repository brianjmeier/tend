import { doneAll, refused, type Answer } from "tend";

import type { PrRef, Refused } from "../reads";
import type { Wrote } from "../send";

export const PR = {
  owner: "string",
  repo: "string",
  number: "number",
} as const;

export const refusing = (answer: Refused): Answer =>
  refused(answer.refusing, answer.why);

export const answered = (wrote: Wrote): Answer =>
  wrote.kind === "done" ? doneAll(wrote.done) : refusing(wrote);

export const refOf = (input: PrRef): PrRef => ({
  owner: input.owner,
  repo: input.repo,
  number: input.number,
});
