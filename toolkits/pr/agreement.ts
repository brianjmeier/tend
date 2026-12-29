import {
  decodeWith,
  isRecord,
  list,
  nullable,
  struct,
  text,
  union,
  whole,
  words,
  type Decoder,
  type Json,
} from "tend";

import { sameLogin, type PrFacts } from "../github/facts";
import {
  approvalWords,
  botLogin,
  gates,
  isCiIn,
  landBlocks,
  standingChangeRequests,
  waitsForApprovals,
  type Gate,
  type GateName,
} from "./gates";
import type { Explaining } from "./explained";
import type { PrRef, Refused } from "./reads";
import type { Reasons } from "./record";
import { together } from "./reviewers";
import type { Rulings } from "./rulings";

export type Proof =
  | { readonly kind: "check"; readonly check: string }
  | { readonly kind: "shown"; readonly what: string };

export const NEED_WHYS = ["hazard", "undo", "choice"] as const;

export type NeedWhy = (typeof NEED_WHYS)[number];

export type Need = {
  readonly why: NeedWhy;
  readonly change?: { readonly before: string; readonly after: string };
  readonly what: string;
  readonly look: string;
  /** The files it is in, as paths where ** is any folders and * any name: a yes covers their content. */
  readonly files: readonly string[];
};

export type Safe = { readonly path: string; readonly why: string };

export type Terms = {
  readonly proof: readonly Proof[];
  readonly needsYou: readonly Need[];
  readonly safe: readonly Safe[];
  readonly by: string;
  readonly at: number;
};

export type Shown = {
  readonly what: string;
  readonly head: string;
  readonly evidence: string;
  readonly result?: string;
  readonly by: string;
  readonly at: number;
};

export const REVIEW_KINDS = ["asked", "accepted", "changes"] as const;

/** Where our own Reviewer stands on a change, on the terms it was asked about. */
export type OurReview = {
  readonly kind: (typeof REVIEW_KINDS)[number];
  readonly head: string;
  readonly round: number;
  readonly by: string | null;
  /** Whose Reviewer it is: once that garden ends, nobody is left to accept the change. */
  readonly garden: string;
  readonly terms: string;
};

/** What the person answered about one thing: covers names it, behind waits: where they keep waiting for a red check. A version that does not know that word passes over it. */
export type Yes = { readonly covers: string; readonly at: number };

/** The person looked and did not say yes: they are asked again at a new head. */
export type NotYet = { readonly head: string; readonly at: number };

/** A person’s auto-merge press kept by an earlier version. */
export type Pressed = {
  readonly head: string;
  readonly after: string | null;
  readonly covers: readonly string[];
};

export type Agreement = {
  readonly terms: Terms | null;
  readonly shown: readonly Shown[];
  readonly review: OurReview | null;
  readonly yes: readonly Yes[];
  readonly notYet: NotYet | null;
  readonly pressed: Pressed | null;
};

export const NO_AGREEMENT: Agreement = {
  terms: null,
  shown: [],
  review: null,
  yes: [],
  notYet: null,
  pressed: null,
};

export const AGREED_PREFIX = "agreed:";

export type Change = PrRef & Pick<PrFacts, "fork" | "headRef">;

const repositoryKey = (owner: string, repo: string): string =>
  `${AGREED_PREFIX}${owner.toLowerCase()}/${repo.toLowerCase()}`;

export const branchKey = (
  owner: string,
  repo: string,
  branch: string,
): string => `${repositoryKey(owner, repo)}:${branch}`;

/** Whether something agreed is kept under a key for a change of that repository. */
export const isAgreedIn = (
  key: string,
  { owner, repo }: Pick<PrRef, "owner" | "repo">,
): boolean => {
  const kept = repositoryKey(owner, repo);
  return key.startsWith(`${kept}:`) || key.startsWith(`${kept}#`);
};

