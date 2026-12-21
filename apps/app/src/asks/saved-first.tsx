import type { ReactNode } from "react";

import type {
  CallReply,
  ProposedSettings,
  SettingEdit,
  TendyId,
} from "../../../../packages/protocol/src/index";
import { homeOf, type Data } from "../../../../packages/view/src/index";
import type { AskView } from "../../../../packages/view/src/index";
import { nameIn } from "../../../../packages/view/src/waiting";
import { useAskedFirst } from "../descriptions/asked-first";
import { useLiveHere } from "../descriptions/live";
import { NO_READERS, useReadersHere } from "../descriptions/settings-port";
import {
  savedChangeOf,
  type AskedChange,
  type Saved,
  type SettingsReaders,
} from "../settings/readers";

type SavedSet = {
  readonly settings: ProposedSettings;
  readonly edits: readonly SettingEdit[];
};

const savedIn = (
  ask: AskView,
  replies: readonly CallReply[],
): readonly SavedSet[] =>
  ask.questions.flatMap((question, at) => {
    const reply = replies[at];
    const save = question.options[0];
    if (
      question.settings === null ||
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
  readers: SettingsReaders,
  data: Data,
  garden: TendyId,
) => {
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

const savedOf = async (
  readers: SettingsReaders,
  data: Data,
  { settings, edits }: SavedSet,
): Promise<readonly Saved[]> => {
  const listed = await listedIn(readers, data, settings.garden);
  return settings.rows.flatMap((row) => {
    const one = listed.find((each) => each.setting.id === row.id);
    if (row.kind !== "setting" || one === undefined) return [];
    const edit = edits.find((each) => each.id === row.id);
    const value = edit === undefined ? row.value : edit.value;
    return [{ listed: one, value: value === null ? one.aboveValue : value }];
  });
};

const changeOf = async (
  readers: SettingsReaders,
  data: Data,
  saved: readonly SavedSet[],
  garden: TendyId,
): Promise<AskedChange> =>
  savedChangeOf(
    (await Promise.all(saved.map((one) => savedOf(readers, data, one)))).flat(),
    nameIn(data, garden),
  );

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
    const [one] = saved;
    if (one === undefined) return true;
    if (readers === null || live === null) throw new Error(NO_READERS);
    return first.asks(() =>
      changeOf(readers, live.data, saved, one.settings.garden),
    );
  };
  return {
    saves: (replies) => savedIn(ask, replies).length > 0,
    asks,
    asking: first.asking,
  };
};
