import { KIT_DESCRIBER, staticNote } from "../../kit/src/index";
import { cardFrom, notesIn } from "../../tend/src/describe";
import {
  bindsSource,
  callKindsOf,
  callPlaceOf,
  coreSourceOf,
  type WantsKind,
  expandedBoard,
  listed,
  pressesIn,
  type RowSlot,
  shapeOfComponent,
  decodeWith,
  givenIn,
  givenTo,
  moveRefusal,
  andJoined,
  cutStanding,
  wholeWorkWords,
  workWords,
  movedSettingLine,
  type After,
  readingOf,
  rowsOf,
  regionOf,
  RegionId,
  roleNameIn,
  shownRegions,
  isKept,
  type Call,
  type CallTrouble,
  type CallId,
  type At,
  type Decoder,
  type Maker,
  isToolkitCard,
  type BoundRegion,
  type ComponentCatalogue,
  type ComponentId,
  type ListedComponent,
  type Params,
  type Reading,
  type RegionTrouble,
  type GardenBoard,
  type Proposal,
  type Proposer,
  type Region,
  type Shape,
  type SourceRead,
  type SourceBinding,
  sourceKey,
  type Standing,
  type Subject,
  type TendyId,
  type View,
  type WaitingCall,
  type WorkState,
  type Leaves,
  orderedAfter,
  questionsOf,
  isOnTheRemote,
  refPlaceWords,
} from "../../protocol/src/index";
import {
  faceOf,
  IDLE,
  WAITS_FOR_THE_WAKE,
  WAITS_FOR_A_FREE_TURN,
  type Face,
  type Rest,
  restingPose,
  type Pose,
  HOME_NAME,
  homeOf,
  isHelper,
  isListed,
  shownNameOf,
  roleWordsIn,
  rolesOn,
  offeredOn,
  type AsksView,
  type CallView,
  type TroubleShown,
  type Board,
  type BoardRegion,
  type GardenChoice,
  type Data,
  type Drawing,
  type DrawingView,
  type FillBoard,
  type ListItem,
  type ListView,
  type Moves,
  type MoveAsked,
  type Palette,
  type ProposalView,
  type DetailsView,
  type HoldsView,
  type RunningView,
  type SourceView,
  type Tendy,
  type TendyHeaderView,
  type TendyRowHead,
  type RowSnooze,
  type TendyRowView,
  type WaitingLine,
  type RowsQuiet,
  type RowsRead,
} from "./index";
import { ageOf, whenWords } from "./age";
import {
  callsOf,
  callsOnYou,
  faceIn,
  stateCallWords,
  stateShown,
  troubleOf,
} from "./calls";
import { callsReach, snoozeOf } from "./snooze";
import { withoutPresses } from "./offered";
import { piecesOf, presser, type PressedOn, type PressShown } from "./press";
import { askLineOf, askViewOf, distinctMaps, mapKeyOf } from "./asks";
import { holdsViewOf } from "./holds";
import { heardWords, machineWords } from "./machines";
import { isHiddenBackyard, isShown } from "./backyards";
import { isWaiting, tendyOfCall, waitingWords, waitsWords } from "./waiting";
import { repositoryLineOf } from "./repository";
import { graphedOf } from "./graphed";

export {
  heardWords,
  homeSettingsWords,
  machineChoices,
  machineWords,
  secretWords,
} from "./machines";
export {
  homeKnownOf,
  linkedWith,
  linkedWithout,
  programEntryOf,
  programsWith,
  setUpMachinesOf,
  setUpOf,
  type ProgramsRead,
  type SetUp,
  type SetUpReads,
} from "./set-up";

const commitsStayWords = (ref: string, machine: string): string =>
  isOnTheRemote(ref)
    ? `Its commits stay ${refPlaceWords(ref, machine)}, since Tend cannot remove them from there yet.`
    : `Its commits that were never pushed can no longer be restored: they stay only ${refPlaceWords(ref, machine)}.`;

export const staysWords = (leaves: Leaves, machine: string): string => {
  if (leaves.kind === "commits") return commitsStayWords(leaves.ref, machine);
  if (leaves.kind === "changes")
    return [
      ...(leaves.commits === null
        ? []
        : [commitsStayWords(leaves.commits, machine)]),
      `Its changes that were not committed can no longer be restored: they stay only ${refPlaceWords(leaves.ref, machine)}.`,
    ].join(" ");
  if (leaves.kind === "checkout")
    return `Its folder is at ${leaves.at}: ${leaves.why}.`;
  return "Nothing of it stays.";
};

type Place = {
  readonly at: (
    within: readonly string[],
    row: number,
    slot: RowSlot,
  ) => PressShown | null;
  readonly on: PressedOn;
  readonly unpressed: string | null;
};

const UNLOCKED = "These rows can be pressed once you lock the layout.";

const unpressedOf = (pressable: boolean, place: Place): string | null =>
  pressable ? place.unpressed : null;

const rowsReadOf = (
  source: SourceBinding,
  quiet: RowsQuiet | null,
  read: SourceRead | null,
  pressable: boolean,
): RowsRead => {
  if (read === null) return { source, at: null, failed: null, quiet };
  if (read.kind === "read") return { source, at: read.at, failed: null, quiet };
  if (read.kind === "kept")
    return {
      source,
      at: read.at,
      failed: { why: read.why, since: read.since, pressesWait: pressable },
      quiet,
    };
  return {
    source,
    at: null,
    failed: { why: read.why, since: read.since, pressesWait: false },
    quiet,
  };
};

const placeKey = (
  within: readonly string[],
  row: number,
  slot: RowSlot,
): string => JSON.stringify([within, row, slot]);

const isWords = (said: string): boolean => said !== "";

export const tendiesWords = (count: number): string =>
  count === 1 ? "1 Tendy" : `${count} Tendies`;

export const waitingPoseOf = (data: Data): Pose =>
  restingPose(
    waitsOnYouWords(
      data.tendies.filter((tendy) => callsOnYou(data, tendy)).length,
    ),
  );

export const waitsOnYouWords = (calling: number): string | null => {
  if (calling === 0) return null;
  return calling === 1
    ? "1 Tendy waits on you."
    : `${calling} Tendies wait on you.`;
};

const askIdOf = (state: WorkState): CallId | null =>
  state.kind === "waitingOnYou" ? state.ask : null;

const layoutOf = (board: GardenBoard): Board["layout"] =>
  board.proposals.length === 0
    ? { kind: "locked" }
    : { kind: "changes", count: board.proposals.length };

const cameWithout = (id: ComponentId): string =>
  `${id} came without its regions from the daemon that lists this board.`;

const LEFT_TO_THE_BOARD: Readonly<Partial<Record<Shape, string>>> = {
  drawing: "A drawing",
  canvas: "A canvas",
};

export const onlyOnTheBoard = (shape: Shape): string | null => {
  const left = LEFT_TO_THE_BOARD[shape];
  return left === undefined
    ? null
    : `${left} shows on a board's own regions, not inside a component.`;
};

