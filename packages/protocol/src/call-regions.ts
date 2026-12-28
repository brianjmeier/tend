import { closest } from "./answer";
import { questionsOf, type Answers, type Call, type Wants } from "./ask";
import type { SourceBinding } from "./garden-template";

export type WantsKind = Wants["kind"];

export type Counted = { readonly one: string; readonly many: string };

export type CallPlace = {
  readonly id: string;
  readonly title: string;
  readonly none: string;
  readonly counted: Counted;
};

export type CallRegion =
  ({ readonly kind: "own" } & CallPlace) | { readonly kind: "shared" };

export const SHARED_CALLS: CallPlace = {
  id: "asks",
  title: "Needs you",
  none: "Nothing waits on you.",
  counted: { one: "question", many: "questions" },
};

export const CALL_REGIONS: { readonly [K in WantsKind]: CallRegion } = {
  answer: { kind: "shared" },
  secret: { kind: "shared" },
  look: {
    kind: "own",
    id: "looks",
    title: "To look at",
    none: "Nothing to look at.",
    counted: { one: "to look at", many: "to look at" },
  },
  trouble: { kind: "shared" },
};

export const CALL_KINDS = Object.keys(CALL_REGIONS) as readonly WantsKind[];

// Boards kept through Tend 0.0.25 also name signIn, a kind nothing raises.
const KINDS_BEFORE: readonly string[] = ["signIn"];

const isWantsKind = (word: string): word is WantsKind =>
  Object.hasOwn(CALL_REGIONS, word);

export const CALLS_SOURCE = "garden.calls";

export const ALL_CALLS_SOURCE = "garden.asks";

export const callKindsOf = (source: SourceBinding): readonly WantsKind[] =>
  source.name === CALLS_SOURCE
    ? (source.params.kinds ?? "").split(" ").filter(isWantsKind)
    : CALL_KINDS;

export const kindsWords = (source: SourceBinding): readonly string[] => {
  const given = source.params.kinds;
  if (source.name !== CALLS_SOURCE || given === undefined || given === "")
    return [];
  const strange = given
    .split(" ")
    .filter((word) => !isWantsKind(word) && !KINDS_BEFORE.includes(word));
  return strange.length === 0
    ? []
    : [
        `${CALLS_SOURCE} shows the kinds ${CALL_KINDS.join(", ")}, written apart by one space. Not a kind: ${strange.map((word) => JSON.stringify(word)).join(", ")}; the closest is ${closest(strange[0]!, CALL_KINDS)[0]}.`,
      ];
};

export const callPlaceOf = (kinds: readonly WantsKind[]): CallPlace => {
  const [only] = kinds;
  const region =
    only === undefined || kinds.length > 1 ? null : CALL_REGIONS[only];
  return region?.kind === "own" ? region : SHARED_CALLS;
};

const CALL_PLACES: readonly CallPlace[] = [
  SHARED_CALLS,
  ...CALL_KINDS.flatMap((kind) => {
    const region = CALL_REGIONS[kind];
    return region.kind === "own" ? [region] : [];
  }),
];

export type CallTally =
  | { readonly kind: Answers["kind"]; readonly questions: number }
  | { readonly kind: "look" }
  | { readonly kind: "trouble" };

export const callTally = (kind: WantsKind, questions: number): CallTally =>
  kind === "look" || kind === "trouble" ? { kind } : { kind, questions };

export const tallyOfCall = (call: Pick<Call, "wants">): CallTally =>
  callTally(call.wants.kind, questionsOf(call).length);

const countOfCall = (call: CallTally): number =>
  call.kind === "look" || call.kind === "trouble"
    ? 1
    : Math.max(1, call.questions);

export const countOfCalls = (calls: readonly CallTally[]): number =>
  calls.reduce((sum, call) => sum + countOfCall(call), 0);

export const countedCalls = (calls: readonly CallTally[]): readonly string[] =>
  CALL_PLACES.flatMap((place) => {
    const count = countOfCalls(
      calls.filter((call) => callPlaceOf([call.kind]) === place),
    );
    return count === 0
      ? []
      : [`${count} ${count === 1 ? place.counted.one : place.counted.many}`];
  });
