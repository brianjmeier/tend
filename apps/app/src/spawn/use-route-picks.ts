import { useEffect, useState } from "react";
import type { RoleId } from "../../../../packages/protocol/src/index";
import { READING, type Picks } from "../kit/route-picker";
export type ReadPicks = (role: RoleId, machine: string) => Promise<Picks>;
export const useRoutePicks = (
  read: ReadPicks,
  role: RoleId | null,
  machine: string,
): Picks => {
  const [state, set] = useState<{
    role: RoleId;
    machine: string;
    picks: Picks;
  } | null>(null);
  useEffect(() => {
    if (!role) return;
    let current = true;
    void read(role, machine).then((picks) => {
      if (current) set({ role, machine, picks });
    });
    return () => {
      current = false;
    };
  }, [role, machine, read]);
  return state && state.role === role && state.machine === machine
    ? state.picks
    : READING;
};
