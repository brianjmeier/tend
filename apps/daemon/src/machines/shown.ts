import {
  markOf,
  type GardenBackyard,
  type Automations,
  type GardenAutomations,
  type GardenRepository,
  type TendyId,
  type TendyLine,
} from "../../../../packages/protocol/src/index";
import {
  getTendy,
  type Roster,
  type RosterEntry,
} from "../../../../packages/tend/src/ports";
import type { Data, Tendy } from "../../../../packages/view/src/index";
import type { MachineId } from "../../../../packages/world/src/index";
import type { Report } from "../scope/task";
import { eachChange, type Pulse } from "../serve/pulse";
import type { Placement, Tendies } from "../tendies/index";
import { snoozesShown } from "../tendies/snoozes";
import { joined, type Placed } from "./joined";
import type { FarTendy, Listed } from "./listings";
import type { Host } from "./route";

export type Near = Pick<
  Data,
  | "asks"
  | "answered"
  | "drawn"
  | "pages"
  | "threads"
  | "waiting"
  | "machines"
  | "descriptions"
  | "views"
  | "appearances"
  | "moves"
> & {
  readonly automationsOf: (garden: TendyId) => Automations;
  readonly repositoryOf: (garden: TendyId) => GardenRepository;
};

export type ShownOptions = {
  readonly machine: MachineId;
  readonly tendies: Pick<
    Tendies,
    | "root"
    | "roster"
    | "lines"
    | "members"
    | "data"
    | "known"
    | "placedOf"
    | "grewIn"
    | "snoozes"
    | "backyard"
  >;
  readonly far: Listed;
  readonly elsewhere: () => readonly RosterEntry[];
  readonly report: Report;
};

type Climbed =
  | {
      readonly kind: "on";
      readonly parent: TendyId | null;
      readonly above: readonly TendyId[];
    }
  | { readonly kind: "off" };

const OFF_TREE: Climbed = { kind: "off" };

export type Standing =
  { readonly kind: "on"; readonly garden: TendyId } | { readonly kind: "off" };

export type Shown = {
  roster(): Roster;
  above(garden: TendyId): readonly TendyId[];
  grownAbove(garden: TendyId): readonly TendyId[];
  gardenOf(tendy: TendyId): Standing;
  lines(): readonly TendyLine[];
  data(near: Near, own: Roster): Data;
  host(tendy: TendyId): Host;
  runsOn(tendy: TendyId): readonly MachineId[];
  followStrays(
    pulse: Pick<Pulse, "sequence" | "after">,
    signal: AbortSignal,
  ): Promise<void>;
};

const believedEntry = (one: FarTendy): RosterEntry => ({
  id: one.id,
  name: one.name,
  role: one.role,
  parent: one.parent,
  machine: one.machine as MachineId,
  worktree: null,
  state: one.state,
  helping: one.helping,
  reach: one.reach,
  kept: one.kept,
  turns: one.turns,
  result: one.result,
  runsOn: null,
  snooze: { kind: "awake" },
  owing: "nothing",
  generation: 0,
  stall: null,
});

const believedLine = (one: FarTendy): TendyLine => ({
  id: one.id,
  name: one.name,
  role: one.role,
  parent: one.parent,
  machine: one.machine,
  helping: one.helping,
  kept: one.kept,
  state: one.state,
  turns: one.turns,
  result: markOf(one.result),
});

const believedTendy = ({
  result: _result,
  turns: _turns,
  reach: _reach,
  ...tendy
}: FarTendy): Tendy => tendy;

export const farEntriesOf =
  (far: Pick<Listed, "tendies">): (() => readonly RosterEntry[]) =>
  () =>
    far.tendies().map(believedEntry);

