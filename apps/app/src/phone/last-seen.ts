import { data } from "../../../../packages/client/src/index";
import type { RelayClient } from "../../../../packages/client/src/relay";
import {
  decodeWith,
  struct,
  text,
  whole,
} from "../../../../packages/protocol/src/decode";
import type { Data } from "../../../../packages/view/src/index";
import {
  within,
  type Clock,
  type Timers,
} from "../../../../packages/world/src/index";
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

const readIn = (database: IDBDatabase): Promise<Seen | null> =>
  new Promise((resolve, reject) => {
    const reading = database
      .transaction(LAST, "readonly")
      .objectStore(LAST)
      .get(LAST);
    reading.onerror = () => reject(reading.error);
    reading.onsuccess = () => {
      const read = decodeWith(seenShape, reading.result);
      resolve(read.kind === "decoded" ? read.value : null);
    };
  });

/** Opens what this phone last saw. A store that fails or is slow holds nothing, so the phone waits for its computer. */
export const lastSeenIn = async (
  factory: IDBFactory,
  timers: Timers,
  said: Said,
): Promise<LastSeen> => {
  const opening = databaseIn(factory, LAST_DATABASE, LAST);
  const write = (change: (store: IDBObjectStore) => void): void => {
    opening
      .then((database) =>
        change(database.transaction(LAST, "readwrite").objectStore(LAST)),
      )
      .catch((error: unknown) => said("keeping what the phone saw", error));
  };
  const first = await within(timers, OPENS_BY_MS, opening.then(readIn), () => {
    return null;
  }).catch((error: unknown) => {
    said("reading what the phone last saw", error);
    return null;
  });
  return lastOver(first, write);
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
