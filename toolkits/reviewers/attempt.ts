import { filledSince, list, nullable, struct, text, whole, words } from "tend";
import type { Posted } from "./board";
import { VERDICTS, type Verdict } from "./findings";
import type { At } from "./guardians";
import type { Memory } from "./memory";

export type Attempt = At & {
  readonly id: string | null;
  readonly started: number | null;
  readonly by: Posted["by"] | null;
  readonly verdict: Verdict | null;
  readonly reviewer: string | null;
  readonly memory: Memory | null;
};

const verdict = nullable(words<Verdict>(VERDICTS));
const by = nullable(words<Posted["by"]>(["reviewer", "person"]));

export const attempt = filledSince(
  {
    id: null,
    started: null,
    by: null,
    verdict: null,
    reviewer: null,
    memory: null,
  },
  struct<Attempt>({
    head: text,
    round: whole,
    id: nullable(text),
    started: nullable(whole),
    by,
    verdict,
    reviewer: nullable(text),
    memory: nullable(
      struct<Memory>({ about: text, words: text, paths: list(text) }),
    ),
  }),
);

export type AttemptKey = At & { readonly id: string };
export const matchesAttempt = (
  one: Attempt | null,
  expected: AttemptKey,
): one is Attempt & AttemptKey =>
  one !== null &&
  one.id !== null &&
  one.id === expected.id &&
  one.head === expected.head &&
  one.round === expected.round;

export const activeAttempts = new Set<string>();

const decisions = ["accepted", "refused", "posted", "retry"] as const;
export type Submission = AttemptKey & {
  readonly verdict: Attempt["verdict"];
  readonly by: Attempt["by"];
  readonly decision: (typeof decisions)[number];
  readonly at: number;
};

export const submission = struct<Submission>({
  id: text,
  head: text,
  round: whole,
  verdict,
  by,
  decision: words(decisions),
  at: whole,
});

export const submissionOf = (
  { id, head, round, verdict, by }: Attempt & AttemptKey,
  decision: Submission["decision"],
  at: number,
): Submission => ({ id, head, round, verdict, by, decision, at });
