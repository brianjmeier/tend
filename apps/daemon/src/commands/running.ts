import {
  command,
  outputWords,
  succeeded,
  type World,
} from "../../../../packages/world/src/index";

export type Running = {
  readonly pid: number;
  readonly parent: number;
  /** The seconds of a CPU it has used since it started. */
  readonly used: number;
  /** Whether it is one of Tend's own helpers, or the shell around it. */
  readonly isTends: boolean;
};

const ROW = /^\s*(\d+)\s+(\d+)\s+(?:(\d+)-)?([\d:.]+)\s+(.*)$/;

const secondsOf = (days: string | undefined, clock: string): number =>
  Number(days ?? 0) * 86_400 +
  clock.split(":").reduce((sum, part) => sum * 60 + Number(part), 0);

/** Every process of this machine. */
export const runningNow = async (
  world: Pick<World, "processes" | "env">,
  // Every helper of Tend is started with the path of its socket.
  socket: string,
  signal: AbortSignal,
): Promise<readonly Running[]> => {
  const listed = await world.processes.run(
    {
      ...command("ps", ["-A", "-ww", "-o", "pid=,ppid=,time=,args="], "/"),
      env: Object.entries({ ...world.env.vars(), LC_ALL: "C" }),
    },
    signal,
  );
  if (!succeeded(listed)) throw new Error(outputWords(listed));
  return new TextDecoder()
    .decode(listed.stdout)
    .split("\n")
    .flatMap((row) => {
      const [, pid, parent, days, clock, line] = ROW.exec(row) ?? [];
      return clock === undefined || line === undefined
        ? []
        : [
            {
              pid: Number(pid),
              parent: Number(parent),
              used: secondsOf(days, clock),
              isTends: line.includes(socket),
            },
          ];
    });
};

/** Everything beneath these processes, without the processes themselves. */
export const beneath = (
  these: readonly number[],
  all: readonly Running[],
): readonly Running[] => {
  const children = new Map<number, Running[]>();
  for (const one of all) {
    const beside = children.get(one.parent);
    if (beside === undefined) children.set(one.parent, [one]);
    else beside.push(one);
  }
  const under = (pid: number): readonly Running[] =>
    (children.get(pid) ?? []).flatMap((one) => [one, ...under(one.pid)]);
  return these.flatMap(under);
};
