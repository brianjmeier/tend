import type {
  Json,
  SelectOption,
  TendyId,
} from "../../../../packages/protocol/src/index";
import type {
  TurnEvent,
  TurnEvents,
} from "../../../../packages/programs/src/index";
import type { World } from "../../../../packages/world/src/index";
import type { Report } from "../scope/task";

export const NEVER_RELEASED = "never";

export const RELEASE_CHOICES: readonly string[] = [
  NEVER_RELEASED,
  "5",
  "15",
  "30",
  "60",
];

export const RELEASE_OPTIONS: readonly SelectOption[] = RELEASE_CHOICES.map(
  (value) => ({
    value,
    words: value === NEVER_RELEASED ? "Never" : `After ${value} minutes idle`,
  }),
);

const MINUTE_MS = 60_000;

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
  readonly release: (tendy: TendyId) => Promise<void>;
  readonly report: Report;
};

export type Releasing = {
  follow(signal: AbortSignal): Promise<void>;
  forget(tendy: TendyId): void;
};

const STIRS: readonly TurnEvent["kind"][] = [
  "started",
  "person-said",
  "working",
  "asked",
  "model-refused",
];

const compaction = (event: TurnEvent): boolean =>
  (event.kind === "started" || event.kind === "ended") &&
  event.of === "compaction";

export const releasing = ({
  world,
  turns,
  minutesOf,
  release,
  report,
}: ReleasingOptions): Releasing => {
  const { clock } = world;
  const armed = new Map<TendyId, unknown>();
  const open = new Set<TendyId>();

  const settles = (tendy: TendyId, event: TurnEvent): boolean => {
    if (event.kind === "ended")
      return event.after === "nothing" && event.of === "work";
    if (event.kind === "background")
      return event.work === "none" && !open.has(tendy);
    return event.kind === "switched";
  };

  const stirs = (event: TurnEvent): boolean =>
    (STIRS.includes(event.kind) && !compaction(event)) ||
    (event.kind === "background" && event.work === "running");

  const clear = (tendy: TendyId): void => {
    const timer = armed.get(tendy);
    if (timer !== undefined) clock.clearTimeout(timer);
    armed.delete(tendy);
  };

  const due = (tendy: TendyId, since: number): void => {
    armed.delete(tendy);
    const minutes = minutesOf(tendy);
    if (minutes === null) return;
    const left = since + minutes * MINUTE_MS - clock.now();
    if (left > 0) return arm(tendy, since, left);
    release(tendy).catch((error: unknown) =>
      report(`releasing the idle Tendy ${tendy}`, error),
    );
  };

  const arm = (tendy: TendyId, since: number, after: number): void => {
    clear(tendy);
    armed.set(
      tendy,
      clock.setTimeout(() => due(tendy, since), after),
    );
  };

  const settled = (tendy: TendyId): void => {
    const minutes = minutesOf(tendy);
    if (minutes === null) return clear(tendy);
    arm(tendy, clock.now(), minutes * MINUTE_MS);
  };

  return {
    follow: async (signal) => {
      signal.addEventListener(
        "abort",
        () => {
          for (const tendy of [...armed.keys()]) clear(tendy);
        },
        { once: true },
      );
      for await (const { tendy, event } of turns.subscribe(signal)) {
        if (event.kind === "started") open.add(tendy);
        if (event.kind === "ended") open.delete(tendy);
        if (settles(tendy, event)) settled(tendy);
        if (stirs(event)) clear(tendy);
      }
    },
    forget: clear,
  };
};
