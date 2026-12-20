import { describe, expect, test } from "bun:test";

import type { Lease, Leases, State } from "./lease";
import { askedOfThePerson, ANSWER_WITHIN_MS, stepFor } from "./room";

const NOW = 3_600_000;

const leaseOf = (tendy: string, state: State): Lease => ({
  tendy,
  needs: "db",
  wanted: "digest",
  built: null,
  block: null,
  workdir: `/databases/${tendy}`,
  envFile: null,
  usedAt: 0,
  touchedAt: 0,
  kept: false,
  asking: null,
  askedTimes: 0,
  sparedUntil: 0,
  state,
});

const waiting: State = {
  kind: "asked",
  building: false,
  since: 0,
  lookedAt: NOW,
  toldStuck: false,
};

const building: State = {
  kind: "asked",
  building: true,
  since: 0,
  lookedAt: NOW,
  toldStuck: false,
};

const ready: State = {
  kind: "ready",
  connect: { needs: "db", dbUrl: "postgresql://x" },
  counted: null,
};

const leasesOf = (...leases: readonly Lease[]): Leases =>
  Object.fromEntries(leases.map((one) => [one.tendy, one]));

const noGardener = (): string | null => null;

describe("what the first waiter does next", () => {
  test("while a holder is still being built it waits, and does not ask the person", () => {
    const waiter = leaseOf("t-waiter", waiting);
    expect(
      stepFor(
        leasesOf(waiter, leaseOf("t-holder", building)),
        waiter,
        NOW,
        noGardener,
      ),
    ).toEqual({ kind: "wait" });
  });

  test("with only kept holders it asks the person, once", () => {
    const waiter = leaseOf("t-waiter", waiting);
    const kept = { ...leaseOf("t-holder", ready), kept: true };
    const told = leaseOf("t-waiter", { ...waiting, toldStuck: true } as State);
    expect([
      stepFor(leasesOf(waiter, kept), waiter, NOW, noGardener),
      stepFor(leasesOf(told, kept), told, NOW, noGardener),
    ]).toEqual([{ kind: "stuck" }, { kind: "wait" }]);
  });

  test("an ask made for a waiter that no longer waits is no ask: the holder is asked afresh", () => {
    const waiter = leaseOf("t-waiter", waiting);
    const holder = {
      ...leaseOf("t-holder", ready),
      asking: { who: "holder" as const, for: "t-served", at: 0 },
    };
    const served = leaseOf("t-served", ready);
    const step = stepFor(
      leasesOf(waiter, holder, { ...served, touchedAt: NOW }),
      waiter,
      NOW,
      noGardener,
    );
    expect(step.kind === "ask-holder" ? step.holder.tendy : step.kind).toBe(
      "t-holder",
    );
  });

  test("a question to the person holds nothing back: a holder whose spare ran out is asked by mail, and an old one is never carried to a Gardener", () => {
    const waiter = leaseOf("t-waiter", {
      ...waiting,
      toldStuck: true,
    } as State);
    const holder = {
      ...leaseOf("t-holder", ready),
      asking: { who: "person" as const, for: "t-waiter", at: 0 },
    };
    const step = stepFor(
      leasesOf(waiter, holder),
      waiter,
      ANSWER_WITHIN_MS * 2,
      () => "t-gardener",
    );
    expect(step.kind === "ask-holder" ? step.holder.tendy : step.kind).toBe(
      "t-holder",
    );
  });
});

describe("what the person is asked", () => {
  const asked = (tendy: string) => ({
    ...leaseOf(tendy, ready),
    asking: { who: "person" as const, for: "t-waiter", at: 0 },
  });

  test("is each holder asked of the person for this waiter, in one steady order, while the waiter is stuck", () => {
    const waiter = leaseOf("t-waiter", {
      ...waiting,
      toldStuck: true,
    } as State);
    const quiet = { ...asked("t-b"), touchedAt: 0 };
    const busy = { ...asked("t-a"), touchedAt: NOW };
    expect(
      askedOfThePerson(leasesOf(waiter, quiet, busy), waiter).map(
        (one) => one.tendy,
      ),
    ).toEqual(["t-a", "t-b"]);
  });

  test("is nothing once the waiter asks afresh, until its holders are asked again", () => {
    const waiter = leaseOf("t-waiter", waiting);
    expect(askedOfThePerson(leasesOf(waiter, asked("t-a")), waiter)).toEqual(
      [],
    );
  });
});
