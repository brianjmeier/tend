import {
  getTendy,
  resourcePools,
  refusal,
  text,
  treeBelow,
  type Outcome,
  type RosterEntry,
  type Tend,
  type TendyId,
} from "tend";

import { asJson, leasesOf, type Lease, type Leases } from "../lease";
import { type Driver } from "../supabase";

export const SWEEPS = "sweeps";

export const SWEPT = "Swept";

export const DATABASES = "Databases";

export const CLI = "databases.cli";
export const MOST = "databases.maxRunning";
export const IDLE = "databases.idleLimit";
export const CHECKOUT = "databases.checkout";
export const AUTOMATIONS = "automations";
export const SETTLED: Outcome = { kind: "settled" };

export const CLOSED = "the call ended before the lease was kept";

export const { leasesIn, change, claimBuild, forOwner } =
  resourcePools.leaseStore<Leases>(leasesOf, asJson);
export const { readSetting: read, settingOf } = resourcePools;
export const driverOf = (tend: Tend): Driver => ({
  world: tend.world,
  cli: settingOf(tend, CLI, text).trim(),
  signal: tend.signal,
});

export const entryOf = (tend: Tend, tendy: string): RosterEntry | null =>
  getTendy(tend.roster(), tendy as TendyId);

export const nameIn = (tend: Tend, tendy: string): string =>
  entryOf(tend, tendy)?.name ?? tendy;

export const callerTendy = (tend: Tend): TendyId | null =>
  tend.caller.kind === "tendy" ? tend.caller.who.tendy : null;

export const ownIn = (tend: Tend, leases: Leases): Lease | null => {
  const tendy = callerTendy(tend);
  return tendy === null ? null : (leases[tendy] ?? null);
};

export const failedOutcome = (why: string): Outcome => ({
  kind: "failed",
  refusal: refusal("unreachable", why),
});

export const isHome = (tend: Tend): boolean =>
  getTendy(tend.roster(), tend.caller.garden)?.parent === null;

export const heldInTree = (tend: Tend): ((tendy: string) => boolean) => {
  const roster = tend.roster();
  const garden = tend.caller.garden;
  if (isHome(tend)) return () => true;
  const tree = new Set<string>([
    garden,
    ...treeBelow(roster, garden).map((entry) => entry.id),
  ]);
  return (tendy) => tree.has(tendy);
};

export const withProject = async <T>(
  tend: Tend,
  project: string,
  busy: T,
  act: () => Promise<T>,
) => {
  if (tend.folder.kind === "refused") throw new Error(tend.folder.why);
  return resourcePools.withLeaseLock(tend, project, busy, act);
};
