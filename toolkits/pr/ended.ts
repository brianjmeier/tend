import type { Json, Tend } from "tend";

import type { PrFacts } from "../github/facts";
import { agreementKey, changeOf, decodeAgreement } from "./agreement";
import { awaitedKey } from "./checks";
import {
  draftKey,
  manualKey,
  returnedKey,
  seenKey,
  verifiedKey,
} from "./drafts";
import { spottedKey } from "./hazards";
import type { PrRef } from "./reads";
import type { Tending } from "./record";
import { finishWord } from "./word-status";
import { closeCards, MERGED, notMergedKey } from "./yes";

type Change = Pick<PrFacts, "state" | "fork" | "headRef" | "endedAt">;

// An agreement is kept for the branch, so one agreed after this change merged is the next change's.
const forgetAgreement = async (
  tend: Tend,
  key: string,
  { endedAt }: Change,
): Promise<void> => {
  await tend.store.update(key, (now): Json | null => {
    const read = decodeAgreement(key, now);
    return read.kind === "kept" &&
      read.agreement.terms !== null &&
      endedAt !== null &&
      read.agreement.terms.at > Date.parse(endedAt)
      ? now
      : null;
  });
};

/** Ends what Tend keeps about a change, wherever it is seen to have ended. A closed one may be opened again, so what was agreed for it stays. */
export const changeEnded = async (
  tend: Tend,
  ref: PrRef,
  tending: Tending | null,
  facts: Change,
): Promise<void> => {
  if (facts.state === "open") return;
  if (facts.state === "merged") {
    const change = changeOf(ref, facts);
    await forgetAgreement(tend, agreementKey(change), facts);
    for (const key of [
      spottedKey(change),
      draftKey(ref),
      seenKey(ref),
      manualKey(ref),
      notMergedKey(ref),
      awaitedKey(ref),
      verifiedKey(ref),
      returnedKey(ref),
    ])
      await tend.store.remove(key);
    await closeCards(tend, ref, MERGED);
  }
  await finishWord(tend, ref, tending, facts.state);
};
