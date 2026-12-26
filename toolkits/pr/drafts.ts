import {
  decodeWith,
  list,
  nullable,
  struct,
  text,
  words,
  type Json,
  type Tend,
} from "tend";

import { isAnsweredNo, type Read } from "../github/client";
import { loggedSince, type Drafts, type PrFacts } from "../github/facts";
import {
  acceptedNow,
  agreementKey,
  decodeAgreement,
  termsId,
  unshown,
  type Agreement,
} from "./agreement";
import type { PrRef } from "./reads";
import { keyOf, type PrRecord } from "./record";
import type { Local } from "./at-write";
import { unedited, type Edited } from "./depends";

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

const pending = struct({
  previous: nullable(mark),
  attempts: list(struct({ token: text, intent: mark })),
});

const pendingOf = (kept: Json | null) => {
  const read = decodeWith(pending, kept);
  return read.kind === "decoded" ? read.value : null;
};

export const draftMark = (kept: Json | null): DraftMark | null => {
  const read = decodeWith(mark, kept);
  return read.kind === "decoded"
    ? read.value
    : (pendingOf(kept)?.attempts.at(-1)?.intent ?? null);
};

const intentOf = (facts: PrFacts, by: Maker): DraftMark => ({
  after: facts.drafts.log.at(-1)?.id ?? null,
  by,
});

export const markPersonalDraft = async (
  tend: Pick<Tend, "store">,
  ref: PrRef,
  facts: PrFacts,
): Promise<void> => {
  await tend.store.transact((store) =>
    store.get(manualKey(ref)) === null
      ? new Map()
      : new Map<string, Json>([
          [draftKey(ref), intentOf(facts, "person")],
          [manualKey(ref), true],
        ]),
  );
};

export type FinishDraft = (sent: Read<Json>) => Promise<void>;

export const reserveDraft = (
  tend: Tend,
  local: Local,
  facts: PrFacts,
  by: "tend" | "tendy",
): Edited<FinishDraft> => {
  const ref = local.pull;
  const key = draftKey(ref);
  const kept = local.kept(key);
  const previous = draftMark(kept);
  const before = pendingOf(kept) ?? { previous, attempts: [] };
  const token = tend.world.ids.mint();
  const intent = intentOf(facts, by);
  const stamp = by === "tend" ? verificationAt(local.kept, ref, facts) : null;
  const others = new Map<string, Json>([
    [key, { ...before, attempts: [...before.attempts, { token, intent }] }],
  ]);
  if (
    previous?.by === "person" ||
    takenOver(facts, previous, local.record.blocked?.drafted === true)
  )
    others.set(manualKey(ref), true);
  const finish: FinishDraft = async (sent) => {
    await tend.store.transact((store) => {
      const current = pendingOf(store.get(key));
      const writes = new Map<string, Json | null>();
      if (!current?.attempts.some((one) => one.token === token)) return writes;
      if (sent.kind === "fault" && isAnsweredNo(sent.fault)) {
        const attempts = current.attempts.filter((one) => one.token !== token);
        writes.set(
          key,
          attempts.length === 0 ? current.previous : { ...current, attempts },
        );
      } else {
        writes.set(key, intent);
        if (stamp !== null && sent.kind === "read")
          writes.set(returnedKey(ref), stamp);
      }
      return writes;
    });
  };
  return { ...unedited(finish), others };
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
  if (
    lastDraft < 0 ||
    log.findIndex((event) => event.id === made?.after) > lastDraft
  )
    return false;
  const drafts = { whole, log: log.slice(0, lastDraft + 1) };
  return draftBy({ draft: true, drafts }, made, drafted) === "hand";
};

/** Branch-only reads have no timeline. Keep a GitHub takeover until the person hands back that conversion. */
export const keepTakeover = async (
  tend: Pick<Tend, "store">,
  ref: PrRef,
  record: PrRecord,
  facts: PrFacts,
  kept: ReadonlyMap<string, Json | null>,
) => {
  const key = manualKey(ref);
  const made = draftMark(kept.get(draftKey(ref)) ?? null);
  if (
    facts.state !== "open" ||
    kept.get(key) !== null ||
    !takenOver(facts, made, record.blocked?.drafted === true)
  )
    return;
  await tend.store.transact((store) => {
    const current = draftMark(store.get(draftKey(ref)));
    if (
      current?.by !== made?.by ||
      current?.after !== made?.after ||
      store.get(key) !== null
    )
      return new Map();
    return new Map([[key, true]]);
  });
};

export const returnedKey = (ref: PrRef) => `returned:${keyOf(ref)}`;
export const verifiedKey = (ref: PrRef) => `verified:${keyOf(ref)}`;

export type DraftHistory = {
  readonly made: DraftMark | null;
  readonly verified: boolean;
  readonly returned: boolean;
};

const verification = (head: string, agreement: Agreement) =>
  JSON.stringify([head, termsId(agreement.terms)]);

const verificationAt = (
  kept: (key: string) => Json | null,
  ref: PrRef,
  facts: PrFacts,
): string | null => {
  const key = agreementKey({
    ...ref,
    fork: facts.fork,
    headRef: facts.headRef,
  });
  const read = decodeAgreement(key, kept(key));
  return read.kind === "kept" ? verification(facts.head, read.agreement) : null;
};

export const historyOf = (
  kept: (key: string) => Json | null,
  ref: PrRef,
  facts: PrFacts,
): DraftHistory => {
  const stamp = verificationAt(kept, ref, facts);
  return {
    made: draftMark(kept(draftKey(ref))),
    returned: stamp !== null && kept(returnedKey(ref)) === stamp,
    verified: stamp !== null && kept(verifiedKey(ref)) === stamp,
  };
};

export const draftHistory = async (
  tend: Pick<Tend, "store">,
  ref: PrRef,
  facts: PrFacts,
): Promise<DraftHistory> => {
  const keys = [
    draftKey(ref),
    returnedKey(ref),
    verifiedKey(ref),
    agreementKey({ ...ref, fork: facts.fork, headRef: facts.headRef }),
  ];
  const values = new Map(
    await Promise.all(
      keys.map(async (key) => [key, await tend.store.get(key)] as const),
    ),
  );
  return historyOf((key) => values.get(key) ?? null, ref, facts);
};

export const rememberReady = async (
  tend: Pick<Tend, "store">,
  ref: PrRef,
  facts: PrFacts,
): Promise<void> => {
  if (facts.ci !== "green") return;
  const key = agreementKey({
    ...ref,
    fork: facts.fork,
    headRef: facts.headRef,
  });
  const read = decodeAgreement(key, await tend.store.get(key));
  if (read.kind !== "kept") return;
  const { agreement } = read;
  if (
    !acceptedNow(agreement, facts.head) ||
    unshown(agreement, facts.head).length > 0 ||
    agreement.terms === null ||
    agreement.terms.proof.some(
      (one) => one.kind === "check" && !facts.passedChecks.includes(one.check),
    )
  )
    return;
  const stamp = verification(facts.head, agreement);
  if ((await tend.store.get(verifiedKey(ref))) !== stamp)
    await tend.store.put(verifiedKey(ref), stamp);
};
