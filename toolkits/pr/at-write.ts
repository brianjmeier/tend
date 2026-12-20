import type { Json, Tend } from "tend";

import {
  commitWaits,
  same,
  unedited,
  type Committed,
  type Edited,
  type Repo,
} from "./depends";
import type { PrRef, Refused } from "./reads";
import { EMPTY, keyOf, type PrRecord } from "./record";
import { named } from "./send";

export type Riding = "free" | "waitsForPerson" | "unread";

export type Local = {
  readonly pull: PrRef;
  readonly record: PrRecord;
  readonly riding: Riding;
  readonly kept: (key: string) => Json | null;
};

const ridingOf = (repo: Repo, ref: PrRef): Riding => {
  if (repo.unreadableTrains.size > 0) return "unread";
  return [...repo.trains.values()].some((train) =>
    train.members.some(
      (member) =>
        same(member.pull, ref) && member.merges.kind === "waitsForPerson",
    ),
  )
    ? "waitsForPerson"
    : "free";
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
    riding: ridingOf(repo, ref),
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

export const ridingWords = (
  number: number,
  riding: Exclude<Riding, "free">,
): string =>
  riding === "unread"
    ? `a merge train Tend keeps does not read, so Tend cannot tell whether the person decides when #${number} merges`
    : `#${number} rides a merge train, and the person decides when it merges on the train`;
