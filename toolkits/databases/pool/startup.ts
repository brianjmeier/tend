import { thrownWords as wordsOf, type Tend } from "tend";

import {
  freeBlock,
  roomOf,
  sameBuild,
  withLease,
  type Built,
  type Lease,
  type Leases,
} from "../lease";
import {
  belongsTo,
  bringUp,
  heldBlocks,
  prepare,
  projectOf,
  reblock,
  takeDown,
  type Driver,
  type Up,
} from "../supabase";

import { CLOSED, change, entryOf } from "./context";

const PORT_TRIES = 3;

export type Claimed = {
  readonly lease: Lease;
  readonly block: number;
  readonly built: Built;
  readonly reuse: boolean;
};

export const claim =
  (tendy: string, most: number, at: number) =>
  (leases: Leases): readonly [Leases, Claimed | null] => {
    const now = leases[tendy] ?? null;
    if (now === null || now.state.kind !== "asked") return [leases, null];
    if (roomOf(leases, now, most, at).standing.kind === "waits")
      return [
        withLease(leases, tendy, {
          ...now,
          state: { ...now.state, lookedAt: at },
        }),
        null,
      ];
    const block = now.block ?? freeBlock(leases, tendy, []);
    if (block === null) return [leases, null];
    const next: Lease = {
      ...now,
      block,
      state: { ...now.state, building: true },
    };
    return [withLease(leases, tendy, next), claimedBuild(next, block)];
  };

export const claimedBuild = (now: Lease, block: number): Claimed => {
  const built: Built =
    now.built !== null && sameBuild(now.built, now)
      ? now.built
      : {
          admission: null,
          apiSeed: null,
          login: null,
          digest: now.wanted,
          needs: now.needs,
          seeded: null,
        };

  return {
    lease: now,
    block,
    built,
    reuse: now.built !== null && sameBuild(now.built, now),
  };
};

const moveBlock =
  (tendy: string, tried: readonly number[]) =>
  (leases: Leases): readonly [Leases, number | null] => {
    const now = leases[tendy] ?? null;
    const block = freeBlock(leases, tendy, tried);
    if (now === null || block === null) return [leases, null];
    return [withLease(leases, tendy, { ...now, block }), block];
  };

export const forgetBuild = async (tend: Tend, held: Lease): Promise<void> => {
  const saved = await change(tend, (all) => {
    const own = all[held.tendy] ?? null;
    if (
      own === null ||
      own.state.kind !== "asked" ||
      own.wanted !== held.wanted ||
      own.needs !== held.needs
    )
      return [all, false];
    return [withLease(all, own.tendy, { ...own, built: null }), true];
  });
  if (saved.kind !== "written" || !saved.value) throw new Error(CLOSED);
};

const upWithin = async (
  tend: Tend,
  driver: Driver,
  held: Lease,
  block: number,
  tried: readonly number[],
  reuse: boolean,
  apiSeed: string | null,
): Promise<Up> => {
  const project = projectOf(held.tendy);
  const up = await bringUp(
    driver,
    held.workdir,
    project,
    held.needs,
    reuse
      ? { kind: "resume", forget: () => forgetBuild(tend, held) }
      : { kind: "fresh" },
    apiSeed,
  );
  if (up.kind === "up" && !belongsTo(up.connect, block))
    return {
      kind: "uncertain",
      retained: up.retained,
      why: "the database address is outside the ports reserved for this lease. No connection was given out.",
    };
  if (up.kind !== "port-taken") return up;
  if (tried.length + 1 >= PORT_TRIES)
    return {
      kind: "failed",
      why: `its ports were taken in ${PORT_TRIES} blocks in a row: ${up.why}`,
    };
  if (reuse) await forgetBuild(tend, held);
  await takeDown(driver, project);
  const moved = await change(
    tend,
    moveBlock(held.tendy, [...tried, block, ...(await heldBlocks(driver))]),
  );
  if (moved.kind !== "written" || moved.value === null)
    return {
      kind: "failed",
      why: `its ports were taken and no other block is free: ${up.why}`,
    };
  await reblock(driver.world, held.workdir, project, moved.value);
  return upWithin(
    tend,
    driver,
    held,
    moved.value,
    [...tried, block],
    false,
    apiSeed,
  );
};

export const startedUp = async (
  tend: Tend,
  driver: Driver,
  claimed: Claimed,
  workspace: string | null,
): Promise<Up> => {
  const held = claimed.lease;
  const worktree = workspace ?? entryOf(tend, held.tendy)?.worktree ?? null;
  if (worktree === null)
    return {
      kind: "failed",
      why: "the worktree it is built from is no longer known on this machine",
    };
  try {
    await prepare(
      driver.world,
      worktree,
      held.workdir,
      projectOf(held.tendy),
      claimed.block,
      claimed.built.apiSeed,
    );
    return await upWithin(
      tend,
      driver,
      held,
      claimed.block,
      [],
      claimed.reuse,
      claimed.built.apiSeed,
    );
  } catch (error) {
    if (claimed.reuse)
      return { kind: "uncertain", retained: true, why: wordsOf(error) };
    return { kind: "failed", why: wordsOf(error) };
  }
};
