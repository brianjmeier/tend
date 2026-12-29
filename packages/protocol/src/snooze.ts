import { message, type MessageOf } from "./message";
import {
  at,
  refined,
  struct,
  text,
  union,
  words,
  type At,
  type Schemed,
} from "./decode";
import { TendyId } from "./ids";
import { isZonedMoment } from "./settings";

export type SnoozePreset =
  "laterToday" | "tomorrowMorning" | "nextMonday" | "inAWeek";

export const SNOOZE_PRESETS: readonly SnoozePreset[] = [
  "laterToday",
  "tomorrowMorning",
  "nextMonday",
  "inAWeek",
];

export type SnoozeUntil =
  | { readonly kind: "preset"; readonly preset: SnoozePreset }
  | { readonly kind: "at"; readonly at: At }
  | { readonly kind: "awake" };

export type Snoozing = {
  readonly of: TendyId;
  readonly until: SnoozeUntil;
  readonly why: string;
};

const preset: Schemed<SnoozePreset> = {
  ...words(SNOOZE_PRESETS),
  schema: { type: "string", enum: [...SNOOZE_PRESETS] },
};

const moment: Schemed<At> = {
  ...refined(at, (value) =>
    isZonedMoment(value) ? null : "must be a date and a time with its zone",
  ),
  schema: {
    type: "string",
    description:
      "a date and a time with its zone, as 2026-12-11T09:00:00+01:00",
  },
};

const until = union<SnoozeUntil>({
  preset: { preset },
  at: { at: moment },
  awake: {},
});

export const snoozing = struct<Snoozing>({ of: TendyId, until, why: text });

export type GardenSnooze = { readonly garden: TendyId; readonly until: At };

export const gardenSnooze = struct<GardenSnooze>({
  garden: TendyId,
  until: at,
});

export type GardenBackyard = MessageOf<typeof gardenBackyard>;
export const gardenBackyard = message({
  machine: text,
  garden: TendyId,
});

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const PARTS = {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
} as const;

export const wallClockOf = (ms: number, timeZone: string): number => {
  const parts = new Intl.DateTimeFormat("en-US", {
    ...PARTS,
    timeZone,
  }).formatToParts(new Date(ms));
  const part = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(parts.find((one) => one.type === type)?.value ?? 0);
  return Date.UTC(
    part("year"),
    part("month") - 1,
    part("day"),
    part("hour"),
    part("minute"),
    part("second"),
  );
};

export const offsetAt = (ms: number, timeZone: string): number =>
  wallClockOf(ms, timeZone) - ms;

export const instantOfWall = (wall: number, timeZone: string): number =>
  wall - offsetAt(wall - offsetAt(wall, timeZone), timeZone);

const dayOf = (wall: number): number => Math.floor(wall / DAY) * DAY;

const atHour = (day: number, hour: number): number => day + hour * HOUR;

const LATER_TODAY_AT = 18;
const LATER_TODAY_LAST = 15;
const LATER_TODAY_ON = 3 * HOUR;
const MORNING_AT = 9;
const MONDAY = 1;

const daysToMonday = (day: number): number =>
  ((MONDAY - new Date(day).getUTCDay() + 6) % 7) + 1;

const wallOf = (
  preset: Exclude<SnoozePreset, "laterToday">,
  wall: number,
): number => {
  const today = dayOf(wall);
  if (preset === "tomorrowMorning") return atHour(today + DAY, MORNING_AT);
  if (preset === "nextMonday")
    return atHour(today + daysToMonday(today) * DAY, MORNING_AT);
  return wall + 7 * DAY;
};

export const untilOf = (
  preset: SnoozePreset,
  now: At,
  timeZone: string,
): At => {
  const ms = Date.parse(now);
  const wall = wallClockOf(ms, timeZone);
  const late = new Date(wall).getUTCHours() >= LATER_TODAY_LAST;
  if (preset === "laterToday" && late)
    return new Date(ms + LATER_TODAY_ON).toISOString();
  const target =
    preset === "laterToday"
      ? atHour(dayOf(wall), LATER_TODAY_AT)
      : wallOf(preset, wall);
  return new Date(instantOfWall(target, timeZone)).toISOString();
};

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const clockOf = (wall: Date): string =>
  `${wall.getUTCHours()}:${String(wall.getUTCMinutes()).padStart(2, "0")}`;

export const whenWords = (moment: At, now: At, timeZone: string): string => {
  const wall = new Date(wallClockOf(Date.parse(moment), timeZone));
  const today = new Date(wallClockOf(Date.parse(now), timeZone));
  const days = Math.round(
    (dayOf(wall.getTime()) - dayOf(today.getTime())) / DAY,
  );
  if (days === 0) return clockOf(wall);
  if (Math.abs(days) < 7)
    return `${WEEKDAYS[wall.getUTCDay()]} ${clockOf(wall)}`;
  const year =
    wall.getUTCFullYear() === today.getUTCFullYear()
      ? ""
      : ` ${wall.getUTCFullYear()}`;
  return `${wall.getUTCDate()} ${MONTHS[wall.getUTCMonth()]}${year} ${clockOf(wall)}`;
};

export const PERSON_ZONE = "person.zone";

export const isZone = (name: string): boolean => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: name });
    return true;
  } catch {
    return false;
  }
};

export const zoneOr = (told: unknown, machine: string): string => {
  if (typeof told === "string" && isZone(told)) return told;
  return isZone(machine) ? machine : "UTC";
};

export const SNOOZE_LONGEST_MS = 366 * DAY;

export const SNOOZE_SAYS =
  "Use only for a time the person chose. Never estimate when work will finish. Snoozes a garden until a time, sets a snoozed garden's new end, or wakes it. of is the garden's id, any garden on your machine; until is a preset (laterToday, tomorrowMorning, nextMonday or inAWeek, which Tend turns into a time in the person's zone), a moment with its zone, or awake to wake it now; why is one line the person reads. A snoozed garden waits in its machine's Backyard with every Tendy in it, keeps working and keeps its settings, and goes back to its exact place when it wakes. The person's call acts at once; yours is a proposal the person answers on a card.";

export const A_FREE_TURN = "a free turn";

export type WakeCounts = { readonly alone: number; readonly waiting: number };

const counted = (count: number, one: string): string =>
  count === 0 ? `no ${one}s` : count === 1 ? `1 ${one}` : `${count} ${one}s`;

export const wokeQuestion = (counts: WakeCounts): string =>
  `Back from the Backyard: ${counted(counts.alone, "decision")} made alone, ${counted(counts.waiting, "question")} waiting.`;

export const wokeKey = (snooze: string): string => `snooze-${snooze}-woke`;
