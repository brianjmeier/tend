import type { Answer, Tend, TendyId } from "tend";

import { upstreamOf, upstreamUntil, upstreamWords } from "./owes";
import { keyOf, type PrRecord } from "./record";
import type { PrRef } from "./reads";
import { named } from "./send";

export const upstreamPromised = (
  ref: PrRef,
  record: PrRecord,
  now: number,
): { readonly words: string; readonly within: number } | null => {
  const upstream = upstreamOf(record, now);
  return upstream.length === 0
    ? null
    : {
        words: `${upstreamWords(upstream)} to land before ${named(ref)}`,
        within: upstreamUntil(record, upstream) - now,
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
