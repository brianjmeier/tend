import {
  andJoined,
  declaredIn,
  type LeasesHeld,
  type MachineResources,
  type Load,
  type MachineEntry,
  type ResourceKind,
  type Room,
  type ToolkitId,
} from "../../../../../packages/protocol/src/index";
import type { ListItem } from "../../../../../packages/view/src/index";
import { presser } from "../../../../../packages/view/src/press";
import { instantWords, type ViewerClock } from "../../transcript/turn-time";
import { asked, inOrder, outWords } from "../parts/reports/health";
import { UNREAD, type MachineRead } from "./use-resources";

export type GaugeShown = {
  readonly name: string;
  readonly words: string;
  readonly full: number;
  readonly high: boolean;
};

export type KindShown = {
  readonly toolkit: ToolkitId;
  readonly name: string;
  readonly leases:
    | { readonly kind: "read"; readonly items: readonly ListItem[] }
    | { readonly kind: "failed"; readonly words: string };
};

export type MachineShown = {
  readonly machine: string;
  readonly name: string;
  readonly said: string | null;
  readonly unread: boolean;
  readonly waited: "no" | "quietly" | "slowly";
  readonly heard: boolean;
  readonly unmeasured: string | null;
  readonly gauges: readonly GaugeShown[];
  readonly kinds: readonly KindShown[];
  readonly count: number;
};

const HIGH = 0.9;

const GB = 1e9;

const GIB = 2 ** 30;

const short = (value: number): string =>
  value < 10 ? String(Math.round(value * 10) / 10) : String(Math.round(value));

const loadShown = ({ average, cores }: Load): GaugeShown => ({
  name: "Load",
  words: `${short(average)} on ${cores} ${cores === 1 ? "core" : "cores"}`,
  full: Math.min(1, average / cores),
  high: average > cores,
});

const usedOf = ({ total, free }: Room): number => (total - free) / total;

const memoryShown = (room: Room): GaugeShown => ({
  name: "Memory",
  words: `${short((room.total - room.free) / GIB)} of ${short(room.total / GIB)} GB`,
  full: usedOf(room),
  high: usedOf(room) >= HIGH,
});

const diskShown = (room: Room): GaugeShown => ({
  name: "Disk",
  words: `${Math.floor(usedOf(room) * 100)}% full, ${short(room.free / GB)} GB left`,
  full: usedOf(room),
  high: usedOf(room) >= HIGH,
});

const kindShown = (
  { toolkit, name, leases }: ResourceKind,
  presses: boolean,
): KindShown => {
  if (leases.kind === "failed")
    return {
      toolkit,
      name,
      leases: {
        kind: "failed",
        words: `${name} could not be read: ${leases.why}`,
      },
    };
  const numbered = presser("open");
  const items = leases.rows.map((row) => ({
    ...row,
    press: presses && row.press !== null ? numbered(row.press) : null,
    also: presses && row.also !== null ? numbered(row.also) : null,
  }));
  return { toolkit, name, leases: { kind: "read", items } };
};

const countOf = ({ leases }: KindShown): number =>
  leases.kind === "read" ? leases.items.length : 0;

export type Showing = {
  readonly everyMachine: boolean;
  readonly runsOn: ReadonlySet<string>;
  readonly machines: readonly MachineEntry[];
  readonly reads: ReadonlyMap<string, MachineRead>;
  readonly held: Readonly<Record<string, LeasesHeld>>;
  readonly nameOf: (machine: string) => string;
  readonly mayPress: boolean;
  readonly now: number;
  readonly viewer: ViewerClock;
};

type Kept = { readonly kinds: readonly ResourceKind[]; readonly at: number };

const saidOf = (
  entry: MachineEntry,
  read: MachineRead,
  kept: Kept | null,
  name: string,
  { now, viewer }: Showing,
): string | null => {
  const then =
    kept === null
      ? ""
      : ` This is what it held at ${instantWords(kept.at, now, viewer)}.`;
  if (entry.kind === "notConnected")
    return `${outWords({ ...entry, machine: name }, null, now, viewer)}${then}`;
  if (read.refused !== null)
    return `${name} could not be read: ${read.refused}${then}`;
  if (read.late !== "no") return `${name} is slow to answer.${then}`;
  return read.heard === null ? `Waiting for ${name} to answer.` : null;
};

