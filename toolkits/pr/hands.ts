import {
  dismissalOf,
  dismissedByPerson,
  identityKey,
  mention,
  sameLogin,
  tends,
  type Author,
  type PrFacts,
  type Review,
} from "../github/facts";

export const byAuthor = (facts: PrFacts, who: Author): boolean =>
  sameLogin(who.login, facts.author.login);

export const byPerson = (facts: PrFacts, who: Author): boolean =>
  !who.bot && !tends(facts, who) && !byAuthor(facts, who);

const OPINIONS: readonly Review["state"][] = [
  "APPROVED",
  "CHANGES_REQUESTED",
  "DISMISSED",
];

export type Voted = Review & { readonly by: Author };

export const voted = (review: Review): review is Voted => review.by !== null;

export const latestOpinions = (facts: PrFacts): readonly Voted[] => {
  const latest = new Map<string, Voted>();
  facts.reviews
    .filter(voted)
    .filter((review) => OPINIONS.includes(review.state))
    .forEach((review) => latest.set(identityKey(review.by), review));
  return [...latest.values()];
};

const approvals = (facts: PrFacts): readonly Voted[] =>
  latestOpinions(facts).filter(
    (review) => review.state === "APPROVED" && byPerson(facts, review.by),
  );

export const approvedByPerson = (facts: PrFacts): readonly Voted[] =>
  approvals(facts).filter((review) => review.association !== "OTHER");

export const approvedFromOutside = (facts: PrFacts): readonly Voted[] =>
  approvals(facts).filter((review) => review.association === "OTHER");

type Approval = { readonly by: string; readonly head: string };

type Dismissed = {
  readonly review: string;
  readonly of: string;
  readonly by: string;
  readonly was: "approval" | "change request";
};

type Opinions = {
  readonly approvals: readonly Approval[];
  readonly dismissals: readonly Dismissed[];
};

const DISMISSED_WAS: {
  readonly [S in Review["state"]]: Dismissed["was"] | null;
} = {
  APPROVED: "approval",
  CHANGES_REQUESTED: "change request",
  COMMENTED: null,
  DISMISSED: null,
  PENDING: null,
};

const dismissed = (facts: PrFacts, review: Review): readonly Dismissed[] => {
  const dismissal = dismissalOf(facts, review.id);
  if (
    dismissal === null ||
    dismissal.by === null ||
    !dismissedByPerson(facts, review.id)
  )
    return [];
  const was = DISMISSED_WAS[dismissal.was];
  return was === null
    ? []
    : [
        {
          review: review.id,
          of: mention(review.by),
          by: mention(dismissal.by),
          was,
        },
      ];
};

const madeStale = (facts: PrFacts, review: Voted): boolean =>
  byPerson(facts, review.by) &&
  review.association !== "OTHER" &&
  dismissalOf(facts, review.id)?.was === "APPROVED" &&
  !dismissedByPerson(facts, review.id) &&
  review.head !== facts.head;

export const opinions = (facts: PrFacts): Opinions => {
  const dismissedOnes = latestOpinions(facts).filter(
    (review) => review.state === "DISMISSED",
  );
  return {
    approvals: [
      ...approvedByPerson(facts),
      ...dismissedOnes.filter((review) => madeStale(facts, review)),
    ].flatMap((review) =>
      review.head === null
        ? []
        : [{ by: mention(review.by), head: review.head }],
    ),
    dismissals: dismissedOnes.flatMap((review) => dismissed(facts, review)),
  };
};
