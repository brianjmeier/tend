import type {
  Load,
  MachineEntry,
  ResourceKind,
  Room,
  ToolkitId,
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
  readonly gauges: readonly GaugeShown[];
  readonly kinds: readonly KindShown[];
  readonly count: number;
};

const HIGH = 0.9;

const SLOW_MS = 150_000;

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
  readonly machines: readonly MachineEntry[];
  readonly reads: ReadonlyMap<string, MachineRead>;
  readonly nameOf: (machine: string) => string;
  readonly mayPress: boolean;
  readonly now: number;
  readonly viewer: ViewerClock;
};

const saidOf = (
  entry: MachineEntry,
  read: MachineRead,
  name: string,
  { now, viewer }: Showing,
): string | null => {
  const at =
    read.heard === null ? null : instantWords(read.heard.at, now, viewer);
  if (entry.kind === "notConnected") {
    const out = outWords({ ...entry, machine: name }, null, now, viewer);
    return at === null ? out : `${out} This is what it held at ${at}.`;
  }
  if (read.refused !== null)
    return `${name} could not be read: ${read.refused}${at === null ? "" : ` This is what it held at ${at}.`}`;
  if (read.heard === null) return `Waiting for ${name} to answer.`;
  return now - read.heard.at > SLOW_MS
    ? `${name} is slow to answer. This is what it held at ${at}.`
    : null;
};

const machineShown = (entry: MachineEntry, showing: Showing): MachineShown => {
  const read = showing.reads.get(entry.machine) ?? UNREAD;
  const reached = asked(entry);
  const heard = read.heard?.resources ?? null;
  const name = showing.nameOf(entry.machine);
  const kinds = (heard?.kinds ?? [])
    .map((kind) => kindShown(kind, reached && showing.mayPress))
    .filter((kind) => kind.leases.kind === "failed" || countOf(kind) > 0);
  return {
    machine: entry.machine,
    name,
    said: saidOf(entry, read, name, showing),
    unread: reached && read.refused !== null,
    gauges:
      heard === null || !reached
        ? []
        : [
            ...(heard.load === null ? [] : [loadShown(heard.load)]),
            ...(heard.memory === null ? [] : [memoryShown(heard.memory)]),
            ...(heard.disk === null ? [] : [diskShown(heard.disk)]),
          ],
    kinds,
    count: kinds.reduce((sum, kind) => sum + countOf(kind), 0),
  };
};

const needsLook = (shown: MachineShown): boolean =>
  shown.unread ||
  shown.kinds.length > 0 ||
  shown.gauges.some((gauge) => gauge.high);

export const resourcesShown = (showing: Showing): readonly MachineShown[] => {
  const shown = inOrder(showing.machines).map((entry) =>
    machineShown(entry, showing),
  );
  if (!showing.everyMachine) return shown.filter((one) => one.count > 0);
  return shown.some(needsLook) ? shown : [];
};
