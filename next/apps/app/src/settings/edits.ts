import type { From, Json, ListedSetting, ListItem, SettingId, TendyId } from "../../../../packages/protocol/src/index"

export type Edit = { readonly kind: "value"; readonly value: Json } | { readonly kind: "default" }

export type Edits = ReadonlyMap<SettingId, Edit>

const same = (one: Json, other: Json): boolean => JSON.stringify(one) === JSON.stringify(other)

const ownOf = (listed: ListedSetting): Json => (listed.items === null ? listed.setting.value : listed.items.filter((item) => same(item.from, listed.from)).map((item) => item.value))

const agrees = (edit: Edit, listed: ListedSetting): boolean => (edit.kind === "default" ? !listed.chosen : listed.chosen && same(edit.value, ownOf(listed)))

export const pendingEdits = (edits: Edits, listed: readonly ListedSetting[]): Edits => {
  const kept = [...edits].filter(([id, edit]) => {
    const found = listed.find((each) => each.setting.id === id)
    return found !== undefined && !agrees(edit, found)
  })
  return kept.length === edits.size ? edits : new Map(kept)
}

export type Shown = { readonly value: Json; readonly from: From }

export const shown = (listed: ListedSetting, edit: Edit | undefined, here: TendyId): Shown => {
  if (edit === undefined) return { value: listed.setting.value, from: listed.from }
  if (edit.kind === "value") return { value: edit.value, from: { kind: "chosen", at: here } }
  return { value: listed.setting.value, from: listed.above }
}

export const shownItems = (listed: ListedSetting, edit: Edit | undefined, here: TendyId): readonly ListItem[] => {
  const above = (listed.items ?? []).filter((item) => !isHere(item.from, here))
  if (edit === undefined) return listed.items ?? []
  if (edit.kind === "default" || !Array.isArray(edit.value)) return above
  const own: From = { kind: "chosen", at: here }
  return [...edit.value.map((value: Json) => ({ value, from: own })), ...above]
}

export const isHere = (from: From, here: TendyId): boolean => from.kind === "chosen" && from.at === here

export const without = <K, V>(map: ReadonlyMap<K, V>, key: K): ReadonlyMap<K, V> => {
  if (!map.has(key)) return map
  const rest = new Map(map)
  rest.delete(key)
  return rest
}

export type Group = { readonly name: string; readonly listed: readonly ListedSetting[] }

export const groupsOf = (listed: readonly ListedSetting[]): readonly Group[] => {
  const names = [...new Set(listed.map((each) => ownerOf(each.setting.id)))]
  return names.map((name) => ({ name, listed: listed.filter((each) => ownerOf(each.setting.id) === name) }))
}

const ownerOf = (id: SettingId): string => id.split(".")[0]!
