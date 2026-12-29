import {
  beforeQuiet,
  beforeStalls,
  NO_NOTE_FACTS,
  noteFacts,
  isRecord,
  gardenSnooze,
  type GardenBackyard,
  type GardenSnooze,
  type GardenDescription,
  type ViewAsked,
  viewAsked,
  type MachineRoles,
  type RoleInfo,
  roleInfo,
  archivedLine,
  ask,
  answeredAsk,
  at,
  gardenBoard,
  gardenDescription,
  listedComponent,
  reading,
  regionTrouble,
  standing,
  startingWords,
  NO_STANDING,
  tendyHolds,
  decodeWith,
  filledSince,
  from,
  json,
  list,
  listItem,
  drawnFromBefore,
  maker,
  nullable,
  PageId,
  pageFormat,
  RegionId,
  RoleId,
  tendJobOf,
  GATE_SAFETY,
  SettingId,
  struct,
  TendyId,
  text,
  thread,
  ToolkitId,
  tendyReach,
  tendyResult,
  view,
  whole,
  workState,
  keptPlace,
  NOT_KEPT,
  leftOptionOf,
  questionsOf,
  withQuestions,
  type AnsweredCall,
  type ArchivedLine,
  type Call,
  type Decoded,
  type Decoder,
  type Hand,
  type Json,
  type ProposedSettings,
  type Question,
  type TendyReach,
  type TendyResult,
  type Thread,
  type Kept,
} from "../../../../packages/protocol/src/index";
import { HAND_FLOOR_MS } from "../../../../packages/pipe/src/index";
import {
  tendiesNamed,
  type RosterEntry,
} from "../../../../packages/tend/src/ports";
import type {
  Drawn,
  DrawnPage,
  Tendy,
} from "../../../../packages/view/src/index";
import {
  sleep,
  type Clock,
  type Ids,
  type MachineId,
} from "../../../../packages/world/src/index";
import {
  listedAt,
  type Arriving,
  type Forwarded,
  type Link,
  type ListedAt,
} from "../link/index";
import type { Report } from "../scope/task";
import { serially } from "../scope/serial";
import { SETTINGS_ROLE } from "../tendies/kept";
import { RevisedMap } from "../tendies/revised";
import { keptListings } from "./kept-listings";
import { askedSince, listingRead, type ListingHeld } from "./listing-changes";
import { rowsReadOf } from "./settings-rows";
import type { GardenValue, GardenValues } from "../settings/index";
import type { Writer } from "../state/index";

export const FAR_LISTED = "tendies.listed";

export const READ_AGAIN_MS = 5_000;

export const LISTED_WAIT_MS = 10_000;

export const RESTS_PER_LANDING = 10;

export const RESTS_AT_MOST_MS = 2_000;

export type FarTendy = Tendy & {
  readonly turns: number;
  readonly result: TendyResult | null;
  readonly reach: TendyReach;
};

export type FarArchived = ArchivedLine;

export type Relayed = {
  readonly line: FarTendy;
  readonly settings: readonly GardenValue[];
};

export type FarOffer = { readonly id: string; readonly name: string };

export type FarOffered = {
  readonly roles: readonly FarOffer[];
  readonly toolkits: readonly (FarOffer & { readonly needs: string })[];
  readonly boards: readonly FarOffer[];
};

export type FarListing = {
  readonly live: readonly FarTendy[];
  readonly archived: readonly FarArchived[];
  readonly settings: readonly GardenValues[];
  readonly asks: readonly Call[];
  readonly answered: readonly AnsweredCall[];
  readonly drawn: readonly Drawn[];
  readonly pages: readonly DrawnPage[];
  readonly threads: readonly Thread[];
  readonly descriptions: readonly GardenDescription[];
  readonly views: readonly ViewAsked[];
  readonly roles: readonly RoleInfo[];
  readonly offered: FarOffered;
  readonly relayed: Relayed | null;
  readonly backyard: TendyId | null;
  readonly snoozes: readonly GardenSnooze[];
  readonly listed: ListedAt;
};

export type FarArchivedOn = FarArchived & { readonly machine: MachineId };

export type FarEnded = { readonly machine: MachineId; readonly name: string };

export type Listed = {
  tendies(): readonly FarTendy[];
  archived(): readonly FarArchivedOn[];
  ended(tendy: TendyId): FarEnded | null;
  endedNamed(ref: string): boolean;
  settings(garden: TendyId): readonly GardenValue[] | null;
  asks(): readonly Call[];
  answered(): readonly AnsweredCall[];
  drawn(): readonly Drawn[];
  pages(): readonly DrawnPage[];
  threads(): readonly Thread[];
  descriptions(): readonly GardenDescription[];
  views(): readonly ViewAsked[];
  roles(): readonly MachineRoles[];
  offered(machine: MachineId): FarOffered | null;
  keeping(what: Kept, id: string): MachineId | null;
  relayable(): Relayed | null;
  backyards(): readonly GardenBackyard[];
  snoozes(): readonly GardenSnooze[];
};

