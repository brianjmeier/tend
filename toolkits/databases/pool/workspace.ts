import { thrownWords as wordsOf, type Tend } from "tend";

import { linesFor, withBlock, withoutBlock, type Recipe } from "../checkout";
import { type EnvWrite } from "../lease";
import { LINKED, throughLink, type Connect } from "../supabase";

export const EXTERNAL_CHECKOUT: Recipe = {
  envFile: "",
  env: [],
  seed: [],
  seedNeeds: "db",
  seedRequires: "",
};

export const NO_ENV: EnvWrite = { kind: "none" };

const encoder = new TextEncoder();

const decoder = new TextDecoder();

export const isThere = async (tend: Tend, path: string): Promise<boolean> =>
  (await tend.world.files.kind(path)).kind !== "missing";

export const envLinesOf = (
  recipe: Recipe,
  connect: Connect,
): readonly (readonly [string, string])[] =>
  recipe.envFile === ""
    ? []
    : linesFor(recipe.env, connect).map(
        (line) => [line.name, line.value] as const,
      );

export const envWritten = async (
  tend: Tend,
  worktree: string,
  recipe: Recipe,
  connect: Connect,
): Promise<EnvWrite> => {
  if (recipe.envFile === "") return NO_ENV;
  const path = `${worktree}/${recipe.envFile}`;
  try {
    if (await throughLink(tend.world, worktree, recipe.envFile))
      return { kind: "unwritten", path, why: `it ${LINKED}` };
    const before = (await isThere(tend, path))
      ? decoder.decode(await tend.world.files.read(path))
      : "";
    await tend.world.files.writeAtomic(
      path,
      encoder.encode(withBlock(before, linesFor(recipe.env, connect))),
    );
    return { kind: "written", path };
  } catch (error) {
    return { kind: "unwritten", path, why: wordsOf(error) };
  }
};

export const blockCleared = async (
  tend: Tend,
  path: string | null,
): Promise<string | null> => {
  if (path === null) return null;
  try {
    if ((await tend.world.files.kind(path)).kind !== "file") return null;
    const before = decoder.decode(await tend.world.files.read(path));
    const after = withoutBlock(before);
    if (after === before) return null;
    if (after === "") await tend.world.files.remove(path);
    if (after !== "")
      await tend.world.files.writeAtomic(path, encoder.encode(after));
    return null;
  } catch (error) {
    return `${path} could not be written to take the toolkit's lines out: ${wordsOf(error)}`;
  }
};
