import {
  decodeWith,
  flag,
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
  agreementKey,
  changeOf,
  decodeAgreement,
  termsId,
  unshown,
  type Agreement,
} from "./agreement";
import { reviewedAt } from "./explained";
import { passesButApprovals } from "./gates";
import type { PrRef } from "./reads";
import { keyOf, type PrRecord } from "./record";
import type { Local } from "./at-write";
import { unedited, type Edited } from "./depends";

const MAKERS = ["tend", "tendy", "person"] as const;

export type Maker = (typeof MAKERS)[number];

export type DraftMark = {
  readonly after: string | null;
  readonly by: Maker;
  readonly outOfDraft: boolean;
};

export const draftKey = (ref: PrRef): string => `tends-draft:${keyOf(ref)}`;

export const outKey = (ref: PrRef): string => `draft-from-ready:${keyOf(ref)}`;

const mark = struct({ after: nullable(text), by: words(MAKERS) });
const pending = struct({
  previous: nullable(mark),
  attempts: list(struct({ token: text, intent: mark })),
});

const pendingOf = (kept: Json | null) => {
  const read = decodeWith(pending, kept);
  return read.kind === "decoded" ? read.value : null;
};

const evidence = list(text);
const seenReady = (kept: Json | null) => {
  const read = decodeWith(evidence, kept);
  return read.kind === "decoded" ? read.value : [];
};

const savedOf = (kept: Json | null) => {
  const read = decodeWith(mark, kept);
  return read.kind === "decoded" ? read.value : null;
};

const madeWith = (kept: Json | null, out: Json | null): DraftMark | null => {
  const attempt = pendingOf(kept)?.attempts.at(-1);
  const saved = attempt?.intent ?? savedOf(kept);
  if (saved === null) return null;
  const id = attempt?.token ?? JSON.stringify([saved.by, saved.after]);
  return { ...saved, outOfDraft: seenReady(out).includes(id) };
};

export const draftMark = (kept: Json | null): DraftMark | null =>
  madeWith(kept, null);

const intentOf = (facts: PrFacts, by: Maker) => ({
  after: facts.drafts.log.at(-1)?.id ?? null,
  by,
});

const loggedSinceMade = (drafts: Drafts, { after, outOfDraft }: DraftMark) => {
  const since = loggedSince(drafts, after);
  return outOfDraft && since?.[0]?.ready ? since.slice(1) : since;
};

type Seen = { readonly last: string | null };

export const seenKey = (ref: PrRef): string => `draft-seen:${keyOf(ref)}`;

const seenShape = struct<Seen>({ last: nullable(text) });

const seenOf = (kept: Json | null): Seen | null => {
  const read = decodeWith(seenShape, kept);
  return read.kind === "decoded" ? read.value : null;
};

const isLogged = ({ log, whole }: Drafts): boolean => whole || log.length > 0;

const isLogBehind = ({ draft, drafts }: PrFacts): boolean =>
  draft && drafts.log.at(-1)?.ready !== false;

const loggedSinceSeen = (
  { log }: Drafts,
  seen: Seen | null,
  id: string,
): boolean =>
  seen !== null &&
  (seen.last === null ||
    log.findIndex((one) => one.id === seen.last) <
      log.findIndex((one) => one.id === id));

export type Taker = "person" | "unknown";

export const keptTaker = (kept: Json | null): Taker | null => {
  if (kept === null) return null;
  return kept === "unknown" ? "unknown" : "person";
};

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
          [outKey(ref), null],
          [manualKey(ref), "person"],
        ]),
  );
};

