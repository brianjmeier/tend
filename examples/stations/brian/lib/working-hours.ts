export type OffHoursReviewer = { login: string; marker: RegExp };

export type WorkingHoursConfig = {
	zone: string;
	/** Weekdays worked, 0 for Sunday through 6 for Saturday. */
	days: readonly number[];
	/** Hours of the day in `zone`, 0–24. */
	start: number;
	end: number;
	offHoursReviewers: readonly OffHoursReviewer[];
};

export const BRIAN_WORKING_HOURS: WorkingHoursConfig = {
	zone: "America/Los_Angeles",
	days: [1, 2, 3, 4, 5],
	start: 9,
	end: 18,
	offHoursReviewers: [
		{ login: "REDDITARUN", marker: /Silly Goose/ },
		{ login: "alanpog", marker: /<!-- prra:(claim|close) / },
	],
};

export const OFF_HOURS_SLACK_LINE = "Outside the person's working hours Safety refuses Slack posts. That is not a failure: schedule the message with the Workers scheduleSend action for the time the refusal names, then go on with your work. Tend composes it from live state at that time and posts it once; anyone can list, edit or cancel it before then. The scheduled send is the allowed form of the message, not a variant; never post it another way, and never use Slack's scheduler.";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const MAX_DAYS = 400;

type LocalDay = { year: number; month: number; day: number };

const partsIn = (zone: string) => new Intl.DateTimeFormat("en-US", {
	timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric", weekday: "short",
});

const WEEKDAYS: Readonly<Record<string, number>> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export const createWorkingHours = (config: WorkingHoursConfig) => {
	const format = partsIn(config.zone);
	const local = (at: number) => {
		const parts = Object.fromEntries(format.formatToParts(at).map((part) => [part.type, part.value]));
		return {
			year: Number(parts.year), month: Number(parts.month), day: Number(parts.day),
			hour: Number(parts.hour), minute: Number(parts.minute), second: Number(parts.second),
			weekday: WEEKDAYS[parts.weekday!]!,
		};
	};
	const offsetAt = (at: number): number => {
		const wall = local(at);
		return Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second) - Math.floor(at / 1000) * 1000;
	};
	const instantOf = (day: LocalDay, hour: number): number => {
		const wall = Date.UTC(day.year, day.month - 1, day.day) + hour * HOUR_MS;
		const guess = wall - offsetAt(wall);
		return wall - offsetAt(guess);
	};
	const dayAfter = (day: LocalDay, count: number): LocalDay => {
		const next = new Date(Date.UTC(day.year, day.month - 1, day.day) + count * DAY_MS);
		return { year: next.getUTCFullYear(), month: next.getUTCMonth() + 1, day: next.getUTCDate() };
	};
	const worksOn = (day: LocalDay): boolean => config.days.includes(new Date(Date.UTC(day.year, day.month - 1, day.day)).getUTCDay());
	const windowOf = (day: LocalDay) => ({ start: instantOf(day, config.start), end: instantOf(day, config.end) });

	const isWorking = (now: number): boolean => {
		const wall = local(now);
		if (!worksOn(wall)) return false;
		const window = windowOf(wall);
		return now >= window.start && now < window.end;
	};

	const nextWorkingStart = (now: number): number => {
		const today = local(now);
		for (let offset = 0; offset < MAX_DAYS; offset += 1) {
			const day = dayAfter(today, offset);
			if (!worksOn(day)) continue;
			const window = windowOf(day);
			if (now < window.end) return Math.max(now, window.start);
		}
		throw new Error(`No working day in ${config.zone} within ${String(MAX_DAYS)} days.`);
	};

	const workingHoursBetween = (now: number, due: number): number => {
		if (due <= now) return 0;
		const first = local(now);
		let total = 0;
		for (let offset = 0; offset < MAX_DAYS; offset += 1) {
			const day = dayAfter(first, offset);
			const window = windowOf(day);
			if (window.start >= due) break;
			if (worksOn(day)) total += Math.max(0, Math.min(due, window.end) - Math.max(now, window.start));
		}
		return total / HOUR_MS;
	};

	/** The end of the working day on a calendar date such as 2026-10-30, as an instant. */
	const endOfWorkingDay = (date: string): number => {
		const [year, month, day] = date.split("-").map(Number);
		if (year === undefined || month === undefined || day === undefined || [year, month, day].some((part) => !Number.isInteger(part))) throw new Error(`${date} is not a date such as 2026-10-30.`);
		return instantOf({ year, month, day }, config.end);
	};

	const zoneName = new Intl.DateTimeFormat("en-US", { timeZone: config.zone, timeZoneName: "shortGeneric" }).formatToParts(0).find((part) => part.type === "timeZoneName")?.value ?? config.zone;
	const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
	const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

	/** An instant in the zone's words, such as "Mon Oct 26, 9:00 PT". */
	const describe = (at: number): string => {
		const wall = local(at);
		return `${DAY_NAMES[wall.weekday]!} ${MONTH_NAMES[wall.month - 1]!} ${String(wall.day)}, ${String(wall.hour)}:${String(wall.minute).padStart(2, "0")} ${zoneName}`;
	};

	const hoursLine = (): string => {
		const sorted = [...config.days].sort((left, right) => left - right);
		const first = sorted[0]!;
		const last = sorted[sorted.length - 1]!;
		const span = sorted.length > 1 && last - first === sorted.length - 1 ? `${DAY_NAMES[first]!}–${DAY_NAMES[last]!}` : sorted.map((day) => DAY_NAMES[day]!).join(", ");
		return `${String(config.start)}:00–${String(config.end)}:00 ${zoneName}, ${span}`;
	};

	const allowedOffHours = (review: { login: string; body: string }): boolean =>
		config.offHoursReviewers.some((entry) => entry.login.toLowerCase() === review.login.toLowerCase() && entry.marker.test(review.body));

	return { config, isWorking, nextWorkingStart, workingHoursBetween, endOfWorkingDay, describe, hoursLine, allowedOffHours };
};

export type WorkingHours = ReturnType<typeof createWorkingHours>;