const insideTrouble = (
  region: Region,
  troubles: readonly RegionTrouble[],
  listed: ReadonlyMap<ComponentId, ListedComponent>,
): string | null => {
  const named = troubles.find((one) => one.region === region.id);
  if (named !== undefined) return named.why;
  if (!bindsSource(region))
    return listed.has(region.component) ? null : cameWithout(region.component);
  const shape = coreSourceOf(region.source.name)?.shape;
  return shape === undefined ? null : onlyOnTheBoard(shape);
};

type ListedDecoded = ReturnType<
  typeof decodeWith<typeof listed extends Decoder<infer T> ? T : never>
>;

const LISTED_DECODE_CACHE = new WeakMap<object, ListedDecoded>();
const GRAPHED_CACHE = new WeakMap<object, ReturnType<typeof graphedOf>>();

const decodeListed = (value: unknown): ListedDecoded => {
  if (typeof value === "object" && value !== null) {
    const cached = LISTED_DECODE_CACHE.get(value);
    if (cached !== undefined) return cached;
    const decoded = decodeWith(listed, value);
    LISTED_DECODE_CACHE.set(value, decoded);
    return decoded;
  }
  return decodeWith(listed, value);
};

const decodeGraphed = (
  value: Parameters<typeof graphedOf>[0],
): ReturnType<typeof graphedOf> => {
  if (typeof value === "object" && value !== null) {
    const cached = GRAPHED_CACHE.get(value);
    if (cached !== undefined) return cached;
    const decoded = graphedOf(value);
    GRAPHED_CACHE.set(value, decoded);
    return decoded;
  }
  return graphedOf(value);
};

type PressesCacheEntry = {
  readonly troubles: readonly RegionTrouble[];
  readonly components: readonly ListedComponent[];
  readonly readings: readonly Reading[] | null;
  readonly byRegion: Map<string, ReturnType<typeof pressesIn>>;
};

const PRESSES_CACHE = new WeakMap<GardenBoard, PressesCacheEntry>();

const cachedPressesIn = (
  board: GardenBoard,
  owner: Tendy,
  regionId: string,
): ReturnType<typeof pressesIn> => {
  let entry = PRESSES_CACHE.get(board);
  if (
    entry === undefined ||
    entry.troubles !== owner.troubles ||
    entry.components !== owner.components ||
    entry.readings !== owner.readings
  ) {
    entry = {
      troubles: owner.troubles,
      components: owner.components,
      readings: owner.readings,
      byRegion: new Map(),
    };
    PRESSES_CACHE.set(board, entry);
  }
  const cached = entry.byRegion.get(regionId);
  if (cached !== undefined) return cached;
  const computed = pressesIn(
    {
      board,
      troubles: owner.troubles,
      components: owner.components,
      readings: owner.readings ?? [],
    },
    regionId,
  );
  entry.byRegion.set(regionId, computed);
  return computed;
};

const subjectKey = (subject: Subject): string =>
  subject.kind === "tendy" || subject.kind === "terminal"
    ? `${subject.kind}:${subject.tendy}`
    : subject.kind;

type TimedViews = {
  readonly now: number;
  readonly facts: Map<string, GardenFacts>;
  readonly boards: WeakMap<GardenBoard, Map<string, Board>>;
  readonly rowHeads: Map<string, TendyRowHead>;
  tree?: GardenTree;
};

type DataIndex = {
  readonly home: Tendy | null;
  readonly homeId: TendyId | null;
  readonly byId: ReadonlyMap<string, Tendy>;
  readonly children: ReadonlyMap<string, readonly Tendy[]>;
  readonly yards: ReadonlyMap<TendyId, string>;
  readonly yardByMachine: ReadonlyMap<string, TendyId>;
  readonly untils: ReadonlyMap<TendyId, At>;
  readonly waits: ReadonlyMap<string, readonly string[]>;
  readonly asksById: ReadonlyMap<CallId, Call>;
  readonly asksByFrom: ReadonlyMap<TendyId, Call>;
  readonly movesByTendy: ReadonlyMap<TendyId, Data["moves"][number]>;
  readonly movesWaitingByTendy: ReadonlyMap<
    TendyId,
    readonly Data["moves"][number][]
  >;
  readonly homeChoice: readonly GardenChoice[];
  readonly gardens: readonly {
    readonly under: Tendy;
    readonly depth: number;
  }[];
  readonly startedCache: Map<TendyId, readonly Tendy[]>;
  readonly backyardsCache: Map<TendyId, readonly Tendy[]>;
  readonly helpersCache: Map<TendyId, readonly Tendy[]>;
  readonly insideCache: Map<TendyId, readonly Tendy[]>;
  readonly offeredCache: Map<string, ReturnType<typeof offeredOn>>;
  views?: TimedViews;
  readonly choicesCache: Map<TendyId, readonly GardenChoice[]>;
  readonly stepsCache: Map<TendyId, Pick<Moves, "up" | "down" | "beside">>;
};

const viewsAt = (index: DataIndex, now: number): TimedViews => {
  if (index.views?.now === now) return index.views;
  index.views = {
    now,
    facts: new Map(),
    boards: new WeakMap(),
    rowHeads: new Map(),
  };
  return index.views;
};

const DATA_CACHE = new WeakMap<Data, DataIndex>();

const EMPTY_TENDIES: readonly Tendy[] = [];
const EMPTY_STRINGS: readonly string[] = [];
const EMPTY_MOVES: readonly Data["moves"][number][] = [];

