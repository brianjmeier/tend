import { useEffect, useState } from "react";

import type { MachineEntry } from "../../../../packages/protocol/src/index";
import { useTimers } from "../kit/timers";

export const UNREACHABLE_AFTER_MS = 2 * 60_000;

export type MachineAway = "reconnecting" | "unreachable" | "signIn" | "stopped";

export const entryOf = (
  machines: readonly MachineEntry[],
  machine: string,
): MachineEntry | null =>
  machines.find((one) => one.machine === machine) ?? null;

export const awayOf = (
  machines: readonly MachineEntry[],
  machine: string,
  now: number,
): MachineAway | null => {
  const entry = entryOf(machines, machine);
  if (entry === null || entry.kind !== "notConnected") return null;
  const { reach } = entry;
  if (reach.kind === "signedOut") return "signIn";
  if (reach.kind === "stopped") return "stopped";
  if (reach.kind === "trying") return "reconnecting";
  return now - Date.parse(reach.since) >= UNREACHABLE_AFTER_MS
    ? "unreachable"
    : "reconnecting";
};

const crossingOf = (
  machines: readonly MachineEntry[],
  machine: string,
): number | null => {
  const entry = entryOf(machines, machine);
  return entry?.kind === "notConnected" && entry.reach.kind === "down"
    ? Date.parse(entry.reach.since) + UNREACHABLE_AFTER_MS
    : null;
};

export const useMachineAway = (
  machines: readonly MachineEntry[],
  machine: string,
): MachineAway | null => {
  const timers = useTimers();
  const [now, setNow] = useState(() => timers.now());
  const crossing = crossingOf(machines, machine);
  useEffect(() => {
    const at = timers.now();
    setNow(at);
    if (crossing === null || crossing <= at) return;
    const armed = timers.setTimeout(() => setNow(timers.now()), crossing - at);
    return () => timers.clearTimeout(armed);
  }, [timers, crossing]);
  return awayOf(machines, machine, now);
};
