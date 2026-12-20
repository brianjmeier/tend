import type { Clock } from "./index";

export type ManualClock = Clock & {
  advance(ms: number): void;
  hold(ms: number): void;
  stepWall(ms: number): void;
  zoneTo(zone: string): void;
  pending(): number[];
};

type Armed = {
  readonly at: number;
  readonly order: number;
  readonly fire: () => void;
};

export const delayOf = (ms: number): number =>
  Number.isFinite(ms) && ms > 0 ? ms : 0;

export const manualClock = (startsAt: number): ManualClock => {
  let now = startsAt;
  let wall = 0;
  let order = 0;
  let zone = "UTC";
  const armed = new Map<number, Armed>();
  const earliest = (): Armed | null => {
    let found: Armed | null = null;
    for (const entry of armed.values()) {
      if (
        found === null ||
        entry.at < found.at ||
        (entry.at === found.at && entry.order < found.order)
      )
        found = entry;
    }
    return found;
  };
  return {
    now: () => now + wall,
    monotonic: () => now - startsAt,
    zone: () => zone,
    setTimeout: (callback, delayMs) => {
      order += 1;
      armed.set(order, { at: now + delayOf(delayMs), order, fire: callback });
      return order;
    },
    clearTimeout: (handle) => {
      if (typeof handle === "number") armed.delete(handle);
    },
    advance: (ms) => {
      const target = now + delayOf(ms);
      let due = earliest();
      while (due !== null && due.at <= target) {
        armed.delete(due.order);
        now = Math.max(now, due.at);
        due.fire();
        due = earliest();
      }
      now = target;
    },
    hold: (ms) => {
      now += delayOf(ms);
    },
    stepWall: (ms) => {
      wall += ms;
    },
    zoneTo: (to) => {
      zone = to;
    },
    pending: () =>
      [...armed.values()].map((entry) => entry.at - now).sort((a, b) => a - b),
  };
};