const dataIndexOf = (data: Data): DataIndex => {
  const cached = DATA_CACHE.get(data);
  if (cached !== undefined) return cached;
  const home = homeOf(data);
  const homeId = home === null ? null : home.id;
  const byId = new Map<string, Tendy>();
  const children = new Map<string, Tendy[]>();
  for (const tendy of data.tendies) {
    byId.set(tendy.id, tendy);
    if (tendy.parent !== null) {
      let list = children.get(tendy.parent);
      if (list === undefined) {
        list = [];
        children.set(tendy.parent, list);
      }
      list.push(tendy);
    }
  }
  const yards = new Map<TendyId, string>();
  const yardByMachine = new Map<string, TendyId>();
  for (const one of data.backyards) {
    yards.set(one.garden, one.machine);
    if (!yardByMachine.has(one.machine))
      yardByMachine.set(one.machine, one.garden);
  }
  const untils = new Map<TendyId, At>();
  for (const one of data.snoozes) untils.set(one.garden, one.until);
  const waits = new Map<string, string[]>();
  for (const call of data.waiting) {
    const by = isWaiting(call) ? tendyOfCall(data, call) : null;
    if (by !== null) {
      let list = waits.get(by);
      if (list === undefined) {
        list = [];
        waits.set(by, list);
      }
      list.push(waitsWords(waitingWords(data, call), call.machine));
    }
  }
  const asksById = new Map<CallId, Call>();
  const asksByFrom = new Map<TendyId, Call>();
  for (const ask of data.asks) {
    asksById.set(ask.id, ask);
    if (!asksByFrom.has(ask.from) && questionsOf(ask).length > 0)
      asksByFrom.set(ask.from, ask);
  }
  const movesByTendy = new Map<TendyId, Data["moves"][number]>();
  const movesWaitingByTendy = new Map<TendyId, Data["moves"][number][]>();
  for (const move of data.moves) {
    if (!movesByTendy.has(move.tendy)) movesByTendy.set(move.tendy, move);
    for (const waiter of move.waiting) {
      let list = movesWaitingByTendy.get(waiter);
      if (list === undefined) {
        list = [];
        movesWaitingByTendy.set(waiter, list);
      }
      list.push(move);
    }
  }
  const startedCache = new Map<TendyId, readonly Tendy[]>();
  const wakeOf = (tendy: Tendy): number => {
    const until = untils.get(tendy.id);
    return until === undefined ? Number.MAX_SAFE_INTEGER : Date.parse(until);
  };
  const startedOf = (id: TendyId): readonly Tendy[] => {
    const kept = startedCache.get(id);
    if (kept !== undefined) return kept;
    const listedKids = (children.get(id) ?? EMPTY_TENDIES).filter(isListed);
    let result: readonly Tendy[];
    if (yards.has(id))
      result = [...listedKids].sort((a, b) => wakeOf(a) - wakeOf(b));
    else if (id === homeId && yards.size > 0)
      result = listedKids.filter((tendy) => !yards.has(tendy.id));
    else result = listedKids;
    startedCache.set(id, result);
    return result;
  };
  const placedFrom = (
    id: TendyId,
    depth: number,
  ): readonly { readonly under: Tendy; readonly depth: number }[] =>
    startedOf(id).flatMap((under) => [
      { under, depth },
      ...placedFrom(under.id, depth + 1),
    ]);
  const homeChoice: readonly GardenChoice[] =
    homeId === null ? [] : [{ value: homeId, label: HOME_NAME, depth: 0 }];
  const gardens = homeId === null ? [] : placedFrom(homeId, 1);
  const index: DataIndex = {
    home,
    homeId,
    byId,
    children,
    yards,
    yardByMachine,
    untils,
    waits,
    asksById,
    asksByFrom,
    movesByTendy,
    movesWaitingByTendy,
    homeChoice,
    gardens,
    startedCache,
    backyardsCache: new Map(),
    helpersCache: new Map(),
    insideCache: new Map(),
    offeredCache: new Map(),
    choicesCache: new Map(),
    stepsCache: new Map(),
  };
  DATA_CACHE.set(data, index);
  return index;
};

const tendyOf = (data: Data, subject: Subject): Tendy => {
  const index = dataIndexOf(data);
  const tendy =
    subject.kind === "tendy" ? index.byId.get(subject.tendy) : index.home;
  if (tendy === undefined || tendy === null)
    throw new Error(
      `No Tendy the data holds has the board of ${subject.kind === "tendy" ? subject.tendy : subject.kind}.`,
    );
  return tendy;
};

