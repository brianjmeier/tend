const dayIn = (instant: number, zone: string): string =>
  new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(instant)

const clockIn = (instant: number, zone: string): string =>
  new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(instant)

/** "at 11:20" today, "Nov 1 at 21:00" on another day, on the person's clock. */
export const atClockWords = (instant: number, now: number, zone: string): string => {
  if (dayIn(instant, zone) === dayIn(now, zone)) return `at ${clockIn(instant, zone)}`
  const day = new Intl.DateTimeFormat("en-US", { timeZone: zone, month: "short", day: "numeric" }).format(instant)
  return `${day} at ${clockIn(instant, zone)}`
}