export const changeOf = (
  ref: PrRef,
  { fork, headRef }: Pick<PrFacts, "fork" | "headRef">,
): Change => ({ ...ref, fork, headRef });

// A fork's branch may share its name with one of the repository's own, so a fork's change is known by its number.
export const agreementKey = (change: Change): string =>
  change.fork
    ? `${repositoryKey(change.owner, change.repo)}#${change.number}`
    : branchKey(change.owner, change.repo, change.headRef);

export const proofCodec = list(
  union<Proof>({ check: { check: text }, shown: { what: text } }),
);

const needFields = {
  why: words<NeedWhy>(NEED_WHYS),
  what: text,
  look: text,
  files: list(text),
};
const extended = <T>(
  field: keyof T,
  plain: Decoder<T>,
  full: Decoder<T>,
): Decoder<T> => ({
  decode: (value, where, refuse) =>
    (isRecord(value) && Object.hasOwn(value, field) ? full : plain).decode(
      value,
      where,
      refuse,
    ),
});
export const needsCodec = list(
  extended<Need>(
    "change",
    struct(needFields),
    struct<Required<Need>>({
      ...needFields,
      change: struct({ before: text, after: text }),
    }),
  ),
);

export const describesNeed = ({ what, change }: Need): string =>
  change === undefined ? what : `${change.before} → ${change.after}: ${what}`;

export const safeCodec = list(struct<Safe>({ path: text, why: text }));

const terms = struct<Terms>({
  proof: proofCodec,
  needsYou: needsCodec,
  safe: safeCodec,
  by: text,
  at: whole,
});

const shownFields = {
  what: text,
  head: text,
  evidence: text,
  by: text,
  at: whole,
};
const agreement = struct<Agreement>({
  terms: nullable(terms),
  shown: list(
    extended<Shown>(
      "result",
      struct(shownFields),
      struct<Required<Shown>>({ ...shownFields, result: text }),
    ),
  ),
  review: nullable(
    struct<OurReview>({
      kind: words<OurReview["kind"]>(REVIEW_KINDS),
      head: text,
      round: whole,
      by: nullable(text),
      garden: text,
      terms: text,
    }),
  ),
  yes: list(struct<Yes>({ covers: text, at: whole })),
  notYet: nullable(struct<NotYet>({ head: text, at: whole })),
  pressed: nullable(
    struct<Pressed>({ head: text, after: nullable(text), covers: list(text) }),
  ),
});

export type KeptAgreement =
  { readonly kind: "kept"; readonly agreement: Agreement } | Refused;

export const decodeAgreement = (
  key: string,
  value: Json | null,
): KeptAgreement => {
  if (value === null) return { kind: "kept", agreement: NO_AGREEMENT };
  const read = decodeWith(agreement, value);
  return read.kind === "decoded"
    ? { kind: "kept", agreement: read.value }
    : {
        kind: "refused",
        missingPull: false,
        refusing: "invalid",
        why: `what pr keeps under ${key} does not read as this version's agreement (${read.why}), so it is left as it is: a newer pr wrote it, or it was changed by hand`,
      };
};

export const termsId = (named: Terms | null): string =>
  named === null
    ? ""
    : JSON.stringify([named.proof, named.needsYou, named.safe]);

export const reviewRevision = (
  terms: Terms | null,
  explaining: Explaining,
): string => {
  const id = termsId(terms);
  return explaining.kind === "said" && explaining.picture?.kind === "drawn"
    ? JSON.stringify([id, explaining.picture])
    : id;
};

export const agreed = (kept: Agreement, named: Terms): Agreement => ({
  ...kept,
  terms: named,
});

export const shownAt = (kept: Agreement, one: Shown): Agreement => ({
  ...kept,
  shown: [...kept.shown.filter((had) => had.what !== one.what), one],
});

export const ourReview = (
  kept: Agreement,
  now: Omit<OurReview, "terms">,
  assignedTerms: string | null,
): Agreement => ({
  ...kept,
  review: { ...now, terms: assignedTerms ?? termsId(null) },
});

