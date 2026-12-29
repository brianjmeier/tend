import { useEffect, useState } from "react";

import type { RoleId } from "../../../../packages/protocol/src/index";
import type { Picks, RouteChoice } from "../kit/route-picker";

export type ReadPicks = (role: RoleId, machine: string) => Promise<Picks>;

const READING: Picks = { kind: "reading" };

const kept = (was: RouteChoice | null, picks: Picks): RouteChoice | null => {
  if (picks.kind !== "read") return null;
  const on = picks.pickable.entries.filter((entry) => entry.on);
  if (
    was !== null &&
    was.kind === "picked" &&
    on.some((entry) => entry.name === was.picked.program)
  )
    return was;
  return picks.pickable.ladders.length > 0 ||
    (picks.options?.providers && !picks.options.providers.legacy)
    ? { kind: "garden" }
    : null;
};

export type RoutePicks = {
  readonly picks: Picks;
  readonly choice: RouteChoice | null;
  readonly choose: (choice: RouteChoice | null) => void;
};

export const useRoutePicks = (
  readPicks: ReadPicks,
  asking: RoleId | null,
  on: string,
  first: RouteChoice | null,
): RoutePicks => {
  const [picks, setPicks] = useState<Picks>(READING);
  const [choice, setChoice] = useState<RouteChoice | null>(first);
  useEffect(() => {
    if (asking === null) return;
    let current = true;
    setPicks(READING);
    void readPicks(asking, on).then((read) => {
      if (!current) return;
      setPicks(read);
      setChoice((was) => kept(was, read));
    });
    return () => {
      current = false;
    };
  }, [asking, on, readPicks]);
  return { picks, choice, choose: setChoice };
};