const lookupsOf = (data: Data, now: number, owner: Tendy) => {
  const index = dataIndexOf(data);
  const {
    home,
    homeId,
    byId,
    children,
    yards,
    yardByMachine,
    untils,
    waits,
    asksById,
    asksByFrom,
    movesByTendy,
    movesWaitingByTendy,
    homeChoice,
    gardens,
  } = index;
  const childrenOf = (id: TendyId): readonly Tendy[] =>
    children.get(id) ?? EMPTY_TENDIES;
  const wakeOf = (tendy: Tendy): number => {
    const until = untils.get(tendy.id);
    return until === undefined ? Number.MAX_SAFE_INTEGER : Date.parse(until);
  };
  const startedOf = (id: TendyId): readonly Tendy[] => {
    const kept = index.startedCache.get(id);
    if (kept !== undefined) return kept;
    const listedKids = childrenOf(id).filter(isListed);
    let result: readonly Tendy[];
    if (yards.has(id))
      result = [...listedKids].sort((a, b) => wakeOf(a) - wakeOf(b));
    else if (id === homeId && yards.size > 0)
      result = listedKids.filter((tendy) => !yards.has(tendy.id));
    else result = listedKids;
    index.startedCache.set(id, result);
    return result;
  };
  const backyardsOf = (id: TendyId): readonly Tendy[] => {
    const kept = index.backyardsCache.get(id);
    if (kept !== undefined) return kept;
    if (yards.size === 0) return EMPTY_TENDIES;
    const result = childrenOf(id).filter(
      (yard) => yards.has(yard.id) && !isHiddenBackyard(data, yard.id),
    );
    index.backyardsCache.set(id, result);
    return result;
  };
  const asleepOf = (id: TendyId): readonly Tendy[] =>
    backyardsOf(id)
      .flatMap((yard) => startedOf(yard.id))
      .sort((a, b) => wakeOf(a) - wakeOf(b));
  const helpersOf = (id: TendyId): readonly Tendy[] => {
    const kept = index.helpersCache.get(id);
    if (kept !== undefined) return kept;
    const result = childrenOf(id).filter(isHelper);
    index.helpersCache.set(id, result);
    return result;
  };
  const insideOf = (id: TendyId): readonly Tendy[] => {
    const kept = index.insideCache.get(id);
    if (kept !== undefined) return kept;
    const kids = childrenOf(id);
    const result =
      kids.length === 0
        ? EMPTY_TENDIES
        : kids.flatMap((child) => [child, ...insideOf(child.id)]);
    index.insideCache.set(id, result);
    return result;
  };
  const offeredFor = (machine: string): ReturnType<typeof offeredOn> => {
    const kept = index.offeredCache.get(machine);
    if (kept !== undefined) return kept;
    const result = offeredOn(data, machine);
    index.offeredCache.set(machine, result);
    return result;
  };
  const placeOf = (tendy: Tendy): string => {
    if (tendy.parent === null || tendy.parent === homeId) return HOME_NAME;
    return byId.get(tendy.parent)?.name ?? tendy.parent;
  };
  const machineOf = (tendy: Tendy): string | null =>
    home === null || tendy.machine === home.machine
      ? null
      : machineWords(tendy.machine);
  const yardOn = (machine: string): TendyId | null =>
    yardByMachine.get(machine) ?? null;
  const snoozeIn = (tendy: Tendy): RowSnooze => {
    if (yards.has(tendy.id)) return { kind: "backyard" };
    if (tendy.parent === null || tendy.helping !== null)
      return { kind: "never" };
    const until = untils.get(tendy.id);
    return until === undefined
      ? {
          kind: "snoozable",
          backyard:
            snoozeOf(data, tendy.id) === null ? yardOn(tendy.machine) : null,
        }
      : {
          kind: "snoozed",
          until,
          get wakesInto() {
            return choicesFor(tendy);
          },
        };
  };
  const nameOf = (tendy: Tendy): string => {
    const machine = yards.get(tendy.id);
    return machine === undefined || home === null || machine === home.machine
      ? tendy.name
      : `${tendy.name} · ${machineWords(machine)}`;
  };
  const heardOf = (tendy: Tendy): string | null =>
    heardWords(data, tendy.machine, now);
  const askOf = (tendy: Tendy): Call | undefined => {
    const waiting = askIdOf(tendy.state);
    return waiting === null ? asksByFrom.get(tendy.id) : asksById.get(waiting);
  };
  const askedOf = (tendy: Tendy): string => {
    const ask = askOf(tendy);
    return ask === undefined || questionsOf(ask).length === 0
      ? ""
      : askLineOf(ask);
  };
  const saidOf = (tendy: Tendy): string =>
    [standingOf(tendy.standing, now), tendy.line].find(isWords) ?? "";
  const unrevivedOf = (tendy: Tendy): string | null =>
    callsOf(data, tendy).flatMap((call) => {
      const trouble = troubleOf(call);
      return trouble?.kind === "unrevived"
        ? [stateCallWords(tendy, trouble)]
        : [];
    })[0] ?? null;
  const lineOf = (tendy: Tendy): string =>
    [
      askedOf(tendy),
      unrevivedOf(tendy) ?? "",
      tendy.state.kind === "held" ||
      tendy.state.kind === "waits" ||
      tendy.state.kind === "missed"
        ? faceOf(tendy.state, false).word
        : "",
      saidOf(tendy),
    ].find(isWords) ?? "";
  const mayHold = (tendy: Tendy, under: Tendy): boolean =>
    moveRefusal({
      tendy,
      parent: under.id,
      here: tendy.machine,
      seatOf: () => ({
        name: under.name,
        machine: under.machine,
        helping: under.helping,
        ended: false,
      }),
      live: data.tendies,
    }) === null;
  const maySit = (tendy: Tendy, under: Tendy): boolean =>
    under.id !== homeId && (under.id === tendy.parent || mayHold(tendy, under));
  const choicesFor = (tendy: Tendy): readonly GardenChoice[] => {
    const cached = index.choicesCache.get(tendy.id);
    if (cached !== undefined) return cached;
    const result: readonly GardenChoice[] = [
      ...homeChoice,
      ...gardens
        .filter(({ under }) => maySit(tendy, under))
        .map(({ under, depth }) => ({
          value: under.id,
          label: under.name,
          depth,
        })),
    ];
    index.choicesCache.set(tendy.id, result);
    return result;
  };
  const stays = (tendy: Tendy): boolean =>
    yards.has(tendy.id) || snoozeOf(data, tendy.id) !== null;
  const gardenNamed = (id: TendyId): string =>
    id === homeId ? HOME_NAME : (byId.get(id)?.name ?? id);
  const stepsOf = (tendy: Tendy): Pick<Moves, "up" | "down" | "beside"> => {
    const cached = index.stepsCache.get(tendy.id);
    if (cached !== undefined) return cached;
    const beside =
      tendy.parent === null || home === null || tendy.machine !== home.machine
        ? []
        : startedOf(tendy.parent).map((one) => one.id);
    const at = beside.indexOf(tendy.id);
    const result: Pick<Moves, "up" | "down" | "beside"> =
      at < 0
        ? { up: null, down: null, beside: [] }
        : {
            up:
              at === 0 ? null : placedBefore(beside, tendy.id, beside[at - 1]!),
            down:
              at === beside.length - 1
                ? null
                : placedBefore(beside, tendy.id, beside[at + 2] ?? null),
            beside,
          };
    index.stepsCache.set(tendy.id, result);
    return result;
  };
  const movingOf = (tendy: Tendy): string | null => {
    const move = movesByTendy.get(tendy.id);
    return move === undefined
      ? null
      : `moving into ${gardenNamed(move.to)}, waiting on ${andJoined(move.waiting.map(gardenNamed))}`;
  };
  const movesAskedOf = (tendy: Tendy): readonly MoveAsked[] => {
    const asked = movesWaitingByTendy.get(tendy.id) ?? EMPTY_MOVES;
    if (asked.length === 0) return [];
    return asked.map((move) => {
      const [from, into] = [gardenNamed(move.from), gardenNamed(move.to)];
      const question =
        move.from === tendy.id
          ? `Let ${move.name} go to ${into}?`
          : `Take ${move.name} in from ${from}?`;
      return {
        tendy: move.tendy,
        name: move.name,
        from,
        into,
        question,
        why: `${capital(move.asker)}: ${move.why}`,
        changes: move.changes.map(movedSettingLine),
      };
    });
  };
  const movesOf = (tendy: Tendy): Moves => {
    const parent = tendy.parent ?? owner.id;
    const waits = { moving: movingOf(tendy), asked: movesAskedOf(tendy) };
    const helper = tendy.helping !== null;
    const roles =
      helper || yards.has(tendy.id) ? [] : offeredFor(tendy.machine).roles;
    if (helper || stays(tendy))
      return {
        role: tendy.role,
        roles,
        parent,
        parents: [],
        up: null,
        down: null,
        beside: [],
        ...waits,
      };
    return {
      role: tendy.role,
      roles,
      parent,
      get parents() {
        return choicesFor(tendy);
      },
      get up() {
        return stepsOf(tendy).up;
      },
      get down() {
        return stepsOf(tendy).down;
      },
      get beside() {
        return stepsOf(tendy).beside;
      },
      ...waits,
    };
  };

  const watchesOf = ({ holds }: Tendy): readonly string[] =>
    holds === null || holds.looking.kind !== "looks"
      ? []
      : holds.listeners.flatMap(({ of }) =>
          of.kind === "written" ? [of.id] : [],
        );
  const restOf = (tendy: Tendy, face: Face): Rest | null => {
    if (face === WAITS_FOR_THE_WAKE || face === WAITS_FOR_A_FREE_TURN)
      return { kind: "reason", words: face.word };
    if (
      face.state !== "idle" ||
      snoozeOf(data, tendy.id) !== null ||
      unrevivedOf(tendy) !== null ||
      heardOf(tendy) !== null
    )
      return null;
    if (face !== IDLE) return { kind: "reason", words: face.word };
    const watches = watchesOf(tendy);
    if (watches.length > 0)
      return {
        kind: "reason",
        words: cutStanding(`keeps watch with ${andJoined(watches)}`),
      };
    return tendy.state.kind !== "idle" ||
      tendy.parent === null ||
      !isListed(tendy) ||
      yards.has(tendy.id) ||
      movesByTendy.has(tendy.id) ||
      startedOf(tendy.id).length > 0 ||
      helpersOf(tendy.id).some((helper) => helper.state.kind !== "idle")
      ? null
      : {
          kind: "nothing",
          words: `${face.word} ${ageOf(tendy.activeAt, now)}`,
          quietFor: now - Date.parse(tendy.activeAt),
        };
  };

  const { rowHeads } = viewsAt(index, now);
  const rowHeadOf = (tendy: Tendy): TendyRowHead => {
    const ownerKey = tendy.parent === null ? owner.id : "";
    const key = `${ownerKey}\u0000${tendy.id}`;
    const cached = rowHeads.get(key);
    if (cached !== undefined) return cached;
    const role = roleWordsIn(data, tendy);
    const face = faceIn(data, tendy);
    const head: TendyRowHead = {
      id: tendy.id,
      name: nameOf(tendy),
      role: role.name,
      palette: role.palette,
      place: placeOf(tendy),
      line: lineOf(tendy),
      age: ageOf(tendy.activeAt, now),
      state: face.state,
      machine: machineOf(tendy),
      heard: heardOf(tendy),
      callsHeld: waits.get(tendy.id) ?? EMPTY_STRINGS,
      unrevived: snoozeOf(data, tendy.id) === null ? unrevivedOf(tendy) : null,
      rest: restOf(tendy, face),
      snooze: snoozeIn(tendy),
      moves: movesOf(tendy),
    };
    rowHeads.set(key, head);
    return head;
  };
  const rowOf = (tendy: Tendy): TendyRowView => ({
    ...rowHeadOf(tendy),
    started: startedOf(tendy.id).map(rowOf),
  });
  return {
    home,
    homeId,
    byId,
    childrenOf,
    startedOf,
    backyardsOf,
    asleepOf,
    helpersOf,
    insideOf,
    placeOf,
    machineOf,
    heardOf,
    lineOf,
    rowHeadOf,
    rowOf,
  };
};

