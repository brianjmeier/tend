import {
  decodeWith,
  nullable,
  struct,
  text,
  words,
  type Json,
  type Tend,
} from "tend";

import { loggedSince, type Drafts, type PrFacts } from "../github/facts";
import type { Agreement } from "./agreement";
import type { PrRef } from "./reads";
import { decodeRecord, keyOf, type PrRecord } from "./record";

const MAKERS = ["tend", "tendy", "person"] as const;

export type Maker = (typeof MAKERS)[number];

/** The last draft made through Tend, as GitHub may name one login for all three: who made it, and what GitHub had logged last before it, null for nothing. */
export type DraftMark = {
  readonly after: string | null;
  readonly by: Maker;
};

/** Kept beside the record, which a version before this one reads with no field it does not know. */
export const draftKey = (ref: PrRef): string => `tends-draft:${keyOf(ref)}`;

const mark = struct<DraftMark>({ after: nullable(text), by: words(MAKERS) });

export const draftMark = (kept: Json | null): DraftMark | null => {
  const read = decodeWith(mark, kept);
  return read.kind === "decoded" ? read.value : null;
};

export const markDraft = async (
  tend: Pick<Tend, "store">,
  ref: PrRef,
  facts: PrFacts,
  by: Maker,
): Promise<void> => {
  await tend.store.transact((store) => {
    const key = draftKey(ref);
    const previous = draftMark(store.get(key));
    const read = decodeRecord(keyOf(ref), store.get(keyOf(ref)));
    const drafted =
      read.kind === "kept" && read.record.blocked?.drafted === true;
    const writes = new Map<string, Json>([
      [key, { after: facts.drafts.log.at(-1)?.id ?? null, by }],
    ]);
    if (
      by === "person" ||
      previous?.by === "person" ||
      takenOver(facts, previous, drafted)
    )
      writes.set(manualKey(ref), true);
    return writes;
  });
};

export const DRAFT_BY = [
  "tend",
  "tendy",
  "hand",
  "opened",
  "unread",
  "none",
] as const;

/** Whose the draft shown is: by hand is the person's press or one made on GitHub, opened is one that was never ready. */
export type DraftBy = (typeof DRAFT_BY)[number];

const MARKED: { readonly [M in Maker]: DraftBy } = {
  tend: "tend",
  tendy: "tendy",
  person: "hand",
};

/** Any ready since a draft ends it, whoever pressed it, so a later one is a draft of its own. */
export const draftBy = (
  { draft, drafts }: Pick<PrFacts, "draft" | "drafts">,
  made: DraftMark | null,
  drafted: boolean,
): DraftBy => {
  if (!draft) return "none";
  const { log, whole } = drafts;
  const last = log.at(-1);
  if (last === undefined && !whole) return "unread";
  const since = made === null ? null : loggedSince(drafts, made.after);
  if (made !== null && since !== null && !since.some((one) => one.ready))
    return MARKED[made.by];
  if (last === undefined) return "opened";
  // GitHub shows a draft its log does not tell of yet.
  if (last.ready) return "unread";
  // A version before the mark kept only that it made one, so it is the draft shown only where GitHub logged no other.
  const only = whole && log.filter((one) => !one.ready).length === 1;
  return made === null && drafted && only ? "tend" : "hand";
};

export const draftByNow = async (
  tend: Pick<Tend, "store">,
  ref: PrRef,
  record: PrRecord,
  facts: PrFacts,
): Promise<DraftBy> =>
  draftBy(
    facts,
    draftMark(await tend.store.get(draftKey(ref))),
    record.blocked?.drafted === true,
  );

export const manualKey = (ref: PrRef): string => `manual:${keyOf(ref)}`;

export const manualOf = (
  agreement: Agreement,
  takeover: Json | null,
  made: DraftMark | null,
): boolean =>
  agreement.terms === null ||
  agreement.pressed !== null ||
  takeover !== null ||
  made?.by === "person";

const lastConversion = ({ log }: Drafts) =>
  log.map((event) => event.ready).lastIndexOf(false);

export const handedBackMark = (drafts: Drafts): DraftMark | null => {
  const conversion = drafts.log[lastConversion(drafts)];
  return conversion === undefined ? null : { after: conversion.id, by: "tend" };
};

/** A conversion on GitHub belongs to the person even when the next look sees it ready again. */
export const takenOver = (
  facts: PrFacts,
  made: DraftMark | null,
  drafted: boolean,
): boolean => {
  const { log, whole } = facts.drafts;
  const lastDraft = lastConversion(facts.drafts);
  if (lastDraft < 0) return false;
  const drafts = { whole, log: log.slice(0, lastDraft + 1) };
  return draftBy({ draft: true, drafts }, made, drafted) === "hand";
};