const provenMark = (facts: PrFacts, record: PrRecord): DraftMark | null =>
  record.blocked?.drafted === true &&
  !isLogBehind(facts) &&
  facts.draft &&
  facts.drafts.whole &&
  facts.drafts.log.filter((one) => !one.ready).length === 1
    ? draftMark(handedBackMark(facts))
    : null;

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
  const previous = savedOf(kept);
  const out = outKey(ref);
  const before = pendingOf(kept) ?? { previous, attempts: [] };
  const token = tend.world.ids.mint();
  const intent = intentOf(facts, by);
  const stamp = by === "tend" ? verificationAt(local.kept, ref, facts) : null;
  const others = new Map<string, Json>([
    [key, { ...before, attempts: [...before.attempts, { token, intent }] }],
  ]);
  if (!facts.draft) others.set(out, [...seenReady(local.kept(out)), token]);
  const taker = takerRead(local.kept, ref, facts, local.record);
  if (taker !== null) others.set(manualKey(ref), taker);
  const finish: FinishDraft = async (sent) => {
    await tend.store.transact((store) => {
      const current = pendingOf(store.get(key));
      const writes = new Map<string, Json | null>();
      if (!current?.attempts.some((one) => one.token === token)) return writes;
      if (sent.kind === "fault" && isAnsweredNo(sent.fault)) {
        const attempts = current.attempts.filter((one) => one.token !== token);
        const left = seenReady(store.get(out)).filter((id) => id !== token);
        writes.set(out, left.length === 0 ? null : left);
        writes.set(
          key,
          attempts.length === 0 ? current.previous : { ...current, attempts },
        );
      } else {
        writes.set(key, intent);
        writes.set(
          out,
          facts.draft ? null : [JSON.stringify([intent.by, intent.after])],
        );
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
  "unknown",
  "opened",
  "unread",
  "none",
] as const;

export type DraftBy = (typeof DRAFT_BY)[number];

const MARKED: { readonly [M in Maker]: DraftBy } = {
  tend: "tend",
  tendy: "tendy",
  person: "hand",
};

export const draftBy = (
  { draft, drafts }: Pick<PrFacts, "draft" | "drafts">,
  made: DraftMark | null,
  seen: Seen | null,
  wasReady: boolean,
): DraftBy => {
  if (!draft) return "none";
  const { log, whole } = drafts;
  const last = log.at(-1);
  if (last === undefined && !whole) return "unread";
  const since = made === null ? null : loggedSinceMade(drafts, made);
  if (made !== null && since === null && whole) return "unread";
  if (made !== null && since !== null && !since.some((one) => one.ready))
    return MARKED[made.by];
  if (last === undefined) return wasReady ? "unread" : "opened";
  if (last.ready) return "unread";
  return made !== null || loggedSinceSeen(drafts, seen, last.id)
    ? "hand"
    : "unknown";
};

export const manualKey = (ref: PrRef): string => `manual:${keyOf(ref)}`;

const queued = struct({ queued: text, entry: text, seen: flag });

export const queueApproval = (kept: Json | null) => {
  const read = decodeWith(queued, kept);
  return read.kind === "decoded" ? read.value : null;
};

const lastConversion = ({ log }: Drafts) =>
  log.map((event) => event.ready).lastIndexOf(false);

const lastConversionId = (drafts: Drafts): string | null =>
  drafts.log[lastConversion(drafts)]?.id ?? null;

export const handedBackMark = (facts: PrFacts) => {
  if (isLogBehind(facts)) return intentOf(facts, "tend");
  const after = lastConversionId(facts.drafts);
  return after === null ? null : { after, by: "tend" as const };
};

const takerOnGitHub = (
  { drafts }: PrFacts,
  made: DraftMark | null,
  seen: Seen | null,
): Taker | null => {
  const { log, whole } = drafts;
  const lastDraft = lastConversion(drafts);
  const marked = log.findIndex((event) => event.id === made?.after);
  if (lastDraft < 0 || marked > lastDraft) return null;
  const upTo = { whole, log: log.slice(0, lastDraft + 1) };
  const by = draftBy({ draft: true, drafts: upTo }, made, seen, true);
  if (by === "hand") return "person";
  return by === "unknown" ? "unknown" : null;
};

const takerKeptBefore = (
  { drafts }: PrFacts,
  made: DraftMark | null,
  shown: Taker | null,
): Taker => {
  if (made === null) return shown ?? "person";
  if (made.by === "person" || shown === "person") return "person";
  const { log, whole } = drafts;
  const marked = log.findIndex((one) => one.id === made.after);
  return log.slice(0, marked + 1).some((one) => !one.ready) ||
    (marked < 0 && !whole)
    ? "unknown"
    : "person";
};

const takerRead = (
  kept: (key: string) => Json | null,
  ref: PrRef,
  facts: PrFacts,
  record: PrRecord,
): Taker | null => {
  const before = kept(manualKey(ref));
  if (before === "person" || queueApproval(before) !== null) return "person";
  const mark = madeWith(kept(draftKey(ref)), kept(outKey(ref)));
  const made = mark ?? provenMark(facts, record);
  const shown =
    made?.by === "person"
      ? "person"
      : takerOnGitHub(facts, made, seenOf(kept(seenKey(ref))));
  if (before === true && isLogged(facts.drafts))
    return takerKeptBefore(facts, mark, shown);
  return shown ?? (before === "unknown" ? "unknown" : null);
};

export const takerNow = (
  kept: (key: string) => Json | null,
  ref: PrRef,
  facts: PrFacts,
  record: PrRecord,
): Taker | null =>
  takerRead(kept, ref, facts, record) ?? keptTaker(kept(manualKey(ref)));

export const keepTaker = async (
  tend: Pick<Tend, "store">,
  ref: PrRef,
  record: PrRecord,
  facts: PrFacts,
): Promise<void> => {
  if (facts.state !== "open") return;
  await tend.store.transact((store) => {
    const kept = (key: string) => store.get(key);
    const writes = new Map<string, Json>();
    const key = manualKey(ref);
    const approval = queueApproval(kept(key));
    if (approval === null) {
      const taker = takerRead(kept, ref, facts, record);
      if (taker !== null && taker !== kept(key)) writes.set(key, taker);
    } else if (facts.queuePosition !== null && !approval.seen) {
      writes.set(key, { ...approval, seen: true });
    } else if (facts.queuePosition === null && approval.seen) {
      writes.set(key, "person");
    }
    const proven =
      kept(draftKey(ref)) === null ? provenMark(facts, record) : null;
    if (proven !== null) {
      writes.set(draftKey(ref), { after: proven.after, by: proven.by });
      writes.set(outKey(ref), null);
    }
    if (
      isLogged(facts.drafts) &&
      !isLogBehind(facts) &&
      seenOf(kept(seenKey(ref))) === null
    )
      writes.set(seenKey(ref), {
        last: lastConversionId(facts.drafts),
      });
    return writes;
  });
};

export const returnedKey = (ref: PrRef) => `returned:${keyOf(ref)}`;
export const verifiedKey = (ref: PrRef) => `verified:${keyOf(ref)}`;

export type DraftHistory = {
  readonly made: DraftMark | null;
  readonly seen: Seen | null;
  readonly wasReady: boolean;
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
  const key = agreementKey(changeOf(ref, facts));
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
    made: madeWith(kept(draftKey(ref)), kept(outKey(ref))),
    seen: seenOf(kept(seenKey(ref))),
    wasReady: kept(seenKey(ref)) !== null || kept(verifiedKey(ref)) !== null,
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
    outKey(ref),
    seenKey(ref),
    returnedKey(ref),
    verifiedKey(ref),
    agreementKey(changeOf(ref, facts)),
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
  if (!passesButApprovals(facts)) return;
  const key = agreementKey(changeOf(ref, facts));
  const read = decodeAgreement(key, await tend.store.get(key));
  if (read.kind !== "kept") return;
  const { agreement } = read;
  if (
    !(await reviewedAt(tend, key, agreement, facts.head)) ||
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