export type Who =
  | "tender"
  | "ourReviewer"
  | "ci"
  | "turn"
  | "bot"
  | "reviewer"
  | "person"
  | "queue"
  | "tend";

/** Who has a change, in the words every board says it in. */
export const WHO_HAS = {
  tender: "its Tendy",
  ourReviewer: "our Reviewer",
  ci: "checks",
  turn: "its turn",
  bot: "the review bot",
  reviewer: "people on GitHub",
  person: "you",
  queue: "merge queue",
  tend: "Tend",
} as const satisfies { readonly [W in Who]: string };

export type Hold = {
  readonly who: Who;
  readonly line: string;
  readonly holds: "draft" | "merge";
};

/** One thing the person says yes to. covers names what the yes is about, so the same thing is never asked twice and a new one is. */
export type Asking = {
  readonly detail?:
    | { readonly kind: "need"; readonly need: Need }
    | { readonly kind: "file"; readonly path: string }
    | { readonly kind: "unlisted" };
  readonly covers: string;
  readonly what: string;
  readonly look: string;
};

const EVERY_CHANGE = "every-change:";

/** An agreement is kept for the branch, so a yes to a change as such names its pull request. */
export const everyChangeCovers = (number: number): string =>
  `${EVERY_CHANGE}${number}`;

export const isToEveryChange = ({ covers }: Pick<Asking, "covers">): boolean =>
  covers.startsWith(EVERY_CHANGE);

/** What the person is told where their yes reaches further than the version they read about, or null where it does not. */
export const reachesFurther = (asks: readonly Asking[]): string | null =>
  asks.some(isToEveryChange)
    ? "Your yes also covers later changes to this pull request."
    : null;

const CHECK = "check:";

export const checkCovers = (head: string, name: string): string =>
  `${CHECK}${head}:${name}`;

export const isAboutCheck = ({ covers }: Pick<Asking, "covers">): boolean =>
  covers.startsWith(CHECK);

export const provenBy = (kept: Agreement, name: string): boolean =>
  kept.terms?.proof.some(
    (one) => one.kind === "check" && one.check === name,
  ) === true;

const WAITS = "waits:";

const waitsAbout = (covers: string): string => `${WAITS}${covers}`;

/** Leaves out what was answered in just these words. */
export const withoutYes = (
  kept: Agreement,
  covers: readonly string[],
): Agreement => ({
  ...kept,
  yes: kept.yes.filter((yes) => !covers.includes(yes.covers)),
});

// The later word about a thing counts.
const answered = (
  kept: Agreement,
  covers: readonly string[],
  at: number,
  word: (covers: string) => string,
): Agreement => {
  const { yes, ...rest } = withoutYes(kept, [
    ...covers,
    ...covers.map(waitsAbout),
  ]);
  return {
    ...rest,
    yes: [...yes, ...covers.map((one) => ({ covers: word(one), at }))],
  };
};

export const saidYes = (
  kept: Agreement,
  covers: readonly string[],
  at: number,
): Agreement => ({
  ...answered(kept, covers, at, (one) => one),
  notYet: null,
});

/** A not yet about red checks alone. Another question stays open, and its card comes once the checks are in. */
export const saidToWait = (
  kept: Agreement,
  covers: readonly string[],
  at: number,
): Agreement => answered(kept, covers, at, waitsAbout);

export const doneWaiting = (
  kept: Agreement,
  covers: readonly string[],
): Agreement => withoutYes(kept, covers.map(waitsAbout));

export const waitsFor = (kept: Agreement, covers: string): boolean =>
  kept.yes.some((one) => one.covers === waitsAbout(covers));

export const saidNotYet = (
  kept: Agreement,
  head: string,
  at: number,
): Agreement => ({ ...kept, notYet: { head, at } });

/** Why only the person lands a change: nothing was agreed, they took it over, or nobody can tell whether they did. */
export type ManualWhy = "unagreed" | "taken" | "unknown";

