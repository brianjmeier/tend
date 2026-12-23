import { useCallback, useEffect, useRef, useState } from "react";

import {
  decodeWith,
  heldLeasesKey,
  leasesHeld,
  safeKinds,
  type Json,
  type LeasesHeld,
  type ListedRow,
  type MachineEntry,
  type MachineResources,
  type ResourceKind,
  type TendyId,
} from "../../../../../packages/protocol/src/index";
import { useEvery, useTimers } from "../../kit/timers";
import type { Stored } from "../../stored/stored";
import type { Seen } from "../../transcript/visibility";
import type { Ask } from "../acts";
import { asked } from "../parts/reports/health";

const READ_EVERY_MS = 60_000;

const SLOW_AFTER_MS = 10_000;

export type MachineRead = {
  readonly heard: {
    readonly resources: MachineResources;
    readonly at: number;
  } | null;
  readonly refused: string | null;
  readonly slow: boolean;
};

export const UNREAD: MachineRead = { heard: null, refused: null, slow: false };

type Held = Readonly<Record<string, LeasesHeld>>;

export type ResourcesRead = {
  readonly reads: ReadonlyMap<string, MachineRead>;
  readonly held: Held;
  readonly again: (machine: string) => Promise<void>;
};

const NOTHING_HELD: Held = {};

const unpressed = (row: ListedRow): ListedRow => ({
  ...row,
  press: null,
  also: null,
  asks: null,
});

const heldAfter = (
  was: Held,
  machine: string,
  { kinds }: MachineResources,
  at: number,
): Held => {
  if (kinds.some(({ leases }) => leases.kind === "failed")) return was;
  const holding = kinds.flatMap((kind): readonly ResourceKind[] =>
    kind.leases.kind === "read" && kind.leases.rows.length > 0
      ? [
          {
            ...kind,
            leases: { kind: "read", rows: kind.leases.rows.map(unpressed) },
          },
        ]
      : [],
  );
  const { [machine]: before, ...others } = was;
  if (holding.length === 0) return before === undefined ? was : others;
  return JSON.stringify(before?.kinds) === JSON.stringify(holding)
    ? was
    : { ...others, [machine]: { kinds: holding, at } };
};

export const useResources = (
  ask: Ask,
  stored: Stored,
  garden: TendyId,
  machines: readonly MachineEntry[],
  now: number,
  seen: Seen,
): ResourcesRead => {
  const every = useEvery();
  const timers = useTimers();
  const [reads, setReads] = useState<ReadonlyMap<string, MachineRead>>(
    new Map(),
  );
  const [held, setHeld] = useState<Held | null>(null);
  const latest = useRef({ ask, now });
  latest.current = { ask, now };
  const underWay = useRef(new Map<string, symbol>());

  useEffect(() => {
    let gone = false;
    void stored.read(heldLeasesKey(garden)).then((read) => {
      if (gone) return;
      const kept =
        read.kind === "read" ? decodeWith(leasesHeld, read.value) : null;
      setHeld(kept?.kind === "decoded" ? kept.value : NOTHING_HELD);
    });
    return () => {
      gone = true;
    };
  }, [stored, garden]);

  useEffect(() => {
    if (held === null) return;
    const next = [...reads].reduce(
      (was, [machine, { heard }]) =>
        heard === null
          ? was
          : heldAfter(was, machine, heard.resources, heard.at),
      held,
    );
    if (next === held) return;
    setHeld(next);
    void stored.write(
      heldLeasesKey(garden),
      Object.keys(next).length === 0 ? null : (next as unknown as Json),
    );
  }, [reads, held, stored, garden]);

  const again = useCallback(
    async (machine: string): Promise<void> => {
      const turn = Symbol(machine);
      underWay.current.set(machine, turn);
      const known = (next: (was: MachineRead) => MachineRead): void => {
        if (underWay.current.get(machine) !== turn) return;
        setReads((was) =>
          new Map(was).set(machine, next(was.get(machine) ?? UNREAD)),
        );
      };
      const late = timers.setTimeout(
        () => known((was) => ({ ...was, slow: true })),
        SLOW_AFTER_MS,
      );
      const answer = await latest.current.ask({
        kind: "readResources",
        machine,
        garden,
      });
      timers.clearTimeout(late);
      const at = latest.current.now;
      known(({ heard }) =>
        answer.kind === "read"
          ? {
              heard: {
                resources: {
                  ...answer.resources,
                  kinds: safeKinds(answer.resources.kinds),
                },
                at,
              },
              refused: null,
              slow: false,
            }
          : { heard, refused: answer.why, slow: false },
      );
      if (underWay.current.get(machine) === turn)
        underWay.current.delete(machine);
    },
    [garden, timers],
  );

  const reached = JSON.stringify(
    machines
      .filter(asked)
      .map((entry) => entry.machine)
      .sort(),
  );
  useEffect(() => {
    if (seen === "hidden") return;
    const read = () =>
      (JSON.parse(reached) as readonly string[])
        .filter((machine) => !underWay.current.has(machine))
        .forEach((machine) => void again(machine));
    read();
    return every(READ_EVERY_MS, read);
  }, [reached, seen, again, every]);

  return { reads, held: held ?? NOTHING_HELD, again };
};
