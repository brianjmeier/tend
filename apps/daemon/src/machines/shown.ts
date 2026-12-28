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
import { joined } from "./joined";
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
    | "data"
    | "known"
    | "placedOf"
    | "grewIn"
    | "snoozes"
    | "backyard"
  > & { readonly topologyRevision?: () => number };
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
  let lastJoinedRoster: {
    readonly root: TendyId | null;
    readonly own: Roster;
    readonly otherEntries: readonly RosterEntry[];
    readonly result: Roster;
  } | null = null;
  const sameEntries = (
    one: readonly RosterEntry[],
    other: readonly RosterEntry[],
  ): boolean => {
    if (one === other) return true;
    if (one.length !== other.length) return false;
    for (let i = 0; i < one.length; i += 1)
      if (one[i] !== other[i]) return false;
    return true;
  };
  const joinedRoster = (own: Roster): Roster => {
    const rootNow = tendies.root();
    const otherEntries = elsewhere();
    if (
      lastJoinedRoster !== null &&
      lastJoinedRoster.root === rootNow &&
      lastJoinedRoster.own === own &&
      sameEntries(lastJoinedRoster.otherEntries, otherEntries)
    )
      return lastJoinedRoster.result;
    const entries = joinedOf(own.entries, otherEntries);
    const result =
      otherEntries.length === 0 && entries === own.entries ? own : { entries };
    lastJoinedRoster = { root: rootNow, own, otherEntries, result };
    return result;
  };
  const roster = (): Roster => joinedRoster(tendies.roster());
  const told = new Set<TendyId>();
  const rosterWords = `${machine}'s roster`;
  const tellStrays = async (): Promise<void> => {
    const away = far.tendies();
    if (away.length === 0 && told.size === 0) return;
    const held = roster();
    const strays = away.filter((one) => getTendy(held, one.id) === null);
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
    const awayList = far.tendies();
    if (awayList.length === 0) return { kind: "none" };
    const away = awayList.find((one) => one.id === tendy);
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
  let treeRev = -1;
  let treeRoot: TendyId | null = null;
  let treeFar: readonly FarTendy[] | null = null;
  const placedClimbedCache = new Map<TendyId, Climbed>();
  const grownClimbedCache = new Map<TendyId, Climbed>();
  const cachedClimbed = (tendy: TendyId, kind: "placed" | "grown"): Climbed => {
    const revFn = tendies.topologyRevision;
    if (revFn === undefined)
      return climbed(tendy, kind === "placed" ? placedOf : grownOf);
    const rev = revFn();
    const rootNow = tendies.root();
    const farNow = far.tendies();
    if (rev !== treeRev || rootNow !== treeRoot || farNow !== treeFar) {
      treeRev = rev;
      treeRoot = rootNow;
      treeFar = farNow;
      placedClimbedCache.clear();
      grownClimbedCache.clear();
    }
    const cache = kind === "placed" ? placedClimbedCache : grownClimbedCache;
    let found = cache.get(tendy);
    if (found === undefined) {
      found = climbed(tendy, kind === "placed" ? placedOf : grownOf);
      cache.set(tendy, found);
    }
    return found;
  };
  const aboveBy = (
    garden: TendyId,
    kind: "placed" | "grown",
  ): readonly TendyId[] => {
    const at = cachedClimbed(garden, kind);
    return at.kind === "on" ? at.above : [];
  };
  const gardenOf = (tendy: TendyId): Standing => {
    const at = cachedClimbed(tendy, "grown");
    return at.kind === "on"
      ? { kind: "on", garden: at.parent ?? tendy }
      : { kind: "off" };
  };
  const automationsCache = new Map<
    TendyId,
    { readonly on: GardenAutomations; readonly off: GardenAutomations }
  >();
  const automationItem = (
    garden: TendyId,
    automations: Automations,
  ): GardenAutomations => {
    let pair = automationsCache.get(garden);
    if (pair === undefined) {
      pair = {
        on: { garden, automations: "on" },
        off: { garden, automations: "off" },
      };
      if (automationsCache.size > 4096) automationsCache.clear();
      automationsCache.set(garden, pair);
    }
    return automations === "on" ? pair.on : pair.off;
  };
  const repoCache = new Map<TendyId, GardenRepository>();
  const repoItem = (next: GardenRepository): GardenRepository => {
    const prev = repoCache.get(next.garden);
    if (
      prev !== undefined &&
      prev.repository === next.repository &&
      prev.from.kind === next.from.kind &&
      (prev.from.kind !== "chosen" ||
        (next.from.kind === "chosen" && prev.from.at === next.from.at))
    )
      return prev;
    if (repoCache.size > 4096) repoCache.clear();
    repoCache.set(next.garden, next);
    return next;
  };
  const EMPTY_SNOOZES: readonly ReturnType<typeof snoozesShown>[number][] = [];
  const EMPTY_BACKYARDS: readonly GardenBackyard[] = [];
  let lastAutomations: readonly GardenAutomations[] | null = null;
  let lastRepositories: readonly GardenRepository[] | null = null;
  let lastBackyardGarden: TendyId | null = null;
  let lastBackyardValue: readonly GardenBackyard[] = EMPTY_BACKYARDS;
  const reuseSameArray = <T>(
    prev: readonly T[] | null,
    next: readonly T[],
  ): readonly T[] => {
    if (prev === null || prev.length !== next.length) return next;
    for (let i = 0; i < next.length; i += 1)
      if (prev[i] !== next[i]) return next;
    return prev;
  };
  const backyardHere = (): readonly GardenBackyard[] => {
    const garden = tendies.backyard();
    if (garden === null) return EMPTY_BACKYARDS;
    if (lastBackyardGarden === garden) return lastBackyardValue;
    lastBackyardGarden = garden;
    lastBackyardValue = [{ machine, garden }];
    return lastBackyardValue;
  };
  return {
    roster,
    above: (garden) => aboveBy(garden, "placed"),
    grownAbove: (garden) => aboveBy(garden, "grown"),
    gardenOf,
    lines: () => joinedOf(tendies.lines(), far.tendies().map(believedLine)),
    data: (near, ownRoster) => {
      const own = tendies.data(ownRoster);
      const held = joinedRoster(ownRoster);
      const ids = new Set(held.entries.map((entry) => entry.id));
      const shownFar = <T>(
        kept: readonly T[],
        tendyOf: (one: T) => TendyId,
      ): readonly T[] =>
        kept.length === 0 ? kept : kept.filter((one) => ids.has(tendyOf(one)));
      const join = <T>(
        nearItems: readonly T[],
        farItems: readonly T[],
      ): readonly T[] =>
        farItems.length === 0 ? nearItems : [...nearItems, ...farItems];
      const farTendies = far.tendies();
      const farRoles = far.roles();
      const nextAutomations = reuseSameArray(
        lastAutomations,
        held.entries.map((entry): GardenAutomations =>
          automationItem(entry.id, near.automationsOf(entry.id)),
        ),
      );
      lastAutomations = nextAutomations;
      const nextRepositories = reuseSameArray(
        lastRepositories,
        held.entries.map((entry) => repoItem(near.repositoryOf(entry.id))),
      );
      lastRepositories = nextRepositories;
      const ownSnoozes = tendies.snoozes();
      const shownSnoozes =
        ownSnoozes.size === 0 ? EMPTY_SNOOZES : snoozesShown(ownSnoozes);
      return {
        ...own,
        tendies:
          farTendies.length === 0
            ? joinedOf(own.tendies, [])
            : joinedOf(own.tendies, farTendies.map(believedTendy)),
        asks: join(
          near.asks,
          shownFar(far.asks(), (one) => one.from),
        ),
        answered: join(
          near.answered,
          shownFar(far.answered(), (one) => one.ask.from),
        ),
        drawn: join(
          near.drawn,
          shownFar(far.drawn(), (one) => one.by),
        ),
        pages: join(
          near.pages,
          shownFar(far.pages(), (one) => one.tendy),
        ),
        threads: join(
          near.threads,
          shownFar(far.threads(), (one) => one.tendy),
        ),
        descriptions: join(
          near.descriptions,
          shownFar(far.descriptions(), (one) => one.tendy),
        ),
        views: join(
          near.views,
          shownFar(far.views(), (one) => one.garden),
        ),
        waiting: near.waiting,
        machines: near.machines,
        appearances: near.appearances,
        automations: nextAutomations,
        repositories: nextRepositories,
        machineRoles: join(own.machineRoles, farRoles),
        homesAway: own.homesAway,
        moves: near.moves,
        snoozes: join(
          shownSnoozes,
          shownFar(far.snoozes(), (one) => one.garden),
        ),
        backyards: join(
          backyardHere(),
          shownFar(far.backyards(), (one) => one.garden),
        ),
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
