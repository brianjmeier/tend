import {
  decodeWith,
  list,
  outcomeOf,
  tellOnce,
  text,
  type Answer,
  type Json,
  type Outcome,
  type Tend,
} from "tend";

import { fixOf } from "../garden/voice";
import { client } from "../github/client";
import {
  AT_ANY_HEAD,
  foundOf,
  mention,
  sameIdentity,
  type PrFacts,
  type Review,
  type Thread,
} from "../github/facts";
import { inert } from "./blocks";
import { outvotedWords } from "./outvoted";
import { localNow } from "./at-write";
import {
  acts,
  dropAttempt,
  evidenceAt,
  keepOnly,
  LAND,
  plan,
  pruneAttempts,
  stepsIn,
  stepsKey,
  untried,
  unmovedOf,
  writeOf,
  type Plan,
  type Step,
} from "./outvoted-plan";
import { failedOf, fresh, SETTLED, type PrRef } from "./reads";
import { keyOf } from "./record";
import type { Rulings } from "./rulings";
import { sentence, short } from "./send";
import { callerOf, forTender, type Tended } from "./tender";

const METHOD = "method";

const toldKey = (ref: PrRef): string => `outvoted-refused:${keyOf(ref)}`;

const stepAt = async (
  tend: Tend,
  ref: PrRef,
  head: string,
  write: string,
): Promise<Step> =>
  stepsIn(await tend.store.get(stepsKey(ref))).find(
    (one) => one.head === head && one.write === write,
  ) ?? untried(head, write);

const idle = (step: Step): boolean =>
  step.saidNo === null && !step.stopped && step.tries === 0;

const keptStep = async (
  tend: Tend,
  ref: PrRef,
  head: string,
  write: string,
  move: (step: Step) => Step,
): Promise<Step | null> => {
  const moved = { step: untried(head, write) };
  const kept = await tend.store.update(stepsKey(ref), (now) => {
    const atHead = stepsIn(now).filter((one) => one.head === head);
    moved.step = move(
      atHead.find((one) => one.write === write) ?? untried(head, write),
    );
    const others = atHead.filter((one) => one.write !== write);
    return (idle(moved.step)
      ? others
      : [...others, moved.step]) as unknown as Json;
  });
  return kept.kind === "written" ? moved.step : null;
};

const TOLD_AFTER_TRIES = 3;

const entryOf = (head: string, write: string): string => `${head} ${write}`;

const toldIn = (kept: Json | null): readonly string[] => {
  const read = decodeWith(list(text), kept);
  return read.kind === "decoded" ? read.value : [];
};

const unreached = (why: string): Outcome =>
  failedOf({ refusing: "unreachable", why });

export type Landed = { readonly outcome: Outcome; readonly wrote: boolean };

const landed = (outcome: Outcome, wrote: boolean): Landed => ({
  outcome,
  wrote,
});

const MOST_FINDINGS = 20;

const fixedWords = (thread: Thread): string => {
  const fix = thread.tendSaid === null ? null : fixOf(thread.tendSaid);
  return fix === null ? "no fix was named" : inert(fix);
};

const findingOf = (facts: PrFacts, thread: Thread): readonly string[] => {
  const found = foundOf(facts, AT_ANY_HEAD, `thread:${thread.id}`);
  return found === null
    ? []
    : [
        `- ${found.shown.where}, ${thread.resolved ? "resolved" : "not resolved"}, ${fixedWords(thread)}`,
      ];
};

const findingsOf = (facts: PrFacts, review: Review): readonly string[] => {
  const by = review.by;
  const threads =
    by === null
      ? []
      : facts.threads.filter((thread) => sameIdentity(thread.openedBy, by));
  const listed = threads
    .slice(0, MOST_FINDINGS)
    .flatMap((thread) => findingOf(facts, thread));
  const more =
    threads.length > MOST_FINDINGS
      ? [`- and ${threads.length - MOST_FINDINGS} more threads`]
      : [];
  if (listed.length > 0) return [...listed, ...more];
  return [
    review.body.trim() === ""
      ? "- the change request gave no finding in words"
      : "- the change request's own words",
  ];
};

const findingsWords = (facts: PrFacts, review: Review): string =>
  [
    `${mention(review.by)}'s findings:`,
    ...findingsOf(facts, review),
    `The commits pushed since ${short(review.head ?? "")}: ${facts.url}/files/${review.head ?? ""}..${facts.head}`,
  ].join("\n");

const dismissal = (
  facts: PrFacts,
  rulings: Rulings,
  review: Review,
): string => {
  const outvoted = `Outvoted: this change request was made on ${short(review.head ?? "")}, and ${outvotedWords(facts, rulings)}.`;
  return rulings.dismissalListsFindings
    ? `${outvoted}\n\n${findingsWords(facts, review)}`
    : outvoted;
};

