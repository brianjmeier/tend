import { mkdtemp, rm } from "node:fs/promises";

const GUARDS = "--guards";
const LOOK_MS = 50;
const GONE_WITHIN_MS = 5_000;

export type Seen = {
  readonly pid: number;
  readonly pgid: number;
  readonly command: string;
};

export const processes = (): readonly Seen[] =>
  Bun.spawnSync([
    Bun.which("ps") ?? "/bin/ps",
    "-ax",
    "-ww",
    "-o",
    "pid=,pgid=,command=",
  ])
    .stdout.toString()
    .split("\n")
    .flatMap((line) => {
      const found = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line);
      return found === null
        ? []
        : [
            {
              pid: Number(found[1]),
              pgid: Number(found[2]),
              command: found[3]!,
            },
          ];
    });

/** What still runs from a scratch folder, its guard aside. */
export const runningFrom = (root: string): readonly Seen[] =>
  processes().filter(
    (one) => one.command.includes(root) && !one.command.includes(GUARDS),
  );

const cleared = async (root: string): Promise<boolean> => {
  const until = Date.now() + GONE_WITHIN_MS;
  let left = runningFrom(root);
  while (left.length > 0 && Date.now() < until) {
    for (const group of new Set(left.map((one) => one.pgid)))
      try {
        process.kill(-group, "SIGKILL");
      } catch {
        // It ended by itself since the look.
      }
    await Bun.sleep(LOOK_MS);
    left = runningFrom(root);
  }
  await rm(root, { recursive: true, force: true });
  return left.length === 0;
};

export type Scratch = {
  readonly root: string;
  /** Kills what still runs from the folder and removes it. */
  end(): Promise<void>;
};

/**
 * A folder whose daemons run apart from the test, as they would on another machine. A guard holds
 * the test's pipe and clears the folder when that closes, so a test that is cut off leaves nothing.
 */
export const scratch = async (prefix: string): Promise<Scratch> => {
  const root = await mkdtemp(prefix);
  const guard = Bun.spawn([process.execPath, import.meta.path, GUARDS, root], {
    detached: true,
    stdin: "pipe",
    stdout: "ignore",
    stderr: "inherit",
  });
  guard.unref();
  return {
    root,
    end: async () => {
      await guard.stdin.end();
      if ((await guard.exited) !== 0)
        throw new Error(
          `something still runs from ${root}: ${runningFrom(root)
            .map((one) => one.command)
            .join("\n")}`,
        );
    },
  };
};

if (import.meta.main) {
  const root = process.argv.at(-1)!;
  for await (const _ of Bun.stdin.stream());
  process.exit((await cleared(root)) ? 0 : 1);
}
