import { callsOf } from "../../../../packages/tend/src/holding";
import type { CallName } from "../../../../packages/tend/src/ids";
import {
  ambiguousTendy,
  findTendy,
  getTendy,
  type Roster,
  type RosterEntry,
  type TendyLookup,
} from "../../../../packages/tend/src/ports";
import { sleep } from "../../../../packages/world/src/index";
import { toolkitsPicked, type Registry } from "../registry/index";
import type { Report } from "../scope/task";
import { restOf, type PaceClock, type Pulse } from "../serve/pulse";

export const callsPicked = (registry: Registry): readonly CallName[] =>
  toolkitsPicked(registry).flatMap((id) => {
    const toolkit = registry.toolkit(id);
    return toolkit === null ? [] : callsOf(toolkit);
  });

/** Who is on the roster, and where each stands. */
export type Member = Pick<RosterEntry, "id" | "parent"> & {
  readonly machine: string;
};

const sameMembers = (
  one: readonly Member[],
  other: readonly Member[],
): boolean =>
  one.length === other.length &&
  one.every((member, at) => {
    const now = other[at]!;
    return (
      member.id === now.id &&
      member.parent === now.parent &&
      member.machine === now.machine
    );
  });

type Watcher = { readonly seen: (roster: Roster) => void };

export const rosterLookup = (
  roster: () => Roster,
  members: () => readonly Member[],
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
  // A watcher tells who ended from the roster it saw before, so whoever starts, ends or moves cuts the rest short. All else a watcher follows can wait for the next pass.
  const rested = async (
    tookMs: number,
    from: number,
    before: readonly Member[],
  ): Promise<void> => {
    const rest = restOf(tookMs);
    if (rest === 0 || life.aborted) return;
    const over = new AbortController();
    const until = AbortSignal.any([life, over.signal]);
    const slept = sleep(clock, rest, until).then(
      () => null,
      () => null,
    );
    let at: number | null = from;
    do at = await Promise.race([slept, changes.after(at, until)]);
    while (at !== null && sameMembers(before, members()));
    over.abort();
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
        const before = members();
        const now = roster();
        [...watchers].forEach((watcher) => told(watcher, () => now));
        await rested(clock.monotonic() - from, at, before);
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
