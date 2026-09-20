/**
 * How the authoring surface refuses: a plain `Error` whose message names
 * the field, thrown where the author meets it. Kept the SDK's own on purpose
 * — the authoring surface imports nothing from the daemon.
 */

import { STATION_ID } from "../../protocol/src/wire-vocabulary"

export const speakably: (message: string) => never = (message) => {
  throw new Error(message)
}

export const isNonNullObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null

export const refuseUnknownKeys = (
  value: object,
  known: readonly string[],
  where: string,
): void => {
  const unknown = Object.keys(value).find((key) => !known.includes(key))
  if (unknown !== undefined) {
    speakably(`${where} does not know the key "${unknown}".`)
  }
}

export const wellFormedName = STATION_ID

export const isOneTrimmedLine = (text: string, atMost: number): boolean =>
  text.length > 0 && text === text.trim() && text.length <= atMost && !/[\r\n]/.test(text)
