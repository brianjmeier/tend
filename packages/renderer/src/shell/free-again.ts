import { atClockWords } from "../../../kit/src/clock-words"

/** When a held credential is free again, on the person's clock. */
export const freeAgainWords = (wait: { readonly until: string | null; readonly waitsFor?: "sign-in" }, now: number, zone: string): string => {
  if (wait.waitsFor === "sign-in") return "until you sign in"
  if (wait.until === null) return "checking until it answers"
  return `free again ${atClockWords(Date.parse(wait.until), now, zone)}`
}

export const triesAgainWords = (nextTry: string, now: number, zone: string): string =>
  `tries again ${atClockWords(Date.parse(nextTry), now, zone)}`
