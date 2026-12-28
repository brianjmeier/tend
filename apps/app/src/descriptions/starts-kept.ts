import type { Written } from "../../../../packages/client/src/pairing";
import {
  thrownWords,
  within,
  type Timers,
} from "../../../../packages/world/src/index";
import {
  startNotes,
  storageKeeps,
  type Keeps,
  type StartNotes,
} from "./starts";

export type NoteBase = {
  readonly held: ReadonlyMap<string, string>;
  readonly put: (key: string, text: string) => Promise<Written>;
  readonly remove: (key: string) => void;
};

export type OpenedNotes =
  | { readonly kind: "opened"; readonly base: NoteBase }
  | { readonly kind: "refused"; readonly why: string };

export const NOTES_DATABASE = "tend.page.starting";

const NOTES = "notes";

export const unopenedWords = (why: string): string =>
  `the window's database for these notes did not open: ${why}`;

const endedWords = (error: DOMException | null): string =>
  error === null
    ? "the window's database ended the write before keeping it"
    : error.message;

const heldIn = (database: IDBDatabase): Promise<ReadonlyMap<string, string>> =>
  new Promise((resolve, reject) => {
    const held = new Map<string, string>();
    const reading = database
      .transaction(NOTES, "readonly")
      .objectStore(NOTES)
      .openCursor();
    reading.onerror = () => reject(reading.error);
    reading.onsuccess = () => {
      const at = reading.result;
      if (at === null) return resolve(held);
      if (typeof at.key === "string" && typeof at.value === "string")
        held.set(at.key, at.value);
      at.continue();
    };
  });

const putIn =
  (database: IDBDatabase) =>
  (key: string, text: string): Promise<Written> =>
    new Promise((resolve) => {
      try {
        const writing = database.transaction(NOTES, "readwrite", {
          durability: "strict",
        });
        writing.objectStore(NOTES).put(text, key);
        writing.oncomplete = () => resolve({ kind: "written" });
        writing.onabort = () =>
          resolve({ kind: "refused", why: endedWords(writing.error) });
      } catch (error) {
        resolve({ kind: "refused", why: thrownWords(error) });
      }
    });

const removeIn =
  (database: IDBDatabase) =>
  (key: string): void => {
    try {
      database.transaction(NOTES, "readwrite").objectStore(NOTES).delete(key);
    } catch {
      return;
    }
  };

export const databaseIn = (
  factory: IDBFactory,
  name: string,
  store: string,
): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const opening = factory.open(name, 1);
    let blocked = false;
    opening.onblocked = () => {
      blocked = true;
      reject(new Error("another window still holds the previous version"));
    };
    opening.onupgradeneeded = () => opening.result.createObjectStore(store);
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const database = opening.result;
      if (blocked) return database.close();
      database.onversionchange = () => database.close();
      resolve(database);
    };
  });

export const notesAtStartup = async (
  timers: Timers,
  open: () => Promise<OpenedNotes>,
): Promise<OpenedNotes> => {
  try {
    return await within<OpenedNotes>(timers, 2_000, open(), () => ({
      kind: "refused",
      why: unopenedWords("it did not answer in time"),
    }));
  } catch (error) {
    return { kind: "refused", why: unopenedWords(thrownWords(error)) };
  }
};

export const openedNotes = async (
  factory: IDBFactory,
): Promise<OpenedNotes> => {
  try {
    const database = await databaseIn(factory, NOTES_DATABASE, NOTES);
    return {
      kind: "opened",
      base: {
        held: await heldIn(database),
        put: putIn(database),
        remove: removeIn(database),
      },
    };
  } catch (error) {
    return { kind: "refused", why: unopenedWords(thrownWords(error)) };
  }
};

const unopened =
  (why: string, earlier: Keeps): Keeps =>
  (key) => {
    const was = earlier(key);
    return {
      read: was.read,
      write: async (text) => {
        await was.write(text);
        return { kind: "refused", why };
      },
      clear: was.clear,
    };
  };

const heldOver = (base: NoteBase, earlier: Keeps): Keeps => {
  const notes = new Map<string, string | null>(base.held);
  return (key) => {
    const was = earlier(key);
    return {
      read: () => {
        const held = notes.get(key);
        return held === undefined ? was.read() : held;
      },
      write: (text) => {
        notes.set(key, text);
        return base.put(key, text);
      },
      clear: () => {
        notes.set(key, null);
        was.clear();
        base.remove(key);
      },
    };
  };
};

/** The same database, with nothing of what it held when it was opened. */
export const emptyNotes = (opened: OpenedNotes): OpenedNotes =>
  opened.kind === "opened"
    ? { ...opened, base: { ...opened.base, held: new Map() } }
    : opened;

export const keptNotes = (opened: OpenedNotes, earlier: Keeps): Keeps =>
  opened.kind === "opened"
    ? heldOver(opened.base, earlier)
    : unopened(opened.why, earlier);

export const durableStartNotes = (
  opened: OpenedNotes,
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem">,
): StartNotes => startNotes(keptNotes(opened, storageKeeps(storage)));
