import {
  SettingId,
  whole,
  type Answer,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { ToolkitId } from "../../../../packages/tend/src/ids";
import { settingOf } from "../../../../packages/tend/src/leases/hosted";
import {
  openTend,
  type ResourceClient,
  type Tend,
} from "../../../../packages/tend/src/tend";
import type { Obligated } from "../../../../packages/tend/src/ports";
import type { World } from "../../../../packages/world/src/index";
import { HOLDS, MOST_AT_ONCE } from "../../../../toolkits/commands/index";
import type { Runtime } from "../runtime/index";
import { runningNow } from "./running";
import { commandTurns, type Turns, type TurnsOptions } from "./turns";

const COMMANDS = ToolkitId.spelled("commands");

/** Whether the heavy commands of a Tendy wait in line at all. */
export const COMMANDS_HELD = SettingId.spelled(HOLDS);

const TURN = "turn";

const NO_LINE: Turns = {
  take: async () => ({ kind: "allow" }),
  stopped: async () => {},
  keep: async () => {},
};

/** Holds back the heavy commands of the Tendies on this machine, by the Heavy commands toolkit's settings. */
export const openCommands = ({
  world,
  socket,
  client,
  loaded,
  running,
  programs,
  living,
  holds,
  promised,
  report,
}: Pick<TurnsOptions, "programs" | "living" | "holds" | "report"> & {
  readonly world: Pick<World, "clock" | "processes" | "env">;
  readonly socket: string;
  readonly client: ResourceClient | undefined;
  readonly loaded: (toolkit: ToolkitId) => boolean;
  readonly running: Pick<Runtime, "toolkitHand">;
  /** Each Tendy of this machine, with what toolkits promised it. */
  readonly promised: () => readonly {
    readonly tendy: TendyId;
    readonly promised: readonly Obligated[];
  }[];
}): Turns => {
  if (client === undefined || !loaded(COMMANDS)) return NO_LINE;
  const as = async <T>(
    tendy: TendyId,
    work: (tend: Tend) => Promise<T>,
  ): Promise<T> => {
    const opened = openTend(running.toolkitHand(tendy, COMMANDS));
    try {
      return await work(opened.tend);
    } finally {
      opened.end();
    }
  };
  const said = (answer: Answer): boolean => {
    if (answer.kind !== "refused") return true;
    report("telling a Tendy of its place in line", answer.refusal.why);
    return false;
  };
  return commandTurns({
    clock: world.clock,
    client,
    running: (signal) => runningNow(world, socket, signal),
    programs,
    living,
    holds,
    mostAtOnce: (tendy) =>
      as(tendy, async (tend) => settingOf(tend, MOST_AT_ONCE, whole)),
    waits: async (tendy, forMs) => {
      said(
        await as(tendy, (tend) =>
          tend.promise(tendy, TURN, "its turn to run a heavy command", forMs),
        ),
      );
    },
    waitsNoMore: async (tendy, words) =>
      said(await as(tendy, (tend) => tend.unpromise(tendy, TURN, words))),
    waiting: () =>
      promised()
        .filter((one) =>
          one.promised.some(
            ({ toolkit, key }) => toolkit === COMMANDS && key === TURN,
          ),
        )
        .map((one) => one.tendy),
    report,
  });
};
