import { basename, dirname, resolve } from "node:path";

import { thrownWords, type Files } from "../../../../packages/world/src/index";
import { sdkDigest } from "../../../pack/src/index";

export type HeldSdk =
  | { readonly kind: "tree"; readonly root: string }
  | {
      readonly kind: "carried";
      readonly root: string;
      readonly digest: string;
    };

export type Point = (folder: string) => Promise<readonly string[]>;

export const MACHINE_PART = ".tend";

const EXTENDED = `./${MACHINE_PART}/sdk/tsconfig.json`;

export const POINTER_TEXT = `${JSON.stringify({ extends: EXTENDED, include: ["toolkits", "roles"] }, null, 2)}\n`;

export const NOT_EXTENDED = `your tsconfig.json does not extend ${EXTENDED}, so a test in your folder may type-check and run against another SDK than the one that loads it`;

const EXTENDS = /"extends"\s*:\s*(\[[^\]]*)?"\.\/\.tend\/sdk\/tsconfig\.json"/;

const IGNORED = "*\n";

const decoder = new TextDecoder();

const encoder = new TextEncoder();

const bundledCode = (folder: string): string => {
  if (basename(folder) === "bin") return resolve(folder, "../share/tend/code");
  if (basename(folder) === "MacOS") return resolve(folder, "../Resources/code");
  return resolve(folder, "code");
};

export const carriedBeside = (program: string, digest: string): HeldSdk => ({
  kind: "carried",
  root: bundledCode(dirname(program)),
  digest,
});

export const treeAbove = (entry: string): HeldSdk => ({
  kind: "tree",
  root: resolve(entry, "../../../.."),
});

export const isHeldWhole = async (
  files: Files,
  held: HeldSdk,
): Promise<boolean> => {
  if (held.kind === "tree") return true;
  const found = await sdkDigest(files, held.root).catch(() => null);
  return (
    found !== null && found.kind === "digest" && found.digest === held.digest
  );
};

const mismatch = async (
  files: Files,
  held: HeldSdk,
): Promise<string | null> => {
  if (await isHeldWhole(files, held)) return null;
  return `the SDK carried in ${held.root} is not the one this daemon was built with, so ${MACHINE_PART}/sdk is not set and a test in your folder cannot run: install Tend again`;
};

const linked = async (
  files: Files,
  link: string,
  root: string,
): Promise<void> => {
  const found = await files.kind(link);
  if (found.kind === "symlink" && found.to === root) return;
  const next = `${link}.next`;
  await files.remove(next);
  await files.symlink(root, next);
  await files.rename(next, link);
};

export const ignored = async (files: Files, path: string): Promise<void> => {
  const there =
    (await files.kind(path)).kind === "file"
      ? decoder.decode(await files.read(path))
      : null;
  if (there !== IGNORED) await files.writeAtomic(path, encoder.encode(IGNORED));
};

const pointer = async (
  files: Files,
  part: string,
  path: string,
): Promise<readonly string[]> => {
  if ((await files.kind(path)).kind !== "missing")
    return EXTENDS.test(decoder.decode(await files.read(path)))
      ? []
      : [NOT_EXTENDED];
  const made = `${part}/tsconfig.json.new`;
  await files.writeAtomic(made, encoder.encode(POINTER_TEXT));
  if ((await files.placeNew(made, path)).kind === "taken")
    await files.remove(made);
  return [];
};

const readied = async (
  files: Files,
  held: HeldSdk,
  folder: string,
): Promise<readonly string[]> => {
  const part = `${folder}/${MACHINE_PART}`;
  const why = await mismatch(files, held);
  if (why !== null) {
    await files.remove(`${part}/sdk`);
    return [why];
  }
  await linked(files, `${part}/sdk`, held.root);
  await ignored(files, `${part}/.gitignore`);
  return pointer(files, part, `${folder}/tsconfig.json`);
};

export const pointsAt =
  (files: Files, held: HeldSdk): Point =>
  async (folder) => {
    if (folder === held.root || folder.startsWith(`${held.root}/`)) return [];
    try {
      return await readied(files, held, folder);
    } catch (error) {
      return [
        `your folder could not be readied for tests: ${thrownWords(error)}`,
      ];
    }
  };
