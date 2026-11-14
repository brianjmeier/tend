export type Json = null | boolean | number | string | readonly Json[] | { readonly [key: string]: Json }

export type At = string

export type Refuse = (detail: string) => never

export type Decoder<T> = (value: unknown, where: string, refuse: Refuse) => T

export type Codec<T> = { readonly decode: Decoder<T>; readonly encode: (value: T) => Json }

export type Decoded<T> = { readonly kind: "decoded"; readonly value: T } | { readonly kind: "refused"; readonly why: string }

class Refusal extends Error {}

const refuseByThrowing: Refuse = (detail) => {
  throw new Refusal(detail)
}

export const decodeWith = <T>(codec: Codec<T>, value: unknown): Decoded<T> => {
  try {
    return { kind: "decoded", value: codec.decode(value, "value", refuseByThrowing) }
  } catch (error) {
    if (error instanceof Refusal) return { kind: "refused", why: error.message }
    throw error
  }
}

export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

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

export const json: Codec<Json> = {
  decode: (value, where, refuse) => (isJson(value) ? value : refuse(`${where} must be JSON`)),
  encode: (value) => value,
}

export const text: Codec<string> = { decode: expectString, encode: (value) => value }

export const flag: Codec<boolean> = { decode: expectBoolean, encode: (value) => value }

export const whole: Codec<number> = { decode: expectNonNegativeInteger, encode: (value) => value }

export const real: Codec<number> = {
  decode: (value, where, refuse) => (typeof value === "number" && Number.isFinite(value) ? value : refuse(`${where} must be a number`)),
  encode: (value) => value,
}

const RFC_3339 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/

export const at: Codec<At> = {
  decode: (value, where, refuse) => (typeof value === "string" && RFC_3339.test(value) && isIsoStamp(value) ? value : refuse(`${where} must be an RFC 3339 time`)),
  encode: (value) => value,
}

export const words = <T extends string>(choices: readonly T[]): Codec<T> => ({
  decode: (value, where, refuse) => expectOneOf(value, choices, where, refuse),
  encode: (value) => value,
})

export const list = <T>(codec: Codec<T>): Codec<readonly T[]> => ({
  decode: (value, where, refuse) => expectList(value, where, refuse, codec.decode),
  encode: (values) => values.map(codec.encode),
})

export const nullable = <T>(codec: Codec<T>): Codec<T | null> => ({
  decode: (value, where, refuse) => (value === null ? null : codec.decode(value, where, refuse)),
  encode: (value) => (value === null ? null : codec.encode(value)),
})

export const pair = <A, B>(first: Codec<A>, second: Codec<B>): Codec<readonly [A, B]> => ({
  decode: (value: unknown, where: string, refuse: Refuse) => {
    if (!Array.isArray(value) || value.length !== 2) refuse(`${where} must be a pair`)
    return [first.decode(value[0], `${where}[0]`, refuse), second.decode(value[1], `${where}[1]`, refuse)]
  },
  encode: ([a, b]) => [first.encode(a), second.encode(b)],
})

export const dict = <K extends string, T>(key: Codec<K>, codec: Codec<T>): Codec<Readonly<Record<K, T>>> => ({
  decode: (value, where, refuse) =>
    Object.fromEntries(Object.entries(expectRecord(value, where, refuse)).map(([name, entry]) => [key.decode(name, `${where} key "${name}"`, refuse), codec.decode(entry, `${where}.${name}`, refuse)])) as Record<K, T>,
  encode: (value) => Object.fromEntries((Object.entries(value) as [K, T][]).map(([name, entry]) => [name, codec.encode(entry)])),
})

export type Fields<T> = { readonly [K in keyof T]-?: Codec<T[K]> }

export const struct = <T>(fields: Fields<T>): Codec<T> => {
  const keys = Object.keys(fields) as (keyof T & string)[]
  return {
    decode: (value, where, refuse) => {
      const record = expectExactRecord(value, keys, where, refuse)
      return Object.fromEntries(keys.map((key) => [key, fields[key].decode(record[key], `${where}.${key}`, refuse)])) as T
    },
    encode: (value) => Object.fromEntries(keys.map((key) => [key, fields[key].encode(value[key])])),
  }
}

export const refined = <T>(codec: Codec<T>, check: (value: T) => string | null): Codec<T> => ({
  decode: (value, where, refuse) => {
    const decoded = codec.decode(value, where, refuse)
    const why = check(decoded)
    return why === null ? decoded : refuse(`${where}: ${why}`)
  },
  encode: codec.encode,
})

type Variant<T extends { readonly kind: string }, K extends T["kind"]> = Omit<Extract<T, { readonly kind: K }>, "kind">

type Cases<T extends { readonly kind: string }> = { readonly [K in T["kind"]]: Codec<Variant<T, K>> }

export const tagged = <T extends { readonly kind: string }>(tag: string, cases: Cases<T>): Codec<T> => {
  const kinds = Object.keys(cases) as T["kind"][]
  return {
    decode: (value, where, refuse) => {
      const record = expectRecord(value, where, refuse)
      const kind = expectOneOf(record[tag], kinds, `${where}.${tag}`, refuse)
      const rest = Object.fromEntries(Object.entries(record).filter(([key]) => key !== tag))
      return { kind, ...(cases[kind].decode(rest, where, refuse) as object) } as unknown as T
    },
    encode: (value) => {
      const { kind, ...rest } = value
      return { [tag]: kind, ...(cases[kind as T["kind"]].encode(rest as never) as object) }
    },
  }
}

export type Case<V> = { readonly unit: boolean; readonly codec: Codec<V> }

export const unit: Case<{}> = { unit: true, codec: { decode: () => ({}), encode: () => null } }

export const inner = <F extends string, P>(field: F, codec: Codec<P>): Case<{ readonly [N in F]: P }> => ({
  unit: false,
  codec: {
    decode: (value, where, refuse) => ({ [field]: codec.decode(value, where, refuse) }) as { readonly [N in F]: P },
    encode: (value) => codec.encode(value[field]),
  },
})

export const fields = <V>(shape: Fields<V>): Case<V> => ({ unit: false, codec: struct(shape) })

type ExternalCases<T extends { readonly kind: string }> = { readonly [K in T["kind"]]: Case<Variant<T, K>> }

export const external = <T extends { readonly kind: string }>(cases: ExternalCases<T>): Codec<T> => {
  const kinds = Object.keys(cases) as T["kind"][]
  const units = kinds.filter((kind) => cases[kind].unit)
  const carrying = kinds.filter((kind) => !cases[kind].unit)
  return {
    decode: (value, where, refuse) => {
      if (typeof value === "string") return { kind: expectOneOf(value, units, where, refuse) } as unknown as T
      const record = expectRecord(value, where, refuse)
      const keys = Object.keys(record)
      if (keys.length !== 1) refuse(`${where} must name one of: ${kinds.join(", ")}`)
      const kind = expectOneOf(keys[0], carrying, `${where}.${keys[0]}`, refuse)
      return { kind, ...(cases[kind].codec.decode(record[kind], `${where}.${kind}`, refuse) as object) } as unknown as T
    },
    encode: (value) => {
      const { kind, ...rest } = value
      const chosen = cases[kind as T["kind"]]
      return chosen.unit ? kind : { [kind]: chosen.codec.encode(rest as never) }
    },
  }
}

export const lazy = <T>(codec: () => Codec<T>): Codec<T> => ({
  decode: (value, where, refuse) => codec().decode(value, where, refuse),
  encode: (value) => codec().encode(value),
})

export const empty: Codec<{}> = struct<{}>({})
