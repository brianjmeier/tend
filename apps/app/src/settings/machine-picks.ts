import { useEffect, useMemo, useState } from "react";

import {
  isRecord,
  type Json,
  type ListItem,
} from "../../../../packages/protocol/src/index";
import { entriesOf, type Picks } from "../kit/route-picker";

type ReadMachine<T> = ((machine: string) => Promise<T>) & {
  readonly last?: (machine: string) => T | undefined;
};
export type ReadMachinePicks = ReadMachine<Picks> & {
  readonly preload?: (machine: string) => void;
};

// One reader belongs to one connection and garden. Keep the label and
// account order on return, and always check for changes in the background.
export const retainPicks = (read: ReadMachinePicks) => {
  const last = new Map<string, Picks>();
  const latest = new Map<string, Promise<Picks>>();
  const preloading = new Map<string, Promise<Picks>>();
  const fresh = async (machine: string) => {
    const pending = read(machine);
    latest.set(machine, pending);
    try {
      const value = await pending;
      if (latest.get(machine) === pending) {
        if (value.kind === "read") last.set(machine, value);
        else last.delete(machine);
      }
      return value;
    } finally {
      if (latest.get(machine) === pending) latest.delete(machine);
    }
  };
  return Object.assign(
    (machine: string) => {
      const early = preloading.get(machine);
      preloading.delete(machine);
      return early ?? fresh(machine);
    },
    {
      last: (machine: string) => last.get(machine),
      preload: (machine: string) => {
        if (last.has(machine) || latest.has(machine)) return;
        const early = fresh(machine);
        preloading.set(machine, early);
        const clear = () => {
          if (preloading.get(machine) === early) preloading.delete(machine);
        };
        void early.then(clear, clear);
      },
    },
  );
};

export type MachinePicks = ReadonlyMap<string, Picks>;

export const textOf = (item: Json, field: string): string => {
  const value = isRecord(item) ? item[field] : undefined;
  return typeof value === "string" ? value : "";
};

export const machinesNamed = (
  known: readonly string[],
  items: readonly ListItem[],
): readonly string[] => [
  ...new Set([
    ...known,
    ...items
      .map((item) => textOf(item.value, "machine"))
      .filter((machine) => machine !== ""),
  ]),
];

export const useMachineReads = <T>(
  read: ReadMachine<T>,
  machines: readonly string[],
  after: unknown,
): ReadonlyMap<string, T> => {
  const asked = machines.join("\n");
  const current = useMemo(() => {
    const each = asked === "" ? [] : asked.split("\n");
    const values = new Map<string, T>();
    for (const machine of each) {
      const previous = read.last?.(machine);
      if (previous !== undefined) values.set(machine, previous);
    }
    return { each, values };
  }, [read, asked]);
  const [state, setState] = useState({
    source: current,
    values: current.values,
  });
  useEffect(() => {
    let watching = true;
    for (const machine of current.each) {
      void read(machine).then((value) => {
        if (watching)
          setState((was) => ({
            source: current,
            values: new Map(
              was.source === current ? was.values : current.values,
            ).set(machine, value),
          }));
      });
    }
    return () => {
      watching = false;
    };
  }, [read, current, after]);
  const held = state.source === current ? state.values : current.values;
  return held;
};

export const allPicks = (held: MachinePicks): Picks => {
  const read = [...held.values()].flatMap(entriesOf);
  if (
    read.length === 0 &&
    [...held.values()].every((picks) => picks.kind !== "read")
  )
    return { kind: "reading" };
  const readFor = [...held.values()].flatMap((picks) =>
    picks.kind === "read" ? [...picks.readFor] : [],
  );
  const onOneMachine = readFor.filter(
    ([program]) => readFor.filter(([other]) => other === program).length === 1,
  );
  const ladders = [
    ...new Set(
      [...held.values()].flatMap((picks) =>
        picks.kind === "read" ? picks.pickable.ladders : [],
      ),
    ),
  ];
  const banned = [
    ...new Set(
      [...held.values()].flatMap((picks) =>
        picks.kind === "read" ? picks.pickable.banned : [],
      ),
    ),
  ];
  const bans = [...held.values()].flatMap((picks) =>
    picks.kind === "read" ? (picks.pickable.bans ?? []) : [],
  );
  return {
    kind: "read",
    pickable: { entries: read, ladders, maps: [], banned, bans },
    readFor: new Map(onOneMachine),
  };
};
