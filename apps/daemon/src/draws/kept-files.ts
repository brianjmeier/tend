import {
  PAGE_PIECE_BYTES,
  type PageFilePiece,
} from "../../../../packages/protocol/src/index";
import { FileError, type Files } from "../../../../packages/world/src/index";
import type { Report } from "../scope/task";

export type KeptPiece =
  | { readonly kind: "piece"; readonly piece: PageFilePiece }
  | { readonly kind: "gone" }
  | { readonly kind: "past"; readonly total: number };

export type KeptFiles = {
  holds(name: string): Promise<boolean>;
  write(name: string, bytes: Uint8Array): Promise<void>;
  read(name: string): Promise<Uint8Array | null>;
  remove(name: string): Promise<void>;
  piece(name: string, at: number): Promise<KeptPiece>;
  sweep(named: ReadonlySet<string>): Promise<void>;
};

export type Hashing = {
  readonly files: Files;
  readonly digest: (bytes: Uint8Array) => Promise<Uint8Array>;
};

export const missing = (error: unknown): boolean =>
  error instanceof FileError && error.kind === "missing";

export const orNull = async <A>(reading: Promise<A>): Promise<A | null> => {
  try {
    return await reading;
  } catch (error) {
    if (missing(error)) return null;
    throw error;
  }
};

export const nameOf = (path: string): string =>
  path.slice(path.lastIndexOf("/") + 1);

export const keptFiles = (
  files: Files,
  under: string,
  report: Report,
  sweeping: string,
): KeptFiles => {
  const at = (name: string): string => `${under}/${name}`;

  const holds = async (name: string): Promise<boolean> =>
    (await files.size(at(name))) !== null;

  return {
    holds,
    write: async (name, bytes) => {
      if (await holds(name)) return;
      await files.createDirAll(under);
      await files.writeAtomic(at(name), bytes);
    },
    read: (name) => orNull(files.read(at(name))),
    remove: async (name) => {
      if (await holds(name)) await files.remove(at(name));
    },
    piece: async (name, from) => {
      const total = await files.size(at(name));
      if (total === null) return { kind: "gone" };
      if (from > total) return { kind: "past", total };
      const bytes = await orNull(
        files.readRange(
          at(name),
          from,
          Math.min(PAGE_PIECE_BYTES, total - from),
        ),
      );
      return bytes === null
        ? { kind: "gone" }
        : {
            kind: "piece",
            piece: { data: Buffer.from(bytes).toString("base64"), total },
          };
    },
    sweep: async (named) => {
      try {
        if ((await files.kind(under)).kind !== "folder") return;
        const gone = (await files.list(under)).filter(
          (path) => !named.has(nameOf(path)),
        );
        await Promise.all(gone.map((path) => files.remove(path)));
      } catch (error) {
        report(sweeping, error);
      }
    },
  };
};
