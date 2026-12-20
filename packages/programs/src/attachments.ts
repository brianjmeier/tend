import type { Attachment, TurnLimits } from "./index";

export const MANIFEST_HEADER = "[tend attachments]";

export const NO_WORDS = "Please inspect the attached files.";

export const IMAGE_BYTES = 8 * 1024 * 1024;

export const FOUR_IMAGES: TurnLimits = { attachments: 8, images: 4 };

export const IMAGES_REFUSED =
  "A prompt can carry at most four images of at most 8 MiB each.";

export const tooManyFiles = (limits: TurnLimits): string =>
  `A prompt can carry at most ${limits.attachments} attachments.`;

export const isImage = (file: { readonly mimeType: string }): boolean =>
  file.mimeType.startsWith("image/");

export const attachedFileLine = (file: Attachment): string =>
  `[Attached file "${file.name}" (${file.mimeType}, ${String(file.sizeBytes)} bytes) is saved at: ${file.path}]`;

export const withAttachmentManifest = (
  words: string,
  lines: readonly string[],
): string =>
  lines.length === 0
    ? words
    : [words, `${MANIFEST_HEADER}\n${lines.join("\n")}`]
        .filter((part) => part !== "")
        .join("\n\n");

export const SELECTION_HEADER = "[tend selection]";

export const withSelection = (
  words: string,
  pointed: readonly string[],
): string =>
  pointed.length === 0
    ? words
    : [
        words,
        [SELECTION_HEADER, ...pointed.map((line) => `- ${line}`)].join("\n"),
      ]
        .filter((part) => part !== "")
        .join("\n\n");

export type InlineImage = {
  readonly mimeType: string;
  readonly base64: string;
};

export type Split =
  | {
      readonly kind: "split";
      readonly images: readonly InlineImage[];
      readonly others: readonly Attachment[];
    }
  | { readonly kind: "refused"; readonly why: string };

export const splitInline = (
  attachments: readonly Attachment[],
  limits: TurnLimits,
): Split => {
  if (attachments.length > limits.attachments)
    return { kind: "refused", why: tooManyFiles(limits) };
  const images: InlineImage[] = [];
  const others: Attachment[] = [];
  for (const attachment of attachments) {
    if (isImage(attachment) && attachment.base64 !== null) {
      if (images.length >= limits.images || attachment.sizeBytes > IMAGE_BYTES)
        return { kind: "refused", why: IMAGES_REFUSED };
      images.push({ mimeType: attachment.mimeType, base64: attachment.base64 });
    } else {
      others.push(attachment);
    }
  }
  return { kind: "split", images, others };
};

export const wordsWithImages = (text: string, images: number): string =>
  text === "" && images > 0 ? NO_WORDS : text;
