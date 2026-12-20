import { folderArchive } from "../../../pack/src/index";
import {
  thrownWords,
  type Files,
  type World,
} from "../../../../packages/world/src/index";
import { codeFilesIn } from "../loader/index";

export const OWN_FLAG = "--own";

export type OwnPacked =
  | { readonly kind: "none" }
  | {
      readonly kind: "packed";
      readonly folder: string;
      readonly bytes: Uint8Array;
      readonly sha256: string;
      readonly left: readonly string[];
    }
  | { readonly kind: "refused"; readonly folder: string; readonly why: string };

export type Own = (signal: AbortSignal) => Promise<OwnPacked>;

const sha256Of = (bytes: Uint8Array): string =>
  new Bun.CryptoHasher("sha256").update(bytes).digest("hex");

const inside = async (
  files: Files,
  root: string,
  path: string,
): Promise<boolean> => {
  if ((await files.kind(path)).kind !== "symlink") return true;
  const to = await files.canonicalize(path).catch(() => null);
  return (
    to !== null &&
    to.startsWith(`${root}/`) &&
    (await files.kind(to)).kind === "file"
  );
};

const packed = async (
  world: Pick<World, "files" | "processes" | "env">,
  folder: string,
  signal: AbortSignal,
): Promise<OwnPacked> => {
  if (signal.aborted) throw signal.reason;
  const root = await world.files.canonicalize(folder);
  const code: string[] = [];
  const left: string[] = [];
  for (const path of await codeFilesIn(world.files, folder))
    ((await inside(world.files, root, path)) ? code : left).push(
      path.slice(folder.length + 1),
    );
  if (signal.aborted) throw signal.reason;
  const bytes = await folderArchive(world.files, folder, code);
  return {
    kind: "packed",
    folder,
    bytes,
    sha256: sha256Of(bytes),
    left: left.sort(),
  };
};

export const leftWords = (
  packed: Extract<OwnPacked, { readonly kind: "packed" }>,
): string =>
  `your folder ${packed.folder} links to ${packed.left.join(", ")} outside itself, and only what is inside it is handed to another machine`;

export const ownPacked =
  (
    world: Pick<World, "files" | "processes" | "env">,
    folders: () => readonly string[],
  ): Own =>
  async (signal) => {
    const [folder] = folders();
    if (folder === undefined) return { kind: "none" };
    try {
      return await packed(world, folder, signal);
    } catch (error) {
      if (signal.aborted) throw error;
      return {
        kind: "refused",
        folder,
        why: `your folder ${folder} was not packed for another machine: ${thrownWords(error)}`,
      };
    }
  };
