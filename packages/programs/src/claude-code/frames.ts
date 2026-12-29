import {
  attachedFileLine,
  FOUR_IMAGES,
  splitInline,
  withAttachmentManifest,
  withSelection,
  wordsWithImages,
} from "../attachments";
import type { Delivery } from "../index";

export type Framed =
  | { readonly kind: "frame"; readonly frame: string }
  | { readonly kind: "refused"; readonly why: string };

export const promptFrame = (delivery: Delivery, id: string): Framed => {
  const split = splitInline(delivery.attachments, FOUR_IMAGES);
  if (split.kind === "refused") return split;
  const text = withSelection(
    withAttachmentManifest(
      wordsWithImages(delivery.text, split.images.length),
      split.others.map(attachedFileLine),
    ),
    delivery.pointed,
  );
  return {
    kind: "frame",
    frame: JSON.stringify({
      type: "user",
      uuid: id,
      message: {
        role: "user",
        content: [
          { type: "text", text },
          ...split.images.map((image) => ({
            type: "image",
            source: {
              type: "base64",
              media_type: image.mimeType,
              data: image.base64,
            },
          })),
        ],
      },
    }),
  };
};

export const interruptFrame = (request: string): string =>
  JSON.stringify({
    type: "control_request",
    request_id: request,
    request: { subtype: "interrupt", cancel_queued: true },
  });

export const compactFrame = (keep: string | null, id: string): string =>
  JSON.stringify({
    type: "user",
    uuid: id,
    message: {
      role: "user",
      content: keep === null ? "/compact" : `/compact ${keep}`,
    },
  });
