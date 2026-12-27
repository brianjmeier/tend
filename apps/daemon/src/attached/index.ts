import {
  decodeWith,
  FileId,
  isImage,
  isOneWord,
  ONE_WORD,
  struct,
  text,
  whole,
  words,
  type Appended,
  type Begun,
  type Completed,
  type Discarded,
  type FileFacts,
  type KeptFile,
  type TendyId,
  type UploadId,
} from "../../../../packages/protocol/src/index";
import type { Attachment } from "../../../../packages/programs/src/index";
import {
  FileError,
  sleep,
  type Timers,
  type World,
} from "../../../../packages/world/src/index";
import { serially } from "../scope/serial";

export const UNSENT_KEPT_MS = 24 * 60 * 60 * 1000;
export const STORE_BYTES = 2 * 1024 * 1024 * 1024;
export const FREE_FLOOR_BYTES = 1024 * 1024 * 1024;
export const SWEEP_MS = 60 * 60 * 1000;
export const IDLE_UPLOAD_MS = 10 * 60 * 1000;
export const QUIET_SHARE_MS = 60 * 1000;
export const INLINE_IMAGE_BYTES = 8 * 1024 * 1024;
export const INLINE_IMAGES_BYTES = 32 * 1024 * 1024;

const NAME_LIMIT = 255;
const READ_BATCH = 16;
const FOLDER = "files";
const SIDE = ".json";
const PART = ".part";

export type Kept = "unsent" | "sent" | "back";

type Side = {
  readonly name: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly uploadedAt: number;
  readonly kept: "open" | Kept;
};

const side = struct<Side>({
  name: text,
  mimeType: text,
  sizeBytes: whole,
  uploadedAt: whole,
  kept: words<Side["kept"]>(["open", "unsent", "sent", "back"]),
});

export type HeldFile = KeptFile & { readonly path: string };

export type Held =
  | { readonly kind: "held"; readonly files: readonly HeldFile[] }
  | { readonly kind: "refused"; readonly why: string };

export type Prepared =
  | { readonly kind: "ready"; readonly attachments: readonly Attachment[] }
  | { readonly kind: "refused"; readonly why: string };

export type Attached = {
  begin(tendy: TendyId, upload: UploadId, facts: FileFacts): Promise<Begun>;
  append(
    tendy: TendyId,
    upload: UploadId,
    offset: number,
    bytes: Uint8Array,
  ): Promise<Appended>;
  complete(tendy: TendyId, upload: UploadId): Promise<Completed>;
  stop(tendy: TendyId, upload: UploadId): Promise<Discarded>;
  discard(tendy: TendyId, file: FileId): Promise<Discarded>;
  held(tendy: TendyId, files: readonly FileId[]): Promise<Held>;
  mark(
    tendy: TendyId,
    files: readonly FileId[],
    kept: "sent" | "back",
  ): Promise<void>;
  prepare(tendy: TendyId, files: readonly KeptFile[]): Promise<Prepared>;
  /** Says the person has sent this upload already, though its words come once it is whole, and how often they had pressed Stop by then. Said again, it is still sent when it was first. */
  sending(tendy: TendyId, upload: UploadId, stops: number): Promise<void>;
  /** How often the person had pressed Stop when they sent the first of these, or null when Tend does not know, as for an upload begun before Tend last started. */
  stopsWhenSent(files: readonly FileId[]): number | null;
  /** Says the words these files belong to are here. */
  arrived(files: readonly FileId[]): void;
  /** What the person sent and is still coming, until nothing of it has come for a minute. */
  onTheirWay(tendy: TendyId): readonly FileFacts[];
  inlines(files: readonly KeptFile[]): readonly boolean[];
  sweep(): Promise<void>;
};

type Coming = {
  readonly tendy: TendyId;
  readonly facts: FileFacts;
  touchedAt: number;
};

const hasLineBreak = (value: string): boolean => /[\0\r\n]/.test(value);

