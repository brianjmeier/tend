import { useEffect, useState } from "react";

import {
  isRecord,
  type Json,
  type ListItem,
} from "../../../../packages/protocol/src/index";
import { entriesOf, type Picks } from "../kit/route-picker";

export type ReadMachinePicks = (machine: string) => Promise<Picks>;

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
  read: (machine: string) => Promise<T>,
  machines: readonly string[],
  after: unknown,
): ReadonlyMap<string, T> => {
  const [held, setHeld] = useState<ReadonlyMap<string, T>>(new Map());
  const asked = machines.join("\n");
  useEffect(() => {
    let current = true;
    const each = asked === "" ? [] : asked.split("\n");
    each.forEach((machine) => {
      void read(machine).then((picks) => {
        if (current) setHeld((was) => new Map(was).set(machine, picks));
      });
    });
    return () => {
      current = false;
    };
  }, [read, asked, after]);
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
