import type { Json, TendyId } from "../../../../packages/protocol/src/index";
import type {
  TurnEvent,
  TurnEvents,
} from "../../../../packages/programs/src/index";
import type { World } from "../../../../packages/world/src/index";
import {
  NEVER_RELEASED,
  RELEASE_CHOICES,
} from "../../../../packages/tend/src/leases/kinds";
import type { Report } from "../scope/task";

const MINUTE_MS = 60_000;
const REST_UNDER_PRESSURE_MS = 5 * MINUTE_MS;

export const releaseMinutes = (value: Json): number | null =>
  typeof value === "string" &&
  value !== NEVER_RELEASED &&
  RELEASE_CHOICES.includes(value)
    ? Number(value)
    : null;

export type ReleasingOptions = {
  readonly world: Pick<World, "clock">;
  readonly turns: Pick<TurnEvents, "subscribe">;
  readonly minutesOf: (tendy: TendyId) => number | null;
  readonly underMemoryPressure: () => boolean;
  readonly live: (tendy: TendyId) => boolean;
  readonly release: (tendy: TendyId) => Promise<void>;
  readonly report: Report;
};

export type Releasing = {
  follow(signal: AbortSignal): Promise<void>;
  forget(tendy: TendyId): void;
};

const STIRS: readonly TurnEvent["kind"][] = [
  "stopped",
  "person-said",
  "working",
  "asked",
  "model-refused",
];

export const releasing = ({
  world,
  turns,
  minutesOf,
  underMemoryPressure,
  live,
  release,
  report,
}: ReleasingOptions): Releasing => {
  const { clock } = world;
  const resting = new Map<
    TendyId,
    { since: number; timer: unknown; overdue: boolean }
  >();
  const open = new Set<TendyId>();
  let check: unknown = null;

  const clear = (tendy: TendyId): void => {
    const rest = resting.get(tendy);
    if (!rest) return;
    if (rest.timer !== null) clock.clearTimeout(rest.timer);
    resting.delete(tendy);
    if (resting.size === 0 && check !== null) {
      clock.clearTimeout(check);
      check = null;
    }
  };

  const forget = (tendy: TendyId): void => {
    open.delete(tendy);
    clear(tendy);
  };

  const releaseNow = (tendy: TendyId): void => {
    clear(tendy);
    release(tendy).catch((error: unknown) =>
      report(`releasing the idle Tendy ${tendy}`, error),
    );
  };

  const checkPressure = (): void => {
    check = null;
    const cutoff = clock.now() - REST_UNDER_PRESSURE_MS;
    let pressure: boolean | undefined;
    for (const [tendy, rest] of resting) {
      if (!live(tendy)) {
        forget(tendy);
        continue;
      }
      if (rest.since > cutoff || open.has(tendy)) continue;
      pressure ??= underMemoryPressure();
      if (pressure) releaseNow(tendy);
    }
    if (resting.size > 0) check = clock.setTimeout(checkPressure, MINUTE_MS);
  };

  const arm = (tendy: TendyId): void => {
    const rest = resting.get(tendy);
    if (!rest) return;
    if (!live(tendy)) return forget(tendy);
    rest.timer = null;
    rest.overdue = open.has(tendy);
    if (rest.overdue) return;
    const minutes = minutesOf(tendy);
    if (minutes === null) return;
    const left = rest.since + minutes * MINUTE_MS - clock.now();
    if (left <= 0) return releaseNow(tendy);
    rest.timer = clock.setTimeout(() => arm(tendy), left);
  };

  const settled = (tendy: TendyId): void => {
    clear(tendy);
    resting.set(tendy, { since: clock.now(), timer: null, overdue: false });
    if (check === null)
      check = clock.setTimeout(checkPressure, REST_UNDER_PRESSURE_MS);
    arm(tendy);
  };

  return {
    follow: async (signal) => {
      signal.addEventListener(
        "abort",
        () => {
          for (const tendy of resting.keys()) clear(tendy);
          open.clear();
        },
        { once: true },
      );
      for await (const { tendy, event } of turns.subscribe(signal)) {
        if (signal.aborted) break;
        if (event.kind === "started") {
          open.add(tendy);
          if (event.of === "work") clear(tendy);
        } else if (event.kind === "ended") {
          open.delete(tendy);
          if (event.after !== "nothing" || event.goesOn) clear(tendy);
          else if (event.of === "work") settled(tendy);
          else if (resting.get(tendy)?.overdue) arm(tendy);
        } else if (event.kind === "background") {
          if (event.work === "running") clear(tendy);
          else if (!open.has(tendy)) settled(tendy);
        } else if (event.kind === "switched" && !open.has(tendy)) {
          settled(tendy);
        } else if (
          STIRS.includes(event.kind) ||
          (event.kind === "compacting" && !open.has(tendy))
        ) {
          clear(tendy);
        }
      }
    },
    forget,
  };
};
