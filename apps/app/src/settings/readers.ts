import { useCallback, useEffect, useSyncExternalStore } from "react";

import {
  whyAlone,
  type Json,
  type ListedSetting,
  type Setting,
  type SettingChange,
  type SettingId,
  type TendyId,
  type TypedChange,
} from "../../../../packages/protocol/src/index";
import {
  settingWords,
  waitsWords,
} from "../../../../packages/view/src/waiting";
import type { Ask, ChangeAnswer, SettingsAnswer } from "../descriptions/acts";
import type { Notice } from "../kit/refusal";
import { useQuietLine } from "../quiet-lines";
import {
  askedIn,
  isSure,
  whyOf,
  type AskedChange,
  type AsksFirst,
  type WrittenIn,
} from "./asked-change";
import { ownOf, pendingEdits, without, type Edit, type Edits } from "./edits";
import type { DeclaredState, Listing, SaveResult } from "./use-declared";

export type GardenAt = {
  readonly id: TendyId;
  readonly name: string;
  readonly home: boolean;
  readonly around: readonly TendyId[];
};

export type Held = {
  readonly listing: Listing;
  readonly again: string | null;
  readonly edits: Edits;
  readonly notes: ReadonlyMap<SettingId, Notice>;
};

export type SettingsSource = {
  readonly key: string;
  readonly name: string;
  readonly around: readonly TendyId[];
  readonly read: () => Promise<SettingsAnswer>;
  readonly change: (
    change: SettingChange | TypedChange,
  ) => Promise<ChangeAnswer>;
};

export type SecretCalls = {
  readonly keep: (id: SettingId, value: string) => Promise<string | null>;
  readonly remove: (id: SettingId) => Promise<string | null>;
};

export const writtenIn = (
  at: Pick<SettingsSource, "name" | "around">,
  listing: Listing,
): WrittenIn => ({
  where: at.around.length === 0 ? `on ${at.name}` : `in ${at.name}`,
  around: at.around,
  listed: listing.kind === "read" ? listing.listed : [],
});

const listedIn = (listing: Listing, setting: Setting): ListedSetting | null =>
  listing.kind === "read"
    ? (listing.listed.find((one) => one.setting.id === setting.id) ?? null)
    : null;

const replacedIn = (
  listing: Listing,
  setting: Setting,
  where: string,
): AskedChange => ({
  title: `Replace ${setting.label} in ${where}?`,
  why: whyOf(listedIn(listing, setting)?.critical ?? null),
});

// What a setting held as the person saw it when they pressed, which is what their change is built on, and the change of theirs it came from where that one was not listed yet.
export type Seen = { readonly value: Json; readonly edit: Edit | null };

export type SettingsStore = {
  readonly held: (key: string) => Held;
  readonly subscribe: (key: string, heard: () => void) => () => void;
  readonly readFor: (source: SettingsSource, moved: unknown) => void;
  readonly readOnLine: (source: SettingsSource, line: number) => void;
  readonly read: (source: SettingsSource) => Promise<void>;
  readonly write: (
    source: SettingsSource,
    setting: Setting,
    edit: Edit,
    typed: string | null,
    seen: Seen,
  ) => Promise<Notice | null>;
  readonly save: (
    source: SettingsSource,
    setting: Setting,
    value: Json,
    typed: string | null,
    seen: Seen,
  ) => Promise<Notice | null>;
  readonly replaceSecret: (
    source: SettingsSource,
    setting: Setting,
    value: string,
    secrets: SecretCalls,
  ) => Promise<boolean>;
  readonly removeSecret: (
    source: SettingsSource,
    setting: Setting,
    secrets: SecretCalls,
  ) => Promise<boolean>;
  readonly note: (key: string, id: SettingId, notice: Notice | null) => void;
};

export type SettingsReaders = {
  readonly store: SettingsStore;
  readonly sourceOf: (at: GardenAt) => SettingsSource;
  readonly asks: AsksFirst;
};

type Reader = {
  held: Held;
  readonly heard: Set<() => void>;
  reads: number;
  latest: Promise<void> | null;
  refresh: SettingsSource | null;
  readonly sending: Map<SettingId, Sending>;
  readonly landed: WeakSet<Edit>;
  readonly refusals: WeakMap<Edit, Notice>;
  moved: { readonly by: unknown } | null;
  line: number | null;
};

