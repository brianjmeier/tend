import {
  decodeWith,
  list,
  nullable,
  struct,
  whole,
  type Json,
  type Tend,
} from "tend";

import type { PrFacts } from "../github/facts";
import { decodeAgreement, isAgreedIn, type Agreement } from "./agreement";
import { explainedKey, pictureKey } from "./explained";
import { carriedWrite } from "./old-trains";
import type { PrRef } from "./reads";

/** What is agreed is kept for a branch, which one pull request after another may have. */
type OnBranch = {
  /** Those Tend saw merge. */
  readonly merged: readonly number[];
  /** The one our Reviewer was last asked about, as a review is kept without its time. */
  readonly reviewed: number | null;
};

const onBranch = struct<OnBranch>({
  merged: list(whole),
  reviewed: nullable(whole),
});

const NONE: OnBranch = { merged: [], reviewed: null };

const AGREED_FOR = "agreed-for:";

const keyFor = (agreement: string): string => `${AGREED_FOR}${agreement}`;

const noteOf = (kept: Json | null): OnBranch => {
  const read = decodeWith(onBranch, kept);
  return read.kind === "decoded" ? read.value : NONE;
};

export const reviewedFor = async (
  tend: Pick<Tend, "store">,
  agreement: string,
  number: number,
): Promise<void> => {
  await tend.store.update(keyFor(agreement), (now) => ({
    ...noteOf(now),
    reviewed: number,
  }));
};

/** Whether the change our Reviewer was last asked about on some branch is this one. */
export const isReviewedFor = async (
  tend: Pick<Tend, "store">,
  ref: PrRef,
): Promise<boolean> => {
  const keys = (await tend.store.keys()).filter(
    (key) =>
      key.startsWith(AGREED_FOR) &&
      isAgreedIn(key.slice(AGREED_FOR.length), ref),
  );
  const notes = await Promise.all(keys.map((key) => tend.store.get(key)));
  return notes.some((note) => noteOf(note).reviewed === ref.number);
};

type Merged = Pick<PrFacts, "head" | "endedAt">;

// A proof of the commit that merged is that one's, whatever this clock says beside GitHub's.
const wentOnAfter = (
  { terms, shown }: Agreement,
  { head, endedAt }: Merged,
): boolean => {
  const merged = Date.parse(endedAt ?? "");
  return (
    (terms !== null && terms.at > merged) ||
    shown.some((one) => one.at > merged && one.head !== head)
  );
};

/** Ends what was agreed for a pull request once Tend sees it merged, and leaves what was agreed, proved or reviewed since for the next. */
export const endAgreedFor = async (
  tend: Pick<Tend, "store">,
  agreement: string,
  number: number,
  facts: Merged,
): Promise<void> => {
  const key = keyFor(agreement);
  await carriedWrite(tend, (store) => {
    const { merged, reviewed } = noteOf(store.get(key));
    if (merged.includes(number)) return new Map<string, Json | null>();
    const now = { merged: [...merged, number], reviewed };
    const read = decodeAgreement(agreement, store.get(agreement));
    const isNext =
      (reviewed !== null && !now.merged.includes(reviewed)) ||
      (read.kind === "kept" && wentOnAfter(read.agreement, facts));
    return new Map<string, Json | null>([
      [key, now],
      ...(isNext
        ? []
        : [
            [agreement, null] as const,
            [explainedKey(agreement), null] as const,
            [pictureKey(agreement), null] as const,
          ]),
    ]);
  });
};
