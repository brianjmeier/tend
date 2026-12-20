import { decodeWith, isRecord, list, struct, text, type Json } from "tend";

import type { PrFacts } from "../github/facts";
import type { PrRef } from "./reads";
import { keyOf } from "./record";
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

const staleReviewers = (facts: PrFacts): readonly string[] =>
  facts.reviews
    .flatMap((review) =>
      review.by === null || review.by.bot || review.head === facts.head
        ? []
        : [review.by.login],
    )
    .filter(
      (login, at, all) =>
        all.findIndex((one) => sameReviewer(one, login)) === at,
    );

export const staleOf = (facts: PrFacts): readonly string[] => {
  const reviewed = facts.reviews.flatMap((review) =>
    review.head === facts.head && review.by !== null ? [review.by.login] : [],
  );
  return staleReviewers(facts).filter(
    (login) => !among([facts.author.login, ...reviewed], login),
  );
};

export const dueOf = (facts: PrFacts, record: Asked): readonly string[] =>
  staleOf(facts).filter(
    (login) =>
      !among([...facts.requestedReviewers, ...record.refused], login) &&
      dueFor(facts, record, login),
  );