export type Manual = Hold & {
  readonly kind: "manual";
  readonly why: ManualWhy;
};

export const MANUAL: Omit<Manual, "why"> = {
  kind: "manual",
  who: "person",
  holds: "draft",
  line: "Manual: only you mark it ready and merge it",
};

export const isManualHold = (one: Hold): one is Manual =>
  "kind" in one && one.kind === "manual";

/** A hold a version before agreements kept, which stands beside whatever the change agrees. */
export type Older = {
  /** As pr.view lists it and pr.unblock takes it. */
  readonly by: string;
  readonly reasons: Reasons;
  readonly at: number;
  readonly ends: string;
  readonly waits:
    | { readonly kind: "yes"; readonly ask: Asking }
    | { readonly kind: "lift"; readonly hold: Hold };
};

export type Judging = {
  readonly manual: Manual | null;
  readonly agreement: Agreement;
  readonly facts: PrFacts;
  readonly rulings: Rulings;
  readonly now: number;
  /** Whether a wait of its own stands at the head. */
  readonly blocked: boolean;
  readonly turn: readonly string[];
  readonly needs: readonly Asking[];
  /** Migrations that only add, which our Reviewer clears with the reason the change gives. */
  readonly cleared: readonly Safe[];
  readonly older: readonly Older[];
  readonly explaining: Explaining;
  /** Why Tend cannot tell yet what needs the person, or null once it can. Nothing merges meanwhile. */
  readonly unread: string | null;
};

export const openNeeds = ({ agreement, needs }: Judging): readonly Asking[] =>
  needs.filter(
    (need) => !agreement.yes.some((yes) => need.covers === yes.covers),
  );

/** The gates that keep the person's own press from merging it now, or held where something that is no gate does. */
export const mergeWaits = (judging: Judging): readonly Gate[] | "held" => {
  const { facts, rulings, now, blocked, older } = judging;
  return facts.state !== "open" ||
    facts.queuePosition !== null ||
    blocked ||
    older.length > 0
    ? "held"
    : landBlocks(facts, rulings, true, now);
};

/** Whether the person's own press merges it now. */
export const mayMerge = (judging: Judging): boolean => {
  const waits = mergeWaits(judging);
  return waits !== "held" && waits.length === 0;
};

const drafts = (who: Who, line: string): Hold => ({
  who,
  line,
  holds: "draft",
});

const stays = (who: Who, line: string): Hold => ({ who, line, holds: "merge" });

export const needsResult = (kept: Agreement) =>
  kept.terms?.needsYou.some((need) => need.change !== undefined) === true;

export const shownProof = (kept: Agreement, head: string, what: string) =>
  kept.shown.find(
    (one) =>
      one.head === head &&
      one.what === what &&
      (one.result !== undefined || !needsResult(kept)),
  );

export const proofDetails = (shown: Shown | undefined): string =>
  shown === undefined
    ? "not shown at this head"
    : [shown.result, shown.evidence].filter(Boolean).join("\n");

export const unshown = (
  kept: Agreement,
  head: string,
): readonly Extract<Proof, { readonly kind: "shown" }>[] =>
  (kept.terms?.proof ?? []).filter(
    (one): one is Extract<Proof, { readonly kind: "shown" }> =>
      one.kind === "shown" && shownProof(kept, head, one.what) === undefined,
  );

export const acceptedNow = (
  kept: Agreement,
  head: string,
  explaining: Explaining,
): boolean =>
  kept.terms !== null &&
  kept.review?.kind === "accepted" &&
  kept.review.head === head &&
  kept.review.terms === reviewRevision(kept.terms, explaining);

export const owesProof = (what: string): Hold =>
  drafts("tender", `owes its proof: ${what}`);

