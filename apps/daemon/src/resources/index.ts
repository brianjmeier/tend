import {
  decodeWith,
  listed,
  RegionId,
  rowsOf,
  safeKinds,
  sameJson,
  type Answer,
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
import { within, type World } from "../../../../packages/world/src/index";
import type { Report } from "../scope/task";

const DISK_WITHIN_MS = 5_000;

const LIST_WITHIN_MS = 8_000;

const REGION = RegionId.spelled("resources");

export type ResourcesOptions = {
  readonly world: Pick<World, "clock" | "files" | "gauges">;
  readonly under: string;
  readonly toolkits: () => readonly Toolkit[];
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
  kinds(garden: TendyId): Promise<readonly ResourceKind[]>;
  read(garden: TendyId): Promise<MachineResources>;
  press(asked: ResourcePress, signal: AbortSignal): Promise<Answer>;
};

/** A kind as its own list names it, or its toolkit where the list cannot be read. */
type Named = Pick<ResourceKind, "name" | "leases">;

const roomOf = (total: number | null, free: number | null): Room | null =>
  total === null || free === null || total === 0
    ? null
    : { total: Math.round(total), free: Math.round(Math.min(free, total)) };

export const openResources = ({
  world,
  under,
  toolkits,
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

  const failed = (toolkit: Toolkit, why: string): Named => ({
    name: toolkit.name,
    leases: { kind: "failed", why },
  });

  const listRead = async (
    garden: TendyId,
    { toolkit, leases }: ReturnType<typeof pools>[number],
  ): Promise<Named> => {
    const read = await readSource(
      world.clock,
      hand(garden, toolkit.id),
      (tend) => leases.read(tend, {}),
    );
    if (read.kind === "failed") return failed(toolkit, read.why);
    const list = decodeWith(listed, read.value);
    return list.kind === "refused"
      ? failed(toolkit, list.why)
      : {
          name: list.value.from,
          leases: { kind: "read", rows: rowsOf(list.value) ?? [] },
        };
  };

  const kinds = async (garden: TendyId): Promise<readonly ResourceKind[]> => {
    const read = await Promise.all(
      pools().map(async (pool) => ({
        toolkit: pool.toolkit.id,
        ...(await within<Named>(
          world.clock,
          LIST_WITHIN_MS,
          listRead(garden, pool),
          () =>
            failed(
              pool.toolkit,
              `it did not answer in ${LIST_WITHIN_MS / 1000} s`,
            ),
        )),
      })),
    );
    return safeKinds(
      read.sort((one, other) => one.name.localeCompare(other.name)),
    );
  };

  const disk = async (): Promise<Room | null> => {
    try {
      return await within<Room | null>(
        world.clock,
        DISK_WITHIN_MS,
        Promise.all([
          world.files.capacity(under),
          world.files.free(under),
        ]).then(([total, free]) => roomOf(total, free)),
        () => {
          throw new Error(`it did not answer in ${DISK_WITHIN_MS / 1000} s`);
        },
      );
    } catch (error) {
      report("reading how full this machine's disk is", error);
      return null;
    }
  };

  return {
    kinds,
    read: async (garden) => {
      const { gauges } = world;
      const average = gauges.load();
      const cores = gauges.cores();
      const [room, leased] = await Promise.all([disk(), kinds(garden)]);
      return {
        load: average === null || cores === null ? null : { average, cores },
        memory: roomOf(gauges.memoryBytes(), gauges.memoryFreeBytes()),
        disk: room,
        kinds: leased,
      };
    },
    press: async ({ garden, toolkit, label, tool, input }, signal) => {
      const pool = pools().find((one) => one.toolkit.id === toolkit);
      if (pool === undefined)
        return refused("gone", `Nothing here leases ${toolkit} now.`);
      const { leases: read } = await listRead(garden, pool);
      if (read.kind === "failed")
        return refused(
          "unreachable",
          `${pool.toolkit.name} could not be read, so nothing was pressed: ${read.why}`,
        );
      const held = read.rows
        .flatMap((row) => [row.press, row.also])
        .find(
          (one) =>
            one !== null &&
            one.label === label &&
            one.tool === tool &&
            sameJson(one.input, input),
        );
      if (held === undefined || held === null)
        return refused(
          "gone",
          `This lease changed since it was shown, so "${label}" was not pressed.`,
        );
      return press(
        garden,
        REGION,
        heldPress(
          pool.toolkit.name,
          drawnPresses({
            presses: [held],
            drawnBy: { kind: "toolkit", toolkit },
          }),
          { region: REGION, at: 0, label, tool, input },
          inputOf,
        ),
        signal,
      );
    },
  };
};