/** Whether a linked machine's daemon has finished starting, as it last said over the link it is connected by. */
export type StartOn = "unsaid" | "starting" | "started";

export type Listings = Listed & {
  version(): number;
  root(): FarTendy | null;
  startOn(machine: MachineId): StartOn;
  follow(machine: MachineId, link: Link, signal: AbortSignal): void;
  homeAnswered(machine: MachineId): boolean;
  /** Whether a listing over the link the machine is connected by leaves a Tendy out. */
  lacks(machine: MachineId, tendy: TendyId): boolean;
  keepOnly(machines: readonly MachineId[]): Promise<void>;
  caughtUp(
    machine: MachineId,
    listed: ListedAt,
    signal: AbortSignal,
  ): Promise<boolean>;
  readAfter(machine: MachineId, signal: AbortSignal): Promise<boolean>;
  savedHome(
    machine: MachineId,
    home: TendyId,
    receipt: unknown,
  ): Promise<boolean>;
  placed(machine: MachineId, root: Relayed): Promise<void>;
};

export type ListingsOptions = {
  readonly writer: Writer;
  readonly clock: Clock;
  readonly ids: Ids;
  readonly report: Report;
  readonly touched: () => void;
  readonly drawing: () => number;
  readonly stopping: AbortSignal;
  readonly holdsRoot: (listed: TendyId) => boolean;
  /** Whether the person answers here for this garden, so a card another machine keeps for it is listed here as well. */
  readonly answersFor: (garden: TendyId) => boolean;
};

const lineFields = {
  id: TendyId,
  name: text,
  role: RoleId,
  parent: nullable(TendyId),
  machine: text,
  helping: nullable(ToolkitId),
  kept: keptPlace,
  state: workState,
  turns: whole,
  result: nullable(tendyResult),
  line: text,
  standing,
  startedAt: at,
  activeAt: at,
};

const farTendyLine = struct<FarTendy>({
  ...lineFields,
  reach: tendyReach,
  board: gardenBoard,
  troubles: list(regionTrouble),
  components: list(listedComponent),
  holds: nullable(tendyHolds),
  readings: nullable(list(reading)),
  knownBy: list(text),
  notes: noteFacts,
});

const LISTED_SINCE = {
  kept: NOT_KEPT,
  troubles: [],
  components: [],
  holds: null,
  readings: null,
  standing: NO_STANDING,
  knownBy: [],
  notes: NO_NOTE_FACTS,
  reach: "all",
} as const;

const NOTHING_OFFERED: FarOffered = { roles: [], toolkits: [], boards: [] };

const LISTING_SINCE = {
  descriptions: [],
  views: [],
  roles: [],
  answered: [],
  offered: NOTHING_OFFERED,
  backyard: null,
  snoozes: [],
} as const;

const farOffer = struct<FarOffer>({ id: text, name: text });

const farOffered = struct<FarOffered>({
  roles: list(farOffer),
  toolkits: list(
    struct<FarOffer & { readonly needs: string }>({
      id: text,
      name: text,
      needs: text,
    }),
  ),
  boards: list(farOffer),
});

export const farTendy: Decoder<FarTendy> = filledSince(
  LISTED_SINCE,
  farTendyLine,
);

const gardenValue = list(
  struct<GardenValue>({
    id: SettingId,
    value: json,
    from,
    items: nullable(list(listItem)),
  }),
);

const gardenValues = struct<GardenValues>({
  garden: TendyId,
  values: gardenValue,
});

type Receipt = { readonly listed: ListedAt; readonly settings: GardenValues };
const savedSettings = struct<Receipt>({
  listed: listedAt,
  settings: gardenValues,
});

const relayed = struct<Relayed>({ line: farTendy, settings: gardenValue });

const drawn = drawnFromBefore(
  struct<Drawn>({
    by: TendyId,
    region: RegionId,
    view,
    made: maker,
    at: nullable(at),
  }),
);

const drawnPage = struct<DrawnPage>({
  tendy: TendyId,
  page: PageId,
  format: pageFormat,
  revision: whole,
});

// A change that is applied keeps the rows it did not touch as the same objects, so each row is decoded once.
const rows = <T>(row: Decoder<T>): Decoder<readonly T[]> => {
  const read = new WeakMap<object, T>();
  return list({
    decode: (value, where, refuse) => {
      if (!isRecord(value)) return row.decode(value, where, refuse);
      const before = read.get(value);
      if (before !== undefined) return before;
      const now = row.decode(value, where, refuse);
      read.set(value, now);
      return now;
    },
  });
};

