import {
  isImage,
  type KeptFile,
} from "../../../../packages/protocol/src/index";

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

export type Reading = (file: File) => Promise<Uint8Array>;

export type FilePorts = {
  readonly pick: () => Promise<readonly File[]>;
  readonly read: Reading;
};

export type Picked = {
  readonly name: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly bytes: () => Promise<Uint8Array>;
};

export type Uploaded =
  | { readonly kind: "kept"; readonly file: KeptFile }
  | { readonly kind: "failed"; readonly why: string };

export type Slot =
  | { readonly kind: "attached"; readonly key: string; readonly file: KeptFile }
  | {
      readonly kind: "attaching";
      readonly key: string;
      readonly picked: Picked;
    }
  | {
      readonly kind: "failed";
      readonly key: string;
      readonly picked: Picked;
      readonly why: string;
    };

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
      bytes: () => read(file),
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

export const slotsLanded = (
  slots: readonly Slot[],
  key: string,
  uploaded: Uploaded,
): readonly Slot[] =>
  slots.map((slot): Slot => {
    if (slot.kind !== "attaching" || slot.key !== key) return slot;
    return uploaded.kind === "kept"
      ? { kind: "attached", key: uploaded.file.id, file: uploaded.file }
      : { kind: "failed", key, picked: slot.picked, why: uploaded.why };
  });

export const slotsRetried = (
  slots: readonly Slot[],
  key: string,
  again: string,
): readonly Slot[] =>
  slots.map((slot): Slot =>
    slot.kind === "failed" && slot.key === key
      ? { kind: "attaching", key: again, picked: slot.picked }
      : slot,
  );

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
  files.map((file) => ({ kind: "attached", key: file.id, file }));
