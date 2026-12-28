import {
  forgetPairing,
  keepPairing,
  keptPairing,
  type Keep,
  type KeptRead,
  memoryKeep,
  type Pairing,
  type Written,
} from "../../../../packages/client/src/pairing";
import { parsedJson } from "../../../../packages/client/src/index";
import { isRecord, UploadId } from "../../../../packages/protocol/src/index";
import {
  thrownWords,
  within,
  type Ids,
  type Timers,
} from "../../../../packages/world/src/index";
import { KEEPS_NO_SENDS, type SendKeep } from "../composer/attachments";
import type { SendStore } from "../composer/send-keep";
import type { Stashes } from "../composer/stash";
import {
  startNotes,
  type Keeps,
  type StartNotes,
} from "../descriptions/starts";
import { NOWHERE } from "../shell/tabs";
import { LAST, memoryLast, type LastSeen } from "./last-seen";
import type { Asked } from "./surface";

const UNDER = "tend.of";

const CLEANS_BY_MS = 10_000;

type KeptHere = {
  readonly at: "localStorage" | "sessionStorage" | "IndexedDB";
  /** The whole key or database name, or all of it before a dot and what tells one from another. A pairing keeps it under its own name. */
  readonly name: string;
  readonly holds: string;
  readonly goes: "with its pairing" | "stays";
};

const goes = (at: KeptHere["at"], name: string, holds: string): KeptHere => ({
  at,
  name,
  holds,
  goes: "with its pairing",
});

const stays = (at: KeptHere["at"], name: string, holds: string): KeptHere => ({
  at,
  name,
  holds,
  goes: "stays",
});

/** Everything the page keeps on a phone. Letting a pairing go removes all but what stays, listed here or not. */
export const KEPT_HERE: readonly KeptHere[] = [
  stays("localStorage", "tend.phone.pairing", "the pairing itself"),
  stays("localStorage", "tend.look", "light or dark, as last drawn"),
  stays("localStorage", "tend.tendy.stood", "where Tendy stood as Tend opened"),
  stays("localStorage", "tend.tendy.started", "whether Tendy came down before"),
  stays("sessionStorage", "tend.opened", "whether Tend opened before"),
  goes("localStorage", UNDER, "all below, under a pairing's own name"),
  goes("localStorage", "tend.chat.sends", "messages and shares on their way"),
  goes("localStorage", "tend.chat.stash", "drafts set aside"),
  goes("localStorage", "tend.comments.drafts", "comments not sent"),
  goes("localStorage", "tend.settings", "entries typed and not saved"),
  goes("localStorage", "tend.chat.reading", "the place in each conversation"),
  goes("localStorage", "tend.comments.seen", "the comments seen"),
  goes("localStorage", "tend.talks.looked", "when each talk was looked at"),
  goes("localStorage", "tend.canvas.camera", "the view of each canvas"),
  goes("localStorage", "tend.board.place", "the place on each board"),
  goes("localStorage", "tend.bubble", "the size of each Tendy's bubble"),
  goes("localStorage", "tend.side.backyard", "whether the Backyard is open"),
  goes("localStorage", "tend.panes", "the boards open"),
  goes("localStorage", "tend.page.starting", "designs that were starting"),
  goes("IndexedDB", "tend.page.starting", "designs that were starting"),
  goes("IndexedDB", "tend.page.sending", "files on their way"),
  goes("IndexedDB", "tend.phone.last", "the copy of the gardens"),
];

const staysHere = (name: string): boolean =>
  KEPT_HERE.some((one) => one.goes === "stays" && one.name === name);

/** Where a pairing keeps its things. A pairing saved without a name keeps them under none. */
export const placeUnder =
  (name: string) =>
  (key: string): string =>
    name === "" ? key : `${UNDER}.${name}.${key}`;

const isUnder = (name: string, key: string): boolean =>
  name === ""
    ? !key.startsWith(`${UNDER}.`)
    : key.startsWith(placeUnder(name)(""));

/** Whether the phone's own side may still hold things of the pairing before. */
type Native = "done" | "owed";

type Paired = {
  readonly kind: "paired";
  readonly pairing: Pairing;
  readonly under: string;
  readonly native: Native;
};

