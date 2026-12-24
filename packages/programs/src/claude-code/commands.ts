import { command, type GroupId, type World } from "../../../world/src/index";

const PROCESSES = ["-A", "-o", "pid=", "-o", "ppid=", "-o", "pgid="];

type Row = {
  readonly pid: number;
  readonly parent: number;
  readonly group: number;
};

const rowsOf = (printed: string): readonly Row[] =>
  printed.split("\n").flatMap((line) => {
    const [pid, parent, group] = line.trim().split(/\s+/).map(Number);
    return pid && parent !== undefined && group !== undefined
      ? [{ pid, parent, group }]
      : [];
  });

// Claude Code gives each command it runs a process group of its own; its MCP servers stay in its own group.
export const commandRuns = async (
  world: Pick<World, "processes" | "env">,
  program: GroupId,
  signal: AbortSignal,
): Promise<boolean> => {
  const listed = await world.processes.run(
    {
      ...command("ps", PROCESSES, "/"),
      env: Object.entries(world.env.vars()),
    },
    signal,
  );
  const rows = rowsOf(new TextDecoder().decode(listed.stdout));
  const own = new Set(
    rows.filter((row) => row.group === program.pgid).map((row) => row.pid),
  );
  return rows.some((row) => own.has(row.parent) && !own.has(row.pid));
};
