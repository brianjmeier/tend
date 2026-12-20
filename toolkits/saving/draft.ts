import {
  decodeWith,
  done,
  hexOf,
  list,
  refused,
  struct,
  text,
  thrownWords,
  saveKey,
  savePaths,
  saveExplanation,
  MAX_SAVE_BYTES,
  SAVE_REVIEW,
  type Answer,
  type CodeHere,
  type SaveEdit,
  type Tend,
  type TendyId,
} from "tend";

const utf8 = new TextEncoder();
const hash = async (tend: Tend, bytes: Uint8Array) =>
  hexOf(await tend.world.crypto.digest(bytes));
const draftKey = (id: TendyId) => `draft-${id}`;
const draft = struct<{
  readonly source: string;
  readonly folder: string;
  readonly base: readonly { readonly path: string; readonly hash: string }[];
}>({
  source: text,
  folder: text,
  base: list(
    struct<{ readonly path: string; readonly hash: string }>({
      path: text,
      hash: text,
    }),
  ),
});

const readDraft = async (tend: Tend, id: TendyId) => {
  const value = await tend.store.get(draftKey(id));
  if (value === null) return null;
  const result = decodeWith(draft, value);
  if (result.kind === "refused")
    throw new Error("The saved draft record is unreadable.");
  return result.value;
};

// Keep a private copy outside the watched folder. Only the files named in
// saving.propose travel back, with their original fingerprints.
export const draftFor = async (tend: Tend, code: CodeHere): Promise<string> => {
  if (
    tend.caller.kind !== "tendy" ||
    tend.folder.kind !== "folder" ||
    code.yours.kind === "unnamed"
  )
    throw new Error(
      "Choose your folder on the computer you sit at before starting a draft.",
    );
  const id = tend.caller.who.tendy;
  const files = tend.world.files;
  const origin = code.yours.folder;
  const source = code.yours.from === "handed" ? code.copy : origin;
  if (!source)
    throw new Error("The linked copy is not ready. Reconnect and try again.");
  const folder =
    tend.folder.path + "/drafts/" + id + "/" + tend.world.ids.mint();
  const base: { path: string; hash: string }[] = [];
  const copy = async (path: string): Promise<void> => {
    const src = source + "/" + path;
    const kind = (await files.kind(src)).kind;
    if (kind === "missing" && (path === "roles" || path === "toolkits")) return;
    if (kind === "folder") {
      await files.createDirAll(folder + "/" + path);
      for (const child of await files.list(src)) {
        const name = child.slice(src.length + 1);
        if (
          !name.startsWith(".") &&
          !["node_modules", "target", "dist"].includes(name)
        )
          await copy(path + "/" + name);
      }
      return;
    }
    if (kind !== "file")
      throw new Error(
        "Cannot copy " + path + " into a draft. Use regular files.",
      );
    const bytes = await files.read(src);
    await files.writePrivate(folder + "/" + path, bytes);
    base.push({ path, hash: await hash(tend, bytes) });
  };
  try {
    for (const name of ["roles", "toolkits"]) {
      await files.createDirAll(folder + "/" + name);
      await copy(name);
    }
    await files.createDirAll(folder + "/.tend");
    await files.symlink(code.sdk, folder + "/.tend/sdk");
    await files.writePrivate(
      folder + "/tsconfig.json",
      utf8.encode(
        JSON.stringify({
          extends: "./.tend/sdk/tsconfig.json",
          include: ["toolkits", "roles"],
        }) + "\n",
      ),
    );
    const put = await tend.store.put(draftKey(id), {
      source: origin,
      folder,
      base,
    });
    if (put.kind !== "written")
      throw new Error("Tend stopped before it could keep this draft.");
    return folder;
  } catch (error) {
    await files.remove(folder);
    throw error;
  }
};

const changedFile = async (tend: Tend, folder: string, path: string) => {
  const files = tend.world.files;
  let at = folder;
  for (const segment of path.split("/")) {
    if ((await files.kind(at)).kind !== "folder")
      throw new Error("A directory in " + path + " is missing or is a link.");
    at += "/" + segment;
  }
  if ((await files.kind(at)).kind !== "file")
    throw new Error(path + " must be a regular file in your draft.");
  if (((await files.size(at)) ?? 0) > MAX_SAVE_BYTES)
    throw new Error(path + " is too large.");
  const bytes = await files.read(at);
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
    bytes,
  );
};

export const propose = async (
  tend: Tend,
  paths: readonly string[],
  explanation: unknown,
): Promise<Answer> => {
  if (tend.caller.kind !== "tendy")
    return refused("denied", "Only a Tendy can propose a draft.");
  const explained = decodeWith(saveExplanation, explanation);
  if (explained.kind === "refused")
    return refused(
      "invalid",
      "Explain the change before asking the person to save it. " +
        explained.why,
    );
  if (!savePaths(paths))
    return refused(
      "invalid",
      "Choose 1 to 64 different files under toolkits/ or roles/.",
    );
  const id = tend.caller.who.tendy;
  try {
    const was = await readDraft(tend, id);
    if (!was)
      return refused("invalid", "Call saving.draft first to make your draft.");
    const edits: SaveEdit[] = [];
    let size = 0;
    for (const path of paths) {
      const after = await changedFile(tend, was.folder, path);
      const before = was.base.find((one) => one.path === path)?.hash ?? null;
      const bytes = utf8.encode(after);
      if (before === (await hash(tend, bytes))) continue;
      size += bytes.length;
      if (size > MAX_SAVE_BYTES || after.includes("\0"))
        return refused("invalid", "Send up to 256 KiB of text at a time.");
      edits.push({ path, before, after });
    }
    if (!edits.length)
      return refused("invalid", "None of the named files changed.");
    const revision = "Draft " + tend.world.ids.mint().slice(0, 12);
    const previous = await tend.store.get(saveKey(id));
    const put = await tend.store.put(saveKey(id), {
      folder: was.source,
      explanation: explained.value,
      revision,
      edits,
    });
    if (put.kind !== "written")
      return refused("unreachable", "The draft was not kept.");
    const shown = await tend.show({
      key: SAVE_REVIEW,
      what: explained.value.title,
      context: revision,
      at: { kind: "none" },
    });
    if (shown.kind === "refused") {
      await tend.store.update(saveKey(id), (current) => {
        if (
          current &&
          typeof current === "object" &&
          "revision" in current &&
          current.revision === revision
        )
          return previous;
        return current;
      });
    }
    return shown.kind === "done"
      ? done(
          "proposed",
          "Your explanation and the optional diff are on your board. Nothing has been saved yet. Wait for the person to approve or drop this draft. Role assignments require a separate settings change through Home.",
        )
      : shown;
  } catch (error) {
    return refused("invalid", thrownWords(error));
  }
};

export const endDraft = async (tend: Tend, id: TendyId) => {
  if (tend.folder.kind !== "folder" || !(await readDraft(tend, id))) return;
  await tend.world.files.remove(tend.folder.path + "/drafts/" + id);
  await tend.store.transact(
    () =>
      new Map([
        [draftKey(id), null],
        [saveKey(id), null],
      ]),
  );
};
