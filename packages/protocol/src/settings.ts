import { flag, isRecord, json, list, nullable, struct, text, union, words, type Json } from "./decode"
import { SettingId, TendyId } from "./ids"

export type Control =
  | { readonly kind: "select"; readonly options: readonly string[] }
  | { readonly kind: "toggle" }
  | { readonly kind: "text" }
  | { readonly kind: "secret" }
  | { readonly kind: "json" }
  | { readonly kind: "list"; readonly titledBy: string; readonly starts: Json }

export const control = union<Control>({ select: { options: list(text) }, toggle: {}, text: {}, secret: {}, json: {}, list: { titledBy: text, starts: json } })

export const canWrite = (field: Control, value: Json): boolean => {
  if (field.kind === "select") return typeof value === "string" && field.options.includes(value)
  if (field.kind === "toggle") return typeof value === "boolean"
  if (field.kind === "json") return true
  if (field.kind === "list") return Array.isArray(value)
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

export type From = { readonly kind: "chosen"; readonly at: TendyId } | { readonly kind: "machine" } | { readonly kind: "default" }

export const from = union<From>({ chosen: { at: TendyId }, machine: {}, default: {} })

export type ListItem = { readonly value: Json; readonly from: From }

export const listItem = struct<ListItem>({ value: json, from })

export type ListedSetting = { readonly setting: Setting; readonly chosen: boolean; readonly from: From; readonly above: From; readonly default: Json; readonly items: readonly ListItem[] | null }

export const listedSetting = struct<ListedSetting>({ setting, chosen: flag, from, above: from, default: json, items: nullable(list(listItem)) })

export type SettingChoice = { readonly tendy: TendyId; readonly id: SettingId; readonly path: readonly string[]; readonly value: Json }

export const settingChoice = struct<SettingChoice>({ tendy: TendyId, id: SettingId, path: list(text), value: json })

export type SettingHere = { readonly id: SettingId; readonly path: readonly string[]; readonly value: Json }

export const settingHere = struct<SettingHere>({ id: SettingId, path: list(text), value: json })

export type SecretGiving = { readonly id: SettingId; readonly value: string | null }

export const secretGiving = struct<SecretGiving>({ id: SettingId, value: nullable(text) })

export const AUTOMATIONS_CHOICES = ["off", "on"] as const

export type Automations = (typeof AUTOMATIONS_CHOICES)[number]

export const automations = words<Automations>(AUTOMATIONS_CHOICES)

export type GardenAutomations = { readonly garden: TendyId; readonly automations: Automations }

export const gardenAutomations = struct<GardenAutomations>({ garden: TendyId, automations })
