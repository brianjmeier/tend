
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
  | { kind: "switch"; title: string; default?: boolean }

export type SettingsSchema = Readonly<Record<string, SettingField>>

type TextOptions = { title: string; optional?: true; default?: string }
type ListOptions = { title: string; optional?: true; default?: readonly string[] }
type MachineOptions = { title: string }
type SwitchOptions = { title: string; default?: boolean }

const TITLE_AT_MOST = 60
const TEXT_OPTION_KEYS = ["title", "optional", "default"]
const LIST_OPTION_KEYS = ["title", "optional", "default"]
const MACHINE_OPTION_KEYS = ["title"]
const SWITCH_OPTION_KEYS = ["title", "default"]

const FIELD_KEYS: Record<SettingField["kind"], readonly string[]> = {
  text: ["kind", "title", "optional", "default"],
  list: ["kind", "title", "optional", "default"],
  machine: ["kind", "title"],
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
  switch: boolean
}

type SettingValue<F extends SettingField> = F extends { kind: "switch" }
  ? boolean
  : Filled<F, ValueOfKind[F["kind"]]>

export class SettingsRefusal extends Error {
  readonly settings: SettingsSchema

  constructor(message: string, settings: SettingsSchema) {
    super(message)
    this.name = "SettingsRefusal"
    this.settings = settings
  }
}

class Refused extends Error {}

const refuseSetting: (message: string) => never = (message) => {
  throw new Refused(message)
}

const UNREADABLE_KEY = "tend.settings.unreadable"
const UNREADABLE: unique symbol = Symbol.for(UNREADABLE_KEY)

export type UnreadableSettings = { readonly [UNREADABLE]: string }

export const unreadableSettings = (reason: string): UnreadableSettings =>
  Object.freeze({ [UNREADABLE]: reason })

const unreadableReasonOf = (values: unknown): string | undefined => {
  if (!isNonNullObject(values)) return undefined
  const reason = (values as Partial<UnreadableSettings>)[UNREADABLE]
  return typeof reason === "string" ? reason : undefined
}

export const settingsLiteralOf = (values: unknown): string => {
  const unreadable = unreadableReasonOf(values)
  return unreadable === undefined
    ? JSON.stringify(values)
    : `{ [Symbol.for(${JSON.stringify(UNREADABLE_KEY)})]: ${JSON.stringify(unreadable)} }`
}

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
    if (typeof value !== "string") refuseSetting(`${where} must be a string.`)
    return value
  }
  if (field.kind === "list") {
    if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) {
      refuseSetting(`${where} must be a list of strings.`)
    }
    return [...value]
  }
  if (field.kind === "machine") {
    if (typeof value !== "string") refuseSetting(`${where} must be a string.`)
    if (value !== "local" && !HOST.test(value)) {
      refuseSetting(`${where} must be "local" or a host name.`)
    }
    return value
  }
  if (typeof value !== "boolean") refuseSetting(`${where} must be true or false.`)
  return value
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
  if (field.kind === "text") {
    if (field.default !== undefined) return { present: true, value: field.default }
    if (field.optional === true) return { present: false, value: undefined }
  }
  if (field.kind === "list") {
    if (field.default !== undefined) return { present: true, value: [...field.default] }
    if (field.optional === true) return { present: false, value: undefined }
  }
  refuseSetting(
    `${where} is not set — enter it in Settings › Stations or in ${station}/settings.json.`,
  )
}

const admittedSettingsOf = <S extends SettingsSchema>(
  schema: S,
  values: unknown,
  station: string,
): SettingsOf<S> => {
  const unreadable = unreadableReasonOf(values)
  if (unreadable !== undefined) refuseSetting(unreadable)
  if (!isNonNullObject(values) || Array.isArray(values)) {
    refuseSetting(`The settings of "${station}" must be a JSON object.`)
  }
  const unknownKey = Object.keys(values).find((key) => !Object.hasOwn(schema, key))
  if (unknownKey !== undefined) {
    refuseSetting(`The setting "${unknownKey}" is not one "${station}" declares.`)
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

export const settingsOf = <S extends SettingsSchema>(
  schema: S,
  values: unknown,
  station: string,
): SettingsOf<S> => {
  try {
    return admittedSettingsOf(schema, values, station)
  } catch (error) {
    if (error instanceof Refused) throw new SettingsRefusal(error.message, schema)
    throw error
  }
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
