import { useCallback, useEffect, useRef, useState } from "react";

import type {
  MachineEntry,
  MachineResources,
} from "../../../../../packages/protocol/src/index";
import { useEvery } from "../../kit/timers";
import type { Ask } from "../acts";

const READ_EVERY_MS = 30_000;

export type Heard = {
  readonly resources: MachineResources;
  readonly at: number;
};

export type MachineRead = {
  readonly heard: Heard | null;
  readonly refused: string | null;
};

export const UNREAD: MachineRead = { heard: null, refused: null };

export type ResourcesRead = {
  readonly reads: ReadonlyMap<string, MachineRead>;
  readonly again: (machine: string) => Promise<void>;
};

export const useResources = (
  ask: Ask,
  machines: readonly MachineEntry[],
  now: number,
): ResourcesRead => {
  const every = useEvery();
  const [reads, setReads] = useState<ReadonlyMap<string, MachineRead>>(
    new Map(),
  );
  const latest = useRef({ ask, now });
  latest.current = { ask, now };
  const newest = useRef(new Map<string, number>());
  const waiting = useRef(new Set<string>());

  const again = useCallback(async (machine: string): Promise<void> => {
    const turn = (newest.current.get(machine) ?? 0) + 1;
    newest.current.set(machine, turn);
    waiting.current.add(machine);
    const answer = await latest.current.ask({ kind: "readResources", machine });
    if (newest.current.get(machine) !== turn) return;
    waiting.current.delete(machine);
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
  }, []);

  const reached = JSON.stringify(
    machines
      .filter((entry) => entry.kind !== "notConnected")
      .map((entry) => entry.machine)
      .sort(),
  );
  useEffect(() => {
    const asked = JSON.parse(reached) as readonly string[];
    asked.forEach((machine) => void again(machine));
    return every(READ_EVERY_MS, () =>
      asked
        .filter((machine) => !waiting.current.has(machine))
        .forEach((machine) => void again(machine)),
    );
  }, [reached, again, every]);

  return { reads, again };
};