const unmeasuredOf = ({ load, memory, disk }: MachineResources) => {
  const missing = [
    ...(load === null ? ["load"] : []),
    ...(memory === null ? ["memory"] : []),
    ...(disk === null ? ["disk"] : []),
  ];
  if (missing.length === 0) return null;
  const words = andJoined(missing);
  return `${words[0]!.toUpperCase()}${words.slice(1)} could not be read.`;
};

const keptOf = (
  read: MachineRead,
  reached: boolean,
  held: LeasesHeld | undefined,
): Kept | null => {
  if (read.heard !== null)
    return { kinds: read.heard.resources.kinds, at: read.heard.at };
  const waiting = reached && read.refused === null && read.late === "no";
  return waiting ? null : (held ?? null);
};

// A machine that is only waking brings no list up, and is named in one that already shows.
const waitedOf = (read: MachineRead): MachineShown["waited"] => {
  if (read.refused !== null || read.late === "unanswered") return "no";
  if (read.late === "slow") return "slowly";
  return read.heard === null ? "quietly" : "no";
};

const machineShown = (entry: MachineEntry, showing: Showing): MachineShown => {
  const { machine } = entry;
  const read = showing.reads.get(machine) ?? UNREAD;
  const reached = asked(entry);
  const fresh =
    reached && read.refused === null ? (read.heard?.resources ?? null) : null;
  const kept = keptOf(
    read,
    reached,
    declaredIn(showing.held, machine) ?? undefined,
  );
  const name = showing.nameOf(machine);
  const kinds = (kept?.kinds ?? [])
    .map((kind) => kindShown(kind, fresh !== null && showing.mayPress))
    .filter((kind) => kind.leases.kind === "failed" || countOf(kind) > 0);
  return {
    machine,
    name,
    said: saidOf(entry, read, kept, name, showing),
    waited: reached ? waitedOf(read) : "no",
    heard: read.heard !== null,
    unread: reached && (read.refused !== null || read.late === "unanswered"),
    unmeasured: fresh === null ? null : unmeasuredOf(fresh),
    gauges:
      fresh === null
        ? []
        : [
            ...(fresh.load === null ? [] : [loadShown(fresh.load)]),
            ...(fresh.memory === null ? [] : [memoryShown(fresh.memory)]),
            ...(fresh.disk === null ? [] : [diskShown(fresh.disk)]),
          ],
    kinds,
    count: kinds.reduce((sum, kind) => sum + countOf(kind), 0),
  };
};

const needsLook = (shown: MachineShown): boolean =>
  shown.unread ||
  shown.unmeasured !== null ||
  shown.gauges.some((gauge) => gauge.high) ||
  holdsKnown(shown);

const holdsKnown = ({ kinds, waited, heard }: MachineShown): boolean =>
  kinds.length > 0 && (heard || waited === "no");

export const resourcesShown = (showing: Showing): readonly MachineShown[] => {
  const { everyMachine, machines, runsOn } = showing;
  const all = inOrder(machines).map((entry) => ({
    entry,
    shown: machineShown(entry, showing),
  }));
  if (everyMachine)
    return all.some(({ shown }) => needsLook(shown))
      ? all.map(({ shown }) => shown)
      : [];
  const runs = (entry: MachineEntry): boolean => runsOn.has(entry.machine);
  const brings = all.some(
    ({ entry, shown }) =>
      (shown.count > 0 && holdsKnown(shown)) ||
      (runs(entry) && (!asked(entry) || shown.unread || holdsKnown(shown))),
  );
  if (!brings) return [];
  return all
    .filter(
      ({ entry, shown }) =>
        shown.count > 0 ||
        (runs(entry) &&
          (!asked(entry) ||
            shown.unread ||
            shown.waited === "slowly" ||
            shown.kinds.length > 0)),
    )
    .map(({ shown }) => shown);
};
