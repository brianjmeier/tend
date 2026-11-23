import { flag, isRecord, json, list, nullable, struct, text, union, whole, words, type Json } from "./decode"
import { SettingId, TendyId } from "./ids"

export type Control =
  | { readonly kind: "select"; readonly options: readonly string[] }
  | { readonly kind: "toggle" }
  | { readonly kind: "text" }
  | { readonly kind: "secret" }
  | { readonly kind: "json" }
  | { readonly kind: "list"; readonly titledBy: string; readonly starts: Json }
  | { readonly kind: "folder" }
  | { readonly kind: "repository" }
  | { readonly kind: "count"; readonly least: number; readonly most: number }
  | { readonly kind: "duration"; readonly least: number }
  | { readonly kind: "sshHost" }

export const control = union<Control>({
  select: { options: list(text) },
  toggle: {},
  text: {},
  secret: {},
  json: {},
  list: { titledBy: text, starts: json },
  folder: {},
  repository: {},
  count: { least: whole, most: whole },
  duration: { least: whole },
  sshHost: {},
})

const MINUTE_MS = 60_000

const counted = (count: number, one: string): string => `${count} ${one}${count === 1 ? "" : "s"}`

export const lengthWords = (ms: number): string => {
  const minutes = Math.floor(ms / MINUTE_MS)
  const hours = Math.floor(minutes / 60)
  const left = minutes % 60
  if (hours === 0) return counted(left, "minute")
  return left === 0 ? counted(hours, "hour") : `${counted(hours, "hour")} ${counted(left, "minute")}`
}

const isWhole = (value: Json): value is number => typeof value === "number" && Number.isInteger(value)

const timeWords = (ms: number): string => (ms < MINUTE_MS ? counted(Math.floor(ms / 1_000), "second") : lengthWords(ms))

const shorterRefusal = (least: number, value: Json): string => {
  const said = isWhole(value) ? `${timeWords(value)} is shorter` : `${JSON.stringify(value)} is not a whole number of milliseconds`
  return `a length of time here is at least ${lengthWords(least)}, and ${said}`
}

const ONE_NAME = /^[^\s\p{Cc}-][^\s\p{Cc}]*$/u

const repositoryRefusal = (value: Json): string | null => (typeof value === "string" ? null : `a repository is a folder named from the root, like /Users/you/code, or the address git fetches it from, and ${JSON.stringify(value)} is not text`)

const folderRefusal = (value: Json): string | null => {
  if (typeof value === "string" && (value === "" || value.startsWith("/"))) return null
  return `a folder is named from the root, like /Users/you/code, or left empty while none is chosen, and ${typeof value === "string" ? value : JSON.stringify(value)} does not start at /`
}

export const kindRefusal = (field: Control, value: Json): string | null => {
  const cannot = `its ${field.kind} field cannot write it`
  if (field.kind === "select") return typeof value === "string" && field.options.includes(value) ? null : cannot
  if (field.kind === "toggle") return typeof value === "boolean" ? null : cannot
  if (field.kind === "json") return null
  if (field.kind === "list") return Array.isArray(value) ? null : cannot
  if (field.kind === "folder") return folderRefusal(value)
  if (field.kind === "repository") return repositoryRefusal(value)
  if (field.kind === "count") return isWhole(value) && value >= field.least && value <= field.most ? null : `a count here is a whole number from ${field.least} to ${field.most}, and ${JSON.stringify(value)} is not`
  if (field.kind === "duration") return isWhole(value) && value >= field.least ? null : shorterRefusal(field.least, value)
  if (field.kind === "sshHost") return typeof value === "string" && (value === "" || ONE_NAME.test(value)) ? null : `an ssh host is one name from ~/.ssh/config, like devbox, and ${JSON.stringify(value)} is not one`
  return typeof value === "string" ? null : cannot
}

export const canWrite = (field: Control, value: Json): boolean => kindRefusal(field, value) === null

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

export type ListedSetting = { readonly setting: Setting; readonly heading: string; readonly chosen: boolean; readonly from: From; readonly above: From; readonly default: Json; readonly items: readonly ListItem[] | null }

export const listedSetting = struct<ListedSetting>({ setting, heading: text, chosen: flag, from, above: from, default: json, items: nullable(list(listItem)) })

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
