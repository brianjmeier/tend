import {
  decodeWith,
  SettingId,
  whole,
  type Answer,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { ToolkitId } from "../../../../packages/tend/src/ids";
import { limitId } from "../../../../packages/tend/src/leases/kinds";
import {
  openTend,
  type ResourceClient,
  type SettingValue,
  type Tend,
} from "../../../../packages/tend/src/tend";
import type { Obligated } from "../../../../packages/tend/src/ports";
import type { World } from "../../../../packages/world/src/index";
import type { Runtime } from "../runtime/index";
import { valueOf } from "../settings/tend";
import { runningNow } from "./running";
import { commandTurns, type Turns, type TurnsOptions } from "./turns";

const RESOURCES = ToolkitId.spelled("resources");

const MOST_AT_ONCE = SettingId.spelled(limitId("commands", "maxRunning"));

const TURN = "turn";

const NO_LINE: Turns = {
  called: () => false,
  take: async () => ({ kind: "allow" }),
  stopped: async () => {},
  keep: async () => {},
};

/** Holds back the heavy commands of the Tendies on this machine, once the person turned the queue on. */
export const openCommands = ({
  world,
  socket,
  client,
  chosenHere,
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
  /** What this machine holds of its own settings. */
  readonly chosenHere: (id: SettingId) => SettingValue | null;
  readonly running: Pick<Runtime, "toolkitHand">;
  /** Each Tendy of this machine, with what toolkits promised it. */
  readonly promised: () => readonly {
    readonly tendy: TendyId;
    readonly promised: readonly Obligated[];
  }[];
}): Turns => {
  if (client === undefined) return NO_LINE;
  const as = async <T>(
    tendy: TendyId,
    work: (tend: Tend) => Promise<T>,
  ): Promise<T> => {
    const opened = openTend(running.toolkitHand(tendy, RESOURCES));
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
    mostAtOnce: () => {
      const most = decodeWith(whole, valueOf(chosenHere(MOST_AT_ONCE)));
      if (most.kind === "refused") throw new Error(most.why);
      return most.value;
    },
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
            ({ toolkit, key }) => toolkit === RESOURCES && key === TURN,
          ),
        )
        .map((one) => one.tendy),
    report,
  });
};