export const placedBefore = (
  beside: readonly TendyId[],
  tendy: TendyId,
  before: TendyId | null,
): After | null => {
  const rest = beside.filter((id) => id !== tendy);
  const at = before === null ? rest.length : rest.indexOf(before);
  if (at < 0) return null;
  const after: After = at === 0 ? "first" : rest[at - 1]!;
  return orderedAfter(beside, tendy, after, () => true).join() === beside.join()
    ? null
    : after;
};

export type GardenLine = {
  readonly id: TendyId;
  readonly name: string;
  readonly glyph: "home" | "sprout";
  readonly palette: Palette;
  readonly subject: Subject;
};

type Named = {
  readonly id: TendyId;
  readonly name: string;
  readonly palette: Palette;
};

const lineIn = (home: TendyId | null, garden: Named): GardenLine =>
  garden.id === home
    ? {
        id: garden.id,
        name: HOME_NAME,
        glyph: "home",
        palette: garden.palette,
        subject: { kind: "home" },
      }
    : {
        id: garden.id,
        name: garden.name,
        glyph: "sprout",
        palette: garden.palette,
        subject: { kind: "tendy", tendy: garden.id },
      };

const paletteIn = (data: Data, tendy: Tendy): Palette =>
  roleWordsIn(data, tendy).palette;

export const gardenLineOf = (data: Data, garden: Tendy): GardenLine =>
  lineIn(homeOf(data)?.id ?? null, {
    id: garden.id,
    name: shownNameOf(data, garden),
    palette: paletteIn(data, garden),
  });

export const pathTo = (data: Data, here: TendyId): readonly Tendy[] => {
  const tendy = dataIndexOf(data).byId.get(here);
  if (tendy === undefined) return [];
  return tendy.parent === null
    ? [tendy]
    : [...pathTo(data, tendy.parent), tendy];
};

export const gardenPathOf = (
  data: Data,
  here: TendyId,
): readonly GardenLine[] =>
  pathTo(data, here).map((tendy) => gardenLineOf(data, tendy));

export type GardenTree = {
  readonly home: TendyRowView;
  readonly gardens: readonly TendyRowView[];
  readonly backyards: readonly TendyRowHead[];
  readonly snoozed: readonly TendyRowView[];
};

export const gardenTreeOf = (data: Data, now: number): GardenTree | null => {
  const index = dataIndexOf(data);
  const home = index.home;
  if (home === null) return null;
  const views = viewsAt(index, now);
  if (views.tree !== undefined) return views.tree;
  const { startedOf, backyardsOf, asleepOf, rowHeadOf, rowOf } = lookupsOf(
    data,
    now,
    home,
  );
  const tree: GardenTree = {
    home: rowOf(home),
    gardens: startedOf(home.id).map(rowOf),
    backyards: backyardsOf(home.id).map(rowHeadOf),
    snoozed: asleepOf(home.id).map(rowOf),
  };
  views.tree = tree;
  return tree;
};

export const tendyRowOf = (
  data: Data,
  now: number,
  tendy: TendyId,
): TendyRowHead | null => {
  const home = homeOf(data);
  const found = data.tendies.find((one) => one.id === tendy);
  return home === null || found === undefined
    ? null
    : lookupsOf(data, now, home).rowHeadOf(found);
};

export const movableRow = (
  data: Data,
  now: number,
  tendy: TendyId,
): TendyRowHead | null => {
  const found = data.tendies.find((one) => one.id === tendy);
  const row =
    found === undefined || found.parent === null
      ? null
      : tendyRowOf(data, now, tendy);
  return row !== null &&
    row.moves.parents.some((one) => one.value !== row.moves.parent)
    ? row
    : null;
};

export const standingOf = (standing: Standing, now: number): string =>
  standing.kind === "set"
    ? `${standing.line} · ${whenWords(standing.at, now)}`
    : "";

const ENDED = "The Tendy that drew it has ended.";

const drewWords = (
  maker: string | null,
  proposer: string,
): readonly string[] =>
  maker === null || maker === proposer ? [] : [`${maker} drew this`];

const proposedWords = (proposer: string): string => `Proposed by ${proposer}`;

const whoWords = (
  maker: string | null,
  proposer: string | null,
  when: readonly string[],
): readonly string[] => {
  if (proposer !== null)
    return [proposedWords(proposer), ...drewWords(maker, proposer), ...when];
  return maker === null
    ? when.map((one) => `Drawn ${one}`)
    : [`${maker} drew this`, ...when];
};

const drawnLineOf = (
  maker: string | null,
  proposer: string | null,
  ended: boolean,
  at: At | null,
  now: number,
): string => {
  const when = at === null ? [] : [whenWords(at, now)];
  const who = whoWords(maker, proposer, when);
  return capital(
    [who.join(" · "), ...(ended ? [ENDED] : [])]
      .filter((one) => one !== "")
      .join(". "),
  );
};

const capital = (words: string): string =>
  words.charAt(0).toUpperCase() + words.slice(1);

export const stateWordsOf = (
  data: Data,
  tendy: Tendy,
  now: number,
): { readonly word: string; readonly age: readonly string[] } => {
  const face = faceIn(data, tendy);
  return {
    word: capital(face.word),
    age:
      tendy.state.kind === "working" &&
      tendy.state.silentFor !== null &&
      face.state === "working"
        ? []
        : [ageOf(tendy.activeAt, now)],
  };
};

export const wholeStateOf = (data: Data, tendy: Tendy): string => {
  const { word } = faceIn(data, tendy);
  return capital(
    word === workWords(tendy.state) ? wholeWorkWords(tendy.state) : word,
  );
};

export const listWaits = (list: ListView): number =>
  list.items.filter((item) => item.tone === "waits").length;

export const failedHeld = (holds: HoldsView): number =>
  holds.tendies
    .flatMap((holding) => holding.listeners)
    .filter((line) => line.trouble).length;

export type GardenFacts = {
  readonly header: TendyHeaderView;
  readonly details: DetailsView;
  readonly running: RunningView;
  readonly holds: HoldsView;
};