/** What the phone's record of its pairing says. It is one text, so a new pairing and the end of the old one are the same write. */
export type Saved =
  | Paired
  | { readonly kind: "none" }
  | { readonly kind: "forgotten" }
  | { readonly kind: "spoiled" }
  | { readonly kind: "unread"; readonly why: string };

const FORGOTTEN = JSON.stringify({ forgotten: true });

const pairedOf = (read: KeptRead, under: string, native: Native): Saved =>
  read.kind === "kept"
    ? { kind: "paired", pairing: read.pairing, under, native }
    : { kind: read.kind };

const savedIn = (text: string): Saved => {
  if (text === FORGOTTEN) return { kind: "forgotten" };
  const pairingIn = (said: string): KeptRead =>
    keptPairing({ ...memoryKeep(), read: () => said });
  const parsed = parsedJson(text);
  if (parsed.kind === "broken") return { kind: "spoiled" };
  if (!isRecord(parsed.value) || !("under" in parsed.value))
    return pairedOf(pairingIn(text), "", "done");
  const { pairing, under, native } = parsed.value;
  return typeof under === "string" && under !== ""
    ? pairedOf(
        pairingIn(JSON.stringify(pairing)),
        under,
        native === "done" ? "done" : "owed",
      )
    : { kind: "spoiled" };
};

const namesIn = (storage: PageStorage): readonly string[] =>
  Array.from({ length: storage.length }, (_, at) => storage.key(at)).filter(
    (name) => name !== null,
  );

export const savedOn = (record: PairingRecord, local: PageStorage): Saved => {
  try {
    const text = record.read();
    if (text !== null) return savedIn(text);
    // Forgetting leaves word until all is removed, so a record that is missing beside such a thing was not read.
    return namesIn(local).some((name) => name.startsWith(`${UNDER}.`))
      ? { kind: "unread", why: "its record is missing" }
      : { kind: "none" };
  } catch (error) {
    return { kind: "unread", why: thrownWords(error) };
  }
};

/** Where the pairing is saved. A read that fails throws. */
export type PairingRecord = Keep;

export type PageStorage = Pick<
  Storage,
  "length" | "key" | "getItem" | "setItem" | "removeItem"
>;

/** What the garden of one pairing keeps on the phone. Once the pairing is let go it keeps nothing more. */
export type PairingKeeps = {
  readonly stashes: Stashes;
  readonly sends: SendKeep;
  readonly starts: StartNotes;
  readonly last: LastSeen;
};

type Goes = (name: string) => boolean;

export type KeptPorts = {
  readonly record: PairingRecord;
  readonly local: PageStorage;
  readonly session: PageStorage;
  /** Removes from every database of the page what goes by its name, asked as it is removed. */
  readonly swept: (goes: Goes) => Promise<void>;
  /** For a pairing that has seen nothing yet. */
  readonly last: (at: string) => LastSeen;
  readonly sends: () => SendStore;
  /** A keeper of what designs were starting; a new one remembers nothing of the one before. */
  readonly notes: () => Keeps;
  readonly ids: Ids;
  readonly timers: Timers;
  readonly said: (why: string, error: unknown) => void;
};

/** Owns the pairing on this phone and all that is kept for it. Only what is certainly not of a pairing in use is ever removed. */
export type KeptOnPhone = {
  readonly first: Saved;
  readonly pairing: () => Pairing | null;
  /** Whether this phone certainly has no pairing, rather than one it could not read. */
  readonly hasNone: () => boolean;
  readonly of: (pairing: Pairing) => PairingKeeps;
  /** Puts the phone on this pairing for good, or changes nothing. */
  readonly pairs: (pairing: Pairing) => Written;
  /** Lets go of what is kept for a pairing its computer no longer knows. */
  readonly unpaired: (pairing: Pairing) => void;
  readonly forgets: () => void;
  /** Removes what is left of pairings let go. */
  readonly cleans: (native: () => Promise<Asked>) => Promise<Asked>;
  readonly owes: () => boolean;
  /** Whether what the phone's own side holds may still be of the pairing before. */
  readonly owesNative: () => boolean;
};

