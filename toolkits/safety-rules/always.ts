import {
  doneAll,
  readsAsPattern,
  refused,
  type Answer,
  type Gated,
  type Json,
} from "tend";

import { isFields, type Decision } from "./decisions";
import { subjectOf, type Answered } from "./rules";

export const PERSON_ONLY =
  "safety-rules.alwaysAllow is the person's Always allow on an ask about a refused call";

export const FREE_TEXT =
  "This call's input holds free text, so Always allow would only match that exact text and keep it in Settings. Allow it once instead.";

export const READS_AS_PATTERN =
  "This call's words would read as a pattern (*, {cwd} or ~/), so Always allow would let through more than this call. Allow it once, or add the decision you mean in Settings › Safety and permissions.";

export const noDecisionWords = (reason: string): string =>
  `A decision cannot let this exact call through (${reason}), so nothing was kept. Allow it once instead.`;

const holdsFreeText = (value: Json): boolean => {
  if (typeof value === "string") return /\s/.test(value);
  if (Array.isArray(value)) return value.some(holdsFreeText);
  return isFields(value) && Object.values(value).some(holdsFreeText);
};

export const alwaysAnswer = async (
  gated: Gated,
  home: string,
  judged: (decision: Decision) => Promise<Answered>,
): Promise<Answer> => {
  if (gated.kind === "tool" && holdsFreeText(gated.input))
    return refused("invalid", FREE_TEXT);
  const subject = subjectOf(gated, home);
  if (subject === null)
    return refused(
      "invalid",
      noDecisionWords("what it touches cannot be read"),
    );
  if (readsAsPattern(subject.subject))
    return refused("invalid", READS_AS_PATTERN);
  const decision: Decision = {
    says: `Always allow ${subject.subject}, as the person answered when Safety refused it`,
    grants: { kind: "allow", on: subject.on, pattern: subject.subject },
    role: null,
    until: { kind: "never" },
  };
  const verdict = await judged(decision);
  if (verdict.kind === "review")
    return refused("invalid", noDecisionWords(verdict.reason));
  if (verdict.ruling.kind !== "allow")
    return refused("invalid", noDecisionWords(verdict.ruling.reason));
  return doneAll({ decision: decision as unknown as Json });
};
