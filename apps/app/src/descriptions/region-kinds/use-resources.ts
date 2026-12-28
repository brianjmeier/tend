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
import { becomes, type Stored } from "../../stored/stored";
import type { Seen } from "../../transcript/visibility";
import type { Ask } from "../acts";
import { asked } from "../parts/reports/health";

const READ_EVERY_MS = 60_000;

const SLOW_AFTER_MS = 10_000;

// After a sleep a link can take longer than slow to come back.
const UNANSWERED_AFTER_MS = 30_000;

const ASK_AGAIN_MS = 2_000;

// How long a read has had no answer: slow is said where a list already shows, and only unanswered brings one up.
export type Late = "no" | "slow" | "unanswered";

export type MachineRead = {
  readonly heard: {
    readonly resources: MachineResources;
    readonly at: number;
  } | null;
  readonly refused: string | null;
  readonly late: Late;
};

export const UNREAD: MachineRead = { heard: null, refused: null, late: "no" };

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

const keptOf = (value: Json | null): Held => {
  const kept = decodeWith(leasesHeld, value);
  return kept.kind === "decoded" ? kept.value : NOTHING_HELD;
};

const heldAfterAll = (
  was: Held,
  reads: ReadonlyMap<string, MachineRead>,
): Held =>
  [...reads].reduce(
    (held, [machine, { heard }]) =>
      heard === null
        ? held
        : heldAfter(held, machine, heard.resources, heard.at),
    was,
  );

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
  const latest = useRef({ ask, now, seen });
  latest.current = { ask, now, seen };
  const underWay = useRef(new Map<string, symbol>());

  useEffect(() => {
    const gone = new AbortController();
    const asked = underWay.current;
    void stored.read(heldLeasesKey(garden), gone.signal).then((read) => {
      if (gone.signal.aborted || read.kind === "refused") return;
      setHeld(keptOf(read.value));
    });
    return () => {
      gone.abort();
      asked.clear();
    };
  }, [stored, garden]);

  useEffect(() => {
    if (held === null) return;
    const next = heldAfterAll(held, reads);
    if (next === held) return;
    setHeld(next);
    void stored.change(
      heldLeasesKey(garden),
      (value) => {
        const kept = heldAfterAll(keptOf(value), reads);
        return becomes(
          Object.keys(kept).length === 0 ? null : (kept as unknown as Json),
        );
      },
      "once",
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
      const lateAs = (late: Late, after: number) =>
        timers.setTimeout(
          () =>
            known((was) =>
              was.late === "unanswered" ? was : { ...was, late },
            ),
          after,
        );
      const waits = [
        lateAs("slow", SLOW_AFTER_MS),
        lateAs("unanswered", UNANSWERED_AFTER_MS),
      ];
      const until = timers.now() + UNANSWERED_AFTER_MS;
      const asking = () =>
        latest.current.ask({ kind: "readResources", machine, garden });
      // The link gives up on a read before the list may come up, so it is asked again until then.
      const goesOn = (): boolean =>
        underWay.current.get(machine) === turn &&
        latest.current.seen !== "hidden" &&
        timers.now() < until;
      let answer = await asking();
      while (answer.kind === "unanswered" && goesOn()) {
        await new Promise<void>((resume) => {
          timers.setTimeout(resume, ASK_AGAIN_MS);
        });
        if (goesOn()) answer = await asking();
      }
      waits.forEach((wait) => timers.clearTimeout(wait));
      const at = latest.current.now;
      const last = answer;
      known(({ heard, refused, late }) => {
        if (last.kind === "refused")
          return { heard, refused: last.why, late: "no" };
        if (last.kind === "unanswered")
          return {
            heard,
            refused,
            late: timers.now() < until ? late : "unanswered",
          };
        const { resources } = last;
        return {
          heard: {
            resources: { ...resources, kinds: safeKinds(resources.kinds) },
            at,
          },
          refused: null,
          late: "no",
        };
      });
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
