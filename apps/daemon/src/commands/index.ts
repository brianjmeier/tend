import {
  flag,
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
import type { World } from "../../../../packages/world/src/index";
import { HOLDS, MOST_AT_ONCE } from "../../../../toolkits/commands/index";
import type { Runtime } from "../runtime/index";
import type { Report } from "../scope/task";
import { runningNow } from "./running";
import { commandTurns, type Turns, type TurnsOptions } from "./turns";

const COMMANDS = ToolkitId.spelled("commands");

const TURN = "turn";

const WAITS_AT_MOST_MS = 2 * 60 * 60_000;

const NO_LINE: Turns = {
  take: async () => ({ kind: "allow" }),
  keep: async () => {},
};

/** Holds back the heavy commands of the Tendies on this machine, by the Heavy commands toolkit's setting. */
export const openCommands = ({
  world,
  client,
  loaded,
  running,
  programs,
  living,
  report,
}: Pick<TurnsOptions, "programs" | "living" | "report"> & {
  readonly world: Pick<World, "clock" | "processes" | "env">;
  readonly client: ResourceClient | undefined;
  readonly loaded: (toolkit: ToolkitId) => boolean;
  readonly running: Pick<Runtime, "toolkitHand">;
  readonly report: Report;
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
  const told = async (
    tendy: TendyId,
    work: (tend: Tend) => Promise<Answer>,
  ): Promise<void> => {
    const answer = await as(tendy, work);
    if (answer.kind === "refused")
      report("telling a Tendy of its place in line", answer.refusal.why);
  };
  return commandTurns({
    clock: world.clock,
    client,
    running: (signal) => runningNow(world, signal),
    programs,
    living,
    holds: (tendy) => as(tendy, async (tend) => settingOf(tend, HOLDS, flag)),
    mostAtOnce: (tendy) =>
      as(tendy, async (tend) => settingOf(tend, MOST_AT_ONCE, whole)),
    waits: (tendy) =>
      told(tendy, (tend) =>
        tend.promise(
          tendy,
          TURN,
          "its turn to run a heavy command",
          WAITS_AT_MOST_MS,
        ),
      ),
    waitsNoMore: (tendy, words) =>
      told(tendy, (tend) => tend.unpromise(tendy, TURN, words)),
    report,
  });
};
