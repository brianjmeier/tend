import {
  decodeWith,
  FileId,
  isImage,
  struct,
  text,
  UploadId,
  whole,
  words,
  type Appended,
  type Begun,
  type Completed,
  type Discarded,
  type FileFacts,
  type KeptFile,
  type TendyId,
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
const FOLDER = "files";
const SIDE = ".json";
const PART = ".part";

export type Kept = "unsent" | "sent" | "back";

type Side = {
  readonly name: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly uploadedAt: number;
  readonly kept: Kept;
};

const side = struct<Side>({
  name: text,
  mimeType: text,
  sizeBytes: whole,
  uploadedAt: whole,
  kept: words<Kept>(["unsent", "sent", "back"]),
});

export type HeldFile = KeptFile & { readonly path: string };

export type Held =
  | { readonly kind: "held"; readonly files: readonly HeldFile[] }
  | { readonly kind: "refused"; readonly why: string };

export type Prepared =
  | { readonly kind: "ready"; readonly attachments: readonly Attachment[] }
  | { readonly kind: "refused"; readonly why: string };

export type Attached = {
  begin(tendy: TendyId, facts: FileFacts): Promise<Begun>;
  append(
    tendy: TendyId,
    upload: UploadId,
    offset: number,
    bytes: Uint8Array,
  ): Promise<Appended>;
  complete(tendy: TendyId, upload: UploadId): Promise<Completed>;
  discard(tendy: TendyId, file: FileId): Promise<Discarded>;
  held(tendy: TendyId, files: readonly FileId[]): Promise<Held>;
  mark(
    tendy: TendyId,
    files: readonly FileId[],
    kept: "sent" | "back",
  ): Promise<void>;
  prepare(tendy: TendyId, files: readonly KeptFile[]): Promise<Prepared>;
  /** Says the person has sent this upload already, though its words come once it is whole, and how often they had pressed Stop by then. */
  sending(tendy: TendyId, upload: UploadId, stops: number): void;
  /** How often the person had pressed Stop when they sent the first of these, or null when Tend does not know. */
  stopsWhenSent(files: readonly FileId[]): number | null;
  /** Says the words these files belong to are here. */
  arrived(files: readonly FileId[]): void;
  /** What the person sent and is still coming, until nothing of it has come for a minute. */
  onTheirWay(tendy: TendyId): readonly FileFacts[];
  inlines(files: readonly KeptFile[]): readonly boolean[];
  sweep(): Promise<void>;
};

type Staged = {
  readonly tendy: TendyId;
  readonly id: FileId;
  readonly facts: FileFacts;
  received: number;
  touchedAt: number;
};

const sameFacts = (one: FileFacts, other: FileFacts): boolean =>
  one.name === other.name &&
  one.mimeType === other.mimeType &&
  one.sizeBytes === other.sizeBytes;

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
  world: Pick<World, "files" | "clock" | "ids">,
  under: string,
): Attached => {
  const { files, clock, ids } = world;
  const staged = new Map<UploadId, Staged>();
  const coming = new Map<FileId, Staged>();
  const sentWith = new Map<FileId, number>();
  const serial = serially();

  const folderOf = (tendy: TendyId): string => `${under}/${tendy}/${FOLDER}`;
  const pathOf = (tendy: TendyId, id: string): string =>
    `${folderOf(tendy)}/${id}`;
  const sideOf = (tendy: TendyId, id: string): string =>
    `${folderOf(tendy)}/.${id}${SIDE}`;
  const partOf = (upload: Staged): string =>
    `${folderOf(upload.tendy)}/.${upload.id}${PART}`;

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

  const remove = async (tendy: TendyId, id: string): Promise<void> => {
    sentWith.delete(FileId.spelled(id));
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

  const storedBytes = async (): Promise<number> => {
    let total = 0;
    for (const tendy of await tendies()) {
      for (const id of await keptIds(tendy))
        total += (await files.size(pathOf(tendy, id))) ?? 0;
    }
    return total;
  };

  const close = async (token: UploadId, upload: Staged): Promise<void> => {
    staged.delete(token);
    coming.delete(upload.id);
    sentWith.delete(upload.id);
    await files.remove(partOf(upload));
  };

  const isIdle = (upload: Staged): boolean =>
    clock.now() - upload.touchedAt > IDLE_UPLOAD_MS;

  const dropIdle = async (): Promise<void> => {
    for (const [token, upload] of [...staged.entries()]) {
      if (isIdle(upload)) await close(token, upload);
    }
    for (const [id, upload] of coming) if (isIdle(upload)) coming.delete(id);
  };

  const open = (tendy: TendyId, token: UploadId): Staged | null => {
    const upload = staged.get(token);
    return upload === undefined || upload.tendy !== tendy ? null : upload;
  };

  const strayParts = async (): Promise<void> => {
    const open = new Set([...staged.values()].map(partOf));
    for (const tendy of await tendies()) {
      for (const path of await listed(folderOf(tendy))) {
        if (path.endsWith(PART) && !open.has(path)) await files.remove(path);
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

  return {
    begin: (tendy, facts) =>
      serial(async (): Promise<Begun> => {
        const refusal = factsRefusal(facts);
        if (refusal !== null) return refusedWith(refusal);
        await dropIdle();
        const uploads = [...staged.values()];
        const reserved = uploads.reduce(
          (total, upload) => total + upload.facts.sizeBytes,
          0,
        );
        const outstanding = uploads.reduce(
          (total, upload) => total + upload.facts.sizeBytes - upload.received,
          0,
        );
        if ((await storedBytes()) + reserved + facts.sizeBytes > STORE_BYTES)
          return refusedWith(FULL);
        await files.createDirAll(under);
        if (
          (await files.free(under)) - outstanding - facts.sizeBytes <
          FREE_FLOOR_BYTES
        )
          return refusedWith(LOW);
        const token = UploadId.spelled(ids.mint());
        const upload: Staged = {
          tendy,
          id: FileId.spelled(`${ids.mint()}${safeExtension(facts.name)}`),
          facts,
          received: 0,
          touchedAt: clock.now(),
        };
        await files.appendPrivate(partOf(upload), new Uint8Array());
        staged.set(token, upload);
        return { kind: "begun", upload: token };
      }),
    append: (tendy, token, offset, bytes) =>
      serial(async (): Promise<Appended> => {
        await dropIdle();
        const upload = open(tendy, token);
        if (upload === null) return refusedWith(NO_UPLOAD);
        if (offset !== upload.received) {
          await close(token, upload);
          return refusedWith(
            `This upload expected bytes from offset ${upload.received}, not ${offset}.`,
          );
        }
        if (
          bytes.byteLength === 0 ||
          upload.received + bytes.byteLength > upload.facts.sizeBytes
        ) {
          await close(token, upload);
          return refusedWith(MISMATCH);
        }
        await files.appendPrivate(partOf(upload), bytes);
        upload.received += bytes.byteLength;
        upload.touchedAt = clock.now();
        return { kind: "appended", received: upload.received };
      }),
    complete: (tendy, token) =>
      serial(async (): Promise<Completed> => {
        await dropIdle();
        const upload = open(tendy, token);
        if (upload === null) return refusedWith(NO_UPLOAD);
        if (upload.received !== upload.facts.sizeBytes) {
          await close(token, upload);
          return refusedWith(MISMATCH);
        }
        staged.delete(token);
        upload.touchedAt = clock.now();
        await files.rename(partOf(upload), pathOf(tendy, upload.id));
        await writeSide(tendy, upload.id, {
          ...upload.facts,
          uploadedAt: clock.now(),
          kept: "unsent",
        });
        return { kind: "kept", file: { id: upload.id, ...upload.facts } };
      }),
    discard: (tendy, file) =>
      serial(async (): Promise<Discarded> => {
        const kept = await readSide(tendy, file);
        if (kept === null) return refusedWith(notKept(tendy, file));
        if (kept.kept === "sent")
          return refusedWith(
            `${kept.name} was sent, and it stays while ${tendy} is kept.`,
          );
        await remove(tendy, file);
        return { kind: "discarded" };
      }),
    held: (tendy, wanted) => serial(() => held(tendy, wanted)),
    mark: (tendy, marked, kept) =>
      serial(async () => {
        for (const id of marked) {
          sentWith.delete(id);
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
    sending: (tendy, token, stops) => {
      const upload = open(tendy, token);
      if (upload === null) return;
      // The phone uploads a file again when its first try broke off.
      for (const [id, tried] of coming)
        if (tried.tendy === tendy && sameFacts(tried.facts, upload.facts))
          coming.delete(id);
      coming.set(upload.id, upload);
      sentWith.set(upload.id, stops);
    },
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
        await dropIdle();
        await strayParts();
        for (const tendy of await tendies()) {
          for (const id of await keptIds(tendy)) {
            const kept = await readSide(tendy, id);
            if (
              kept !== null &&
              kept.kept === "unsent" &&
              clock.now() - kept.uploadedAt > UNSENT_KEPT_MS
            )
              await remove(tendy, id);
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
