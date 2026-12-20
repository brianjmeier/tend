import type {
  At,
  Automations,
  TendyId,
} from "../../../../packages/protocol/src/index";
import { sleep, type Timers } from "../../../../packages/world/src/index";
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
