import { expect, test } from "bun:test";
import { posix, resolve } from "node:path";

import { LEASE_WORKER } from "./index";

const ROOT = resolve(import.meta.dir, "../../..");
const LEASEHOLD = "node_modules/leasehold/";
const REQUIRED = /createRequire\(import\.meta\.url\)\("([^"]+)"\)/g;

const importedFrom = async (
  entry: string,
): Promise<{ files: string[]; packages: string[] }> => {
  const loader = new Bun.Transpiler({ loader: "ts" });
  const files = new Set<string>();
  const packages = new Set<string>();
  const follow = async (path: string): Promise<void> => {
    if (files.has(path)) return;
    files.add(path);
    if (!path.endsWith(".ts")) return;
    const text = await Bun.file(`${ROOT}/${path}`).text();
    for (const named of [
      ...loader.scanImports(text).map((one) => one.path),
      ...[...text.matchAll(REQUIRED)].map((found) => found[1]!),
    ])
      if (named.startsWith("."))
        await follow(posix.join(posix.dirname(path), named));
      else if (!named.startsWith("node:")) packages.add(named);
  };
  await follow(entry);
  return { files: [...files].sort(), packages: [...packages] };
};

test("the packed Leasehold worker holds every file it imports, and no source it does not", async () => {
  const code = LEASE_WORKER.filter((path) => /\.(ts|cjs)$/.test(path));
  expect(await importedFrom(LEASEHOLD + "src/supervised/worker.ts")).toEqual({
    files: code,
    packages: [],
  });
});
