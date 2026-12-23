import {
  decodeWith,
  listed,
  RegionId,
  rowsOf,
  sameJson,
  type Answer,
  type LeasesRead,
  type ListedRow,
  type MachineResources,
  type ResourceKind,
  type ResourcePress,
  type Room,
  type TendyId,
  type ToolkitId,
} from "../../../../packages/protocol/src/index";
import { refused } from "../../../../packages/tend/src/answers";
import {
  drawnPresses,
  heldPress,
  type InputOf,
  type PressHeld,
} from "../../../../packages/tend/src/press";
import { readSource, type Opening } from "../../../../packages/tend/src/tend";
import type { Toolkit } from "../../../../packages/tend/src/toolkit";
import type { World } from "../../../../packages/world/src/index";
import type { Report } from "../scope/task";

const REGION = RegionId.spelled("resources");

export type ResourcesOptions = {
  readonly world: Pick<World, "clock" | "files" | "gauges">;
  readonly under: string;
  readonly toolkits: () => readonly Toolkit[];
  readonly root: () => TendyId | null;
  readonly hand: (garden: TendyId, toolkit: ToolkitId) => Opening;
  readonly inputOf: InputOf;
  readonly press: (
    garden: TendyId,
    region: RegionId,
    held: PressHeld,
    signal: AbortSignal,
  ) => Promise<Answer>;
  readonly report: Report;
};

export type Resources = {
  read(): Promise<MachineResources>;
  press(asked: ResourcePress, signal: AbortSignal): Promise<Answer>;
};

const roomOf = (total: number | null, free: number | null): Room | null =>
  total === null || free === null || total === 0
    ? null
    : { total: Math.round(total), free: Math.round(Math.min(free, total)) };

export const openResources = ({
  world,
  under,
  toolkits,
  root,
  hand,
  inputOf,
  press,
  report,
}: ResourcesOptions): Resources => {
  const pools = () =>
    toolkits().flatMap((toolkit) =>
      toolkit.publishes
        .filter((one) => one.lists === "leases")
        .map((leases) => ({ toolkit, leases })),
    );

  const rowsRead = async (
    garden: TendyId,
    { toolkit, leases }: ReturnType<typeof pools>[number],
  ): Promise<LeasesRead> => {
    const read = await readSource(
      world.clock,
      hand(garden, toolkit.id),
      (tend) => leases.read(tend, {}),
    );
    if (read.kind === "failed") return { kind: "failed", why: read.why };
    const rows = decodeWith(listed, read.value);
    return rows.kind === "refused"
      ? { kind: "failed", why: rows.why }
      : { kind: "read", rows: rowsOf(rows.value) ?? [] };
  };

  const kinds = async (): Promise<readonly ResourceKind[]> => {
    const garden = root();
    if (garden === null) return [];
    const read = await Promise.all(
      pools().map(async (pool) => ({
        toolkit: pool.toolkit.id,
        name: pool.toolkit.name,
        leases: await rowsRead(garden, pool),
      })),
    );
    return read.sort((one, other) => one.name.localeCompare(other.name));
  };

  const disk = async (): Promise<Room | null> => {
    try {
      const [total, free] = await Promise.all([
        world.files.capacity(under),
        world.files.free(under),
      ]);
      return roomOf(total, free);
    } catch (error) {
      report("reading how full this machine's disk is", error);
      return null;
    }
  };

  const pressesOf = (rows: readonly ListedRow[]) =>
    rows.flatMap((row) =>
      [row.press, row.also].flatMap((one) => (one === null ? [] : [one])),
    );

  return {
    read: async () => {
      const { gauges } = world;
      const average = gauges.load();
      const cores = gauges.cores();
      const [room, leased] = await Promise.all([disk(), kinds()]);
      return {
        load: average === null || cores === null ? null : { average, cores },
        memory: roomOf(gauges.memoryBytes(), gauges.memoryFreeBytes()),
        disk: room,
        kinds: leased,
      };
    },
    press: async ({ toolkit, label, tool, input }, signal) => {
      const garden = root();
      const pool = pools().find((one) => one.toolkit.id === toolkit);
      if (garden === null || pool === undefined)
        return refused("gone", `Nothing here leases ${toolkit} now.`);
      const read = await rowsRead(garden, pool);
      if (read.kind === "failed")
        return refused(
          "unreachable",
          `${pool.toolkit.name} could not be read, so nothing was pressed: ${read.why}`,
        );
      const presses = pressesOf(read.rows);
      const at = presses.findIndex(
        (one) =>
          one.label === label &&
          one.tool === tool &&
          sameJson(one.input, input),
      );
      if (at === -1)
        return refused(
          "gone",
          `This lease changed since it was shown, so "${label}" was not pressed.`,
        );
      const shown = drawnPresses({
        presses,
        drawnBy: { kind: "toolkit", toolkit },
      });
      return press(
        garden,
        REGION,
        heldPress(
          pool.toolkit.name,
          shown,
          { region: REGION, at, label, tool, input },
          inputOf,
        ),
        signal,
      );
    },
  };
};
