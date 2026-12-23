import { mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";

const GUARDS = "--guards";
/** As `mkdtemp` names one of these tests' folders. */
const SCRATCH = /\/tend-[a-z-]+-[A-Za-z0-9]{6}$/;
const LOOK_MS = 50;
const GONE_WITHIN_MS = 5_000;
/** For the hook that ends it: longer than the guard tries, so its words are seen. */
export const ENDS_WITHIN_MS = 10_000;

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
    // A daemon may share the group of whoever ran the test, so a group goes only with a leader from here.
    const led = new Set(left.map((one) => one.pid));
    for (const { pid, pgid } of left)
      try {
        process.kill(led.has(pgid) ? -pgid : pid, "SIGKILL");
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
  if (guardedIn([GUARDS, `${prefix}aaaaaa`]) === null)
    throw new Error(`no guard would clear a folder named ${prefix}`);
  // At once with its guard, or a run cut off between the two would leave the folder.
  const root = mkdtempSync(prefix);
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
      if ((await guard.exited) === 0) return;
      const left = runningFrom(root).map((one) => one.command);
      throw new Error(
        left.length === 0
          ? `${root} could not be cleared`
          : `something still runs from ${root}: ${left.join("\n")}`,
      );
    },
  };
};

/** The folder a guard was asked to clear, or null for anything that is not a scratch folder. */
export const guardedIn = (args: readonly string[]): string | null => {
  const [asked, root, ...more] = args;
  return asked === GUARDS &&
    root !== undefined &&
    more.length === 0 &&
    SCRATCH.test(root)
    ? root
    : null;
};

if (import.meta.main) {
  const root = guardedIn(process.argv.slice(2));
  if (root === null) throw new Error("only a scratch folder is guarded");
  for await (const _ of Bun.stdin.stream());
  process.exit((await cleared(root)) ? 0 : 1);
}