const badLine = (value: string): boolean =>
  value.trim() === "" || value.length > NAME_LIMIT || hasLineBreak(value);

const factsRefusal = (facts: FileFacts): string | null => {
  if (badLine(facts.name))
    return `An uploaded file needs a file name of at most ${NAME_LIMIT} characters.`;
  if (badLine(facts.mimeType))
    return `An uploaded file needs a MIME type of at most ${NAME_LIMIT} characters.`;
  if (facts.sizeBytes <= 0) return "An uploaded file cannot be empty.";
  return null;
};

const safeExtension = (name: string): string => {
  const dot = name.lastIndexOf(".");
  const extension = dot <= 0 ? "" : name.slice(dot).toLowerCase();
  return /^\.[a-z0-9]{1,10}$/.test(extension) ? extension : ".bin";
};

const BAD_UPLOAD = `An upload's id is ${ONE_WORD}.`;
const OTHER_FILE = "Another file is already being uploaded under this id.";
const NO_UPLOAD = "This upload is no longer open. Attach the file again.";
const MISMATCH = "The uploaded file bytes do not match its declared size.";
const FULL =
  "This machine's attachment storage allowance is full. Remove attachments or Tendies before uploading another file.";
const LOW =
  "This machine is too low on free storage to accept another attachment.";

const notKept = (tendy: TendyId, file: string): string =>
  `Tend keeps no file ${file} for ${tendy}.`;

const refusedWith = (why: string) =>
  ({ kind: "refused", refusal: { kind: { kind: "invalid" }, why } }) as const;

const NOT_OPEN = {
  kind: "refused",
  refusal: { kind: { kind: "gone" }, why: NO_UPLOAD },
} as const;

const sameFacts = (side: Side, facts: FileFacts): boolean =>
  side.name === facts.name &&
  side.mimeType === facts.mimeType &&
  side.sizeBytes === facts.sizeBytes;

const uploadedAs = (file: string): string => file.split(".", 1)[0]!;

const missing = (error: unknown): boolean =>
  error instanceof FileError && error.kind === "missing";

const inlinesOf = (
  files: readonly { readonly mimeType: string; readonly sizeBytes: number }[],
): readonly boolean[] => {
  let inlined = 0;
  return files.map((file) => {
    const inline =
      isImage(file) &&
      file.sizeBytes <= INLINE_IMAGE_BYTES &&
      inlined + file.sizeBytes <= INLINE_IMAGES_BYTES;
    if (inline) inlined += file.sizeBytes;
    return inline;
  });
};