const reviewHolds = ({
  agreement: kept,
  facts,
  explaining,
}: Judging): readonly Hold[] => {
  if (acceptedNow(kept, facts.head, explaining)) return [];
  const review = kept.review;
  if (review === null)
    return [
      drafts(
        "ourReviewer",
        "no Reviewer assigned. Use Build and land in the change’s garden or take over in draft",
      ),
    ];
  const current =
    review.head === facts.head &&
    review.terms === reviewRevision(kept.terms, explaining);
  return [
    review.kind === "changes" && current
      ? drafts("tender", `changes asked, round ${review.round}`)
      : drafts("ourReviewer", `round ${review.round}`),
  ];
};

const checkHolds = (kept: Agreement, facts: PrFacts): readonly Hold[] =>
  (kept.terms?.proof ?? []).flatMap((one) =>
    one.kind === "check" && !facts.passedChecks.includes(one.check)
      ? [drafts("ci", `${one.check} to pass`)]
      : [],
  );

// A check the agreement names says nothing more until the checks are in.
const ciHolds = (facts: PrFacts): readonly Hold[] =>
  facts.ci === "red"
    ? [drafts("tender", "CI failing")]
    : [drafts("ci", facts.ci === "running" ? "CI running" : "no CI yet")];

/** Whether the card for the person's yes says what the change does. One about red checks alone says all there is, and a manual change is theirs already. */
export const isExplainedFirst = (judging: Judging): boolean =>
  judging.manual === null &&
  openNeeds(judging).some((one) => !isAboutCheck(one));

const OWES_EXPLAINING = drafts(
  "tender",
  "owes its explanation for your yes: what changes and what could go wrong",
);

const ASKS_TO_EXPLAIN = drafts(
  "tend",
  "asks its Tendy to explain it for your yes",
);

export const isExplanation = (one: Hold): boolean =>
  one === OWES_EXPLAINING || one === ASKS_TO_EXPLAIN;

/** What stands where the person's yes does: that yes, or the explanation that is asked for just before it. */
export const isForYes = (one: Hold): boolean =>
  isExplanation(one) || (one.who === "person" && !isManualHold(one));

const yesHolds = (judging: Judging): readonly Hold[] => {
  const { agreement, facts, explaining } = judging;
  const isNotYet = agreement.notYet?.head === facts.head;
  if (!isNotYet && isExplainedFirst(judging)) {
    if (explaining.kind === "awaited") return [OWES_EXPLAINING];
    if (explaining.kind === "queued") return [ASKS_TO_EXPLAIN];
  }
  return openNeeds(judging).map((one) =>
    isNotYet
      ? drafts("tender", `you said not yet: ${one.what}`)
      : drafts("person", `your yes: ${one.what}`),
  );
};

const unreadHolds = ({ unread }: Judging): readonly Hold[] =>
  unread === null ? [] : [drafts("tend", unread)];

const askers = (facts: PrFacts): string => {
  const asked = standingChangeRequests(facts).flatMap((review) =>
    review.by === null ? [] : [review.by.login],
  );
  return asked.length === 0 ? "a reviewer" : together([...new Set(asked)]);
};

const askedPeople = (facts: PrFacts): readonly string[] =>
  facts.requestedReviewers.filter(
    (login) =>
      !botLogin(login) &&
      !sameLogin(login, facts.author.login) &&
      (facts.tend === null || !sameLogin(login, facts.tend)),
  );

// Nobody is asked yet and the bot has not read this head: it has the change until it does.
const botReads = (facts: PrFacts, { reviewBot }: Rulings): boolean =>
  reviewBot !== null &&
  askedPeople(facts).length === 0 &&
  !facts.reviews.some(
    (review) =>
      review.head === facts.head &&
      review.by !== null &&
      sameLogin(review.by.login, reviewBot),
  );

const people = (facts: PrFacts): string => {
  const asked = askedPeople(facts);
  return asked.length === 0
    ? "approval on GitHub"
    : `${together(asked)} to approve`;
};

