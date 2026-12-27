import type { SettingId } from "../../../../packages/protocol/src/index";
import { hexOf, type Files } from "../../../../packages/world/src/index";
import type { SecretStore } from "./index";

const encoder = new TextEncoder();

const decoder = new TextDecoder();

const isDraft = (name: string): boolean =>
  name.startsWith(".") && name.endsWith(".tmp");

const OWN_DRAFT = /^\.[0-9a-f]+\./;

export const fileSecretStore = (
  files: Pick<Files, "read" | "writePrivate" | "remove" | "kind" | "list">,
  folder: string,
): SecretStore => {
  const nameOf = (id: SettingId): string => hexOf(encoder.encode(id));
  const pathOf = (id: SettingId): string => `${folder}/${nameOf(id)}`;
  const removeDrafts = async (of: (name: string) => boolean): Promise<void> => {
    if ((await files.kind(folder)).kind !== "folder") return;
    const names = (await files.list(folder)).map((path) =>
      path.slice(path.lastIndexOf("/") + 1),
    );
    await Promise.all(
      names
        .filter((name) => isDraft(name) && of(name))
        .map((name) => files.remove(`${folder}/${name}`)),
    );
  };
  let swept: Promise<void> | null = null;
  const opened = (): Promise<void> =>
    (swept ??= removeDrafts((name) => OWN_DRAFT.test(name)));
  return {
    read: async (id) => {
      await opened();
      return (await files.kind(pathOf(id))).kind === "file"
        ? decoder.decode(await files.read(pathOf(id)))
        : null;
    },
    keep: async (id, value) => {
      await opened();
      await files.writePrivate(pathOf(id), encoder.encode(value));
    },
    remove: async (id) => {
      await opened();
      await files.remove(pathOf(id));
      await removeDrafts((name) => name.startsWith(`.${nameOf(id)}.`));
    },
  };
};
