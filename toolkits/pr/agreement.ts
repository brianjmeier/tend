import {
  decodeWith,
  list,
  nullable,
  struct,
  text,
  union,
  whole,
  words,
  type Json,
} from "tend";

import { loggedSince, sameLogin, type PrFacts } from "../github/facts";
import {
  botLogin,
  gates,
  standingChangeRequests,
  type Gate,
  type GateName,
} from "./gates";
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

export type Yes = { readonly covers: string; readonly at: number };

/** The person looked and did not say yes: they are asked again at a new head. */
export type NotYet = { readonly head: string; readonly at: number };

/** The person set a head to land by itself: a yes to all it asked, and past the rest of its agreement at that head. after is the last thing GitHub had logged of its arming, so the press is known by the arming that came next. */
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

// A fork's branch may share its name with one of the repository's own, so a fork's change is known by its number.
export const agreementKey = (change: Change): string =>
  change.fork
    ? `${repositoryKey(change.owner, change.repo)}#${change.number}`
    : branchKey(change.owner, change.repo, change.headRef);

export const proofCodec = list(
  union<Proof>({ check: { check: text }, shown: { what: text } }),
);

export const needsCodec = list(
  struct<Need>({
    why: words<NeedWhy>(NEED_WHYS),
    what: text,
    look: text,
    files: list(text),
  }),
);

export const safeCodec = list(struct<Safe>({ path: text, why: text }));

const terms = struct<Terms>({
  proof: proofCodec,
  needsYou: needsCodec,
  safe: safeCodec,
  by: text,
  at: whole,
});

