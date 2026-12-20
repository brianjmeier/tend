import { atRest, leasehold, whole, type Outcome, type Tend } from "tend";

import { withLease, type Lease } from "../lease";
import { activity, projectOf, serving, stopKeeping } from "../supabase";

import {
  IDLE,
  SETTLED,
  leasesIn,
  change,
  settingOf,
  driverOf,
  entryOf,
  ownIn,
  withProject,
} from "./context";

export const toWatch = async (tend: Tend): Promise<Lease | null> => {
  const own = ownIn(tend, await leasesIn(tend));
  return own !== null && own.state.kind === "ready" ? own : null;
};

export const confirmedDown = (
  read: Awaited<ReturnType<typeof activity>>,
): boolean =>
  typeof read === "string" &&
  /no (such )?container|container .*not running/i.test(read);

export const sameReady = (held: Lease | null, seen: Lease): held is Lease =>
  held !== null &&
  held.state.kind === "ready" &&
  held.built !== null &&
  seen.built !== null &&
  held.built.login === seen.built.login &&
  held.built.needs === seen.built.needs &&
  held.built.digest === seen.built.digest &&
  held.block === seen.block;

export const watch = (tend: Tend, seen: Lease): Promise<Outcome> =>
  withProject<Outcome>(tend, projectOf(seen.tendy), SETTLED, () =>
    watchReady(tend, seen),
  );

const restsNow = (tend: Tend, tendy: string): boolean => {
  const entry = entryOf(tend, tendy);
  return entry === null ? leasehold.isGuest(tendy) : atRest(entry.state);
};

const watchReady = async (tend: Tend, seen: Lease): Promise<Outcome> => {
  if (
    seen.state.kind !== "ready" ||
    !sameReady((await leasesIn(tend))[seen.tendy] ?? null, seen)
  )
    return SETTLED;
  const driver = driverOf(tend);
  const counted = seen.state.counted;
  const resting = restsNow(tend, seen.tendy);
  const read = await activity(
    driver,
    projectOf(seen.tendy),
    seen.state.connect,
  );
  const live = await serving(driver, projectOf(seen.tendy), seen.state.connect);
  if (live.kind === "unknown") return SETTLED;
  if (live.kind === "missing") {
    if (!confirmedDown(read)) return SETTLED;
    await change(tend, (leases) => {
      const held = leases[seen.tendy] ?? null;
      if (!sameReady(held, seen) || held.usedAt !== seen.usedAt)
        return [leases, null];
      return [
        withLease(leases, seen.tendy, {
          ...held,
          state: { kind: "failed", why: live.why, resume: true },
        }),
        null,
      ];
    });
    return SETTLED;
  }
  const now = tend.world.clock.now();
  const touched =
    typeof read !== "string" &&
    (read.connections > 0 ||
      (counted !== null && read.transactions !== counted));
  const used = typeof read === "string" || touched || !resting;
  const nowCounted = typeof read === "string" ? counted : read.transactions;
  const usedAt = used ? now : seen.usedAt;
  const touchedAt = touched ? now : seen.touchedAt;
  if (
    leasehold.idleAction(
      "stop",
      seen.kept,
      now - usedAt,
      settingOf(tend, IDLE, whole),
    ) === "stop"
  ) {
    const current = (await leasesIn(tend))[seen.tendy] ?? null;
    if (
      !sameReady(current, seen) ||
      current.kept ||
      current.usedAt !== seen.usedAt ||
      !restsNow(tend, seen.tendy)
    )
      return SETTLED;
    await stopKeeping(driver, seen.workdir);
    await change(tend, (leases) => {
      const held = leases[seen.tendy] ?? null;
      return [
        sameReady(held, seen)
          ? withLease(leases, seen.tendy, {
              ...held,
              state: { kind: "stopped", unusedFor: now - usedAt },
            })
          : leases,
        null,
      ];
    });
    return SETTLED;
  }
  await change(tend, (leases) => {
    const held = leases[seen.tendy] ?? null;
    if (!sameReady(held, seen) || held.state.kind !== "ready")
      return [leases, null];
    return [
      withLease(leases, seen.tendy, {
        ...held,
        usedAt: Math.max(held.usedAt, usedAt),
        touchedAt: Math.max(held.touchedAt, touchedAt),
        state: { ...held.state, counted: nowCounted },
      }),
      null,
    ];
  });
  return SETTLED;
};
