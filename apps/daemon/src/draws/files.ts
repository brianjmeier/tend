import { outsideAddressesIn } from "../../../../packages/protocol/src/page-check";
import {
  PAGE_FILE_BYTES,
  PAGE_PIECE_BYTES,
  type PageFile,
  type PageFilePiece,
  type PageGiven,
} from "../../../../packages/protocol/src/index";
import {
  FileError,
  hexOf,
  type Files,
  type RegularRead,
} from "../../../../packages/world/src/index";
import { serially } from "../scope/serial";
import type { Report } from "../scope/task";

export type GivenFile = Extract<PageGiven, { readonly kind: "file" }>;

type Taken =
  | {
      readonly kind: "kept";
      readonly body: PageFile;
      readonly outside: readonly string[];
    }
  | { readonly kind: "refused"; readonly why: string };

export type Pieced =
  | { readonly kind: "piece"; readonly piece: PageFilePiece }
  | { readonly kind: "refused"; readonly why: string };

export type Drawn<A> =
  | {
      readonly kind: "drawn";
      readonly answer: A;
      readonly outside: readonly string[];
    }
  | { readonly kind: "refused"; readonly why: string };

export type PageFiles = {
  drawFrom<A>(
    folder: string,
    given: GivenFile,
    draw: (body: PageFile) => Promise<A>,
    named: () => ReadonlySet<string>,
  ): Promise<Drawn<A>>;
  piece(hash: string, at: number): Promise<Pieced>;
  html(hash: string): Promise<string | null>;
  holds(hash: string): Promise<boolean>;
  /** Keeps a file read from another machine, only when its bytes are its hash. */
  keep(hash: string, bytes: Uint8Array): Promise<boolean>;
  forget(hash: string): Promise<void>;
  sweep(named: ReadonlySet<string>): Promise<void>;
  holding<T>(work: () => Promise<T>): Promise<T>;
};

export type Hashing = {
  readonly files: Files;
  readonly digest: (bytes: Uint8Array) => Promise<Uint8Array>;
};

const HASH = /^[0-9a-f]{64}$/;

const HTML = /\.html?$/i;

const MIB = 1024 * 1024;

const missing = (error: unknown): boolean =>
  error instanceof FileError && error.kind === "missing";

const nameOf = (path: string): string => path.slice(path.lastIndexOf("/") + 1);

const gone = (hash: string): Pieced => ({
  kind: "refused",
  why: `Tend keeps no page file ${hash}`,
});

const outside = (file: string, folder: string): Taken => ({
  kind: "refused",
  why: `${file} is not a file inside your folder ${folder}: draw a page from an .html file inside it`,
});

const unreadWords = (
  file: string,
  folder: string,
  read: Exclude<RegularRead, { readonly kind: "read" }>,
): string => {
  switch (read.kind) {
    case "missing":
      return `there is no file ${file} in your folder ${folder}`;
    case "link":
      return `${file} turned into a link as Tend read it: draw a page from the file itself, inside your folder ${folder}`;
    case "special":
      return `${file} is not a regular file: draw a page from an .html file`;
    case "named twice":
      return `${file} has a second name elsewhere, so Tend cannot tell it is only in your folder: draw a page from a copy of it`;
    case "over":
      return `${file} has ${read.size.toLocaleString("en-US")} bytes, and Tend reads it whole into memory to keep it, so a page from a file holds at most ${PAGE_FILE_BYTES / MIB} MiB`;
  }
};

