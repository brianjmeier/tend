import type { Arrival, Arrivals } from "../kit/offered";

export type HeldArrivals = Arrivals & {
  readonly hand: (arrival: Arrival) => void;
};

export const heldArrivals = (): HeldArrivals => {
  let held: Arrival | null = null;
  const watchers = new Set<() => void>();
  const told = (): void => watchers.forEach((watcher) => watcher());
  return {
    next: () => held,
    watch: (changed) => {
      watchers.add(changed);
      return () => {
        watchers.delete(changed);
      };
    },
    taken: (arrival) => {
      if (held !== arrival) return;
      held = null;
      told();
    },
    hand: (arrival) => {
      held = arrival;
      told();
    },
  };
};
