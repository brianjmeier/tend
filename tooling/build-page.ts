import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";

import { BUILT_PAGE } from "../apps/pack/src/app";

export type SyncResult = {
  readonly written: number;
  readonly removed: number;
  readonly unchanged: number;
};

const walk = async (
  root: string,
  current: string = root,
): Promise<readonly string[]> => {
  const entries = await readdir(current, { withFileTypes: true }).catch(
    () => [],
  );
  const nested = await Promise.all(
    entries.map((entry) => {
      const full = join(current, entry.name);
      return entry.isDirectory()
        ? walk(root, full)
        : Promise.resolve([relative(root, full)]);
    }),
  );
  return nested.flat().sort();
};

const directoriesIn = async (
  root: string,
  current: string = root,
): Promise<readonly string[]> => {
  const entries = await readdir(current, { withFileTypes: true }).catch(
    () => [],
  );
  const nested = await Promise.all(
    entries
      .filter((entry) => entry.isDirectory())
      .map(async (entry) => {
        const full = join(current, entry.name);
        return [...(await directoriesIn(root, full)), relative(root, full)];
      }),
  );
  return nested.flat();
};

const sameBytes = (one: Uint8Array, other: Uint8Array): boolean =>
  one.byteLength === other.byteLength && Buffer.compare(one, other) === 0;

export const syncBuiltTree = async (
  source: string,
  target: string,
): Promise<SyncResult> => {
  const [next, existing] = await Promise.all([walk(source), walk(target)]);
  const nextSet = new Set(next);
  const stale = existing.filter((path) => !nextSet.has(path));
  let written = 0;
  let unchanged = 0;

  await Promise.all(
    next.map(async (rel) => {
      const bytes = await readFile(join(source, rel));
      const dest = join(target, rel);
      const prev = await readFile(dest).catch(() => null);
      if (prev !== null && sameBytes(prev, bytes)) {
        unchanged += 1;
        return;
      }
      await mkdir(dirname(dest), { recursive: true });
      await writeFile(dest, bytes);
      written += 1;
    }),
  );

  await Promise.all(stale.map((rel) => rm(join(target, rel), { force: true })));

  const keptDirs = new Set(
    next.flatMap((rel) => {
      const parts = dirname(rel)
        .split("/")
        .filter((part) => part !== "" && part !== ".");
      return parts.map((_, index) => parts.slice(0, index + 1).join("/"));
    }),
  );
  const targetDirs = await directoriesIn(target);
  for (const rel of targetDirs) {
    if (!keptDirs.has(rel))
      await rm(join(target, rel), { recursive: true, force: true });
  }

  return { written, removed: stale.length, unchanged };
};

const runStep = async (
  cmd: readonly string[],
  cwd: string,
): Promise<number> => {
  const child = Bun.spawn([...cmd], {
    cwd,
    stdio: ["inherit", "inherit", "inherit"],
  });
  return child.exited;
};

if (import.meta.main) {
  const root = resolve(import.meta.dir, "..");
  const target = resolve(root, BUILT_PAGE);
  const parent = dirname(target);
  await mkdir(parent, { recursive: true });
  const stage = await mkdtemp(join(parent, "page-stage-"));
  try {
    const vite = resolve(root, "node_modules/.bin/vite");
    const built = await runStep(
      [vite, "build", "--config", "apps/app/vite.config.ts", "--outDir", stage],
      root,
    );
    if (built !== 0) process.exit(built);
    const checked = await runStep(
      [process.execPath, "run", "tooling/check-built.ts", stage],
      root,
    );
    if (checked !== 0) process.exit(checked);
    await syncBuiltTree(stage, target);
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}
