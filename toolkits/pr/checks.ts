import { decodeWith, list, struct, text, type Tend } from "tend";

import { checksStillRun, type PrFacts } from "../github/facts";
import {
  agreementKey,
  changeOf,
  checkCovers,
  decodeAgreement,
  provenBy,
  saidToWait,
  doneWaiting,
  waitsFor,
  type Agreement,
  type KeptAgreement,
} from "./agreement";
import { reviewedAt } from "./explained";
import { changeAgreement } from "./agreeing";
import type { PrRef } from "./reads";
import { keyOf } from "./record";
import { rulingsOf } from "./rulings";

type Checked = Pick<
  PrFacts,
  | "head"
  | "headRef"
  | "fork"
  | "ci"
  | "optionalRed"
  | "askedChecks"
  | "approvalChecks"
  | "checks"
>;

export const checksCover = (
  head: string,
  names: readonly string[],
): readonly string[] => names.map((name) => checkCovers(head, name));

export const unsaid = (
  { yes }: Agreement,
  { head, optionalRed }: Pick<PrFacts, "head" | "optionalRed">,
): readonly string[] =>
  optionalRed.filter(
    (name) => !yes.some((one) => one.covers === checkCovers(head, name)),
  );

type Awaited = { readonly head: string; readonly checks: readonly string[] };

const awaited = struct<Awaited>({ head: text, checks: list(text) });

const awaitedKey = (ref: PrRef): string => `awaited-checks:${keyOf(ref)}`;

const hasPassed = ({ checks }: Pick<Checked, "checks">, name: string) => {
  const named = checks?.filter((one) => one.name === name) ?? [];
  return named.length > 0 && named.every((one) => one.ci === "green");
};

const agreedNow = async (
  tend: Pick<Tend, "store">,
  ref: PrRef,
  facts: Checked,
): Promise<KeptAgreement> => {
  const key = agreementKey(changeOf(ref, facts));
  const [kept, before] = await Promise.all([
    tend.store.get(key),
    tend.store.get(awaitedKey(ref)),
  ]);
  const read = decodeAgreement(key, kept);
  if (read.kind === "refused") return read;
  const was = decodeWith(awaited, before);
  const waits =
    was.kind === "decoded" && was.value.head === facts.head
      ? checksCover(facts.head, was.value.checks)
      : [];
  const passed = checksCover(
    facts.head,
    (facts.checks ?? []).flatMap(({ name }) =>
      hasPassed(facts, name) ? [name] : [],
    ),
  );
  if (before === null && !passed.some((one) => waitsFor(read.agreement, one)))
    return read;
  const changed = await changeAgreement(tend, key, (now) =>
    doneWaiting(saidToWait(now, waits, 0), passed),
  );
  if (changed.kind === "refused") return changed;
  await tend.store.remove(awaitedKey(ref));
  return { kind: "kept", agreement: changed.now };
};

const withAskedChecks = async <Facts extends Checked>(
  tend: Pick<Tend, "store">,
  ref: PrRef,
  facts: Facts,
): Promise<Facts> => {
  if (facts.checks === null || facts.checks.length === 0) return facts;
  const read = await agreedNow(tend, ref, facts);
  if (facts.optionalRed.length === 0 || read.kind === "refused") return facts;
  const { agreement } = read;
  const unagreed = agreement.terms === null;
  const isSettled =
    (await reviewedAt(
      tend,
      agreementKey(changeOf(ref, facts)),
      agreement,
      facts.head,
    )) &&
    !facts.optionalRed.some(
      (name) =>
        provenBy(agreement, name) ||
        waitsFor(agreement, checkCovers(facts.head, name)),
    );
  if (!unagreed && !isSettled) return facts;
  if (checksStillRun(facts)) return { ...facts, ci: "running" };
  if (unagreed) return facts;
  const askedChecks = unsaid(agreement, facts);
  return askedChecks.length === 0
    ? { ...facts, ci: "green" }
    : { ...facts, askedChecks };
};

const withApprovalChecks = <Facts extends Checked>(
  tend: Pick<Tend, "setting">,
  facts: Facts,
): Facts => {
  if (facts.ci !== "red" || facts.checks === null) return facts;
  const ruled = rulingsOf(tend);
  if (ruled.kind === "refused") return facts;
  const red = new Set(
    facts.checks.flatMap(({ name, ci }) => (ci === "red" ? [name] : [])),
  );
  if (![...red].every((name) => ruled.rulings.approvalChecks.includes(name)))
    return facts;
  return {
    ...facts,
    ci: checksStillRun(facts) ? "running" : "red",
    askedChecks: [],
    approvalChecks: [...red],
  };
};

export const withSettledChecks = async <Facts extends Checked>(
  tend: Pick<Tend, "store" | "setting">,
  ref: PrRef,
  facts: Facts,
): Promise<Facts> =>
  withApprovalChecks(tend, await withAskedChecks(tend, ref, facts));
