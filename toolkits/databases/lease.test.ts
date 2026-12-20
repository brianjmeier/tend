import { describe, expect, test } from "bun:test";

import { asJson, asked, dueToLeave, leasesOf } from "./lease";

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

test("a database lease round-trips with needs and preserves a stopped checkout when asked again", () => {
  const request = {
    tendy: "t-one",
    needs: "db",
    wanted: "digest",
    workdir: "/databases/t-one",
    at: 1,
  } as const;
  const saved = {
    ...asked(null, request),
    block: 3,
    envFile: "/app/.env",
    state: { kind: "stopped", unusedFor: 60000 },
  } as const;
  const restored = leasesOf(asJson({ "t-one": saved }))["t-one"]!;
  expect(restored).toEqual(saved);
  expect(restored).not.toHaveProperty("spec");
  expect(asked(restored, { ...request, at: 2 })).toMatchObject({
    block: 3,
    envFile: "/app/.env",
    needs: "db",
    state: { kind: "asked", since: 2 },
  });
  const unknown = leasesOf({ "t-one": { ...saved, spec: "full" } })["t-one"]!;
  expect(unknown.state.kind).toBe("failed");
  expect(unknown.block).toBe(3);
});
