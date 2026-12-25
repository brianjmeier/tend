import {
  decodeWith,
  flag,
  list,
  nullable,
  struct,
  text,
  whole,
  type Answer,
  type Json,
  type Tend,
} from "tend";

import {
  dismissedByPerson,
  dismissedByTend,
  type MergeMethod,
  type PrFacts,
  type Review,
} from "../github/facts";
import { byWatch } from "./acting";
import { among, askedKey, askedOf, dueOf, type Asked } from "./asked";
import { ridingWords, type Local, type Riding } from "./at-write";
import { openAt } from "./blocks";
import { gates, standingChangeRequests } from "./gates";
import type { MergeHow, MergeWay } from "./landing";
import { outvotedChangeRequests } from "./outvoted";
import type { PrRef, Refused } from "./reads";
import { keyOf, type PrRecord } from "./record";
import { rulingsOf, type Rulings } from "./rulings";
import { together } from "./reviewers";
import { named, short, wrote, type Wrote } from "./send";
import { forTender } from "./tender";
import { heldBy, judgingOf } from "./yes";

export type Attempt = {
  readonly review: string;
  readonly head: string;
  readonly at: number;
};

export type Evidence = {
  readonly facts: PrFacts;
  readonly record: PrRecord;
  readonly riding: Riding;
  readonly attempts: readonly Attempt[];
  readonly rulings: Rulings;
  readonly tender: boolean;
  readonly asked: Asked;
  readonly now: number;
  /** What the change's own agreement still holds, in words. */
  readonly own: readonly string[];
};

export type WaitOn = "train" | "blocks" | "gates" | "method" | "asks";

export type Plan =
  | { readonly kind: "dismiss"; readonly review: Review; readonly head: string }
  | { readonly kind: "land"; readonly head: string; readonly how: MergeWay }
  | { readonly kind: "wait"; readonly on: WaitOn; readonly why: string }
  | { readonly kind: "none" };

const NONE: Plan = { kind: "none" };

const wait = (on: WaitOn, why: string): Plan => ({ kind: "wait", on, why });

const HOWS: Readonly<Record<MergeMethod, MergeHow>> = {
  MERGE: "merge",
  SQUASH: "squash",
  REBASE: "rebase",
};

type Method =
  | { readonly kind: "known"; readonly how: MergeWay }
  | { readonly kind: "unknown"; readonly why: string };

const methodOf = (facts: PrFacts): Method => {
  if (facts.mergeQueue) return { kind: "known", how: "queue" };
  if (facts.autoMergeMethod !== null)
    return { kind: "known", how: HOWS[facts.autoMergeMethod] };
  const allowed = facts.mergeMethods;
  if (allowed === null)
    return {
      kind: "unknown",
      why: "GitHub did not say which merge methods the repository allows",
    };
  const only = allowed.length === 1 ? allowed[0] : undefined;
  if (only !== undefined) return { kind: "known", how: HOWS[only] };
  return {
    kind: "unknown",
    why:
      allowed.length === 0
        ? "GitHub says the repository allows no merge method"
        : `the repository allows ${allowed.map((one) => HOWS[one]).join(", ")}, and no auto-merge says which`,
  };
};

export const attempted = (
  attempts: readonly Attempt[],
  review: string,
  head: string,
): boolean =>
  attempts.some((one) => one.review === review && one.head === head);

const answeredForTend = (evidence: Evidence, review: Review): boolean =>
  review.state === "CHANGES_REQUESTED" ||
  (dismissedByTend(evidence.facts, review.id) &&
    attempted(evidence.attempts, review.id, evidence.facts.head));

export const outvotedOpen = (
  facts: PrFacts,
  rulings: Rulings,
): readonly Review[] =>
  outvotedChangeRequests(facts, rulings).filter(
    (review) => !dismissedByPerson(facts, review.id),
  );

export const askedAgainOf = (
  facts: PrFacts,
  rulings: Rulings,
  asked: Asked,
): readonly string[] => {
  if (!rulings.dismissalListsFindings || facts.state !== "open") return [];
  const dismissed = outvotedOpen(facts, rulings).flatMap((review) =>
    review.by !== null && dismissedByTend(facts, review.id)
      ? [review.by.login]
      : [],
  );
  return dueOf(facts, asked).filter((login) => among(dismissed, login));
};

