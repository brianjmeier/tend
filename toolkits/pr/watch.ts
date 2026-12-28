import {
  callerOf,
  refusal,
  type ListenerDeclaration,
  type Outcome,
  type Tend,
  type TendyId,
} from "tend";

import { lookRefusing } from "../github/client";
import type { PrFacts } from "../github/facts";
import { askAgain } from "./asking";
import { changeEnded } from "./ended";
import { landOutvoted } from "./outvoted-landing";
import { WATCH } from "./acting";
import {
  forTender,
  linkOf,
  known,
  lookInTurn,
  tendedOf,
  type Tended,
} from "./tender";
import { BOT_NUDGE } from "./landing";
import { askOnClock, resolveOnClockFrom, settingOf } from "./nudge";
import {
  expiredOf,
  owedFindings,
  upstreamWords,
  WAIT_LASTS_WORDS,
  type Debt,
  type Owing,
} from "./owes";
import type { Upstream } from "./blocks";
import {
  failedOf,
  forLook,
  fresh,
  SETTLED,
  TELLING,
  type PrRef,
} from "./reads";
import { changeAt, keyOf, readRecord, type PrRecord } from "./record";
import { endStale, staleReadings } from "./reading";
import { together } from "./reviewers";
import { reviewersWait } from "./reviewing";
import { BOT_ASK, rulingsOf, type Rulings } from "./rulings";
import { named } from "./send";
import { markStand, standOf } from "./stand";
import { promiseWaits } from "./upstream";
import { waitsNow } from "./waits";
import { askYes, judgingNow } from "./yes";

export const WATCH_LOOK_MS = 15 * 60_000;

const NEEDS: { readonly [K in Owing]: string } = {
  fix: "fixes",
  answer: "answers",
  rebase: "rebase",
};

// The words open with what the pull request still needs, up to the colon: a name for the work that reads on its own.
const tenderOwesWords = (
  pull: PrRef,
  debts: readonly Debt[],
  expired: readonly Upstream[],
): string =>
  `the ${together([...new Set(debts.map((debt) => NEEDS[debt.owes]))])} ${named(pull)} still needs: ${debts.map((debt) => debt.why).join("; ")}. ${expired.length === 0 ? "" : `It has waited for ${upstreamWords(expired)} longer than ${WAIT_LASTS_WORDS}, so this is owed again. `}Read what it owes at ${linkOf(pull)} with \`pr.owes\` and do it, or, if it must wait for a ticket or pull request to land first, say which with \`pr.waitFor\`; if the person said to take it up at a later time, propose \`garden.snooze\` of your garden until then.`;

const debtsOf = (
  facts: PrFacts,
  record: PrRecord,
  rulings: Rulings,
  now: number,
): readonly Debt[] => {
  const { owed } = owedFindings(facts, rulings, record, now);
  return owed.kind === "owed" ? owed.debts : [];
};

const recordOwed = async (
  tend: Tend,
  me: TendyId,
  tended: Tended,
  debts: readonly Debt[],
  head: string,
  expired: readonly Upstream[],
): Promise<Outcome> => {
  const key = keyOf(tended);
  const answer =
    debts.length === 0
      ? await tend.settled(me, key)
      : await tend.assign(me, tenderOwesWords(tended, debts, expired), {
          key,
          generation: [
            head,
            ...debts.map((debt) => debt.id).sort(),
            ...(expired.length === 0
              ? []
              : [`expired:${upstreamWords(expired)}`]),
          ].join(" "),
          quiet: true,
        });
  return answer.kind === "refused"
    ? { kind: "failed", refusal: answer.refusal }
    : SETTLED;
};

const asksOnClock = (
  tend: Tend,
  tended: Tended,
  facts: PrFacts,
  record: PrRecord,
): Promise<Outcome> => {
  const ask = settingOf(tend, BOT_ASK);
  const resolve = settingOf(tend, BOT_NUDGE);
  if (ask !== "") return askOnClock(tend, tended, facts, record, ask, resolve);
  return resolve === ""
    ? Promise.resolve(SETTLED)
    : resolveOnClockFrom(tend, tended, facts, record);
};

const afterWrites = async (
  tend: Tend,
  tended: Tended,
  facts: PrFacts,
  wrote: boolean,
): Promise<PrFacts | null> => {
  if (!wrote) return facts;
  const again = await fresh(tend, tended, "all");
  return again.kind === "found" ? again.facts : null;
};

const yesAsked = async (
  tend: Tend,
  tended: Tended,
  facts: PrFacts,
  record: PrRecord,
  rulings: Rulings,
): Promise<Outcome | null> => {
  const judging = await judgingNow(tend, tended, record, facts, rulings);
  if ("kind" in judging) return failedOf(judging);
  const asked = await askYes(tend, tended, record.tending, judging);
  if (asked.kind === "refused")
    return { kind: "failed", refusal: asked.refusal };
  return judging.unread === null
    ? null
    : {
        kind: "failed",
        refusal: refusal(
          lookRefusing(tend, "look"),
          `${named(tended)}: ${judging.unread}`,
        ),
      };
};

