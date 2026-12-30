import { mediaIn, withMedia } from "../../../../packages/kit/src/media";
import {
  isMediaSource,
  MEDIA_SOURCE,
} from "../../../../packages/kit/src/parts/media/media";
import {
  isMediaId,
  MEDIA_BYTES,
  mediaIdOf,
  mediaType,
  type Answer,
  type MediaType,
  type Raising,
} from "../../../../packages/protocol/src/index";
import { refused } from "../../../../packages/tend/src/answers";
import type {
  Describing,
  NewCard,
} from "../../../../packages/tend/src/describe";
import {
  hexOf,
  thrownWords,
  type RegularRead,
} from "../../../../packages/world/src/index";
import { serially } from "../scope/serial";
import type { Report } from "../scope/task";
import type { Pieced } from "./files";
import { keptFiles, orNull, type Hashing } from "./kept-files";

type Taken =
  | { readonly kind: "kept"; readonly media: string }
  | { readonly kind: "refused"; readonly why: string };

export type MediaFiles = {
  describing(
    describing: Describing,
    write: (kept: Describing) => Promise<Answer>,
  ): Promise<Answer>;
  asking<R extends Pick<Raising, "argument">>(
    raising: R,
    ask: (kept: R) => Promise<Answer>,
  ): Promise<Answer>;
  cards<A>(
    cards: readonly NewCard[],
    draw: (kept: readonly NewCard[]) => Promise<A>,
    refusing: (answer: Answer) => A,
  ): Promise<A>;
  piece(media: string, at: number): Promise<Pieced>;
  sweep(): Promise<void>;
};

const MIB = 1024 * 1024;

const HEAD_BYTES = 16;

const looksLike = (bytes: Uint8Array, type: MediaType): boolean => {
  const head = String.fromCharCode(...bytes.subarray(0, HEAD_BYTES));
  const marked = (at: number, ...marks: readonly string[]): boolean =>
    marks.some((mark) => head.startsWith(mark, at));
  switch (type) {
    case "image/png":
      return marked(0, "\x89PNG\r\n\x1a\n");
    case "image/jpeg":
      return marked(0, "\xff\xd8\xff");
    case "image/gif":
      return marked(0, "GIF87a", "GIF89a");
    case "image/webp":
      return marked(0, "RIFF") && marked(8, "WEBP");
    case "image/avif":
      return marked(4, "ftypavif", "ftypavis");
    case "video/mp4":
      return marked(4, "ftyp");
    case "video/quicktime":
      return marked(4, "ftyp", "moov", "mdat", "wide", "free");
    case "video/webm":
      return marked(0, "\x1a\x45\xdf\xa3");
  }
};

const unreadWords = (
  source: string,
  read: Exclude<RegularRead, { readonly kind: "read" }>,
): string => {
  switch (read.kind) {
    case "missing":
      return `there is no file ${source} on this machine`;
    case "link":
      return `${source} turned into a link as Tend read it: give Media the file itself`;
    case "special":
      return `${source} is not a regular file`;
    case "named twice":
      return `${source} has a second name elsewhere: give Media a copy of it`;
    case "over":
      return `${source} is ${Math.ceil(read.size / MIB)} MiB, and Media holds at most ${MEDIA_BYTES / MIB} MiB: compress it or cut it into clips`;
  }
};

const notKept = (media: string): string =>
  `this machine keeps no ${media}: draw it from the file's absolute path on the machine that has it. A card sent to another machine cannot carry its images and videos`;

export const mediaFiles = (
  { files, digest }: Hashing,
  under: string,
  named: () => ReadonlySet<string>,
  report: Report,
): MediaFiles => {
  const kept = keptFiles(
    files,
    under,
    report,
    "sweeping images and videos no board shows",
  );
  const filing = serially();
  const drawing = new Map<string, number>();
  const sweep = (): Promise<void> =>
    filing(() => kept.sweep(new Set([...named(), ...drawing.keys()])));

  const held = (media: string): void => {
    drawing.set(media, (drawing.get(media) ?? 0) + 1);
  };

  const letGo = (media: string): void => {
    const others = (drawing.get(media) ?? 1) - 1;
    if (others === 0) drawing.delete(media);
    else drawing.set(media, others);
  };

  const take = async (source: string): Promise<Taken> => {
    if (isMediaId(source))
      return (await kept.holds(source))
        ? { kind: "kept", media: source }
        : { kind: "refused", why: notKept(source) };
    const type = mediaType(source);
    if (type === null || !isMediaSource(source))
      return { kind: "refused", why: MEDIA_SOURCE };
    const real = await orNull(files.canonicalize(source));
    const read =
      real === null
        ? ({ kind: "missing" } as const)
        : await files.readRegular(real, MEDIA_BYTES);
    if (read.kind !== "read")
      return { kind: "refused", why: unreadWords(source, read) };
    if (!looksLike(read.bytes, type))
      return {
        kind: "refused",
        why: `${source} does not hold ${type}: give it the ending of what it holds, or convert it`,
      };
    const media = mediaIdOf(hexOf(await digest(read.bytes)), source);
    await kept.write(media, read.bytes);
    return { kind: "kept", media };
  };

  const keeping = async <A>(
    statements: readonly string[],
    work: (kept: readonly string[]) => Promise<A>,
    refusing: (answer: Answer) => A,
  ): Promise<A> => {
    const sources = new Set<string>();
    for (const one of statements) {
      const read = mediaIn(one);
      if (read.kind === "unquoted")
        return refusing(refused("invalid", MEDIA_SOURCE));
      read.sources.forEach((source) => sources.add(source));
    }
    if (sources.size === 0) return work(statements);
    const copies = new Map<string, string>();
    try {
      for (const source of sources) {
        const taken = await filing(async () => {
          const one = await take(source);
          if (one.kind === "kept") held(one.media);
          return one;
        }).catch((error: unknown): Taken => ({
          kind: "refused",
          why: `Tend could not keep a copy of ${source}: ${thrownWords(error)}`,
        }));
        if (taken.kind === "refused")
          return refusing(refused("invalid", taken.why));
        copies.set(source, taken.media);
      }
      return await work(statements.map((one) => withMedia(one, copies)));
    } finally {
      [...copies.values()].forEach(letGo);
      await sweep();
    }
  };

  const itself = (answer: Answer): Answer => answer;

  return {
    describing: (describing, write) =>
      describing.kind === "unnote"
        ? write(describing)
        : keeping(
            [describing.statements],
            ([statements]) => write({ ...describing, statements: statements! }),
            itself,
          ),
    asking: (raising, ask) =>
      raising.argument.kind === "visual"
        ? keeping(
            [raising.argument.statements],
            ([statements]) =>
              ask({
                ...raising,
                argument: { kind: "visual", statements: statements! },
              }),
            itself,
          )
        : ask(raising),
    cards: (cards, draw, refusing) =>
      keeping(
        cards.map((card) => card.statements),
        (statements) =>
          draw(
            cards.map((card, at) => ({ ...card, statements: statements[at]! })),
          ),
        refusing,
      ),
    piece: async (media, at) => {
      const read = await kept.piece(media, at);
      return read.kind === "piece"
        ? read
        : {
            kind: "refused",
            why:
              read.kind === "gone"
                ? "Tend no longer keeps this file."
                : `the file has ${read.total} bytes, so no piece starts at ${at}`,
          };
    },
    sweep,
  };
};
