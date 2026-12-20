import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";

import type { Build, BuiltEntry } from "../loader/index";
import { realBuild, type Sdk } from "../loader/real";

type CachedEntry = {
  readonly relEntry: string;
  readonly module: unknown;
  readonly relNeeds: readonly string[];
};

const SKIPPED = new Set(["node_modules", ".tend", ".git", ".cache"]);

const filesIn = async (
  root: string,
  directory: string,
): Promise<readonly string[]> => {
  const listed = await readdir(directory, { withFileTypes: true }).catch(
    () => [],
  );
  const nested = await Promise.all(
    listed
      .filter((entry) => !SKIPPED.has(entry.name))
      .map(async (entry): Promise<readonly string[]> => {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) return filesIn(root, path);
        return entry.isFile() ? [relative(root, path)] : [];
      }),
  );
  return nested.flat();
};

const contentHash = async (
  root: string,
  entries: readonly string[],
): Promise<string> => {
  const paths = [...(await filesIn(root, root))].sort();
  const read = await Promise.all(paths.map((rel) => readFile(join(root, rel))));
  const hasher = new Bun.CryptoHasher("sha256");
  for (let i = 0; i < paths.length; i += 1) {
    const bytes = read[i]!;
    hasher.update(`${paths[i]!}\0${bytes.length}\0`).update(bytes);
  }
  hasher.update("\0entries\0");
  for (const rel of entries.map((entry) => relative(root, entry)).sort())
    hasher.update(`${rel}\0`);
  return hasher.digest("hex");
};

export type CachedBuild = ((outdir: string) => Build) & {
  readonly markImmutable: (folder: string) => void;
};

export const cachedRealBuild = (sdk: Sdk): CachedBuild => {
  const cache = new Map<string, readonly CachedEntry[]>();
  const immutable = new Set<string>();
  const immutableKeys = new Map<string, string>();
  const factory = ((outdir: string): Build => {
    const inner = realBuild(outdir, sdk);
    return async (folder, entries, signal) => {
      if (entries.length === 0) return inner(folder, entries, signal);
      const isStatic = immutable.has(folder.path);
      const staticKey = isStatic
        ? `${folder.kind}:${folder.path}:${entries.join("\0")}`
        : null;
      let key = staticKey === null ? undefined : immutableKeys.get(staticKey);
      if (key === undefined) {
        key = `${folder.kind}:${await contentHash(folder.path, entries)}`;
        if (staticKey !== null) immutableKeys.set(staticKey, key);
      }
      const hit = cache.get(key);
      if (hit !== undefined) {
        const notes =
          folder.kind === "yours" ? await sdk.point(folder.path) : [];
        if (signal.aborted)
          return { kind: "refused", why: "the build was cancelled" };
        const found = new Map<string, BuiltEntry>(
          hit.map(({ relEntry, module, relNeeds }) => [
            join(folder.path, relEntry),
            {
              kind: "built",
              module,
              needs: relNeeds.map((need) => join(folder.path, need)),
            },
          ]),
        );
        return { kind: "built", entries: found, notes };
      }
      const built = await inner(folder, entries, signal);
      if (
        built.kind === "built" &&
        [...built.entries.values()].every((one) => one.kind === "built")
      ) {
        cache.set(
          key,
          [...built.entries.entries()].map(([entry, value]) => ({
            relEntry: relative(folder.path, entry),
            module: value.kind === "built" ? value.module : null,
            relNeeds: value.needs.map((need) => relative(folder.path, need)),
          })),
        );
      }
      return built;
    };
  }) as CachedBuild;
  return Object.assign(factory, {
    markImmutable: (folder: string) => {
      immutable.add(folder);
    },
  });
};
