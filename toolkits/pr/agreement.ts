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
  type TendyId,
} from "tend";

import { sameLogin, type PrFacts } from "../github/facts";
import {
  approvalWords,
  changesStand,
  botLogin,
  gates,
  isCiIn,
  landBlocks,
  standingChangeRequests,
  waitsForApprovals,
  type Gate,
  type GateName,
} from "./gates";
import type { DraftBy } from "./drafts";
import type { Explaining } from "./explained";
import type { PrRef, Refused } from "./reads";
import type { Reasons, SetBlock } from "./record";
import { together } from "./reviewers";
import type { Rulings } from "./rulings";
import type { SchemaFile } from "./schema-picture";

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

export type OurReview = {
  readonly kind: (typeof REVIEW_KINDS)[number];
  readonly head: string;
  readonly round: number;
  readonly by: string | null;
  readonly terms: string;
};

export type Yes = { readonly covers: string; readonly at: number };

export type NotYet = { readonly head: string; readonly at: number };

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
  const review = isRecord(value) ? value.review : null;
  const withoutGarden = isRecord(review)
    ? Object.fromEntries(
        Object.entries(review).filter(([key]) => key !== "garden"),
      )
    : review;
  const read = decodeWith(
    agreement,
    isRecord(value) ? { ...value, review: withoutGarden } : value,
  );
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

export type Asking = {
  readonly detail?:
    | { readonly kind: "need"; readonly need: Need }
    | { readonly kind: "file"; readonly path: string }
    | ({ readonly kind: "schema" } & SchemaFile)
    | { readonly kind: "unlisted" };
  readonly covers: string;
  readonly what: string;
  readonly look: string;
};

const EVERY_CHANGE = "every-change:";

export const everyChangeCovers = (number: number, head: string): string =>
  `${EVERY_CHANGE}${number}:${head}`;

export const everyChangeFor = (covers: string, number: number): boolean =>
  covers === `${EVERY_CHANGE}${number}` ||
  covers.startsWith(`${EVERY_CHANGE}${number}:`);

export const isToEveryChange = ({ covers }: Pick<Asking, "covers">): boolean =>
  covers.startsWith(EVERY_CHANGE);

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

export const withoutYes = (
  kept: Agreement,
  covers: readonly string[],
): Agreement => ({
  ...kept,
  yes: kept.yes.filter((yes) => !covers.includes(yes.covers)),
});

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

export type Intervention = "unagreed" | "taken" | "unknown";

export const NEEDS_TERMS: Hold = {
  who: "tender",
  line: "needs a verification plan",
  holds: "draft",
};

export const DAY_MS = 24 * 60 * 60_000;

export const deferred = ({ agreement, facts, now }: Judging): boolean =>
  agreement.notYet?.head === facts.head && now < agreement.notYet.at + DAY_MS;

export type Older = {
  readonly by: string;
  readonly reasons: Reasons;
  readonly at: number;
  readonly ends: string;
  readonly waits:
    | { readonly kind: "yes"; readonly ask: Asking }
    | { readonly kind: "lift"; readonly hold: Hold };
};

export type Judging = {
  readonly intervention: Intervention | null;
  readonly draftBy: DraftBy;
  readonly tender: string | null;
  readonly agreement: Agreement;
  readonly facts: PrFacts;
  readonly rulings: Rulings;
  readonly now: number;
  readonly blocked: boolean;
  readonly turn: readonly string[];
  readonly paused: boolean;
  readonly turnSet: SetBlock | null;
  readonly waits: readonly { readonly set: SetBlock; readonly hold: Hold }[];
  readonly verification: {
    readonly who: "tender" | "tend";
    readonly to: TendyId;
  } | null;
  readonly needs: readonly Asking[];
  readonly cleared: readonly Safe[];
  readonly older: readonly Older[];
  readonly explaining: Explaining;
  readonly unread: string | null;
};

export const openNeeds = ({
  agreement,
  needs,
  facts,
}: Judging): readonly Asking[] => {
  const outstanding = needs.filter(
    (need) =>
      need.covers.startsWith("draft:") ||
      !agreement.yes.some((yes) => need.covers === yes.covers),
  );
  if (
    outstanding.length ||
    !agreement.terms ||
    agreement.notYet?.head !== facts.head
  )
    return outstanding;
  return [
    {
      covers: `deferred:${facts.number}:${facts.head}`,
      what: "you asked Tend to wait before landing this version",
      look: "whether it may proceed now",
    },
  ];
};

export const mergeWaits = (judging: Judging): readonly Gate[] | "held" => {
  const { facts, rulings, now, blocked, older } = judging;
  return facts.state !== "open" ||
    facts.queuePosition !== null ||
    blocked ||
    older.length > 0
    ? "held"
    : landBlocks(facts, rulings, true, now);
};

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
        "no Reviewer assigned. Use Build and land in the change’s garden",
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

const ciHolds = (facts: PrFacts): readonly Hold[] =>
  facts.ci === "red"
    ? [drafts("tender", "CI failing")]
    : [drafts("ci", facts.ci === "running" ? "CI running" : "no CI yet")];

export const isExplainedFirst = (judging: Judging): boolean =>
  judging.agreement.terms !== null &&
  openNeeds(judging).some((one) => !isAboutCheck(one));

