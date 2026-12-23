import { dirname, join, normalize } from "node:path";

import { SDK_PARTS, SOURCE_FOLDERS } from "../../apps/pack/src/index";
import { APART } from "../check-tree";

/** Which files a build takes in. Whatever cannot be told apart counts as taken in. */

const TEST = /\.test\.[a-z]+$/;
const BUILDERS = ["tooling/build-page.ts", "apps/app/vite.config.ts"] as const;

const under = (folders: readonly string[], path: string): boolean =>
  folders.some((folder) => path.startsWith(`${folder}/`));

/** The files outside the product's folders that making the page runs. */
export const buildersIn = async (
  read: (path: string) => Promise<string>,
): Promise<ReadonlySet<string>> => {
  const seen = new Set<string>();
  const follow = async (path: string): Promise<void> => {
    if (seen.has(path)) return;
    seen.add(path);
    const loader = new Bun.Transpiler({ loader: "ts" });
    for (const one of loader.scanImports(await read(path))) {
      if (!one.path.startsWith(".")) continue;
      const found = normalize(join(dirname(path), one.path));
      if (!under(SOURCE_FOLDERS, found))
        await follow(/\.[a-z]+$/.test(found) ? found : `${found}.ts`);
    }
  };
  for (const path of BUILDERS) await follow(path);
  return seen;
};

export const isInstalled = (
  path: string,
  builders: ReadonlySet<string>,
): boolean => {
  if (builders.has(path)) return true;
  if (!path.includes("/")) return !path.endsWith(".md");
  if (!under(SOURCE_FOLDERS, path) || under(APART, path) || TEST.test(path))
    return false;
  return (
    !path.startsWith("tests/") ||
    SDK_PARTS.some(({ folder }) => path.startsWith(`${folder}/`))
  );
};
