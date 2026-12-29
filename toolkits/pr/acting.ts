import type { Tend, TendyId } from "tend";

import { NAME } from "../garden/voice";
import type { Names } from "./blocks";

export const PR_TOOLKIT = "pr";

const REVIEWERS = "reviewers";

export const WATCH = "watch";

export const byWatch = (tend: Tend): boolean =>
  tend.caller.kind === "tendy" &&
  tend.madeBy.kind === "listener" &&
  String(tend.madeBy.toolkit) === PR_TOOLKIT &&
  String(tend.madeBy.listener) === WATCH;

export type Acting =
  | { readonly kind: "person" }
  | { readonly kind: "tendy"; readonly tendy: TendyId }
  | { readonly kind: "code"; readonly hand: string }
  | { readonly kind: "undrawn" };

const BY_PERSON: Acting = { kind: "person" };

const UNDRAWN: Acting = { kind: "undrawn" };

const actingOn = (tend: Tend, cards: readonly string[]): Acting => {
  const caller = tend.caller;
  if (caller.kind === "tendy")
    return { kind: "tendy", tendy: caller.who.tendy };
  if (caller.kind !== "person") return { kind: "code", hand: caller.who.kind };
  const made = tend.madeBy;
  if (made.kind === "caller") return BY_PERSON;
  if (made.kind === "offered")
    return cards.includes(String(made.toolkit))
      ? BY_PERSON
      : { kind: "tendy", tendy: made.by };
  if (made.kind !== "pressed") return UNDRAWN;
  const drawn = made.pressed.drawnBy;
  if (drawn.kind === "tendy") return { kind: "tendy", tendy: drawn.tendy };
  return drawn.kind === "toolkit" && cards.includes(String(drawn.toolkit))
    ? BY_PERSON
    : UNDRAWN;
};

export const actingOf = (tend: Tend): Acting => actingOn(tend, [PR_TOOLKIT]);

const BUILD_AND_LAND = "build-and-land";

/** Build and land's own look, by the head of the garden it runs in. */
export const byBuildAndLand = (tend: Tend): boolean =>
  tend.caller.kind === "tendy" &&
  tend.madeBy.kind === "listener" &&
  String(tend.madeBy.toolkit) === BUILD_AND_LAND;

export const PERSON = "person";

export const TENDY = "tendy:";

export const handOfActing = (acting: Acting): string | null => {
  if (acting.kind === "person") return PERSON;
  if (acting.kind === "tendy") return `${TENDY}${acting.tendy}`;
  return acting.kind === "code" ? acting.hand : null;
};

export const thePerson = (tend: Tend): boolean =>
  actingOf(tend).kind === "person";

/** The person gives a review on pr's own card, or on the one Reviewers holds it on. */
export const thePersonReviews = (tend: Tend): boolean =>
  actingOn(tend, [PR_TOOLKIT, REVIEWERS]).kind === "person";

export const directReviewRefusal = (tend: Tend): string | null =>
  tend.madeBy.kind === "caller"
    ? null
    : "Ask the assigned Reviewer to submit its own review.";

export const byReviewCheck = (tend: Tend): boolean =>
  tend.madeBy.kind === "listener" &&
  tend.madeBy.toolkit === "review-approval" &&
  tend.madeBy.listener === "checked";

export const actingHand = (tend: Tend): string | null =>
  handOfActing(actingOf(tend));

export const entryOf = (tend: Pick<Tend, "roster">, hand: string) =>
  hand.startsWith(TENDY)
    ? (tend
        .roster()
        .entries.find((entry) => entry.id === hand.slice(TENDY.length)) ?? null)
    : null;

export const namesOf =
  (tend: Pick<Tend, "roster">): Names =>
  (hand) => {
    if (hand === PERSON) return "the person";
    if (!hand.startsWith(TENDY)) return NAME;
    return (
      entryOf(tend, hand)?.name ??
      `a Tendy that has ended (${hand.slice(TENDY.length)})`
    );
  };

export const UNDRAWN_WORDS =
  "this press was drawn neither by a Tendy nor by pr's own card, so it acts for nobody: nothing was changed";