export const plan = (evidence: Evidence): Plan => {
  const { facts, rulings } = evidence;
  if (
    facts.state !== "open" ||
    facts.queuePosition !== null ||
    !evidence.tender
  )
    return NONE;
  const outvoted = outvotedOpen(facts, rulings);
  if (
    outvoted.length === 0 ||
    !outvoted.every((review) => answeredForTend(evidence, review))
  )
    return NONE;
  if (
    standingChangeRequests(facts).some((review) => !outvoted.includes(review))
  )
    return NONE;
  const pending = outvoted.filter(
    (review) => review.state === "CHANGES_REQUESTED",
  );
  if (pending.length === 0 && facts.decision === "CHANGES_REQUESTED")
    return NONE;
  if (evidence.riding !== "free")
    return wait("train", ridingWords(facts.number, evidence.riding));
  if (openAt(evidence.record.blocked, facts.head).length > 0)
    return wait(
      "blocks",
      `#${facts.number} waits for something at this head, and pr.view says what`,
    );
  const shut = gates(facts, rulings, evidence.now).gates.filter(
    (one) => !one.passes && one.gate !== "changesAnswered",
  );
  if (shut.length > 0 || evidence.own.length > 0)
    return wait(
      "gates",
      [...evidence.own, ...shut.map((one) => one.why)].join("; "),
    );
  const method = methodOf(facts);
  if (method.kind === "unknown") return wait("method", method.why);
  const first = pending[0];
  if (first !== undefined)
    return { kind: "dismiss", review: first, head: facts.head };
  const asking = askedAgainOf(facts, rulings, evidence.asked);
  return asking.length === 0
    ? { kind: "land", head: facts.head, how: method.how }
    : wait(
        "asks",
        `Tend asks ${together(asking.map((login) => `@${login}`))} to review #${facts.number} again before it lands`,
      );
};

const ATTEMPT_PREFIX = "outvoted-attempt:";

const attemptKey = (ref: PrRef): string => `${ATTEMPT_PREFIX}${keyOf(ref)}`;

const attemptList = list(
  struct<Attempt>({ review: text, head: text, at: whole }),
);

const attemptsIn = (kept: Json | null): readonly Attempt[] => {
  const read = decodeWith(attemptList, kept);
  return read.kind === "decoded" ? read.value : [];
};

export const attemptClaimed = (
  local: Local,
  review: string,
  head: string,
  at: number,
): ReadonlyMap<string, Json | null> => {
  const now = attemptsIn(local.kept(attemptKey(local.pull))).filter(
    (one) => one.head === head && one.review !== review,
  );
  return new Map([
    [attemptKey(local.pull), [...now, { review, head, at }] as unknown as Json],
  ]);
};

export const keepOnly = async <T>(
  tend: Pick<Tend, "store">,
  key: string,
  read: (kept: Json | null) => readonly T[],
  keep: (one: T) => boolean,
): Promise<void> => {
  if (read(await tend.store.get(key)).every(keep)) return;
  await tend.store.update(key, (now) => {
    const left = read(now).filter(keep);
    return left.length === 0 ? null : (left as unknown as Json);
  });
};

export const dropAttempt = (
  tend: Pick<Tend, "store">,
  ref: PrRef,
  review: string,
  head: string,
): Promise<void> =>
  keepOnly(
    tend,
    attemptKey(ref),
    attemptsIn,
    (one) => one.review !== review || one.head !== head,
  );

export const pruneAttempts = (
  tend: Pick<Tend, "store">,
  ref: PrRef,
  head: string,
): Promise<void> =>
  keepOnly(tend, attemptKey(ref), attemptsIn, (one) => one.head === head);

export const stepsKey = (ref: PrRef): string => `outvoted-steps:${keyOf(ref)}`;

export type Step = {
  readonly head: string;
  readonly write: string;
  readonly saidNo: string | null;
  readonly stopped: boolean;
  readonly tries: number;
};

