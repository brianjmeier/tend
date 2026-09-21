/**
 * Station settings (§settings): what a station declares it needs configured,
 * the schema a hand-edited file and the Settings sheet both answer, and the
 * one admission that turns a JSON object into the values the handle carries.
 */

import {
  isNonNullObject,
  isOneTrimmedLine,
  refuseUnknownKeys,
  speakably,
} from "./refusals"

export type SettingField =
  | { kind: "text"; title: string; optional?: true; default?: string }
  | { kind: "list"; title: string; optional?: true; default?: readonly string[] }
  | { kind: "machine"; title: string }
  | { kind: "secret"; title: string; optional?: true }
  | { kind: "switch"; title: string; default?: boolean }

export type SettingsSchema = Readonly<Record<string, SettingField>>

type TextOptions = { title: string; optional?: true; default?: string }
type ListOptions = { title: string; optional?: true; default?: readonly string[] }
type MachineOptions = { title: string }
type SecretOptions = { title: string; optional?: true }
type SwitchOptions = { title: string; default?: boolean }

const TITLE_AT_MOST = 60
const TEXT_OPTION_KEYS = ["title", "optional", "default"]
const LIST_OPTION_KEYS = ["title", "optional", "default"]
const MACHINE_OPTION_KEYS = ["title"]
const SECRET_OPTION_KEYS = ["title", "optional"]
const SWITCH_OPTION_KEYS = ["title", "default"]

const FIELD_KEYS: Record<SettingField["kind"], readonly string[]> = {
  text: ["kind", "title", "optional", "default"],
  list: ["kind", "title", "optional", "default"],
  machine: ["kind", "title"],
  secret: ["kind", "title", "optional"],
  switch: ["kind", "title", "default"],
}

const HOST = /^[a-z0-9][a-z0-9.-]*$/i

const expectOptions = (
  options: unknown,
  where: string,
  known: readonly string[],
): Record<string, unknown> => {
  if (!isNonNullObject(options)) {
    speakably(`${where} needs an options object naming its title.`)
  }
  refuseUnknownKeys(options, known, where)
  if (typeof options.title !== "string" || !isOneTrimmedLine(options.title, TITLE_AT_MOST)) {
    speakably(
      `${where} needs a title: one trimmed line, at most ${TITLE_AT_MOST} characters.`,
    )
  }
  return options
}

export const setting = {
  text: <const O extends TextOptions>(options: O): { kind: "text" } & O => {
    const admitted = expectOptions(options, "setting.text(...)", TEXT_OPTION_KEYS)
    if (admitted.default !== undefined && typeof admitted.default !== "string") {
      speakably("setting.text(...)'s default must be a string.")
    }
    return Object.freeze({ kind: "text" as const, ...admitted }) as {
      kind: "text"
    } & O
  },
  list: <const O extends ListOptions>(options: O): { kind: "list" } & O => {
    const admitted = expectOptions(options, "setting.list(...)", LIST_OPTION_KEYS)
    if (
      admitted.default !== undefined &&
      (!Array.isArray(admitted.default) ||
        !admitted.default.every((item) => typeof item === "string"))
    ) {
      speakably("setting.list(...)'s default must be a list of strings.")
    }
    return Object.freeze({ kind: "list" as const, ...admitted }) as {
      kind: "list"
    } & O
  },
  machine: <const O extends MachineOptions>(options: O): { kind: "machine" } & O => {
    const admitted = expectOptions(options, "setting.machine(...)", MACHINE_OPTION_KEYS)
    return Object.freeze({ kind: "machine" as const, ...admitted }) as {
      kind: "machine"
    } & O
  },
  secret: <const O extends SecretOptions>(options: O): { kind: "secret" } & O => {
    const admitted = expectOptions(options, "setting.secret(...)", SECRET_OPTION_KEYS)
    return Object.freeze({ kind: "secret" as const, ...admitted }) as {
      kind: "secret"
    } & O
  },
  switch: <const O extends SwitchOptions>(options: O): { kind: "switch" } & O => {
    const admitted = expectOptions(options, "setting.switch(...)", SWITCH_OPTION_KEYS)
    if (admitted.default !== undefined && typeof admitted.default !== "boolean") {
      speakably("setting.switch(...)'s default must be true or false.")
    }
    return Object.freeze({ kind: "switch" as const, ...admitted }) as {
      kind: "switch"
    } & O
  },
}

type OrAbsent<F, Value> = F extends { optional: true } ? Value | undefined : Value

type Filled<F, Value> = F extends { default: unknown } ? Value : OrAbsent<F, Value>

type ValueOfKind = {
  text: string
  list: readonly string[]
  machine: string
  secret: string
  switch: boolean
}

type SettingValue<F extends SettingField> = F extends { kind: "switch" }
  ? boolean
  : Filled<F, ValueOfKind[F["kind"]]>

