import { decodeWith, nullable, struct, text, type Json, type Tend } from "tend";

import { loggedSince, type Drafts } from "../github/facts";
import type { PrRef } from "./reads";
import { keyOf } from "./record";

/** Which draft Tend made: the one that came after what GitHub had logged last, or first of all where after is null. */
export type DraftMark = { readonly after: string | null };

/** Kept beside the record, which a version before this one reads with no field it does not know. */
export const draftKey = (ref: PrRef): string => `tends-draft:${keyOf(ref)}`;

const mark = struct<DraftMark>({ after: nullable(text) });

export const draftMark = (kept: Json | null): DraftMark | null => {
  const read = decodeWith(mark, kept);
  return read.kind === "decoded" ? read.value : null;
};

export const markDraft = async (
  tend: Pick<Tend, "store">,
  ref: PrRef,
  drafts: Drafts,
): Promise<void> => {
  await tend.store.put(draftKey(ref), { after: drafts.log.at(-1)?.id ?? null });
};

/** Whether a draft is still the one Tend made: any ready since ends that, whoever pressed it. */
export const tendsDraft = (drafts: Drafts, made: DraftMark | null): boolean => {
  if (made !== null) {
    const since = loggedSince(drafts, made.after);
    return since !== null && !since.some((one) => one.ready);
  }
  // A version before the mark kept only that it made one, so it is the draft shown only where GitHub logged no other.
  const converted = drafts.log.filter((one) => !one.ready);
  return (
    drafts.whole && converted.length === 1 && drafts.log.at(-1) === converted[0]
  );
};
