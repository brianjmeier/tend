import { alive, stampOf, type Tend } from "tend";

import { actingHand, namesOf, PERSON, TENDY } from "./acting";
import { owesProof, type Agreement, type Older } from "./agreement";
import { holdersOf, reasonWords, type Names } from "./blocks";
import type { Carried } from "./record";

type Roster = Pick<Tend, "roster">;

const coversOf = ({ doer, what }: Carried): string =>
  doer === null || doer === PERSON ? `held:${what}` : `held:${doer}:${what}`;

const isLive = (tend: Roster, doer: string): boolean =>
  doer.startsWith(TENDY) && alive(tend, doer.slice(TENDY.length));

/** How a hold is written, by pr.view and to pr.unblock. */
export const carriedBy = (tend: Roster, { doer, what }: Carried): string => {
  if (doer === null) return what;
  return `${doer === PERSON ? PERSON : namesOf(tend)(doer)}: ${what}`;
};

/** Whoever may lift a proof by hand, besides the person: the one Tendy that asked for it, and nobody where others did too. */
const askedAlone = (one: Carried, hand: string): boolean =>
  one.reasons.every((reason) => reason.by === hand);

const lifters = (tend: Roster, one: Carried): string => {
  const [{ by }] = one.reasons;
  const alone = askedAlone(one, by) && isLive(tend, by);
  return `${alone ? `${namesOf(tend)(by)} or ` : ""}the person`;
};

const waitsOf = (tend: Roster, one: Carried): Pick<Older, "ends" | "waits"> => {
  const { doer, what } = one;
  if (doer === null)
    return {
      ends: `it is shown at the head, named with pr.agree as { kind: "shown", what: "${what}" } and recorded with pr.proved, or ${lifters(tend, one)} lifts it with pr.unblock`,
      waits: { kind: "lift", hold: owesProof(what) },
    };
  if (isLive(tend, doer))
    return {
      ends: `${namesOf(tend)(doer)} lifts it with pr.unblock once it is done, or the person does`,
      waits: {
        kind: "lift",
        hold: {
          who: "turn",
          line: `after ${carriedBy(tend, one)}`,
          holds: "draft",
        },
      },
    };
  return {
    ends: "the person says yes to it, which Tend asks them itself",
    waits: {
      kind: "yes",
      ask: {
        covers: coversOf(one),
        what:
          doer === PERSON
            ? what
            : `${what}, which a Tendy that has ended was to clear`,
        look: "the pull request",
      },
    },
  };
};

// Its Reviewer reads a proof only while the terms name it, so one shown and then left out counts for nothing.
const shownInTerms = (kept: Agreement, what: string, head: string | null) =>
  (kept.terms?.proof ?? []).some(
    (proof) => proof.kind === "shown" && proof.what === what,
  ) && kept.shown.some((had) => had.what === what && had.head === head);

/** What a version before agreements held a change for and still does. No agreement ends any of it: only a yes, a lift, or the proof itself. */
export const olderOf = (
  tend: Roster,
  carried: readonly Carried[],
  kept: Agreement,
  head: string | null,
): readonly Older[] =>
  carried
    .filter((one) =>
      one.doer === null
        ? !one.shownAt.some((at) => at === head) &&
          !shownInTerms(kept, one.what, head)
        : !kept.yes.some((yes) => yes.covers === coversOf(one)),
    )
    .map((one) => ({
      by: carriedBy(tend, one),
      reasons: one.reasons,
      at: Math.min(...one.reasons.map((reason) => reason.at)),
      ...waitsOf(tend, one),
    }));

/** Those that are lifted, as pr.view lists what blocks a change. The person's yes is no block. */
export const olderView = (older: readonly Older[], names: Names) =>
  older.flatMap((one) =>
    one.waits.kind === "lift"
      ? [
          {
            by: one.by,
            setBy: holdersOf(one, names),
            reasons: one.reasons.map((reason) => reasonWords(reason, names)),
            at: stampOf(one.at),
            ends: one.ends,
            keepsDraft: one.waits.hold.holds === "draft",
          },
        ]
      : [],
  );

export const sameCarried = (one: Carried, other: Carried): boolean =>
  one.doer === other.doer && one.what === other.what;

/** Whoever was to clear a hold lifts it, whoever alone asked for a proof lifts that, and the person lifts any. */
export const mayLift = (tend: Tend, one: Carried): boolean => {
  const hand = actingHand(tend);
  if (hand === null) return false;
  if (hand === PERSON || hand === one.doer) return true;
  return one.doer === null && askedAlone(one, hand);
};

export const notYoursWords = (tend: Tend, one: Carried): string =>
  `"${carriedBy(tend, one)}" is not yours to lift: ${waitsOf(tend, one).ends}`;

/** The hold those words name: of several, one the caller may lift. */
export const carriedNamed = (
  tend: Tend,
  carried: readonly Carried[],
  written: string,
): Carried | null => {
  const named = carried.filter(
    (one) => carriedBy(tend, one) === written.trim(),
  );
  return named.find((one) => mayLift(tend, one)) ?? named[0] ?? null;
};
