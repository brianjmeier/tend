import { callsOf } from "../../../../packages/tend/src/holding";
import type { CallName } from "../../../../packages/tend/src/ids";
import {
  ambiguousTendy,
  findTendy,
  getTendy,
  type Roster,
  type TendyLookup,
} from "../../../../packages/tend/src/ports";
import { toolkitsPicked, type Registry } from "../registry/index";
import type { Report } from "../scope/task";
import { restAfter, type PaceClock, type Pulse } from "../serve/pulse";

export const callsPicked = (registry: Registry): readonly CallName[] =>
  toolkitsPicked(registry).flatMap((id) => {
    const toolkit = registry.toolkit(id);
    return toolkit === null ? [] : callsOf(toolkit);
  });

type Watcher = { readonly seen: (roster: Roster) => void };

export const rosterLookup = (
  roster: () => Roster,
  ended: (ref: string) => boolean,
  changes: Pick<Pulse, "sequence" | "after">,
  clock: PaceClock,
  report: Report,
  life: AbortSignal,
): TendyLookup => {
  const watchers = new Set<Watcher>();
  const told = (watcher: Watcher, now: () => Roster): void => {
    if (!watchers.has(watcher)) return;
    try {
      watcher.seen(now());
    } catch (error) {
      watchers.delete(watcher);
      report("a roster watcher stopped", error);
    }
  };
  const following = async (): Promise<void> => {
    let at: number | null = changes.sequence();
    while (at !== null) {
      at = await changes.after(at, life);
      if (at !== null && watchers.size > 0) {
        // The snapshot already includes touches after the wakeup. Keep any
        // new touches during the read or a watcher for the next pass.
        at = changes.sequence();
        const from = clock.monotonic();
        const now = roster();
        [...watchers].forEach((watcher) => told(watcher, () => now));
        await restAfter(clock, clock.monotonic() - from, life);
      }
    }
  };
  void following().catch((error: unknown) =>
    report("the roster watchers stopped", error),
  );
  return {
    find: (ref) => findTendy(roster(), ref),
    get: (id) => getTendy(roster(), id),
    ended,
    ambiguous: (ref) => ambiguousTendy(roster(), ref),
    now: roster,
    watch: (seen, signal) => {
      const watcher: Watcher = { seen };
      watchers.add(watcher);
      told(watcher, roster);
      if (signal.aborted) watchers.delete(watcher);
      else
        signal.addEventListener("abort", () => watchers.delete(watcher), {
          once: true,
        });
    },
  };
};
