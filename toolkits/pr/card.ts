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

export type Card = {
  readonly asks: (typeof QUESTIONS)[number];
  readonly head: string | null;
  readonly covers: readonly string[];
  readonly shows: {
    readonly explained: string | null;
    readonly evidence: string;
    readonly checks: string;
  } | null;
};

const answersFor = (asks: Card["asks"]): number => (asks === "merge" ? 4 : 3);

const cardCodec = filledSince(
  { shows: null },
  struct<Card & { readonly answers: number }>({
    answers: whole,
    asks: words<Card["asks"]>(QUESTIONS),
    head: nullable(text),
    covers: list(text),
    shows: nullable(
      struct<NonNullable<Card["shows"]>>({
        explained: nullable(text),
        evidence: text,
        checks: text,
      }),
    ),
  }),
);

export const yesKey = (ref: PrRef): string =>
  `yes:${ref.owner}/${ref.repo}#${ref.number}`;

export const cardRevision = ({ asks, head, covers, shows }: Card): string =>
  JSON.stringify({
    answers: answersFor(asks),
    asks,
    head,
    covers,
    ...(shows === null ? {} : { shows }),
  });

export const cardKey = (ref: PrRef, card: Card): string =>
  `${yesKey(ref)}:${cardRevision(card)}`;

const readCard = (said: string): Card | null => {
  try {
    const read = decodeWith(cardCodec, JSON.parse(said) as Json);
    return read.kind === "decoded" &&
      read.value.answers === answersFor(read.value.asks)
      ? read.value
      : null;
  } catch {
    return null;
  }
};

export const isSame = (open: Card | null, now: Card): boolean =>
  open !== null && cardRevision(open) === cardRevision(now);

export const NOBODY = "nobody";

export const isSameButRunning = (open: Card | null, now: Card): boolean =>
  open !== null &&
  isSame(
    {
      ...open,
      shows:
        open.shows === null
          ? now.shows
          : {
              ...open.shows,
              checks: now.shows?.checks ?? open.shows.checks,
              explained:
                open.shows.explained === NOBODY
                  ? (now.shows?.explained ?? null)
                  : open.shows.explained,
            },
      covers: open.covers.filter(
        (one) => !isAboutCheck({ covers: one }) || now.covers.includes(one),
      ),
    },
    now,
  );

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
