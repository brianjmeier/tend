const spanOf = (ms: number): string => {
  const minutes = Math.max(0, Math.round(ms / 60_000))
  if (minutes < 60) return `${minutes}m`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours}h`
  return `${Math.max(1, Math.round(hours / 24))}d`
}

const SECOND_MS = 1_000

export const spanWords = (ms: number): string => (ms < 60_000 ? `${Math.max(1, Math.round(ms / SECOND_MS))}s` : spanOf(ms))

export const ageOf = (iso: string, now: number): string => {
  const then = Date.parse(iso)
  return Number.isNaN(then) ? "" : spanOf(now - then)
}

const MINUTE_MS = 60_000

export const whenWords = (at: string | null, now: number): string => {
  if (at === null) return "at a time Tend did not keep"
  return now - Date.parse(at) < MINUTE_MS ? "just now" : `${ageOf(at, now)} ago`
}
