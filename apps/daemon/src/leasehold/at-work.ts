import {
  isRecord,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import type { ResourceClient } from "../../../../packages/tend/src/tend";
import {
  sleep,
  thrownWords,
  type Clock,
} from "../../../../packages/world/src/index";
import type { Report } from "../scope/task";
import { DATABASES, PAGES } from "./pools";

export const SAID_EVERY_MS = 60_000;

export type Holders = {
  /** The Tendy with this id while it lives, or null for a guest's and for one that ended. */
  readonly living: (owner: string) => TendyId | null;
  readonly atWork: (tendy: TendyId) => boolean;
  readonly asksThePerson: (tendy: TendyId) => boolean;
};

const spokenFor = async (
  client: ResourceClient,
  living: Holders["living"],
  inUse: (tendy: TendyId) => boolean,
): Promise<void> => {
  const rows = await client("held", {}, { owner: "board", summary: true });
  if (!Array.isArray(rows)) throw new Error("Expected a list of leases");
  for (const row of rows) {
    if (!isRecord(row)) continue;
    const owner = living(String(row.owner));
    if (owner === null) continue;
    // Any call that names a Tendy tells Leasehold that it lives.
    const own = await client("held", {}, { owner, summary: true });
    const lease = Array.isArray(own) ? own[0] : null;
    // "using" starts a stopped lease again, so how it stands is read right before.
    if (isRecord(lease) && lease.state === "ready" && inUse(owner))
      await client("using", { lease: String(lease.id) }, { owner });
  }
};

/**
 * Tells Leasehold which leases are in use and which Tendies still live, for as long as Tend runs.
 * It asks no garden's automations and no review: of a ready lease "using" runs nothing.
 */
export const sayWhoIsAtWork = async (
  world: { readonly clock: Clock },
  client: (toolkit: string) => ResourceClient | undefined,
  holders: Holders,
  report: Report,
  signal: AbortSignal,
): Promise<void> => {
  const failed = new Map<string, string>();
  while (!signal.aborted) {
    const pages = new Set<TendyId>();
    for (const toolkit of [...PAGES, DATABASES]) {
      const asked = client(toolkit);
      if (asked === undefined) continue;
      try {
        await spokenFor(asked, holders.living, (tendy) => {
          if (holders.atWork(tendy)) return true;
          if (toolkit === DATABASES) return pages.has(tendy);
          if (!holders.asksThePerson(tendy)) return false;
          pages.add(tendy);
          return true;
        });
        failed.delete(toolkit);
      } catch (error) {
        if (signal.aborted) return;
        const why = thrownWords(error);
        if (failed.get(toolkit) !== why)
          report(`telling Leasehold which ${toolkit} are in use`, error);
        failed.set(toolkit, why);
      }
    }
    await sleep(world.clock, SAID_EVERY_MS, signal).catch(() => undefined);
  }
};