export const farListing = filledSince(
  LISTING_SINCE,
  struct<FarListing>({
    live: rows(farTendy),
    archived: rows(archivedLine),
    settings: rows(gardenValues),
    asks: rows(ask),
    answered: rows(answeredAsk),
    drawn: rows(drawn),
    pages: rows(drawnPage),
    threads: rows(thread),
    descriptions: rows(gardenDescription),
    views: rows(viewAsked),
    roles: rows(roleInfo),
    offered: farOffered,
    relayed: nullable(relayed),
    backyard: nullable(TendyId),
    snoozes: rows(gardenSnooze),
    listed: listedAt,
  }),
);

export const farLine = (one: Tendy, entry: RosterEntry): FarTendy => ({
  ...one,
  turns: entry.turns,
  result: entry.result,
  reach: entry.reach,
});

// What a daemon from before a quiet turn read as working asked with, so a machine knows it reads a Tendy stalled on its result. A daemon from before stalls asks with nothing.
export const READS_STALLS: Json = { reads: "stalls" };

export const READS = {
  reads: "stalls",
  quiet: "working",
  kept: true,
  jobs: true,
  runs: true,
  says: true,
  leaves: true,
  origins: true,
  reach: true,
  maps: true,
  machineSafety: true,
} as const;

const linesThen = (
  listing: FarListing,
  then: (state: unknown) => unknown,
): FarListing => {
  const lineThen = (line: FarTendy): FarTendy => ({
    ...line,
    state: then(line.state) as FarTendy["state"],
  });
  return {
    ...listing,
    live: listing.live.map(lineThen),
    relayed:
      listing.relayed === null
        ? null
        : { ...listing.relayed, line: lineThen(listing.relayed.line) },
  };
};

const withoutKept = ({ kept: _kept, ...line }: FarTendy) => line;

// A daemon from before a Tendy's reach was kept refuses it on a line.
const beforeReach = (listing: FarListing): FarListing => {
  const lineThen = ({ reach: _reach, ...line }: FarTendy): FarTendy =>
    line as FarTendy;
  return {
    ...listing,
    live: listing.live.map(lineThen),
    relayed:
      listing.relayed === null
        ? null
        : { ...listing.relayed, line: lineThen(listing.relayed.line) },
  };
};

const withoutGardens = (
  listing: FarListing,
  hidden: (one: FarTendy) => boolean,
  hiddenRole: (role: string) => boolean,
): FarListing => {
  const keepers = new Set(listing.live.filter(hidden).map((one) => one.id));
  const visible = (one: FarTendy | FarArchived) =>
    !hiddenRole(one.role) &&
    !keepers.has(one.id) &&
    (one.parent === null || !keepers.has(one.parent));
  const live = listing.live.filter(visible);
  const ids = new Set(live.map((one) => one.id));
  const relayed = listing.relayed;
  return {
    ...listingOf({ ...listing, live }, () => false),
    relayed: relayed && visible(relayed.line) ? relayed : null,
    settings: listing.settings.filter((one) => ids.has(one.garden)),
    archived: listing.archived.filter(visible),
    roles: listing.roles.filter((role) => !hiddenRole(role.id)),
    offered: {
      ...listing.offered,
      roles: listing.offered.roles.filter((role) => !hiddenRole(role.id)),
    },
  };
};

const beforeKept = (listing: FarListing) => {
  const shown = withoutGardens(
    listing,
    (one) => one.kept.kind !== "none" || one.role === SETTINGS_ROLE,
    (role) => role === SETTINGS_ROLE,
  );
  return {
    ...shown,
    live: shown.live.map(withoutKept),
    relayed:
      shown.relayed === null
        ? null
        : { ...shown.relayed, line: withoutKept(shown.relayed.line) },
  };
};

const beforeJobRecords = (listing: FarListing): FarListing =>
  withoutGardens(
    listing,
    (one) => one.kept.kind === "job" && tendJobOf(one.kept.job) === null,
    () => false,
  );

// A daemon from before a row said what its setting is refuses the words beside it, and any set of a machine's own settings.
const settingsBefore = (settings: ProposedSettings | null): unknown =>
  settings === null || settings.kind === "machine"
    ? null
    : {
        garden: settings.garden,
        rows: settings.rows.map((row) => {
          if (row.kind === "secret") return row;
          const { says: _says, ...before } = row;
          return before;
        }),
      };

const askBefore = (ask: Call): Call => ({
  ...ask,
  wants: withQuestions(
    ask.wants,
    questionsOf(ask).map((question) => ({
      ...question,
      settings: settingsBefore(question.settings) as Question["settings"],
    })),
  ),
});

const asksThen = (
  listing: FarListing,
  then: (ask: Call) => Call,
): FarListing => ({
  ...listing,
  asks: listing.asks.map(then),
  answered: listing.answered.map((one) => ({ ...one, ask: then(one.ask) })),
});

