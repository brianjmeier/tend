import type { Tend, TendyId } from "tend";

export const PR_TOOLKIT = "pr";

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

const PERSON: Acting = { kind: "person" };

const UNDRAWN: Acting = { kind: "undrawn" };

export const actingOf = (tend: Tend): Acting => {
  const caller = tend.caller;
  if (caller.kind === "tendy")
    return { kind: "tendy", tendy: caller.who.tendy };
  if (caller.kind !== "person") return { kind: "code", hand: caller.who.kind };
  const made = tend.madeBy;
  if (made.kind === "caller") return PERSON;
  if (made.kind === "offered")
    return String(made.toolkit) === PR_TOOLKIT
      ? PERSON
      : { kind: "tendy", tendy: made.by };
  if (made.kind !== "pressed") return UNDRAWN;
  const drawn = made.pressed.drawnBy;
  if (drawn.kind === "tendy") return { kind: "tendy", tendy: drawn.tendy };
  return drawn.kind === "toolkit" && String(drawn.toolkit) === PR_TOOLKIT
    ? PERSON
    : UNDRAWN;
};

const BUILD_AND_LAND = "build-and-land";

export type AdrConsent = { readonly expectedTender: string | null };

export const adrConsent = (
  tend: Tend,
  adr: boolean,
  expectedTender: unknown,
): AdrConsent | null => {
  const made = tend.madeBy;
  if (
    adr !== true ||
    tend.caller.kind !== "person" ||
    made.kind !== "offered" ||
    String(made.toolkit) !== BUILD_AND_LAND
  )
    return null;
  return expectedTender === null || typeof expectedTender === "string"
    ? { expectedTender }
    : null;
};

export const handOfActing = (acting: Acting): string | null => {
  if (acting.kind === "person") return "person";
  if (acting.kind === "tendy") return `tendy:${acting.tendy}`;
  return acting.kind === "code" ? acting.hand : null;
};

export const UNDRAWN_WORDS =
  "this press was drawn neither by a Tendy nor by pr's own card, so it acts for nobody: nothing was changed";
