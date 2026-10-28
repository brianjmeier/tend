const dayIn = (instant: number, zone: string): string =>
  new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(instant)

const clockIn = (instant: number, zone: string): string =>
  new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(instant)

/** When a held credential is free again, on the person's clock. */
export const freeAgainWords = (wait: { readonly until: string | null; readonly waitsFor?: "sign-in" }, now: number, zone: string): string => {
  if (wait.waitsFor === "sign-in") return "until you sign in"
  if (wait.until === null) return "checking until it answers"
  const instant = Date.parse(wait.until)
  if (dayIn(instant, zone) === dayIn(now, zone)) return `free again at ${clockIn(instant, zone)}`
  const day = new Intl.DateTimeFormat("en-US", { timeZone: zone, month: "short", day: "numeric" }).format(instant)
  return `free again ${day} at ${clockIn(instant, zone)}`
}
