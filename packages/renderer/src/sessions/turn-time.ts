import type { ChatEntry } from "../chat/chat-session"

/** The time each turn opened: every user turn and every turn somebody else said, and the first agent
 *  entry after one. An agent's later entries in the same turn carry none. */
export const turnTimesOf = (entries: readonly ChatEntry[]): ReadonlyMap<string, string> => {
  const times = new Map<string, string>()
  let previous: ChatEntry["kind"] | undefined
  for (const entry of entries) {
    const opens = entry.kind === "user" || entry.kind === "said" ||
      (entry.kind === "assistant" && previous !== "assistant" && previous !== "tool-result")
    if (opens && "at" in entry && entry.at !== undefined) times.set(entry.key, entry.at)
    previous = entry.kind
  }
  return times
}

const dayOf = (instant: number, timeZone: string): string =>
  new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(instant)

/** A turn's time on the viewer's clock: the hour alone today, the day
 *  beside it otherwise. */
export const turnTimeWords = (at: string, now: number, clock: { readonly timeZone: string; readonly locale: string }): string => {
  const { timeZone, locale } = clock
  const instant = Date.parse(at)
  const time = new Intl.DateTimeFormat(locale, { timeZone, hour: "numeric", minute: "2-digit" }).format(instant)
  if (dayOf(instant, timeZone) === dayOf(now, timeZone)) return time
  const day = new Intl.DateTimeFormat(locale, { timeZone, month: "short", day: "numeric" }).format(instant)
  return `${day} ${time}`
}
