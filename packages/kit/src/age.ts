/** '14m' · '2h' · '3d' — the age a row prints beside its word (h2): the
 *  one clock every surface and every context view read (ledger 18 a). */
export const ageOf = (iso: string | null | undefined, now: number): string => {
  if (iso === undefined || iso === null) return ""
  const then = Date.parse(iso)
  if (Number.isNaN(then)) return ""
  const minutes = Math.max(0, Math.round((now - then) / 60_000))
  if (minutes < 60) return `${minutes}m`
  const hours = Math.round(minutes / 60)
  if (hours < 48) return `${hours}h`
  return `${Math.round(hours / 24)}d`
}
