import { external, fields, flag, isRecord, json, list, struct, text, unit, type Json } from "./decode"
import { GardenId, SettingId } from "./ids"

export type Control =
  | { readonly kind: "select"; readonly options: readonly string[] }
  | { readonly kind: "toggle" }
  | { readonly kind: "text" }
  | { readonly kind: "secret" }
  | { readonly kind: "json" }

export const control = external<Control>({ select: fields({ options: list(text) }), toggle: unit, text: unit, secret: unit, json: unit })

export const canWrite = (field: Control, value: Json): boolean => {
  if (field.kind === "select") return typeof value === "string" && field.options.includes(value)
  if (field.kind === "toggle") return typeof value === "boolean"
  if (field.kind === "json") return true
  return typeof value === "string"
}

export type Setting = {
  readonly id: SettingId
  readonly path: readonly string[]
  readonly label: string
  readonly value: Json
  readonly control: Control
}

export const settingFields = { id: SettingId, path: list(text), label: text, value: json, control }

export const setting = struct<Setting>(settingFields)

export const writeAt = (now: Json, path: readonly string[], value: Json): Json | null => {
  if (path.length === 0) return value
  const [key, ...rest] = path as [string, ...string[]]
  if (!isRecord(now) || !Object.hasOwn(now, key)) return null
  const written = writeAt((now as { readonly [key: string]: Json })[key]!, rest, value)
  return written === null ? null : { ...now, [key]: written }
}

export type ListedSetting = { readonly setting: Setting; readonly chosen: boolean }

export const listedSetting = struct<ListedSetting>({ setting, chosen: flag })

export type SettingChoice = { readonly garden: GardenId; readonly id: SettingId; readonly path: readonly string[]; readonly value: Json }

export const settingChoice = struct<SettingChoice>({ garden: GardenId, id: SettingId, path: list(text), value: json })
