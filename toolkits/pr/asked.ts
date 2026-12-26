import { decodeWith, isRecord, list, struct, text, type Json } from "tend";

import { dismissedByPerson, loginKey, type PrFacts } from "../github/facts";
import type { PrRef } from "./reads";
import { keyOf } from "./record";
import { wasChangeRequest } from "./outvoted";
import { sameReviewer } from "./reviewers";

type AskedOne = { readonly login: string; readonly reviews: readonly string[] };

export type Asked = {
  readonly asked: readonly AskedOne[];
  readonly refused: readonly string[];
};

const asked = struct<Asked>({
  asked: list(struct<AskedOne>({ login: text, reviews: list(text) })),
  refused: list(text),
});

export const NONE: Asked = { asked: [], refused: [] };

export const askedKey = (pull: PrRef): string => `asking:${keyOf(pull)}`;

export const heldKey = (pull: PrRef): string => `after-bot:${keyOf(pull)}`;

export const heldOf = (kept: Json | null): readonly string[] => {
  const read = decodeWith(list(text), kept);
  return read.kind === "decoded" ? read.value : [];
};

export const askedOf = (kept: Json | null): Asked => {
  const read = decodeWith(
    asked,
    isRecord(kept)
      ? { asked: kept["asked"] ?? null, refused: kept["refused"] ?? null }
      : kept,
  );
  return read.kind === "decoded" ? read.value : NONE;
};

export const among = (logins: readonly string[], login: string): boolean =>
  logins.some((one) => sameReviewer(one, login));

const askedAgain = (facts: PrFacts, before: AskedOne): boolean =>
  !before.login.includes("/") &&
  facts.reviews.some(
    (review) =>
      review.by !== null &&
      sameReviewer(review.by.login, before.login) &&
      review.head !== facts.head &&
      !before.reviews.includes(review.id),
  );

const dueFor = (facts: PrFacts, record: Asked, login: string): boolean => {
  const before =
    record.asked.find((one) => sameReviewer(one.login, login)) ?? null;
  return before === null || askedAgain(facts, before);
};

export const staleOf = (facts: PrFacts): readonly string[] => {
  const current = new Set([loginKey(facts.author.login)]);
  const older = new Map<string, string>();
  for (const review of facts.reviews) {
    if (review.by === null || review.by.bot) continue;
    const key = loginKey(review.by.login);
    if (review.head === facts.head) current.add(key);
    // Dismissing an objection retires the older requests. A dismissed
    // approval still needs a fresh review when the head moves.
    if (
      review.state === "DISMISSED" &&
      wasChangeRequest(facts, review) &&
      dismissedByPerson(facts, review.id)
    )
      older.delete(key);
    else older.set(key, review.by.login);
  }
  return [...older].flatMap(([key, login]) =>
    current.has(key) ? [] : [login],
  );
};

export const dueOf = (facts: PrFacts, record: Asked): readonly string[] =>
  staleOf(facts).filter(
    (login) =>
      !among([...facts.requestedReviewers, ...record.refused], login) &&
      dueFor(facts, record, login),
  );