// A daemon from before leaving a card could be an answer refuses the option that says so, and that a card was left.
const askWithoutLeaving = (ask: Call): Call =>
  leftOptionOf(ask) === null
    ? ask
    : {
        ...ask,
        wants: withQuestions(
          ask.wants,
          questionsOf(ask).map((question) => ({
            ...question,
            options: question.options.map(
              ({ whenLeft: _whenLeft, ...option }) => option,
            ),
          })),
        ),
      };

const beforeLeaving = (listing: FarListing): FarListing => {
  const then = asksThen(listing, askWithoutLeaving);
  return {
    ...then,
    answered: then.answered.map((one) =>
      one.closed === "left" ? { ...one, closed: "cleared" } : one,
    ),
  };
};

// Never offer a flattened set of conditional choices to an older Home.
// It cannot tell which picks apply or who will receive an answer.
const beforeMaps = (listing: FarListing): FarListing => {
  const plain = (one: Call) =>
    !one.map && !questionsOf(one).some((question) => question.when);
  return asksThen(
    {
      ...listing,
      asks: listing.asks.filter(plain),
      answered: listing.answered.filter((one) => plain(one.ask)),
    },
    ({ subject: _subject, ...one }) => one,
  );
};

const beforeMachineSafety = (listing: FarListing): FarListing => {
  const { relayed } = listing;
  const home =
    listing.live.find((one) => one.parent === null)?.id ?? relayed?.line.id;
  const forGarden = (values: readonly GardenValue[]) =>
    values.filter(
      ({ id, from }) =>
        id !== GATE_SAFETY ||
        (from.kind === "chosen" &&
          from.at !== home &&
          from.at !== relayed?.line.id),
    );
  return {
    ...listing,
    settings: listing.settings.map((row) => ({
      ...row,
      values: forGarden(row.values),
    })),
    relayed:
      relayed === null
        ? null
        : { ...relayed, settings: forGarden(relayed.settings) },
  };
};

export const listingFor = (asked: Json, current: FarListing) => {
  const reads = isRecord(asked) ? asked : {};
  const scoped =
    reads["machineSafety"] === true ? current : beforeMachineSafety(current);
  const visible = reads["maps"] === true ? scoped : beforeMaps(scoped);
  const said = reads["says"] === true ? visible : asksThen(visible, askBefore);
  const left = reads["leaves"] === true ? said : beforeLeaving(said);
  const listing = reads["reach"] === true ? left : beforeReach(left);
  const shaped =
    reads["quiet"] === "working"
      ? listing
      : linesThen(
          listing,
          reads["reads"] === "stalls"
            ? beforeQuiet
            : (state) => beforeStalls(beforeQuiet(state)),
        );
  switch (rowsReadOf(asked)) {
    case "none":
      return beforeKept(shaped);
    case "words":
      return beforeJobRecords(shaped);
    case "records":
    case "runs":
    case "origins":
      return shaped;
  }
};

/** Keeps what a listing says of the Tendies it lists, and the cards it keeps for a garden the machine reading it answers for. */
export const listingOf = (
  listing: FarListing,
  readerAnswersFor: (garden: TendyId) => boolean,
): FarListing => {
  const listed = new Set(listing.live.map((one) => one.id));
  const lists = (tendy: TendyId): boolean => listed.has(tendy);
  const asksFor = (garden: TendyId): boolean =>
    lists(garden) || readerAnswersFor(garden);
  return {
    ...listing,
    asks: listing.asks.filter((one) => asksFor(one.from)),
    answered: listing.answered.filter((one) => asksFor(one.ask.from)),
    drawn: listing.drawn.filter((one) => lists(one.by)),
    pages: listing.pages.filter((one) => lists(one.tendy)),
    threads: listing.threads.filter((one) => lists(one.tendy)),
    descriptions: listing.descriptions.filter((one) => lists(one.tendy)),
    views: listing.views.filter((one) => lists(one.garden)),
    snoozes: listing.snoozes.filter((one) => lists(one.garden)),
  };
};

const listingIn = (
  before: ListingHeld | null,
  answer: Json,
): Decoded<{ readonly raw: ListingHeld; readonly listing: FarListing }> => {
  const raw = listingRead(before, answer);
  if (raw.kind === "refused") return raw;
  const read = decodeWith(farListing, raw.value.listing);
  return read.kind === "refused"
    ? read
    : { kind: "decoded", value: { raw: raw.value, listing: read.value } };
};

const relayedRoot = (
  machine: MachineId,
  relaying: Relayed | null,
): Relayed | null =>
  relaying !== null &&
  relaying.line.parent === null &&
  relaying.line.machine !== machine
    ? relaying
    : null;

const listedBy = (
  machine: MachineId,
  listing: FarListing,
  answersFor: (garden: TendyId) => boolean,
): FarListing =>
  listingOf(
    {
      ...listing,
      live: listing.live.filter((one) => one.machine === machine),
      relayed: relayedRoot(machine, listing.relayed),
    },
    answersFor,
  );

