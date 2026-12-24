import {
  decodeWith,
  list,
  struct,
  text,
  TendyId,
} from "../../../../packages/protocol/src/index";
import type { Files, Ids } from "../../../../packages/world/src/index";
import { partKey } from "../runtime/stores";
import type { Writer } from "../state/index";
import type { Report } from "../scope/task";
import { pageHolds, unpacked, type Sent, type SentFile } from "./home-copy";

export const HOME_INSTALL = partKey(["roster", "installing-home"]);

type Installation = {
  readonly files: Pick<
    Files,
    | "list"
    | "kind"
    | "read"
    | "writePrivate"
    | "createDirAll"
    | "remove"
    | "rename"
  >;
  readonly writer: Writer;
  readonly conversations: string;
  readonly pages: string;
  readonly holdingPages: <T>(work: () => Promise<T>) => Promise<T>;
  readonly ids: Ids;
  readonly report: Report;
};

const journal = list(
  struct<{ id: TendyId; digest: string }>({ id: TendyId, digest: text }),
);

const digest = (sent: readonly SentFile[]) => {
  const hash = new Bun.CryptoHasher("sha256");
  for (const { path, bytes } of [...sent].sort((a, b) =>
    a.path < b.path ? -1 : a.path > b.path ? 1 : 0,
  )) {
    hash.update(JSON.stringify(path)).update("\n").update(bytes).update("\n");
  }
  return hash.digest("hex");
};

const present = async (files: Installation["files"], root: string) => {
  const paths: SentFile[] = [];
  const walk = async (folder: string): Promise<boolean> => {
    for (const path of await files.list(folder)) {
      const kind = (await files.kind(path)).kind;
      if (kind === "folder") {
        if (!(await walk(path))) return false;
      } else if (kind === "file") {
        paths.push({
          path: path.slice(root.length + 1),
          bytes: Buffer.from(await files.read(path)).toString("base64"),
        });
      } else return false;
    }
    return true;
  };
  return (await walk(root)) ? digest(paths) : null;
};

export const recoverHomeInstall = async ({
  files,
  writer,
  conversations,
  ids,
  report,
}: Installation) => {
  const pending = writer.doc().part(HOME_INSTALL);
  if (pending === null) return;
  const checked = decodeWith(journal, pending);
  if (
    checked.kind === "refused" ||
    !checked.value.every(
      (one) => one.id.startsWith("t-") && /^[a-f0-9]{64}$/.test(one.digest),
    )
  )
    throw new Error("Unrecognized Home installation record.");
  const saved = conversations + "/.interrupted-" + ids.mint();
  for (const member of checked.value) {
    const id = member.id;
    if (writer.doc().part(partKey(["roster", "tendies", id])) !== null)
      continue;
    const folder = conversations + "/" + id;
    if (
      (await files.kind(conversations)).kind !== "folder" ||
      (await files.kind(folder)).kind !== "folder"
    )
      continue;
    if ((await present(files, folder)) !== member.digest) {
      report(
        "retaining an edited conversation after an interrupted move",
        new Error(folder),
      );
      continue;
    }
    if ((await files.kind(saved)).kind === "missing")
      await files.createDirAll(saved);
    if (
      (await files.kind(saved)).kind !== "folder" ||
      (await files.kind(saved + "/" + id)).kind !== "missing"
    )
      throw new Error("Cannot set the interrupted Home installation aside.");
    await files.rename(folder, saved + "/" + id);
  }
  await writer.commit(() => new Map([[HOME_INSTALL, null]]));
};

const keptPagesWritten = async (
  files: Installation["files"],
  pages: string,
  sent: readonly SentFile[],
): Promise<void> => {
  const kept = sent.filter(pageHolds);
  if (kept.length === 0) return;
  await files.createDirAll(pages);
  for (const page of kept)
    if ((await files.kind(`${pages}/${page.path}`)).kind === "missing")
      await files.writePrivate(
        `${pages}/${page.path}`,
        new Uint8Array(Buffer.from(page.bytes, "base64")),
      );
};

export const installHome = async (
  {
    files,
    writer,
    conversations,
    pages,
    holdingPages,
    ids,
    report,
  }: Installation,
  home: TendyId,
  sent: Sent,
  commit: () => Promise<void>,
) => {
  const stage = `${conversations}/.moving-${ids.mint()}`;
  const members = [{ id: home, files: sent.files }, ...sent.gardens];
  const undo: Array<() => Promise<void>> = [];
  let clean = true;
  let prepared = false;
  if (writer.doc().part(HOME_INSTALL) !== null)
    throw new Error("A previous Home installation needs recovery.");
  if ((await files.kind(stage)).kind !== "missing")
    throw new Error("The Home staging folder is occupied.");
  try {
    for (const member of members) {
      const target = conversations + "/" + member.id;
      const kind = (await files.kind(target)).kind;
      if (
        kind !== "missing" &&
        (kind !== "folder" || (await files.list(target)).length)
      )
        throw new Error(
          `Tend already has files for ${member.id} here. The original conversation was left in place.`,
        );
      await unpacked(files, `${stage}/incoming/${member.id}`, member.files);
    }
    const planned = members.map((one) => ({
      id: one.id,
      digest: digest(one.files),
    }));
    await writer.commit(() => new Map([[HOME_INSTALL, planned]]));
    prepared = true;
    await files.createDirAll(stage + "/prior");
    for (const { id, digest: expected } of planned) {
      const folder = `${conversations}/${id}`;
      const prior = `${stage}/prior/${id}`;
      const incoming = `${stage}/incoming/${id}`;
      if ((await files.kind(folder)).kind !== "missing") {
        await files.rename(folder, prior);
        undo.push(() => files.rename(prior, folder));
        if ((await files.list(prior)).length)
          throw new Error("The destination changed during the move.");
      }
      await files.rename(incoming, folder);
      undo.push(async () => {
        if (
          (await files.kind(folder)).kind !== "folder" ||
          (await present(files, folder)) !== expected
        )
          throw new Error("The incoming folder changed and was left in place.");
        await files.rename(folder, incoming);
      });
    }
    await holdingPages(async () => {
      await keptPagesWritten(files, pages, sent.pages);
      await commit();
    });
  } catch (error) {
    if (prepared && writer.doc().part(HOME_INSTALL) === null) {
      report("notifying observers after moving Home", error);
      return;
    }
    for (const restore of undo.reverse()) {
      try {
        await restore();
      } catch (failed) {
        clean = false;
        report(`restoring Home conversations from ${stage}`, failed);
      }
    }
    if (clean && prepared)
      await writer.commit(() => new Map([[HOME_INSTALL, null]]));
    throw error;
  } finally {
    if (clean)
      await files
        .remove(stage)
        .catch((error) =>
          report("cleaning up Home's staged conversations", error),
        );
  }
};
