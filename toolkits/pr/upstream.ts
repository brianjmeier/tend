import type { Answer, Tend, TendyId } from "tend";

import { excusedNow, firstWords } from "./owes";
import { keyOf, type PrRecord } from "./record";
import type { PrRef } from "./reads";
import { named } from "./send";
import { AFTERS_LOOK_MS } from "./until";

// A time that comes ends nothing by itself: the look after it does, and one look may be slow or fail. A promise that ran out before then would tell its tender the time will not come.
export const LIFTED_WITHIN_MS = 2 * AFTERS_LOOK_MS;

export const upstreamPromised = (
  ref: PrRef,
  record: PrRecord,
  now: number,
): { readonly words: string; readonly within: number } | null => {
  const excused = excusedNow(record, now);
  return excused === null
    ? null
    : {
        words: `${firstWords(excused.by)} before ${named(ref)}`,
        within:
          Math.max(
            excused.until,
            ...excused.by.map((block) =>
              block.kind === "until" ? block.at + LIFTED_WITHIN_MS : 0,
            ),
          ) - now,
      };
};

export const promiseUpstream = async (
  tend: Tend,
  ref: PrRef,
  record: PrRecord,
  open: boolean,
): Promise<Answer | null> => {
  const tender = (record.tending?.tendy ?? null) as TendyId | null;
  if (tender === null) return null;
  const promised = open
    ? upstreamPromised(ref, record, tend.world.clock.now())
    : null;
  return promised === null || promised.within <= 0
    ? tend.unpromise(tender, keyOf(ref), null)
    : tend.promise(
        tender,
        keyOf(ref),
        promised.words,
        Math.ceil(promised.within),
      );
};

export const dropUpstream = (
  tend: Tend,
  tender: TendyId,
  ref: PrRef,
): Promise<Answer> => tend.unpromise(tender, keyOf(ref), null);
