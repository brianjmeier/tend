import { callerOf, type Tend } from "tend";

import type { PrFacts } from "../github/facts";
import { endAgreedFor } from "./agreed-for";
import { agreementKey, changeOf } from "./agreement";
import {
  draftKey,
  outKey,
  manualKey,
  returnedKey,
  seenKey,
  verifiedKey,
} from "./drafts";
import { spottedKey } from "./hazards";
import { endOnTrain } from "./old-trains";
import type { PrRef, Refused } from "./reads";
import { change, keyOf, type PrRecord, type Tending } from "./record";
import { reviewersWait } from "./reviewing";
import { finishWord } from "./word-status";
import { closeCards, MERGED, notMergedKey } from "./yes";

type Change = Pick<
  PrFacts,
  "url" | "state" | "head" | "fork" | "headRef" | "endedAt"
>;

const cleared = (now: PrRecord): PrRecord => ({
  ...now,
  carried: [],
  blocked: null,
  nudged: null,
  nudgeRefused: null,
  verdicts: [],
});

const merged = async (
  tend: Tend,
  ref: PrRef,
  tending: Tending | null,
  facts: Change,
): Promise<Refused | null> => {
  const on = changeOf(ref, facts);
  await endAgreedFor(tend, agreementKey(on), ref.number, facts);
  for (const key of [
    spottedKey(on),
    draftKey(ref),
    outKey(ref),
    seenKey(ref),
    manualKey(ref),
    notMergedKey(ref),
    verifiedKey(ref),
    returnedKey(ref),
    `auto-merge-pressed:${keyOf(ref)}`,
  ])
    await tend.store.remove(key);
  await endOnTrain(tend, ref);
  await closeCards(tend, ref, MERGED);
  const kept = await change(tend, ref, (now) => ({
    record: cleared(now),
    value: now.tending,
  }));
  const isKept = kept.kind === "changed";
  await finishWord(tend, ref, isKept ? kept.value : tending, "merged");
  await reviewersWait(tend, ref, facts.url, false);
  return isKept ? null : kept;
};

export const changeEnded = async (
  tend: Tend,
  ref: PrRef,
  tending: Tending | null,
  facts: Change,
): Promise<Refused | null> => {
  if (facts.state === "merged") return merged(tend, ref, tending, facts);
  if (facts.state === "closed") {
    await finishWord(tend, ref, tending, "closed");
    await reviewersWait(tend, ref, facts.url, false);
  }
  return null;
};

export const changeClosed = async (
  tend: Tend,
  ref: PrRef,
  tending: Tending | null,
  url: string,
): Promise<Refused | null> => {
  const closer = callerOf(tend);
  const kept = await change(tend, ref, (now) => ({
    record: {
      ...cleared(now),
      carried: now.carried,
      tending:
        closer !== null && now.tending?.tendy === closer ? null : now.tending,
    },
    value: null,
  }));
  await finishWord(tend, ref, tending, "closed");
  await reviewersWait(tend, ref, url, false);
  return kept.kind === "refused" ? kept : null;
};
