import type { World } from "../../../../packages/world/src/index";
import { gitFolder } from "./git";
import {
  marked,
  movesDue,
  movesIn,
  movesWords,
  MOVED_IN,
  WHY_MOVED,
  type Moved,
} from "./sdk-moves";

export type Kept =
  | { readonly kind: "committed"; readonly commit: string }
  | { readonly kind: "beside"; readonly why: string }
  | { readonly kind: "outside"; readonly why: string };

export type Brought = {
  readonly folder: string;
  readonly moved: readonly Moved[];
  readonly kept: Kept;
};

type Place = Pick<World, "files" | "processes">;

type Pairs = readonly (readonly [string, string])[];

export const broughtSubject = `Bring this folder up to Tend's SDK ${MOVED_IN}`;

export const bringUp = async (
  world: Place,
  folder: string,
  reach: () => Pairs,
): Promise<Brought | null> => {
  const { files } = world;
  if ((await files.kind(folder)).kind !== "folder") return null;
  if (!(await movesDue(files, folder))) {
    await marked(files, folder);
    return null;
  }
  const moved = await movesIn(files, folder);
  if (moved.length === 0) {
    await marked(files, folder);
    return null;
  }
  const git = gitFolder(world, folder, reach);
  const before = await git.state();
  for (const one of moved)
    await files.writeAtomic(
      `${folder}/${one.file}`,
      new TextEncoder().encode(one.text),
    );
  await marked(files, folder);
  const kept = async (): Promise<Kept> => {
    if (before.kind === "not-a-repository")
      return { kind: "outside", why: before.why };
    if (before.changed.length > 0)
      return {
        kind: "beside",
        why: `${folder} already had changes that are not committed (${before.changed.join(", ")})`,
      };
    const committed = await git.commit(
      broughtSubject,
      moved.map((one) => one.file),
    );
    return committed.kind === "committed"
      ? { kind: "committed", commit: committed.commit }
      : { kind: "beside", why: committed.why };
  };
  return { folder, moved, kept: await kept() };
};

const keptWords = (brought: Brought): string => {
  const { kept } = brought;
  if (kept.kind === "committed")
    return `Tend committed it as ${kept.commit.slice(0, 12)}, "${broughtSubject}": git revert ${kept.commit.slice(0, 12)} undoes it.`;
  if (kept.kind === "beside")
    return `Tend did not commit it, because ${kept.why}: git diff shows the lines it added, and git checkout on those files undoes them.`;
  return `${kept.why}, so only these words record it: deleting the added text undoes it, and the toolkit is then refused again.`;
};

export const broughtWords = (brought: Brought): string =>
  `Tend added ${movesWords(brought.moved)} in ${brought.folder}, so its toolkits load on Tend's SDK ${MOVED_IN}. ${WHY_MOVED} ${keptWords(brought)}`;
