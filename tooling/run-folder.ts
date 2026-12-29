import { mkdir, readdir, rm } from "node:fs/promises";
import { join } from "node:path";

import { isAlive, STOPS } from "./local-run";
import { REPO_ROOT, withBunOnPath } from "./toolchain";

export type Start = <Out extends "inherit" | "pipe">(
  command: readonly string[],
  out: Out,
) => Bun.Subprocess<"inherit" | "ignore", Out, Out>;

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
