import { data } from "../../../../packages/client/src/index";
import type { RelayClient } from "../../../../packages/client/src/relay";
import {
  decodeWith,
  struct,
  text,
  whole,
} from "../../../../packages/protocol/src/decode";
import type { Data } from "../../../../packages/view/src/index";
import { within, type Clock } from "../../../../packages/world/src/index";
import { databaseIn } from "../descriptions/starts-kept";
import type { Visibility } from "../transcript/visibility";

/** The gardens as one paired phone last had them from its computer. */
export type Seen = {
  readonly device: string;
  readonly at: number;
  readonly data: Data;
};

export type LastSeen = {
  readonly held: () => Seen | null;
  readonly keep: (seen: Seen) => void;
  readonly clear: () => void;
};

const seenShape = struct<Seen>({ device: text, at: whole, data });

export const LAST_DATABASE = "tend.phone.last";
const LAST = "last";
const OPENS_BY_MS = 500;
const KEPT_FOR_MS = 7 * 24 * 60 * 60 * 1_000;

// A copy from the future means the phone's clock was set back, so its age is not known.
const isYoung = ({ at }: Seen, now: number): boolean =>
  at <= now && now - at <= KEPT_FOR_MS;

type Said = (why: string, error: unknown) => void;

const lastOver = (
  first: Seen | null,
  write: (change: (store: IDBObjectStore) => void) => void,
): LastSeen => {
  let held = first;
  return {
    held: () => held,
    keep: (seen) => {
      held = seen;
      write((store) => store.put(seen, LAST));
    },
    clear: () => {
      held = null;
      write((store) => store.delete(LAST));
    },
  };
};

export const memoryLast = (first: Seen | null): LastSeen =>
  lastOver(first, () => {});

const readIn = (database: IDBDatabase, now: number): Promise<Seen | null> =>
  new Promise((resolve, reject) => {
    const reading = database
      .transaction(LAST, "readonly")
      .objectStore(LAST)
      .get(LAST);
    reading.onerror = () => reject(reading.error);
    reading.onsuccess = () => {
      const read = decodeWith(seenShape, reading.result);
      resolve(
        read.kind === "decoded" && isYoung(read.value, now) ? read.value : null,
      );
    };
  });

/** Opens what this phone last saw. What is too old or cannot be read is deleted, and the phone waits for its computer. */
export const lastSeenIn = async (
  factory: IDBFactory,
  clock: Clock,
  said: Said,
): Promise<LastSeen> => {
  let opened: Promise<IDBDatabase> | null = null;
  const open = (): Promise<IDBDatabase> => {
    const opening = databaseIn(factory, LAST_DATABASE, LAST);
    opened = opening;
    return opening;
  };
  const written = async (
    database: IDBDatabase,
    change: (store: IDBObjectStore) => void,
  ): Promise<void> => {
    const writing = database.transaction(LAST, "readwrite");
    change(writing.objectStore(LAST));
    return new Promise((resolve, reject) => {
      writing.oncomplete = () => resolve();
      writing.onabort = () => reject(writing.error);
    });
  };
  let writes: Promise<void> = Promise.resolve();
  // A web view may close the database while the app is away.
  const write = (change: (store: IDBObjectStore) => void): void => {
    writes = writes
      .then(async () => written(await (opened ?? open()), change))
      .catch(async () => written(await open(), change))
      .catch((error: unknown) => said("keeping what the phone saw", error));
  };
  const reading = open().then((database) => readIn(database, clock.now()));
  const first = await within(clock, OPENS_BY_MS, reading, () => null).catch(
    (error: unknown) => {
      said("reading what the phone last saw", error);
      return null;
    },
  );
  const last = lastOver(first, write);
  if (first === null) last.clear();
  return last;
};

export const KEEPS_AFTER_MS = 2_000;
export const KEEPS_EVERY_MS = 30_000;

export type Remembering = {
  readonly client: RelayClient;
  readonly stop: () => void;
};

/** Keeps what the computer says as it changes, and at once when the phone is put away. */
export const remembering = (
  line: RelayClient,
  device: string,
  last: LastSeen,
  clock: Clock,
  visibility: Visibility,
  heard: () => void,
): Remembering => {
  let unkept: Data | null = null;
  let timer: unknown = null;
  let wait = KEEPS_AFTER_MS;
  const rest = (): void => {
    if (timer !== null) clock.clearTimeout(timer);
    timer = null;
  };
  const keep = (): void => {
    rest();
    if (unkept === null) return;
    last.keep({ device, at: clock.now(), data: unkept });
    unkept = null;
    wait = KEEPS_EVERY_MS;
  };
  const saw = (seen: Data): void => {
    if (last.held()?.data === seen) return;
    unkept = seen;
    timer ??= clock.setTimeout(keep, wait);
  };
  const unwatch = visibility.watch((seen) =>
    seen === "hidden" ? keep() : undefined,
  );
  const stop = (): void => {
    unkept = null;
    rest();
    unwatch();
    unline();
  };
  const unline = line.watch((state) => {
    if (state.kind !== "unpaired") return;
    stop();
    last.clear();
  });
  return {
    client: {
      ...line,
      data: (signal, seen) =>
        line.data(signal, (now) => {
          saw(now);
          heard();
          seen(now);
        }),
    },
    stop,
  };
};
