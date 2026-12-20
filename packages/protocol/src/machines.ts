import {
  at,
  droppedSince,
  flag,
  kindFilledSince,
  list,
  nullable,
  struct,
  text,
  union,
  whole,
  words,
  type At,
  type Shaped,
} from "./decode";
import { BuildId } from "./health";
import { RoleId, TendyId } from "./ids";
import { DIALING_MACHINE } from "./garden-home";
import { linkState, type LinkState } from "./state";

export type MachineStart =
  | { readonly kind: "steady" }
  | { readonly kind: "asking" }
  | { readonly kind: "placing"; readonly build: BuildId }
  | { readonly kind: "starting" }
  | { readonly kind: "failed"; readonly why: string }
  | { readonly kind: "nothingToPlace" }
  | { readonly kind: "stopping" }
  | { readonly kind: "stillHeld"; readonly pid: number };

export const machineStart = union<MachineStart>({
  steady: {},
  asking: {},
  placing: { build: BuildId },
  starting: {},
  failed: { why: text },
  nothingToPlace: {},
  stopping: {},
  stillHeld: { pid: whole },
});

export const machineStartWords = (
  machine: string,
  start: MachineStart,
): string | null => {
  if (start.kind === "asking") return `asking ${machine} what it runs`;
  if (start.kind === "placing")
    return `putting Tend ${start.build} on ${machine}`;
  if (start.kind === "starting") return `starting Tend on ${machine}`;
  if (start.kind === "failed")
    return `Tend did not start on ${machine}: ${start.why}`;
  if (start.kind === "nothingToPlace")
    return `This machine has nothing to put on ${machine}: it was started with neither --ships nor --far`;
  if (start.kind === "stopping") return `stopping Tend on ${machine}`;
  if (start.kind === "stillHeld")
    return `Tend on ${machine} would not stop: the daemon with pid ${start.pid} still holds its folder`;
  return null;
};

export type OwnHandOff =
  | { readonly kind: "clear" }
  | { readonly kind: "failed"; readonly why: string };

export const ownHandOff = union<OwnHandOff>({
  clear: {},
  failed: { why: text },
});

export type MachineLink = {
  readonly machine: string;
  readonly host: string;
  readonly link: LinkState;
  readonly seen: At | null;
  readonly build: BuildId | null;
  readonly start: MachineStart;
  readonly ownHandOff: OwnHandOff;
};

export const machineLink = struct<MachineLink>({
  machine: text,
  host: text,
  link: linkState,
  seen: nullable(at),
  build: nullable(BuildId),
  start: machineStart,
  ownHandOff,
});

export type MachineReach =
  | { readonly kind: "trying" }
  | {
      readonly kind: "down";
      readonly since: At;
      readonly cause: string;
      readonly alerting: boolean;
    }
  | {
      readonly kind: "signedOut";
      readonly since: At;
      readonly cause: string;
      readonly alerting: boolean;
    }
  | { readonly kind: "stopped"; readonly at: At };

export const machineReach = union<MachineReach>({
  trying: {},
  down: { since: at, cause: text, alerting: flag },
  signedOut: { since: at, cause: text, alerting: flag },
  stopped: { at },
});

export type NewHome =
  | { readonly kind: "offered" }
  | { readonly kind: "waiting"; readonly machines: readonly string[] }
  | { readonly kind: "runs"; readonly machine: string };

export type UnreachedGarden = {
  readonly id: TendyId;
  readonly name: string;
  readonly role: RoleId;
  readonly stands: "here" | "faint";
};

export type Unreached = {
  readonly on: string;
  readonly gardens: readonly UnreachedGarden[];
  readonly movable: boolean;
};

const unreached = struct<Unreached>({
  on: text,
  gardens: list(
    struct<UnreachedGarden>({
      id: TendyId,
      name: text,
      role: RoleId,
      stands: words<"here" | "faint">(["here", "faint"]),
    }),
  ),
  movable: flag,
});

