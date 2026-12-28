import {
  decodeWith,
  filledSince,
  list,
  nullable,
  struct,
  text,
  whole,
  words,
  type Json,
  type Tend,
} from "tend";

import { isAboutCheck } from "./agreement";
import type { PrRef } from "./reads";

const QUESTIONS = ["yes", "merge", "lands"] as const;

/** What the question on a card depends on. One that depends on anything else now is another card. */
export type Card = {
  readonly asks: (typeof QUESTIONS)[number];
  /** The commit it is about, or null where any commit leaves the question as it is. */
  readonly head: string | null;
  /** What an answer is about, in the words a yes is kept in. */
  readonly covers: readonly string[];
  /** What it says of the change, or null where it explains none, as no card of an earlier version did. */
  readonly explained: string | null;
};

// Raised when an answer on a card comes to call another tool, so a card from before is asked anew at the next look.
const ANSWERS = 3;

const cardCodec = filledSince(
  { explained: null },
  struct<Card & { readonly answers: number }>({
    answers: whole,
    asks: words<Card["asks"]>(QUESTIONS),
    head: nullable(text),
    covers: list(text),
    explained: nullable(text),
  }),
);

/** What the key of every card about a change starts with, and all of the key an earlier version gave one. */
export const yesKey = (ref: PrRef): string =>
  `yes:${ref.owner}/${ref.repo}#${ref.number}`;

const written = ({ asks, head, covers, explained }: Card): string =>
  JSON.stringify({
    answers: ANSWERS,
    asks,
    head,
    covers,
    ...(explained === null ? {} : { explained }),
  });

export const cardKey = (ref: PrRef, card: Card): string =>
  `${yesKey(ref)}:${written(card)}`;

// Null for a card of an earlier version, which is never the same as one of now.
const readCard = (said: string): Card | null => {
  try {
    const read = decodeWith(cardCodec, JSON.parse(said) as Json);
    return read.kind === "decoded" && read.value.answers === ANSWERS
      ? read.value
      : null;
  } catch {
    return null;
  }
};

export const isSame = (open: Card | null, now: Card): boolean =>
  open !== null && written(open) === written(now);

/** How a card that nobody explained is known. */
export const NOBODY = "nobody";

/** Whether an open card asks what is asked now, also where it explains nothing yet, but for checks that may be running again, as they are not red now. */
export const isSameButRunning = (open: Card | null, now: Card): boolean =>
  open !== null &&
  isSame(
    {
      ...open,
      explained:
        open.explained === null || open.explained === NOBODY
          ? now.explained
          : open.explained,
      covers: open.covers.filter(
        (one) => !isAboutCheck({ covers: one }) || now.covers.includes(one),
      ),
    },
    now,
  );

/** The cards open about a change. GitHub reads a repository's name in any case, so two gardens may write it differently. */
export const openCards = (tend: Tend, ref: PrRef) => {
  const read = tend.asksOpen();
  const about = yesKey(ref).toLowerCase();
  return (read.kind === "asks" ? read.asks : []).flatMap(
    ({ ask, from, key }) =>
      `${key.toLowerCase()}:`.startsWith(`${about}:`)
        ? [{ ask, from, card: readCard(key.slice(about.length + 1)) }]
        : [],
  );
};

/** The pull requests of a repository a card is open about. */
export const askedNumbers = (
  tend: Tend,
  { owner, repo }: Pick<PrRef, "owner" | "repo">,
): readonly number[] => {
  const read = tend.asksOpen();
  const prefix = `yes:${owner}/${repo}#`.toLowerCase();
  return read.kind === "asks"
    ? read.asks.flatMap(({ key }) =>
        key.toLowerCase().startsWith(prefix)
          ? [Number.parseInt(key.slice(prefix.length), 10)]
          : [],
      )
    : [];
};