const REFUSED_NOTE = {
  kind: "refused",
  why: "this phone let its pairing go",
} as const;

const NOTHING_KEPT: PairingKeeps = {
  stashes: () => NOWHERE,
  sends: KEEPS_NO_SENDS,
  starts: startNotes(() => ({
    read: () => null,
    write: () => REFUSED_NOTE,
    clear: () => {},
  })),
  last: memoryLast(null),
};

const sweptOne = (
  factory: IDBFactory,
  name: string,
  goes: Goes,
): Promise<void> =>
  new Promise((resolve, reject) => {
    const opening = factory.open(name);
    // One that is not there must not be made here, without its store.
    opening.onupgradeneeded = () => opening.transaction?.abort();
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const database = opening.result;
      const sweeping = (): void => {
        const stores = [...database.objectStoreNames];
        if (stores.length === 0) return resolve();
        const removing = database.transaction(stores, "readwrite", {
          durability: "strict",
        });
        removing.oncomplete = () => resolve();
        removing.onabort = () => reject(removing.error);
        for (const store of stores) {
          const things = removing.objectStore(store);
          const asked = things.getAllKeys();
          asked.onsuccess = () => {
            for (const key of asked.result) {
              const called = Array.isArray(key) ? key[0] : key;
              if (goes(String(called))) things.delete(key);
            }
          };
        }
      };
      try {
        sweeping();
      } catch (error) {
        reject(error);
      } finally {
        // It closes once what was begun on it has ended.
        database.close();
      }
    };
  });

export const sweptIn =
  (factory: IDBFactory) =>
  async (goes: Goes): Promise<void> => {
    const all = await Promise.allSettled(
      (await factory.databases()).flatMap(({ name }) =>
        name === undefined ? [] : [sweptOne(factory, name, goes)],
      ),
    );
    for (const one of all) if (one.status === "rejected") throw one.reason;
  };

