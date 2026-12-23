import { useCallback, useEffect, useRef, useState } from "react";

import type {
  MachineEntry,
  MachineResources,
  TendyId,
} from "../../../../../packages/protocol/src/index";
import { useEvery } from "../../kit/timers";
import type { Seen } from "../../transcript/visibility";
import type { Ask } from "../acts";
import { asked } from "../parts/reports/health";

const READ_EVERY_MS = 60_000;

export type MachineRead = {
  readonly heard: {
    readonly resources: MachineResources;
    readonly at: number;
  } | null;
  readonly refused: string | null;
};

export const UNREAD: MachineRead = { heard: null, refused: null };

export type ResourcesRead = {
  readonly reads: ReadonlyMap<string, MachineRead>;
  readonly again: (machine: string) => Promise<void>;
};

export const useResources = (
  ask: Ask,
  garden: TendyId,
  machines: readonly MachineEntry[],
  now: number,
  seen: Seen,
): ResourcesRead => {
  const every = useEvery();
  const [reads, setReads] = useState<ReadonlyMap<string, MachineRead>>(
    new Map(),
  );
  const latest = useRef({ ask, now });
  latest.current = { ask, now };
  const underWay = useRef(new Map<string, symbol>());

  const again = useCallback(
    async (machine: string): Promise<void> => {
      const turn = Symbol(machine);
      underWay.current.set(machine, turn);
      const answer = await latest.current.ask({
        kind: "readResources",
        machine,
        garden,
      });
      if (underWay.current.get(machine) !== turn) return;
      underWay.current.delete(machine);
      setReads((was) =>
        new Map(was).set(
          machine,
          answer.kind === "read"
            ? {
                heard: { resources: answer.resources, at: latest.current.now },
                refused: null,
              }
            : { heard: was.get(machine)?.heard ?? null, refused: answer.why },
        ),
      );
    },
    [garden],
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

  return { reads, again };
};
