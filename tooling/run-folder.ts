import { mkdir, readdir, rm } from "node:fs/promises";
import { join } from "node:path";

import { isAlive, STOPS } from "./local-run";
import { REPO_ROOT, withBunOnPath } from "./toolchain";

/** Start a program of the run. It ends when the run is told to. */
export type Start = <Out extends "inherit" | "pipe">(
  command: readonly string[],
  out: Out,
) => Bun.Subprocess<"inherit" | "ignore", Out, Out>;

/** Remove this process's folder and those of runs that are gone. What a browser still writes to goes the next time. */
const swept = async (runs: string): Promise<void> => {
  const left = (await readdir(runs)).filter(
    (name) =>
      /^\d+$/.test(name) &&
      (Number(name) === process.pid || !isAlive(Number(name))),
  );
  await Promise.all(
    left.map((name) =>
      rm(join(runs, name), {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 50,
      }).catch(() => undefined),
    ),
  );
};

/**
 * Give what a run starts a temporary folder of its own in `temp`, and remove it
 * when the run ends. Bun leaves the profile of every Chrome it opens in the
 * temporary folder it was started with. The folder is named after the run's
 * process, so another run can tell when it was killed and remove it.
 */
export const inRunFolder = async (
  temp: string,
  work: (start: Start) => Promise<number>,
): Promise<number> => {
  const runs = join(temp, `tend-tests-${process.getuid?.()}`);
  const folder = join(runs, String(process.pid));
  await mkdir(runs, { recursive: true });
  await swept(runs);
  await mkdir(folder, { recursive: true });

  const stopping = new AbortController();
  const stop = (): void => stopping.abort();
  for (const signal of STOPS) process.on(signal, stop);
  try {
    return await work((command, out) =>
      Bun.spawn([...command], {
        cwd: REPO_ROOT,
        stdio: [out === "inherit" ? "inherit" : "ignore", out, out],
        env: { ...withBunOnPath(), TMPDIR: folder },
        signal: stopping.signal,
        killSignal: "SIGTERM",
      }),
    );
  } finally {
    await swept(runs);
    for (const signal of STOPS) process.off(signal, stop);
  }
};
