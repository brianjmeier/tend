import type {
  At,
  Automations,
  TendyId,
} from "../../../../packages/protocol/src/index";
import {
  sleep,
  type MachineId,
  type Timers,
} from "../../../../packages/world/src/index";
import { LISTED_WAIT_MS } from "../machines/listings";
import type { Report } from "../scope/task";

export type Cut = {
  readonly tendy: TendyId;
  readonly name: string;
  readonly since: At;
};

export type Revived =
  | { readonly kind: "revived" }
  | { readonly kind: "untouched" }
  | { readonly kind: "refused"; readonly why: string };

export type Reviving = {
  cut(): readonly Cut[];
  revive(tendy: TendyId): Promise<Revived>;
};

export const REVIVE_SPACING_MS = 2_000;

export const CHOICE_WAIT_MS = 60_000;

// Reads the machine that keeps the choice, and says whether it answered within LISTED_WAIT_MS.
export type ReadAfter = (
  machine: MachineId,
  signal: AbortSignal,
) => Promise<boolean>;

const byStart = (cuts: readonly Cut[]): readonly Cut[] =>
  [...cuts].sort((one, other) => one.since.localeCompare(other.since));

export const reviveCut = async (
  reviving: Reviving,
  automations: (tendy: TendyId) => Automations,
  timers: Timers,
  report: Report,
  signal: AbortSignal,
): Promise<void> => {
  const inFlight: Promise<void>[] = [];
  for (const one of byStart(
    reviving.cut().filter((cut) => automations(cut.tendy) === "on"),
  )) {
    if (signal.aborted) break;
    const up = reviving.revive(one.tendy).then(
      (revived) => {
        if (revived.kind === "refused" && !signal.aborted)
          report(
            `${one.name} was not revived after the restart`,
            new Error(revived.why),
          );
      },
      (error: unknown) =>
        report(`${one.name} was not revived after the restart`, error),
    );
    inFlight.push(up);
    const step = new AbortController();
    await Promise.race([
      up,
      sleep(
        timers,
        REVIVE_SPACING_MS,
        AbortSignal.any([signal, step.signal]),
      ).catch(() => undefined),
    ]);
    step.abort();
  }
  await Promise.all(inFlight);
};

// A choice kept on another machine may have changed while this one was off, so a turn that hangs on it waits until that machine is read. One that stays silent for a minute leaves the last choice heard.
export const reviveHeard = async (
  reviving: Reviving,
  keptOn: (tendy: TendyId) => MachineId | null,
  readAfter: ReadAfter,
  revive: (reviving: Reviving) => Promise<void>,
  signal: AbortSignal,
): Promise<void> => {
  const cuts = reviving.cut();
  const on = new Map(cuts.map((one) => [one, keptOn(one.tendy)]));
  const only = (machine: MachineId | null): Reviving => ({
    ...reviving,
    cut: () =>
      reviving
        .cut()
        .filter((now) =>
          cuts.some(
            (was) =>
              was.tendy === now.tendy &&
              was.since === now.since &&
              on.get(was) === machine,
          ),
        ),
  });
  await Promise.all(
    [...new Set(on.values())].map(async (machine) => {
      for (
        let waited = 0;
        machine !== null && waited < CHOICE_WAIT_MS && !signal.aborted;
        waited += LISTED_WAIT_MS
      )
        if (await readAfter(machine, signal)) break;
      if (!signal.aborted) await revive(only(machine));
    }),
  );
};