export const gardenFactsOf = (
  subject: Subject,
  data: Data,
  now: number,
): GardenFacts => {
  const views = viewsAt(dataIndexOf(data), now);
  const key = subjectKey(subject);
  const cached = views.facts.get(key);
  if (cached !== undefined) return cached;
  const owner = tendyOf(data, subject);
  const { homeId, byId, startedOf, insideOf, placeOf, machineOf, heardOf } =
    lookupsOf(data, now, owner);
  const isHome = owner.id === homeId;
  const here = startedOf(owner.id);
  const placeIn = (tendy: Tendy): number => {
    const roles = rolesOn(data, tendy.machine);
    const at = roles.findIndex((role) => role.id === tendy.role);
    return at === -1 ? roles.length : at;
  };
  const wearing = [...here]
    .sort((one, other) => placeIn(one) - placeIn(other))
    .map((tendy) => roleWordsIn(data, tendy).name);
  const running: RunningView = {
    items: [...new Set(wearing)].map((name) => ({
      name,
      line: tendiesWords(wearing.filter((one) => one === name).length),
      tone: "plain" as const,
    })),
  };
  const inside = insideOf(owner.id).filter((one) => isShown(data, one)).length;
  const machine = machineOf(owner);
  const facts = isHome
    ? [tendiesWords(inside)]
    : [
        faceIn(data, owner).word,
        `in ${placeOf(owner)}`,
        machine === null ? "" : `on ${machine}`,
        inside === 0 ? "" : tendiesWords(inside),
      ].filter(isWords);
  const heard = heardOf(owner);
  const role = roleWordsIn(data, owner);
  const header: TendyHeaderView = {
    tendy: owner.id,
    name: isHome ? HOME_NAME : shownNameOf(data, owner),
    palette: isHome ? "home" : role.palette,
    role: isHome || isHelper(owner) ? null : role.name,
    facts,
    heard,
  };
  const holds = holdsViewOf(
    {
      garden: header.name,
      machineOf: (tendy) => machineWords(tendy.machine),
      nameOf: (id) =>
        id === homeId ? HOME_NAME : (byId.get(id)?.name ?? null),
      roleOf: (tendy) => roleWordsIn(data, tendy),
      now,
    },
    owner,
    here,
  );

  const words = stateWordsOf(data, owner, now);
  const state = [
    words.word,
    ...words.age,
    inside === 0 ? "" : tendiesWords(inside),
    heard ?? "",
  ].filter(isWords);
  const result: GardenFacts = {
    header,
    details: {
      tendy: owner.id,
      state,
      standing: standingOf(owner.standing, now),
    },
    running,
    holds,
  };
  views.facts.set(key, result);
  return result;
};

const toolkitMakerIn = (data: Data, toolkit: string): string => {
  const named = data.tendies
    .flatMap((tendy) => tendy.holds?.toolkits ?? [])
    .find((one) => one.toolkit === toolkit);
  return `the ${named?.name ?? toolkit} toolkit`;
};

export const toolkitCardsOf = (
  data: Data,
  tendy: TendyId,
  now: number,
): readonly DrawingView[] => {
  const owner = data.tendies.find((one) => one.id === tendy);
  if (owner === undefined) return [];
  return data.drawn
    .filter(
      (drawn) =>
        drawn.by === tendy &&
        drawn.made.kind === "toolkit" &&
        isToolkitCard(drawn.region, drawn.made) &&
        drawn.view.kind !== "page",
    )
    .map((drawn) => {
      const maker = toolkitMakerIn(data, drawn.region);
      return {
        by: owner.name,
        maker,
        line: drawnLineOf(maker, null, false, drawn.at, now),
        drawing: {
          kind: "view",
          pieces: piecesOf(drawn.view, "folded"),
          on: {
            board: { kind: "tendy", tendy },
            region: RegionId.spelled(drawn.region),
          },
        },
      };
    });
};

const inlineRows = (view: SourceView | null): boolean =>
  view === null ||
  view.shape === "list" ||
  view.shape === "graph" ||
  (view.shape === "component" &&
    view.view.regions.every((one) => inlineRows(one.view)));

const isBoardLink = (region: Region): boolean =>
  region.component === "board.link" || region.component === "board.note-link";

export const linkedContent = (source: SourceView | null) => {
  const drawn =
    source?.shape === "drawing"
      ? source.view
      : source?.shape === "canvas"
        ? source.view.drawn
        : null;
  if (drawn?.drawing.kind === "view")
    return { kind: "drawing", by: drawn.by, drawing: drawn.drawing } as const;
  return inlineRows(source)
    ? ({ kind: "inline" } as const)
    : ({ kind: "open" } as const);
};

export const fillBoard: FillBoard = (subject, board, data, now) =>
  fillBoardIn(subject, board, data, now, true);

