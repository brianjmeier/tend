import { command, type GroupId, type World } from "../../../world/src/index";

const PROCESSES = ["-A", "-o", "pid=,ppid=,pgid=,args="];

const ROW = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/;

const GIT_WATCHER = /^(?:\S*\/)?git\s(?:.*\s)?fsmonitor--daemon(?:\s|$)/;

export type Commands = "running" | "gone" | "unknown";

type Row = {
  readonly pid: number;
  readonly parent: number;
  readonly group: number;
  readonly line: string;
};

const rowsOf = (printed: string): readonly Row[] =>
  printed.split("\n").flatMap((printedRow) => {
    const [, pid, parent, group, line] = ROW.exec(printedRow) ?? [];
    return line === undefined
      ? []
      : [
          {
            pid: Number(pid),
            parent: Number(parent),
            group: Number(group),
            line,
          },
        ];
  });

// Claude Code gives each command it runs a process group of its own; its MCP servers stay in its own group.
export const commandsNow = async (
  world: Pick<World, "processes" | "env">,
  program: GroupId,
  signal: AbortSignal,
): Promise<Commands> => {
  const listed = await world.processes.run(
    {
      ...command("ps", PROCESSES, "/"),
      env: Object.entries(world.env.vars()),
    },
    signal,
  );
  const rows = rowsOf(new TextDecoder().decode(listed.stdout));
  if (
    listed.exit.kind !== "code" ||
    listed.exit.code !== 0 ||
    !rows.some((row) => row.pid === program.pgid)
  )
    return "unknown";
  return rows.some(
    (row) =>
      row.parent === program.pgid &&
      row.group !== program.pgid &&
      !GIT_WATCHER.test(row.line),
  )
    ? "running"
    : "gone";
};