const rootless = (
  listing: FarListing,
  answersFor: (garden: TendyId) => boolean,
): FarListing =>
  listingOf(
    {
      ...listing,
      live: listing.live.filter((one) => one.parent !== null),
      relayed: null,
    },
    answersFor,
  );

const linesOf = (listing: FarListing): readonly FarTendy[] =>
  listing.relayed === null
    ? listing.live
    : [...listing.live, listing.relayed.line];

const valuesOf = (listing: FarListing): readonly GardenValues[] =>
  listing.relayed === null
    ? listing.settings
    : [
        ...listing.settings,
        { garden: listing.relayed.line.id, values: listing.relayed.settings },
      ];

const relayableIn = (listing: FarListing): Relayed | null => {
  const line = listing.live.find((one) => one.parent === null);
  return line === undefined
    ? null
    : {
        line,
        settings:
          listing.settings.find((one) => one.garden === line.id)?.values ?? [],
      };
};

const HOME_READS: Hand = { kind: "tend" };

type Pause = {
  readonly kind: "retry" | "rest";
  readonly stop: AbortController;
};

type Landed = { readonly at: number; readonly shown: boolean };

type LiveListing = {
  readonly tendies: readonly FarTendy[];
  readonly root: FarTendy | null;
};

type LinkRead = {
  readonly link: number;
  readonly heard: "down" | "unread" | "read";
};

const FIRST_LINK: LinkRead = { link: 0, heard: "down" };

const UNREAD: FarListing = {
  live: [],
  archived: [],
  settings: [],
  asks: [],
  answered: [],
  drawn: [],
  pages: [],
  threads: [],
  descriptions: [],
  views: [],
  roles: [],
  offered: NOTHING_OFFERED,
  relayed: null,
  backyard: null,
  snoozes: [],
  listed: { instance: "", revision: 0 },
};

const outOfDown = (link: Link, signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (signal.aborted || link.state().kind !== "down") return resolve();
    signal.addEventListener("abort", () => resolve(), { once: true });
    link.watch((state) => {
      if (state.kind !== "down") resolve();
    }, signal);
  });

