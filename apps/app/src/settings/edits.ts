import {
  heardAbove,
  sameJson,
  type From,
  type Json,
  type ListedSetting,
  type ListItem,
  type SettingId,
} from "../../../../packages/protocol/src/index";

export type Edit =
  | { readonly kind: "value"; readonly value: Json }
  | { readonly kind: "default" };

export type Edits = ReadonlyMap<SettingId, Edit>;

export const ownOf = (listed: ListedSetting): Json => {
  if (!listed.chosen) return null;
  return listed.items === null
    ? listed.setting.value
    : listed.items
        .filter((item) => sameJson(item.from, listed.from))
        .map((item) => item.value);
};

const agrees = (edit: Edit, listed: ListedSetting): boolean =>
  edit.kind === "default"
    ? !listed.chosen
    : listed.chosen && sameJson(edit.value, ownOf(listed));

export const pendingEdits = (
  edits: Edits,
  listed: readonly ListedSetting[],
): Edits => {
  const kept = [...edits].filter(([id, edit]) => {
    const found = listed.find((each) => each.setting.id === id);
    return found !== undefined && !agrees(edit, found);
  });
  return kept.length === edits.size ? edits : new Map(kept);
};

export type Shown = { readonly value: Json; readonly from: From };

export const shown = (
  listed: ListedSetting,
  edit: Edit | undefined,
  here: From,
): Shown => {
  if (edit === undefined)
    return { value: listed.setting.value, from: listed.from };
  if (edit.kind === "value") return { value: edit.value, from: here };
  return { value: heardAbove(listed), from: listed.above };
};

// Whether an edit takes what a garden above holds that has not been heard from, so that no value here can be shown for it.
export const takesUnheard = (
  listed: ListedSetting,
  edit: Edit | undefined,
): boolean => edit?.kind === "default" && listed.above.kind === "unheard";

export const editOf = (listed: ListedSetting, value: Json, here: From): Edit =>
  here.kind === "chosen" &&
  listed.above.kind !== "unheard" &&
  sameJson(value, listed.aboveValue)
    ? { kind: "default" }
    : { kind: "value", value };

export const ownEdit = (own: readonly Json[]): Edit =>
  own.length === 0 ? { kind: "default" } : { kind: "value", value: [...own] };

export const shownItems = (
  listed: ListedSetting,
  edit: Edit | undefined,
  here: From,
): readonly ListItem[] => {
  const above = (listed.items ?? []).filter((item) => !isHere(item.from, here));
  if (edit === undefined) return listed.items ?? [];
  if (edit.kind === "default" || !Array.isArray(edit.value)) return above;
  return [
    ...edit.value.map((value: Json) => ({ value, from: here })),
    ...above,
  ];
};

export const isHere = (from: From, here: From): boolean =>
  from.kind !== "default" && sameJson(from, here);

export const without = <K, V>(
  map: ReadonlyMap<K, V>,
  key: K,
): ReadonlyMap<K, V> => {
  if (!map.has(key)) return map;
  const rest = new Map(map);
  rest.delete(key);
  return rest;
};

export type Group = {
  readonly name: string;
  readonly listed: readonly ListedSetting[];
};

export const groupsOf = (
  listed: readonly ListedSetting[],
): readonly Group[] => {
  const names = [...new Set(listed.map((each) => each.heading))];
  return names.map((name) => ({
    name,
    listed: listed.filter((each) => each.heading === name),
  }));
};
