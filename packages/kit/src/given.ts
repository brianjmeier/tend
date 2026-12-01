import { z } from "zod/v4"

import { TONES } from "./parts/badge/badge"

export type Tone = (typeof TONES)[number]

export type Read<T> = { readonly kind: "read"; readonly value: T } | { readonly kind: "wrong"; readonly reasons: readonly string[] }

export const read = <T>(value: T): Read<T> => ({ kind: "read", value })

export const wrong = <T>(...reasons: readonly string[]): Read<T> => ({ kind: "wrong", reasons })

export const reasonsIn = <T>(given: Read<T>): readonly string[] => (given.kind === "wrong" ? given.reasons : [])

export const all = <T>(each: readonly Read<T>[]): Read<readonly T[]> => {
  const reasons = each.flatMap(reasonsIn)
  return reasons.length > 0 ? wrong(...reasons) : read(each.flatMap((one) => (one.kind === "read" ? [one.value] : [])))
}

export const wordsIn = (said: string): number => said.split(/\s+/).filter((word) => word.length > 0).length

export const isWords = (value: unknown): value is string => typeof value === "string"

export const isTone = (value: unknown): value is Tone => (TONES as readonly unknown[]).includes(value)

export const TONE_NAMES = `${TONES.slice(0, -1).join(", ")} or ${TONES.at(-1)}`

export const quoted = (said: string): string => JSON.stringify(said)

export const given = <T>(reader: (value: unknown) => Read<T>) =>
  z.array(z.any()).superRefine((value, context) => {
    reasonsIn(reader(value)).forEach((message) => context.addIssue({ code: "custom", message }))
  })

export const STATE_WORDS = 3