export const pageFiles = (
  { files, digest }: Hashing,
  under: string,
  report: Report,
): PageFiles => {
  const keptAt = (hash: string): string => `${under}/${hash}.html`;

  const realOf = async (path: string): Promise<string | null> => {
    try {
      return await files.canonicalize(path);
    } catch (error) {
      if (missing(error)) return null;
      throw error;
    }
  };

  const holds = async (hash: string): Promise<boolean> =>
    HASH.test(hash) && (await files.size(keptAt(hash))) !== null;

  const write = async (hash: string, bytes: Uint8Array): Promise<void> => {
    if (await holds(hash)) return;
    await files.createDirAll(under);
    await files.writeAtomic(keptAt(hash), bytes);
  };

  const take = async (folder: string, given: GivenFile): Promise<Taken> => {
    const written = given.file.startsWith("/")
      ? given.file
      : `${folder}/${given.file}`;
    const [home, real] = await Promise.all([realOf(folder), realOf(written)]);
    if (real === null)
      return {
        kind: "refused",
        why: `there is no file ${given.file} in your folder ${folder}`,
      };
    if (home === null || !real.startsWith(`${home}/`))
      return outside(given.file, folder);
    if ((await files.kind(real)).kind === "folder")
      return {
        kind: "refused",
        why: `${given.file} is a folder: draw a page from an .html file`,
      };
    if (!HTML.test(real))
      return {
        kind: "refused",
        why: `${given.file} is not an .html file: a page is drawn from one html document, with its styles, scripts, fonts and pictures written into it`,
      };
    const read = await files.readRegular(real, PAGE_FILE_BYTES);
    if (read.kind !== "read")
      return { kind: "refused", why: unreadWords(given.file, folder, read) };
    const bytes = read.bytes;
    const hash = hexOf(await digest(bytes));
    await write(hash, bytes);
    return {
      kind: "kept",
      outside: outsideAddressesIn(new TextDecoder().decode(bytes)),
      body: {
        kind: "file",
        name: nameOf(real),
        hash,
        bytes: bytes.length,
        width: given.width,
        height: given.height,
      },
    };
  };

  const sweep = async (named: ReadonlySet<string>): Promise<void> => {
    try {
      if ((await files.kind(under)).kind !== "folder") return;
      const gone = (await files.list(under)).filter(
        (path) => !named.has(nameOf(path).replace(/\.html$/, "")),
      );
      await Promise.all(gone.map((path) => files.remove(path)));
    } catch (error) {
      report("sweeping page files no page names", error);
    }
  };

  const filing = serially();

  return {
    holds,
    keep: (hash, bytes) =>
      filing(async () => {
        if (hexOf(await digest(bytes)) !== hash) return false;
        await write(hash, bytes);
        return true;
      }),
    forget: (hash) =>
      filing(async () => {
        if (await holds(hash)) await files.remove(keptAt(hash));
      }),
    sweep: (named) => filing(() => sweep(named)),
    holding: (work) => filing(work),
    drawFrom: <A>(
      folder: string,
      given: GivenFile,
      draw: (body: PageFile) => Promise<A>,
      named: () => ReadonlySet<string>,
    ) =>
      filing(async (): Promise<Drawn<A>> => {
        const taken = await take(folder, given);
        if (taken.kind === "refused") return taken;
        const answer = await draw(taken.body);
        await sweep(named());
        return { kind: "drawn", answer, outside: taken.outside };
      }),
    piece: async (hash, at) => {
      const total = HASH.test(hash) ? await files.size(keptAt(hash)) : null;
      if (total === null) return gone(hash);
      if (at > total)
        return {
          kind: "refused",
          why: `the page file has ${total} bytes, so no piece starts at ${at}`,
        };
      const bytes = await files
        .readRange(keptAt(hash), at, Math.min(PAGE_PIECE_BYTES, total - at))
        .catch((error: unknown) => {
          if (missing(error)) return null;
          throw error;
        });
      if (bytes === null) return gone(hash);
      return {
        kind: "piece",
        piece: { data: Buffer.from(bytes).toString("base64"), total },
      };
    },
    html: async (hash) => {
      if (!HASH.test(hash)) return null;
      try {
        return new TextDecoder().decode(await files.read(keptAt(hash)));
      } catch (error) {
        if (missing(error)) return null;
        throw error;
      }
    },
  };
};
