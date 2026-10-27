
import { STATION_ID } from "../../protocol/src/wire-vocabulary"

/** An action's answer to its caller, not a failure: the caller hears the
 * message unchanged and the daemon logs it as answered, not as an error. */
export class Refusal extends Error {
  constructor(message: string) {
    super(message)
    this.name = "Refusal"
  }
}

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
export const CARRY_SLOT = /^(?!.*\.ledger\.(?:json|journal)$)[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/