export const listings = (options: ListingsOptions): Listings => {
  const {
    writer,
    clock,
    ids,
    report,
    touched,
    drawing,
    stopping,
    holdsRoot,
    answersFor,
  } = options;
  const onDisk = keptListings(writer, farListing, report);
  let snapshot: LiveListing | null = null;
  const held = new RevisedMap(onDisk.last(), () => {
    snapshot = null;
  });

  const all = (): readonly FarListing[] => [...held.values()];

  // Only the listed lines are shared. Each roster still gets its own entries.
  const live = (): LiveListing => {
    if (snapshot === null) {
      const tendies = all().flatMap(linesOf);
      snapshot = {
        tendies,
        root: tendies.find((one) => one.parent === null) ?? null,
      };
    }
    return snapshot;
  };

  // A successful write can arrive before the ordinary listing stream.
  // Only the Home settings read uses this receipt. It never advances the
  // revision of the full listing, which may still be in flight.
  const landing = serially<MachineId>();
  const saved = new Map<MachineId, Receipt>();
  const matches = (current: FarListing, receipt: Receipt): boolean =>
    current.listed.instance === receipt.listed.instance &&
    current.live.some(
      (t) => t.id === receipt.settings.garden && t.parent === null,
    );
  for (const [machine, current] of held) {
    const raw = onDisk.receipt(machine);
    if (raw === null) continue;
    const read = decodeWith(savedSettings, raw);
    if (
      read.kind === "decoded" &&
      matches(current, read.value) &&
      read.value.listed.revision > current.listed.revision
    )
      saved.set(machine, read.value);
  }
  let listingsVersion = 0;
  const savedHome: Listings["savedHome"] = (machine, home, receipt) =>
    landing.on(machine, async () => {
      const result = decodeWith(savedSettings, receipt);
      if (result.kind !== "decoded" || result.value.settings.garden !== home)
        return false;
      const current = held.get(machine);
      if (!current || !matches(current, result.value)) return false;
      const last = saved.get(machine)?.listed ?? current.listed;
      if (last.revision < result.value.listed.revision) {
        try {
          await onDisk.save(machine, current, result.value);
        } catch (error) {
          report(`keeping the settings saved at ${machine}`, error);
          return false;
        }
        saved.set(machine, result.value);
        listingsVersion += 1;
        touched();
      }
      return true;
    });
  const said = new Map<MachineId, ListingHeld>();
  const toldRoots = new Set<TendyId>();
  const reads = new Map<MachineId, () => void>();
  const retrying = new Map<MachineId, () => void>();
  const listenedFor = new Map<() => void, MachineId>();
  const begun = new Map<MachineId, number>();
  const kept = new Map<MachineId, number>();
  const links = new Map<MachineId, LinkRead>();
  const laneTried = new Set<MachineId>();
  const starts = new Map<MachineId, StartOn>();

  const linkOf = (machine: MachineId): LinkRead =>
    links.get(machine) ?? FIRST_LINK;

  const startOn = (machine: MachineId): StartOn =>
    starts.get(machine) ?? "unsaid";

  const startSaid = (machine: MachineId, forwarded: Forwarded): void => {
    if (forwarded.kind === "answered") starts.set(machine, "started");
    else if (
      forwarded.fault.reason === startingWords(FAR_LISTED) &&
      startOn(machine) === "unsaid"
    ) {
      starts.set(machine, "starting");
      touched();
    }
  };

  const dropped = (machine: MachineId): void => {
    starts.delete(machine);
    links.set(machine, { link: linkOf(machine).link + 1, heard: "down" });
  };

  const connected = (machine: MachineId): void => {
    const was = linkOf(machine);
    if (was.heard === "down")
      links.set(machine, { link: was.link, heard: "unread" });
  };

  const refusedWith = new Map<MachineId, string>();

  const heardUpTo = (): void => {
    for (const heard of [...listenedFor.keys()]) heard();
  };

  const keep = (
    machine: MachineId,
    listing: FarListing,
    firstRead: boolean,
  ): Promise<Landed> =>
    landing.on(machine, async () => {
      const recent = saved.get(machine);
      const pending =
        recent &&
        matches(listing, recent) &&
        recent.listed.revision > listing.listed.revision
          ? recent
          : null;
      const written = await onDisk.save(machine, listing, pending);
      if (!pending) saved.delete(machine);
      held.set(machine, listing);
      const shown = written === "changed" || firstRead;
      if (shown) {
        listingsVersion += 1;
        touched();
      }
      heardUpTo();
      return { at: clock.monotonic(), shown };
    });

  const reached = (machine: MachineId, listed: ListedAt): boolean => {
    const at = held.get(machine)?.listed;
    return (
      at !== undefined &&
      at.instance === listed.instance &&
      at.revision >= listed.revision
    );
  };

  const waited = (
    machine: MachineId,
    reached: () => boolean,
    signal: AbortSignal,
    pointless: () => boolean,
  ): Promise<boolean> => {
    if (reached() || pointless()) return Promise.resolve(reached());
    return new Promise<boolean>((resolve) => {
      const bound = new AbortController();
      const retry = clock.setTimeout(
        () => retrying.get(machine)?.(),
        LISTED_WAIT_MS / 2,
      );
      let settled = false;
      const settle = (): void => {
        if (settled) return;
        settled = true;
        clock.clearTimeout(retry);
        listenedFor.delete(look);
        bound.abort();
        resolve(reached());
      };
      const look = (): void => {
        if (reached() || pointless()) settle();
      };
      listenedFor.set(look, machine);
      void sleep(
        clock,
        LISTED_WAIT_MS,
        AbortSignal.any([signal, stopping, bound.signal]),
      ).then(settle, settle);
      reads.get(machine)?.();
    });
  };

  const caughtUp = (
    machine: MachineId,
    listed: ListedAt,
    signal: AbortSignal,
  ): Promise<boolean> =>
    waited(
      machine,
      () => reached(machine, listed),
      signal,
      () => false,
    );

  const readAfter = (
    machine: MachineId,
    signal: AbortSignal,
  ): Promise<boolean> => {
    const after = begun.get(machine) ?? 0;
    return waited(
      machine,
      () => (kept.get(machine) ?? 0) > after,
      signal,
      () => refusedWith.has(machine),
    );
  };

  const requestListing = async (
    machine: MachineId,
    link: Link,
    before: ListingHeld | null,
    signal: AbortSignal,
  ): Promise<Forwarded | null> => {
    const stop = new AbortController();
    const reading = AbortSignal.any([signal, stop.signal]);
    const result = Promise.withResolvers<Forwarded | null>();
    const limit = () => clock.setTimeout(() => stop.abort(), HAND_FLOOR_MS);
    let timer = limit();
    let arrivedAt: number | null = null;
    const arriving = (): void => {
      if (reading.aborted) return;
      arrivedAt = clock.monotonic();
      clock.clearTimeout(timer);
      timer = limit();
    };
    let pending = 0;
    const finish = (reply: Forwarded | null) => {
      pending -= 1;
      if (reply?.kind === "answered" || pending === 0) result.resolve(reply);
    };
    const asked = askedSince(READS, before);
    const ask = (large?: Arriving): Promise<Forwarded | null> =>
      link.request(ids.mint(), HOME_READS, FAR_LISTED, asked, reading, large);
    // Its lane takes as long to open as the control lane, so it is asked for as soon as the link dials.
    const askWhole = async (): Promise<Forwarded | null> => {
      let reply: Forwarded | null = null;
      do {
        await outOfDown(link, reading);
        reply = await ask(arriving);
      } while (reply?.kind === "fault" && link.state().kind === "down");
      return reply;
    };
    const attempt = (asking: () => Promise<Forwarded | null>) => {
      pending += 1;
      void asking().then(finish, () => finish(null));
    };
    const retry = () => {
      if (
        arrivedAt !== null &&
        clock.monotonic() - arrivedAt < LISTED_WAIT_MS / 2
      )
        return;
      retrying.delete(machine);
      if (!reading.aborted) attempt(ask);
    };
    retrying.set(machine, retry);
    // A whole listing that came and did not read, or never came, is tried over the control lane, not over a new lane each time.
    const whole = before === null && !laneTried.has(machine);
    if (before !== null) laneTried.delete(machine);
    try {
      attempt(whole ? askWhole : ask);
      const reply = await result.promise;
      const came = reply?.kind === "answered";
      const hung = stop.signal.aborted && link.state().kind === "connected";
      if (whole && (came || hung)) laneTried.add(machine);
      // The control lane was no better, so the next try takes a lane of its own again.
      if (!whole && !came) laneTried.delete(machine);
      return reading.aborted ? null : reply;
    } finally {
      if (retrying.get(machine) === retry) retrying.delete(machine);
      clock.clearTimeout(timer);
      stop.abort();
    }
  };

  const readOnce = async (
    machine: MachineId,
    link: Link,
    signal: AbortSignal,
  ): Promise<number | null> => {
    const mine = (begun.get(machine) ?? 0) + 1;
    begun.set(machine, mine);
    const over = linkOf(machine).link;
    const before = said.get(machine) ?? null;
    const forwarded = await requestListing(machine, link, before, signal);
    if (forwarded !== null && !signal.aborted && linkOf(machine).link === over)
      startSaid(machine, forwarded);
    if (forwarded === null || forwarded.kind === "fault" || signal.aborted)
      return signal.aborted ? 0 : null;
    const landingFrom = clock.monotonic();
    const read = listingIn(before, forwarded.value);
    if (read.kind === "refused") {
      said.delete(machine);
      if (refusedWith.get(machine) !== read.why)
        report(
          `${machine} listed its Tendies in a shape this daemon does not read`,
          new Error(read.why),
        );
      refusedWith.set(machine, read.why);
      heardUpTo();
      return null;
    }
    refusedWith.delete(machine);
    said.set(machine, read.value.raw);
    const listed = listedBy(machine, read.value.listing, answersFor);
    const others = linesOf(listed).filter(
      (one) => one.parent === null && holdsRoot(one.id),
    );
    const rooted = others.length > 0;
    const roots = others.filter((one) => !toldRoots.has(one.id));
    roots.forEach((one) => toldRoots.add(one.id));
    roots.forEach((one) =>
      report(
        `${machine} listed ${one.id}, which stands under nothing, and the root runs on this machine, so it is not kept`,
        new Error("there is one root"),
      ),
    );
    const now = linkOf(machine);
    const firstRead = now.link === over && now.heard !== "read";
    if (firstRead) links.set(machine, { link: over, heard: "read" });
    const landed = await keep(
      machine,
      rooted ? rootless(listed, answersFor) : listed,
      firstRead,
    );
    kept.set(machine, mine);
    heardUpTo();
    // The window's data is made once for each listing shown, at once or when a window that is behind asks for it, so it is counted at what it last took.
    return landed.at - landingFrom + (landed.shown ? drawing() : 0);
  };

  const placed = async (machine: MachineId, root: Relayed): Promise<void> => {
    const was = held.get(machine) ?? UNREAD;
    const id = root.line.id;
    await keep(
      machine,
      listingOf(
        {
          ...was,
          live: [...was.live.filter((one) => one.id !== id), root.line],
          settings: [
            ...was.settings.filter((one) => one.garden !== id),
            { garden: id, values: root.settings },
          ],
        },
        answersFor,
      ),
      false,
    );
  };

  const follow = (
    machine: MachineId,
    link: Link,
    linked: AbortSignal,
  ): void => {
    const signal = AbortSignal.any([linked, stopping]);
    let wanted = false;
    let reading = false;
    let pause: Pause | null = null;
    let streaming: AbortController | null = null;

    const paused = async (kind: Pause["kind"], ms: number): Promise<void> => {
      const stop = new AbortController();
      pause = { kind, stop };
      await sleep(clock, ms, AbortSignal.any([signal, stop.signal])).catch(
        () => undefined,
      );
      pause = null;
    };

    // Landing a listing and drawing it hold up everything else this daemon does, so it rests in proportion before the next one. A call that waits for its listing ends the rest.
    const rest = async (cost: number): Promise<void> => {
      if (cost <= 0 || [...listenedFor.values()].includes(machine)) return;
      await paused(
        "rest",
        Math.min(cost * RESTS_PER_LANDING, RESTS_AT_MOST_MS),
      );
    };

    const readAll = async (): Promise<void> => {
      reading = true;
      try {
        while (wanted && !signal.aborted) {
          wanted = false;
          const cost = await readOnce(machine, link, signal);
          if (cost === null) {
            wanted = true;
            await paused("retry", READ_AGAIN_MS);
          } else await rest(cost);
        }
      } finally {
        reading = false;
      }
    };

    const want = (): void => {
      wanted = true;
      if (pause?.kind === "retry") pause.stop.abort();
      if (!reading)
        void readAll().catch((error: unknown) =>
          report(`reading the Tendies of ${machine} failed`, error),
        );
    };

    const wantNow = (): void => {
      pause?.stop.abort();
      want();
    };

    const stream = (): void => {
      streaming?.abort();
      const mine = new AbortController();
      streaming = mine;
      const both = AbortSignal.any([signal, mine.signal]);
      void (async () => {
        for await (const _frame of link.frames(0, both)) want();
      })().catch((error: unknown) =>
        report(`following the Tendies of ${machine} failed`, error),
      );
    };

    reads.set(machine, wantNow);
    signal.addEventListener(
      "abort",
      () => {
        if (reads.get(machine) === wantNow) reads.delete(machine);
        dropped(machine);
      },
      { once: true },
    );
    link.watch((state) => {
      if (state.kind !== "connected") {
        dropped(machine);
        return;
      }
      connected(machine);
      wantNow();
      stream();
    }, signal);
    if (link.state().kind === "connected") connected(machine);
    want();
    stream();
  };

  const keepOnly = (machines: readonly MachineId[]): Promise<void> =>
    landing(async () => {
      const dropped = [...held.keys()].filter(
        (machine) => !machines.includes(machine),
      );
      if (dropped.length === 0) return;
      await onDisk.forget(dropped);
      dropped.forEach((machine) => {
        held.delete(machine);
        saved.delete(machine);
        said.delete(machine);
      });
      listingsVersion += 1;
      touched();
    });

  const archived = (): readonly FarArchivedOn[] =>
    [...held]
      .flatMap(([machine, listing]) =>
        listing.archived.map((one) => ({ ...one, machine })),
      )
      .sort((one, other) => other.endedAt.localeCompare(one.endedAt));

  const keepsIt = (listing: FarListing, what: Kept, id: string): boolean =>
    what === "ask"
      ? listing.asks.some((one) => one.id === id) ||
        listing.answered.some((one) => one.ask.id === id)
      : listing.threads.some((one) => one.id === id);

  return {
    version: () => listingsVersion,
    tendies: () => live().tendies,
    root: () => live().root,
    asks: () => all().flatMap((listing) => listing.asks),
    answered: () => all().flatMap((listing) => listing.answered),
    drawn: () => all().flatMap((listing) => listing.drawn),
    pages: () => all().flatMap((listing) => listing.pages),
    threads: () => all().flatMap((listing) => listing.threads),
    descriptions: () => all().flatMap((listing) => listing.descriptions),
    views: () => all().flatMap((listing) => listing.views),
    roles: () =>
      [...held].map(([machine, listing]) => ({
        machine,
        roles: listing.roles,
      })),
    offered: (machine) => held.get(machine)?.offered ?? null,
    keeping: (what, id) =>
      [...held].find(([, listing]) => keepsIt(listing, what, id))?.[0] ?? null,
    archived,
    ended: (tendy) => {
      const found = archived().find((one) => one.id === tendy);
      return found === undefined
        ? null
        : { machine: found.machine, name: found.name };
    },
    lacks: (machine, tendy) =>
      linkOf(machine).heard === "read" &&
      !(held.get(machine)?.live ?? []).some((one) => one.id === tendy),
    endedNamed: (ref) => tendiesNamed(ref, archived()).length > 0,
    savedHome,
    settings: (garden) => {
      const hosting = all().filter((one) =>
        linesOf(one).some((tendy) => tendy.id === garden),
      );
      const speaking =
        hosting.length > 0
          ? hosting
          : all().filter((one) =>
              one.settings.some((listed) => listed.garden === garden),
            );
      if (speaking.length !== 1) return null;
      const listing = speaking[0]!;
      for (const [machine, receipt] of saved)
        if (receipt.settings.garden === garden && held.get(machine) === listing)
          return receipt.settings.values;
      return (
        valuesOf(listing).find((one) => one.garden === garden)?.values ?? null
      );
    },
    relayable: () =>
      all()
        .map(relayableIn)
        .find((one) => one !== null) ?? null,
    backyards: () =>
      [...held].flatMap(([machine, listing]) =>
        listing.backyard === null
          ? []
          : [{ machine, garden: listing.backyard }],
      ),
    snoozes: () => all().flatMap((listing) => listing.snoozes),
    follow,
    startOn,
    homeAnswered: (machine) => {
      const { heard } = linkOf(machine);
      return heard === "read" || (heard === "down" && held.has(machine));
    },
    keepOnly,
    caughtUp,
    readAfter,
    placed,
  };
};
