import {
  closest,
  DIALING_MACHINE,
  type Answer,
  type BuildId,
  type Json,
  type MachineEntry,
  type MachineLink,
  type MachinePress,
  type NewHome,
  type Unreached,
} from "../../../../packages/protocol/src/index";
import type { Pipe } from "../../../../packages/pipe/src/index";
import { done, refused } from "../../../../packages/tend/src/answers";
import {
  nowAt,
  type MachineId,
  type World,
} from "../../../../packages/world/src/index";
import type { Entry } from "../diagnostics/index";
import {
  mintLinkCredential,
  type Link,
  type LinkCredential,
  type Served,
} from "../link/index";
import type { Report } from "../scope/task";
import { heardOver, unheard, type Heard, type HeardKept } from "./heard";
import { MACHINES_LINKED, readLinked } from "./linked";
import type { FarFile } from "./far-file";
import { hearing, linking, toldReach, type Reached } from "./linking";
import type { Listings } from "./listings";
import type { Own } from "./own";
import {
  placer,
  SHIPS_FLAG,
  type FetchArchive,
  type LocalHostArchive,
  type Ships,
} from "./placer";
import type { FarCommand } from "./start";

const DIALING = DIALING_MACHINE as MachineId;

export type Told =
  | {
      readonly kind: "told";
      readonly far: FarCommand;
      readonly reach: (alias: string) => Pipe;
    }
  | {
      readonly kind: "ships";
      readonly ships: Ships;
      readonly shell: (alias: string) => Pipe;
      readonly lanes: (far: FarFile) => (alias: string) => Pipe;
      readonly local: LocalHostArchive | null;
      readonly cache: string | null;
      readonly fetchArchive: FetchArchive | null;
    }
  | { readonly kind: "not-told" };

export type ThisMachine =
  | { readonly kind: "dialing"; readonly far: Told }
  | {
      readonly kind: "linked";
      readonly machine: MachineId;
      readonly credential: LinkCredential;
      readonly askToStop: (pid: number) => void;
      readonly own: string | null;
    };

export const machineOf = (here: ThisMachine): MachineId =>
  here.kind === "dialing" ? DIALING : here.machine;

export type Machines = {
  link(machine: MachineId): Link | null;
  refusal(value: Json): string | null;
  follow(value: Json): Promise<Answer>;
  start(value: Json): Promise<void>;
  links(): readonly MachineLink[];
  entries(): readonly MachineEntry[];
  reaches(): readonly MachineId[];
  press(pressed: MachinePress): Promise<Answer>;
  connected(heard: () => void, signal: AbortSignal): void;
  codeReloaded(): void;
};

export type MachinesOptions = {
  readonly world: Pick<World, "clock" | "ids" | "random" | "files">;
  readonly own: Own;
  readonly report: Report;
  readonly life: AbortSignal;
  readonly listings: Pick<Listings, "follow" | "keepOnly" | "tendies">;
  readonly heard: HeardKept;
  readonly serves: Served;
  readonly upward: () => Link | null;
  readonly build: BuildId;
  readonly log: (entry: Entry) => void;
  readonly touched: () => void;
  readonly newHome: () => NewHome;
  readonly unreached: (others: readonly MachineEntry[]) => Unreached | null;
};

const UNTOLD = `this daemon was started with neither ${SHIPS_FLAG} nor --far, so it has nothing to put on another machine and links none`;

const AT_START = `${MACHINES_LINKED} as it stands is not followed`;

const shapeRefusal = (value: Json): string | null => {
  const read = readLinked(value);
  return read.kind === "refused" ? read.why : null;
};

const hereEntry = (
  machine: string,
  { newHome, unreached }: Pick<MachinesOptions, "newHome" | "unreached">,
  others: readonly MachineEntry[],
): readonly MachineEntry[] => [
  { kind: "here", machine, newHome: newHome(), unreached: unreached(others) },
  ...others,
];

const reachOf = (
  far: Exclude<Told, { readonly kind: "not-told" }>,
  { world, own, report, log }: MachinesOptions,
): ((machine: MachineId, alias: string) => Reached) =>
  far.kind === "told"
    ? toldReach(far.reach, far.far)
    : placer({
        files: world.files,
        ships: far.ships,
        shell: far.shell,
        lanes: far.lanes,
        own,
        report,
        log,
        clock: world.clock,
        local: far.local,
        cache: far.cache,
        fetchArchive: far.fetchArchive,
      });

