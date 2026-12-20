import { installedTendFolders } from "../../../../packages/world/src/install";
import type { World } from "../../../../packages/world/src/index";

const MADE_HERE = "tend-daemon-folder";

const within = (path: string, folder: string): boolean =>
  path === folder || path.startsWith(`${folder}/`);

const trimmed = (path: string): string =>
  path.length > 1 ? path.replace(/\/+$/, "") : path;

const canonicalOf = async (world: World, path: string): Promise<string> => {
  const parts = trimmed(path)
    .split("/")
    .filter((part) => part !== "");
  const left: string[] = [];
  while (
    parts.length > 0 &&
    (await world.files.kind(`/${parts.join("/")}`)).kind === "missing"
  )
    left.unshift(parts.pop()!);
  const found = await world.files.canonicalize(`/${parts.join("/")}`);
  return [trimmed(found), ...left].join("/");
};

export const refusedUnder = async (
  world: World,
  under: string,
  home: string,
): Promise<string | null> => {
  if (!under.startsWith("/") || under.split("/").includes(".."))
    return `--under must be an absolute path with no "..", not ${under}`;
  const canonical = await canonicalOf(world, under);
  for (const folder of installedTendFolders(home)) {
    const real = await canonicalOf(world, folder);
    if (within(trimmed(under), folder) || within(canonical, real))
      return `--under ${under} is inside ${folder}, which belongs to the older Tend`;
  }
  const found = await world.files.kind(canonical);
  if (found.kind === "missing") return null;
  if (found.kind !== "folder")
    return `--under ${under} is a file, not a folder`;
  const held = await world.files.list(canonical);
  if (held.length > 0 && !held.includes(`${canonical}/${MADE_HERE}`))
    return `--under ${under} holds files no Tend daemon put there: give it a new or an empty folder`;
  return null;
};

export const madeHere = async (world: World, under: string): Promise<void> => {
  const mark = `${under}/${MADE_HERE}`;
  if ((await world.files.kind(mark)).kind !== "missing") return;
  await world.files.writePrivate(
    mark,
    new TextEncoder().encode("a Tend daemon keeps its files in this folder\n"),
  );
};
