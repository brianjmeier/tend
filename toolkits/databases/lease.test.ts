import { describe, expect, test } from "bun:test";

import { asked, dueToLeave, leasesOf } from "./lease";

describe("a leaving lease kept by a build from before removals were counted", () => {
  test("is read as never tried, so its removal is due at once", () => {
    const kept = {
      tendy: "t-1",
      needs: "db",
      wanted: "d1",
      built: null,
      block: 0,
      workdir: "/databases/t-1",
      envFile: null,
      usedAt: 0,
      touchedAt: 0,
      kept: false,
      asking: null,
      askedTimes: 0,
      sparedUntil: 0,
      state: { kind: "leaving" },
    };
    const lease = leasesOf({ "t-1": kept })["t-1"]!;
    expect([lease.state, dueToLeave(lease, 0)]).toEqual([
      { kind: "leaving", tried: 0, nextAt: 0, why: null },
      true,
    ]);
  });
});

test("a confirmed shutdown can resume a pre-upgrade volume, while a failed migration cannot", () => {
  const ask = {
    tendy: "t-1",
    needs: "db",
    wanted: "d1",
    workdir: "/databases/t-1",
    at: 1,
  } as const;
  const built = { digest: "d1", needs: "db", seeded: ["seed"] };
  const retry = (
    state: { kind: string; why: string; resume?: boolean },
    block: number | null = 0,
  ) => {
    const kept = {
      tendy: "t-1",
      needs: "db",
      wanted: "d1",
      built,
      block,
      workdir: ask.workdir,
      envFile: null,
      usedAt: 0,
      kept: false,
      state,
    };
    return asked(leasesOf({ "t-1": kept })["t-1"]!, ask).built;
  };
  expect(
    retry({ kind: "failed", why: "no container", resume: true })?.seeded,
  ).toEqual(["seed"]);
  expect(retry({ kind: "failed", why: "no longer serving" })?.seeded).toEqual([
    "seed",
  ]);
  expect(retry({ kind: "failed", why: "migration failed" }, null)).toBeNull();
  expect(
    retry({ kind: "failed", why: "migration failed", resume: false }),
  ).toBeNull();
});
