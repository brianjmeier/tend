import type { ReactNode } from "react";

import {
  SETTINGS_SAVE,
  type CallReply,
  type Json,
  type ListedSetting,
  type ProposedHere,
  type ProposedRow,
  type ProposedSettings,
  type SettingEdit,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { homeOf, type Data } from "../../../../packages/view/src/index";
import type {
  AskQuestionView,
  AskView,
} from "../../../../packages/view/src/index";
import { machineWords } from "../../../../packages/view/src/machines";
import { nameIn } from "../../../../packages/view/src/waiting";
import { useAskedFirst } from "../descriptions/asked-first";
import { useLiveHere } from "../descriptions/live";
import { useReadersHere } from "../descriptions/settings-port";
import {
  savedChangeOf,
  savedValue,
  UNREAD_SETTING,
  whyOf,
  type AskedChange,
  type Saved,
  type SettingsReaders,
} from "../settings/readers";

type SavedSet = {
  readonly settings: ProposedSettings | null;
  readonly edits: readonly SettingEdit[];
};

type SettingRow = Extract<ProposedRow, { readonly kind: "setting" }>;

const savesIn = (ask: AskView, question: AskQuestionView): boolean =>
  question.settings !== null ||
  (ask.raisedBy === "tend" && question.options[0]?.label === SETTINGS_SAVE);

const savedIn = (
  ask: AskView,
  replies: readonly CallReply[],
): readonly SavedSet[] =>
  ask.questions.flatMap((question, at) => {
    const reply = replies[at];
    const save = question.options[0];
    if (
      !savesIn(ask, question) ||
      save === undefined ||
      reply === undefined ||
      (reply.kind !== "picked" && reply.kind !== "edited") ||
      !reply.labels.includes(save.label)
    )
      return [];
    return [
      {
        settings: question.settings,
        edits: reply.kind === "edited" ? reply.edits : [],
      },
    ];
  });

const listedIn = async (
  readers: SettingsReaders | null,
  data: Data | null,
  garden: TendyId,
): Promise<readonly ListedSetting[]> => {
  if (readers === null || data === null) return [];
  if (readers.store.held(garden).listing.kind !== "read")
    await readers.store.read(
      readers.sourceOf({
        id: garden,
        name: nameIn(data, garden),
        home: homeOf(data)?.id === garden,
      }),
    );
  const { listing } = readers.store.held(garden);
  return listing.kind === "read" ? listing.listed : [];
};

const plainWords = (value: Json): string =>
  typeof value === "string" ? value : JSON.stringify(value);

const savedRow = (
  row: SettingRow,
  listed: ListedSetting | null,
  edit: SettingEdit | null,
  where: string,
): Saved => {
  const value = edit === null ? row.value : edit.value;
  if (listed !== null)
    return {
      label: listed.setting.label,
      where,
      to: savedValue(listed, value === null ? listed.aboveValue : value),
      why: whyOf(listed.critical ?? row.says?.critical ?? null),
    };
  const said = edit === null ? (row.says?.to ?? null) : null;
  return {
    label: row.says?.label ?? row.id,
    where,
    to: said ?? (value === null ? null : plainWords(value)),
    why: row.says === null ? UNREAD_SETTING : whyOf(row.says.critical),
  };
};

const savedHere = (row: ProposedHere, machine: string): Saved => ({
  label: row.label,
  where: `on ${machineWords(machine)}`,
  to: row.to,
  why: whyOf(row.critical),
});

const savedOf = async (
  readers: SettingsReaders | null,
  data: Data | null,
  settings: ProposedSettings,
  edits: readonly SettingEdit[],
): Promise<readonly Saved[]> => {
  if (settings.kind === "machine")
    return settings.rows.map((row) => savedHere(row, settings.machine));
  const listed = await listedIn(readers, data, settings.garden);
  const where =
    data === null ? "in its garden" : `in ${nameIn(data, settings.garden)}`;
  return settings.rows.flatMap((row) =>
    row.kind === "setting"
      ? [
          savedRow(
            row,
            listed.find((each) => each.setting.id === row.id) ?? null,
            edits.find((each) => each.id === row.id) ?? null,
            where,
          ),
        ]
      : [],
  );
};

const UNREAD_SAVE: AskedChange = {
  title: "Save this change?",
  why: UNREAD_SETTING,
};

const changeOf = async (
  readers: SettingsReaders | null,
  data: Data | null,
  saved: readonly SavedSet[],
): Promise<AskedChange> => {
  const sets = saved.flatMap(({ settings, edits }) =>
    settings === null ? [] : [savedOf(readers, data, settings, edits)],
  );
  if (sets.length < saved.length) return UNREAD_SAVE;
  return savedChangeOf((await Promise.all(sets)).flat());
};

export type SavedFirst = {
  readonly saves: (replies: readonly CallReply[]) => boolean;
  readonly asks: (replies: readonly CallReply[]) => Promise<boolean>;
  readonly asking: ReactNode;
};

export const useSavedFirst = (ask: AskView): SavedFirst => {
  const first = useAskedFirst("asks first");
  const readers = useReadersHere();
  const live = useLiveHere();
  const asks = async (replies: readonly CallReply[]): Promise<boolean> => {
    const saved = savedIn(ask, replies);
    if (saved.length === 0) return true;
    return first.asks(() => changeOf(readers, live?.data ?? null, saved));
  };
  return {
    saves: (replies) => savedIn(ask, replies).length > 0,
    asks,
    asking: first.asking,
  };
};
