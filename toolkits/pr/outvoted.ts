import {
  dismissalOf,
  mention,
  sameIdentity,
  sameLogin,
  type Author,
  type PrFacts,
  type Review,
} from "../github/facts";
import {
  approvedByPerson,
  byAuthor,
  latestOpinions,
  type Voted,
} from "./hands";
import type { Rulings } from "./rulings";

export const OUTVOTING = 2;

export const wasChangeRequest = (facts: PrFacts, review: Review): boolean =>
  review.state === "CHANGES_REQUESTED" ||
  (review.state === "DISMISSED" &&
    dismissalOf(facts, review.id)?.was === "CHANGES_REQUESTED");

const wasApproval = (facts: PrFacts, review: Review): boolean => {
  const dismissal = dismissalOf(facts, review.id);
  return (
    review.state === "APPROVED" ||
    (review.state === "DISMISSED" &&
      dismissal?.was === "APPROVED" &&
      dismissal.byPush)
  );
};

export const approvedLater = (facts: PrFacts, review: Review): boolean => {
  const by = review.by;
  return (
    by !== null &&
    facts.reviews
      .slice(facts.reviews.indexOf(review) + 1)
      .some(
        (later) =>
          wasApproval(facts, later) &&
          later.by !== null &&
          sameIdentity(later.by, by),
      )
  );
};

const submitted = (review: Review): number | null => {
  const at = Date.parse(review.submittedAt ?? "");
  return Number.isFinite(at) ? at : null;
};

const submittedAfter = (later: Review, earlier: Review): boolean => {
  const one = submitted(later);
  const other = submitted(earlier);
  return one !== null && other !== null && one > other;
};

const countedBot = (rulings: Rulings): string | null =>
  rulings.reviewBotOutvotes ? rulings.reviewBot : null;

const byReviewBot = (
  facts: PrFacts,
  reviewBot: string | null,
  review: Voted,
): boolean =>
  reviewBot !== null &&
  facts.tend !== null &&
  review.by.bot &&
  !byAuthor(facts, review.by) &&
  !sameLogin(review.by.login, facts.tend) &&
  sameLogin(review.by.login, reviewBot);

export const approvalsAtHead = (
  facts: PrFacts,
  rulings: Rulings,
): readonly Voted[] => {
  const people = approvedByPerson(facts);
  const bot = latestOpinions(facts).filter(
    (review) =>
      review.state === "APPROVED" &&
      byReviewBot(facts, countedBot(rulings), review),
  );
  return [...people, ...bot].filter((review) => review.head === facts.head);
};

export const isProtected = (rulings: Rulings, who: Author): boolean =>
  rulings.protectedReviewers.some((login) => sameLogin(login, who.login));

const outvotes = (facts: PrFacts, rulings: Rulings, review: Review): boolean =>
  review.by !== null &&
  !isProtected(rulings, review.by) &&
  review.head !== null &&
  review.head !== facts.head &&
  approvalsAtHead(facts, rulings).filter((approval) =>
    submittedAfter(approval, review),
  ).length >= OUTVOTING;

export const outvotedChangeRequests = (
  facts: PrFacts,
  rulings: Rulings,
): readonly Review[] =>
  latestOpinions(facts).filter(
    (review) =>
      wasChangeRequest(facts, review) && outvotes(facts, rulings, review),
  );

export const outvotedWords = (facts: PrFacts, rulings: Rulings): string => {
  const approvals = approvalsAtHead(facts, rulings);
  return `${approvals.length} approvals stand on ${facts.head.slice(0, 7)}, by ${approvals.map((review) => mention(review.by)).join(", ")}`;
};