// What our own holds say already is left out here: the draft itself, and CI.
const GATE_HOLDS: {
  readonly [G in GateName]:
    ((facts: PrFacts, one: Gate, rulings: Rulings) => Hold | null) | null;
} = {
  ready: null,
  ciGreen: (facts, _one, rulings) =>
    waitsForApprovals(facts)
      ? stays("reviewer", approvalWords(facts, rulings))
      : null,
  unstacked: (facts) => drafts("turn", `after ${facts.baseRef}`),
  readWhole: () => stays("tend", "reviews partly read"),
  noConflict: (facts) =>
    facts.mergeable === "CONFLICTING"
      ? stays("tender", `conflicts with ${facts.baseRef}`)
      : stays("tend", "checking conflicts"),
  changesAnswered: (facts) =>
    stays("reviewer", `changes asked by ${askers(facts)}`),
  approved: (facts, _one, rulings) =>
    botReads(facts, rulings)
      ? stays("bot", "reads it")
      : stays("reviewer", people(facts)),
  notHeld: () => stays("reviewer", "held by a reviewer"),
};

// A reviewer who asked for changes, or a check that waits for approvals, says more than an approval that is missing. Until the bot read the head, it has the change.
const gateHolds = ({ facts, rulings, now }: Judging): readonly Hold[] => {
  const failing = gates(facts, rulings, now).gates.filter((one) => !one.passes);
  const saysMore = ({ gate }: Gate): boolean =>
    gate === "changesAnswered" ||
    (gate === "ciGreen" && !botReads(facts, rulings));
  return [
    ...failing.filter(saysMore),
    ...failing.filter((one) => !saysMore(one)),
  ].flatMap((one) => GATE_HOLDS[one.gate]?.(facts, one, rulings) ?? []);
};

const ORDINALS = ["1st", "2nd", "3rd"];

const queued = (position: number): Hold =>
  stays("queue", `${ORDINALS[position - 1] ?? `${position}th`} in queue`);

// A proof an older hold waits for may be one the change agreed too, and is owed once.
const olderHolds = (
  { older }: Judging,
  proofs: readonly Hold[],
): readonly Hold[] =>
  older.flatMap(({ waits }) =>
    waits.kind === "lift" && !proofs.some((one) => one.line === waits.hold.line)
      ? [waits.hold]
      : [],
  );

/** What the agreement itself holds, beside what GitHub shows of any pull request. */
export const agreementHolds = (judging: Judging): readonly Hold[] => {
  if (judging.manual)
    return [...olderHolds(judging, []), ...yesHolds(judging), judging.manual];
  const proofs = unshown(judging.agreement, judging.facts.head).map((one) =>
    owesProof(one.what),
  );
  return [
    ...proofs,
    ...(proofs.length === 0 ? reviewHolds(judging) : []),
    ...checkHolds(judging.agreement, judging.facts),
    ...olderHolds(judging, proofs),
    ...unreadHolds(judging),
    ...yesHolds(judging),
  ];
};

/** Everything a change waits for now, first the one that has it. The person's yes is asked once what the change itself still owes is in. */
export const holdsOf = (judging: Judging): readonly Hold[] => {
  const { facts, turn } = judging;
  const own = agreementHolds(judging);
  const isLast = (one: Hold): boolean =>
    one.who === "person" || isExplanation(one);
  const all: readonly Hold[] = [
    ...own.filter((one) => one.who !== "ci" && !isLast(one)),
    ...(isCiIn(facts) ? own.filter((one) => one.who === "ci") : ciHolds(facts)),
    ...(turn.length === 0 ? [] : [drafts("turn", `after ${together(turn)}`)]),
    ...own.filter(isLast),
    ...gateHolds(judging),
  ];
  const held = [
    ...all.filter((one) => one.holds === "draft"),
    ...all.filter((one) => one.holds === "merge"),
  ];
  return facts.queuePosition !== null && held.length === 0
    ? [queued(facts.queuePosition)]
    : held;
};