export type MachineEntry =
  | {
      readonly kind: "here";
      readonly machine: string;
      readonly newHome: NewHome;
      readonly unreached: Unreached | null;
    }
  | { readonly kind: "connected"; readonly machine: string }
  | {
      readonly kind: "notConnected";
      readonly machine: string;
      readonly lastConnected: At | null;
      readonly reach: MachineReach;
      readonly redials: boolean;
    };

const entryShape = union<MachineEntry>({
  here: {
    machine: text,
    newHome: union<NewHome>({
      offered: {},
      waiting: { machines: list(text) },
      runs: { machine: text },
    }),
    unreached: nullable(unreached),
  },
  connected: { machine: text },
  notConnected: {
    machine: text,
    lastConnected: nullable(at),
    reach: machineReach,
    redials: flag,
  },
});

export const NEW_HOME_UNSAID: NewHome = { kind: "waiting", machines: [] };

export const machineEntry: Shaped<MachineEntry> = droppedSince(
  ["listed"],
  kindFilledSince(
    "here",
    { newHome: NEW_HOME_UNSAID, unreached: null },
    entryShape,
  ),
);

export type StorageSizes =
  | {
      readonly kind: "measured";
      readonly heldBytes: number;
      readonly diskBytes: number;
    }
  | { readonly kind: "unmeasured"; readonly why: string };

const storageSizes = union<StorageSizes>({
  measured: { heldBytes: whole, diskBytes: whole },
  unmeasured: { why: text },
});

export type StorageLine =
  | {
      readonly kind: "read";
      readonly machine: string;
      readonly live: number;
      readonly archived: number;
      readonly worktrees: number;
      readonly sizes: StorageSizes;
    }
  | { readonly kind: "unread"; readonly machine: string; readonly why: string };

export const storageLine = union<StorageLine>({
  read: {
    machine: text,
    live: whole,
    archived: whole,
    worktrees: whole,
    sizes: storageSizes,
  },
  unread: { machine: text, why: text },
});

export type KeptReport = {
  readonly number: number;
  readonly title: string;
  readonly build: string;
  readonly fold: string | null;
  readonly count: number;
};

export type MachineReports =
  | {
      readonly kind: "read";
      readonly machine: string;
      readonly reports: readonly KeptReport[];
    }
  | { readonly kind: "unread"; readonly machine: string; readonly why: string };

export const machineReports = union<MachineReports>({
  read: {
    machine: text,
    reports: list(
      struct<KeptReport>({
        number: whole,
        title: text,
        build: text,
        fold: nullable(text),
        count: whole,
      }),
    ),
  },
  unread: { machine: text, why: text },
});

export type MemoryFloor = {
  readonly machine: string;
  readonly floorBytes: number | null;
};

export const memoryFloor = struct<MemoryFloor>({
  machine: text,
  floorBytes: nullable(whole),
});

export type MachineVerb =
  "reconnect" | "restart" | "reload" | "sync" | "stop" | "start" | "forceStop";

export type MachinePress = {
  readonly machine: string;
  readonly verb: MachineVerb;
};

export const machinePress = struct<MachinePress>({
  machine: text,
  verb: words<MachineVerb>([
    "reconnect",
    "restart",
    "reload",
    "sync",
    "stop",
    "start",
    "forceStop",
  ]),
});

export type SshHosts = {
  readonly hosts: readonly string[];
  readonly notes: readonly string[];
};

export const sshHosts = struct<SshHosts>({
  hosts: list(text),
  notes: list(text),
});

export type ProgramFound =
  | {
      readonly kind: "found";
      readonly adapter: string;
      readonly called: string;
      readonly path: string;
    }
  | {
      readonly kind: "missing";
      readonly adapter: string;
      readonly called: string;
    };

export const programFound = union<ProgramFound>({
  found: { adapter: text, called: text, path: text },
  missing: { adapter: text, called: text },
});

export type ProgramsOf = { readonly machine: string };

export const programsOf = struct<ProgramsOf>({ machine: text });

export const SAT_AT_WORDS = "the machine you sit at";

export const placeWordsOf = (machine: string): string =>
  machine === DIALING_MACHINE ? SAT_AT_WORDS : machine;
