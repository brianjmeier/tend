import type { Tend } from "tend";
import {
  isTend,
  loginKey,
  mention,
  type Review,
  type Dismissal,
  type PrFacts,
  type ReviewState,
} from "../github/facts";
import { actingOf } from "./acting";
import { keyOf } from "./record";
import type { PrRef } from "./reads";

// A review ID identifies one immutable GitHub review, even after later pushes.
// A new objection from the same reviewer has its own ID.
const decisionKey = (
  ref: PrRef,
  review: string,
  was: ReviewState,
  login: string,
) =>
  `human-dismissal:${JSON.stringify([keyOf(ref), review, was, loginKey(login)])}`;

export const withDismissals = async (
  tend: Tend,
  ref: PrRef,
  facts: PrFacts,
): Promise<PrFacts> => {
  if (facts.dismissals.length === 0) return facts;
  const dismissals = await Promise.all(
    facts.dismissals.map(async ({ review, by, was }): Promise<Dismissal> => {
      // Replace any annotation in supplied or cached facts with local evidence.
      if (
        by !== null &&
        isTend(facts, by) &&
        (await tend.store.get(decisionKey(ref, review, was, by.login))) === true
      )
        return { review, by, was, confirmedByPerson: true };
      return { review, by, was };
    }),
  );
  return { ...facts, dismissals };
};

export const rememberDismissal = async (
  tend: Tend,
  ref: PrRef,
  review: string,
  was: ReviewState,
  login: string,
): Promise<boolean> =>
  actingOf(tend).kind === "person" &&
  (await tend.store.put(decisionKey(ref, review, was, login), true)).kind ===
    "written";

// A PR card and a request from its tender must offer the very same operation.
export const dismissalAction = (
  ref: PrRef,
  head: string,
  review: Review,
  reason: string,
) => {
  const input = { ...ref, head, review: review.id };
  const who = mention(review.by);
  const where = `${ref.owner}/${ref.repo}#${ref.number} at ${head.slice(0, 7)}`;
  const what = `${who}'s change request on ${where}`;
  return review.state === "DISMISSED"
    ? {
        label: "Confirm dismissal",
        question: `Do you authorize the dismissal of ${what}?`,
        consequence:
          "Count this dismissal on this garden's machine. Nothing is posted to GitHub.",
        call: { tool: "pr.confirmDismissal", input },
      }
    : {
        label: "Dismiss it",
        question: `Dismiss ${what}?`,
        consequence:
          "Dismiss this review on GitHub and count your decision on this garden's machine.",
        call: { tool: "pr.dismiss", input: { ...input, message: reason } },
      };
};
