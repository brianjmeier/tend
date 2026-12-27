import { decodeWith, list, struct, text, type Json, type Tend } from "tend";

import { checksStillRun, type PrFacts } from "../github/facts";
import {
  acceptedNow,
  agreementKey,
  changeOf,
  checkCovers,
  decodeAgreement,
  provenBy,
  type Agreement,
} from "./agreement";
import { manualNow } from "./manual";
import type { PrRef } from "./reads";
import { keyOf } from "./record";

type Checked = Pick<
  PrFacts,
  "head" | "headRef" | "fork" | "ci" | "optionalRed" | "askedChecks" | "checks"
>;

/** The red checks GitHub does not require that no yes covers yet. */
export const unsaid = (
  { yes }: Agreement,
  { head, optionalRed }: Pick<PrFacts, "head" | "optionalRed">,
): readonly string[] =>
  optionalRed.filter(
    (name) => !yes.some((one) => one.covers === checkCovers(head, name)),
  );

/** The red checks the person keeps waiting for, at the commit they said it of. */
export type Awaited = {
  readonly head: string;
  readonly checks: readonly string[];
};

const awaited = struct<Awaited>({ head: text, checks: list(text) });

export const awaitedKey = (ref: PrRef): string =>
  `awaited-checks:${keyOf(ref)}`;

const awaitedAt = (kept: Json | null, head: string): readonly string[] => {
  const read = decodeWith(awaited, kept);
  return read.kind === "decoded" && read.value.head === head
    ? read.value.checks
    : [];
};

// A check they waited for has passed, so were it to fail again they are asked again.
const isOver = (
  names: readonly string[],
  { checks }: Pick<Checked, "checks">,
): boolean =>
  names.length > 0 &&
  names.every((name) => {
    const named = checks?.filter((one) => one.name === name) ?? [];
    return named.length > 0 && named.every((one) => one.ci === "green");
  });

/** Settles who has the red checks GitHub does not require, once, where a pull request is read: its Tendy until all else is in, then the person, and nobody once the person goes on without them. One they keep waiting for is its Tendy's again. While another check still runs nobody is asked, and CI reads as running. */
export const withAskedChecks = async <Facts extends Checked>(
  tend: Pick<Tend, "store">,
  ref: PrRef,
  facts: Facts,
): Promise<Facts> => {
  const waited = awaitedAt(await tend.store.get(awaitedKey(ref)), facts.head);
  if (isOver(waited, facts)) await tend.store.remove(awaitedKey(ref));
  if (facts.optionalRed.length === 0) return facts;
  const key = agreementKey(changeOf(ref, facts));
  const read = decodeAgreement(key, await tend.store.get(key));
  if (read.kind === "refused") return facts;
  const { agreement } = read;
  const isManual = (await manualNow(tend, ref, agreement)) !== null;
  const isSettled =
    acceptedNow(agreement, facts.head) &&
    !facts.optionalRed.some(
      (name) => provenBy(agreement, name) || waited.includes(name),
    );
  if (!isManual && !isSettled) return facts;
  if (checksStillRun(facts)) return { ...facts, ci: "running" };
  if (isManual) return facts;
  const askedChecks = unsaid(agreement, facts);
  return askedChecks.length === 0
    ? { ...facts, ci: "green" }
    : { ...facts, askedChecks };
};
