import type { UploadId } from "../../../../packages/protocol/src/index";
import { databaseIn } from "../descriptions/starts-kept";
import type { SendKeep } from "./attachments";

const SENDING_DATABASE = "tend.page.sending";

const FILES = "files";

export type SendStore = SendKeep & {
  /** Keeps nothing more, not even what is left of a file being kept. */
  readonly stop: () => void;
};

type Said = (why: string, error: unknown) => void;

const claimsIn = (
  locks: LockManager,
  said: Said,
): Pick<SendKeep, "claim" | "release"> => {
  const held = new Map<string, () => void>();
  return {
    claim: (id) =>
      new Promise((resolve) => {
        if (held.has(id)) return resolve(true);
        locks
          .request(`tend.sending.${id}`, { ifAvailable: true }, (lock) => {
            resolve(lock !== null);
            if (lock === null) return undefined;
            return new Promise<void>((release) => held.set(id, release));
          })
          .catch((error: unknown) => {
            said("claiming a message on its way", error);
            resolve(true);
          });
      }),
    release: (id) => {
      held.get(id)?.();
      held.delete(id);
    },
  };
};

const PIECE_BYTES = 256 * 1024;

const allOf = (key: string): IDBKeyRange => IDBKeyRange.bound([key], [key, []]);

/** Keeps each file in pieces, so no file is ever held in memory whole. */
export const sendKeepIn = (
  factory: IDBFactory,
  locks: LockManager,
  said: Said,
): SendStore => {
  let isStopped = false;
  let opened: Promise<IDBDatabase> | null = null;
  const keeping = new Map<
    string,
    { readonly stop: AbortController; readonly kept: Promise<void> }
  >();

  const asked = async <T>(
    mode: IDBTransactionMode,
    ask: (files: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T | null> => {
    if (isStopped) return null;
    try {
      opened ??= databaseIn(factory, SENDING_DATABASE, FILES);
      const database = await opened;
      if (isStopped) return null;
      return await new Promise<T>((resolve, reject) => {
        const doing = database.transaction(FILES, mode);
        const request = ask(doing.objectStore(FILES));
        doing.oncomplete = () => resolve(request.result);
        doing.onabort = () => reject(doing.error);
      });
    } catch (error) {
      opened = null;
      said("keeping a file on its way", error);
      return null;
    }
  };

  const keepPieces = async (
    key: string,
    blob: Blob,
    stop: AbortSignal,
  ): Promise<void> => {
    for (let at = 0; at * PIECE_BYTES < blob.size; at += 1) {
      const from = at * PIECE_BYTES;
      // WebKit refuses to keep a Blob in a window with private storage, but keeps its bytes.
      const piece = await blob
        .slice(from, from + PIECE_BYTES)
        .arrayBuffer()
        .catch(() => null);
      if (piece === null || stop.aborted) return;
      const kept = await asked("readwrite", (files) =>
        files.put(piece, [key, at]),
      );
      if (kept === null) return;
    }
  };

  const drop = async (key: string): Promise<void> => {
    const held = keeping.get(key);
    held?.stop.abort();
    await held?.kept;
    await asked("readwrite", (files) => files.delete(allOf(key)));
  };

  return {
    keep: async (key, blob) => {
      const stop = new AbortController();
      const kept = keepPieces(key, blob, stop.signal);
      const mine = { stop, kept };
      keeping.set(key, mine);
      await kept;
      if (keeping.get(key) === mine) keeping.delete(key);
    },
    read: async (key: UploadId, offset, length) => {
      const bytes = new Uint8Array(length);
      for (let at = offset; at < offset + length;) {
        const piece: unknown = await asked("readonly", (files) =>
          files.get([key, Math.floor(at / PIECE_BYTES)]),
        );
        if (!(piece instanceof ArrayBuffer)) return null;
        const from = at % PIECE_BYTES;
        const taken = new Uint8Array(piece).subarray(
          from,
          from + offset + length - at,
        );
        if (taken.length === 0) return null;
        bytes.set(taken, at - offset);
        at += taken.length;
      }
      return bytes;
    },
    drop,
    stop: () => {
      isStopped = true;
    },
    dropAllBut: async (keys) => {
      const held = await asked("readonly", (files) => files.getAllKeys());
      const stray = new Set(
        (held ?? []).flatMap((key) =>
          Array.isArray(key) && typeof key[0] === "string" && !keys.has(key[0])
            ? [key[0]]
            : [],
        ),
      );
      for (const key of stray) if (!keeping.has(key)) await drop(key);
    },
    ...claimsIn(locks, said),
  };
};