const OWES_EXPLAINING = drafts(
  "tender",
  "owes its explanation for your yes: what changes and how its risks are prevented",
);

const ASKS_TO_EXPLAIN = drafts(
  "tend",
  "asks its Tendy to explain it for your yes",
);

export const isExplanation = (one: Hold): boolean =>
  one === OWES_EXPLAINING || one === ASKS_TO_EXPLAIN;

export const isForYes = (one: Hold): boolean =>
  isExplanation(one) || one.who === "person";

const yesHolds = (judging: Judging): readonly Hold[] => {
  const { explaining } = judging;
  if (deferred(judging))
    return [drafts("turn", "waiting until tomorrow to ask again")];
  if (isExplainedFirst(judging)) {
    if (explaining.kind === "awaited") return [OWES_EXPLAINING];
    if (explaining.kind === "queued") return [ASKS_TO_EXPLAIN];
  }
  return openNeeds(judging).map((one) =>
    drafts("person", `your yes: ${one.what}`),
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

const olderHolds = (
  { older }: Judging,
  proofs: readonly Hold[],
): readonly Hold[] =>
  older.flatMap(({ waits }) =>
    waits.kind === "lift" && !proofs.some((one) => one.line === waits.hold.line)
      ? [waits.hold]
      : [],
  );

export const agreementHolds = (judging: Judging): readonly Hold[] => {
  if (judging.agreement.terms === null)
    return [...olderHolds(judging, []), ...yesHolds(judging), NEEDS_TERMS];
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

const allHolds = (judging: Judging, own: readonly Hold[]): readonly Hold[] => {
  const { facts, turn } = judging;
  const isLast = (one: Hold): boolean =>
    one.who === "person" || isExplanation(one);
  const all: readonly Hold[] = [
    ...own.filter((one) => one.who !== "ci" && !isLast(one)),
    ...(isCiIn(facts) ? own.filter((one) => one.who === "ci") : ciHolds(facts)),
    ...(turn.length === 0 ? [] : [drafts("turn", `after ${together(turn)}`)]),
    ...own.filter(isLast),
    ...judging.waits.map((one) => one.hold),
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

export type Next = {
  readonly kind: "work" | "waitFor";
  readonly who: Who;
  readonly tendy: string | null;
  readonly line: string;
};

type StatusSource =
  | { readonly kind: "requirement"; readonly hold: Hold }
  | { readonly kind: "dependency"; readonly set: SetBlock }
  | { readonly kind: "gate" | "ready" | "land" | "repair" };

export type Progress = {
  readonly judging: Judging;
  readonly own: readonly Hold[];
  readonly holds: readonly Hold[];
  readonly asks: readonly Asking[];
  readonly next: Next | null;
  readonly source: StatusSource;
  readonly verification: Judging["verification"];
  readonly preserve: boolean;
};

const sourceOf = (
  judging: Judging,
  own: readonly Hold[],
  focus: Hold | undefined,
): StatusSource => {
  if (!focus) return { kind: judging.facts.draft ? "ready" : "land" };
  if (own.includes(focus)) return { kind: "requirement", hold: focus };
  const set =
    focus.who === "turn"
      ? judging.turnSet
      : judging.waits.find((one) => one.hold === focus)?.set;
  if (set) return { kind: "dependency", set };
  return { kind: focus.who === "tender" ? "repair" : "gate" };
};

export const progressOf = (judging: Judging): Progress => {
  const { facts, intervention, paused } = judging;
  const own = agreementHolds(judging);
  const holds = allHolds(judging, own);
  const asks = openNeeds(judging);
  const repair =
    judging.agreement.terms === null && changesStand(facts, judging.rulings)
      ? drafts("tender", `answer changes asked by ${askers(facts)}`)
      : null;
  const focus = paused
    ? drafts("turn", `after ${together(judging.turn)}`)
    : deferred(judging)
      ? own.find((one) => one.who === "turn")
      : (judging.waits.find((one) => one.hold.who === "tender")?.hold ??
        repair ??
        holds.find((one) => one.who === "tender" && !isExplanation(one)) ??
        holds[0]);
  const verification =
    !repair && !judging.turn.length && !deferred(judging)
      ? judging.verification
      : null;
  const plan = focus === NEEDS_TERMS ? verification : null;
  const who = plan?.who ?? focus?.who ?? "tend";
  const readingDraft = !focus && judging.draftBy === "unread";
  const line =
    focus?.line ??
    (readingDraft
      ? "checking draft history"
      : facts.draft
        ? "mark ready for review"
        : "ready to merge");
  const thenYou =
    who !== "person" &&
    intervention === null &&
    holds.some((one) => one !== focus && isForYes(one));
  const next: Next | null =
    facts.state !== "open"
      ? null
      : {
          kind:
            !readingDraft && (who === "tender" || who === "tend")
              ? "work"
              : "waitFor",
          who,
          tendy: plan?.to ?? (who === "tender" ? judging.tender : null),
          line: thenYou ? `${line}, then you` : line,
        };
  return {
    judging,
    own,
    holds,
    next,
    source: sourceOf(judging, own, focus),
    verification,
    asks,
    preserve: intervention !== null,
  };
};

export const holdsOf = (judging: Judging): readonly Hold[] =>
  progressOf(judging).holds;
