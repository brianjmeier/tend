import type { Answer, Tend, TendyId } from "tend";

import { sameBlock, waitName } from "./blocks";
import { excusedNow, firstWords, WAIT_LASTS_MS } from "./owes";
import { keyOf, type Block, type PrRecord } from "./record";
import type { PrRef } from "./reads";
import { together } from "./reviewers";
import { named } from "./send";
import { AFTERS_LOOK_MS } from "./until";

// A time that comes ends nothing by itself: the look after it does, and one look may be slow or fail. A promise that ran out before then would tell its tender the time will not come.
export const LIFTED_WITHIN_MS = 2 * AFTERS_LOOK_MS;

type Timed = Extract<Block, { readonly kind: "until" }>;

const timesStanding = (record: PrRecord, now: number): readonly Timed[] => {
  const book = record.blocked;
  if (book === null) return [];
  return book.blocks.flatMap(({ block, reasons }) =>
    block.kind === "until" &&
    reasons.some((reason) => reason.kind === "hand") &&
    book.unmet.some((one) => sameBlock(one, block)) &&
    now < block.at + LIFTED_WITHIN_MS
      ? [block]
      : [],
  );
};

export const upstreamPromised = (
  ref: PrRef,
  record: PrRecord,
  now: number,
): { readonly words: string; readonly within: number } | null => {
  const excused = excusedNow(record, now);
  const times = timesStanding(record, now);
  const by = [
    ...times,
    ...(excused?.by ?? []).filter((block) => block.kind !== "until"),
  ];
  const needs = by.map((block) => {
    const set = record.blocked?.blocks.find((one) =>
      sameBlock(one.block, block),
    );
    if (block.kind === "until" || !set) return firstWords([block]);
    return `${waitName(set)} to ${block.kind === "ticket" ? "close" : "merge"}`;
  });
  return by.length === 0
    ? null
    : {
        words:
          times.length === by.length
            ? `${firstWords(by)} before ${named(ref)}`
            : together(needs),
        within:
          Math.max(
            excused?.until ?? 0,
            ...times.map((block) => block.at + LIFTED_WITHIN_MS),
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

const awaitsKey = (ref: PrRef): string => `${keyOf(ref)} awaits`;

type Awaited = Extract<
  Block,
  { readonly kind: "review" | "check" | "approvals" }
>;

const isAwaited = (block: Block): block is Awaited =>
  block.kind === "review" ||
  block.kind === "check" ||
  block.kind === "approvals";

const awaitedWords = (block: Awaited): string => {
  if (block.kind === "review") return `${block.login}'s review`;
  if (block.kind === "check") return `its ${block.check} check`;
  return `${block.count} ${block.count === 1 ? "approval" : "approvals"}`;
};

const awaitedNow = (
  record: PrRecord,
  now: number,
): { readonly words: readonly string[]; readonly until: number } | null => {
  const book = record.blocked;
  if (book === null) return null;
  const sets = book.blocks.filter(
    (set) =>
      isAwaited(set.block) &&
      book.unmet.some((one) => sameBlock(one, set.block)) &&
      set.reasons.some((reason) => reason.kind === "hand"),
  );
  const until = Math.max(
    ...sets.flatMap((set) =>
      set.reasons.flatMap((reason) =>
        reason.kind === "hand" ? [reason.at + WAIT_LASTS_MS] : [],
      ),
    ),
  );
  return sets.length === 0 || until <= now
    ? null
    : {
        words: sets.flatMap((set) =>
          isAwaited(set.block) ? [awaitedWords(set.block)] : [],
        ),
        until,
      };
};

const promiseAwaited = async (
  tend: Tend,
  tender: TendyId,
  ref: PrRef,
  record: PrRecord,
  open: boolean,
): Promise<Answer> => {
  const now = tend.world.clock.now();
  const awaited = open ? awaitedNow(record, now) : null;
  return awaited === null
    ? tend.unpromise(tender, awaitsKey(ref), null)
    : tend.promise(
        tender,
        awaitsKey(ref),
        `${together(awaited.words)} of ${named(ref)}`,
        Math.ceil(awaited.until - now),
      );
};

export const promiseWaits = async (
  tend: Tend,
  ref: PrRef,
  record: PrRecord,
  open: boolean,
): Promise<void> => {
  const tender = (record.tending?.tendy ?? null) as TendyId | null;
  if (tender === null) return;
  await promiseUpstream(tend, ref, record, open);
  await promiseAwaited(tend, tender, ref, record, open);
};

export const dropWaits = async (
  tend: Tend,
  tender: TendyId,
  ref: PrRef,
): Promise<void> => {
  await dropUpstream(tend, tender, ref);
  await tend.unpromise(tender, awaitsKey(ref), null);
};
