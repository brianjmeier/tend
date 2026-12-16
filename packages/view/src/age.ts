const spanOf = (ms: number): string => {
  const minutes = Math.max(0, Math.round(ms / 60_000))
  if (minutes < 60) return `${minutes}m`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours}h`
  return `${Math.max(1, Math.round(hours / 24))}d`
}

const SECOND_MS = 1_000

const MINUTE_MS = 60_000

const PER = 60

export const spanWords = (ms: number): string => (ms < MINUTE_MS ? `${Math.max(1, Math.round(ms / SECOND_MS))}s` : spanOf(ms))

const clockWords = (seconds: number): string => {
  const minutes = Math.floor(seconds / PER)
  if (minutes < PER) return `${minutes}m ${seconds % PER}s`
  return `${Math.floor(minutes / PER)}h ${minutes % PER}m`
}

export const lastedWords = (ms: number): string => (ms < MINUTE_MS ? spanWords(ms) : clockWords(Math.round(ms / SECOND_MS)))

export const durationWords = (ms: number): string => {
  if (ms < SECOND_MS) return `${Math.max(0, Math.round(ms))} ms`
  if (ms < MINUTE_MS) return `${(ms / SECOND_MS).toFixed(1).replace(/\.0$/, "")} s`
  return clockWords(Math.floor(ms / SECOND_MS))
}

export const ageOf = (iso: string, now: number): string => {
  const then = Date.parse(iso)
  return Number.isNaN(then) ? "" : spanOf(now - then)
}

export const whenWords = (at: string | null, now: number): string => {
  if (at === null) return "at a time Tend did not keep"
  return now - Date.parse(at) < MINUTE_MS ? "just now" : `${ageOf(at, now)} ago`
}
