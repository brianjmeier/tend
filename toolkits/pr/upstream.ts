import type { Answer, Tend, TendyId } from "tend";

import { excusedNow, firstWords } from "./owes";
import { keyOf, type PrRecord } from "./record";
import type { PrRef } from "./reads";
import { named } from "./send";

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
        within: excused.until - now,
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
