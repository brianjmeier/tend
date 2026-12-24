import type { Json, Tend } from "tend";

import { sameLogin, type PrFacts } from "../github/facts";
import { among, heldKey, heldOf } from "./asked";
import { botLookOf, MOST_ASKS } from "./nudge";
import { owedFindings } from "./owes";
import type { PrRef, Refused } from "./reads";
import { readRecord, type PrRecord } from "./record";
import { together } from "./reviewers";
import { rulingsOf, type Rulings } from "./rulings";
import { short, wrote, type Wrote } from "./send";
import { tenderOf } from "./tender";

export type AfterBot =
  | { readonly kind: "clear" }
  | { readonly kind: "spent"; readonly why: string }
  | { readonly kind: "waits"; readonly why: string }
  | Refused;

export const CLEAR: AfterBot = { kind: "clear" };

const owedToBot = (
  facts: PrFacts,
  record: PrRecord,
  rulings: Rulings,
  bot: string,
  now: number,
): readonly string[] => {
  const found = owedFindings(facts, rulings, record, now);
  const debts = found.owed.kind === "owed" ? found.owed.debts : [];
  return [...debts, ...found.unread]
    .filter((one) => sameLogin(one.to.replace(/^@/, ""), bot))
    .map((one) => one.why);
};

export const afterBot = async (
  tend: Tend,
  ref: PrRef,
  facts: PrFacts,
): Promise<AfterBot> => {
  const ruled = rulingsOf(tend);
  if (ruled.kind === "refused")
    return {
      kind: "refused",
      missingPull: false,
      refusing: "invalid",
      why: ruled.refusal.why,
    };
  const kept = await readRecord(tend, ref);
  if (kept.kind === "refused") return kept;
  const look = await botLookOf(tend, ref, facts, kept.record);
  if (look === null) return CLEAR;
  const owed = owedToBot(
    facts,
    kept.record,
    ruled.rulings,
    look.bot,
    tend.world.clock.now(),
  );
  if (owed.length > 0)
    return {
      kind: "waits",
      why: `what ${look.bot} found is still owed: ${owed.join("; ")}`,
    };
  const at = short(facts.head);
  if (look.next.kind === "reviewed") return CLEAR;
  if (look.next.kind === "used" || look.next.kind === "resolves")
    return {
      kind: "spent",
      why: `${look.bot} did not review ${at} after Tend asked it ${MOST_ASKS} times, so the request went out without its review`,
    };
  return { kind: "waits", why: `${look.bot} has not reviewed ${at}` };
};

const watchedWords = (tend: Tend, ref: PrRef, record: PrRecord): string =>
  tenderOf(tend, record.tending) !== null && record.tending?.watching === true
    ? ""
    : ` Nobody tends #${ref.number} now, so it waits until someone takes it with pr.take.`;

export const hold = async (
  tend: Tend,
  ref: PrRef,
  asking: readonly string[],
  why: string,
  notAsked: { readonly [field: string]: Json },
): Promise<Wrote> => {
  const kept = await tend.store.update(heldKey(ref), (was) => {
    const before = heldOf(was);
    return [...before, ...asking.filter((one) => !among(before, one))];
  });
  if (kept.kind !== "written")
    return {
      kind: "refused",
      missingPull: false,
      refusing: "unreachable",
      why: `${why}, and Tend could not keep the request to ask ${together(asking)} after it, so nobody was asked`,
    };
  const record = await readRecord(tend, ref);
  return wrote({
    requested: [],
    held: [...asking],
    afterBot: `${why}. People are asked after the review bot here, so Tend asks ${together(asking)} by itself once the bot reviewed the head and nothing it found is owed, or once it left Tend's ${MOST_ASKS} asks at the head unanswered.${record.kind === "kept" ? watchedWords(tend, ref, record.record) : ""}`,
    ...notAsked,
  });
};

export const release = async (
  tend: Pick<Tend, "store">,
  ref: PrRef,
  sent: readonly string[],
): Promise<void> => {
  const key = heldKey(ref);
  if (heldOf(await tend.store.get(key)).length === 0) return;
  await tend.store.update(key, (was) => {
    const left = heldOf(was).filter((one) => !among(sent, one));
    return left.length === 0 ? null : left;
  });
};

export const heldDue = (
  facts: PrFacts,
  kept: (key: string) => Json | null,
  pull: PrRef,
): readonly string[] =>
  facts.state === "open"
    ? heldOf(kept(heldKey(pull))).filter(
        (one) => !among(facts.requestedReviewers, one),
      )
    : [];
