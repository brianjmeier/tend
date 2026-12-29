import {
  FileError,
  nameOf,
  within,
  type World,
} from "../../../../world/src/index";
import { isFields, type Fields } from "../../fields";
import { inside } from "../../launch-refusals";

type Files = World["files"];

export class Unread extends Error {}

export class TooMuch extends Error {}

export const TEXT_AT_MOST = 256 * 1024;
const TREE_AT_MOST = { files: 1_000, bytes: 16 * 1024 * 1024 };
const PROGRAM_AT_MOST = 200 * 1024 * 1024;
const PIECE = 4 * 1024 * 1024;
const ALL_AT_MOST = { files: 20_000, bytes: 128 * 1024 * 1024 };

export const SILENT_AT_MOST_MS = 10_000;

export const SPANS_AT_MOST = 6;

const TOO_LONG = "Reading it takes longer than an agent should wait";

export type Limit = {
  isOver(): boolean;
  heard(files: Files): Files;
  during<Done>(work: (stop: AbortSignal) => Promise<Done>): Promise<Done>;
};

export const limitFrom = ({ clock }: Pick<World, "clock">): Limit => {
  let spans = SPANS_AT_MOST;
  let answers = 0;
  let isOver = false;
  return {
    isOver: () => isOver,
    heard: (files) => {
      const told =
        <Asked extends readonly unknown[], Told>(
          ask: (...asked: Asked) => Promise<Told>,
        ) =>
        (...asked: Asked): Promise<Told> =>
          ask(...asked).finally(() => {
            answers += 1;
          });
      return {
        ...files,
        canonicalize: told(files.canonicalize),
        kind: told(files.kind),
        list: told(files.list),
        read: told(files.read),
        readRange: told(files.readRange),
        size: told(files.size),
        writePrivate: told(files.writePrivate),
        writeProgram: told(files.writeProgram),
      };
    },
    during: async (work) => {
      const stop = new AbortController();
      const doing = work(stop.signal).then((done) => ({ done }));
      try {
        for (let before = -1; spans > 0 && answers > before; spans -= 1) {
          before = answers;
          const first = await within(
            clock,
            SILENT_AT_MOST_MS,
            doing,
            () => null,
          );
          if (first !== null) return first.done;
        }
      } finally {
        stop.abort();
      }
      isOver = true;
      throw new TooMuch(TOO_LONG);
    },
  };
};

export const under = (folder: string, name: string): string =>
  `${folder === "/" ? "" : folder}/${name}`;

export const realOf = (files: Files, path: string): Promise<string> =>
  files.canonicalize(path).catch(() => path);

export const isThere = async (
  files: Pick<Files, "kind">,
  path: string,
): Promise<boolean> => (await files.kind(path)).kind !== "missing";

export const plainFile = async (
  files: Files,
  path: string,
  most: number,
): Promise<Uint8Array | null> => {
  const { kind } = await files.kind(path);
  if (kind === "missing" || kind === "folder") return null;
  if (kind !== "file") throw new Unread(`${nameOf(path)} is not a plain file`);
  const bytes = await files.readRange(path, 0, most + 1);
  if (bytes.length > most)
    throw new Unread(`${nameOf(path)} is larger than Tend takes over`);
  return bytes;
};

export type Program =
  | { readonly kind: "held"; readonly pieces: AsyncIterable<Uint8Array> }
  | { readonly kind: "elsewhere"; readonly at: string }
  | { readonly kind: "huge"; readonly size: number };

export type Reading = {
  text(path: string): Promise<string | null>;
  bytes(path: string): Promise<Uint8Array | null>;
  program(path: string): Promise<Program | null>;
  names(folder: string): Promise<readonly string[]>;
  tree(folder: string): Promise<readonly string[]>;
};

export const readingIn = (
  files: Files,
  folders: readonly string[],
  limit: Limit,
): Reading => {
  const left = { ...ALL_AT_MOST };
  const spend = (entries: number, bytes: number): void => {
    left.files -= entries;
    left.bytes -= bytes;
    if (left.files < 0 || left.bytes < 0)
      throw new TooMuch("It holds more than Tend reads before an agent starts");
    if (limit.isOver()) throw new TooMuch(TOO_LONG);
  };
  const real = async (path: string): Promise<string | null> => {
    spend(1, 0);
    if (!(await isThere(files, path))) return null;
    const at = await files.canonicalize(path);
    if (!folders.some((folder) => inside(at, folder)))
      throw new Unread(`${nameOf(path)} leads out of the project`);
    return at;
  };
  const read = async (
    path: string,
    most: number,
  ): Promise<Uint8Array | null> => {
    const at = await real(path);
    const bytes = at === null ? null : await plainFile(files, at, most);
    spend(0, bytes?.length ?? 0);
    return bytes;
  };
  const names = async (folder: string): Promise<readonly string[]> => {
    const at = await real(folder);
    if (at === null || (await files.kind(at)).kind !== "folder") return [];
    const held = await files.list(at);
    spend(held.length, 0);
    return held.map(nameOf).sort();
  };
  return {
    text: async (path) => {
      const bytes = await read(path, TEXT_AT_MOST);
      return bytes === null ? null : new TextDecoder().decode(bytes);
    },
    bytes: (path) => read(path, TREE_AT_MOST.bytes),
    program: async (path) => {
      spend(1, 0);
      const size = await files.size(path);
      if (size === null) return null;
      const at = await files.canonicalize(path);
      if (!folders.some((folder) => inside(at, folder)))
        return { kind: "elsewhere", at };
      if (size > PROGRAM_AT_MOST) return { kind: "huge", size };
      return {
        kind: "held",
        pieces: (async function* () {
          for (let from = 0; from < size; from += PIECE) {
            if (limit.isOver()) throw new TooMuch(TOO_LONG);
            yield await files.readRange(at, from, PIECE);
          }
        })(),
      };
    },
    names,
    tree: async (folder) => {
      const found: string[] = [];
      let bytes = 0;
      const walk = async (at: string, above: readonly string[]) => {
        const here = await real(under(folder, at));
        if (here === null) return;
        if (above.includes(here))
          throw new Unread(`${nameOf(here)} leads back to itself`);
        if ((await files.kind(here)).kind === "folder") {
          for (const name of await names(under(folder, at)))
            await walk(at === "" ? name : `${at}/${name}`, [...above, here]);
          return;
        }
        found.push(at);
        bytes += (await files.size(here)) ?? 0;
        if (found.length > TREE_AT_MOST.files || bytes > TREE_AT_MOST.bytes)
          throw new Unread(`${nameOf(folder)} is larger than Tend takes over`);
      };
      await walk("", []);
      return found;
    },
  };
};

export const recordAt = async (
  reading: Reading,
  path: string,
): Promise<Fields | null> => {
  const text = await reading.text(path);
  if (text === null || text.trim() === "") return null;
  const read: unknown = JSON.parse(text);
  return isFields(read) ? read : null;
};

export const whyUnread = (error: unknown): string => {
  if (error instanceof Unread || error instanceof FileError)
    return error.message;
  if (error instanceof SyntaxError) return "it is not JSON Tend can read";
  if (error instanceof RangeError) return "it nests deeper than Tend reads";
  throw error;
};
