import { describe, expect, test } from "bun:test";

import type { Roster } from "../../../../packages/tend/src/ports";
import type { Report } from "../scope/task";
import { pulse } from "../serve/pulse";
import { rosterLookup } from "./ports";

const empty = (): Roster => ({ entries: [] });

const bench = (build: () => Roster) => {
  const changes = pulse();
  const life = new AbortController();
  const open = new AbortController();
  const built: Roster[] = [];
  const reports: string[] = [];
  const report: Report = (what) => {
    reports.push(what);
  };
  const roster = (): Roster => {
    const made = build();
    built.push(made);
    return made;
  };
  const lookup = rosterLookup(
    roster,
    () => false,
    changes,
    report,
    life.signal,
  );
  const changed = async (): Promise<void> => {
    const seen = changes.sequence();
    changes.touch();
    await changes.after(seen, open.signal);
  };
  return {
    lookup,
    life,
    open: open.signal,
    built,
    reports,
    changed,
    touch: changes.touch,
  };
};

describe("the roster's watchers", () => {
  test("one change builds the roster once and tells every watcher that same roster", async () => {
    const { lookup, open, built, changed } = bench(empty);
    const first: Roster[] = [];
    const second: Roster[] = [];
    lookup.watch((roster) => first.push(roster), open);
    lookup.watch((roster) => second.push(roster), open);
    expect(built).toHaveLength(2);

    await changed();

    expect(built).toHaveLength(3);
    expect(first).toEqual([built[0]!, built[2]!]);
    expect(first[1]).toBe(built[2]!);
    expect(second[1]).toBe(built[2]!);
  });

  test("a burst needs one snapshot, and a change inside a watcher still reaches the next pass", async () => {
    const { lookup, open, built, touch } = bench(empty);
    const seen: Roster[] = [];
    lookup.watch((roster) => {
      seen.push(roster);
      if (seen.length === 3) touch();
    }, open);
    for (let i = 0; i < 100; i++) touch();
    await Promise.resolve();
    await Promise.resolve();
    expect(seen).toHaveLength(2);
    touch();
    await Promise.resolve();
    await Promise.resolve();
    expect(seen).toHaveLength(4);
    expect(seen).toEqual(built);
  });

  test("a watcher that throws is reported and told no more, and the others are still told", async () => {
    const { lookup, open, reports, changed } = bench(empty);
    const broken = { told: 0 };
    const sound = { told: 0 };
    lookup.watch(() => {
      broken.told += 1;
      if (broken.told === 2) throw new Error("it broke");
    }, open);
    lookup.watch(() => {
      sound.told += 1;
    }, open);

    await changed();
    await changed();

    expect(reports).toEqual(["a roster watcher stopped"]);
    expect(broken.told).toBe(2);
    expect(sound.told).toBe(3);
  });

  test("a watcher whose signal aborted is told no more", async () => {
    const { lookup, open, changed } = bench(empty);
    const leaving = new AbortController();
    const left = { told: 0 };
    const staying = { told: 0 };
    lookup.watch(() => {
      left.told += 1;
    }, leaving.signal);
    lookup.watch(() => {
      staying.told += 1;
    }, open);

    leaving.abort();
    await changed();

    expect(left.told).toBe(1);
    expect(staying.told).toBe(2);
  });

  test("a roster that cannot be built when a watcher registers is reported and does not reach the caller", () => {
    const { lookup, open, reports } = bench(() => {
      throw new Error("no roster");
    });
    const watcher = { told: 0 };

    lookup.watch(() => {
      watcher.told += 1;
    }, open);

    expect(reports).toEqual(["a roster watcher stopped"]);
    expect(watcher.told).toBe(0);
  });

  test("a watcher that registers while the others are told gets the roster built for it, and no older one", async () => {
    const { lookup, open, built, changed } = bench(empty);
    const late: Roster[] = [];
    const early = { told: 0 };
    lookup.watch(() => {
      early.told += 1;
      if (early.told === 2) lookup.watch((roster) => late.push(roster), open);
    }, open);

    await changed();

    expect(late).toEqual([built[2]!]);
    expect(late[0]).toBe(built[2]!);

    await changed();

    expect(late).toHaveLength(2);
    expect(late[1]).toBe(built[3]!);
  });

  test("after the daemon's life ends no watcher is told and nothing is reported", async () => {
    const { lookup, life, open, built, reports, changed } = bench(empty);
    const watcher = { told: 0 };
    lookup.watch(() => {
      watcher.told += 1;
    }, open);

    life.abort();
    await changed();
    await changed();

    expect(watcher.told).toBe(1);
    expect(built).toHaveLength(1);
    expect(reports).toEqual([]);
  });
});