// The last change of a setting on its way: the next one waits for it, and is written over what it leaves.
type Sending = { readonly told: Promise<Notice | null> };

const READING: Held = {
  listing: { kind: "reading" },
  again: null,
  edits: new Map(),
  notes: new Map(),
};

const valueOf = (edit: Edit): Json =>
  edit.kind === "default" ? null : edit.value;

// A list or a record is changed as a whole, so each change of it is built on the one before, where a single value stands alone.
const isWhole = (value: Json): boolean =>
  typeof value === "object" && value !== null;

const wasIn = (listing: Listing, id: SettingId): Json => {
  const listed =
    listing.kind === "read"
      ? listing.listed.find((one) => one.setting.id === id)
      : undefined;
  return listed === undefined ? null : ownOf(listed);
};

export const seenIn = (
  held: Pick<Held, "listing" | "edits">,
  id: SettingId,
): Seen => {
  const edit = held.edits.get(id) ?? null;
  return {
    edit,
    value: edit === null ? wasIn(held.listing, id) : valueOf(edit),
  };
};

const toldOf = (
  answer: ChangeAnswer,
  name: string,
  setting: Setting,
): Notice | null => {
  if (answer.kind === "done") return null;
  if (answer.kind === "doneLeaving")
    return { words: answer.left, tone: "info" };
  if (answer.kind === "waits")
    return {
      words: `${waitsWords(settingWords(name), answer.machine)}.`,
      tone: "info",
    };
  return { words: whyAlone(setting.label, answer.why), tone: "error" };
};