const told = (
  far: Exclude<Told, { readonly kind: "not-told" }>,
  options: MachinesOptions,
): Machines => {
  const { world, report, life, listings, heard, serves, build, log, touched } =
    options;
  const linked = linking({
    credential: mintLinkCredential(world),
    serves,
    reach: reachOf(far, options),
    world,
    report,
    life,
    listings,
    heard,
    build,
    log,
    touched,
  });
  return {
    link: linked.link,
    refusal: shapeRefusal,
    follow: linked.follow,
    start: async (value) => {
      const followed = await linked.follow(value);
      if (followed.kind === "refused")
        report(AT_START, new Error(followed.refusal.why));
    },
    links: linked.links,
    entries: () => hereEntry(DIALING, options, linked.entries()),
    reaches: () => linked.entries().map((one) => one.machine as MachineId),
    press: linked.press,
    connected: linked.connected,
    codeReloaded: linked.codeReloaded,
  };
};

const untoldRefusal = (value: Json): string | null => {
  const read = readLinked(value);
  if (read.kind === "refused") return read.why;
  return read.linked.size > 0
    ? `${MACHINES_LINKED} names ${[...read.linked.keys()].join(", ")}, but ${UNTOLD}`
    : null;
};

const untold = (
  report: Report,
  listings: Pick<Listings, "keepOnly">,
  heard: HeardKept,
  clock: World["clock"],
  told: Pick<MachinesOptions, "newHome" | "unreached">,
): Machines => {
  const named = new Map<
    string,
    { readonly host: string; readonly since: string }
  >();
  const name = (value: Json): void => {
    const read = readLinked(value);
    if (read.kind === "refused") return;
    const since = nowAt(clock);
    for (const machine of [...named.keys()])
      if (!read.linked.has(machine as MachineId)) named.delete(machine);
    for (const [machine, host] of read.linked)
      named.set(machine, { host, since: named.get(machine)?.since ?? since });
  };
  return {
    link: () => null,
    refusal: untoldRefusal,
    follow: async (value) => {
      name(value);
      return done("linked", []);
    },
    start: async (value) => {
      await listings.keepOnly([]);
      await heard.keepOnly([]);
      name(value);
      const why = untoldRefusal(value);
      if (why !== null) report(AT_START, new Error(why));
    },
    links: () =>
      [...named].map(([machine, { host, since }]) => ({
        machine,
        host,
        link: { kind: "down", since },
        seen: null,
        build: null,
        start: { kind: "nothingToPlace" },
        ownHandOff: { kind: "clear" },
      })),
    entries: () => hereEntry(DIALING, told, []),
    reaches: () => [],
    press: async (pressed) =>
      refused(
        { kind: "unknown", closest: closest(pressed.machine, []) },
        `Tend links no machine ${pressed.machine}: ${UNTOLD}`,
      ),
    connected: () => {},
    codeReloaded: () => {},
  };
};

const elsewhere = (machine: MachineId, options: MachinesOptions): Machines => {
  const { upward, listings, heard, life, touched, report } = options;
  const away = `links run from the machine you sit at, and this daemon is ${machine}'s`;
  let dialing: Heard | null = null;
  const connects = hearing();
  return {
    link: (to) => (to === DIALING ? upward() : null),
    refusal: () => `${MACHINES_LINKED} is not written here: ${away}`,
    follow: async () =>
      refused("invalid", `${MACHINES_LINKED} is not followed here: ${away}`),
    start: async () => {
      const up = upward();
      if (up === null) return;
      dialing = heardOver(DIALING, up, touched, life, heard, report, false);
      let was = up.state();
      up.watch((next) => {
        if (next.kind === "connected" && was.kind !== "connected")
          connects.tell();
        was = next;
      }, life);
      listings.follow(DIALING, up, life);
    },
    links: () => [],
    entries: () =>
      hereEntry(machine, options, [
        dialing === null ? unheard(DIALING) : dialing.entry(),
      ]),
    reaches: () => [DIALING],
    press: async (pressed) =>
      refused("invalid", `${pressed.machine} is not pressed here: ${away}`),
    connected: connects.connected,
    codeReloaded: () => {},
  };
};

export const machinesHere = (
  here: ThisMachine,
  options: MachinesOptions,
): Machines => {
  if (here.kind === "linked") return elsewhere(here.machine, options);
  if (here.far.kind !== "not-told") return told(here.far, options);
  return untold(
    options.report,
    options.listings,
    options.heard,
    options.world.clock,
    options,
  );
};

export const handedCredential = (here: ThisMachine): LinkCredential | null =>
  here.kind === "linked" ? here.credential : null;
