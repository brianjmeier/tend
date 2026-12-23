import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import type { Build, BuiltEntry } from "../../apps/daemon/src/loader/index";
import { thrownWords, type Files } from "../../packages/world/src/index";

const SDK = fileURLToPath(
  new URL("../../packages/tend/src/index.ts", import.meta.url),
);

const TEND = /from\s+["']tend["']/g;

const RELATIVE = /from\s+["'](\.{1,2}\/[^"']+)["']/g;

const transpiler = new Bun.Transpiler({ loader: "ts", target: "bun" });

const sourceOf = (from: string, specifier: string): string => {
  const path = join(dirname(from), specifier);
  return /\.[cm]?[jt]s$/.test(path) ? path : `${path}.ts`;
};

const urlOf = async (files: Files, path: string): Promise<string> => {
  let script = transpiler
    .transformSync(new TextDecoder().decode(await files.read(path)))
    .replace(TEND, `from ${JSON.stringify(SDK)}`);
  for (const [written, specifier = ""] of [...script.matchAll(RELATIVE)])
    script = script.replace(
      written,
      `from ${JSON.stringify(await urlOf(files, sourceOf(path, specifier)))}`,
    );
  return `data:text/javascript;base64,${Buffer.from(script).toString("base64")}`;
};

export const filesBuild =
  (files: Files): Build =>
  async (_code, entries) => {
    const found = new Map<string, BuiltEntry>();
    for (const entry of entries) {
      try {
        found.set(entry, {
          kind: "built",
          module: await import(await urlOf(files, entry)),
          needs: [],
        });
      } catch (error) {
        found.set(entry, {
          kind: "refused",
          why: thrownWords(error),
          needs: [],
        });
      }
    }
    return { kind: "built", entries: found, notes: [] };
  };
