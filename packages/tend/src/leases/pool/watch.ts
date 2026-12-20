import { idleAction } from "leasehold/policy";
import { atRest, whole, type Json } from "../../../../protocol/src/index";
import { type Outcome } from "../../answers";
import { type Tend } from "../../tend";
import { released, withLease, type Lease } from "../lease";

import { settingOf, withLeaseLock } from "../store";
import { type PoolContext, SETTLED } from "./context";

export function watchLeases<
  Spec extends Json,
  Connect extends Json,
  Built extends Json,
>(context: PoolContext<Spec, Connect, Built>) {
  const {
    id,
    driver,
    label,
    IDLE,
    ctxOf,
    leasesIn,
    change,
    entryOf,
    ownIn,
    sameReady,
    mailTendy,
  } = context;
  const toWatch = async (
    tend: Tend,
  ): Promise<Lease<Spec, Connect, Built> | null> => {
    const own = ownIn(tend, await leasesIn(tend));
    return own !== null && own.state.kind === "ready" ? own : null;
  };

  const restsNow = (tend: Tend, tendy: string): boolean => {
    const entry = entryOf(tend, tendy);
    return entry === null || atRest(entry.state);
  };

  const watch = async (
    tend: Tend,
    seen: Lease<Spec, Connect, Built>,
  ): Promise<Outcome> => {
    if (seen.state.kind !== "ready") return SETTLED;
    return withLeaseLock(tend, driver.ownerKeyOf(seen), SETTLED, async () => {
      const latest = (await leasesIn(tend))[seen.tendy] ?? null;
      if (!sameReady(latest, seen) || latest.state.kind !== "ready")
        return SETTLED;
      const ctx = ctxOf(tend);
      const idleLimit = settingOf(tend, IDLE, whole);
      const maxMemory = driver.maxMemoryBytes?.(ctx) ?? null;

      // 1. Live serving check
      const live = await driver
        .verify(ctx, latest, latest.state.connect)
        .catch(() => ({ kind: "unknown" as const, why: "probe failed" }));
      if (live.kind === "missing") {
        await driver.remove(ctx, latest).catch(() => undefined);
        await change(tend, (all) => {
          const cur = all[latest.tendy] ?? null;
          if (!sameReady(cur, latest) || cur.usedAt !== latest.usedAt)
            return [all, null];
          return [
            withLease(all, latest.tendy, {
              ...cur,
              state: { kind: "failed", why: live.why, resume: false },
            }),
            null,
          ];
        });
        return SETTLED;
      }
      if (live.kind === "unknown") return SETTLED;

      // 2. Activity & memory probe
      const now = tend.world.clock.now();
      const probed = await driver
        .probe(ctx, latest, latest.state.connect)
        .catch(() => ({ activeCount: null, rssBytes: null }));

      if (
        maxMemory !== null &&
        probed.rssBytes !== null &&
        probed.rssBytes > maxMemory
      ) {
        await driver.remove(ctx, latest).catch(() => undefined);
        const mb = Math.round(probed.rssBytes / (1024 * 1024));
        const capMb = Math.round(maxMemory / (1024 * 1024));
        const why = `exceeded the ${capMb} MB memory limit (${mb} MB) and was stopped to protect this machine; ask again with ${id}.lease for a fresh one`;
        await change(tend, (all) => {
          const cur = all[latest.tendy] ?? null;
          if (!sameReady(cur, latest)) return [all, null];
          return [
            withLease(all, latest.tendy, {
              ...cur,
              state: { kind: "failed", why, resume: false },
            }),
            null,
          ];
        });
        return mailTendy(tend, latest.tendy, `Your ${label.singular} ${why}.`);
      }

      // 3. Idle reclamation
      const resting = restsNow(tend, latest.tendy);
      const countChanged =
        probed.activeCount !== null &&
        latest.state.counted !== null &&
        probed.activeCount !== latest.state.counted;
      const usedAt = !resting || countChanged ? now : latest.usedAt;
      const touchedAt = countChanged ? now : latest.touchedAt;
      const unusedFor = now - usedAt;

      const action = idleAction(
        driver.idlePolicy,
        latest.kept,
        unusedFor,
        idleLimit,
      );
      if (resting && action !== null) {
        if (action === "stop" && driver.takeDown) {
          await driver.takeDown(ctx, latest).catch(() => undefined);
          await change(tend, (all) => {
            const cur = all[latest.tendy] ?? null;
            if (!sameReady(cur, latest) || cur.kept) return [all, null];
            return [
              withLease(all, latest.tendy, {
                ...cur,
                state: { kind: "stopped", unusedFor },
              }),
              null,
            ];
          });
        } else {
          await change(tend, (all) => {
            const cur = all[latest.tendy] ?? null;
            if (!sameReady(cur, latest) || cur.kept) return [all, null];
            return [withLease(all, latest.tendy, released(cur)), null];
          });
        }
        return SETTLED;
      }

      if (
        usedAt !== latest.usedAt ||
        touchedAt !== latest.touchedAt ||
        probed.activeCount !== latest.state.counted
      ) {
        await change(tend, (all) => {
          const cur = all[latest.tendy] ?? null;
          if (!sameReady(cur, latest) || cur.state.kind !== "ready")
            return [all, null];
          return [
            withLease(all, latest.tendy, {
              ...cur,
              usedAt: Math.max(cur.usedAt, usedAt),
              touchedAt: Math.max(cur.touchedAt, touchedAt),
              state: { ...cur.state, counted: probed.activeCount },
            }),
            null,
          ];
        });
      }
      return SETTLED;
    });
  };

  return { toWatch, watch };
}
