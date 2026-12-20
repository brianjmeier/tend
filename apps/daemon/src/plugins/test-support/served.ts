import type { Files } from "../../../../../packages/world/src/index";
import type { FolderRefusal } from "../../../../../packages/protocol/src/index";
import type { Serving } from "../index";

const DEFAULT = /^export default (\S+)$/;

const THROWS = /^throw (.+)$/;

type Read = {
  readonly ids: readonly string[];
  readonly refused: readonly FolderRefusal[];
};

const readUnder = async (
  files: Files,
  folder: string,
  at: string,
): Promise<Read> => {
  const kind = (await files.kind(at)).kind;
  if (kind === "folder") {
    const each = await Promise.all(
      (await files.list(at)).map((child) => readUnder(files, folder, child)),
    );
    return {
      ids: each.flatMap((one) => one.ids),
      refused: each.flatMap((one) => one.refused),
    };
  }
  if (kind !== "file") return { ids: [], refused: [] };
  const text = new TextDecoder().decode(await files.read(at));
  const thrown = THROWS.exec(text);
  if (thrown !== null)
    return {
      ids: [],
      refused: [
        {
          name: at.slice(folder.length + 1).replace(/\/index\.ts$/, ""),
          why: thrown[1]!,
        },
      ],
    };
  const read = DEFAULT.exec(text);
  return { ids: read === null ? [] : [read[1]!], refused: [] };
};

const once = (ids: readonly string[]): readonly string[] =>
  ids.filter((id) => ids.indexOf(id) === ids.lastIndexOf(id)).sort();

export const servedIn =
  (files: Files) =>
  async (folder: string): Promise<Serving> => {
    const [toolkits, roles] = [`${folder}/toolkits`, `${folder}/roles`];
    if (
      (await files.kind(toolkits)).kind !== "folder" &&
      (await files.kind(roles)).kind !== "folder"
    )
      return {
        kind: "refused",
        why: `${folder} holds neither toolkits/ nor roles/`,
      };
    const [kits, held] = [
      await readUnder(files, folder, toolkits),
      await readUnder(files, folder, roles),
    ];
    return {
      kind: "served",
      toolkits: once(kits.ids),
      roles: once(held.ids),
      refused: [...kits.refused, ...held.refused],
    };
  };