const notDoneWords = (
  tended: Tended,
  head: string,
  what: string,
  why: string,
): string =>
  `Tend could not ${what} on ${tended.link} at ${short(head)}: ${sentence(why)} Tend does not try that again at this head.`;

const triedWords = (
  tended: Tended,
  head: string,
  what: string,
  tries: number,
  why: string,
): string =>
  `Tend has tried ${tries} times to ${what} on ${tended.link} at ${short(head)}, and it has not gone through: ${sentence(why)} Tend tries again on each look.`;

const methodWords = (tended: Tended, head: string, why: string): string =>
  `Tend would dismiss an outvoted change request on ${tended.link} at ${short(head)} and land it, but ${why}, so Tend does neither and leaves it to you: ask the person to land it, or to turn auto-merge on with the method they mean.`;

const told = async (
  tend: Tend,
  tended: Tended,
  head: string,
  entry: string,
  words: string,
): Promise<Outcome> => {
  const me = callerOf(tend);
  const local = await localNow(tend, tended);
  if (
    me === null ||
    local.kind === "refused" ||
    !forTender(tend, local.value.record)
  )
    return SETTLED;
  const said = await tellOnce(
    tend,
    toldKey(tended),
    me,
    entryOf(head, entry),
    words,
  );
  if (said.kind === "unsaid")
    return unreached(
      `${tended.link}: Tend could not tell its tender: ${said.why}`,
    );
  return said.kind === "unkept"
    ? unreached(
        `${tended.link}: Tend told its tender and could not keep that it did`,
      )
    : SETTLED;
};

const saidNo = async (
  tend: Tend,
  tended: Tended,
  head: string,
  write: string,
  words: string,
): Promise<Outcome> => {
  const kept = await keptStep(tend, tended, head, write, (step) => ({
    ...step,
    saidNo: words,
  }));
  const outcome = await told(tend, tended, head, write, words);
  return kept !== null
    ? outcome
    : unreached(
        `${tended.link}: GitHub answered no, and Tend could not keep that it did, so the next look sends it again`,
      );
};

const notThrough = (
  tend: Tend,
  tended: Tended,
  step: Step | null,
  what: string,
  why: string,
): Promise<Outcome> =>
  step === null || step.tries < TOLD_AFTER_TRIES
    ? Promise.resolve(SETTLED)
    : told(
        tend,
        tended,
        step.head,
        `${step.write} tried`,
        triedWords(tended, step.head, what, step.tries, why),
      );

const refOf = (tended: Tended) => ({
  owner: tended.owner,
  repo: tended.repo,
  number: tended.number,
});

type Since = "dismissed" | "moved" | "stands";

const sinceNo = async (
  tend: Tend,
  tended: Tended,
  head: string,
  review: Review,
): Promise<Since> => {
  const again = await fresh(client(tend), tended, "all");
  if (again.kind !== "found") return "stands";
  if (
    again.facts.reviews.some(
      (one) => one.id === review.id && one.state === "DISMISSED",
    )
  )
    return "dismissed";
  return again.facts.head === head ? "stands" : "moved";
};

type Judged =
  | { readonly kind: "judged"; readonly facts: PrFacts; readonly plan: Plan }
  | { readonly kind: "left"; readonly outcome: Outcome };

const judged = async (
  tend: Tend,
  tended: Tended,
  facts: PrFacts,
  rulings: Rulings,
): Promise<Judged> => {
  const local = await localNow(tend, tended);
  return local.kind === "refused"
    ? { kind: "left", outcome: failedOf(local) }
    : {
        kind: "judged",
        facts,
        plan: plan(evidenceAt(tend, local.value, facts, rulings)),
      };
};

const judgedNow = async (
  tend: Tend,
  tended: Tended,
  rulings: Rulings,
): Promise<Judged> => {
  const again = await fresh(client(tend), tended, "all");
  if (again.kind !== "found")
    return {
      kind: "left",
      outcome: again.missingPull ? SETTLED : failedOf(again),
    };
  return judged(tend, tended, again.facts, rulings);
};

type Read = "done" | "changed" | "saidNo" | "unsure" | "held" | "stopped";

const readOf = (answer: Answer): Read => {
  const left = unmovedOf(answer);
  if (left !== null) return left.because === "changed" ? "changed" : "saidNo";
  if (answer.kind === "done") return "done";
  if (answer.kind === "queued") return "held";
  return answer.refusal.kind.kind === "unreachable" ? "unsure" : "stopped";
};