export const keptOnPhone = (
  ports: KeptPorts,
  first: Saved,
  seen: LastSeen,
): KeptOnPhone => {
  const { record, local, session, swept, ids, timers, said } = ports;
  let now: Saved = first;
  let native: Native =
    first.kind === "paired"
      ? first.native
      : first.kind === "forgotten"
        ? "owed"
        : "done";
  let last = seen;
  let opened: PairingKeeps | null = null;
  let close = (): void => {};
  let changes = 0;
  let owes = true;
  if (first.kind === "paired" && seen.held()?.device !== first.pairing.device)
    seen.clear();

  const goes = (name: string): boolean => {
    if (staysHere(name)) return false;
    if (now.kind === "paired") return !isUnder(now.under, name);
    return now.kind === "forgotten";
  };

  const written = (pairing: Pairing, under: string, owed: Native): Written =>
    keepPairing(
      {
        ...record,
        write: (text) =>
          record.write(
            JSON.stringify({
              pairing: JSON.parse(text),
              under,
              native: owed,
            }),
          ),
      },
      pairing,
    );

  const becomes = (next: Saved): void => {
    close();
    close = () => {};
    last.clear();
    opened = null;
    now = next;
    native = "owed";
    changes += 1;
    owes = true;
    last =
      next.kind === "paired"
        ? ports.last(placeUnder(next.under)(LAST))
        : memoryLast(null);
  };

  const tried = async (act: () => unknown): Promise<string | null> => {
    try {
      await act();
      return null;
    } catch (error) {
      said("letting a pairing go", error);
      return thrownWords(error);
    }
  };

  const open = (under: string): PairingKeeps => {
    let isOpen = true;
    let isRead = true;
    const placed = placeUnder(under);
    const store = ports.sends();
    const notes = ports.notes();
    const mine = last;
    close = () => {
      isOpen = false;
      store.stop();
    };
    const file = (key: UploadId): UploadId => UploadId.spelled(placed(key));
    return {
      stashes: (key) => ({
        read: () => {
          if (!isOpen) return null;
          try {
            return local.getItem(placed(key));
          } catch (error) {
            isRead = false;
            throw error;
          }
        },
        write: (text) => {
          if (isOpen) local.setItem(placed(key), text);
        },
      }),
      sends: {
        keep: (key, blob) => store.keep(file(key), blob),
        read: (key, offset, length) => store.read(file(key), offset, length),
        drop: (key) => store.drop(file(key)),
        dropAllBut: async (keys) => {
          // A list that could not be read names no file, and none is dropped for it.
          if (isRead) await store.dropAllBut(new Set([...keys].map(placed)));
        },
        claim: store.claim,
        release: store.release,
      },
      starts: startNotes((key) => {
        const note = notes(placed(key));
        return {
          read: () => (isOpen ? note.read() : null),
          write: (text) => (isOpen ? note.write(text) : REFUSED_NOTE),
          clear: () => {
            if (isOpen) note.clear();
          },
        };
      }),
      last: {
        ...mine,
        keep: (what) => {
          if (isOpen) mine.keep(what);
        },
      },
    };
  };

  const sweeps = async (storage: PageStorage): Promise<void> => {
    const whys = await Promise.all(
      namesIn(storage)
        .filter(goes)
        .map((name) => tried(() => storage.removeItem(name))),
    );
    const why = whys.find((one) => one !== null);
    if (why !== undefined) throw new Error(why);
  };

  const clearsNative = async (
    clear: () => Promise<Asked>,
    mine: number,
  ): Promise<void> => {
    const answer = await clear();
    if (answer.kind === "refused") throw new Error(answer.why);
    if (mine !== changes) return;
    // Until it is noted, the next start would clear it again, so nothing there is this pairing's yet.
    if (now.kind === "paired") {
      const noted = written(now.pairing, now.under, "done");
      if (noted.kind === "refused") throw new Error(noted.why);
    }
    native = "done";
  };

  return {
    first,
    pairing: () => (now.kind === "paired" ? now.pairing : null),
    hasNone: () => now.kind === "none" || now.kind === "forgotten",
    owes: () => owes,
    owesNative: () => native === "owed",
    of: (pairing) => {
      if (now.kind !== "paired" || pairing !== now.pairing) return NOTHING_KEPT;
      opened ??= open(now.under);
      return opened;
    },
    pairs: (pairing) => {
      const under = ids.mint();
      const kept = written(pairing, under, "owed");
      if (kept.kind === "written")
        becomes({ kind: "paired", pairing, under, native: "owed" });
      return kept;
    },
    unpaired: (pairing) => {
      if (now.kind !== "paired" || pairing !== now.pairing) return;
      const under = ids.mint();
      written(pairing, under, "owed");
      becomes({ kind: "paired", pairing, under, native: "owed" });
      opened = NOTHING_KEPT;
    },
    forgets: () => {
      if (record.write(FORGOTTEN).kind === "refused") forgetPairing(record);
      becomes({ kind: "forgotten" });
    },
    cleans: (clear) => {
      const mine = changes;
      const all = Promise.all([
        tried(() => sweeps(local)),
        tried(() => sweeps(session)),
        tried(() => swept(goes)),
        tried(async () => {
          if (native === "owed") await clearsNative(clear, mine);
        }),
      ]).then(async (whys): Promise<Asked> => {
        const left =
          whys.find((one) => one !== null) ??
          (await tried(() => {
            if (mine !== changes || now.kind !== "forgotten") return;
            forgetPairing(record);
            if (record.read() !== null)
              throw new Error("its pairing could not be removed");
          }));
        if (left !== null) return { kind: "refused", why: left };
        if (mine === changes) owes = false;
        return { kind: "done" };
      });
      return within(timers, CLEANS_BY_MS, all, () => ({
        kind: "refused",
        why: "its storage did not answer in time",
      }));
    },
  };
};

/** What the phone finds of its pairing as Tend starts. */
export const openedOnPhone = async (
  ports: KeptPorts,
  seenAt: (at: string) => Promise<LastSeen>,
): Promise<KeptOnPhone> => {
  const saved = savedOn(ports.record, ports.local);
  const seen =
    saved.kind === "paired"
      ? await seenAt(placeUnder(saved.under)(LAST))
      : memoryLast(null);
  return keptOnPhone(ports, saved, seen);
};
