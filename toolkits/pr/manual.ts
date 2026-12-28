import {
  decodeWith,
  list,
  struct,
  whole,
  type Json,
  type OfferedCall,
  type Tend,
} from "tend";

import { MANUAL, type Agreement, type Manual } from "./agreement";
import {
  draftKey,
  draftMark,
  keptTaker,
  manualKey,
  type Taker,
} from "./drafts";
import type { PrRef } from "./reads";

export const manualOf = (
  agreement: Agreement,
  taker: Taker | null,
): Manual | null => {
  if (agreement.terms === null) return { ...MANUAL, why: "unagreed" };
  if (agreement.pressed !== null) return { ...MANUAL, why: "taken" };
  if (taker === null) return null;
  return { ...MANUAL, why: taker === "person" ? "taken" : "unknown" };
};

export const manualNow = async (
  tend: Pick<Tend, "store">,
  ref: PrRef,
  agreement: Agreement,
): Promise<Manual | null> =>
  manualOf(
    agreement,
    keptTaker(await tend.store.get(manualKey(ref))) ??
      (draftMark(await tend.store.get(draftKey(ref)))?.by === "person"
        ? "person"
        : null),
  );

/** The press on one change that gives it to Tend, also where the person took it over. */
export const giveToTend = ({ owner, repo, number }: PrRef): OfferedCall => ({
  tool: "pr.whoLands",
  input: { owner, repo, numbers: [number], who: "tend", takenToo: true },
});

type Repository = Pick<PrRef, "owner" | "repo">;

/** Where the numbers on the card that lists a repository's manual changes are kept, which is also its key. */
export const listKey = ({ owner, repo }: Repository): string =>
  `manual-list:${owner}/${repo}`.toLowerCase();

export type OnList = {
  readonly unagreed: readonly number[];
  readonly unknown: readonly number[];
};

const onList = struct<OnList>({ unagreed: list(whole), unknown: list(whole) });

export const onListOf = (kept: Json | null): OnList | null => {
  const read = decodeWith(onList, kept);
  return read.kind === "decoded" ? read.value : null;
};

export const listCards = (tend: Pick<Tend, "asksOpen">, repo: Repository) => {
  const read = tend.asksOpen();
  return read.kind === "asks"
    ? read.asks.filter((one) => one.key === listKey(repo))
    : [];
};

/** Whether the open card that lists manual changes asks about this one. */
export const isListed = async (
  tend: Pick<Tend, "asksOpen" | "store">,
  ref: PrRef,
): Promise<boolean> => {
  if (listCards(tend, ref).length === 0) return false;
  const on = onListOf(await tend.store.get(listKey(ref)));
  return on !== null && [...on.unagreed, ...on.unknown].includes(ref.number);
};
