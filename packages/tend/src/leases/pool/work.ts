import { whole, type Json } from "../../../../protocol/src/index";
import { thrownWords as wordsOf } from "../../../../world/src/index";
import { type Outcome } from "../../answers";
import { type Tend } from "../../tend";
import { type Ending } from "../../toolkit";
import {
  claimedToLeave,
  dueToLeave,
  freeBlock,
  hasRoom,
  isWaiting,
  released,
  unremoved,
  withLease,
  withoutLease,
  type Lease,
} from "../lease";

import { settingOf, withLeaseLock } from "../store";
import { type PoolContext, SETTLED } from "./context";

const PORT_TRIES = 3;

export function leaseWork<
  Spec extends Json,
  Connect extends Json,
  Built extends Json,
>(context: PoolContext<Spec, Connect, Built>) {
  const {
    id,
    driver,
    label,
    MOST,
    ctxOf,
    leasesIn,
    claimBuild,
    change,
    callerTendy,
    ownIn,
    mailTendy,
  } = context;
  const removeNow = async (
    tend: Tend,
    tendy: string,
  ): Promise<"removed" | "left-alone" | "unremoved"> => {
    const current = (await leasesIn(tend))[tendy] ?? null;
    if (current === null || current.state.kind !== "leaving")
      return "left-alone";
    return withLeaseLock(
      tend,
      driver.ownerKeyOf(current),
      "left-alone",
      async () => {
        const now = tend.world.clock.now();
        const claim = await change<Lease<Spec, Connect, Built> | null>(
          tend,
          (leases) => {
            const one = leases[tendy] ?? null;
            const claimed = one === null ? null : claimedToLeave(one, now);
            return claimed === null
              ? [leases, null]
              : [withLease(leases, tendy, claimed), claimed];
          },
        );
        if (claim.kind !== "written" || claim.value === null)
          return "left-alone";
        const target = claim.value;
        try {
          await driver.remove(ctxOf(tend), target);
          await change(tend, (leases) => [withoutLease(leases, tendy), null]);
          return "removed";
        } catch (error) {
          const failed = unremoved(
            target,
            tend.world.clock.now(),
            wordsOf(error),
          );
          if (failed !== null)
            await change(tend, (leases) => [
              withLease(leases, tendy, failed.lease),
              null,
            ]);
          return "unremoved";
        }
      },
    );
  };

  const toBuild = async (
    tend: Tend,
  ): Promise<Lease<Spec, Connect, Built> | null> => {
    const leases = await leasesIn(tend);
    const own = ownIn(tend, leases);
    const now = tend.world.clock.now();
    if (own !== null && (own.state.kind === "asked" || dueToLeave(own, now)))
      return own;
    const living = new Set<string>(
      tend.roster().entries.map((entry) => entry.id),
    );
    return (
      Object.values(leases).find(
        (one) => dueToLeave(one, now) && !living.has(one.tendy),
      ) ?? null
    );
  };

  const build = async (
    tend: Tend,
    seen: Lease<Spec, Connect, Built>,
  ): Promise<Outcome> => {
    // Claim only after acquiring the lock. A busy owner must remain queued.
    const owner = driver.ownerKeyOf(seen);
    return withLeaseLock(tend, owner, SETTLED, async () => {
      const now = tend.world.clock.now();
      const most = settingOf(tend, MOST, whole);
      const ctx = ctxOf(tend);

      const claimed = tend.store.pool
        ? {
            kind: "written" as const,
            value:
              (await claimBuild(tend, seen.tendy, most, driver.blocks))?.[
                seen.tendy
              ] ?? null,
          }
        : await change<Lease<Spec, Connect, Built> | null>(tend, (leases) => {
            const one = leases[seen.tendy] ?? null;
            if (
              one === null ||
              !isWaiting(one) ||
              driver.ownerKeyOf(one) !== owner
            )
              return [leases, null];
            if (!hasRoom(leases, one, most, now)) {
              // Refresh lookedAt heartbeat so this waiter keeps its FIFO queue position.
              return [
                withLease(leases, one.tendy, {
                  ...one,
                  state: { ...one.state, lookedAt: now },
                }),
                null,
              ];
            }
            const building: Lease<Spec, Connect, Built> = {
              ...one,
              state: {
                kind: "asked",
                building: true,
                since: one.state.since,
                lookedAt: now,
                toldStuck: false,
              },
            };
            return [withLease(leases, one.tendy, building), building];
          });
      if (claimed.kind !== "written" || claimed.value === null) return SETTLED;

      const target = claimed.value;
      // Tear down any prior built instance before rebuilding on spec/wanted change.
      if (target.built !== null) {
        await driver.remove(ctx, target).catch(() => undefined);
      }

      const tried: number[] = [];
      let outcome:
        | {
            readonly kind: "ready";
            readonly connect: Connect;
            readonly built: Built;
            readonly block: number;
            readonly envFile: string | null;
          }
        | {
            readonly kind: "failed";
            readonly why: string;
            readonly resume: boolean;
          } = {
        kind: "failed",
        why: `no free port block for ${label.singular}`,
        resume: false,
      };

      for (let attempt = 0; attempt < PORT_TRIES; attempt += 1) {
        // Reserve before launching. Independent MCP clients and Tendy listeners
        // can build concurrently and must never attach to the same CDP port.
        const reserved = await change<number | null>(tend, (leases) => {
          const one = leases[target.tendy];
          if (!one || one.state.kind !== "asked" || !one.state.building)
            return [leases, null];
          const block =
            one.block !== null && !tried.includes(one.block)
              ? one.block
              : freeBlock(leases, target.tendy, driver.blocks, tried);
          return block === null
            ? [leases, null]
            : [withLease(leases, target.tendy, { ...one, block }), block];
        });
        if (reserved.kind === "closed") return SETTLED;
        const block = reserved.value;
        if (block === null) {
          outcome = {
            kind: "failed",
            why: `every ${label.singular} port block on this machine is in use`,
            resume: false,
          };
          break;
        }
        tried.push(block);
        try {
          const up = await driver.bringUp(ctx, target, block);
          if (up.kind === "ready") {
            outcome = {
              kind: "ready",
              connect: up.connect,
              built: up.built,
              block,
              envFile: up.envFile,
            };
            break;
          }
          if (up.kind === "port-busy") continue;
          outcome = { kind: "failed", why: up.why, resume: up.resume };
          break;
        } catch (error) {
          outcome = { kind: "failed", why: wordsOf(error), resume: false };
          break;
        }
      }

      const doneAt = tend.world.clock.now();
      const finalOutcome = outcome;
      let discardedBuilt: Built | null = null;
      const updated = await change<Lease<Spec, Connect, Built> | null>(
        tend,
        (leases) => {
          const current = leases[target.tendy] ?? null;
          if (current === null || current.state.kind === "leaving") {
            if (finalOutcome.kind === "ready")
              discardedBuilt = finalOutcome.built;
            return [leases, null];
          }
          const next: Lease<Spec, Connect, Built> =
            finalOutcome.kind === "ready"
              ? {
                  ...current,
                  built: finalOutcome.built,
                  block: finalOutcome.block,
                  envFile: finalOutcome.envFile,
                  usedAt: doneAt,
                  touchedAt: doneAt,
                  state: {
                    kind: "ready",
                    connect: finalOutcome.connect,
                    counted: null,
                  },
                }
              : {
                  ...current,
                  block: finalOutcome.resume ? current.block : null,
                  state: {
                    kind: "failed",
                    why: finalOutcome.why,
                    resume: finalOutcome.resume,
                  },
                };
          return [withLease(leases, target.tendy, next), next];
        },
      );

      if (discardedBuilt !== null) {
        await driver
          .remove(ctx, { ...target, built: discardedBuilt })
          .catch(() => undefined);
        return SETTLED;
      }

      if (updated.kind === "written" && updated.value !== null) {
        const lease = updated.value;
        if (finalOutcome.kind === "ready") {
          const body = driver.readyWords
            ? driver.readyWords(lease, finalOutcome.connect)
            : `Your ${label.singular} (${driver.describeSpec(lease.spec)}) is ready: ${JSON.stringify(finalOutcome.connect)}. Give it back with ${id}.release when you are done.`;
          return mailTendy(tend, target.tendy, body);
        }
        return mailTendy(
          tend,
          target.tendy,
          `Your ${label.singular} could not be started: ${finalOutcome.why}`,
        );
      }
      return SETTLED;
    });
  };

  const work = async (
    tend: Tend,
    seen: Lease<Spec, Connect, Built>,
  ): Promise<Outcome> => {
    const current = (await leasesIn(tend))[seen.tendy] ?? null;
    if (current === null) return SETTLED;
    if (current.state.kind === "leaving") {
      await removeNow(tend, current.tendy);
      return SETTLED;
    }
    if (current.state.kind === "asked" && current.tendy === callerTendy(tend)) {
      return build(tend, current);
    }
    return SETTLED;
  };

  const ended = async (tend: Tend, { tendy }: Ending): Promise<void> => {
    const marked = await change(
      tend,
      (leases) => {
        const own = leases[tendy] ?? null;
        return own === null
          ? [leases, false]
          : [withLease(leases, tendy, released(own)), true];
      },
      { name: "release", owner: tendy },
    );
    if (marked.kind === "written" && marked.value) {
      await removeNow(tend, tendy);
    }
  };

  return { toBuild, work, build, removeNow, ended };
}