export const attached = (
  world: Pick<World, "files" | "clock">,
  under: string,
): Attached => {
  const { files, clock } = world;
  const coming = new Map<FileId, Coming>();
  const begunHere = new Set<FileId>();
  /** By file, how often the person had pressed Stop when it was first sent, or null when that is not known. It outlives the pieces, which their sender can send again. */
  const sentWith = new Map<FileId, number | null>();
  const serial = serially();

  const folderOf = (tendy: TendyId): string => `${under}/${tendy}/${FOLDER}`;
  const pathOf = (tendy: TendyId, id: string): string =>
    `${folderOf(tendy)}/${id}`;
  const sideOf = (tendy: TendyId, id: string): string =>
    `${folderOf(tendy)}/.${id}${SIDE}`;
  const partOf = (tendy: TendyId, id: string): string =>
    `${folderOf(tendy)}/.${id}${PART}`;

  const listed = async (path: string): Promise<readonly string[]> => {
    try {
      return await files.list(path);
    } catch (error) {
      if (missing(error)) return [];
      throw error;
    }
  };

  const readSide = async (tendy: TendyId, id: string): Promise<Side | null> => {
    try {
      const read = decodeWith(
        side,
        JSON.parse(
          new TextDecoder().decode(await files.read(sideOf(tendy, id))),
        ),
      );
      return read.kind === "decoded" ? read.value : null;
    } catch (error) {
      if (missing(error) || error instanceof SyntaxError) return null;
      throw error;
    }
  };

  const writeSide = (tendy: TendyId, id: string, kept: Side): Promise<void> =>
    files.writePrivate(
      sideOf(tendy, id),
      new TextEncoder().encode(JSON.stringify(kept)),
    );

  const forgotten = (id: FileId): void => {
    coming.delete(id);
    begunHere.delete(id);
    sentWith.delete(id);
  };

  const remove = async (tendy: TendyId, id: string): Promise<void> => {
    coming.delete(FileId.spelled(id));
    await files.remove(partOf(tendy, id));
    await files.remove(pathOf(tendy, id));
    await files.remove(sideOf(tendy, id));
  };

  const tendies = async (): Promise<readonly TendyId[]> =>
    (await listed(under)).map(
      (path) => path.slice(under.length + 1) as TendyId,
    );

  const keptIds = async (tendy: TendyId): Promise<readonly string[]> =>
    (await listed(folderOf(tendy)))
      .map((path) => path.slice(folderOf(tendy).length + 1))
      .filter((name) => name.startsWith(".") && name.endsWith(SIDE))
      .map((name) => name.slice(1, -SIDE.length));

  const receivedOf = async (tendy: TendyId, id: string): Promise<number> =>
    (await files.size(partOf(tendy, id))) ??
    (await files.size(pathOf(tendy, id))) ??
    0;

  const stored = async (): Promise<{
    readonly taken: number;
    readonly coming: number;
  }> => {
    let taken = 0;
    let coming = 0;
    for (const tendy of await tendies()) {
      const ids = await keptIds(tendy);
      const measure = async (id: string) => {
        const kept = await readSide(tendy, id);
        const here = await receivedOf(tendy, id);
        const whole = kept?.kept === "open" ? kept.sizeBytes : here;
        return { whole, here };
      };
      for (let start = 0; start < ids.length; start += READ_BATCH) {
        const batch = ids.slice(start, start + READ_BATCH);
        // Finish all reads before the next upload, reporting errors in file order.
        const sizes = await Promise.allSettled(batch.map(measure));
        for (const size of sizes) {
          if (size.status === "rejected") throw size.reason;
          const { whole, here } = size.value;
          taken += whole;
          coming += whole - here;
        }
      }
    }
    return { taken, coming };
  };

  /** Room for a file, once uploads nobody has gone on with for a while have made way: whoever sends one still has it. */
  const roomFor = async (sizeBytes: number): Promise<string | null> => {
    const wanting = async (): Promise<string | null> => {
      const { taken, coming } = await stored();
      if (taken + sizeBytes > STORE_BYTES) return FULL;
      await files.createDirAll(under);
      const free = await files.free(under);
      return free - coming - sizeBytes < FREE_FLOOR_BYTES ? LOW : null;
    };
    const why = await wanting();
    if (why === null) return null;
    for (const tendy of await tendies())
      for (const id of await keptIds(tendy)) {
        const kept = await readSide(tendy, id);
        if (
          kept?.kept === "open" &&
          clock.now() - kept.uploadedAt > IDLE_UPLOAD_MS
        )
          await setAside(tendy, id);
      }
    return wanting();
  };

  const touched = (id: FileId): void => {
    const one = coming.get(id);
    if (one !== undefined) one.touchedAt = clock.now();
  };

  /** Drops an upload its sender may still go on with. */
  const setAside = async (tendy: TendyId, id: string): Promise<void> => {
    const file = FileId.spelled(id);
    if (!begunHere.has(file) && !sentWith.has(file)) sentWith.set(file, null);
    await remove(tendy, id);
  };

  type Upload = { readonly id: FileId; readonly side: Side };

  const uploadOf = async (
    tendy: TendyId,
    upload: UploadId,
  ): Promise<Upload | null> => {
    const id = (await keptIds(tendy)).find((one) => uploadedAs(one) === upload);
    const kept = id === undefined ? null : await readSide(tendy, id);
    return id === undefined || kept === null
      ? null
      : { id: FileId.spelled(id), side: kept };
  };

  const strayParts = async (): Promise<void> => {
    for (const tendy of await tendies()) {
      const kept = new Set(
        (await keptIds(tendy)).map((id) => partOf(tendy, id)),
      );
      for (const path of await listed(folderOf(tendy))) {
        if (path.endsWith(PART) && !kept.has(path)) await files.remove(path);
      }
    }
  };

  const held = async (
    tendy: TendyId,
    wanted: readonly FileId[],
  ): Promise<Held> => {
    const found: HeldFile[] = [];
    for (const id of wanted) {
      const kept = await readSide(tendy, id);
      const size = kept === null ? null : await files.size(pathOf(tendy, id));
      if (kept === null || size !== kept.sizeBytes)
        return { kind: "refused", why: notKept(tendy, id) };
      found.push({
        id,
        name: kept.name,
        mimeType: kept.mimeType,
        sizeBytes: kept.sizeBytes,
        path: pathOf(tendy, id),
      });
    }
    return { kind: "held", files: found };
  };

  const discarded = async (
    tendy: TendyId,
    id: string,
    kept: Side,
  ): Promise<Discarded> => {
    if (kept.kept === "sent")
      return refusedWith(
        `${kept.name} was sent, and it stays while ${tendy} is kept.`,
      );
    forgotten(FileId.spelled(id));
    await remove(tendy, id);
    return { kind: "discarded" };
  };

  return {
    begin: (tendy, token, facts) =>
      serial(async (): Promise<Begun> => {
        if (!isOneWord(token)) return refusedWith(BAD_UPLOAD);
        const refusal = factsRefusal(facts);
        if (refusal !== null) return refusedWith(refusal);
        const known = await uploadOf(tendy, token);
        if (known !== null)
          return sameFacts(known.side, facts)
            ? { kind: "begun", received: await receivedOf(tendy, known.id) }
            : refusedWith(OTHER_FILE);
        const full = await roomFor(facts.sizeBytes);
        if (full !== null) return refusedWith(full);
        const id = FileId.spelled(`${token}${safeExtension(facts.name)}`);
        begunHere.add(id);
        await writeSide(tendy, id, {
          ...facts,
          uploadedAt: clock.now(),
          kept: "open",
        });
        return { kind: "begun", received: 0 };
      }),
    append: (tendy, token, offset, bytes) =>
      serial(async (): Promise<Appended> => {
        const upload = await uploadOf(tendy, token);
        if (upload === null) return NOT_OPEN;
        const received = await receivedOf(tendy, upload.id);
        if (upload.side.kept !== "open" || offset !== received)
          return { kind: "appended", received };
        if (
          bytes.byteLength === 0 ||
          received + bytes.byteLength > upload.side.sizeBytes
        )
          return refusedWith(MISMATCH);
        await files.appendPrivate(partOf(tendy, upload.id), bytes);
        touched(upload.id);
        await writeSide(tendy, upload.id, {
          ...upload.side,
          uploadedAt: clock.now(),
        });
        return { kind: "appended", received: received + bytes.byteLength };
      }),
    complete: (tendy, token) =>
      serial(async (): Promise<Completed> => {
        const upload = await uploadOf(tendy, token);
        if (upload === null) return NOT_OPEN;
        const { id, side: kept } = upload;
        if (kept.kept === "open") {
          if ((await receivedOf(tendy, id)) !== kept.sizeBytes)
            return refusedWith(MISMATCH);
          if ((await files.size(partOf(tendy, id))) !== null)
            await files.rename(partOf(tendy, id), pathOf(tendy, id));
          await writeSide(tendy, id, {
            ...kept,
            uploadedAt: clock.now(),
            kept: "unsent",
          });
          touched(id);
        }
        return {
          kind: "kept",
          file: {
            id,
            name: kept.name,
            mimeType: kept.mimeType,
            sizeBytes: kept.sizeBytes,
          },
        };
      }),
    stop: (tendy, token) =>
      serial(async (): Promise<Discarded> => {
        const upload = await uploadOf(tendy, token);
        if (upload !== null) return discarded(tendy, upload.id, upload.side);
        for (const id of [...sentWith.keys()])
          if (uploadedAs(id) === token) forgotten(id);
        return { kind: "discarded" };
      }),
    discard: (tendy, file) =>
      serial(async (): Promise<Discarded> => {
        const kept = await readSide(tendy, file);
        return kept === null
          ? refusedWith(notKept(tendy, file))
          : discarded(tendy, file, kept);
      }),
    held: (tendy, wanted) => serial(() => held(tendy, wanted)),
    mark: (tendy, marked, kept) =>
      serial(async () => {
        for (const id of marked) {
          forgotten(id);
          const was = await readSide(tendy, id);
          if (was !== null && was.kept !== kept)
            await writeSide(tendy, id, { ...was, kept });
        }
      }),
    prepare: async (tendy, given) => {
      const found = await serial(() =>
        held(
          tendy,
          given.map((file) => file.id),
        ),
      );
      if (found.kind === "refused") return found;
      const inline = inlinesOf(found.files);
      const attachments: Attachment[] = [];
      for (const [at, file] of found.files.entries()) {
        const base64 =
          inline[at] === true
            ? Buffer.from(await files.read(file.path)).toString("base64")
            : null;
        attachments.push({
          name: file.name,
          mimeType: file.mimeType,
          sizeBytes: file.sizeBytes,
          path: file.path,
          base64,
        });
      }
      return { kind: "ready", attachments };
    },
    sending: (tendy, token, stops) =>
      serial(async () => {
        const upload = await uploadOf(tendy, token);
        if (upload === null || upload.side.kept === "sent") return;
        const { id, side: facts } = upload;
        const { name, mimeType, sizeBytes } = facts;
        coming.set(id, {
          tendy,
          facts: { name, mimeType, sizeBytes },
          touchedAt: clock.now(),
        });
        if (!sentWith.has(id))
          sentWith.set(id, begunHere.has(id) ? stops : null);
      }),
    stopsWhenSent: (sent) => {
      const stops = sent.flatMap((id) => sentWith.get(id) ?? []);
      return stops.length === sent.length ? Math.min(...stops) : null;
    },
    arrived: (here) => here.forEach((id) => coming.delete(id)),
    onTheirWay: (tendy) => {
      const sent = [...coming.values()].filter((one) => one.tendy === tendy);
      const last = Math.max(...sent.map((one) => one.touchedAt));
      return clock.now() - last > QUIET_SHARE_MS
        ? []
        : sent.map(({ facts }) => facts);
    },
    inlines: inlinesOf,
    sweep: () =>
      serial(async () => {
        await strayParts();
        for (const tendy of await tendies()) {
          for (const id of await keptIds(tendy)) {
            const kept = await readSide(tendy, id);
            if (
              kept !== null &&
              (kept.kept === "open" || kept.kept === "unsent") &&
              clock.now() - kept.uploadedAt > UNSENT_KEPT_MS
            )
              await setAside(tendy, id);
          }
        }
      }),
  };
};

export const sweepEvery = async (
  store: Pick<Attached, "sweep">,
  timers: Timers,
  report: (what: string, error: unknown) => void,
  signal: AbortSignal,
): Promise<void> => {
  while (!signal.aborted) {
    await store
      .sweep()
      .catch((error: unknown) =>
        report("sweeping the files given to Tendies", error),
      );
    await sleep(timers, SWEEP_MS, signal).catch(() => undefined);
  }
};