const agreement = struct<Agreement>({
  terms: nullable(terms),
  shown: list(
    struct<Shown>({
      what: text,
      head: text,
      evidence: text,
      by: text,
      at: whole,
    }),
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

export const agreed = (kept: Agreement, named: Terms): Agreement => ({
  ...kept,
  terms: named,
});

export const shownAt = (kept: Agreement, one: Shown): Agreement => ({
  ...kept,
  shown: [...kept.shown.filter((had) => had.what !== one.what), one],
});

const sameRound = (one: OurReview, other: Omit<OurReview, "terms">): boolean =>
  one.head === other.head && one.round === other.round;

// A verdict is on the terms its Reviewer was asked about, not on what they became while it read.
export const ourReview = (
  kept: Agreement,
  now: Omit<OurReview, "terms">,
): Agreement => ({
  ...kept,
  review: {
    ...now,
    terms:
      now.kind !== "asked" &&
      kept.review !== null &&
      sameRound(kept.review, now)
        ? kept.review.terms
        : termsId(kept.terms),
  },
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
  readonly covers: string;
  readonly what: string;
  readonly look: string;
};

export const saidYes = (
  kept: Agreement,
  covers: readonly string[],
  at: number,
): Agreement => ({
  ...kept,
  yes: [
    ...kept.yes.filter((yes) => !covers.includes(yes.covers)),
    ...covers.map((one) => ({ covers: one, at })),
  ],
  notYet: null,
});

export const saidNotYet = (
  kept: Agreement,
  head: string,
  at: number,
): Agreement => ({ ...kept, pressed: null, notYet: { head, at } });

/** A press lives until the first thing that ends its arming, wherever that was done. Nothing is taken back by hand, and no later arming is the person's. */
export const pressStands = (kept: Agreement, facts: PrFacts): boolean => {
  if (kept.pressed === null) return false;
  if (!facts.autoMerge && facts.queuePosition === null) return false;
  const since = loggedSince(facts.arms, kept.pressed.after);
  return since !== null && !since.some((one) => one.ends);
};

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
  readonly agreement: Agreement;
  readonly facts: PrFacts;
  readonly rulings: Rulings;
  readonly now: number;
  readonly turn: readonly string[];
  readonly needs: readonly Asking[];
  /** Migrations that only add, which our Reviewer clears with the reason the change gives. */
  readonly cleared: readonly Safe[];
  readonly older: readonly Older[];
  /** Why Tend cannot tell yet what needs the person, or null once it can. Nothing merges meanwhile. */
  readonly unread: string | null;
};

export const openNeeds = ({
  agreement: kept,
  facts,
  needs,
}: Judging): readonly Asking[] => {
  const said = [
    ...kept.yes.map((yes) => yes.covers),
    ...(pressStands(kept, facts) ? (kept.pressed?.covers ?? []) : []),
  ];
  return needs.filter((need) => !said.includes(need.covers));
};

const drafts = (who: Who, line: string): Hold => ({
  who,
  line,
  holds: "draft",
});

const stays = (who: Who, line: string): Hold => ({ who, line, holds: "merge" });

export const unshown = (
  kept: Agreement,
  head: string,
): readonly Extract<Proof, { readonly kind: "shown" }>[] =>
  (kept.terms?.proof ?? []).filter(
    (one): one is Extract<Proof, { readonly kind: "shown" }> =>
      one.kind === "shown" &&
      !kept.shown.some((had) => had.what === one.what && had.head === head),
  );

export const acceptedNow = (kept: Agreement, head: string): boolean =>
  kept.review?.kind === "accepted" &&
  kept.review.head === head &&
  kept.review.terms === termsId(kept.terms);

export const owesProof = (what: string): Hold =>
  drafts("tender", `owes its proof: ${what}`);

const proofHolds = ({ agreement: kept, facts }: Judging): readonly Hold[] => {
  if (acceptedNow(kept, facts.head)) return [];
  if (kept.terms !== null)
    return unshown(kept, facts.head).map((one) => owesProof(one.what));
  return kept.review === null ? [] : [drafts("tender", "names the proof")];
};

const reviewHolds = (kept: Agreement, facts: PrFacts): readonly Hold[] => {
  const review = kept.review;
  if (review === null || acceptedNow(kept, facts.head)) return [];
  const current =
    review.head === facts.head && review.terms === termsId(kept.terms);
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

const STOPS_GITHUB: ReadonlySet<GateName> = new Set([
  "approved",
  "changesAnswered",
  "ciGreen",
]);

/** Whether the draft is all that stops a merge on GitHub, where a bot may turn auto-merge on the moment it ends: its approvals and checks are in, and GitHub knows of no yes. */
export const isExposed = ({ facts, rulings, now }: Judging): boolean =>
  facts.draft &&
  gates(facts, rulings, now).gates.every(
    (one) => one.passes || !STOPS_GITHUB.has(one.gate),
  );

const yesHolds = (judging: Judging): readonly Hold[] => {
  const holds = isExposed(judging) ? drafts : stays;
  return openNeeds(judging).map((one) =>
    judging.agreement.notYet?.head === judging.facts.head
      ? holds("tender", `you said not yet: ${one.what}`)
      : holds("person", `your yes: ${one.what}`),
  );
};

const unreadHolds = (judging: Judging): readonly Hold[] => {
  const holds = isExposed(judging) ? drafts : stays;
  return judging.unread === null ? [] : [holds("tend", judging.unread)];
};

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
    ((facts: PrFacts, one: Gate, rulings: Rulings) => Hold) | null;
} = {
  ready: null,
  ciGreen: null,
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

// A reviewer who asked for changes says more than an approval that is missing, so theirs comes first.
const gateHolds = ({ facts, rulings, now }: Judging): readonly Hold[] => {
  const failing = gates(facts, rulings, now).gates.filter((one) => !one.passes);
  return [
    ...failing.filter((one) => one.gate === "changesAnswered"),
    ...failing.filter((one) => one.gate !== "changesAnswered"),
  ].flatMap((one) => {
    const hold = GATE_HOLDS[one.gate];
    return hold === null ? [] : [hold(facts, one, rulings)];
  });
};

const ORDINALS = ["1st", "2nd", "3rd"];

const queued = (position: number): Hold =>
  stays("queue", `${ORDINALS[position - 1] ?? `${position}th`} in queue`);

/** Whether a draft waits for the person's yes and nothing else, so they are asked while it is one. */
export const waitsOnlyForYes = (judging: Judging): boolean => {
  const held = holdsOf(judging).filter((one) => one.holds === "draft");
  return held.length > 0 && held.every((one) => one.who === "person");
};

const landedByPress = ({ agreement: kept, facts }: Judging): boolean =>
  kept.pressed?.head === facts.head && pressStands(kept, facts);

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
  if (landedByPress(judging)) return [];
  const proofs = proofHolds(judging);
  return [
    ...proofs,
    ...reviewHolds(judging.agreement, judging.facts),
    ...checkHolds(judging.agreement, judging.facts),
    ...olderHolds(judging, proofs),
    ...unreadHolds(judging),
    ...yesHolds(judging),
  ];
};

/** Everything a change waits for now, first the one that has it. */
export const holdsOf = (judging: Judging): readonly Hold[] => {
  const { facts, turn } = judging;
  const own = agreementHolds(judging);
  const all: readonly Hold[] = [
    ...own.filter((one) => one.who !== "ci"),
    ...(facts.ci === "green"
      ? own.filter((one) => one.who === "ci")
      : ciHolds(facts)),
    ...(turn.length === 0 ? [] : [drafts("turn", `after ${together(turn)}`)]),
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
