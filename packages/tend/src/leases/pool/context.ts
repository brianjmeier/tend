import { type Json, type TendyId } from "../../../../protocol/src/index";
import { type Outcome } from "../../answers";
import { ToolkitId } from "../../ids";
import { getTendy, tendyAbove, treeBelow, type RosterEntry } from "../../ports";
import { type Tend } from "../../tend";
import type { DriverContext, ResourceDriver } from "../driver";
import {
  asJson,
  leaseDecoderOf,
  leasesOf,
  type Lease,
  type Leases,
} from "../lease";
import { type RoomWords } from "../room";

import { leaseStore } from "../store";

export const SETTLED: Outcome = { kind: "settled" };
export const CLOSED = "the call ended before the lease was kept";

export function poolContext<
  Spec extends Json,
  Connect extends Json,
  Built extends Json,
>(id: string, driver: ResourceDriver<Spec, Connect, Built>) {
  const { label } = driver;
  const toolkitId = ToolkitId.spelled(id);
  const MOST = `${id}.maxRunning`;
  const IDLE = `${id}.idleLimit`;
  const leaseCodec = leaseDecoderOf(
    driver.specDecoder,
    driver.connectDecoder,
    driver.builtDecoder,
  );
  const roomWords: RoomWords = {
    singular: label.singular,
    releaseTool: `${id}.release`,
    usingTool: `${id}.using`,
    releaseForTool: `${id}.releaseFor`,
  };

  const ctxOf = (tend: Tend): DriverContext => ({
    tend,
    world: tend.world,
    signal: tend.signal,
  });

  const { leasesIn, change, claimBuild, forOwner } = leaseStore<
    Leases<Spec, Connect, Built>
  >((value) => leasesOf(value, leaseCodec), asJson);
  const entryOf = (tend: Tend, tendy: string): RosterEntry | null =>
    getTendy(tend.roster(), tendy as TendyId);
  const nameIn = (tend: Tend, tendy: string): string =>
    entryOf(tend, tendy)?.name ?? tendy;
  const callerTendy = (tend: Tend): TendyId | null =>
    tend.caller.kind === "tendy" ? tend.caller.who.tendy : null;
  const ownIn = (
    tend: Tend,
    leases: Leases<Spec, Connect, Built>,
  ): Lease<Spec, Connect, Built> | null => {
    const tendy = callerTendy(tend);
    return tendy === null ? null : (leases[tendy] ?? null);
  };
  const isHome = (tend: Tend): boolean =>
    getTendy(tend.roster(), tend.caller.garden)?.parent === null;

  const releasesFor = (tend: Tend, entry: RosterEntry): boolean =>
    tend
      .startable()
      .some(
        (one) =>
          one.role === entry.role &&
          one.holds.some((call) => call === `${id}.releaseFor`),
      );

  const gardenerIn =
    (tend: Tend) =>
    (tendy: string): string | null => {
      const entry = entryOf(tend, tendy);
      const parent = entry === null ? null : tendyAbove(entry);
      const gardener = parent === null ? null : entryOf(tend, parent);
      return gardener !== null && releasesFor(tend, gardener)
        ? gardener.id
        : null;
    };

  const heldInTree = (tend: Tend): ((tendy: string) => boolean) => {
    const roster = tend.roster();
    const garden = tend.caller.garden;
    if (isHome(tend)) return () => true;
    const tree = new Set<string>([
      garden,
      ...treeBelow(roster, garden).map((entry) => entry.id),
    ]);
    return (tendy) => tree.has(tendy);
  };

  const sameReady = (
    held: Lease<Spec, Connect, Built> | null,
    seen: Lease<Spec, Connect, Built>,
  ): held is Lease<Spec, Connect, Built> =>
    held !== null &&
    held.state.kind === "ready" &&
    seen.state.kind === "ready" &&
    held.wanted === seen.wanted &&
    held.block === seen.block;

  const mailTendy = async (
    tend: Tend,
    to: string,
    body: string,
  ): Promise<Outcome> => {
    if (entryOf(tend, to) === null) return SETTLED;
    const sent = await tend.mail(to as TendyId, body);
    return sent.kind === "refused"
      ? { kind: "failed", refusal: sent.refusal }
      : SETTLED;
  };

  return {
    id,
    driver,
    label,
    toolkitId,
    MOST,
    IDLE,
    roomWords,
    ctxOf,
    leasesIn,
    claimBuild,
    forOwner,
    change,
    entryOf,
    nameIn,
    callerTendy,
    ownIn,
    isHome,
    gardenerIn,
    heldInTree,
    sameReady,
    mailTendy,
  };
}
export type PoolContext<
  Spec extends Json,
  Connect extends Json,
  Built extends Json,
> = ReturnType<typeof poolContext<Spec, Connect, Built>>;
