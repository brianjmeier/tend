// time.ts — Day's clock: the planning day an instant falls on, the instant a local time is on a planning day, the instant a timer set for one fires (a skipped time shifts forward), a planning day's bounds (23, 24 or 25 hours), the words the page prints an instant as, and the timestamp the store writes one as. Every time rule reads the zone through `planningClockOf`, the one door, so the zone can move to a daemon-wide value without a rule changing. No Tend import; nothing here reaches node.

/** Milliseconds since the epoch: the only shape a time has inside Day. */
export type Instant = number
/** The local date in Day's zone, `YYYY-MM-DD`: the key of every once-a-day rule. */
export type PlanningDay = string
/** A wall-clock time in Day's zone, `HH:MM`: how a rule is written, never how it is stored. */
export type LocalTime = string

/** A local time on a planning day: its instant, or the reason the clocks skip it. A repeated time is its first occurrence. */
export type LocalInstant = { kind: "at"; at: Instant } | { kind: "gap"; reason: string }

export type DayBounds = { start: Instant; end: Instant; hours: number }

export type PlanningClock = {
  zone: string
  dayOf: (at: Instant) => PlanningDay
  instantAt: (day: PlanningDay, time: LocalTime) => LocalInstant
  /** When a timer set for a local time fires: a skipped time shifts forward by the gap, a repeated one is its first occurrence. */
  timerAt: (day: PlanningDay, time: LocalTime) => Instant
  boundsOf: (day: PlanningDay) => DayBounds
  /** The wall time the page prints, `10:12`. */
  timeOf: (at: Instant) => LocalTime
  /** The date the crumb prints, `Mon 21 Sep`. */
  dateOf: (at: Instant) => string
}

const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const PLANNING_DAY = /^(\d{4})-(\d{2})-(\d{2})$/
const LOCAL_TIME = /^([01]\d|2[0-3]):([0-5]\d)$/
const OFFSET = /^[+\-−]/

type Wall = { year: number; month: number; day: number; hour: number; minute: number; second: number }

const zoneRefusal = (zone: string): Error => new Error(`Day's zone must be an IANA name like America/Argentina/Buenos_Aires — got ${JSON.stringify(zone)}.`)

const formatterIn = (zone: string): Intl.DateTimeFormat => {
  if (OFFSET.test(zone)) throw zoneRefusal(zone)
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
  } catch {
    throw zoneRefusal(zone)
  }
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

const pad = (value: number): string => String(value).padStart(2, "0")
const dayKey = ({ year, month, day }: Pick<Wall, "year" | "month" | "day">): PlanningDay => `${year}-${pad(month)}-${pad(day)}`
const wallKey = (wall: Wall): string => `${dayKey(wall)} ${pad(wall.hour)}:${pad(wall.minute)}`
const asUtc = (wall: Wall): Instant => Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second)

export const isPlanningDay = (value: unknown): value is PlanningDay => typeof value === "string" && PLANNING_DAY.test(value)

export const isLocalTime = (value: unknown): value is LocalTime => typeof value === "string" && LOCAL_TIME.test(value)

/** An instant as the store writes it: an ISO-8601 UTC timestamp. */
export const writtenOf = (at: Instant): string => new Date(at).toISOString()

const dayWallOf = (day: PlanningDay): Pick<Wall, "year" | "month" | "day"> => {
  const match = PLANNING_DAY.exec(day)
  if (match === null) throw new Error(`A planning day is YYYY-MM-DD — got ${JSON.stringify(day)}.`)
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) }
}

const timeWallOf = (time: LocalTime): Pick<Wall, "hour" | "minute"> => {
  const match = LOCAL_TIME.exec(time)
  if (match === null) throw new Error(`A local time is HH:MM — got ${JSON.stringify(time)}.`)
  return { hour: Number(match[1]), minute: Number(match[2]) }
}

const nextDayOf = (day: PlanningDay): PlanningDay => {
  const { year, month, day: date } = dayWallOf(day)
  return new Date(Date.UTC(year, month - 1, date + 1)).toISOString().slice(0, 10)
}

const unique = (values: readonly number[]): number[] => [...new Set(values)]

const clockIn = (zone: string): PlanningClock => {
  const formatter = formatterIn(zone)
  const wallOf = (at: Instant): Wall => {
    const parts = Object.fromEntries(formatter.formatToParts(new Date(at)).map((part) => [part.type, Number(part.value)]))
    return { year: parts.year!, month: parts.month!, day: parts.day!, hour: parts.hour!, minute: parts.minute!, second: parts.second! }
  }
  const offsetAt = (at: Instant): number => asUtc(wallOf(at)) - Math.floor(at / 1000) * 1000

  const dayOf = (at: Instant): PlanningDay => dayKey(wallOf(at))
  const timeOf = (at: Instant): LocalTime => {
    const wall = wallOf(at)
    return `${pad(wall.hour)}:${pad(wall.minute)}`
  }
  const dateOf = (at: Instant): string => {
    const wall = wallOf(at)
    return `${WEEKDAYS[new Date(asUtc(wall)).getUTCDay()]} ${wall.day} ${MONTHS[wall.month - 1]}`
  }

  /** A wall time is real when the offset a day before or the one a day after maps back onto it; neither is a gap, both a fold. */
  const instantAt = (day: PlanningDay, time: LocalTime): LocalInstant => {
    const wall: Wall = { ...dayWallOf(day), ...timeWallOf(time), second: 0 }
    const naive = asUtc(wall)
    const before = offsetAt(naive - DAY)
    const after = offsetAt(naive + DAY)
    const wanted = wallKey(wall)
    const real = unique([naive - before, naive - after]).filter((at) => wallKey(wallOf(at)) === wanted).sort((a, b) => a - b)
    if (real.length > 0) return { kind: "at", at: real[0]! }
    return { kind: "gap", reason: `${time} does not happen on ${day} in ${zone}: the clocks go forward ${(after - before) / MINUTE} minutes.` }
  }

  /** A skipped wall time read with the offset before the shift lands as far past it as the time was past the skip. */
  const timerAt = (day: PlanningDay, time: LocalTime): Instant => {
    const local = instantAt(day, time)
    if (local.kind === "at") return local.at
    const naive = asUtc({ ...dayWallOf(day), ...timeWallOf(time), second: 0 })
    return naive - offsetAt(naive - DAY)
  }

  /** When the clocks skip midnight the day starts at the shift, which the earlier offset names. */
  const startOf = (day: PlanningDay): Instant => {
    const midnight = instantAt(day, "00:00")
    if (midnight.kind === "at") return midnight.at
    const naive = asUtc({ ...dayWallOf(day), hour: 0, minute: 0, second: 0 })
    return naive - offsetAt(naive - DAY)
  }

  const boundsOf = (day: PlanningDay): DayBounds => {
    const start = startOf(day)
    const end = startOf(nextDayOf(day))
    return { start, end, hours: (end - start) / HOUR }
  }

  return { zone, dayOf, instantAt, timerAt, boundsOf, timeOf, dateOf }
}

/** The one door every time rule reads the zone through: today Day's own `zone` setting, one day the daemon-wide zone. */
export const planningClockOf = (settings: { zone: string }): PlanningClock => clockIn(settings.zone)