const fillBoardIn = (
  subject: Subject,
  original: GardenBoard,
  data: Data,
  now: number,
  references: boolean,
): Board => {
  const { boards } = viewsAt(dataIndexOf(data), now);
  let byKey = boards.get(original);
  const cacheKey = `${subjectKey(subject)}:${references}`;
  const cachedBoard = byKey?.get(cacheKey);
  if (cachedBoard !== undefined) return cachedBoard;
  const board =
    references || original.proposals.length === 0
      ? original
      : { ...original, proposals: [] };
  const owner = tendyOf(data, subject);
  const { homeId, byId, startedOf, helpersOf, insideOf, rowOf } = lookupsOf(
    data,
    now,
    owner,
  );

  const isHome = owner.id === homeId;
  const members = isHome ? data.tendies : [owner, ...insideOf(owner.id)];
  const ownIds = new Set<string>(
    [owner, ...helpersOf(owner.id)].map((tendy) => tendy.id),
  );
  const inGarden = (call: WaitingCall): boolean => {
    const tendy = tendyOfCall(data, call);
    return tendy === null || byId.get(tendy) === undefined
      ? isHome
      : ownIds.has(tendy);
  };
  const lineOfCall = (call: WaitingCall): WaitingLine => ({
    key: call.id,
    what: waitingWords(data, call),
    machine: call.machine,
    since: ageOf(call.at, now),
    refused: call.refused === null ? null : call.refused.why,
    drop: { kind: "dropWaiting", waiting: call.id },
  });
  const troubleShown = (
    tendy: Tendy,
    trouble: CallTrouble,
  ): TroubleShown | null => {
    if (trouble.kind !== "refused") return stateShown(data, tendy, trouble);
    return ownIds.has(tendy.id)
      ? { kind: "refused", line: lineOfCall(trouble.call) }
      : null;
  };
  const callViewOf = (tendy: Tendy, call: Call): CallView | null => {
    if (isKept(call)) return askViewOf(data, tendy, call, now);
    const trouble = troubleOf(call);
    const shown = trouble === null ? null : troubleShown(tendy, trouble);
    return shown === null
      ? null
      : { key: call.id, wants: { kind: "trouble", shown } };
  };
  const calls = members
    .filter((tendy) => callsReach(data, owner.id, tendy.id))
    .flatMap((tendy) =>
      callsOf(data, tendy).flatMap((call) => callViewOf(tendy, call) ?? []),
    );
  const waiting = data.waiting
    .filter((call) => call.refused === null && inGarden(call))
    .map(lineOfCall);
  const asksOf = (kinds: readonly WantsKind[]): AsksView => ({
    calls: distinctMaps(
      calls.filter((call) => kinds.includes(call.wants.kind)),
      (call) => ("ask" in call ? mapKeyOf(call) : call.key),
    ),
    waiting: kinds.includes("trouble") ? waiting : [],
    none: callPlaceOf(kinds).none,
  });
  const { header, running, holds } = gardenFactsOf(subject, data, now);

  const drawingOf = (view: View, region: Region, made: Maker): Drawing => {
    const on = { board: subject, region: RegionId.spelled(region.id) };
    if (view.kind !== "page") {
      const pieces = piecesOf(
        view,
        made.kind === "toolkit" ? "folded" : "open",
      );
      const locked =
        cachedPressesIn(original, owner, region.id).kind === "drawn";
      return {
        kind: "view",
        pieces: locked ? pieces : withoutPresses(pieces),
        on,
      };
    }
    const held = data.pages.find(
      (page) => page.tendy === view.tendy && page.page === view.page,
    );
    return held === undefined
      ? { kind: "unheld", page: view.page }
      : {
          kind: "page",
          tendy: view.tendy,
          page: view.page,
          format: held.format,
          revision: held.revision,
          on,
        };
  };

  const makerOf = (made: Maker): string | null => {
    if (made.kind === "tendy")
      return made.tendy === homeId
        ? HOME_NAME
        : (byId.get(made.tendy)?.name ?? null);
    if (made.kind === "unknown") return null;
    return toolkitMakerIn(data, made.toolkit);
  };

  const addedBy = (region: Region): string | null => {
    const proposed = board.proposals.find(
      (proposal) =>
        proposal.edit.kind === "add" && proposal.edit.region.id === region.id,
    );
    return proposed === undefined ? null : proposerOf(proposed.by);
  };

  const emptyLineOf = (region: Region): string => {
    const proposer = addedBy(region);
    return proposer === null ? "" : proposedWords(proposer);
  };

  const drawnOn = (region: Region): DrawingView | null => {
    const drawn = data.drawn.find(
      (each) =>
        each.by === owner.id &&
        each.region === region.id &&
        !isToolkitCard(each.region, each.made),
    );
    if (drawn === undefined) return null;
    const maker = makerOf(drawn.made);
    return {
      by: owner.name,
      maker,
      line: drawnLineOf(
        maker,
        addedBy(region),
        drawn.made.kind === "tendy" && maker === null,
        drawn.at,
        now,
      ),
      drawing: drawingOf(drawn.view, region, drawn.made),
    };
  };

  const core = (region: BoundRegion): SourceView | null => {
    switch (coreSourceOf(region.source.name)?.shape) {
      case "tendy":
        return { shape: "tendy", view: header };
      case "tendies":
        return {
          shape: "tendies",
          view: { tendies: startedOf(owner.id).map(rowOf) },
        };
      case "asks":
        return { shape: "asks", view: asksOf(callKindsOf(region.source)) };
      case "running":
        return { shape: "running", view: running };
      case "drawing": {
        const drawn = drawnOn(region);
        return drawn === null ? null : { shape: "drawing", view: drawn };
      }
      case "conversation":
        return { shape: "conversation", view: { tendy: owner.id } };
      case "canvas":
        return {
          shape: "canvas",
          view: {
            tendy: owner.id,
            drawn: drawnOn(region),
            emptyLine: emptyLineOf(region),
          },
        };
      case "holds":
        return { shape: "holds", view: holds };
      case "resources":
        return {
          shape: "resources",
          view: {
            garden: owner.id,
            everyMachine: isHome,
            machines: new Set(members.map((one) => one.machine)),
          },
        };
      case "list":
      case "graph":
      case undefined:
        return null;
    }
  };

  const bindingIn = (region: BoundRegion, given: Params): SourceBinding => ({
    name: region.source.name,
    params: givenTo(region.source.params, given),
  });

  const readIn = (region: BoundRegion, given: Params) =>
    owner.readings === null
      ? null
      : readingOf(owner.readings, bindingIn(region, given));

  const everyIn = (binding: SourceBinding): number | null =>
    owner.readings?.find((one) => sourceKey(one.source) === sourceKey(binding))
      ?.every ?? null;

  const headerShown = shownRegions(board).some(
    (region) =>
      bindsSource(region) &&
      coreSourceOf(region.source.name)?.shape === "tendy",
  );

  const quietOn = (binding: SourceBinding): RowsQuiet | null => {
    const every = everyIn(binding);
    const entry =
      data.machines.find((one) => one.machine === owner.machine) ?? null;
    if (
      headerShown ||
      every === null ||
      entry === null ||
      entry.kind !== "notConnected"
    )
      return null;
    if (entry.lastConnected === null)
      return { machine: machineWords(owner.machine), since: null };
    return now - Date.parse(entry.lastConnected) > 2 * every
      ? { machine: machineWords(owner.machine), since: entry.lastConnected }
      : null;
  };

  const quietSaid = { already: false };

  const quietOf = (
    binding: SourceBinding,
    read: SourceRead,
  ): RowsQuiet | null => {
    const quiet =
      quietSaid.already || read.kind !== "read" ? null : quietOn(binding);
    if (quiet !== null) quietSaid.already = true;
    return quiet;
  };

  const publishedIn = (
    region: BoundRegion,
    given: Params,
    place: Place,
    within: readonly string[],
  ): SourceView | null => {
    const read = readIn(region, given);
    const binding = bindingIn(region, given);
    const shape = shapeOfComponent(region.component);
    if (shape === "list" && read !== null && read.kind === "failed")
      return {
        shape: "list",
        view: {
          from: "",
          groups: [],
          items: [],
          on: place.on,
          unpressed: null,
          here: true,
          read: rowsReadOf(binding, null, read, false),
        },
      };
    if (shape === "graph" && read !== null && read.kind === "failed")
      return {
        shape: "graph",
        view: {
          name: region.title ?? "",
          none: "",
          drawn: null,
          on: place.on,
          read: rowsReadOf(binding, null, read, false),
        },
      };
    if (read === null || read.kind === "failed") return null;
    if (shape === "graph") {
      const graphed = decodeGraphed(read.value);
      return graphed.kind === "graph"
        ? {
            shape: "graph",
            view: {
              ...graphed.view,
              on: place.on,
              read: rowsReadOf(binding, quietOf(binding, read), read, false),
            },
          }
        : null;
    }
    if (shape !== "list") return null;
    const decoded = decodeListed(read.value);
    if (decoded.kind === "refused") return null;
    const rows = rowsOf(decoded.value);
    const each = rows ?? [];
    const items = each.map((row, index): ListItem => ({
      id: row.id,
      reference: row.reference,
      title: row.title,
      end: row.end,
      word: row.word,
      tone: row.tone,
      press: place.at(within, index, "press"),
      also: place.at(within, index, "also"),
      address: row.address,
      opens: row.opens,
      asks: row.asks,
      group: row.group,
      tags: row.tags,
      progress: row.progress,
    }));
    const unpressed = unpressedOf(
      each.some((row) => row.press !== null || row.also !== null),
      place,
    );
    return {
      shape: "list",
      view: {
        from: decoded.value.from,
        groups: "groups" in decoded.value ? decoded.value.groups : [],
        items,
        on: place.on,
        unpressed,
        here: rows !== null,
        read: rowsReadOf(
          binding,
          quietOf(binding, read),
          read,
          each.some((row) => row.press !== null || row.also !== null),
        ),
      },
    };
  };

  const readTrouble = (region: Region, given: Params): string | null => {
    if (!bindsSource(region) || coreSourceOf(region.source.name) !== null)
      return null;
    if (owner.readings === null)
      return `${machineWords(owner.machine)} runs an older Tend, so it does not read ${region.source.name} for this board: update Tend there.`;
    const read = readIn(region, given);
    if (read === null) return null;
    if (read.kind === "failed") return null;
    if (shapeOfComponent(region.component) === "graph") {
      const graphed = decodeGraphed(read.value);
      return graphed.kind === "wrong"
        ? `${region.source.name} sent a graph this board cannot draw: ${graphed.why}`
        : null;
    }
    if (shapeOfComponent(region.component) !== "list") return null;
    const rows = decodeListed(read.value);
    return rows.kind === "refused"
      ? `${region.source.name} sent rows this board cannot read: ${rows.why}`
      : null;
  };

  const proposerOf = (by: Proposer): string => {
    if (by.kind === "person") return "you";
    if (by.kind === "tendy") return byId.get(by.tendy)?.name ?? by.tendy;
    return roleNameIn(rolesOn(data, owner.machine), by.role);
  };

  const proposalOf = (proposal: Proposal): ProposalView => ({
    id: proposal.id,
    change: proposal.edit.kind,
    by: proposerOf(proposal.by),
  });

  const troubleIn = (region: Region): string | null =>
    owner.troubles.find((one) => one.region === region.id)?.why ?? null;

  const listing = new Map<ComponentId, ListedComponent>(
    owner.components.map((one) => [one.id, one]),
  );

  const shownComponents: ComponentCatalogue = Object.fromEntries(
    owner.components.map((one) => [
      one.id,
      { params: one.params, regions: one.regions },
    ]),
  );

  const innerOf =
    (
      troubles: readonly RegionTrouble[],
      given: Params,
      place: Place,
      within: readonly string[],
    ) =>
    (region: Region): BoardRegion => {
      const trouble = isBoardLink(region)
        ? "A link must be a board region, not nested inside a component."
        : (insideTrouble(region, troubles, listing) ??
          readTrouble(region, given));
      return {
        region,
        view:
          trouble === null
            ? viewIn(region, given, place, [...within, region.id])
            : null,
        trouble,
        proposals: [],
      };
    };

  const shownIn = (
    id: ComponentId,
    given: Params,
    place: Place,
    within: readonly string[],
  ): SourceView | null => {
    const component = listing.get(id);
    if (component === undefined) return null;
    return {
      shape: "component",
      view: {
        id,
        regions: component.regions.map(
          innerOf(component.troubles, given, place, within),
        ),
      },
    };
  };

  const viewIn = (
    region: Region,
    given: Params,
    place: Place,
    within: readonly string[],
  ): SourceView | null => {
    if (!bindsSource(region))
      return shownIn(
        region.component,
        givenTo(givenIn(region), given),
        place,
        within,
      );
    return coreSourceOf(region.source.name) === null
      ? publishedIn(region, given, place, within)
      : core(region);
  };

  const pressedIn = (region: Region): Place => {
    const presses = cachedPressesIn(original, owner, region.id);
    const numbered = presser("open");
    const placed = new Map(
      presses.kind === "listed"
        ? presses.presses.map((one) => [
            placeKey(one.within, one.row, one.slot),
            numbered(one.press),
          ])
        : [],
    );
    return {
      at: (within, row, slot) =>
        placed.get(placeKey(within, row, slot)) ?? null,
      on: { board: subject, region: RegionId.spelled(region.id) },
      unpressed: presses.kind === "unkept" ? UNLOCKED : null,
    };
  };

  const boardTrouble = (region: Region, why: string | null): string | null => {
    if (bindsSource(region))
      return troubleIn(region) ?? why ?? readTrouble(region, {});
    if (!listing.has(region.component))
      return troubleIn(region) ?? cameWithout(region.component);
    return why;
  };

  const referenced = (
    region: Region,
  ): { view: SourceView | null; trouble: string | null } => {
    const unavailable = (trouble: string) => ({ view: null, trouble });
    if (!references)
      return unavailable(
        "A linked region cannot contain another link. Open the child garden.",
      );
    const params = bindsSource(region) ? {} : givenIn(region);
    const child = params.garden ? byId.get(params.garden) : undefined;
    if (child === undefined)
      return unavailable(
        "The child garden is missing or archived. The link will return when it is available; unlink to remove it.",
      );
    if (child.id === owner.id || child.parent !== owner.id || !isListed(child))
      return unavailable(
        "This garden is no longer a direct child. Move it back or unlink this region.",
      );
    if (
      !data.machines.some(
        (one) => one.machine === child.machine && one.kind !== "notConnected",
      )
    )
      return unavailable(
        "The child garden is offline. Reconnect its machine to see current content.",
      );
    if (!bindsSource(region) && region.component === "board.note-link") {
      const description = data.descriptions.find(
        (one) => one.tendy === child.id,
      );
      const name = params.note;
      if (
        description === undefined ||
        name === undefined ||
        !notesIn(description.text).includes(name)
      )
        return unavailable(
          "The child no longer has this named note. Restore it under the same name there or unlink this region.",
        );
      const lifted = cardFrom(KIT_DESCRIBER, description.text, name);
      const safe =
        lifted.kind === "card" ? staticNote(lifted.card.statements) : null;
      return {
        view: {
          shape: "reference",
          view: {
            garden: child.id,
            name: child.name,
            shown: {
              region: {
                id: name,
                title: lifted.kind === "card" ? lifted.card.title : name,
                component: region.component,
                params: { garden: child.id, note: name },
              },
              view: null,
              trouble: null,
              proposals: [],
            },
            note:
              safe?.kind === "drawn"
                ? safe
                : {
                    kind: "open",
                    why: "Open the child garden for this note's questions, actions or live garden content.",
                  },
          },
        },
        trouble: null,
      };
    }
    const kept = child.board.template.regions.find(
      (one) => one.id === params.region,
    );
    if (kept === undefined)
      return unavailable(
        "The child no longer keeps this region. Restore it there or unlink this region.",
      );
    const shown = fillBoardIn(
      { kind: "tendy", tendy: child.id },
      child.board,
      data,
      now,
      false,
    ).regions.find((one) => one.region.id === kept.id);
    if (shown === undefined)
      return unavailable("The child's region is unavailable.");
    return {
      view: {
        shape: "reference",
        view: { garden: child.id, name: child.name, shown },
      },
      trouble: null,
    };
  };

  const shown = shownRegions(board);

  const regions: readonly BoardRegion[] = expandedBoard(
    shown,
    shownComponents,
  ).regions.map(({ region, why }) => {
    const trouble = boardTrouble(region, why);
    const content =
      isBoardLink(region) && trouble === null
        ? referenced(region)
        : {
            view:
              trouble === null
                ? viewIn(region, {}, pressedIn(region), [])
                : null,
            trouble,
          };
    return {
      region,
      ...content,
      proposals: board.proposals
        .filter((proposal) => regionOf(proposal.edit) === region.id)
        .map(proposalOf),
    };
  });

  const filled: Board = {
    of: owner.id,
    id: board.template.id,
    regions,
    layout: layoutOf(board),
    repository: repositoryLineOf(data, owner.id),
  };
  if (byKey === undefined) {
    byKey = new Map();
    boards.set(original, byKey);
  }
  byKey.set(cacheKey, filled);
  return filled;
};
