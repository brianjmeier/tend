import {
  command,
  succeeded,
  whole,
  type Command,
  type DriverContext,
} from "tend";

const decoder = new TextDecoder();
export const MIB = 1024 * 1024;
const SYSTEMD_RUN = "/usr/bin/systemd-run";
const SYSTEMD_SENTINEL = "/run/systemd/system";

export const memoryMbFrom = (ctx: DriverContext, id: string): number => {
  const setting = ctx.tend.setting(id, whole);
  return setting.kind === "value" ? setting.value : 2048;
};

const supportsSystemdScope = async (ctx: DriverContext): Promise<boolean> => {
  if (ctx.world.env.var("XDG_RUNTIME_DIR") === null) return false;
  if ((await ctx.world.files.kind(SYSTEMD_RUN)).kind !== "file") return false;
  return (await ctx.world.files.kind(SYSTEMD_SENTINEL)).kind === "folder";
};

export const scopedCommand = async (
  ctx: DriverContext,
  base: Command,
  memoryMb: number,
): Promise<Command> => {
  if (!(await supportsSystemdScope(ctx))) return base;
  return {
    ...command(
      SYSTEMD_RUN,
      [
        "--user",
        "--scope",
        "-p",
        `MemoryMax=${memoryMb}M`,
        "-p",
        "MemorySwapMax=0",
        "--",
        base.program,
        ...base.args,
      ],
      base.cwd,
    ),
    env: base.env,
  };
};

export const readRssBytes = async (
  ctx: DriverContext,
  pgid: number,
): Promise<number | null> => {
  const out = await ctx.world.processes
    .run(command("ps", ["-o", "rss=", "-g", String(pgid)], "/"), ctx.signal)
    .catch(() => null);
  if (out === null || !succeeded(out)) return null;
  const kb = decoder
    .decode(out.stdout)
    .trim()
    .split(/\s+/)
    .reduce((sum, token) => {
      const value = Number.parseInt(token, 10);
      return Number.isFinite(value) && value > 0 ? sum + value : sum;
    }, 0);
  return kb > 0 ? kb * 1024 : null;
};
