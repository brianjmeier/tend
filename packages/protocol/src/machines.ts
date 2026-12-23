import { message, variants, type MessageOf } from "./message";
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
  type Shaped,
} from "./decode";
import { BuildId } from "./health";
import { RoleId, TendyId } from "./ids";
import { DIALING_MACHINE } from "./garden-home";
import { linkState } from "./state";

export type PlacingStep = MessageOf<typeof placingStep>;
const placingStep = variants({
  preparing: {},
  fetching: {},
  sending: { arrived: whole, bytes: whole },
  resuming: { arrived: whole, bytes: whole },
  waiting: { downloading: flag },
});

export type MachineStart = MessageOf<typeof machineStart>;
export const machineStart = variants({
  steady: {},
  asking: {},
  placing: { build: BuildId, step: placingStep },
  starting: {},
  failed: { why: text },
  nothingToPlace: {},
  stopping: {},
  stillHeld: { pid: whole },
});

const MEGABYTE = 1_048_576;

export const megabytes = (bytes: number): string =>
  (bytes / MEGABYTE).toFixed(0);

const placingWords = (
  machine: string,
  { build, step }: Extract<MachineStart, { readonly kind: "placing" }>,
): string => {
  if (step.kind === "preparing") return `getting Tend ${build} for ${machine}`;
  if (step.kind === "fetching")
    return `${machine} is downloading Tend ${build}`;
  if (step.kind === "waiting")
    return step.downloading
      ? `the link to ${machine} stopped while it was downloading Tend ${build}, trying again soon`
      : `the link to ${machine} stopped, trying again soon to put Tend ${build} there`;
  const there = `${megabytes(step.arrived)} of ${megabytes(step.bytes)} MB`;
  return step.kind === "sending"
    ? `sending Tend ${build} to ${machine}: ${there}`
    : `the link to ${machine} stopped, and Tend ${build} goes on from ${there} soon`;
};

export const machineStartWords = (
  machine: string,
  start: MachineStart,
): string | null => {
  if (start.kind === "asking") return `asking ${machine} what it runs`;
  if (start.kind === "placing") return placingWords(machine, start);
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

export type OwnHandOff = MessageOf<typeof ownHandOff>;
export const ownHandOff = variants({
  clear: {},
  failed: { why: text },
});

export type MachineLink = MessageOf<typeof machineLink>;
export const machineLink = message({
  machine: text,
  host: text,
  link: linkState,
  seen: nullable(at),
  build: nullable(BuildId),
  start: machineStart,
  ownHandOff,
});

export type MachineReach = MessageOf<typeof machineReach>;
export const machineReach = variants({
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

export type Unreached = MessageOf<typeof unreached>;
const unreached = message({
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

export type MachineEntry = MessageOf<typeof entryShape>;
const entryShape = variants({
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

export type StorageSizes = MessageOf<typeof storageSizes>;
const storageSizes = variants({
  measured: { heldBytes: whole, diskBytes: whole },
  unmeasured: { why: text },
});

export type StorageLine = MessageOf<typeof storageLine>;
export const storageLine = variants({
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

export type MachineReports = MessageOf<typeof machineReports>;
export const machineReports = variants({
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

export type MemoryFloor = MessageOf<typeof memoryFloor>;
export const memoryFloor = message({
  machine: text,
  floorBytes: nullable(whole),
});

export type MachineVerb =
  "reconnect" | "restart" | "reload" | "sync" | "stop" | "start" | "forceStop";

export type MachinePress = MessageOf<typeof machinePress>;
export const machinePress = message({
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

export type SshHosts = MessageOf<typeof sshHosts>;
export const sshHosts = message({
  hosts: list(text),
  notes: list(text),
});

export type ProgramFound = MessageOf<typeof programFound>;
export const programFound = variants({
  found: { adapter: text, called: text, path: text },
  missing: { adapter: text, called: text },
});

export type ProgramsOf = { readonly machine: string };

export const programsOf = struct<ProgramsOf>({ machine: text });

export const SAT_AT_WORDS = "the machine you sit at";

export const placeWordsOf = (machine: string): string =>
  machine === DIALING_MACHINE ? SAT_AT_WORDS : machine;
