import {
  answersOf,
  ARGUMENT_WITHOUT_PAGE,
  questionsOf,
  mapRefusal,
  type Answer,
  type CallArgument,
  type RegionId,
  type Call,
  type SharedMap,
  type CallId,
  type TendyId,
} from "../../protocol/src/index";
import {
  getTendy,
  inReach,
  standsIn,
  type Roster,
  type Caller,
  type RosterEntry,
} from "./ports";
import { refused } from "./answers";
import type { Describer } from "./describe";

export const checkArgumentWith =
  (
    holdsPage: (tendy: TendyId, region: RegionId) => boolean,
    { staticNote }: Pick<Describer, "staticNote">,
  ) =>
  (tendy: TendyId, argument: CallArgument): Answer | null => {
    if (argument.kind === "visual") {
      const note = staticNote(argument.statements);
      return note.kind === "refused" ? refused("invalid", note.why) : null;
    }
    return argument.kind === "page" && !holdsPage(tendy, argument.region)
      ? refused("invalid", ARGUMENT_WITHOUT_PAGE(argument.region))
      : null;
  };

export const canShareIn = (who: RosterEntry | null, map: SharedMap): boolean =>
  who !== null &&
  standsIn(who) === map.garden &&
  who.helping === null &&
  who.reach === "all";

export const sharedRefusal = (
  who: RosterEntry | null,
  map: SharedMap,
  open: readonly Call[],
  own?: CallId,
): string | null =>
  !canShareIn(who, map)
    ? "Sharing questions needs reach to other Tendies in your garden. Omit map and after to ask privately."
    : mapRefusal(map, open, own);

/** Only the questions and choices deliberately shared with peers. */
export const sharedAsksOf = (
  caller: Caller,
  roster: Roster,
  open: readonly Call[],
) => {
  if (caller.kind !== "tendy") return [];
  const reader = getTendy(roster, caller.who.tendy);
  if (reader === null || reader.helping !== null || reader.reach !== "all")
    return [];
  const peers = new Set(
    inReach(roster, caller.who)
      .filter(
        (entry) =>
          entry.machine === reader.machine &&
          standsIn(entry) === caller.garden &&
          entry.reach === "all",
      )
      .map((one) => one.id),
  );
  return open.flatMap((one) =>
    one.map?.garden === caller.garden &&
    one.askedBy === "tendy" &&
    one.wants.kind === "answer" &&
    peers.has(one.from)
      ? [
          {
            from: one.from,
            map: one.map.name,
            ask: one.id,
            version: one.version,
            after: one.map.after,
            questions: questionsOf(one).map((question, at) => ({
              number: at + 1,
              question: question.question,
              when: question.when ?? null,
              options: question.options.map(({ label, consequence }) => ({
                label,
                consequence,
              })),
            })),
          },
        ]
      : [],
  );
};

export type OpenAsk = { readonly key: string; readonly ask: CallId };

export type OpenAsksRead =
  | { readonly kind: "asks"; readonly asks: readonly OpenAsk[] }
  | { readonly kind: "refused"; readonly why: string };

export const OPEN_ASKS_OF_ITS_TENDY =
  "open asks are read by a Tendy, of its own, or by a toolkit's own code, of its garden's Tendy: the person and a supervisor read none";

const readerOf = (caller: Caller): TendyId | null => {
  if (caller.kind === "tendy") return caller.who.tendy;
  if (caller.kind === "toolkit") return caller.garden;
  return null;
};

/** Its own keyed questions, and the card its proposals wait on. */
const isOpenOf =
  (tendy: TendyId) =>
  (ask: Call): ask is Call & { readonly key: string } =>
    ask.from === tendy &&
    (ask.askedBy === "tendy" || ask.askedBy === "proposal") &&
    ask.key !== null &&
    answersOf(ask.wants) !== null;

export const openAsksOf = (
  caller: Caller,
  open: readonly Call[],
): OpenAsksRead => {
  const tendy = readerOf(caller);
  if (tendy === null) return { kind: "refused", why: OPEN_ASKS_OF_ITS_TENDY };
  return {
    kind: "asks",
    asks: open
      .filter(isOpenOf(tendy))
      .map((ask) => ({ key: ask.key, ask: ask.id })),
  };
};

export const ASKS_OPEN_READ_BY_A_TOOLKIT =
  "the open questions a toolkit's trouble raised are read by that toolkit's own code: a Tendy reads its own with openAsks";

export type TroubleOpen = {
  readonly key: string;
  readonly ask: CallId;
  readonly from: TendyId;
};

export type TroublesOpenRead =
  | { readonly kind: "asks"; readonly asks: readonly TroubleOpen[] }
  | { readonly kind: "refused"; readonly why: string };

export const troublesOpen = (open: readonly Call[]): TroublesOpenRead => ({
  kind: "asks",
  asks: open
    .filter((ask): ask is Call & { readonly key: string } => ask.key !== null)
    .map((ask) => ({ key: ask.key, ask: ask.id, from: ask.from })),
});