const stepList = list(
  struct<Step>({
    head: text,
    write: text,
    saidNo: nullable(text),
    stopped: flag,
    tries: whole,
  }),
);

export const stepsIn = (kept: Json | null): readonly Step[] => {
  const read = decodeWith(stepList, kept);
  return read.kind === "decoded" ? read.value : [];
};

export const untried = (head: string, write: string): Step => ({
  head,
  write,
  saidNo: null,
  stopped: false,
  tries: 0,
});

export const LAND = "land";

export type Acting = Extract<Plan, { readonly kind: "dismiss" | "land" }>;

export const acts = (shown: Plan): shown is Acting =>
  shown.kind === "dismiss" || shown.kind === "land";

export const writeOf = (shown: Acting): string =>
  shown.kind === "land" ? LAND : shown.review.id;

export const stepExpected = (
  local: Local,
  shown: Plan,
  head: string,
): boolean => {
  if (!acts(shown)) return false;
  const write = writeOf(shown);
  const step =
    stepsIn(local.kept(stepsKey(local.pull))).find(
      (one) => one.head === head && one.write === write,
    ) ?? untried(head, write);
  return step.saidNo === null && !step.stopped;
};

const ownWords = (
  tend: Tend,
  local: Local,
  facts: PrFacts,
  rulings: Rulings,
): readonly string[] => {
  const judging = judgingOf(
    local.kept,
    local.pull,
    local.record,
    facts,
    rulings,
    tend.world.clock.now(),
  );
  return "kind" in judging ? [judging.why] : heldBy(judging);
};

export const evidenceAt = (
  tend: Tend,
  local: Local,
  facts: PrFacts,
  rulings: Rulings,
): Evidence => ({
  own: ownWords(tend, local, facts, rulings),
  facts,
  record: local.record,
  riding: local.riding,
  attempts: attemptsIn(local.kept(attemptKey(local.pull))),
  rulings,
  tender: forTender(tend, local.record),
  asked: askedOf(local.kept(askedKey(local.pull))),
  now: tend.world.clock.now(),
});

export const leftWords = (ref: PrRef): string =>
  `the watch's Tendy no longer tends ${named(ref)}`;

export type Unmoved = "changed" | "githubSaidNo";

const UNMOVED: readonly Unmoved[] = ["changed", "githubSaidNo"];

export const unmoved = (because: Unmoved, why: string): Wrote =>
  wrote({ nothingDone: why, because });

export const watchNo = (tend: Tend, no: Refused): Wrote =>
  byWatch(tend) && no.refusing === "denied"
    ? unmoved("githubSaidNo", no.why)
    : no;

export const unmovedOf = (
  answer: Answer,
): { readonly because: Unmoved; readonly why: string } | null => {
  if (answer.kind !== "done") return null;
  const done = answer.done as { readonly [field: string]: Json };
  const because = UNMOVED.find((one) => one === done["because"]);
  return because === undefined || typeof done["nothingDone"] !== "string"
    ? null
    : { because, why: done["nothingDone"] };
};

export const planWords = (shown: Plan): string => {
  if (shown.kind === "dismiss")
    return `it would dismiss review ${shown.review.id} at ${short(shown.head)}`;
  if (shown.kind === "land") return `it would land it at ${short(shown.head)}`;
  return shown.kind === "wait"
    ? shown.why
    : "nothing is Tend's to do by itself";
};

export const replanned = (
  tend: Tend,
  local: Local,
  ref: PrRef,
  facts: PrFacts,
  matches: (now: Plan) => boolean,
  wanted: string,
  done: string,
): Wrote | null => {
  const ruled = rulingsOf(tend);
  if (ruled.kind === "refused")
    return unmoved(
      "changed",
      `pr's settings do not read, so Tend cannot judge ${named(ref)} again: ${ruled.refusal.why}; nothing was ${done}`,
    );
  const now = plan(evidenceAt(tend, local, facts, ruled.rulings));
  return matches(now)
    ? null
    : unmoved(
        "changed",
        `${named(ref)} at ${short(facts.head)}: ${planWords(now)}, not ${wanted}; nothing was ${done}`,
      );
};
