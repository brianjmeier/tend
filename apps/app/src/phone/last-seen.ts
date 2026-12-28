import {
  data,
  refusal,
  type Call,
} from "../../../../packages/client/src/index";
import type { RelayClient } from "../../../../packages/client/src/relay";
import { LINE_DOWN } from "../../../../packages/client/src/sealed";
import {
  PROCEDURES,
  type ProcedureName,
} from "../../../../packages/protocol/src/index";
import { notPairedHere } from "../../../../packages/protocol/src/phone";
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
export const LAST = "last";
const OPENS_BY_MS = 500;
const KEPT_FOR_MS = 7 * 24 * 60 * 60 * 1_000;

// A copy from the future means the phone's clock was set back, so its age is not known.
const isYoung = ({ at }: Seen, now: number): boolean =>
  at <= now && now - at <= KEPT_FOR_MS;

type Said = (why: string, error: unknown) => void;

const lastOver = (
  first: Seen | null,
  at: string,
  write: (change: (store: IDBObjectStore) => void) => void,
): LastSeen => {
  let held = first;
  return {
    held: () => held,
    keep: (seen) => {
      held = seen;
      write((store) => store.put(seen, at));
    },
    clear: () => {
      held = null;
      write((store) => store.delete(at));
    },
  };
};

export const memoryLast = (first: Seen | null): LastSeen =>
  lastOver(first, LAST, () => {});

const readIn = (
  database: IDBDatabase,
  place: string,
  now: number,
): Promise<Seen | null> =>
  new Promise((resolve, reject) => {
    const reading = database
      .transaction(LAST, "readonly")
      .objectStore(LAST)
      .get(place);
    reading.onerror = () => reject(reading.error);
    reading.onsuccess = () => {
      const read = decodeWith(seenShape, reading.result);
      resolve(
        read.kind === "decoded" && isYoung(read.value, now) ? read.value : null,
      );
    };
  });

type Change = (store: IDBObjectStore) => void;

const writerIn = (factory: IDBFactory, said: Said) => {
  let opened: Promise<IDBDatabase> | null = null;
  const open = (): Promise<IDBDatabase> => {
    const opening = databaseIn(factory, LAST_DATABASE, LAST);
    opened = opening;
    return opening;
  };
  const written = async (
    database: IDBDatabase,
    change: Change,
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
  const write = (change: Change): void => {
    writes = writes
      .then(async () => written(await (opened ?? open()), change))
      .catch(async () => written(await open(), change))
      .catch((error: unknown) => said("keeping what the phone saw", error));
  };
  return { open, write };
};

/** For a pairing that has seen nothing yet. */
export const newLastIn = (
  factory: IDBFactory,
  said: Said,
  at: string,
): LastSeen => lastOver(null, at, writerIn(factory, said).write);

/** Opens what this phone last saw. What is too old or cannot be read is deleted, and the phone waits for its computer. */
export const lastSeenIn = async (
  factory: IDBFactory,
  clock: Clock,
  said: Said,
  at: string,
): Promise<LastSeen> => {
  const { open, write } = writerIn(factory, said);
  const reading = open().then((database) => readIn(database, at, clock.now()));
  const first = await within(clock, OPENS_BY_MS, reading, () => null).catch(
    (error: unknown) => {
      said("reading what the phone last saw", error);
      return null;
    },
  );
  const last = lastOver(first, at, write);
  if (first === null) last.clear();
  return last;
};

export const KEEPS_AFTER_MS = 2_000;
export const KEEPS_EVERY_MS = 30_000;

const WRITTEN_BEFORE = "the person wrote it before the gardens were asked for";
const PHONES_OWN = "it is about this phone, not about any garden";

/** The calls that go before the gardens are here, each because it takes nothing from them. Every other call waits. */
export const GOES_EARLY: Readonly<Partial<Record<ProcedureName, string>>> = {
  "tendies.say": WRITTEN_BEFORE,
  "shares.begin": WRITTEN_BEFORE,
  "shares.append": WRITTEN_BEFORE,
  "shares.complete": WRITTEN_BEFORE,
  "shares.stop": WRITTEN_BEFORE,
  "shares.receive": WRITTEN_BEFORE,
  "shares.media": WRITTEN_BEFORE,
  "phone.say": WRITTEN_BEFORE,
  "phone.push": PHONES_OWN,
  "phone.errands": PHONES_OWN,
  "phone.errandEnded": PHONES_OWN,
  "phone.unpair": PHONES_OWN,
  "person.activity": PHONES_OWN,
};

export type Remembering = {
  readonly client: RelayClient;
  readonly stop: () => void;
};

/** Keeps what the computer says as it changes, and at once when the phone is put away. A computer that no longer knows the phone lets the pairing go. Until it has said anything, only what takes nothing from the gardens goes to it. */
export const remembering = (
  line: RelayClient,
  device: string,
  last: LastSeen,
  clock: Clock,
  visibility: Visibility,
  heard: () => void,
  letGo: () => void,
): Remembering => {
  let unkept: Data | null = null;
  let timer: unknown = null;
  let wait = KEEPS_AFTER_MS;
  let stopped = false;
  const { promise: here, resolve: settles } = Promise.withResolvers<boolean>();
  let current = false;
  const reads = new Map<string, Promise<unknown>>();
  void here.then((came) => {
    current = came;
    reads.clear();
  });
  const whenHere: Call = (name, input) => {
    const goes = async () =>
      (await here) ? line.call(name, input) : refusal("unreachable", LINE_DOWN);
    if (PROCEDURES[name].changes !== "nothing") {
      // What is read after a change is not what was read before it.
      reads.clear();
      return goes();
    }
    if (PROCEDURES[name].listens) return goes();
    const asked = JSON.stringify([name, input]);
    const going = (reads.get(asked) as ReturnType<typeof goes>) ?? goes();
    reads.set(asked, going);
    return going;
  };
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
    if (stopped || last.held()?.data === seen) return;
    unkept = seen;
    timer ??= clock.setTimeout(keep, wait);
  };
  const unwatch = visibility.watch((seen) =>
    seen === "hidden" ? keep() : undefined,
  );
  const stop = (): void => {
    stopped = true;
    settles(false);
    unkept = null;
    rest();
    unwatch();
    unline();
  };
  const unline = line.watch((state) => {
    if (state.kind !== "unpaired") return;
    stop();
    if (notPairedHere(state.why)) letGo();
    else last.clear();
  });
  return {
    client: {
      ...line,
      call: (name, input) =>
        current || name in GOES_EARLY
          ? line.call(name, input)
          : whenHere(name, input),
      live: async (ask, signal, seen) => {
        if (!(await here)) throw new Error(LINE_DOWN);
        return line.live(ask, signal, seen);
      },
      data: (signal, seen) =>
        line.data(signal, (now) => {
          settles(true);
          saw(now);
          heard();
          seen(now);
        }),
    },
    stop,
  };
};
