import {
  decodeWith,
  list,
  struct,
  text,
  whole,
  type Got,
  type Json,
  type Tend,
} from "tend";

import {
  schedules,
  type OnShift,
  type Schedule,
  type Shift,
} from "./betterstack";

export const PLAN_MS = 10 * 60_000;

const PLAN = "plan";

const STALE_MS = 60 * 60_000;

export type Window = {
  readonly startsAt: number;
  readonly endsAt: number;
  readonly team: string;
  readonly teamName: string;
};

export type Plan = {
  readonly readAt: number;
  readonly email: string;
  readonly windows: readonly Window[];
};

const planCodec = struct<Plan>({
  readAt: whole,
  email: text,
  windows: list(
    struct<Window>({
      startsAt: whole,
      endsAt: whole,
      team: text,
      teamName: text,
    }),
  ),
});

/** What remains of a shift. Better Stack's holiday mode begins when it is turned on, so a holiday covers a shift up to its end. */
const startFor = (shift: Shift, user: OnShift): number | null => {
  if (!user.onHoliday) return shift.startsAt;
  return user.holidayEndsAt !== null && user.holidayEndsAt < shift.endsAt
    ? Math.max(shift.startsAt, user.holidayEndsAt)
    : null;
};

export const windowsFor = (
  all: readonly Schedule[],
  email: string,
): readonly Window[] =>
  all
    .flatMap(({ team, teamName, shifts }) =>
      shifts.flatMap((shift) =>
        shift.users.flatMap((user): readonly Window[] => {
          const startsAt = user.email === email ? startFor(shift, user) : null;
          return startsAt === null
            ? []
            : [{ startsAt, endsAt: shift.endsAt, team, teamName }];
        }),
      ),
    )
    .sort((left, right) => left.startsAt - right.startsAt);

/** The person's shifts of the week ahead, read again once they are ten minutes old. */
export const planOf = async (tend: Tend, email: string): Promise<Got<Plan>> => {
  const now = tend.world.clock.now();
  const held = decodeWith(planCodec, await tend.store.get(PLAN));
  const kept =
    held.kind === "decoded" && held.value.email === email ? held.value : null;
  if (kept !== null && kept.readAt <= now && now - kept.readAt < PLAN_MS)
    return { kind: "value", value: kept };
  const read = await schedules(tend);
  if (read.kind !== "value")
    return kept !== null &&
      now - kept.readAt < STALE_MS &&
      read.kind === "refused" &&
      read.refusal.kind.kind === "unreachable"
      ? { kind: "value", value: kept }
      : read;
  const plan: Plan = {
    readAt: now,
    email,
    windows: windowsFor(read.value, email),
  };
  await tend.store.put(PLAN, plan as unknown as Json);
  return { kind: "value", value: plan };
};

export const onShift = (
  windows: readonly Window[],
  now: number,
): readonly Window[] =>
  windows.filter((one) => one.startsAt <= now && now < one.endsAt);

export const onUntil = (
  windows: readonly Window[],
  now: number,
): number | null => {
  const current = onShift(windows, now);
  if (current.length === 0) return null;
  return windows.reduce(
    (until, one) =>
      one.startsAt <= until && one.endsAt > until ? one.endsAt : until,
    Math.max(...current.map((one) => one.endsAt)),
  );
};

export const nextShift = (
  windows: readonly Window[],
  now: number,
): Window | null => windows.find((one) => one.startsAt > now) ?? null;

/** The holiday Better Stack has for a person who has a shift ahead, with its end when it gives one. */
export const holidayOf = (
  all: readonly Schedule[],
  email: string,
  now: number,
): { readonly until: number | null } | null => {
  const found = all
    .flatMap((one) => one.shifts)
    .flatMap((one) => one.users)
    .find(
      (one) =>
        one.email === email &&
        one.onHoliday &&
        (one.holidayEndsAt === null || one.holidayEndsAt > now),
    );
  return found === undefined ? null : { until: found.holidayEndsAt };
};
