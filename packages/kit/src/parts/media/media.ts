import { z } from "zod/v4";

import { isMediaId, mediaType } from "../../../../protocol/src/index";
import { bothWidths, part, words } from "../../part";
import { SIGNED } from "./media.signature";

export const MEDIA_SOURCE =
  "Give Media the absolute path of a PNG, JPEG, GIF, WebP, AVIF, MP4, M4V, MOV or WebM file on your machine, in quotes.";

export const isMediaPath = (source: string): boolean =>
  source.startsWith("/") &&
  !source.includes("\0") &&
  mediaType(source) !== null;

export const Media = part({
  name: "Media",
  description:
    "An image, or a video the person plays in place, from a file on your machine, with a caption that says what to look for.",
  props: z.object({
    source: z
      .string()
      .refine((one) => isMediaId(one) || isMediaPath(one), MEDIA_SOURCE),
    caption: words,
  }),
  controls: {},
  signed: SIGNED,
  sample: bothWidths(
    "stack",
    'Media("/tmp/week.png", "The week view, with Tuesday picked")',
  ),
});
