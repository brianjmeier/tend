import { closest, hand, type Hand } from "./answer";
import {
  at,
  filledSince,
  flag,
  list,
  struct,
  text,
  union,
  type At,
  type Shaped,
} from "./decode";
import { TendyId } from "./ids";

export type Tree = {
  readonly parentOf: (id: string) => string | undefined;
  readonly roleOf: (id: string) => string | undefined;
  readonly archived: (id: string) => boolean;
};

export const growsFrom = (
  parentOf: (id: string) => string | undefined,
  id: string,
  ancestor: string,
): boolean => {
  const seen = new Set<string>();
  let cursor: string | undefined = id;
  while (cursor !== undefined && !seen.has(cursor)) {
    if (cursor === ancestor) return true;
    seen.add(cursor);
    cursor = parentOf(cursor);
  }
  return false;
};

export type Seat = {
  readonly name: string;
  readonly machine: string;
  readonly helping: string | null;
  readonly ended: boolean;
};

export type MoveRefusal = {
  readonly kind:
    | "invalid"
    | "gone"
    | "denied"
    | { readonly kind: "unknown"; readonly closest: readonly string[] };
  readonly why: string;
};

export type MoveAsked = {
  readonly tendy: {
    readonly id: TendyId;
    readonly name: string;
    readonly parent: TendyId | null;
    readonly helping: string | null;
  };
  readonly parent: TendyId;
  readonly here: string;
  readonly seatOf: (id: TendyId) => Seat | null;
  readonly live: readonly {
    readonly id: TendyId;
    readonly parent: TendyId | null;
  }[];
};

type Reach = "this machine" | "any machine";

const growRefusal = (
  { tendy, parent, here, seatOf, live }: MoveAsked,
  reach: Reach,
): MoveRefusal | null => {
  if (tendy.parent === null)
    return {
      kind: "denied",
      why: "Home's Tendy grows in no garden: Home is the root garden",
    };
  if (tendy.helping !== null)
    return {
      kind: "denied",
      why: `${tendy.name} is a helper of ${tendy.helping} and stands under the Tendy it helps judge: it is not moved`,
    };
  const where = `give ${tendy.name} Home or a Tendy outside its own garden`;
  if (parent === tendy.id)
    return {
      kind: "invalid",
      why: `${tendy.name} cannot grow in itself: ${where}`,
    };
  const seat = seatOf(parent);
  if (seat === null)
    return {
      kind: {
        kind: "unknown",
        closest: closest(
          parent,
          live.map((one) => one.id),
        ),
      },
      why: `${tendy.name} was given a parent ${here} has never seen: ${where}`,
    };
  const parentOf = (id: string): string | undefined =>
    live.find((one) => one.id === id)?.parent ?? undefined;
  if (reach === "this machine" && seat.machine !== here)
    return {
      kind: "invalid",
      why: `${seat.name} is on ${seat.machine}, and moving a Tendy to a garden on another machine is not built: give ${tendy.name} a parent on ${here}`,
    };
  if (seat.ended)
    return { kind: "gone", why: `${seat.name} has ended: ${where}` };
  if (seat.helping !== null)
    return {
      kind: "invalid",
      why: `${seat.name} is a helper of ${seat.helping}, and a helper has no Tendies under it: ${where}`,
    };
  if (growsFrom(parentOf, parent, tendy.id))
    return {
      kind: "invalid",
      why: `${seat.name} grows inside ${tendy.name}'s garden: ${where}`,
    };
  return null;
};

export const moveRefusal = (asked: MoveAsked): MoveRefusal | null =>
  growRefusal(asked, "this machine");

export const replantRefusal = (asked: MoveAsked): MoveRefusal | null =>
  growRefusal(asked, "any machine");

export type After = TendyId | "first";

export type Placed = {
  readonly id: TendyId;
  readonly name: string;
  readonly parent: TendyId | null;
  readonly machine: string;
};

export const orderRefusal = (
  tendy: Placed,
  after: Placed | "first",
  here: string,
): MoveRefusal | null => {
  const far = [tendy, ...(after === "first" ? [] : [after])].find(
    (one) => one.machine !== here,
  );
  if (far !== undefined)
    return {
      kind: "invalid",
      why: `${far.name} runs on ${far.machine}: its own machine orders it`,
    };
  if (after === "first") return null;
  const where = `name first or a Tendy beside ${tendy.name}`;
  if (after.id === tendy.id)
    return {
      kind: "invalid",
      why: `${tendy.name} cannot stand after itself: ${where}`,
    };
  return after.parent === tendy.parent
    ? null
    : {
        kind: "invalid",
        why: `${after.name} grows in another garden than ${tendy.name}: ${where}`,
      };
};

