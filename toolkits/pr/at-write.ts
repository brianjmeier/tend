import type { Json, Tend } from "tend";

import {
  commitWaits,
  unedited,
  type Committed,
  type Edited,
  type Repo,
} from "./depends";
import type { PrRef, Refused } from "./reads";
import { EMPTY, keyOf, type PrRecord } from "./record";
import { named } from "./send";

export type Local = {
  readonly pull: PrRef;
  readonly record: PrRecord;
  readonly kept: (key: string) => Json | null;
};

const localOf = (repo: Repo, ref: PrRef): Local | Refused => {
  if (repo.unreadable.includes(keyOf(ref)))
    return {
      kind: "refused",
      missingPull: false,
      refusing: "invalid",
      why: `what pr keeps for ${named(ref)} does not read as this version's record, so Tend does nothing by itself on it`,
    };
  return {
    pull: ref,
    record: repo.records.get(keyOf(ref))?.record ?? EMPTY,
    kept: repo.kept,
  };
};

export const atWrite = <T>(
  tend: Pick<Tend, "store">,
  ref: PrRef,
  decide: (local: Local) => Edited<T> | Refused,
): Promise<Committed<T>> =>
  commitWaits(tend, ref, (repo) => {
    const local = localOf(repo, ref);
    return "kind" in local ? local : decide(local);
  });

export const localNow = (
  tend: Pick<Tend, "store">,
  ref: PrRef,
): Promise<Committed<Local>> => atWrite(tend, ref, (local) => unedited(local));
