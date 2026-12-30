import { refined, struct, text, whole } from "./decode";
import { TendyId } from "./ids";
import { readWhole, type PieceRead, type WholeRead } from "./page-file";

export const MEDIA_BYTES = 64 * 1024 * 1024;

const TYPES = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
} as const;

export type MediaType = (typeof TYPES)[keyof typeof TYPES];

const endingOf = (source: string): string =>
  source.slice(source.lastIndexOf(".") + 1).toLowerCase();

export const mediaType = (source: string): MediaType | null => {
  const ending = endingOf(source);
  return Object.hasOwn(TYPES, ending)
    ? TYPES[ending as keyof typeof TYPES]
    : null;
};

export const isVideo = (source: string): boolean =>
  mediaType(source)?.startsWith("video/") === true;

const KEPT = `media-[0-9a-f]{64}\\.(?:${Object.keys(TYPES).join("|")})`;

const MEDIA_ID = new RegExp(`^${KEPT}$`);

export const isMediaId = (source: string): boolean => MEDIA_ID.test(source);

export const mediaIdOf = (hash: string, source: string): string =>
  `media-${hash}.${endingOf(source)}`;

export const mediaIdsIn = (kept: string): readonly string[] =>
  kept.match(new RegExp(KEPT, "g")) ?? [];

export type MediaAsked = {
  readonly tendy: TendyId;
  readonly media: string;
  readonly at: number;
};

export const mediaAsked = struct<MediaAsked>({
  tendy: TendyId,
  media: refined(text, (media) =>
    isMediaId(media) ? null : "media names a file a board shows",
  ),
  at: whole,
});

export const mediaWhole = <S>(
  ask: (at: number) => Promise<PieceRead<S>>,
  together: number,
): Promise<WholeRead<S>> =>
  readWhole((total) => total > 0 && total <= MEDIA_BYTES, ask, together);
