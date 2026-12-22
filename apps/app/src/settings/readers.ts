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
  where: `in ${at.name}`,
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

export type SettingsStore = {
  readonly held: (key: string) => Held;
  readonly subscribe: (key: string, heard: () => void) => () => void;
  readonly readFor: (source: SettingsSource, moved: unknown) => void;
  readonly read: (source: SettingsSource) => Promise<void>;
  readonly write: (
    source: SettingsSource,
    setting: Setting,
    edit: Edit,
    typed: string | null,
  ) => Promise<Notice | null>;
  readonly save: (
    source: SettingsSource,
    setting: Setting,
    value: Json,
    typed: string | null,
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
  moved: { readonly by: unknown } | null;
};

const READING: Held = {
  listing: { kind: "reading" },
  again: null,
  edits: new Map(),
  notes: new Map(),
};

const wasIn = (listing: Listing, id: SettingId): Json => {
  const listed =
    listing.kind === "read"
      ? listing.listed.find((one) => one.setting.id === id)
      : undefined;
  return listed === undefined ? null : ownOf(listed);
};

const toldOf = (
  answer: ChangeAnswer,
  name: string,
  setting: Setting,
): Notice | null => {
  if (answer.kind === "done") return null;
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
      moved: null,
    };
    readers.set(key, made);
    return made;
  };
  const change = (key: string, next: (held: Held) => Held): void => {
    const reader = readerOf(key);
    reader.held = next(reader.held);
    for (const heard of [...reader.heard]) heard();
  };
  const read = async (source: SettingsSource): Promise<void> => {
    const reader = readerOf(source.key);
    reader.reads += 1;
    const mine = reader.reads;
    const answer = await source.read();
    if (mine !== reader.reads) return;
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
      edits: pendingEdits(held.edits, listed),
    }));
  };
  const note = (key: string, id: SettingId, notice: Notice | null): void =>
    change(key, (held) => ({
      ...held,
      notes:
        notice === null
          ? without(held.notes, id)
          : new Map(held.notes).set(id, notice),
    }));
  const sent = async (
    source: SettingsSource,
    setting: Setting,
    edit: Edit,
    typed: string | null,
  ): Promise<Notice | null> => {
    note(source.key, setting.id, null);
    change(source.key, (held) => ({
      ...held,
      edits: new Map(held.edits).set(setting.id, edit),
    }));
    const was = wasIn(readerOf(source.key).held.listing, setting.id);
    const told = toldOf(
      await source.change({
        id: setting.id,
        value: edit.kind === "default" ? null : edit.value,
        was,
        ...(typed === null ? {} : { typed }),
      }),
      source.name,
      setting,
    );
    if (told !== null)
      change(source.key, (held) => ({
        ...held,
        edits:
          held.edits.get(setting.id) === edit
            ? without(held.edits, setting.id)
            : held.edits,
      }));
    await read(source);
    return told;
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
      if (reader.heard.size === 0) reader.moved = null;
      reader.heard.add(heard);
      return () => void reader.heard.delete(heard);
    },
    readFor: (source, moved) => {
      const reader = readerOf(source.key);
      if (reader.moved !== null && reader.moved.by === moved) return;
      reader.moved = { by: moved };
      void read(source);
    },
    read,
    note,
    write: async (source, setting, edit, typed) => {
      const told = await sent(source, setting, edit, typed);
      if (told !== null) note(source.key, setting.id, told);
      return told;
    },
    save: async (source, setting, value, typed) => {
      const told = await sent(source, setting, { kind: "value", value }, typed);
      if (told === null || told.tone === "error") return told;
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
    send: (typed: string | null) => Promise<T>,
    cancelled: T,
  ): Promise<T> => {
    const at = writtenIn(source, held.listing);
    const change = askedIn(at, setting, edit);
    const sure = isSure(change);
    return (await asks(sure ? change : async () => change))
      ? send(sure ? change.types : null)
      : cancelled;
  };
  return {
    ...held,
    write: (setting, written) =>
      written.kind === "confirmed"
        ? store.write(source, setting, written.edit, null)
        : asked(
            setting,
            written,
            (typed) => store.write(source, setting, written, typed),
            null,
          ),
    saveResult: (setting, value) => {
      const edit = { kind: "value", value } as const;
      return asked<SaveResult>(
        setting,
        edit,
        async (typed) => {
          const notice = await store.write(source, setting, edit, typed);
          return notice === null
            ? { kind: "saved" }
            : { kind: "notice", notice };
        },
        { kind: "cancelled" },
      );
    },
    save: (setting, value) =>
      asked(
        setting,
        { kind: "value", value },
        (typed) => store.save(source, setting, value, typed),
        null,
      ),
    replaceSecret: async (setting, value) =>
      (await asks(async () =>
        replacedIn(held.listing, setting, source.name),
      )) && store.replaceSecret(source, setting, value, secrets),
    removeSecret: (setting) => store.removeSecret(source, setting, secrets),
    refuse: (setting, why) =>
      store.note(source.key, setting.id, { words: why, tone: "error" }),
  };
};

export const useGardenSettings = (
  readers: SettingsReaders,
  at: GardenAt,
  moved: unknown,
  secrets: SecretCalls,
): DeclaredState =>
  useHeld(readers.store, readers.sourceOf(at), moved, secrets, readers.asks);
