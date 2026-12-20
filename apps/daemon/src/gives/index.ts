import {
  decodeWith,
  given as givenCodec,
  GIVE_LABEL_MOST,
  GIVE_MOST_BYTES,
  GIVEN_WAIT_MOST_MS,
  isGiveId,
  nullable,
  PIECE_BYTES,
  struct,
  text,
  whole,
  at as atCodec,
  type Answer,
  type At,
  type Given,
  type GivenListing,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { doneAll, refused } from "../../../../packages/tend/src/answers";
import {
  FileError,
  nameOf,
  nowAt,
  thrownWords,
  type World,
} from "../../../../packages/world/src/index";
import { FREE_FLOOR_BYTES } from "../attached/index";
import { partKey } from "../runtime/stores";
import type { Writer } from "../state/index";
import { serially } from "../scope/serial";

const FOLDER = "given";
const SIDE = ".json";
const REVISION = partKey(["gives", "revision"]);

type Side = {
  readonly name: string;
  readonly bytes: number;
  readonly named: string;
  readonly label: string | null;
  readonly at: At;
};

const side = struct<Side>({
  name: text,
  bytes: whole,
  named: text,
  label: nullable(text),
  at: atCodec,
});

export type Piece =
  | { readonly kind: "read"; readonly bytes: Uint8Array }
  | { readonly kind: "refused"; readonly why: string };

export type Gives = {
  give(
    tendy: TendyId,
    named: string,
    path: string,
    label: string | null,
  ): Promise<Answer>;
  listing(): GivenListing;
  waitFor(
    after: number,
    waitMs: number,
    signal: AbortSignal,
  ): Promise<GivenListing>;
  read(id: string, offset: number, length: number): Promise<Piece>;
  pathOf(id: string): string | null;
  forgotten(tendy: TendyId): Promise<void>;
  start(): Promise<void>;
};

export type GivesOptions = {
  readonly world: Pick<World, "files" | "clock" | "ids">;
  readonly under: string;
  readonly writer: Writer;
};

export const LABEL_WORDS = `A label is one line of at most ${GIVE_LABEL_MOST} characters.`;

const gigabytes = (bytes: number): string =>
  `${(bytes / GIVE_MOST_BYTES).toFixed(1)} GB`;

const missing = (error: unknown): boolean =>
  error instanceof FileError && error.kind === "missing";

const labelRefusal = (label: string | null): string | null =>
  label !== null && (label.length > GIVE_LABEL_MOST || /[\0\r\n]/.test(label))
    ? LABEL_WORDS
    : null;

const ordered = (one: Given, other: Given): number =>
  one.at.localeCompare(other.at) || one.id.localeCompare(other.id);

export const gives = (options: GivesOptions): Gives => {
  const { world, under, writer } = options;
  const { files, clock, ids } = world;
  const kept = new Map<string, Given>();
  const waiters = new Set<() => void>();
  let revision = 0;
  const serial = serially();

  const folderOf = (tendy: TendyId): string => `${under}/${tendy}/${FOLDER}`;
  const copyOf = (tendy: TendyId, id: string): string =>
    `${folderOf(tendy)}/${id}`;
  const sideOf = (tendy: TendyId, id: string): string =>
    `${folderOf(tendy)}/.${id}${SIDE}`;

  const listing = (): GivenListing => ({
    revision,
    files: [...kept.values()].sort(ordered),
  });

  const moved = async (): Promise<void> => {
    const next = revision + 1;
    await writer.commit(() => new Map([[REVISION, next]]));
    revision = next;
    for (const wake of [...waiters]) wake();
  };

  const kindThrough = async (
    path: string,
  ): Promise<"file" | "folder" | "other" | "missing"> => {
    const found = await files.kind(path);
    if (found.kind !== "symlink") return found.kind;
    try {
      const target = (await files.kind(await files.canonicalize(path))).kind;
      return target === "symlink" ? "other" : target;
    } catch (error) {
      if (missing(error)) return "missing";
      throw error;
    }
  };

  const checked = async (
    path: string,
    label: string | null,
  ): Promise<string | null> => {
    const labelled = labelRefusal(label);
    if (labelled !== null) return labelled;
    if (!path.startsWith("/"))
      return `Give the file's absolute path, such as /tmp/out/sheet.xlsx; ${JSON.stringify(path)} is relative.`;
    const kind = await kindThrough(path);
    if (kind === "missing")
      return `No file at ${path}: check the path, then give it again.`;
    if (kind === "folder")
      return `${path} is a folder; zip it first (zip -r out.zip folder), then give the zip.`;
    if (kind !== "file")
      return `${path} is not a regular file; give a regular file.`;
    const size = (await files.size(path)) ?? 0;
    if (size > GIVE_MOST_BYTES)
      return `${path} is ${gigabytes(size)}, over 1 GB: split it or compress it, then give the parts.`;
    await files.createDirAll(under);
    if ((await files.free(under)) - size < FREE_FLOOR_BYTES)
      return `This machine is too low on free storage to keep a copy of ${path}: free some space, then give it again.`;
    return null;
  };

  const keep = async (
    tendy: TendyId,
    named: string,
    path: string,
    label: string | null,
  ): Promise<Answer> => {
    const refusal = await checked(path, label);
    if (refusal !== null) return refused("invalid", refusal);
    const id = ids.mint();
    const copy = copyOf(tendy, id);
    const copied = await files
      .copyPrivate(path, copy, GIVE_MOST_BYTES)
      .catch((error: unknown) =>
        missing(error)
          ? ({ kind: "missing" } as const)
          : ({ kind: "unreadable" } as const),
      );
    if (copied.kind === "missing")
      return refused(
        "invalid",
        `No file at ${path}: check the path, then give it again.`,
      );
    if (copied.kind === "unreadable")
      return refused(
        "invalid",
        `Tend cannot read ${path}: make it readable (chmod u+r), then give it again.`,
      );
    if (copied.kind === "over")
      return refused(
        "invalid",
        `${path} grew past 1 GB while Tend copied it: split it or compress it, then give the parts.`,
      );
    const one: Given = {
      id,
      name: nameOf(path),
      bytes: copied.bytes,
      tendy,
      named,
      label,
      at: nowAt(clock),
    };
    try {
      await files.writePrivate(
        sideOf(tendy, id),
        new TextEncoder().encode(
          JSON.stringify({
            name: one.name,
            bytes: one.bytes,
            named,
            label,
            at: one.at,
          }),
        ),
      );
      kept.set(id, one);
      await moved();
    } catch (error) {
      kept.delete(id);
      await files.remove(copy);
      await files.remove(sideOf(tendy, id));
      return refused(
        "unreachable",
        `Tend could not keep a copy of ${path}: ${thrownWords(error)}`,
      );
    }
    return doneAll({ id, name: one.name, bytes: one.bytes });
  };

  const waitFor = (
    after: number,
    waitMs: number,
    signal: AbortSignal,
  ): Promise<GivenListing> => {
    if (revision !== after || signal.aborted) return Promise.resolve(listing());
    return new Promise((resolve) => {
      const wake = (): void => {
        waiters.delete(wake);
        clock.clearTimeout(timer);
        signal.removeEventListener("abort", wake);
        resolve(listing());
      };
      const timer = clock.setTimeout(
        wake,
        Math.min(waitMs, GIVEN_WAIT_MOST_MS),
      );
      waiters.add(wake);
      signal.addEventListener("abort", wake, { once: true });
    });
  };

  const read = async (
    id: string,
    offset: number,
    length: number,
  ): Promise<Piece> => {
    const one = kept.get(id);
    if (one === undefined)
      return {
        kind: "refused",
        why: "That given file is no longer kept: its Tendy was forgotten.",
      };
    if (offset >= Math.max(one.bytes, 1))
      return {
        kind: "refused",
        why: `Offset ${offset} is past the end of ${one.name}.`,
      };
    const bounded = Math.max(
      1,
      Math.min(length, PIECE_BYTES, one.bytes - offset),
    );
    return {
      kind: "read",
      bytes: await files.readRange(copyOf(one.tendy, id), offset, bounded),
    };
  };

  const listed = async (path: string): Promise<readonly string[]> => {
    try {
      return await files.list(path);
    } catch (error) {
      if (missing(error) || error instanceof FileError) return [];
      throw error;
    }
  };

  const sideAt = async (tendy: TendyId, id: string): Promise<Given | null> => {
    try {
      const read = decodeWith(
        side,
        JSON.parse(
          new TextDecoder().decode(await files.read(sideOf(tendy, id))),
        ),
      );
      if (
        read.kind !== "decoded" ||
        (await files.size(copyOf(tendy, id))) !== read.value.bytes
      )
        return null;
      const one = decodeWith(givenCodec, { id, tendy, ...read.value });
      return one.kind === "decoded" ? one.value : null;
    } catch (error) {
      if (missing(error) || error instanceof SyntaxError) return null;
      throw error;
    }
  };

  const start = (): Promise<void> =>
    serial(async () => {
      const written = writer.doc().part(REVISION);
      revision = typeof written === "number" ? written : 0;
      for (const folder of await listed(under)) {
        const tendy = folder.slice(under.length + 1) as TendyId;
        const sides = (await listed(`${folder}/${FOLDER}`))
          .map((path) => nameOf(path))
          .filter((name) => name.startsWith(".") && name.endsWith(SIDE));
        for (const name of sides) {
          const id = name.slice(1, -SIDE.length);
          const one = isGiveId(id) ? await sideAt(tendy, id) : null;
          if (one !== null) kept.set(id, one);
        }
      }
    });

  return {
    give: (tendy, named, path, label) =>
      serial(() => keep(tendy, named, path, label)),
    listing,
    waitFor,
    read,
    pathOf: (id) => {
      const one = kept.get(id);
      return one === undefined ? null : copyOf(one.tendy, id);
    },
    forgotten: (tendy) =>
      serial(async () => {
        const gone = [...kept.values()].filter((one) => one.tendy === tendy);
        await files.remove(folderOf(tendy));
        if (gone.length === 0) return;
        for (const one of gone) kept.delete(one.id);
        await moved();
      }),
    start,
  };
};
