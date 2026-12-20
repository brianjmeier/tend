import { describe, expect, test } from "bun:test";
import { readFile, stat } from "node:fs/promises";
import { dirname, join, normalize, relative } from "node:path";

import { SDK_SOURCES } from "./index";

const ROOT = join(import.meta.dir, "..", "..", "..");

const ENTRY = "packages/tend/src/index.ts";

const IMPORTED = /(?:from\s+|import\s*\(\s*)"(\.{1,2}\/[^"]+)"/g;

const carried = (path: string): boolean =>
  SDK_SOURCES.some((folder) => !relative(folder, path).startsWith(".."));

const LEAF = /\.(json|css|txt)$/;

const fileOf = async (path: string): Promise<string> => {
  if (path.endsWith(".ts")) return path;
  const found = await stat(join(ROOT, `${path}.ts`)).catch(() => null);
  return found === null ? `${path}/index.ts` : `${path}.ts`;
};

const importsOf = async (file: string): Promise<readonly string[]> => {
  const text = await readFile(join(ROOT, file), "utf8");
  return [...text.matchAll(IMPORTED)].map((found) =>
    normalize(join(dirname(file), found[1]!)),
  );
};

const reachedFrom = async (
  entry: string,
): Promise<{
  readonly files: readonly string[];
  readonly outside: readonly string[];
}> => {
  const files = new Set<string>([entry]);
  const outside: string[] = [];
  const waiting = [entry];
  while (waiting.length > 0) {
    const file = waiting.pop()!;
    for (const path of await importsOf(file)) {
      const next = carried(path) ? await fileOf(path) : null;
      if (next === null) outside.push(`${file} imports ${path}`);
      if (next !== null && !LEAF.test(path) && !files.has(next)) {
        files.add(next);
        waiting.push(next);
      }
    }
  }
  return { files: [...files], outside };
};

describe("the SDK a person's own toolkits are checked against", () => {
  test("reaches, from its entry, nothing outside the folders it carries", async () => {
    const reached = await reachedFrom(ENTRY);
    expect([reached.files.length > 1, reached.outside]).toEqual([true, []]);
  });
});
