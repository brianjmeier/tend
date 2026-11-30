export type Json = null | boolean | number | string | readonly Json[] | { readonly [key: string]: Json }

export type At = string

export type Refuse = (detail: string) => never

export type Decode<T> = (value: unknown, where: string, refuse: Refuse) => T

export type Decoder<T> = { readonly decode: Decode<T> }

export type Decoded<T> = { readonly kind: "decoded"; readonly value: T } | { readonly kind: "refused"; readonly why: string }

class Refusal extends Error {}

const refuseByThrowing: Refuse = (detail) => {
  throw new Refusal(detail)
}

export const decodeWith = <T>(decoder: Decoder<T>, value: unknown): Decoded<T> => {
  try {
    return { kind: "decoded", value: decoder.decode(value, "value", refuseByThrowing) }
  } catch (error) {
    if (error instanceof Refusal) return { kind: "refused", why: error.message }
    throw error
  }
}

export const decodedOr = <T>(decoder: Decoder<T>, value: unknown, otherwise: T): T => {
  const read = decodeWith(decoder, value)
  return read.kind === "decoded" ? read.value : otherwise
}

export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

export const declaredIn = <T>(record: { readonly [name: string]: T }, name: string): T | null => (Object.hasOwn(record, name) ? record[name]! : null)

export const isIsoStamp = (value: unknown): value is string => typeof value === "string" && !Number.isNaN(Date.parse(value))

export const hasExactKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean =>
  Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key))

export const expectRecord = (value: unknown, where: string, refuse: Refuse): Record<string, unknown> => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  return value
}

export const expectList = <Value>(value: unknown, where: string, refuse: Refuse, decode: (entry: unknown, at: string, refuse: Refuse) => Value): Value[] => {
  if (!Array.isArray(value)) refuse(`${where} must be an array`)
  return value.map((entry, index) => decode(entry, `${where}[${index}]`, refuse))
}

export const expectKeys = (value: Record<string, unknown>, required: readonly string[], optional: readonly string[], where: string, refuse: Refuse): void => {
  for (const key of Object.keys(value)) {
    if (!required.includes(key) && !optional.includes(key)) refuse(`${where} carries an unknown key "${key}"`)
  }
  for (const key of required) {
    if (!Object.hasOwn(value, key)) refuse(`${where} is missing "${key}"`)
  }
}

export const expectExactRecord = (value: unknown, keys: readonly string[], where: string, refuse: Refuse): Record<string, unknown> => {
  const record = expectRecord(value, where, refuse)
  if (!hasExactKeys(record, keys)) expectKeys(record, keys, [], where, refuse)
  return record
}

export const expectString = (value: unknown, where: string, refuse: Refuse): string => {
  if (typeof value !== "string") refuse(`${where} must be a string`)
  return value
}

export const expectNonEmptyString = (value: unknown, where: string, refuse: Refuse): string => {
  if (typeof value !== "string" || value.length === 0) refuse(`${where} must be a non-empty string`)
  return value
}

export const expectNullableString = (value: unknown, where: string, refuse: Refuse): string | null => (value === null ? null : expectString(value, where, refuse))

export const expectBoolean = (value: unknown, where: string, refuse: Refuse): boolean => {
  if (typeof value !== "boolean") refuse(`${where} must be a boolean`)
  return value
}

export const expectNonNegativeInteger = (value: unknown, where: string, refuse: Refuse): number => {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) refuse(`${where} must be a non-negative integer`)
  return value
}

export const expectOneOf = <T extends string>(value: unknown, words: readonly T[], where: string, refuse: Refuse): T => {
  if (!(words as readonly unknown[]).includes(value)) refuse(`${where} is unknown`)
  return value as T
}

const isJson = (value: unknown): value is Json => {
  if (value === null || typeof value === "boolean" || typeof value === "string") return true
  if (typeof value === "number") return Number.isFinite(value)
  if (Array.isArray(value)) return value.every(isJson)
  return isRecord(value) && Object.values(value).every(isJson)
}

export const json: Decoder<Json> = { decode: (value, where, refuse) => (isJson(value) ? value : refuse(`${where} must be JSON`)) }

export const text: Decoder<string> = { decode: expectString }

export const flag: Decoder<boolean> = { decode: expectBoolean }

export const whole: Decoder<number> = { decode: expectNonNegativeInteger }

export const real: Decoder<number> = {
  decode: (value, where, refuse) => (typeof value === "number" && Number.isFinite(value) ? value : refuse(`${where} must be a number`)),
}