export const shown = ({
  machine,
  tendies,
  far,
  elsewhere,
  report,
}: ShownOptions): Shown => {
  const joinedOf = <
    T extends { readonly id: TendyId; readonly parent: TendyId | null },
  >(
    own: readonly T[],
    others: readonly T[],
  ): readonly T[] => joined(tendies.root(), own, others);
  const joinedRoster = (own: Roster): Roster => ({
    entries: joinedOf(own.entries, elsewhere()),
  });
  const roster = (): Roster => joinedRoster(tendies.roster());
  const told = new Set<TendyId>();
  const rosterWords = `${machine}'s roster`;
  const tellStrays = async (): Promise<void> => {
    const held = new Set(
      joinedOf<Placed>(tendies.members(), far.tendies()).map((one) => one.id),
    );
    const strays = far.tendies().filter((one) => !held.has(one.id));
    [...told]
      .filter((id) => !strays.some((one) => one.id === id))
      .forEach((id) => told.delete(id));
    strays
      .filter((one) => !told.has(one.id))
      .forEach((one) => {
        told.add(one.id);
        report(
          `${one.name} is listed on ${one.machine}, but it is not on ${rosterWords}, so ${machine} does not show it`,
          new Error(`nothing it stands under is on ${rosterWords}`),
        );
      });
  };
  const placedOf = (tendy: TendyId): Placement => {
    const here = tendies.placedOf(tendy);
    if (here.kind === "live") return here;
    const away = far.tendies().find((one) => one.id === tendy);
    return away === undefined
      ? { kind: "none" }
      : { kind: "live", parent: away.parent };
  };
  const grownOf = (tendy: TendyId): Placement => {
    const grew = tendies.grewIn(tendy);
    return grew === null ? placedOf(tendy) : { kind: "live", parent: grew };
  };
  const climbed = (
    tendy: TendyId,
    placing: (tendy: TendyId) => Placement,
  ): Climbed => {
    const placed = placing(tendy);
    if (placed.kind === "none") return OFF_TREE;
    const chain: TendyId[] = [];
    let at = placed.parent;
    while (at !== null && !chain.includes(at)) {
      chain.push(at);
      const next = placing(at);
      if (next.kind === "none") return OFF_TREE;
      at = next.parent;
    }
    return at === null && (chain.at(-1) ?? tendy) === tendies.root()
      ? { kind: "on", parent: placed.parent, above: chain }
      : OFF_TREE;
  };
  const aboveBy = (
    garden: TendyId,
    placing: (tendy: TendyId) => Placement,
  ): readonly TendyId[] => {
    const at = climbed(garden, placing);
    return at.kind === "on" ? at.above : [];
  };
  const gardenOf = (tendy: TendyId): Standing => {
    const at = climbed(tendy, grownOf);
    return at.kind === "on"
      ? { kind: "on", garden: at.parent ?? tendy }
      : { kind: "off" };
  };
  const backyardHere = (): readonly GardenBackyard[] => {
    const garden = tendies.backyard();
    return garden === null ? [] : [{ machine, garden }];
  };
  return {
    roster,
    above: (garden) => aboveBy(garden, placedOf),
    grownAbove: (garden) => aboveBy(garden, grownOf),
    gardenOf,
    lines: () => joinedOf(tendies.lines(), far.tendies().map(believedLine)),
    data: (near, ownRoster) => {
      const own = tendies.data();
      const held = joinedRoster(ownRoster);
      const ids = new Set(held.entries.map((entry) => entry.id));
      const shownFar = <T>(
        kept: readonly T[],
        tendyOf: (one: T) => TendyId,
      ): readonly T[] => kept.filter((one) => ids.has(tendyOf(one)));
      return {
        ...own,
        tendies: joinedOf(own.tendies, far.tendies().map(believedTendy)),
        asks: [...near.asks, ...shownFar(far.asks(), (one) => one.from)],
        answered: [
          ...near.answered,
          ...shownFar(far.answered(), (one) => one.ask.from),
        ],
        drawn: [...near.drawn, ...shownFar(far.drawn(), (one) => one.by)],
        pages: [...near.pages, ...shownFar(far.pages(), (one) => one.tendy)],
        threads: [
          ...near.threads,
          ...shownFar(far.threads(), (one) => one.tendy),
        ],
        descriptions: [
          ...near.descriptions,
          ...shownFar(far.descriptions(), (one) => one.tendy),
        ],
        views: [...near.views, ...shownFar(far.views(), (one) => one.garden)],
        waiting: near.waiting,
        machines: near.machines,
        appearances: near.appearances,
        automations: held.entries.map((entry): GardenAutomations => ({
          garden: entry.id,
          automations: near.automationsOf(entry.id),
        })),
        repositories: held.entries.map((entry) => near.repositoryOf(entry.id)),
        machineRoles: [...own.machineRoles, ...far.roles()],
        homesAway: own.homesAway,
        moves: near.moves,
        snoozes: [
          ...snoozesShown(tendies.snoozes()),
          ...shownFar(far.snoozes(), (one) => one.garden),
        ],
        backyards: [
          ...backyardHere(),
          ...shownFar(far.backyards(), (one) => one.garden),
        ],
      };
    },
    host: (tendy) => {
      const entry = getTendy(roster(), tendy);
      if (entry !== null)
        return entry.machine === machine
          ? { kind: "here" }
          : { kind: "away", machine: entry.machine };
      const ended = far.ended(tendy);
      return ended === null ? { kind: "here" } : { kind: "ended", ...ended };
    },
    runsOn: (tendy) => [
      ...(tendies.known(tendy) ? [machine] : []),
      ...far
        .tendies()
        .filter((one) => one.id === tendy)
        .map((one) => one.machine as MachineId),
    ],
    followStrays: (pulse, signal) =>
      eachChange(pulse, tellStrays, signal).catch((error: unknown) =>
        report(
          `telling of Tendies another machine lists that are not on ${rosterWords}`,
          error,
        ),
      ),
  };
};