const watch = async (tend: Tend, tended: Tended): Promise<Outcome> => {
  const found = await forLook(tend, tended, TELLING);
  if (found.kind === "delayed") return SETTLED;
  if (found.kind !== "found")
    return found.missingPull ? SETTLED : failedOf(found);
  const ruled = rulingsOf(tend);
  if (ruled.kind === "refused")
    return { kind: "failed", refusal: ruled.refusal };
  const landed = await landOutvoted(tend, tended, found.facts, ruled.rulings);
  const facts = await afterWrites(tend, tended, found.facts, landed.wrote);
  if (facts === null) return landed.outcome;
  const kept = await readRecord(tend, tended);
  if (kept.kind === "refused") return failedOf(kept);
  const outcomes = [
    landed.outcome,
    await asksOnClock(tend, tended, facts, kept.record),
    await askAgain(tend, tended, facts, ruled.rulings),
  ];
  const now = await readRecord(tend, tended);
  const me = callerOf(tend);
  if (now.kind === "kept" && me !== null && forTender(tend, now.record)) {
    if (now.record.tending?.fork !== facts.fork) {
      const known = await changeAt(tend, keyOf(tended), (record) => ({
        record:
          record.tending === null
            ? record
            : { ...record, tending: { ...record.tending, fork: facts.fork } },
        value: null,
      }));
      if (known.kind === "refused") return failedOf(known);
    }
    const asked = await yesAsked(
      tend,
      tended,
      facts,
      now.record,
      ruled.rulings,
    );
    if (asked !== null) outcomes.push(asked);
    if (facts.state === "open") {
      await markStand(
        tend,
        tended,
        standOf(
          me,
          tend.world.clock.now(),
          facts,
          ruled.rulings,
          await waitsNow(tend, tended, facts, now.record, ruled.rulings),
        ),
      );
      await reviewersWait(tend, tended, facts.url, true);
    } else {
      const stayed = await changeEnded(tend, tended, now.record.tending, facts);
      if (stayed !== null) outcomes.push(failedOf(stayed));
    }
    const owed = await recordOwed(
      tend,
      me,
      tended,
      debtsOf(facts, now.record, ruled.rulings, tend.world.clock.now()),
      facts.head,
      expiredOf(now.record, tend.world.clock.now()),
    );
    outcomes.push(owed);
    await promiseWaits(tend, tended, now.record, facts.state === "open");
    if (
      facts.state !== "open" &&
      outcomes.every((one) => one.kind === "settled")
    ) {
      const stopped = await changeAt(tend, keyOf(tended), (record) => ({
        record:
          record.tending?.tendy === me
            ? { ...record, tending: { ...record.tending, watching: false } }
            : record,
        value: null,
      }));
      if (stopped.kind === "refused") return failedOf(stopped);
    }
  }
  return outcomes.find((outcome) => outcome.kind !== "settled") ?? SETTLED;
};

const watchAll = async (
  tend: Tend,
  tended: readonly Tended[],
): Promise<Outcome> => {
  const me = callerOf(tend);
  if (me === null) return SETTLED;
  const outcomes = await lookInTurn<Tended, Outcome>(
    tend,
    `watch:next:${me}`,
    tended,
    keyOf,
    (one) => watch(tend, one),
    {
      kind: "failed",
      refusal: refusal(
        "unreachable",
        "pr could not keep which pull request to watch next",
      ),
    },
  );
  return outcomes.find((outcome) => outcome.kind !== "settled") ?? SETTLED;
};

type Watched = {
  readonly tended: readonly Tended[];
  readonly stale: readonly Tended[];
};

const watchedNow = async (tend: Tend): Promise<Watched | null> => {
  const me = callerOf(tend);
  if (me === null) return null;
  const tended = (await known(tend)).flatMap(({ tending }) =>
    tending.tendy === me && tending.watching ? [tendedOf(tending.pull)] : [],
  );
  const stale = await staleReadings(tend);
  return tended.length === 0 && stale.length === 0 ? null : { tended, stale };
};

const watchThen = async (tend: Tend, watched: Watched): Promise<Outcome> => {
  const outcomes = [
    await endStale(tend, watched.stale),
    await watchAll(tend, watched.tended),
  ];
  return outcomes.find((outcome) => outcome.kind !== "settled") ?? SETTLED;
};

export const watching: ListenerDeclaration<Watched> = {
  id: WATCH,
  every: WATCH_LOOK_MS,
  when: watchedNow,
  then: watchThen,
};
