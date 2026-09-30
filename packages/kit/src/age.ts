const spanOf = (ms: number): string => {
  const minutes = Math.max(0, Math.round(ms / 60_000))
  if (minutes < 60) return `${minutes}m`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours}h`
  return `${Math.max(1, Math.round(hours / 24))}d`
}

const spanTo = (iso: string | null | undefined, span: (then: number) => number): string => {
  if (iso === undefined || iso === null) return ""
  const then = Date.parse(iso)
  if (Number.isNaN(then)) return ""
  return spanOf(span(then))
}

/** '14m' · '2h' · '3d' — the age a row prints beside its word (h2): the
 *  one clock every surface and every station view read (ledger 18 a).
 *  Days from 24h — `1d`, never `31h` (PR design ruling 11, kit-wide). */
export const ageOf = (iso: string | null | undefined, now: number): string => spanTo(iso, (then) => now - then)

export const untilOf = (iso: string | null | undefined, now: number): string => spanTo(iso, (then) => then - now)
