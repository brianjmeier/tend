import {
  isImage,
  type KeptFile,
  UploadId,
} from "../../../../packages/protocol/src/index";
import { base64Of } from "../base64";

export { base64Of };

export const MAX_ATTACHED_IMAGES = 4;
export const MAX_ATTACHED_FILES = 8;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

export const TOO_MANY_IMAGES = "A prompt can carry at most four images.";
export const TOO_MANY_FILES = "A prompt can carry at most eight files.";
export const NO_ROOM_FOR_MESSAGE =
  "This message needs a file, but this prompt already has eight attachments. Remove one and try again.";
export const MESSAGE_NOT_ATTACHED = "Tend could not attach this message.";
export const FILES_CHANGED =
  "Attachments changed while this message was uploading. Send again with the current files.";
export const DRAFT_CHANGED =
  "Your draft changed while this message was attaching. Send again to include the current draft.";

export const attachFailed = (name: string): string =>
  `Tend could not attach “${name}”.`;
export const discardFailed = (name: string): string =>
  `Tend could not discard “${name}”.`;

export type Reading = (file: Blob) => Promise<Uint8Array>;

/** What a message on its way needs to outlive its window. */
export type SendKeep = {
  readonly keep: (key: UploadId, blob: Blob) => Promise<void>;
  /** The bytes from an offset, or null when they are not all kept. */
  readonly read: (
    key: UploadId,
    offset: number,
    length: number,
  ) => Promise<Uint8Array | null>;
  readonly drop: (key: UploadId) => Promise<void>;
  /** Drops every file that belongs to none of these. */
  readonly dropAllBut: (keys: ReadonlySet<string>) => Promise<void>;
  /** Makes a message this window's to send, unless another open window has it. */
  readonly claim: (id: string) => Promise<boolean>;
  readonly release: (id: string) => void;
};

/** For a page that keeps nothing once it closes. */
export const KEEPS_NO_SENDS: SendKeep = {
  keep: async () => {},
  read: async () => null,
  drop: async () => {},
  dropAllBut: async () => {},
  claim: async () => true,
  release: () => {},
};

export type FilePorts = {
  readonly pick: () => Promise<readonly File[]>;
  readonly read: Reading;
  readonly kept: SendKeep;
};

export const pickFilesIn =
  (page: Pick<Document, "createElement">): FilePorts["pick"] =>
  () =>
    new Promise((resolve) => {
      const input = page.createElement("input");
      input.type = "file";
      input.multiple = true;
      input.addEventListener("change", () => resolve([...(input.files ?? [])]));
      input.addEventListener("cancel", () => resolve([]));
      input.click();
    });

export type Picked = {
  readonly name: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  /** The bytes from an offset, as base64. */
  readonly piece: (offset: number, length: number) => Promise<string>;
  /** What to keep while it is on its way, or null when something else keeps it. */
  readonly blob: Blob | null;
};

/** Why something waits, and how the person is told so. */
export type Holdup = { readonly why: string; readonly words: string };

export type Attaching = {
  readonly kind: "attaching";
  readonly key: UploadId;
  readonly picked: Picked;
  readonly sent: number;
  readonly stalled: Holdup | null;
};

export type Slot =
  | {
      readonly kind: "attached";
      readonly key: string;
      readonly file: KeptFile;
      /** Its bytes, to send it again should its machine have dropped it, or null when only the machine has them. */
      readonly picked: Picked | null;
    }
  | Attaching
  | {
      readonly kind: "failed";
      readonly key: UploadId;
      readonly picked: Picked;
      readonly why: string;
    };

export const attaching = (key: UploadId, picked: Picked): Attaching => ({
  kind: "attaching",
  key,
  picked,
  sent: 0,
  stalled: null,
});

export const pickedOf = (
  file: File,
  read: Reading,
):
  | { readonly kind: "picked"; readonly picked: Picked }
  | { readonly kind: "refused"; readonly why: string } => {
  if (file.size <= 0)
    return { kind: "refused", why: `“${file.name}” is empty.` };
  if (isImage({ mimeType: file.type }) && file.size > MAX_IMAGE_BYTES)
    return {
      kind: "refused",
      why: `“${file.name}” must be an image under 8 MiB.`,
    };
  return {
    kind: "picked",
    picked: {
      name: file.name || "file",
      mimeType: file.type || "application/octet-stream",
      sizeBytes: file.size,
      piece: async (offset, length) =>
        base64Of(await read(file.slice(offset, offset + length))),
      blob: file,
    },
  };
};

export const admit = (
  files: Iterable<File>,
  held: { readonly files: number; readonly images: number },
): {
  readonly chosen: File[];
  readonly refusedImages: number;
  readonly refusedFiles: number;
} => {
  let room = Math.max(0, MAX_ATTACHED_FILES - held.files);
  let imageRoom = Math.max(0, MAX_ATTACHED_IMAGES - held.images);
  const chosen: File[] = [];
  let refusedImages = 0;
  let refusedFiles = 0;
  for (const file of files) {
    const image = isImage({ mimeType: file.type });
    if (room === 0) refusedFiles += 1;
    else if (image && imageRoom === 0) refusedImages += 1;
    else {
      if (image) imageRoom -= 1;
      room -= 1;
      chosen.push(file);
    }
  }
  return { chosen, refusedImages, refusedFiles };
};

export const pastedFiles = (
  items: Iterable<Pick<DataTransferItem, "kind" | "getAsFile">>,
): File[] =>
  [...items]
    .filter((item) => item.kind === "file")
    .map((item) => item.getAsFile())
    .filter((file): file is File => file !== null);

export const attachmentLabel = (file: {
  readonly name: string;
  readonly sizeBytes: number;
}): string =>
  `${file.name} · ${Math.max(1, Math.round(file.sizeBytes / 1024))}kb`;

export const slotMime = (slot: Slot): string =>
  slot.kind === "attached" ? slot.file.mimeType : slot.picked.mimeType;

export const slotName = (slot: Slot): string =>
  slot.kind === "attached" ? slot.file.name : slot.picked.name;

export const withoutFailed = (slots: readonly Slot[]): readonly Slot[] =>
  slots.filter((slot) => slot.kind !== "failed");

export const attachedFiles = (slots: readonly Slot[]): readonly KeptFile[] =>
  slots.flatMap((slot) => (slot.kind === "attached" ? [slot.file] : []));

export const readyFiles = (
  slots: readonly Slot[],
): readonly KeptFile[] | null => {
  const files = attachedFiles(slots);
  return files.length === slots.length ? files : null;
};

export const failureWords = (slots: readonly Slot[]): string =>
  slots
    .flatMap((slot) =>
      slot.kind === "failed"
        ? [`“${slot.picked.name}” did not attach: ${slot.why}`]
        : [],
    )
    .join("\n");

export const keptSlots = (files: readonly KeptFile[]): readonly Slot[] =>
  files.map((file) => ({
    kind: "attached",
    key: file.id,
    file,
    picked: null,
  }));

/** The slot from its first step again: its machine says how much of it is still there. */
export const slotAgain = (slot: Slot): Slot =>
  slot.kind === "attaching" || slot.picked === null
    ? slot
    : attaching(UploadId.spelled(slot.key), slot.picked);