type Called = { readonly read: Read; readonly step: Step | null };

const judgedCall = async (
  tend: Tend,
  tended: Tended,
  head: string,
  write: string,
  answer: Answer,
): Promise<Called> => {
  const read = readOf(answer);
  const step = await keptStep(tend, tended, head, write, (was) => ({
    ...was,
    stopped: read === "held" ? was.stopped : read === "stopped",
    tries: read === "unsure" ? was.tries + 1 : read === "done" ? 0 : was.tries,
  }));
  return { read, step };
};

const whyOf = (answer: Answer): string =>
  unmovedOf(answer)?.why ??
  (answer.kind === "refused" ? answer.refusal.why : "");

const methodWait = (
  tend: Tend,
  tended: Tended,
  facts: PrFacts,
  shown: Plan,
): Promise<Outcome> =>
  shown.kind === "wait" && shown.on === "method"
    ? told(
        tend,
        tended,
        facts.head,
        METHOD,
        methodWords(tended, facts.head, shown.why),
      )
    : Promise.resolve(SETTLED);

const steps = async (
  tend: Tend,
  tended: Tended,
  rulings: Rulings,
): Promise<Landed> => {
  const sent: string[] = [];
  let wrote = false;
  for (;;) {
    const now = await judgedNow(tend, tended, rulings);
    if (now.kind === "left") return landed(now.outcome, wrote);
    const step = now.plan;
    if (!acts(step))
      return landed(await methodWait(tend, tended, now.facts, step), wrote);
    const before = await stepAt(tend, tended, now.facts.head, writeOf(step));
    if (before.saidNo !== null)
      return landed(
        await told(tend, tended, before.head, before.write, before.saidNo),
        wrote,
      );
    if (step.kind === "land") {
      const answer = await tend.call("pr.merge", {
        ...refOf(tended),
        how: step.how,
        head: step.head,
        adr: false,
        expectedTender: null,
      });
      const { read, step: kept } = await judgedCall(
        tend,
        tended,
        step.head,
        LAND,
        answer,
      );
      if (read === "saidNo")
        return landed(
          await saidNo(
            tend,
            tended,
            step.head,
            LAND,
            notDoneWords(tended, step.head, "land it", whyOf(answer)),
          ),
          wrote,
        );
      if (read === "stopped" || read === "held")
        return landed(outcomeOf(answer), wrote);
      if (read === "unsure")
        return landed(
          await notThrough(tend, tended, kept, "land it", whyOf(answer)),
          true,
        );
      return landed(SETTLED, wrote || read === "done");
    }
    if (sent.includes(step.review.id)) return landed(SETTLED, wrote);
    sent.push(step.review.id);
    const answer = await tend.call("pr.dismiss", {
      ...refOf(tended),
      review: step.review.id,
      head: step.head,
      message: dismissal(now.facts, rulings, step.review),
    });
    const dismissWords = `dismiss ${mention(step.review.by)}'s outvoted change request`;
    const { read, step: kept } = await judgedCall(
      tend,
      tended,
      step.head,
      step.review.id,
      answer,
    );
    if (read === "stopped" || read === "held")
      return landed(outcomeOf(answer), wrote);
    if (read === "changed") return landed(SETTLED, wrote);
    if (read === "unsure")
      return landed(
        await notThrough(tend, tended, kept, dismissWords, whyOf(answer)),
        true,
      );
    if (read === "saidNo") {
      const since = await sinceNo(tend, tended, step.head, step.review);
      if (since !== "dismissed")
        await dropAttempt(tend, tended, step.review.id, step.head);
      if (since === "moved") return landed(SETTLED, wrote);
      if (since === "stands")
        return landed(
          await saidNo(
            tend,
            tended,
            step.head,
            step.review.id,
            notDoneWords(tended, step.head, dismissWords, whyOf(answer)),
          ),
          wrote,
        );
    }
    wrote = true;
  }
};

export const landOutvoted = async (
  tend: Tend,
  tended: Tended,
  facts: PrFacts,
  rulings: Rulings,
): Promise<Landed> => {
  await pruneAttempts(tend, tended, facts.head);
  await keepOnly(tend, toldKey(tended), toldIn, (entry) =>
    entry.startsWith(entryOf(facts.head, "")),
  );
  await keepOnly(
    tend,
    stepsKey(tended),
    stepsIn,
    (one) => one.head === facts.head,
  );
  const first = await judged(tend, tended, facts, rulings);
  if (first.kind === "left") return landed(first.outcome, false);
  if (!acts(first.plan))
    return landed(await methodWait(tend, tended, facts, first.plan), false);
  return steps(tend, tended, rulings);
};