export type SettingsOf<S extends SettingsSchema> = {
  readonly [K in keyof S]: SettingValue<S[K]>
}

type AdmittedSetting = { readonly present: boolean; readonly value: unknown }

const admittedValue = (
  field: SettingField,
  value: unknown,
  where: string,
): unknown => {
  if (field.kind === "text") {
    if (typeof value !== "string") speakably(`${where} must be a string.`)
    return value
  }
  if (field.kind === "list") {
    if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) {
      speakably(`${where} must be a list of strings.`)
    }
    return [...value]
  }
  if (field.kind === "machine") {
    if (typeof value !== "string") speakably(`${where} must be a string.`)
    if (value !== "local" && !HOST.test(value)) {
      speakably(`${where} must be "local" or a host name.`)
    }
    return value
  }
  if (field.kind === "switch") {
    if (typeof value !== "boolean") speakably(`${where} must be true or false.`)
    return value
  }
  speakably("Secret settings are not supported yet (CFG-05).")
}

const admittedSetting = (
  key: string,
  field: SettingField,
  value: unknown,
  station: string,
): AdmittedSetting => {
  const where = `The setting "${key}" of "${station}"`
  if (value !== undefined) {
    return { present: true, value: admittedValue(field, value, where) }
  }
  if (field.kind === "machine") return { present: true, value: "local" }
  if (field.kind === "switch") return { present: true, value: field.default ?? false }
  if (field.kind === "secret") {
    speakably("Secret settings are not supported yet (CFG-05).")
  }
  if (field.kind === "text") {
    if (field.default !== undefined) return { present: true, value: field.default }
    if (field.optional === true) return { present: false, value: undefined }
  }
  if (field.kind === "list") {
    if (field.default !== undefined) return { present: true, value: [...field.default] }
    if (field.optional === true) return { present: false, value: undefined }
  }
  speakably(
    `${where} is not set — enter it in Settings › Stations or in ${station}/settings.json.`,
  )
}

export const settingsOf = <S extends SettingsSchema>(
  schema: S,
  values: unknown,
  station: string,
): SettingsOf<S> => {
  if (Object.values(schema).some((field) => field.kind === "secret")) {
    speakably("Secret settings are not supported yet (CFG-05).")
  }
  if (!isNonNullObject(values) || Array.isArray(values)) {
    speakably(`The settings of "${station}" must be a JSON object.`)
  }
  const unknownKey = Object.keys(values).find((key) => !Object.hasOwn(schema, key))
  if (unknownKey !== undefined) {
    speakably(`The setting "${unknownKey}" is not one "${station}" declares.`)
  }
  const admitted = Object.entries(schema).reduce<Record<string, unknown>>(
    (soFar, [key, field]) => {
      const admission = admittedSetting(key, field, values[key], station)
      return admission.present ? { ...soFar, [key]: admission.value } : soFar
    },
    {},
  )
  return Object.freeze(admitted) as SettingsOf<S>
}

const hasOneTrimmedTitle = (value: Record<string, unknown>): boolean =>
  typeof value.title === "string" && isOneTrimmedLine(value.title, TITLE_AT_MOST)

const hasOnlyKnownKeys = (
  value: Record<string, unknown>,
  known: readonly string[],
): boolean => Object.keys(value).every((key) => known.includes(key))

const isOptionalTrue = (value: Record<string, unknown>): boolean =>
  value.optional === undefined || value.optional === true

const isSettingField = (value: unknown): value is SettingField => {
  if (!isNonNullObject(value)) return false
  if (value.kind === "machine") {
    return hasOnlyKnownKeys(value, FIELD_KEYS.machine) && hasOneTrimmedTitle(value)
  }
  if (value.kind === "secret") {
    return (
      hasOnlyKnownKeys(value, FIELD_KEYS.secret) &&
      hasOneTrimmedTitle(value) &&
      isOptionalTrue(value)
    )
  }
  if (value.kind === "text") {
    return (
      hasOnlyKnownKeys(value, FIELD_KEYS.text) &&
      hasOneTrimmedTitle(value) &&
      isOptionalTrue(value) &&
      (value.default === undefined || typeof value.default === "string")
    )
  }
  if (value.kind === "list") {
    return (
      hasOnlyKnownKeys(value, FIELD_KEYS.list) &&
      hasOneTrimmedTitle(value) &&
      isOptionalTrue(value) &&
      (value.default === undefined ||
        (Array.isArray(value.default) &&
          value.default.every((item) => typeof item === "string")))
    )
  }
  if (value.kind === "switch") {
    return (
      hasOnlyKnownKeys(value, FIELD_KEYS.switch) &&
      hasOneTrimmedTitle(value) &&
      (value.default === undefined || typeof value.default === "boolean")
    )
  }
  return false
}

export const isSettingsSchema = (value: unknown): value is SettingsSchema =>
  isNonNullObject(value) &&
  !Array.isArray(value) &&
  Object.values(value).every(isSettingField)
