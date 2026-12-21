import { placeWordsOf, type Json } from "../../../protocol/src/index";
import { thrownWords as wordsOf } from "../../../world/src/index";
import { refusal, type Outcome } from "../answers";
import type { Tend } from "../tend";
import { withLeaseLock } from "./store";
import {
  isDue,
  recorded,
  sighted,
  sweepsJson,
  sweepsOf,
  watchOf,
  withWatch,
  type Sweeps,
  type Swept,
  type Watch,
} from "./sweep";

const SWEEPS = "sweeps";
const SETTLED: Outcome = { kind: "settled" };
const failedOutcome = (why: string): Outcome => ({
  kind: "failed",
  refusal: refusal("unreachable", why),
});

// One sweep claim per machine. Slow discovery happens outside the lock.
// Recheck ownership under the resource lock before destructive work.
export function orphanSweep(driver: {
  graceMs: number;
  list(tend: Tend): Promise<readonly string[]>;
  owners(tend: Tend): Promise<readonly string[]>;
  remove(tend: Tend, id: string): Promise<void>;
  listFailed(place: string, error: string): string;
  removeFailed(id: string, error: string): string;
  lock?: typeof withLeaseLock;
  read?: (kept: Json | null) => Sweeps;
  write?: (value: Sweeps) => Json;
}) {
  const { read = sweepsOf, write = sweepsJson, lock = withLeaseLock } = driver;
  const toSweep = async (tend: Tend): Promise<true | null> =>
    isDue(
      watchOf(read(await tend.store.get(SWEEPS)), tend.machine),
      tend.world.clock.now(),
    )
      ? true
      : null;

  const sweep = async (tend: Tend): Promise<Outcome> => {
    const now = tend.world.clock.now();
    const machine = tend.machine;
    const won: { unnamed: Watch["unnamed"] | null } = { unnamed: null };
    const claimed = await tend.store.update(SWEEPS, (kept) => {
      const sweeps = read(kept);
      const w = watchOf(sweeps, machine);
      won.unnamed = isDue(w, now) ? w.unnamed : null;
      return write(
        won.unnamed === null
          ? sweeps
          : withWatch(sweeps, machine, { ...w, lookedAt: now }),
      );
    });
    if (claimed.kind !== "written" || won.unnamed === null) return SETTLED;

    const listed = await driver
      .list(tend)
      .catch((error: unknown) => wordsOf(error));
    if (typeof listed === "string")
      return failedOutcome(driver.listFailed(placeWordsOf(machine), listed));
    const named = new Set(await driver.owners(tend));
    const seen = sighted(listed, named, won.unnamed, now, driver.graceMs);
    const swept: Swept[] = [];
    const failures: string[] = [];
    for (const orphanId of seen.due) {
      try {
        await lock(tend, orphanId, undefined, async () => {
          if ((await driver.owners(tend)).includes(orphanId)) return;
          await driver.remove(tend, orphanId);
          swept.push({
            id: orphanId,
            machine,
            at: now,
            unnamedFor: now - (seen.unnamed[orphanId] ?? now),
          });
        });
      } catch (error) {
        failures.push(driver.removeFailed(orphanId, wordsOf(error)));
      }
    }
    await tend.store.update(SWEEPS, (kept) =>
      write(recorded(read(kept), machine, seen.unnamed, swept)),
    );
    return failures.length === 0 ? SETTLED : failedOutcome(failures.join("; "));
  };

  return { toSweep, sweep };
}