export const settingsStore = (): SettingsStore => {
  const readers = new Map<string, Reader>();
  const readerOf = (key: string): Reader => {
    const found = readers.get(key);
    if (found !== undefined) return found;
    const made: Reader = {
      held: READING,
      heard: new Set(),
      reads: 0,
      latest: null,
      refresh: null,
      sending: new Map(),
      landed: new WeakSet(),
      refusals: new WeakMap(),
      moved: null,
      line: null,
    };
    readers.set(key, made);
    return made;
  };
  const change = (key: string, next: (held: Held) => Held): void => {
    const reader = readerOf(key);
    const held = next(reader.held);
    if (held === reader.held) return;
    reader.held = held;
    for (const heard of [...reader.heard]) heard();
  };
  const read = (source: SettingsSource): Promise<void> => {
    const reader = readerOf(source.key);
    reader.refresh = null;
    reader.latest = readNow(source, reader);
    return reader.latest;
  };
  const refresh = (source: SettingsSource, reader: Reader): void => {
    if (reader.latest !== null) reader.refresh = source;
    else void read(source);
  };
  const readNow = async (
    source: SettingsSource,
    reader: Reader,
  ): Promise<void> => {
    reader.reads += 1;
    const mine = reader.reads;
    try {
      const answer = await source.read();
      if (mine !== reader.reads) return reader.latest ?? undefined;
      if (answer.kind === "refused")
        return change(source.key, (held) =>
          held.listing.kind === "read"
            ? { ...held, again: answer.why }
            : { ...held, listing: { kind: "refused", why: answer.why } },
        );
      const listed = answer.listed;
      change(source.key, (held) => ({
        ...held,
        listing: { kind: "read", listed },
        again: null,
        edits: pendingEdits(
          new Map(
            [...held.edits].filter(([, edit]) => !reader.landed.has(edit)),
          ),
          listed,
        ),
      }));
    } finally {
      // Show each answer even if live updates are arriving faster than
      // the link can reply. A save waits for its own read, not the next one.
      if (mine === reader.reads) {
        reader.latest = null;
        if (reader.refresh !== null) void read(reader.refresh);
      }
    }
  };
  const note = (key: string, id: SettingId, notice: Notice | null): void =>
    change(key, (held) =>
      notice === null && !held.notes.has(id)
        ? held
        : {
            ...held,
            notes:
              notice === null
                ? without(held.notes, id)
                : new Map(held.notes).set(id, notice),
          },
    );
  const dropped = (key: string, id: SettingId, edit: Edit): void => {
    if (readerOf(key).held.edits.get(id) === edit)
      change(key, (held) => ({ ...held, edits: without(held.edits, id) }));
  };
  const sentOver = async (
    source: SettingsSource,
    setting: Setting,
    edit: Edit,
    typed: string | null,
    was: Json,
  ): Promise<Notice | null> => {
    const answer = await source.change({
      id: setting.id,
      value: valueOf(edit),
      was,
      ...(typed === null ? {} : { typed }),
    });
    const told = toldOf(answer, source.name, setting);
    // A saved value shows until the next read that works: from then on, what the daemon lists shows.
    const { landed, refusals } = readerOf(source.key);
    if (answer.kind === "done" || answer.kind === "doneLeaving")
      landed.add(edit);
    else dropped(source.key, setting.id, edit);
    if (told?.tone === "error") refusals.set(edit, told);
    // The daemon has committed the edit. Its value remains on screen until
    // the fresh listing arrives. A refusal still waits for the actual value.
    if (answer.kind === "done") void read(source);
    else await read(source);
    return told;
  };
  // Where what the person saw was refused, a list built on it is refused for the same reason, and a single value goes over what is held.
  const sentOnSeen = (
    source: SettingsSource,
    setting: Setting,
    edit: Edit,
    typed: string | null,
    seen: Seen,
  ): Promise<Notice | null> => {
    const { held, refusals } = readerOf(source.key);
    const refused = seen.edit === null ? undefined : refusals.get(seen.edit);
    if (refused === undefined)
      return sentOver(source, setting, edit, typed, seen.value);
    if (!isWhole(valueOf(edit)) && !isWhole(seen.value))
      return sentOver(
        source,
        setting,
        edit,
        typed,
        wasIn(held.listing, setting.id),
      );
    dropped(source.key, setting.id, edit);
    refusals.set(edit, refused);
    return Promise.resolve(refused);
  };
  const sent = async (
    source: SettingsSource,
    setting: Setting,
    edit: Edit,
    typed: string | null,
    seen: Seen,
  ): Promise<Notice | null> => {
    const { sending } = readerOf(source.key);
    const before = sending.get(setting.id);
    note(source.key, setting.id, null);
    change(source.key, (held) => ({
      ...held,
      edits: new Map(held.edits).set(setting.id, edit),
    }));
    const mine: Sending = {
      told:
        before === undefined
          ? sentOnSeen(source, setting, edit, typed, seen)
          : before.told.then(() =>
              sentOnSeen(source, setting, edit, typed, seen),
            ),
    };
    sending.set(setting.id, mine);
    try {
      return await mine.told;
    } finally {
      if (sending.get(setting.id) === mine) sending.delete(setting.id);
    }
  };
  const told = async (
    source: SettingsSource,
    setting: Setting,
    call: () => Promise<string | null>,
  ): Promise<boolean> => {
    note(source.key, setting.id, null);
    const why = await call();
    if (why !== null)
      note(source.key, setting.id, { words: why, tone: "error" });
    await read(source);
    return why === null;
  };
  return {
    held: (key) => readerOf(key).held,
    subscribe: (key, heard) => {
      const reader = readerOf(key);
      if (reader.heard.size === 0) {
        reader.moved = null;
        reader.line = null;
      }
      reader.heard.add(heard);
      return () => {
        reader.heard.delete(heard);
        if (reader.heard.size === 0) reader.refresh = null;
      };
    },
    readFor: (source, moved) => {
      const reader = readerOf(source.key);
      if (reader.moved !== null && reader.moved.by === moved) return;
      const opening = reader.moved === null;
      reader.moved = { by: moved };
      if (opening) void read(source);
      else refresh(source, reader);
    },
    readOnLine: (source, line) => {
      const reader = readerOf(source.key);
      if (reader.line === line) return;
      reader.line = line;
      refresh(source, reader);
    },
    read,
    note,
    write: async (source, setting, edit, typed, seen) => {
      const told = await sent(source, setting, edit, typed, seen);
      note(source.key, setting.id, told);
      return told;
    },
    save: async (source, setting, value, typed, seen) => {
      const edit = { kind: "value", value } as const;
      const told = await sent(source, setting, edit, typed, seen);
      if (told?.tone === "error") return told;
      note(source.key, setting.id, told);
      return null;
    },
    replaceSecret: (source, setting, value, secrets) =>
      told(source, setting, () => secrets.keep(setting.id, value)),
    removeSecret: (source, setting, secrets) =>
      told(source, setting, () => secrets.remove(setting.id)),
  };
};

