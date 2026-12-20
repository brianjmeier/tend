import {
  at,
  decodeWith,
  list,
  struct,
  text,
  type At,
  type Json,
  type MachineEntry,
  type MachineReach,
} from "../../../../packages/protocol/src/index";
import type { MachineId } from "../../../../packages/world/src/index";
import type { Link, LinkState } from "../link/index";
import { partKey } from "../runtime/stores";
import type { Report } from "../scope/task";
import type { PartKey, Writer } from "../state/index";

export const HEARD = partKey(["machines", "heard"]);

export const STOPPED = partKey(["machines", "stopped"]);

export type Heard = {
  seen(): At | null;
  entry(): MachineEntry;
};

export type HeardKept = {
  seen(machine: MachineId): At | null;
  keep(machine: MachineId, seen: At): Promise<void>;
  keepOnly(machines: readonly MachineId[]): Promise<void>;
  stopped(machine: MachineId): At | null;
  markStopped(machine: MachineId, at: At | null): Promise<void>;
};

type Kept = { readonly machine: string; readonly seen: At };

type Mark = { readonly machine: string; readonly at: At };

const keptTimes = list(struct<Kept>({ machine: text, seen: at }));

const keptMarks = list(struct<Mark>({ machine: text, at }));

export const heardKept = (writer: Writer, report: Report): HeardKept => {
  const read = decodeWith(keptTimes, writer.doc().part(HEARD) ?? []);
  if (read.kind === "refused")
    report(
      `the times the links were last heard, kept at ${HEARD}, do not read, so this daemon starts with none`,
      new Error(read.why),
    );
  let times: readonly Kept[] = read.kind === "decoded" ? read.value : [];
  const marked = decodeWith(keptMarks, writer.doc().part(STOPPED) ?? []);
  if (marked.kind === "refused")
    report(
      `the machines you stopped, kept at ${STOPPED}, do not read, so this daemon starts with none stopped and starts them`,
      new Error(marked.why),
    );
  let marks: readonly Mark[] = marked.kind === "decoded" ? marked.value : [];

  const written = async (next: readonly Kept[]): Promise<void> => {
    times = next;
    await writer.commit(
      () =>
        new Map<PartKey, Json | null>([
          [HEARD, times.length === 0 ? null : times],
        ]),
    );
  };

  const markedNow = async (next: readonly Mark[]): Promise<void> => {
    marks = next;
    await writer.commit(
      () =>
        new Map<PartKey, Json | null>([
          [STOPPED, marks.length === 0 ? null : marks],
        ]),
    );
  };

  return {
    seen: (machine) =>
      times.find((one) => one.machine === machine)?.seen ?? null,
    keep: (machine, seen) =>
      written([
        ...times.filter((one) => one.machine !== machine),
        { machine, seen },
      ]),
    keepOnly: async (machines) => {
      const left = times.filter((one) =>
        machines.includes(one.machine as MachineId),
      );
      if (left.length !== times.length) await written(left);
      const standing = marks.filter((one) =>
        machines.includes(one.machine as MachineId),
      );
      if (standing.length !== marks.length) await markedNow(standing);
    },
    stopped: (machine) =>
      marks.find((one) => one.machine === machine)?.at ?? null,
    markStopped: (machine, at) =>
      markedNow([
        ...marks.filter((one) => one.machine !== machine),
        ...(at === null ? [] : [{ machine, at }]),
      ]),
  };
};

const isConnected = (state: LinkState): boolean => state.kind === "connected";

const TRYING: Unreached = { kind: "trying" };

const reachOf = (
  state: LinkState,
  was: Unreached,
  alerting: boolean,
): Unreached => {
  if (state.kind === "connected") return TRYING;
  if (state.kind === "down")
    return { kind: "down", since: state.since, cause: state.cause, alerting };
  if (state.kind === "signed-out")
    return {
      kind: "signedOut",
      since: state.since,
      cause: state.cause,
      alerting,
    };
  return was;
};

type Unreached = Exclude<MachineReach, { readonly kind: "stopped" }>;

const alerted = (reach: Unreached): Unreached =>
  reach.kind === "trying" ? reach : { ...reach, alerting: true };

const alertingIn = (reach: Unreached): boolean =>
  reach.kind !== "trying" && reach.alerting;

const sameEntry = (one: MachineEntry, other: MachineEntry): boolean =>
  JSON.stringify(one) === JSON.stringify(other);

export const heardOver = (
  machine: MachineId,
  link: Link,
  touched: () => void,
  signal: AbortSignal,
  kept: HeardKept,
  report: Report,
  redials: boolean,
): Heard => {
  let was = link.state();
  let seen: At | null = isConnected(was) ? was.since : kept.seen(machine);
  let reach = reachOf(was, TRYING, false);
  const entry = (): MachineEntry => {
    if (isConnected(was)) return { kind: "connected", machine };
    const stopped = kept.stopped(machine);
    return stopped === null
      ? { kind: "notConnected", machine, lastConnected: seen, reach, redials }
      : {
          kind: "notConnected",
          machine,
          lastConnected: seen,
          reach: { kind: "stopped", at: stopped },
          redials: false,
        };
  };
  const changed = (change: () => void): void => {
    const before = entry();
    change();
    if (!sameEntry(before, entry())) touched();
  };
  link.watch(
    (next) =>
      changed(() => {
        if (isConnected(next) !== isConnected(was)) {
          seen = next.since;
          void kept
            .keep(machine, next.since)
            .catch((error: unknown) =>
              report(
                `the time ${machine} was last heard was not kept, so a restart shows it as not heard from yet`,
                error,
              ),
            );
        }
        was = next;
        reach = reachOf(next, reach, alertingIn(reach));
      }),
    signal,
  );
  link.away(
    () =>
      changed(() => {
        reach = alerted(reach);
      }),
    signal,
  );
  return {
    seen: () => seen,
    entry,
  };
};

export const unheard = (machine: MachineId): MachineEntry => ({
  kind: "notConnected",
  machine,
  lastConnected: null,
  reach: TRYING,
  redials: false,
});