export const orderedAfter = (
  ids: readonly TendyId[],
  tendy: TendyId,
  after: After,
  beside: (id: TendyId) => boolean,
): readonly TendyId[] => {
  const rest = ids.filter((id) => id !== tendy);
  const at =
    after === "first" ? rest.findIndex(beside) : rest.indexOf(after) + 1;
  return at < 0 ? ids : [...rest.slice(0, at), tendy, ...rest.slice(at)];
};

export const holds = (tree: Tree, role: string, tendy: string): boolean =>
  tree.roleOf(tendy) === role;

type Planted = {
  readonly id: string;
  readonly parentId: string | null;
  readonly role: string;
};

export const treeOf = (
  tendies: readonly Planted[],
  archived: (id: string) => boolean,
): Tree => {
  const byId = new Map<string, Planted>();
  tendies.forEach((tendy) => {
    if (!byId.has(tendy.id)) byId.set(tendy.id, tendy);
  });
  return {
    parentOf: (id) => byId.get(id)?.parentId ?? undefined,
    roleOf: (id) => byId.get(id)?.role,
    archived,
  };
};

export type MoveOutcome =
  | { readonly kind: "landed" }
  | {
      readonly kind: "refused";
      readonly by: TendyId;
      readonly words: string;
      readonly garden: readonly TendyId[];
    }
  | { readonly kind: "lapsed"; readonly waiting: readonly TendyId[] }
  | { readonly kind: "ended"; readonly tendy: TendyId }
  | { readonly kind: "stale"; readonly why: string };

export type MovedSetting = {
  readonly id: string;
  readonly label: string;
  readonly critical: boolean;
  readonly was: string;
  readonly becomes: string;
};

export const movedSettingLine = (one: MovedSetting): string =>
  `${one.label}${one.critical ? " (critical)" : ""}: ${one.was}, then ${one.becomes}`;

export const WHY_AT_MOST = 300;

export type HeadsAbove = {
  readonly from: readonly TendyId[];
  readonly to: readonly TendyId[];
};

export type MoveWaiting = {
  readonly id: string;
  readonly by: Hand;
  readonly asker: string;
  readonly tendy: TendyId;
  readonly name: string;
  readonly from: TendyId;
  readonly to: TendyId;
  readonly about: string;
  readonly why: string;
  readonly at: At;
  readonly changes: readonly MovedSetting[];
  readonly above: HeadsAbove;
  readonly due: At;
  readonly waiting: readonly TendyId[];
};

export type MoveKept = Omit<MoveWaiting, "above" | "due" | "waiting"> & {
  readonly settled: At;
  readonly outcome: MoveOutcome;
};

export type MoveBook = {
  readonly waiting: readonly MoveWaiting[];
  readonly kept: readonly MoveKept[];
};

export const NO_MOVES: MoveBook = { waiting: [], kept: [] };

const movedSetting = struct<MovedSetting>({
  id: text,
  label: text,
  critical: flag,
  was: text,
  becomes: text,
});

const asked = {
  id: text,
  by: hand,
  asker: text,
  tendy: TendyId,
  name: text,
  from: TendyId,
  to: TendyId,
  about: text,
  why: text,
  at,
  changes: list(movedSetting),
};

const moveOutcome = union<MoveOutcome>({
  landed: {},
  refused: { by: TendyId, words: text, garden: list(TendyId) },
  lapsed: { waiting: list(TendyId) },
  ended: { tendy: TendyId },
  stale: { why: text },
});

export const moveWaiting: Shaped<MoveWaiting> = struct<MoveWaiting>({
  ...asked,
  above: struct<HeadsAbove>({ from: list(TendyId), to: list(TendyId) }),
  due: at,
  waiting: list(TendyId),
});

export const moveBook: Shaped<MoveBook> = struct<MoveBook>({
  waiting: list(
    filledSince({ changes: [], above: { from: [], to: [] } }, moveWaiting),
  ),
  kept: list(
    filledSince(
      { changes: [] },
      struct<MoveKept>({ ...asked, settled: at, outcome: moveOutcome }),
    ),
  ),
});