export const settingsReaders = (
  store: SettingsStore,
  ask: () => Ask,
  asks: AsksFirst,
): SettingsReaders => ({
  store,
  asks,
  sourceOf: (at) => ({
    key: at.id,
    name: at.name,
    around: at.around,
    read: () =>
      ask()({ kind: "readSettings", garden: at.home ? "home" : at.id }),
    change: (one) =>
      ask()({ kind: "changeSettings", garden: at.id, changes: [one] }),
  }),
});

// A cancelled save is told, so a form keeps what was typed in it.
const NOTHING_CHANGED: Notice = {
  words: "Nothing was changed.",
  tone: "info",
};

const UNDER_SECRETS = async (): Promise<string> =>
  "A secret is replaced or removed under Secrets in Settings.";

export const KEPT_UNDER_SECRETS: SecretCalls = {
  keep: UNDER_SECRETS,
  remove: UNDER_SECRETS,
};

export const useHeld = (
  store: SettingsStore,
  source: SettingsSource,
  moved: unknown,
  secrets: SecretCalls,
  asks: AsksFirst,
): DeclaredState => {
  const subscribe = useCallback(
    (heard: () => void) => store.subscribe(source.key, heard),
    [store, source.key],
  );
  const held = useSyncExternalStore(subscribe, () => store.held(source.key));
  useEffect(
    () => store.readFor(source, moved),
    [store, source.key, source.name, moved],
  );
  const asked = async <T>(
    setting: Setting,
    edit: Edit,
    send: (typed: string | null, seen: Seen) => Promise<T>,
    cancelled: T,
  ): Promise<T> => {
    // Kept from the press: a change made elsewhere while the question is open is refused, not written over.
    const seen = seenIn(held, setting.id);
    const at = writtenIn(source, held.listing);
    const change = askedIn(at, setting, edit);
    const sure = isSure(change);
    return (await asks(sure ? change : async () => change))
      ? send(sure ? change.types : null, seen)
      : cancelled;
  };
  return {
    ...held,
    write: (setting, written) =>
      written.kind === "confirmed"
        ? store.write(
            source,
            setting,
            written.edit,
            null,
            seenIn(held, setting.id),
          )
        : asked(
            setting,
            written,
            (typed, seen) => store.write(source, setting, written, typed, seen),
            null,
          ),
    saveResult: (setting, value) => {
      const edit = { kind: "value", value } as const;
      return asked<SaveResult>(
        setting,
        edit,
        async (typed, seen) => {
          const notice = await store.write(source, setting, edit, typed, seen);
          return notice === null
            ? { kind: "saved" }
            : { kind: "notice", notice };
        },
        { kind: "cancelled" },
      );
    },
    save: (setting, value) =>
      asked<Notice | null>(
        setting,
        { kind: "value", value },
        (typed, seen) => store.save(source, setting, value, typed, seen),
        NOTHING_CHANGED,
      ),
    replaceSecret: async (setting, value) =>
      (await asks(async () =>
        replacedIn(held.listing, setting, source.name),
      )) && store.replaceSecret(source, setting, value, secrets),
    removeSecret: (setting) => store.removeSecret(source, setting, secrets),
    refuse: (setting, why) =>
      store.note(source.key, setting.id, { words: why, tone: "error" }),
    unsay: (setting) => store.note(source.key, setting.id, null),
  };
};

export const useGardenSettings = (
  readers: SettingsReaders,
  at: GardenAt,
  moved: unknown,
  secrets: SecretCalls,
): DeclaredState => {
  const source = readers.sourceOf(at);
  useQuietLine((line) => readers.store.readOnLine(source, line));
  return useHeld(readers.store, source, moved, secrets, readers.asks);
};