const RFC_3339 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/

export const at: Decoder<At> = {
  decode: (value, where, refuse) => (typeof value === "string" && RFC_3339.test(value) && isIsoStamp(value) ? value : refuse(`${where} must be an RFC 3339 time`)),
}

export const words = <T extends string>(choices: readonly T[]): Decoder<T> => ({ decode: (value, where, refuse) => expectOneOf(value, choices, where, refuse) })

export const list = <T>(decoder: Decoder<T>): Decoder<readonly T[]> => ({ decode: (value, where, refuse) => expectList(value, where, refuse, decoder.decode) })

export const nullable = <T>(decoder: Decoder<T>): Decoder<T | null> => ({
  decode: (value, where, refuse) => (value === null ? null : decoder.decode(value, where, refuse)),
})

export const pair = <A, B>(first: Decoder<A>, second: Decoder<B>): Decoder<readonly [A, B]> => ({
  decode: (value: unknown, where: string, refuse: Refuse) => {
    if (!Array.isArray(value) || value.length !== 2) refuse(`${where} must be a pair`)
    return [first.decode(value[0], `${where}[0]`, refuse), second.decode(value[1], `${where}[1]`, refuse)]
  },
})

export const dict = <K extends string, T>(key: Decoder<K>, decoder: Decoder<T>): Decoder<Readonly<Record<K, T>>> => ({
  decode: (value, where, refuse) =>
    Object.fromEntries(Object.entries(expectRecord(value, where, refuse)).map(([name, entry]) => [key.decode(name, `${where} key "${name}"`, refuse), decoder.decode(entry, `${where}.${name}`, refuse)])) as Record<K, T>,
})

export type Fields<T> = { readonly [K in keyof T]-?: Decoder<T[K]> }

const decodeFields = <T>(fields: Fields<T>, record: Record<string, unknown>, where: string, refuse: Refuse): T => {
  const keys = Object.keys(fields) as (keyof T & string)[]
  return Object.fromEntries(keys.map((key) => [key, fields[key].decode(record[key], `${where}.${key}`, refuse)])) as T
}

export const struct = <T>(fields: Fields<T>): Decoder<T> => {
  const keys = Object.keys(fields)
  return { decode: (value, where, refuse) => decodeFields(fields, expectExactRecord(value, keys, where, refuse), where, refuse) }
}

export const filledSince = <T>(since: Readonly<Record<string, unknown>>, decoder: Decoder<T>): Decoder<T> => ({
  decode: (value, where, refuse) => decoder.decode(isRecord(value) ? { ...Object.fromEntries(Object.entries(since).filter(([key]) => !Object.hasOwn(value, key))), ...value } : value, where, refuse),
})

export const droppedSince = <T>(dropped: readonly string[], decoder: Decoder<T>): Decoder<T> => ({
  decode: (value, where, refuse) => decoder.decode(isRecord(value) ? Object.fromEntries(Object.entries(value).filter(([key]) => !dropped.includes(key))) : value, where, refuse),
})

export const refined = <T>(decoder: Decoder<T>, check: (value: T) => string | null): Decoder<T> => ({
  decode: (value, where, refuse) => {
    const decoded = decoder.decode(value, where, refuse)
    const why = check(decoded)
    return why === null ? decoded : refuse(`${where}: ${why}`)
  },
})

type Variant<T extends { readonly kind: string }, K extends T["kind"]> = Omit<Extract<T, { readonly kind: K }>, "kind">

export type Variants<T extends { readonly kind: string }> = { readonly [K in T["kind"]]: Fields<Variant<T, K>> }

export const union = <T extends { readonly kind: string }>(variants: Variants<T>): Decoder<T> => {
  const kinds = Object.keys(variants) as T["kind"][]
  return {
    decode: (value, where, refuse) => {
      const record = expectRecord(value, where, refuse)
      const kind = expectOneOf(record.kind, kinds, `${where}.kind`, refuse)
      const fields: Fields<Variant<T, typeof kind>> = variants[kind]
      expectExactRecord(record, ["kind", ...Object.keys(fields)], where, refuse)
      return { kind, ...decodeFields(fields, record, where, refuse) } as unknown as T
    },
  }
}

export const lazy = <T>(decoder: () => Decoder<T>): Decoder<T> => ({ decode: (value, where, refuse) => decoder().decode(value, where, refuse) })

export const empty: Decoder<{}> = struct<{}>({})
