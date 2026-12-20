import type { Managed } from "leasehold/managed";
import { dueToLeave, gaveUp, released } from "leasehold/managed";
import { sparedFor } from "leasehold/policy";
import type { Answer } from "../../../protocol/src/index";
import { done, refused } from "../answers";
import type { Tend } from "../tend";

// Local MCP sessions never acquire a Tendy's other tools, mail or worktree.
// The host chooses the owner, and the toolkit owns the complete durable record.
export type Guest = { readonly owner: string; readonly workspace: string };
export type GuestAction = import("leasehold/tend-protocol").Operation;

export type GuestPool = {
  readonly variants: readonly string[];
  call(tend: Tend, guest: Guest, action: GuestAction): Promise<Answer>;
  tick(
    tend: Tend,
    guest: Guest,
    watch: boolean,
  ): Promise<"active" | "finished">;
  owners(tend: Tend): Promise<string[]>;
};

type RecordOf<L> = Readonly<Record<string, L>>;
type Resource = Managed & { readonly tendy: string };

export const isGuest = (owner: string): boolean =>
  /^mcp-[a-f0-9]{24}$/.test(owner);

export function guestPool<L extends Resource>(driver: {
  variants: readonly string[];
  read(tend: Tend): Promise<RecordOf<L>>;
  change(
    tend: Tend,
    step: (leases: RecordOf<L>) => readonly [RecordOf<L>, boolean],
  ): Promise<{ kind: "written"; value: boolean } | { kind: "closed" }>;
  request(tend: Tend, guest: Guest, needs: string): Promise<Answer>;
  inspect(tend: Tend, owner: string): Promise<Answer>;
  needs(lease: L): string;
  idle(tend: Tend): number;
  build(tend: Tend, lease: L, workspace: string): Promise<unknown>;
  watch(tend: Tend, lease: L): Promise<unknown>;
  remove(tend: Tend, lease: L): Promise<unknown>;
}): GuestPool {
  return {
    variants: driver.variants,
    owners: async (tend) =>
      Object.keys(await driver.read(tend)).filter(isGuest),
    async call(tend, guest, action) {
      const { owner } = guest;
      if (action.kind === "held") return driver.inspect(tend, owner);
      const current = (await driver.read(tend))[owner];
      if (action.kind === "lease") {
        if (!driver.variants.includes(action.needs))
          return refused("invalid", "Unsupported pool variant");
        if (current && driver.needs(current) !== action.needs)
          return refused(
            "invalid",
            "Release the current lease before changing its variant.",
          );
        return driver.request(tend, guest, action.needs);
      }
      if (!current) return done("lease", { kind: "none" });
      if (action.kind === "using" && current.state.kind === "stopped")
        return driver.request(tend, guest, driver.needs(current));
      const now = tend.world.clock.now();
      const update = (one: L): L => {
        if (action.kind === "release") return released(one);
        if (one.state.kind === "leaving") return one;
        return {
          ...one,
          kept: action.kind === "keep" ? action.kept : one.kept,
          usedAt: now,
          touchedAt: now,
          asking: null,
          sparedUntil:
            one.asking === null
              ? one.sparedUntil
              : now + sparedFor(one.askedTimes, driver.idle(tend)),
        };
      };
      const updated = await driver.change(tend, (leases) => {
        const held = leases[owner];
        return held
          ? [{ ...leases, [owner]: update(held) }, true]
          : [leases, false];
      });
      if (updated.kind === "closed" || !updated.value)
        return refused("gone", "The lease is no longer held.");
      if (action.kind === "release") return done("released", true);
      return driver.inspect(tend, owner);
    },
    async tick(tend, guest, watch) {
      const one = (await driver.read(tend))[guest.owner];
      if (!one || (one.state.kind === "leaving" && gaveUp(one.state)))
        return "finished";
      if (dueToLeave(one, tend.world.clock.now()))
        await driver.remove(tend, one);
      else if (one.state.kind === "asked")
        await driver.build(tend, one, guest.workspace);
      else if (watch && one.state.kind === "ready")
        await driver.watch(tend, one);
      return "active";
    },
  };
}
