/**
 * The hostile decoder's primitives, written once. Every exact-shape decoder
 * in Tend opens with the same handful of checks — an object, exactly these
 * keys, a string here, a boolean there — and differs only in what a refusal
 * *is*: a boot-stopping Error for the state document, a `ProtocolRefusal`
 * for the channel client, a caught `Refusal` in the renderer. So the
 * primitives take the refusal as a parameter and never decide what happens
 * next; `decoderWith(refuse)` binds them once for a module that has one.
 *
 * Imports only the vocabulary; no runtime, no DOM.
 */

import { ASK_KINDS, GLANCE_LINE_MAX, hasExactKeys, isRecord, isWebAddress, type ConversationAsk } from "./wire-vocabulary"

export type Refuse = (detail: string) => never

export const expectRecord = (value: unknown, where: string, refuse: Refuse): Record<string, unknown> => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  return value
}

/** Every key present is known; every required key is present. */
export const expectKeys = (
  value: Record<string, unknown>,
  required: readonly string[],
  optional: readonly string[],
  where: string,
  refuse: Refuse,
): void => {
  for (const key of Object.keys(value)) {
    if (!required.includes(key) && !optional.includes(key)) {
      refuse(`${where} carries an unknown key "${key}"`)
    }
  }
  for (const key of required) {
    if (!Object.hasOwn(value, key)) refuse(`${where} is missing "${key}"`)
  }
}

export const expectExactKeys = (
  value: Record<string, unknown>,
  keys: readonly string[],
  where: string,
  refuse: Refuse,
): void => expectKeys(value, keys, [], where, refuse)

/** An object carrying exactly `keys` — the two checks most decoders open with. */
export const expectExactRecord = (
  value: unknown,
  keys: readonly string[],
  where: string,
  refuse: Refuse,
): Record<string, unknown> => {
  const record = expectRecord(value, where, refuse)
  if (!hasExactKeys(record, keys)) expectExactKeys(record, keys, where, refuse)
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

export const expectNullableString = (value: unknown, where: string, refuse: Refuse): string | null =>
  value === null ? null : expectString(value, where, refuse)

export const expectBoolean = (value: unknown, where: string, refuse: Refuse): boolean => {
  if (typeof value !== "boolean") refuse(`${where} must be a boolean`)
  return value
}

export const expectSafeInteger = (value: unknown, where: string, refuse: Refuse): number => {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) refuse(`${where} must be an integer`)
  return value
}

/** A revision, a count, a sequence: a safe integer that is not negative. */
export const expectNonNegativeInteger = (value: unknown, where: string, refuse: Refuse): number => {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    refuse(`${where} must be a non-negative integer`)
  }
  return value
}

/** One of a closed set of words, as the wire spells them. */
export const expectOneOf = <T extends string>(
  value: unknown,
  words: readonly T[],
  where: string,
  refuse: Refuse,
): T => {
  if (!(words as readonly unknown[]).includes(value)) refuse(`${where} is unknown`)
  return value as T
}

/** The primitives bound to one module's refusal. */
export const decoderWith = (refuse: Refuse) => ({
  refuse,
  expectRecord: (value: unknown, where: string) => expectRecord(value, where, refuse),
  expectKeys: (value: Record<string, unknown>, required: readonly string[], optional: readonly string[], where: string) =>
    expectKeys(value, required, optional, where, refuse),
  expectExactKeys: (value: Record<string, unknown>, keys: readonly string[], where: string) =>
    expectExactKeys(value, keys, where, refuse),
  expectExactRecord: (value: unknown, keys: readonly string[], where: string) =>
    expectExactRecord(value, keys, where, refuse),
  expectString: (value: unknown, where: string) => expectString(value, where, refuse),
  expectNonEmptyString: (value: unknown, where: string) => expectNonEmptyString(value, where, refuse),
  expectNullableString: (value: unknown, where: string) => expectNullableString(value, where, refuse),
  expectBoolean: (value: unknown, where: string) => expectBoolean(value, where, refuse),
  expectSafeInteger: (value: unknown, where: string) => expectSafeInteger(value, where, refuse),
  expectNonNegativeInteger: (value: unknown, where: string) => expectNonNegativeInteger(value, where, refuse),
  expectOneOf: <T extends string>(value: unknown, words: readonly T[], where: string) => expectOneOf(value, words, where, refuse),
})

/** The glance's `ask` (R10), the same in all three decoders: an exact
 *  record — requestId · kind · options for a select alone · open for a
 *  secret alone — every option a clipped string. */
export const decodeConversationAsk = (value: unknown, where: string, refuse: Refuse): ConversationAsk => {
  const record = expectRecord(value, where, refuse)
  expectKeys(record, ["requestId", "kind"], ["options", "open"], where, refuse)
  const requestId = expectNonEmptyString(record.requestId, `${where}.requestId`, refuse)
  const kind = expectOneOf(record.kind, ASK_KINDS, `${where}.kind`, refuse)
  if (Object.hasOwn(record, "open")) {
    if (kind !== "secret") refuse(`${where}.open rides a secret alone`)
    if (Object.hasOwn(record, "options")) refuse(`${where}.options ride a select alone`)
    const open = expectNonEmptyString(record.open, `${where}.open`, refuse)
    if (!isWebAddress(open)) refuse(`${where}.open must be a web address`)
    return { requestId, kind, open }
  }
  if (!Object.hasOwn(record, "options")) return { requestId, kind }
  if (kind !== "select") refuse(`${where}.options ride a select alone`)
  if (!Array.isArray(record.options)) refuse(`${where}.options must be an array`)
  const options = record.options.map((option, index) => {
    const line = expectString(option, `${where}.options[${index}]`, refuse)
    if (line.length > GLANCE_LINE_MAX) refuse(`${where}.options[${index}] must be at most ${GLANCE_LINE_MAX} characters`)
    return line
  })
  return { requestId, kind, options }
}
