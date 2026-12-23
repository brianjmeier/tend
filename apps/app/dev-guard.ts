/** Ends what `bun run dev` started once dev is gone, however it ended. */

export type Seen = { readonly parent: number; readonly started: string };

export type Processes = {
  look(pid: number): Seen | null;
  signal(pid: number, signal: "SIGTERM" | "SIGKILL"): void;
  pause(): Promise<void>;
};

const LOOKS = 70;
export const PAUSE_MS = 100;

/**
 * `told` gives the pids and ends with dev. A pid is taken only while it is a child of dev, as this
 * guard is, and signalled only while it is still the process that was taken.
 */
export const guard = async (
  told: AsyncIterable<string>,
  self: number,
  on: Processes,
): Promise<void> => {
  const held = new Map<number, string>();
  for await (const line of told) {
    const pid = Number(line);
    if (!Number.isSafeInteger(pid) || pid <= 1 || pid === self) continue;
    const seen = on.look(pid);
    if (seen !== null && seen.parent === on.look(self)?.parent)
      held.set(pid, seen.started);
  }
  const left = (): readonly number[] =>
    [...held].flatMap(([pid, started]) =>
      on.look(pid)?.started === started ? [pid] : [],
    );
  for (const pid of left()) on.signal(pid, "SIGTERM");
  for (let look = 0; look < LOOKS && left().length > 0; look += 1)
    await on.pause();
  for (const pid of left()) on.signal(pid, "SIGKILL");
};

const look = (pid: number): Seen | null => {
  const ran = Bun.spawnSync([
    Bun.which("ps") ?? "/bin/ps",
    ...["-o", "ppid=,lstart=", "-p", String(pid)],
  ]);
  const found = /^\s*(\d+)\s+(\S.*?)\s*$/.exec(ran.stdout.toString());
  return found === null
    ? null
    : { parent: Number(found[1]), started: found[2]! };
};

if (import.meta.main) {
  await guard(console, process.pid, {
    look,
    signal: (pid, signal) => {
      try {
        process.kill(pid, signal);
      } catch {
        // It ended by itself since the look.
      }
    },
    pause: () => Bun.sleep(PAUSE_MS),
  });
}
