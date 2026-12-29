import { refusal, type Outcome, type Tend } from "tend";
import {
  agreementKey,
  changeOf,
  decodeAgreement,
  progressOf,
} from "./agreement";
import { reviewedAt } from "./explained";
import { askedNumbers } from "./card";
import { changeEnded } from "./ended";
import { failedOf, forLook, SETTLED, TELLING, type PrRef } from "./reads";
import { keyOf, readRecord } from "./record";
import { rulingsOf, type Rulings } from "./rulings";
import { lookInTurn, tenderOf } from "./tender";
import { asksNow, askYes, judgingNow } from "./yes";

type Repository = Pick<PrRef, "owner" | "repo">;

const askUntendedOne = async (
  tend: Tend,
  ref: PrRef,
  rulings: Rulings,
  needsPlan: boolean,
): Promise<Outcome> => {
  const read = await readRecord(tend, ref);
  if (read.kind === "refused") return failedOf(read);
  const { tending } = read.record;

  if (
    (!tending && !asksNow(tend, ref)) ||
    (!needsPlan && tenderOf(tend, tending) !== null)
  )
    return SETTLED;
  const found = await forLook(tend, ref, TELLING);
  if (found.kind === "delayed") return SETTLED;
  if (found.kind === "refused") return failedOf(found);
  const judging = await judgingNow(
    tend,
    ref,
    read.record,
    found.facts,
    rulings,
  );
  if ("kind" in judging) return failedOf(judging);
  const asked = await askYes(tend, ref, tending, progressOf(judging));
  const stayed = await changeEnded(tend, ref, tending, found.facts);
  if (stayed !== null) return failedOf(stayed);
  return asked.kind === "refused"
    ? { kind: "failed", refusal: asked.refusal }
    : SETTLED;
};

export const askUntended = async (
  tend: Tend,
  repo: Repository,
  pulls: readonly {
    readonly number: number;
    readonly head: string;
    readonly headRef: string;
    readonly fork: boolean;
  }[],
): Promise<Outcome> => {
  const ruled = rulingsOf(tend);
  if (ruled.kind === "refused")
    return { kind: "failed", refusal: ruled.refusal };
  const key = `manual-list:${repo.owner}/${repo.repo}`.toLowerCase();
  const read = tend.asksOpen();
  if (read.kind === "asks")
    for (const old of read.asks) {
      if (old.key !== key) continue;
      const closed = await tend.close(
        old.ask,
        "Tend will ask about the change itself before acting.",
        null,
      );
      if (closed.kind === "refused")
        return { kind: "failed", refusal: closed.refusal };
    }
  const needsPlan = new Set<number>();
  const candidates = await Promise.all(
    pulls.map(async (pull) => {
      const key = agreementKey(
        changeOf({ ...repo, number: pull.number }, pull),
      );
      const read = decodeAgreement(key, await tend.store.get(key));
      if (read.kind === "refused") return false;
      if (read.agreement.terms !== null)
        return reviewedAt(tend, key, read.agreement, pull.head);
      needsPlan.add(pull.number);
      return true;
    }),
  );
  const numbers = new Set([
    ...askedNumbers(tend, repo),
    ...pulls.filter((_, i) => candidates[i]).map((one) => one.number),
  ]);
  const outcomes = await lookInTurn<PrRef, Outcome>(
    tend,
    `untended:next:${key}`,
    [...numbers]
      .sort((one, other) => one - other)
      .map((number) => ({ ...repo, number })),
    keyOf,
    (ref) =>
      askUntendedOne(tend, ref, ruled.rulings, needsPlan.has(ref.number)),
    {
      kind: "failed",
      refusal: refusal(
        "unreachable",
        "pr could not keep which pull request to ask about next",
      ),
    },
  );
  return outcomes.find((one) => one.kind !== "settled") ?? SETTLED;
};
