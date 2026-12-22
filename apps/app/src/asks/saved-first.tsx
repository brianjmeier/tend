import type { ReactNode } from "react";

import {
  SETTINGS_SAVE,
  type CallReply,
  type ProposedSettings,
  type SettingEdit,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { homeOf, type Data } from "../../../../packages/view/src/index";
import type {
  AskQuestionView,
  AskView,
} from "../../../../packages/view/src/index";
import { nameIn } from "../../../../packages/view/src/waiting";
import { useAskedFirst } from "../descriptions/asked-first";
import { useLiveHere } from "../descriptions/live";
import { useReadersHere } from "../descriptions/settings-port";
import {
  isSure,
  savedChangeOf,
  savedHere,
  savedRow,
  UNREAD_SETTING,
  type AskedChange,
  type Saved,
  type SureChange,
  type WrittenIn,
} from "../settings/asked-change";
import { aroundIn, gardensOf } from "../settings/gardens";
import { writtenIn, type SettingsReaders } from "../settings/readers";

type SavedSet = {
  readonly at: number;
  readonly settings: ProposedSettings | null;
  readonly edits: readonly SettingEdit[];
};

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
        at,
        settings: question.settings,
        edits: reply.kind === "edited" ? reply.edits : [],
      },
    ];
  });

const NOWHERE_READ: WrittenIn = {
  where: "in its garden",
  around: [],
  listed: [],
};

const writtenThere = async (
  readers: SettingsReaders | null,
  data: Data | null,
  garden: TendyId,
): Promise<WrittenIn> => {
  if (data === null) return NOWHERE_READ;
  const at = {
    id: garden,
    name: nameIn(data, garden),
    home: homeOf(data)?.id === garden,
    around: aroundIn(gardensOf(data), garden),
  };
  if (readers === null) return writtenIn(at, { kind: "reading" });
  if (readers.store.held(garden).listing.kind !== "read")
    await readers.store.read(readers.sourceOf(at));
  return writtenIn(at, readers.store.held(garden).listing);
};

const savedOf = async (
  readers: SettingsReaders | null,
  data: Data | null,
  settings: ProposedSettings,
  edits: readonly SettingEdit[],
): Promise<readonly Saved[]> => {
  if (settings.kind === "machine")
    return settings.rows.map((row) => savedHere(row, settings.machine));
  const at = await writtenThere(readers, data, settings.garden);
  return settings.rows.flatMap((row) => {
    if (row.kind !== "setting") return [];
    const edit = edits.find((each) => each.id === row.id);
    return [savedRow(at, row, edit === undefined ? row.value : edit.value)];
  });
};

const UNREAD_SAVE: AskedChange = {
  title: "Save this change?",
  why: UNREAD_SETTING,
};

const changeOf = async (
  readers: SettingsReaders | null,
  data: Data | null,
  saved: readonly SavedSet[],
): Promise<AskedChange | SureChange> => {
  const sets = saved.flatMap(({ settings, edits }) =>
    settings === null ? [] : [savedOf(readers, data, settings, edits)],
  );
  if (sets.length < saved.length) return UNREAD_SAVE;
  return savedChangeOf((await Promise.all(sets)).flat());
};

// The typed words go under each saved set's answer, after any words of the person's own, where its daemon looks for them.
const typedUnder = (
  replies: readonly CallReply[],
  saved: readonly SavedSet[],
  typed: string,
): readonly CallReply[] =>
  replies.map((reply, at) =>
    saved.some((one) => one.at === at)
      ? {
          ...reply,
          words: [reply.words, typed].filter((one) => one !== "").join("\n"),
        }
      : reply,
  );

export type SavedFirst = {
  readonly saves: (replies: readonly CallReply[]) => boolean;
  readonly asks: (
    replies: readonly CallReply[],
  ) => Promise<readonly CallReply[] | null>;
  readonly asking: ReactNode;
};

export const useSavedFirst = (ask: AskView): SavedFirst => {
  const first = useAskedFirst("asks first");
  const readers = useReadersHere();
  const live = useLiveHere();
  const asks = async (
    replies: readonly CallReply[],
  ): Promise<readonly CallReply[] | null> => {
    const saved = savedIn(ask, replies);
    if (saved.length === 0) return replies;
    const change = await changeOf(readers, live?.data ?? null, saved);
    if (!(await first.asks(async () => change))) return null;
    return isSure(change) && change.types !== null
      ? typedUnder(replies, saved, change.types)
      : replies;
  };
  return {
    saves: (replies) => savedIn(ask, replies).length > 0,
    asks,
    asking: first.asking,
  };
};
