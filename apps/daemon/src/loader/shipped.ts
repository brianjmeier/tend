import { relative } from "node:path";
import type { Files } from "../../../../packages/world/src/index";
import { shippedDigest } from "../../../pack/src/index";
import type { Build, BuiltEntry } from "./index";

declare const TEND_SHIPPED_AS: string | undefined;

// An edit to a shared module can affect multiple entries. Use the on-disk
// loader for the entire shipped folder until its original contents return.
export const withShipped = (files: Files, load: Build): Build => {
  if (typeof TEND_SHIPPED_AS !== "string") return load;
  const compiled = import.meta.glob([
    "../../../../roles/*/index.ts",
    "../../../../roles/*.ts",
    "../../../../toolkits/*/index.ts",
    "../../../../toolkits/*.ts",
    "!**/*.test.ts",
  ]);
  return async (folder, entries, signal) => {
    if (
      folder.kind !== "shipped" ||
      (await shippedDigest(files, folder.path).catch(() => null)) !==
        TEND_SHIPPED_AS
    )
      return load(folder, entries, signal);
    // The shipped digest covers regular files only. A newly linked entry
    // must switch the whole folder to the disk loader before importing any.
    const imports = new Map<string, () => Promise<unknown>>();
    for (const path of entries) {
      const take = compiled[`../../../../${relative(folder.path, path)}`];
      if (!take) return load(folder, entries, signal);
      imports.set(path, take);
    }
    const modules = new Map<string, BuiltEntry>();
    for (const [path, take] of imports) {
      modules.set(path, { kind: "built", module: await take(), needs: [] });
    }
    return { kind: "built", entries: modules, reads: [], notes: [] };
  };
};
